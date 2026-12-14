'use strict';
const uerr = m => Object.assign(new Error(m), { status: 400 });
// Terraform runner. One working folder per account under <data>/tf/<accountId>.
// Every resource you apply lives in its own res_<name>.tf.json file in that folder, so the
// configuration only ever grows by what you add. Nothing is removed unless you ask for it.
const fs = require('fs');
const path = require('path');
const { spawn, spawnSync } = require('child_process');
const crypto = require('crypto');
const store = require('./store');

const APP_ROOT = path.join(__dirname, '..');
const PROVIDER_SOURCE = 'catonetworks/cato';
const PROVIDER_KEY = 'registry.terraform.io/catonetworks/cato';
const DEFAULT_PROVIDER_VERSION = '>= 0.0.90, < 0.1.0';
const LABEL_RE = /^[a-zA-Z_][a-zA-Z0-9_-]{0,63}$/;
const locks = new Set();

function settings() { return store.readJSON('settings.json', {}); }

function terraformPath() {
  const s = settings();
  if (s.tfPath && fs.existsSync(s.tfPath)) return s.tfPath;
  const local = path.join(APP_ROOT, 'bin', process.platform === 'win32' ? 'terraform.exe' : 'terraform');
  if (fs.existsSync(local)) return local;
  return 'terraform';
}

function tfVersion() {
  try {
    const r = spawnSync(terraformPath(), ['version', '-json'], { encoding: 'utf8', timeout: 20000, windowsHide: true });
    if (r.status !== 0) return { found: false, path: terraformPath(), error: (r.stderr || r.error && r.error.message || '').trim() };
    const j = JSON.parse(r.stdout);
    return { found: true, path: terraformPath(), version: j.terraform_version };
  } catch (e) { return { found: false, path: terraformPath(), error: e.message }; }
}

function wsDir(acctId) { const d = store.file(path.join('tf', String(acctId))); fs.mkdirSync(d, { recursive: true }); return d; }
function cacheDir() { const d = store.file('plugin-cache'); fs.mkdirSync(d, { recursive: true }); return d; }

// extra: { env, hide } for cloud deployments: the cloud's credentials as environment variables
// (a null value removes a variable) and the secret values to scrub from Terraform's output.
function run(args, cwd, token, timeoutMs = 15 * 60 * 1000, extra) {
  return new Promise(resolve => {
    const t0 = Date.now();
    const env = { ...process.env, TF_IN_AUTOMATION: '1', TF_INPUT: '0', CHECKPOINT_DISABLE: '1', TF_PLUGIN_CACHE_DIR: cacheDir() };
    if (token) env.TF_VAR_cato_token = token;
    for (const [k, v] of Object.entries((extra && extra.env) || {})) { if (v === null || v === undefined) delete env[k]; else env[k] = String(v); }
    const hide = [token, ...((extra && extra.hide) || [])].filter(x => x && String(x).length >= 6);
    let out = '', err = '';
    let child;
    try { child = spawn(terraformPath(), args, { cwd, env, windowsHide: true }); }
    catch (e) { return resolve({ code: -1, stdout: '', stderr: e.message, ms: 0 }); }
    const timer = setTimeout(() => { try { child.kill(); } catch (e) { } }, timeoutMs);
    child.stdout.on('data', d => { out += d; });
    child.stderr.on('data', d => { err += d; });
    child.on('error', e => { err += e.message; });
    child.on('close', code => {
      clearTimeout(timer);
      const scrub = s => hide.reduce((o, h) => o.split(h).join('***'), s);
      resolve({ code, stdout: scrub(out), stderr: scrub(err), ms: Date.now() - t0 });
    });
  });
}

function providerAttrNames() {
  const sch = store.readJSON('provider-schema.json', null);
  const attrs = sch && sch.provider && sch.provider.block && sch.provider.block.attributes || {};
  const pick = (cands, fallback) => cands.find(c => attrs[c]) || fallback;
  return { url: pick(['baseurl', 'base_url', 'endpoint'], 'baseurl'), token: pick(['token', 'api_key', 'apikey'], 'token'), account: pick(['account_id', 'accountid'], 'account_id') };
}

function providerCfg(account, url) {
  const s = settings(), n = providerAttrNames();
  return {
    terraform: { required_providers: { cato: { source: PROVIDER_SOURCE, version: s.providerVersion || DEFAULT_PROVIDER_VERSION } } },
    variable: { cato_token: { type: 'string', sensitive: true } },
    provider: { cato: { [n.url]: url, [n.token]: '${var.cato_token}', [n.account]: String(account.id) } }
  };
}
function writeProvider(dir, account, url) { fs.writeFileSync(path.join(dir, '_provider.tf.json'), JSON.stringify(providerCfg(account, url), null, 2)); }

async function ensureInit(dir, token, force) {
  const ready = fs.existsSync(path.join(dir, '.terraform')) && fs.existsSync(path.join(dir, '.terraform.lock.hcl'));
  if (ready && !force) return { code: 0, stdout: '', stderr: '' };
  return run(['init', '-input=false', '-no-color'], dir, token);
}

async function fetchSchema() {
  const dir = store.file(path.join('tf', '_schema'));
  fs.mkdirSync(dir, { recursive: true });
  const s = settings();
  fs.writeFileSync(path.join(dir, 'main.tf.json'), JSON.stringify({ terraform: { required_providers: { cato: { source: PROVIDER_SOURCE, version: s.providerVersion || DEFAULT_PROVIDER_VERSION } } } }, null, 2));
  const init = await run(['init', '-input=false', '-no-color', '-upgrade'], dir, null);
  if (init.code !== 0) return { ok: false, step: 'init', output: init.stdout + init.stderr };
  const sch = await run(['providers', 'schema', '-json'], dir, null);
  if (sch.code !== 0) return { ok: false, step: 'schema', output: sch.stdout + sch.stderr };
  let j; try { j = JSON.parse(sch.stdout); } catch (e) { return { ok: false, step: 'parse', output: e.message }; }
  const p = j.provider_schemas && (j.provider_schemas[PROVIDER_KEY] || Object.values(j.provider_schemas)[0]);
  if (!p) return { ok: false, step: 'parse', output: 'The Cato provider was not in the schema output.' };
  const ver = await run(['version', '-json'], dir, null);
  let pv = ''; try { const v = JSON.parse(ver.stdout); pv = (v.provider_selections || {})[PROVIDER_KEY] || ''; } catch (e) { }
  const out = { fetched: new Date().toISOString(), providerVersion: pv, provider: p.provider, resources: p.resource_schemas || {}, dataSources: Object.keys(p.data_source_schemas || {}) };
  store.writeJSON('provider-schema.json', out);
  return { ok: true, providerVersion: pv, resourceCount: Object.keys(out.resources).length, output: init.stdout };
}

function schemaSummary() {
  const s = store.readJSON('provider-schema.json', null);
  if (!s) return null;
  return { fetched: s.fetched, providerVersion: s.providerVersion, resourceCount: Object.keys(s.resources).length };
}

// Config files that Terraform reads: res_<name>.tf.json (one resource, from the single form) and
// dep_<name>.tf.json (a deployment: every resource from one template run, CSV rows included).
const CFG_RE = /^(res|dep)_.+\.tf\.json$/;
function cfgFiles(dir) { return fs.readdirSync(dir).filter(f => CFG_RE.test(f)); }
function readCfg(file) { try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch (e) { return null; } }
function addressesOfCfg(j) { const out = []; for (const [t, m] of Object.entries((j && j.resource) || {})) for (const n of Object.keys(m)) out.push(`${t}.${n}`); return out; }
function addressesIn(file) { return addressesOfCfg(readCfg(file)); }
function withoutAddresses(j, drop) {
  const out = { resource: {} };
  for (const [t, m] of Object.entries((j && j.resource) || {})) for (const [n, v] of Object.entries(m)) if (!drop.includes(`${t}.${n}`)) (out.resource[t] = out.resource[t] || {})[n] = v;
  return out;
}
function onlyAddresses(j, keep) { return withoutAddresses(j, addressesOfCfg(j).filter(a => !keep.includes(a))); }
function writeCfgOrDelete(file, j) { if (addressesOfCfg(j).length) fs.writeFileSync(file, JSON.stringify(j, null, 2)); else { try { fs.unlinkSync(file); } catch (e) { } } }
function depMeta(dir) { try { return JSON.parse(fs.readFileSync(path.join(dir, 'deployments.json'), 'utf8')); } catch (e) { return {}; } }
function setDepMeta(dir, file, meta) { const m = depMeta(dir); if (meta) m[file] = meta; else delete m[file]; fs.writeFileSync(path.join(dir, 'deployments.json'), JSON.stringify(m, null, 2)); }

async function stateList(dir, token) {
  if (!fs.existsSync(path.join(dir, 'terraform.tfstate'))) return [];
  const r = await run(['state', 'list'], dir, token, 60000);
  return r.code === 0 ? r.stdout.split(/\r?\n/).map(s => s.trim()).filter(Boolean) : [];
}
// Reads terraform.tfstate directly (no Terraform run, no key needed) for the States page.
function readState(dir) {
  const j = readCfg(path.join(dir, 'terraform.tfstate'));
  const out = [];
  for (const r of (j && j.resources) || []) {
    if (r.mode !== 'managed') continue;
    for (const inst of r.instances || []) {
      const a = inst.attributes || {};
      out.push({ address: `${r.module ? r.module + '.' : ''}${r.type}.${r.name}${inst.index_key !== undefined ? `[${JSON.stringify(inst.index_key)}]` : ''}`, module: r.module || null, type: r.type, label: r.name, id: a.id != null ? String(a.id) : '', name: a.name != null ? String(a.name) : '', tainted: inst.status === 'tainted' });
    }
  }
  return { resources: out, serial: j ? j.serial : null, updated: fs.existsSync(path.join(dir, 'terraform.tfstate')) ? fs.statSync(path.join(dir, 'terraform.tfstate')).mtime.toISOString() : null };
}

function pendingMeta(dir) { try { return JSON.parse(fs.readFileSync(path.join(dir, 'pending.json'), 'utf8')); } catch (e) { return null; } }
function clearPlan(dir) { for (const f of ['pending.tfplan', 'pending.json']) { try { fs.unlinkSync(path.join(dir, f)); } catch (e) { } } }

function summarize(planJson, expected) {
  const exp = new Set(expected);
  const counts = { create: 0, update: 0, delete: 0, replace: 0, noop: 0 }, changes = [];
  for (const rc of planJson.resource_changes || []) {
    const a = rc.change.actions.join(',');
    const kind = a === 'create' ? 'create' : a === 'update' ? 'update' : a === 'delete' ? 'delete' : (a === 'delete,create' || a === 'create,delete') ? 'replace' : a === 'no-op' || a === 'read' ? 'noop' : a;
    if (counts[kind] !== undefined) counts[kind]++;
    if (kind !== 'noop') changes.push({ address: rc.address, action: kind, expected: exp.has(rc.address) });
  }
  return { counts, changes, unexpected: changes.filter(c => !c.expected) };
}

async function withLock(acctId, fn) {
  if (locks.has(acctId)) throw uerr('Terraform is already running for this account. Wait for it to finish.');
  locks.add(acctId);
  try { return await fn(); } finally { locks.delete(acctId); }
}

async function planAndSummarize(dir, token, expected) {
  const init = await ensureInit(dir, token);
  if (init.code !== 0) return { ok: false, output: init.stdout + init.stderr, step: 'init' };
  const plan = await run(['plan', '-input=false', '-no-color', '-out=pending.tfplan'], dir, token);
  if (plan.code !== 0) return { ok: false, output: plan.stdout + plan.stderr, step: 'plan' };
  const show = await run(['show', '-json', 'pending.tfplan'], dir, token, 120000);
  let summary = null; try { summary = summarize(JSON.parse(show.stdout), expected); } catch (e) { }
  return { ok: true, output: plan.stdout, summary, ms: plan.ms };
}

// Plan one or more new resources together. resources: [{ type, label, values }].
// name: the deployment name (file dep_<name>.tf.json), or null for a single resource (res_<label>.tf.json).
function planDeployment({ account, url, token, name, resources, meta }) {
  return withLock(account.id, async () => {
    if (!Array.isArray(resources) || !resources.length) throw uerr('Nothing to plan.');
    if (resources.length > 2000) throw uerr('That is more than 2000 resources in one run. Split the CSV.');
    const dir = wsDir(account.id);
    if (pendingMeta(dir)) throw uerr('A plan is already waiting for this account. Apply it or discard it first.');
    const file = name ? `dep_${name}.tf.json` : `res_${resources[0].label}.tf.json`;
    if (name && !LABEL_RE.test(name)) throw uerr('The run name must start with a letter or underscore and use only letters, numbers, _ and -.');
    if (fs.existsSync(path.join(dir, file))) throw uerr(name ? `A deployment called ${name} already exists in this account. Pick another run name.` : `${resources[0].type}.${resources[0].label} already exists in this account's workspace. Pick another Terraform name.`);
    const existing = new Set(cfgFiles(dir).flatMap(f => addressesIn(path.join(dir, f))));
    const cfg = { resource: {} }, addresses = [];
    for (const r of resources) {
      if (!LABEL_RE.test(r.label || '')) throw uerr(`“${r.label}” isn't a valid Terraform name. Use letters, numbers, _ and -, starting with a letter or _.`);
      if (!/^cato_[a-z0-9_]+$/.test(r.type || '')) throw uerr(`Unknown resource type ${r.type}.`);
      const address = `${r.type}.${r.label}`;
      if (existing.has(address) || addresses.includes(address)) throw uerr(`${address} is already used in this account. Pick another name.`);
      (cfg.resource[r.type] = cfg.resource[r.type] || {})[r.label] = r.values || {};
      addresses.push(address);
    }
    writeProvider(dir, account, url);
    fs.writeFileSync(path.join(dir, 'pending.tf.json'), JSON.stringify(cfg, null, 2));
    const runId = crypto.randomBytes(6).toString('hex');
    const r = await planAndSummarize(dir, token, addresses);
    if (!r.ok) { try { fs.unlinkSync(path.join(dir, 'pending.tf.json')); } catch (e) { } clearPlan(dir); return { ok: false, step: r.step, output: r.output }; }
    fs.writeFileSync(path.join(dir, 'pending.json'), JSON.stringify({ runId, kind: 'create', addresses, address: addresses.length === 1 ? addresses[0] : `${addresses.length} resources`, file, name: name || null, meta: meta || null, created: new Date().toISOString() }));
    return { ok: true, runId, kind: 'create', addresses, address: addresses.length === 1 ? addresses[0] : `${addresses.length} resources`, file, output: r.output, summary: r.summary };
  });
}
function planCreate({ account, url, token, type, label, values }) {
  if (!LABEL_RE.test(label || '')) return Promise.reject(uerr('The Terraform name must start with a letter or underscore and use only letters, numbers, _ and -.'));
  return planDeployment({ account, url, token, name: null, resources: [{ type, label, values }] });
}

// Resources that live inside a site destroyed in the same run (its interfaces, ranges…): Cato
// deletes them with the site, and some can't be removed on their own (a socket's native LAN port
// can't be disabled). Terraform just stops tracking them, and only the site is destroyed.
const SITE_TYPES = ['cato_socket_site', 'cato_ipsec_site'];
function childrenOfSites(cfg, sites, among) {
  const kids = new Set(); let grew = true;
  const body = a => { const [t, ...r] = a.split('.'); return JSON.stringify(((cfg.resource || {})[t] || {})[r.join('.')] || {}); };
  while (grew) {
    grew = false;
    for (const a of among) {
      if (sites.includes(a) || kids.has(a)) continue;
      const v = body(a);
      if ([...sites, ...kids].some(x => v.includes('${' + x + '.'))) { kids.add(a); grew = true; }
    }
  }
  return [...kids];
}
const STATE_BAK = 'terraform.tfstate.forgetbak';
function restoreForgotten(dir) { const b = path.join(dir, STATE_BAK); if (fs.existsSync(b)) { fs.copyFileSync(b, path.join(dir, 'terraform.tfstate')); fs.unlinkSync(b); } }

// Plan removing one resource (address) or a whole deployment/file (file).
function planDestroy({ account, url, token, address, file: wantFile }) {
  return withLock(account.id, async () => {
    const dir = wsDir(account.id);
    if (pendingMeta(dir)) throw uerr('A plan is already waiting for this account. Apply it or discard it first.');
    const file = wantFile ? cfgFiles(dir).find(x => x === wantFile) : cfgFiles(dir).find(x => addressesIn(path.join(dir, x)).includes(address));
    if (!file) throw uerr(wantFile ? `${wantFile} isn't in this account's workspace.` : `${address} isn't managed by this console.`);
    const fp = path.join(dir, file), cfg = readCfg(fp), all = addressesOfCfg(cfg);
    let targets = wantFile ? all : [address];
    const sites = targets.filter(a => SITE_TYPES.includes(a.split('.')[0]));
    const state = sites.length ? await stateList(dir, token) : [];
    const forget = sites.length ? childrenOfSites(cfg, sites, all).filter(a => state.includes(a)) : [];
    targets = [...new Set([...targets, ...childrenOfSites(cfg, sites, all)])];      // a site takes its children along
    writeProvider(dir, account, url);
    fs.copyFileSync(fp, fp + '.removing');
    if (forget.length) {
      fs.copyFileSync(path.join(dir, 'terraform.tfstate'), path.join(dir, STATE_BAK));
      const rm = await run(['state', 'rm', '-no-color', ...forget], dir, token);
      if (rm.code !== 0) { restoreForgotten(dir); fs.renameSync(fp + '.removing', fp); return { ok: false, step: 'state rm', output: rm.stdout + '\n' + rm.stderr }; }
    }
    writeCfgOrDelete(fp, withoutAddresses(cfg, targets));
    const runId = crypto.randomBytes(6).toString('hex');
    const r = await planAndSummarize(dir, token, targets.filter(a => !forget.includes(a)));
    if (!r.ok) { restoreForgotten(dir); fs.renameSync(fp + '.removing', fp); clearPlan(dir); return { ok: false, step: r.step, output: r.output }; }
    const label = wantFile ? `deployment ${file.replace(/^(dep|res)_|\.tf\.json$/g, '')} (${targets.length} resource${targets.length === 1 ? '' : 's'})` : address;
    fs.writeFileSync(path.join(dir, 'pending.json'), JSON.stringify({ runId, kind: 'destroy', addresses: targets.filter(a => !forget.includes(a)), forget, sites, address: label, file, created: new Date().toISOString() }));
    return { ok: true, runId, kind: 'destroy', addresses: targets.filter(a => !forget.includes(a)), forget, address: label, file, output: r.output, summary: r.summary };
  });
}

// Stop managing resources without changing anything in Cato: out of the state and the config here.
function forget({ account, token, addresses }) {
  return withLock(account.id, async () => {
    const dir = wsDir(account.id);
    if (pendingMeta(dir)) throw uerr('A plan is already waiting for this account. Apply it or discard it first.');
    const list = (addresses || []).map(String).filter(a => /^cato_[a-z0-9_]+\.[A-Za-z_][\w-]*$/.test(a));
    if (!list.length) throw uerr('Nothing to remove.');
    const state = await stateList(dir, token), inState = list.filter(a => state.includes(a));
    if (inState.length) { const rm = await run(['state', 'rm', '-no-color', ...inState], dir, token); if (rm.code !== 0) throw uerr('terraform state rm failed:\n' + rm.stdout + rm.stderr); }
    for (const f of cfgFiles(dir)) {
      const fp = path.join(dir, f), cfg = readCfg(fp), here = addressesOfCfg(cfg).filter(a => list.includes(a));
      if (here.length) { writeCfgOrDelete(fp, withoutAddresses(cfg, here)); if (!fs.existsSync(fp)) setDepMeta(dir, f, null); }
    }
    return { ok: true, removed: list };
  });
}

// The saved config of one resource, to edit it.
function resourceConfig({ account, address }) {
  const dir = wsDir(account.id);
  const file = cfgFiles(dir).find(x => addressesIn(path.join(dir, x)).includes(address));
  if (!file) throw uerr(`${address} isn't managed by this console.`);
  const [type, ...rest] = address.split('.'), label = rest.join('.');
  return { address, type, label, file, values: readCfg(path.join(dir, file)).resource[type][label] };
}
// Plan changing one resource's settings in place. Terraform decides whether that is an
// update or a replace (destroy + create); the plan summary shows which.
function planUpdate({ account, url, token, address, values }) {
  return withLock(account.id, async () => {
    const dir = wsDir(account.id);
    if (pendingMeta(dir)) throw uerr('A plan is already waiting for this account. Apply it or discard it first.');
    const file = cfgFiles(dir).find(x => addressesIn(path.join(dir, x)).includes(address));
    if (!file) throw uerr(`${address} isn't managed by this console.`);
    const fp = path.join(dir, file), cfg = readCfg(fp), [type, ...rest] = address.split('.'), label = rest.join('.');
    writeProvider(dir, account, url);
    fs.copyFileSync(fp, fp + '.editing');
    cfg.resource[type][label] = values || {};
    fs.writeFileSync(fp, JSON.stringify(cfg, null, 2));
    const runId = crypto.randomBytes(6).toString('hex');
    const r = await planAndSummarize(dir, token, [address]);
    if (!r.ok) { fs.renameSync(fp + '.editing', fp); clearPlan(dir); return { ok: false, step: r.step, output: r.output }; }
    fs.writeFileSync(path.join(dir, 'pending.json'), JSON.stringify({ runId, kind: 'update', addresses: [address], address, file, created: new Date().toISOString() }));
    return { ok: true, runId, kind: 'update', addresses: [address], address, file, output: r.output, summary: r.summary };
  });
}

/* ---------- cloud vSocket deployments ---------- */
// Each one is its own Terraform workspace under <account>/cloud/<name>: Cato's vSocket module
// (copied from modules/, so later console updates never change a deployed site), the Cato
// provider and the cloud's provider. The cloud credentials reach Terraform only as environment
// variables. Plans and applies go through the same one-plan-at-a-time flow as everything else.
const CM = require('../public/cloud-modules');
const MODULES_DIR = path.join(APP_ROOT, 'modules');
function cloudRoot(acctId) { return path.join(wsDir(acctId), 'cloud'); }
function cloudDir(acctId, name) { return path.join(cloudRoot(acctId), name); }
function cloudMeta(dir) { return readCfg(path.join(dir, 'cloud.json')); }
function cloudNames(acctId) { const r = cloudRoot(acctId); return fs.existsSync(r) ? fs.readdirSync(r).filter(n => LABEL_RE.test(n) && fs.existsSync(path.join(r, n, 'cloud.json'))) : []; }
function cloudList(acctId) {
  return cloudNames(acctId).map(name => { const dir = cloudDir(acctId, name), m = cloudMeta(dir) || {}, st = readState(dir); return { name, ...m, resources: st.resources, updated: st.updated }; });
}
const CLOUD_TAGS = { aws: 'tags', azure: 'tags', gcp: 'labels' };
function cloudConfig({ account, url, modId, inputs, region, project, name }) {
  const mod = CM.MODULES[modId], cl = CM.CLOUDS[mod.cloud], cfg = providerCfg(account, url);
  cfg.terraform.required_providers[cl.tf] = { source: cl.source, version: cl.version };
  if (mod.cloud !== 'aws') cfg.terraform.required_providers.time = { source: 'hashicorp/time', version: '>= 0.9.0' };
  if (mod.cloud === 'azure') cfg.terraform.required_providers.random = { source: 'hashicorp/random', version: '>= 3.0.0' };
  cfg.provider[cl.tf] = mod.cloud === 'aws' ? { region } : mod.cloud === 'azure' ? { features: {} } : { project, region, zone: inputs.zone };
  const tagKey = CLOUD_TAGS[mod.cloud], tags = mod.cloud === 'gcp' ? { 'created-by': 'cato-tf-console', deployment: name.toLowerCase().replace(/[^a-z0-9_-]/g, '-').slice(0, 63) } : { CreatedBy: 'Cato TF Console', CatoTfDeployment: name };
  cfg.module = { vsocket: { source: `./modules/${mod.root}`, ...inputs, [tagKey]: tags } };
  return cfg;
}
function cloudArgs(mod) { return mod && mod.parallelism ? [`-parallelism=${mod.parallelism}`] : []; }
async function cloudPlanIn(dir, token, extra, destroy, mod) {
  const init = await run(['init', '-input=false', '-no-color'], dir, token, 30 * 60 * 1000, extra);
  if (init.code !== 0) return { ok: false, step: 'init', output: init.stdout + init.stderr };
  const plan = await run(['plan', '-input=false', '-no-color', ...(destroy ? ['-destroy'] : []), ...cloudArgs(mod), '-out=pending.tfplan'], dir, token, 30 * 60 * 1000, extra);
  if (plan.code !== 0) return { ok: false, step: 'plan', output: plan.stdout + plan.stderr };
  const show = await run(['show', '-json', 'pending.tfplan'], dir, token, 120000, extra);
  let summary = null, addresses = [];
  try { const j = JSON.parse(show.stdout), want = destroy ? 'delete' : 'create'; addresses = (j.resource_changes || []).filter(rc => rc.change.actions.includes(want)).map(rc => rc.address); summary = summarize(j, addresses); } catch (e) { }
  return { ok: true, output: plan.stdout, summary, addresses };
}
// Plan a new cloud deployment. cred: { id, cloud, env, hide, project } from the server's credential store.
function planCloud({ account, url, token, name, modId, values, cred }) {
  return withLock(account.id, async () => {
    const mod = CM.MODULES[modId]; if (!mod) throw uerr('Unknown cloud module.');
    if (!LABEL_RE.test(name || '')) throw uerr('The deployment name must start with a letter or underscore and use only letters, numbers, _ and -.');
    if (!cred || cred.cloud !== mod.cloud) throw uerr(`Pick ${CM.CLOUDS[mod.cloud].name} credentials for this deployment.`);
    const adir = wsDir(account.id);
    if (pendingMeta(adir)) throw uerr('A plan is already waiting for this account. Apply it or discard it first.');
    const dir = cloudDir(account.id, name);
    if (fs.existsSync(dir)) throw uerr(`A cloud deployment called ${name} already exists in this account. Pick another name.`);
    const { inputs, errs } = CM.buildInputs(modId, values || {}, { name, cred: { project: cred.project } });
    if (Object.keys(errs).length) return { ok: false, step: 'check', errs, output: Object.entries(errs).map(([k, e]) => `${k}: ${e}`).join('\n') };
    const region = CM.regionOf(modId, values);
    fs.mkdirSync(path.join(dir, 'modules'), { recursive: true });
    for (const d of mod.dirs) fs.cpSync(path.join(MODULES_DIR, d), path.join(dir, 'modules', d), { recursive: true });
    fs.writeFileSync(path.join(dir, 'main.tf.json'), JSON.stringify(cloudConfig({ account, url, modId, inputs, region, project: cred.project, name }), null, 2));
    fs.writeFileSync(path.join(dir, 'cloud.json'), JSON.stringify({ module: modId, cloud: mod.cloud, title: mod.title, credId: cred.id, region, siteName: inputs.site_name || '', values, created: null, planned: new Date().toISOString() }, null, 2));
    const r = await cloudPlanIn(dir, token, cred, false, mod);
    if (!r.ok) { clearPlan(dir); fs.rmSync(dir, { recursive: true, force: true }); return { ok: false, step: r.step, output: r.output }; }
    const runId = crypto.randomBytes(6).toString('hex'), address = `${mod.title}: ${name}`;
    fs.writeFileSync(path.join(adir, 'pending.json'), JSON.stringify({ runId, kind: 'create', cloud: name, credId: cred.id, addresses: r.addresses, address, file: null, name, created: new Date().toISOString() }));
    return { ok: true, runId, kind: 'create', cloud: name, addresses: r.addresses, address, output: r.output, summary: r.summary };
  });
}
function planCloudDestroy({ account, url, token, name, cred }) {
  return withLock(account.id, async () => {
    const adir = wsDir(account.id), dir = cloudDir(account.id, name), m = LABEL_RE.test(name || '') && cloudMeta(dir);
    if (!m) throw uerr(`There is no cloud deployment called ${name} in this account.`);
    if (pendingMeta(adir)) throw uerr('A plan is already waiting for this account. Apply it or discard it first.');
    if (!cred || cred.cloud !== m.cloud) throw uerr(`Pick ${CM.CLOUDS[m.cloud].name} credentials to destroy this deployment.`);
    const main = readCfg(path.join(dir, 'main.tf.json'));
    if (main) { const fresh = providerCfg(account, url); main.provider.cato = fresh.provider.cato; fs.writeFileSync(path.join(dir, 'main.tf.json'), JSON.stringify(main, null, 2)); }
    const r = await cloudPlanIn(dir, token, cred, true, CM.MODULES[m.module]);
    if (!r.ok) { clearPlan(dir); return { ok: false, step: r.step, output: r.output }; }
    const runId = crypto.randomBytes(6).toString('hex'), address = `${m.title || 'cloud deployment'}: ${name}`;
    fs.writeFileSync(path.join(adir, 'pending.json'), JSON.stringify({ runId, kind: 'destroy', cloud: name, credId: cred.id, addresses: r.addresses, address, file: null, name, created: new Date().toISOString() }));
    return { ok: true, runId, kind: 'destroy', cloud: name, addresses: r.addresses, address, output: r.output, summary: r.summary };
  });
}
async function applyCloud(account, adir, meta, token, cred) {
  const dir = cloudDir(account.id, meta.cloud), m = cloudMeta(dir) || {};
  const r = await run(['apply', '-input=false', '-no-color', ...cloudArgs(CM.MODULES[m.module]), 'pending.tfplan'], dir, token, 60 * 60 * 1000, cred);
  clearPlan(dir); clearPlan(adir);
  const st = readState(dir), kept = st.resources.map(x => x.address);
  if (meta.kind === 'create') { if (kept.length) fs.writeFileSync(path.join(dir, 'cloud.json'), JSON.stringify({ ...m, created: new Date().toISOString() }, null, 2)); }
  if (!kept.length) fs.rmSync(dir, { recursive: true, force: true });
  const failed = meta.kind === 'create' ? (meta.addresses || []).filter(a => !kept.includes(a)) : kept;
  const instances = st.resources.filter(x => x.type === 'aws_instance').map(x => x.id).filter(Boolean);
  return { ok: r.code === 0, kind: meta.kind, address: meta.address, addresses: meta.addresses || [], cloud: meta.cloud, cloudType: m.cloud, region: m.region, credId: m.credId, instances, inState: kept.length > 0, kept, failed, output: r.stdout + (r.code !== 0 ? '\n' + r.stderr : '') };
}

function apply({ account, token, runId, cred }) {
  return withLock(account.id, async () => {
    const dir = wsDir(account.id), meta = pendingMeta(dir);
    if (!meta || meta.runId !== runId) throw uerr('This plan is no longer current. Run the plan again.');
    if (meta.cloud) return applyCloud(account, dir, meta, token, cred);
    const r = await run(['apply', '-input=false', '-no-color', 'pending.tfplan'], dir, token);
    const state = await stateList(dir, token);
    const addrs = meta.addresses || [meta.address];
    const inState = addrs.filter(a => state.includes(a));
    const fp = path.join(dir, meta.file);
    if (meta.kind === 'update') { try { fs.unlinkSync(fp + '.editing'); } catch (e) { } }
    else if (meta.kind === 'create') {
      // Keep whatever Terraform actually created, so it stays managed (and can be destroyed) here.
      const pend = readCfg(path.join(dir, 'pending.tf.json'));
      if (inState.length) { writeCfgOrDelete(fp, onlyAddresses(pend, inState)); if (meta.name) setDepMeta(dir, meta.file, { ...(meta.meta || {}), name: meta.name, created: new Date().toISOString() }); }
      try { fs.unlinkSync(path.join(dir, 'pending.tf.json')); } catch (e) { }
    } else if (meta.forget && meta.forget.length && (meta.sites || []).some(a => inState.includes(a))) {
      // The site wasn't destroyed: put back what was untracked for it, as if nothing happened to them.
      restoreForgotten(dir); fs.renameSync(fp + '.removing', fp);
    } else {
      try { fs.unlinkSync(path.join(dir, STATE_BAK)); } catch (e) { }
      // Anything Terraform could not destroy goes back into the config.
      const backup = readCfg(fp + '.removing'), cur = readCfg(fp) || { resource: {} };
      const keepBack = onlyAddresses(backup, inState);
      for (const [t, m] of Object.entries(keepBack.resource)) for (const [n, v] of Object.entries(m)) (cur.resource[t] = cur.resource[t] || {})[n] = v;
      writeCfgOrDelete(fp, cur);
      try { fs.unlinkSync(fp + '.removing'); } catch (e) { }
      if (!fs.existsSync(fp)) setDepMeta(dir, meta.file, null);
    }
    clearPlan(dir);
    const failed = meta.kind === 'create' ? addrs.filter(a => !inState.includes(a)) : meta.kind === 'update' ? (r.code === 0 ? [] : addrs) : inState;
    return { ok: r.code === 0, kind: meta.kind, address: meta.address, addresses: addrs, inState: inState.length > 0, kept: inState, failed, output: r.stdout + (r.code !== 0 ? '\n' + r.stderr : '') };
  });
}

function discard({ account }) {
  const dir = wsDir(account.id), meta = pendingMeta(dir);
  if (meta && meta.cloud) {
    const cd = cloudDir(account.id, meta.cloud); clearPlan(cd);
    if (meta.kind === 'create' && !readState(cd).resources.length) fs.rmSync(cd, { recursive: true, force: true });
    clearPlan(dir); return { ok: true };
  }
  if (meta && meta.kind === 'destroy') { const fp = path.join(dir, meta.file); try { fs.renameSync(fp + '.removing', fp); } catch (e) { } restoreForgotten(dir); }
  if (meta && meta.kind === 'update') { const fp = path.join(dir, meta.file); try { fs.renameSync(fp + '.editing', fp); } catch (e) { } }
  try { fs.unlinkSync(path.join(dir, 'pending.tf.json')); } catch (e) { }
  clearPlan(dir);
  return { ok: true };
}

async function resources({ account, token }) {
  const dir = wsDir(account.id);
  const managed = cfgFiles(dir).map(f => ({ file: f, addresses: addressesIn(path.join(dir, f)) }));
  const state = token ? await stateList(dir, token) : [];
  return { managed, state, pending: pendingMeta(dir), folder: dir };
}

// Everything in this account's Terraform state, grouped by the deployment/file that manages it.
function stateView({ account }) {
  const dir = wsDir(account.id), st = readState(dir), metas = depMeta(dir);
  const byAddr = Object.fromEntries(st.resources.map(r => [r.address, r]));
  const seen = new Set();
  const groups = cfgFiles(dir).sort().map(f => {
    const addrs = addressesIn(path.join(dir, f)), m = metas[f] || {};
    const items = addrs.map(a => { seen.add(a); const r = byAddr[a]; return r ? { ...r, status: r.tainted ? 'tainted' : 'ok' } : { address: a, type: a.split('.')[0], label: a.split('.').slice(1).join('.'), id: '', name: '', status: 'not-in-state' }; });
    return { file: f, kind: f.startsWith('dep_') ? 'deployment' : 'single', name: m.name || f.replace(/^(dep|res)_|\.tf\.json$/g, ''), template: m.templateName || null, source: m.source || (m.templateName ? 'template' : null), rows: m.rows || null, created: m.created || null, resources: items };
  });
  const unmanaged = st.resources.filter(r => !seen.has(r.address)).map(r => ({ ...r, status: 'no-config' }));
  return { groups, unmanaged, clouds: cloudList(account.id), total: st.resources.length, updated: st.updated, pending: pendingMeta(dir), folder: dir };
}

module.exports = { planCloud, planCloudDestroy, cloudList, pendingFor: account => pendingMeta(wsDir(account.id)), tfVersion, terraformPath, fetchSchema, schemaSummary, planCreate, planDeployment, planDestroy, planUpdate, resourceConfig, apply, discard, forget, resources, stateView, DEFAULT_PROVIDER_VERSION, LABEL_RE };

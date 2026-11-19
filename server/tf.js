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

function run(args, cwd, token, timeoutMs = 15 * 60 * 1000) {
  return new Promise(resolve => {
    const t0 = Date.now();
    const env = { ...process.env, TF_IN_AUTOMATION: '1', TF_INPUT: '0', CHECKPOINT_DISABLE: '1', TF_PLUGIN_CACHE_DIR: cacheDir() };
    if (token) env.TF_VAR_cato_token = token;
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
      const scrub = s => token ? s.split(token).join('***') : s;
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

function writeProvider(dir, account, url) {
  const s = settings(), n = providerAttrNames();
  const cfg = {
    terraform: { required_providers: { cato: { source: PROVIDER_SOURCE, version: s.providerVersion || DEFAULT_PROVIDER_VERSION } } },
    variable: { cato_token: { type: 'string', sensitive: true } },
    provider: { cato: { [n.url]: url, [n.token]: '${var.cato_token}', [n.account]: String(account.id) } }
  };
  fs.writeFileSync(path.join(dir, '_provider.tf.json'), JSON.stringify(cfg, null, 2));
}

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

function resFiles(dir) { return fs.readdirSync(dir).filter(f => /^res_.+\.tf\.json$/.test(f)); }
function addressesIn(file) {
  try { const j = JSON.parse(fs.readFileSync(file, 'utf8')); const out = []; for (const [t, m] of Object.entries(j.resource || {})) for (const n of Object.keys(m)) out.push(`${t}.${n}`); return out; } catch (e) { return []; }
}
async function stateList(dir, token) {
  if (!fs.existsSync(path.join(dir, 'terraform.tfstate'))) return [];
  const r = await run(['state', 'list'], dir, token, 60000);
  return r.code === 0 ? r.stdout.split(/\r?\n/).map(s => s.trim()).filter(Boolean) : [];
}

function pendingMeta(dir) { try { return JSON.parse(fs.readFileSync(path.join(dir, 'pending.json'), 'utf8')); } catch (e) { return null; } }
function clearPlan(dir) { for (const f of ['pending.tfplan', 'pending.json']) { try { fs.unlinkSync(path.join(dir, f)); } catch (e) { } } }

function summarize(planJson, expected) {
  const counts = { create: 0, update: 0, delete: 0, replace: 0, noop: 0 }, changes = [];
  for (const rc of planJson.resource_changes || []) {
    const a = rc.change.actions.join(',');
    const kind = a === 'create' ? 'create' : a === 'update' ? 'update' : a === 'delete' ? 'delete' : (a === 'delete,create' || a === 'create,delete') ? 'replace' : a === 'no-op' || a === 'read' ? 'noop' : a;
    if (counts[kind] !== undefined) counts[kind]++;
    if (kind !== 'noop') changes.push({ address: rc.address, action: kind, expected: rc.address === expected });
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

function planCreate({ account, url, token, type, label, values }) {
  return withLock(account.id, async () => {
    if (!LABEL_RE.test(label || '')) throw uerr('The Terraform name must start with a letter or underscore and use only letters, numbers, _ and -.');
    const dir = wsDir(account.id);
    if (pendingMeta(dir)) throw uerr('A plan is already waiting for this account. Apply it or discard it first.');
    const address = `${type}.${label}`;
    const existing = resFiles(dir).flatMap(f => addressesIn(path.join(dir, f)));
    if (existing.includes(address)) throw uerr(`${address} already exists in this account's workspace. Pick another Terraform name.`);
    writeProvider(dir, account, url);
    fs.writeFileSync(path.join(dir, 'pending.tf.json'), JSON.stringify({ resource: { [type]: { [label]: values } } }, null, 2));
    const runId = crypto.randomBytes(6).toString('hex');
    const r = await planAndSummarize(dir, token, address);
    if (!r.ok) { try { fs.unlinkSync(path.join(dir, 'pending.tf.json')); } catch (e) { } clearPlan(dir); return { ok: false, step: r.step, output: r.output }; }
    fs.writeFileSync(path.join(dir, 'pending.json'), JSON.stringify({ runId, kind: 'create', address, file: `res_${label}.tf.json`, type, label, created: new Date().toISOString() }));
    return { ok: true, runId, kind: 'create', address, output: r.output, summary: r.summary };
  });
}

function planDestroy({ account, url, token, address }) {
  return withLock(account.id, async () => {
    const dir = wsDir(account.id);
    if (pendingMeta(dir)) throw uerr('A plan is already waiting for this account. Apply it or discard it first.');
    const f = resFiles(dir).find(x => addressesIn(path.join(dir, x)).includes(address));
    if (!f) throw uerr(`${address} isn't managed by this console.`);
    writeProvider(dir, account, url);
    fs.renameSync(path.join(dir, f), path.join(dir, f + '.removing'));
    const runId = crypto.randomBytes(6).toString('hex');
    const r = await planAndSummarize(dir, token, address);
    if (!r.ok) { fs.renameSync(path.join(dir, f + '.removing'), path.join(dir, f)); clearPlan(dir); return { ok: false, step: r.step, output: r.output }; }
    fs.writeFileSync(path.join(dir, 'pending.json'), JSON.stringify({ runId, kind: 'destroy', address, file: f, created: new Date().toISOString() }));
    return { ok: true, runId, kind: 'destroy', address, output: r.output, summary: r.summary };
  });
}

function apply({ account, token, runId }) {
  return withLock(account.id, async () => {
    const dir = wsDir(account.id), meta = pendingMeta(dir);
    if (!meta || meta.runId !== runId) throw uerr('This plan is no longer current. Run the plan again.');
    const r = await run(['apply', '-input=false', '-no-color', 'pending.tfplan'], dir, token);
    const inState = (await stateList(dir, token)).includes(meta.address);
    if (meta.kind === 'create') {
      if (inState) fs.renameSync(path.join(dir, 'pending.tf.json'), path.join(dir, meta.file));
      else { try { fs.unlinkSync(path.join(dir, 'pending.tf.json')); } catch (e) { } }
    } else {
      if (!inState) { try { fs.unlinkSync(path.join(dir, meta.file + '.removing')); } catch (e) { } }
      else fs.renameSync(path.join(dir, meta.file + '.removing'), path.join(dir, meta.file));
    }
    clearPlan(dir);
    return { ok: r.code === 0, kind: meta.kind, address: meta.address, inState, output: r.stdout + (r.code !== 0 ? '\n' + r.stderr : '') };
  });
}

function discard({ account }) {
  const dir = wsDir(account.id), meta = pendingMeta(dir);
  if (meta && meta.kind === 'destroy') { try { fs.renameSync(path.join(dir, meta.file + '.removing'), path.join(dir, meta.file)); } catch (e) { } }
  try { fs.unlinkSync(path.join(dir, 'pending.tf.json')); } catch (e) { }
  clearPlan(dir);
  return { ok: true };
}

async function resources({ account, token }) {
  const dir = wsDir(account.id);
  const managed = resFiles(dir).map(f => ({ file: f, addresses: addressesIn(path.join(dir, f)), config: (() => { try { return JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8')); } catch (e) { return null; } })() }));
  const state = token ? await stateList(dir, token) : [];
  return { managed, state, pending: pendingMeta(dir), folder: dir };
}

module.exports = { tfVersion, terraformPath, fetchSchema, schemaSummary, planCreate, planDestroy, apply, discard, resources, DEFAULT_PROVIDER_VERSION, LABEL_RE };

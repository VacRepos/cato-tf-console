'use strict';
// Cato TF Console - local server. Listens on 127.0.0.1 only. No external dependencies.
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { exec } = require('child_process');
const store = require('./store');
const secrets = require('./secrets');
const cato = require('./cato');
const tf = require('./tf');
const clouds = require('./clouds');
const configs = require('./configs');
const CM = require('../public/cloud-modules');

const PORT = Number(process.env.CTFC_PORT || 8740);
const HOST = '127.0.0.1';
const PUBLIC = path.join(__dirname, '..', 'public');
const SESSION = crypto.randomBytes(24).toString('hex');
const VERSION = require('../package.json').version;
const update = require('./update');
const TODAY = () => new Date().toISOString().slice(0, 10);

// ---------- data ----------
const db = {
  accounts: () => store.readJSON('accounts.json', []),
  saveAccounts: v => store.writeJSON('accounts.json', v),
  keys: () => store.readJSON('keys.json', []),
  saveKeys: v => store.writeJSON('keys.json', v)
};
const publicKey = k => ({ id: k.id, acct: k.acct, label: k.label, perm: k.perm, exp: k.exp || null, ip: k.ip || '', created: k.created, last4: k.last4, lastUsed: k.lastUsed || null, lastTest: k.lastTest || null });
function keyStatus(k) { if (!k.exp) return 'ok'; return k.exp < TODAY() ? 'expired' : 'ok'; }
function touchKey(id, patch) { const ks = db.keys(); const k = ks.find(x => x.id === id); if (k) { Object.assign(k, patch); db.saveKeys(ks); } }
function resolve(acctId, keyId, needWrite) {
  const a = db.accounts().find(x => x.id === String(acctId));
  if (!a) throw httpErr(404, 'That account is not saved.');
  const k = db.keys().find(x => x.id === keyId);
  if (!k) throw httpErr(404, 'That key is not saved.');
  if (k.acct !== a.id && k.acct !== a.parent) throw httpErr(400, `Key "${k.label}" belongs to another account. Pick a key saved for ${a.name}.`);
  if (keyStatus(k) === 'expired') throw httpErr(400, `Key "${k.label}" expired on ${k.exp}. Replace it under Accounts & keys.`);
  if (needWrite && k.perm !== 'Edit') throw httpErr(403, `Key "${k.label}" is read-only. Writing needs a write (Edit) key.`);
  let token;
  try { token = secrets.decrypt(k.enc); } catch (e) { throw httpErr(500, 'This key could not be decrypted on this computer. Replace it under Accounts & keys.'); }
  return { account: a, key: k, token, url: cato.endpointFor(a) };
}
function httpErr(status, message) { const e = new Error(message); e.status = status; return e; }

// ---------- routes ----------
const routes = [];
const route = (method, pattern, fn) => routes.push({ method, re: new RegExp('^' + pattern.replace(/:(\w+)/g, '(?<$1>[^/]+)') + '$'), fn });

route('GET', '/api/state', () => ({
  version: VERSION, dataDir: store.DATA_DIR, secretStore: secrets.method(),
  accounts: db.accounts(), keys: db.keys().map(publicKey), clouds: clouds.all().map(clouds.publicCred),
  jobs: Object.fromEntries([...jobs].filter(([, j]) => !j.done).map(([a, j]) => [a, { runId: j.runId, title: j.title }])),
  settings: { providerVersion: tf.DEFAULT_PROVIDER_VERSION, favCountries: ['US'], ...store.readJSON('settings.json', {}) },
  terraform: tf.tfVersion(), schema: tf.schemaSummary(), regions: cato.REGIONS, catalogSource: cato.CATALOG.source
}));

route('POST', '/api/accounts', b => {
  const id = String(b.id || '').trim(), name = String(b.name || '').trim();
  if (!name) throw httpErr(400, 'Give the account a name.');
  if (!/^\d{1,10}$/.test(id)) throw httpErr(400, 'The account ID is the number from the CMA address bar.');
  const list = db.accounts();
  const existing = list.find(a => a.id === id);
  if (existing && !b.update) throw httpErr(409, `Account ${id} is already saved as ${existing.name}.`);
  if (b.parent && !list.find(a => a.id === String(b.parent))) throw httpErr(400, 'The parent account must be saved first.');
  const env = ['PROD', 'STAGING', 'LAB'].includes(b.env) ? b.env : 'LAB';
  const region = b.baseUrl ? 'Custom' : (cato.REGIONS[b.region] ? b.region : 'Global');
  if (b.baseUrl && !/^https:\/\/[\w.-]+(:\d+)?\/.*$/.test(b.baseUrl)) throw httpErr(400, 'A custom API URL must start with https://');
  const rec = { id, name, env, region, baseUrl: b.baseUrl || '', parent: b.parent ? String(b.parent) : null, created: existing ? existing.created : TODAY() };
  db.saveAccounts(existing ? list.map(a => a.id === id ? rec : a) : [...list, rec]);
  return rec;
});
route('DELETE', '/api/accounts/:id', (b, p) => {
  const id = p.id, list = db.accounts();
  if (list.some(a => a.parent === id)) throw httpErr(400, 'Remove or move the customer accounts under it first.');
  const ws = store.file(path.join('tf', id));
  if (fs.existsSync(path.join(ws, 'terraform.tfstate'))) {
    try { const st = JSON.parse(fs.readFileSync(path.join(ws, 'terraform.tfstate'), 'utf8')); if ((st.resources || []).length) throw httpErr(400, 'This account still has resources managed by Terraform here. Destroy them first, or keep the account.'); } catch (e) { if (e.status) throw e; }
  }
  if (tf.cloudList(id).some(d => d.resources.length)) throw httpErr(400, 'This account still has cloud vSocket sites managed here. Destroy them first under States, or keep the account.');
  db.saveAccounts(list.filter(a => a.id !== id));
  db.saveKeys(db.keys().filter(k => k.acct !== id));
  clouds.removeAccount(id);
  configs.removeAccount(id);
  return { ok: true };
});

route('POST', '/api/keys', b => {
  const a = db.accounts().find(x => x.id === String(b.acct));
  if (!a) throw httpErr(400, 'Save the account first.');
  const label = String(b.label || '').trim(), secret = String(b.secret || '').trim();
  if (!label) throw httpErr(400, 'Name the key so you can tell keys apart.');
  if (secret.length < 16) throw httpErr(400, 'Paste the full key value from the CMA.');
  if (b.exp && !/^\d{4}-\d{2}-\d{2}$/.test(b.exp)) throw httpErr(400, 'Expiry must be a date, or choose Never.');
  const k = { id: 'k_' + crypto.randomBytes(6).toString('hex'), acct: a.id, label, perm: b.perm === 'Edit' ? 'Edit' : 'View', exp: b.exp || null, ip: String(b.ip || '').trim(), created: TODAY(), last4: secret.slice(-4), enc: secrets.encrypt(secret) };
  db.saveKeys([...db.keys(), k]);
  store.appendHistory({ acct: a.id, mode: 'admin', what: `Key added: ${label} (${k.perm === 'Edit' ? 'write' : 'read-only'}, …${k.last4})`, ok: true });
  return publicKey(k);
});
route('POST', '/api/keys/:id/replace', (b, p) => {
  const secret = String(b.secret || '').trim();
  if (secret.length < 16) throw httpErr(400, 'Paste the full key value from the CMA.');
  const ks = db.keys(), k = ks.find(x => x.id === p.id); if (!k) throw httpErr(404, 'Key not found.');
  k.enc = secrets.encrypt(secret); k.last4 = secret.slice(-4); k.lastTest = null;
  if (b.exp !== undefined) k.exp = b.exp || null;
  db.saveKeys(ks);
  store.appendHistory({ acct: k.acct, mode: 'admin', what: `Key replaced: ${k.label} (now …${k.last4})`, ok: true });
  return publicKey(k);
});
// Change a key's details (not its value): name, permission, expiry, IP allowlist note.
route('POST', '/api/keys/:id/edit', (b, p) => {
  const ks = db.keys(), k = ks.find(x => x.id === p.id); if (!k) throw httpErr(404, 'Key not found.');
  const label = b.label !== undefined ? String(b.label).trim() : k.label;
  if (!label) throw httpErr(400, 'Name the key so you can tell keys apart.');
  if (b.exp && !/^\d{4}-\d{2}-\d{2}$/.test(b.exp)) throw httpErr(400, 'Expiry must be a date, or choose Never.');
  const before = k.perm, changes = [];
  if (label !== k.label) { changes.push(`renamed from ${k.label}`); k.label = label; }
  if (b.perm !== undefined) { const perm = b.perm === 'Edit' ? 'Edit' : 'View'; if (perm !== before) { changes.push(`now ${perm === 'Edit' ? 'write' : 'read-only'} (was ${before === 'Edit' ? 'write' : 'read-only'})`); k.perm = perm; } }
  if (b.exp !== undefined && (b.exp || null) !== k.exp) { changes.push(`expiry ${b.exp || 'never'}`); k.exp = b.exp || null; }
  if (b.ip !== undefined && String(b.ip).trim() !== (k.ip || '')) { changes.push('IP allowlist note updated'); k.ip = String(b.ip).trim(); }
  db.saveKeys(ks);
  if (changes.length) store.appendHistory({ acct: k.acct, mode: 'admin', what: `Key changed: ${k.label} (…${k.last4}): ${changes.join(', ')}`, ok: true });
  return publicKey(k);
});
route('DELETE', '/api/keys/:id', (b, p) => {
  const ks = db.keys(), k = ks.find(x => x.id === p.id); if (!k) throw httpErr(404, 'Key not found.');
  db.saveKeys(ks.filter(x => x.id !== p.id));
  store.appendHistory({ acct: k.acct, mode: 'admin', what: `Key removed: ${k.label} (…${k.last4})`, ok: true });
  return { ok: true };
});
route('POST', '/api/keys/:id/test', async (b, p) => {
  const k = db.keys().find(x => x.id === p.id); if (!k) throw httpErr(404, 'Key not found.');
  const a = db.accounts().find(x => x.id === String(b.acct || k.acct));
  const token = secrets.decrypt(k.enc);
  const r = await cato.testKey(a, token, a.parent);
  touchKey(k.id, { lastTest: { at: new Date().toISOString(), ok: r.ok, message: r.message }, ...(r.ok ? { lastUsed: new Date().toISOString() } : {}) });
  return r;
});

route('POST', '/api/read', async b => {
  const ctx = resolve(b.acct, b.key, false);
  const r = await cato.runQuery(b.op, b.variables, ctx.account, ctx.token);
  touchKey(ctx.key.id, { lastUsed: new Date().toISOString() });
  if (!b.quiet) store.appendHistory({ acct: ctx.account.id, mode: 'read', what: b.title || b.op, result: r.ok ? `OK · ${r.ms} ms` : 'Failed: ' + ((r.errors || [])[0] || {}).message, ok: r.ok });
  return r;
});

route('POST', '/api/tf/schema', async () => {
  const r = await tf.fetchSchema();
  store.appendHistory({ mode: 'admin', what: 'Fetched Cato provider schema', result: r.ok ? `${r.resourceCount} resources, provider ${r.providerVersion}` : `Failed at ${r.step}`, ok: r.ok });
  return r;
});
route('GET', '/api/tf/schema', () => store.readJSON('provider-schema.json', null));
route('POST', '/api/tf/plan', async b => {
  const ctx = resolve(b.acct, b.key, true);
  const r = await tf.planCreate({ account: ctx.account, url: ctx.url, token: ctx.token, type: b.type, label: b.label, values: b.values || {} });
  rememberForm(ctx.account.id, r, b);
  if (!r.ok) store.appendHistory({ acct: ctx.account.id, mode: 'write', what: `Plan ${b.type}.${b.label}`, result: `Failed at ${r.step}`, ok: false });
  return r;
});
route('POST', '/api/tf/plan-run', async b => {
  const ctx = resolve(b.acct, b.key, true);
  const r = await tf.planDeployment({ account: ctx.account, url: ctx.url, token: ctx.token, name: b.name, resources: b.resources, meta: b.meta && typeof b.meta === 'object' ? { template: String(b.meta.template || ''), templateName: String(b.meta.templateName || '').slice(0, 120), rows: Number(b.meta.rows) || null, source: b.meta.source === 'csv' ? 'csv' : 'template' } : null });
  rememberForm(ctx.account.id, r, b);
  if (!r.ok) store.appendHistory({ acct: ctx.account.id, mode: 'write', what: `Plan run ${b.name}`, result: `Failed at ${r.step}`, ok: false });
  return r;
});
route('POST', '/api/tf/plan-destroy', async b => {
  const ctx = resolve(b.acct, b.key, true);
  return tf.planDestroy({ account: ctx.account, url: ctx.url, token: ctx.token, address: b.address, file: b.file });
});
route('POST', '/api/tf/forget', async b => {
  const ctx = resolve(b.acct, b.key, true);
  const r = await tf.forget({ account: ctx.account, token: ctx.token, addresses: b.addresses });
  store.appendHistory({ acct: ctx.account.id, mode: 'write', what: `Stopped managing ${r.removed.join(', ')}`, result: 'Removed from Terraform; nothing changed in Cato', ok: true });
  return r;
});
route('POST', '/api/tf/config', b => {
  const a = db.accounts().find(x => x.id === String(b.acct)); if (!a) throw httpErr(404, 'Account not found.');
  return tf.resourceConfig({ account: a, address: String(b.address || '') });
});
route('POST', '/api/tf/plan-update', async b => {
  const ctx = resolve(b.acct, b.key, true);
  const r = await tf.planUpdate({ account: ctx.account, url: ctx.url, token: ctx.token, address: String(b.address || ''), values: b.values || {} });
  if (!r.ok) store.appendHistory({ acct: ctx.account.id, mode: 'write', what: `Plan update ${b.address}`, result: `Failed at ${r.step}`, ok: false });
  return r;
});
route('POST', '/api/tf/state', b => {
  const a = db.accounts().find(x => x.id === String(b.acct)); if (!a) throw httpErr(404, 'Account not found.');
  return tf.stateView({ account: a });
});

// ---------- cloud credentials (per account) and cloud vSocket deployments ----------
function credFor(acctId, credId, region) {
  const c = clouds.get(String(credId || ''));
  if (!c) throw httpErr(400, 'Pick saved cloud credentials for this account (Accounts & keys › Cloud credentials).');
  if (c.acct !== String(acctId)) throw httpErr(400, `Credentials “${c.name}” belong to another account.`);
  if (c.expires && c.expires < TODAY()) throw httpErr(400, `The client secret of “${c.name}” expired on ${c.expires}. Replace it under Accounts & keys.`);
  const e = clouds.envFor(c, region);
  return { id: c.id, cloud: c.cloud, name: c.name, env: e.env, hide: e.hide, project: e.project, subscriptionId: e.subscriptionId };
}
const cloudUsers = c => tf.cloudList(c.acct).filter(d => d.credId === c.id && d.resources.length).map(d => d.name);
route('POST', '/api/clouds', b => {
  const a = db.accounts().find(x => x.id === String(b.acct)); if (!a) throw httpErr(400, 'Save the account first.');
  const c = clouds.add(a.id, b);
  store.appendHistory({ acct: a.id, mode: 'admin', what: `Cloud credentials added: ${c.name} (${CM.CLOUDS[c.cloud].name})`, ok: true });
  return clouds.publicCred(c);
});
route('POST', '/api/clouds/:id/edit', (b, p) => {
  const c = clouds.update(p.id, b);
  store.appendHistory({ acct: c.acct, mode: 'admin', what: `Cloud credentials changed: ${c.name}${b.values && Object.keys(b.values).some(k => b.values[k]) ? ' (new values)' : ''}`, ok: true });
  return clouds.publicCred(c);
});
route('DELETE', '/api/clouds/:id', (b, p) => {
  const c = clouds.get(p.id); if (!c) throw httpErr(404, 'Those credentials are no longer saved.');
  const used = cloudUsers(c);
  if (used.length) throw httpErr(400, `Used by ${used.join(', ')}. Destroy ${used.length === 1 ? 'that deployment' : 'those deployments'} under States first, or the console can't change or remove ${used.length === 1 ? 'it' : 'them'} later.`);
  clouds.remove(p.id);
  store.appendHistory({ acct: c.acct, mode: 'admin', what: `Cloud credentials removed: ${c.name}`, ok: true });
  return { ok: true };
});
route('POST', '/api/clouds/:id/test', async (b, p) => {
  const c = clouds.get(p.id); if (!c) throw httpErr(404, 'Those credentials are no longer saved.');
  const region = b.region && (CM.REGIONS[c.cloud] || []).some(([r]) => r === b.region) ? b.region : undefined;
  const r = await clouds.test(p.id, region);
  store.appendHistory({ acct: c.acct, mode: 'admin', what: `Tested cloud credentials ${c.name}`, result: r.message, ok: r.ok });
  return r;
});
route('POST', '/api/clouds/:id/azure-terms', async (b, p) => {
  const c = clouds.get(p.id); if (!c || c.cloud !== 'azure') throw httpErr(404, 'Those Azure credentials are no longer saved.');
  await clouds.acceptAzureTerms(c);
  store.appendHistory({ acct: c.acct, mode: 'admin', what: `Accepted the Cato vSocket image terms in Azure (${c.name})`, ok: true });
  return clouds.test(p.id);
});
route('POST', '/api/cloud/plan', async b => {
  const ctx = resolve(b.acct, b.key, true), mod = CM.MODULES[b.module];
  if (!mod) throw httpErr(400, 'Unknown cloud module.');
  const cred = credFor(ctx.account.id, b.cred, CM.regionOf(b.module, b.values || {}));
  const r = await tf.planCloud({ account: ctx.account, url: ctx.url, token: ctx.token, name: String(b.name || ''), modId: b.module, values: b.values || {}, cred });
  rememberForm(ctx.account.id, r, b);
  if (r.ok) clouds.touch(cred.id, { lastUsed: new Date().toISOString() });
  else store.appendHistory({ acct: ctx.account.id, mode: 'write', what: `Plan ${mod.title}: ${b.name}`, result: `Failed at ${r.step}`, ok: false });
  return r;
});
route('POST', '/api/cloud/plan-destroy', async b => {
  const ctx = resolve(b.acct, b.key, true), d = tf.cloudList(ctx.account.id).find(x => x.name === b.name);
  if (!d) throw httpErr(404, `There is no cloud deployment called ${b.name} in this account.`);
  const cred = credFor(ctx.account.id, b.cred || d.credId, d.region);
  return tf.planCloudDestroy({ account: ctx.account, url: ctx.url, token: ctx.token, name: d.name, cred });
});

route('POST', '/api/cloud/plan-resume', async b => {
  const ctx = resolve(b.acct, b.key, true), d = tf.cloudList(ctx.account.id).find(x => x.name === b.name);
  if (!d) throw httpErr(404, `There is no cloud deployment called ${b.name} in this account.`);
  const cred = credFor(ctx.account.id, b.cred || d.credId, d.region);
  return tf.planCloudResume({ account: ctx.account, url: ctx.url, token: ctx.token, name: d.name, cred });
});

// Templates: shared by all accounts. Each item is one Terraform resource with prefilled values.
const TPL_ID = /^[a-z0-9]{6,24}$/;
function cleanTemplate(t) {
  const name = String(t.name || '').trim().slice(0, 80);
  if (!name) throw httpErr(400, 'Give the template a name.');
  const items = (Array.isArray(t.items) ? t.items : []).slice(0, 50).map(i => ({ label: String(i.label || ''), type: String(i.type || ''), values: i.values && typeof i.values === 'object' ? Object.fromEntries(Object.entries(i.values).filter(([k, v]) => typeof v === 'string' && v !== '').slice(0, 500)) : {} }));
  for (const i of items) {
    if (!/^[a-zA-Z_][a-zA-Z0-9_-]{0,40}$/.test(i.label)) throw httpErr(400, `“${i.label}” isn't a valid item name. Use letters, numbers, _ and -, starting with a letter or _.`);
    if (!/^cato_[a-z0-9_]+$/.test(i.type)) throw httpErr(400, `Unknown resource type ${i.type}.`);
  }
  if (new Set(items.map(i => i.label)).size !== items.length) throw httpErr(400, 'Each resource in a template needs its own name.');
  return { name, description: String(t.description || '').slice(0, 500), items };
}
route('GET', '/api/templates', () => store.readJSON('templates.json', []));
route('POST', '/api/templates', b => {
  const list = store.readJSON('templates.json', []), clean = cleanTemplate(b), now = new Date().toISOString();
  let t = b.id ? list.find(x => x.id === b.id) : null;
  if (b.id && !t) throw httpErr(404, 'That template no longer exists.');
  if (t) Object.assign(t, clean, { updated: now });
  else { t = { id: require('crypto').randomBytes(6).toString('hex'), ...clean, created: now, updated: now }; list.push(t); }
  store.writeJSON('templates.json', list);
  return t;
});
route('DELETE', '/api/templates/:id', (b, p) => {
  const list = store.readJSON('templates.json', []);
  if (!TPL_ID.test(p.id) || !list.some(x => x.id === p.id)) throw httpErr(404, 'Template not found.');
  store.writeJSON('templates.json', list.filter(x => x.id !== p.id));
  return { ok: true };
});
// HA vSocket applies take 20+ minutes, so they run as a job: the page polls /api/tf/job for each step.
const jobs = new Map();
const HA_STEPS = [['p1', 'Create the network, the Cato site and the primary vSocket'], ['r1', 'Reboot the primary once (AWS)'], ['w1', 'Wait for the primary to connect to Cato'], ['a2', 'Add the secondary vSocket in Cato'], ['p2', 'Create the secondary vSocket'], ['r2', 'Reboot the secondary once (AWS)'], ['w2', 'Wait for the secondary to connect'], ['p3', 'Add routed ranges and the license']];
const publicJob = j => j && { runId: j.runId, title: j.title, started: j.started, ended: j.ended || null, done: !!j.done, steps: j.steps, result: j.done ? j.result : null, error: j.error || null };
route('GET', '/api/tf/job', (b, p, url) => publicJob(jobs.get(String(url.searchParams.get('acct') || ''))) || { none: true });
route('POST', '/api/tf/apply', async b => {
  const ctx = resolve(b.acct, b.key, true);
  if (ctx.account.env === 'PROD' && String(b.confirm || '').trim() !== ctx.account.name) throw httpErr(400, `Type the account name "${ctx.account.name}" to apply to Production.`);
  const pend = tf.pendingFor(ctx.account), cm = pend && pend.cloud ? (tf.cloudList(ctx.account.id).find(d => d.name === pend.cloud) || {}) : null;
  const cred = cm ? credFor(ctx.account.id, pend.credId || cm.credId, cm.region) : undefined;
  if (pend && pend.runId === b.runId && tf.isHaPlan(ctx.account, pend)) {
    const running = jobs.get(ctx.account.id);
    if (running && !running.done) throw httpErr(409, 'An HA deployment is already being applied in this account.');
    const job = { runId: b.runId, title: pend.address, started: new Date().toISOString(), steps: HA_STEPS.map(([id, label]) => ({ id, label, state: 'wait', detail: '' })) };
    jobs.set(ctx.account.id, job);
    const c = clouds.get(cred.id);
    const ops = {
      step: (id, state, detail) => { const s = job.steps.find(x => x.id === id); if (s) { s.state = state; s.detail = detail || ''; if (state === 'run' && !s.started) s.started = new Date().toISOString(); } },
      siteStatus: siteId => cato.haSite(ctx.account, ctx.token, siteId),
      addSecondary: (kind, siteId, input) => cato.addSecondary(ctx.account, ctx.token, kind, siteId, input),
      reboot: id => clouds.rebootAws(c, cm.region, id)
    };
    tf.apply({ account: ctx.account, token: ctx.token, runId: b.runId, cred, ha: ops }).then(r => {
      touchKey(ctx.key.id, { lastUsed: new Date().toISOString() });
      store.appendHistory({ acct: ctx.account.id, mode: 'write', what: `Create ${r.address}`, result: r.ok ? 'Applied (HA, in steps)' : `Stopped part way${r.kept.length ? ` (${r.kept.length} in state; Finish deployment on States)` : ''}`, ok: r.ok });
      job.result = r;
      afterApply(ctx.account, pend, cm, b, r);
    }).catch(e => { job.error = e.message; job.result = { ok: false, kind: 'create', address: pend.address, output: e.message, kept: [], failed: [] }; })
      .finally(() => { job.done = true; job.ended = new Date().toISOString(); for (const s of job.steps) if (s.state === 'run') s.state = job.result && job.result.ok ? 'done' : 'fail'; });
    return { job: true, runId: b.runId };
  }
  const r = await tf.apply({ account: ctx.account, token: ctx.token, runId: b.runId, cred });
  touchKey(ctx.key.id, { lastUsed: new Date().toISOString() });
  // Cato's AWS module reboots a new vSocket once, about 15 seconds after it starts.
  if (cm && r.ok && r.kind === 'create' && r.cloudType === 'aws' && r.instances.length) {
    await new Promise(ok => setTimeout(ok, Number(process.env.CTFC_REBOOT_WAIT_MS || 15000)));
    const c = clouds.get(cred.id);
    for (const id of r.instances) {
      try { await clouds.rebootAws(c, r.region, id); r.output += `\nRebooted ${id} once, as Cato's module does after creating the vSocket.`; }
      catch (e) { r.output += `\nCouldn't reboot ${id} (${e.message}). Reboot it once in the EC2 console so the vSocket picks up all three network interfaces.`; r.rebootFailed = true; }
    }
  }
  store.appendHistory({ acct: ctx.account.id, mode: 'write', what: `${r.kind === 'destroy' ? 'Destroy' : r.kind === 'update' ? 'Update' : 'Create'} ${r.address}`, result: r.ok ? 'Applied' : `Apply failed${r.kept && r.kept.length ? ` (${r.kept.length} kept in state)` : ''}`, ok: r.ok });
  afterApply(ctx.account, pend, cm, b, r);
  return r;
});
route('POST', '/api/tf/discard', b => { const a = db.accounts().find(x => x.id === String(b.acct)); if (!a) throw httpErr(404, 'Account not found.'); planForms.delete(a.id); return tf.discard({ account: a }); });

// ---------- saved configs ----------
// A plan made from a saved config remembers it (in memory) until the apply, so the config can
// record the deploy and, if it keeps itself up to date, take the values that were deployed.
const planForms = new Map();
function rememberForm(acctId, r, b) {
  planForms.delete(acctId);
  if (r && r.ok && r.runId && b.configId) planForms.set(acctId, { runId: r.runId, configId: String(b.configId), form: b.form && typeof b.form === 'object' ? b.form : null });
}
function afterApply(account, pend, cm, b, r) {
  try {
    const pf = planForms.get(account.id); planForms.delete(account.id);
    if (!r || !r.ok || !pend) return;
    if (r.kind === 'create' && pf && pf.runId === b.runId) configs.deployed(pf.configId, account.id, pf.form, `Deployed: ${r.address}`);
    if (r.kind !== 'destroy') return;
    // Destroying a cloud deployment can keep its values as a saved config (on by default).
    if (pend.cloud && cm && cm.values && b.keepConfig) {
      const has = configs.list(account.id).some(c => c.kind === 'cloud' && c.type === cm.module && c.label === pend.cloud);
      if (!has) {
        const base = cm.siteName || pend.cloud, taken = n => configs.list(account.id).some(c => c.name.toLowerCase() === n.toLowerCase());
        let name = base; for (let i = 2; taken(name) && i < 50; i++) name = `${base} (${i})`;
        configs.create({ kind: 'cloud', type: cm.module, typeName: cm.title, name, label: pend.cloud, credId: cm.credId, values: cm.values, scope: 'account', keepUpdated: true }, account.id, { auto: true, what: `Kept when ${pend.cloud} was destroyed` });
      }
    }
    const view = tf.stateView({ account });
    configs.destroyed(account.id, c => {
      if (configs.statusOf(c, view).deployed) return false;
      if (pend.cloud) return c.kind === 'cloud' && c.label === pend.cloud && (!cm || c.type === cm.module);
      if (c.kind === 'single') return (pend.addresses || []).includes(`${c.type}.${c.label}`);
      if (c.kind === 'template') return pend.file === `dep_${c.label}.tf.json`;
      return false;
    }, `Destroyed: ${r.address}`);
  } catch (e) { console.error('saved configs:', e.message); }
}
const configAcct = id => { const a = db.accounts().find(x => x.id === String(id || '')); if (!a) throw httpErr(404, 'Account not found.'); return a; };
route('GET', '/api/configs', (b, p, url) => {
  const a = configAcct(url.searchParams.get('acct'));
  let view = null; try { view = tf.stateView({ account: a }); } catch (e) { }
  return configs.list(a.id).map(c => ({ ...c, status: configs.statusOf(c, view) }));
});
route('POST', '/api/configs', b => configs.create(b, configAcct(b.acct).id));
route('POST', '/api/configs/:id/edit', (b, p) => configs.update(p.id, b, configAcct(b.acct).id));
route('POST', '/api/configs/:id/duplicate', (b, p) => configs.duplicate(p.id, b.name, configAcct(b.acct).id));
route('DELETE', '/api/configs/:id', (b, p, url) => { const c = configs.remove(p.id, configAcct(url.searchParams.get('acct') || b.acct).id); return { ok: true, name: c.name }; });
route('POST', '/api/tf/resources', async b => {
  const a = db.accounts().find(x => x.id === String(b.acct)); if (!a) throw httpErr(404, 'Account not found.');
  let token = null; try { if (b.key) token = resolve(b.acct, b.key, false).token; } catch (e) { }
  return tf.resources({ account: a, token });
});

route('POST', '/api/settings', b => {
  const s = store.readJSON('settings.json', {});
  if (b.tfPath !== undefined) { if (b.tfPath && !fs.existsSync(b.tfPath)) throw httpErr(400, 'No file at that path.'); s.tfPath = b.tfPath; }
  if (b.providerVersion !== undefined) s.providerVersion = String(b.providerVersion).trim() || undefined;
  if (b.updateCheck !== undefined) s.updateCheck = !!b.updateCheck;
  if (b.updateSkip !== undefined) s.updateSkip = String(b.updateSkip || '') || undefined;
  if (b.favCountries !== undefined) s.favCountries = (Array.isArray(b.favCountries) ? b.favCountries : []).map(String).filter(c => /^[A-Z]{2}$/.test(c)).slice(0, 50);
  // CSV column picks per generator ("w:<type>", "tpl:<id>", "r:<query>"): a patch, null removes one.
  if (b.csvCols && typeof b.csvCols === 'object') {
    const cur = s.csvCols && typeof s.csvCols === 'object' ? s.csvCols : {};
    for (const [k, v] of Object.entries(b.csvCols).slice(0, 50)) {
      if (!/^[\w:.\-]{1,200}$/.test(k)) continue;
      if (v === null) delete cur[k]; else if (Array.isArray(v)) cur[k] = v.map(String).filter(c => c.length <= 300).slice(0, 500);
    }
    s.csvCols = cur;
  }
  store.writeJSON('settings.json', s);
  return { ok: true, settings: s, terraform: tf.tfVersion() };
});
route('POST', '/api/tf/install', async b => {
  const r = await require('./terraform-install').install(path.join(__dirname, '..'), b.version || undefined);
  store.appendHistory({ acct: null, mode: 'setup', what: `Download Terraform ${r.version}`, result: 'Installed, checksum OK', ok: true });
  return { ...r, terraform: tf.tfVersion() };
});
// Stops the console (used by the Stop button; on a Mac the app runs without a window).
route('POST', '/api/shutdown', () => { setTimeout(() => process.exit(0), 300); return { ok: true }; });
route('GET', '/api/update', () => ({ ...update.status(), auto: store.readJSON('settings.json', {}).updateCheck !== false }));
route('POST', '/api/update/check', () => update.check());
route('POST', '/api/update/apply', async () => {
  const r = await update.apply();
  store.appendHistory({ acct: null, mode: 'setup', what: `Update ${r.from} → ${r.to}`, result: 'Installed, restarting', ok: true });
  setTimeout(() => process.exit(update.RESTART_CODE), 600);
  return { ...r, restarting: true };
});
route('GET', '/api/history', () => store.readHistory(500));
route('GET', '/api/public-ip', async () => {
  try { const r = await fetch('https://api.ipify.org?format=json', { signal: AbortSignal.timeout(8000) }); return await r.json(); }
  catch (e) { return { ip: null, error: e.message }; }
});

// ---------- http plumbing ----------
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.pdf': 'application/pdf' };
function send(res, status, body, type) {
  res.writeHead(status, { 'Content-Type': type || 'application/json', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer' });
  res.end(typeof body === 'string' || Buffer.isBuffer(body) ? body : JSON.stringify(body));
}
function readBody(req) {
  return new Promise((ok, bad) => { let d = ''; req.on('data', c => { d += c; if (d.length > 5e6) { bad(httpErr(413, 'Request too large')); req.destroy(); } }); req.on('end', () => { try { ok(d ? JSON.parse(d) : {}); } catch (e) { bad(httpErr(400, 'Bad JSON')); } }); });
}
const server = http.createServer(async (req, res) => {
  // Only this computer, only this app: block DNS-rebinding and other websites.
  const host = String(req.headers.host || '');
  if (host !== `127.0.0.1:${PORT}` && host !== `localhost:${PORT}`) return send(res, 403, { error: 'Forbidden host' });
  const url = new URL(req.url, `http://${host}`);
  if (url.pathname.startsWith('/api/')) {
    if (req.headers['x-console-token'] !== SESSION) return send(res, 403, { error: 'Missing session token. Reload the page.' });
    const r = routes.find(x => x.method === req.method && x.re.test(url.pathname));
    if (!r) return send(res, 404, { error: 'Not found' });
    try {
      const body = req.method === 'GET' ? {} : await readBody(req);
      const out = await r.fn(body, url.pathname.match(r.re).groups || {}, url);
      return send(res, 200, out);
    } catch (e) {
      if (!e.status) console.error(e);
      return send(res, e.status || 500, { error: e.message || 'Server error' });
    }
  }
  const cat = url.pathname.match(/^\/catalog\/(read|enums|geo|inputs)\.json$/);
  if (cat) return send(res, 200, fs.readFileSync(path.join(__dirname, '..', 'catalog', cat[1] + '.json')), MIME['.json']);
  let p = url.pathname === '/' ? '/index.html' : url.pathname;
  const fp = path.normalize(path.join(PUBLIC, p));
  if (!fp.startsWith(PUBLIC) || !fs.existsSync(fp) || fs.statSync(fp).isDirectory()) return send(res, 404, 'Not found', 'text/plain');
  let body = fs.readFileSync(fp);
  if (p === '/index.html') body = body.toString('utf8').replace('__SESSION__', SESSION);
  send(res, 200, body, MIME[path.extname(fp)] || 'application/octet-stream');
});

// Plans saved before a restart hold variable values, so they are discarded on startup.
function cleanupStalePlans() {
  const root = store.file('tf');
  if (!fs.existsSync(root)) return;
  for (const id of fs.readdirSync(root)) { if (id.startsWith('_')) continue; try { tf.discard({ account: { id } }); } catch (e) { } }
}

if (require.main === module) {
  try { secrets.loadMaster(); } catch (e) { console.error('Could not open the key store:', e.message); process.exit(1); }
  cleanupStalePlans();
  if (!process.env.CTFC_NO_UPDATE_CHECK) update.schedule(() => store.readJSON('settings.json', {}).updateCheck !== false);
  server.listen(PORT, HOST, () => {
    const u = `http://127.0.0.1:${PORT}/`;
    console.log(`\n  Cato TF Console ${VERSION}\n  Open: ${u}\n  Data: ${store.DATA_DIR}\n  Keys: encrypted (${secrets.method()})\n  Terraform: ${(t => t.found ? t.version + ' at ' + t.path : 'not found - run setup.bat')(tf.tfVersion())}\n  Press Ctrl+C to stop.\n`);
    if (!process.env.CTFC_NO_BROWSER) { const cmd = process.platform === 'win32' ? `start "" "${u}"` : process.platform === 'darwin' ? `open "${u}"` : `xdg-open "${u}"`; exec(cmd, () => { }); }
  });
  server.on('error', e => {
    if (e.code !== 'EADDRINUSE') { console.error(e.message); process.exit(1); }
    // Started twice (e.g. the icon double-clicked again): if it's the console, just open it.
    const u = `http://127.0.0.1:${PORT}/`;
    fetch(u, { signal: AbortSignal.timeout(3000) }).then(r => r.text()).then(t => {
      if (!/console-token/.test(t)) throw new Error('other');
      console.log(`\n  The console is already running. Opening ${u}\n`);
      if (!process.env.CTFC_NO_BROWSER) exec(process.platform === 'win32' ? `start "" "${u}"` : process.platform === 'darwin' ? `open "${u}"` : `xdg-open "${u}"`, () => { });
      setTimeout(() => process.exit(0), 500);
    }).catch(() => { console.error(`Port ${PORT} is in use by another program. Set CTFC_PORT to use another port.`); process.exit(1); });
  });
}
module.exports = { server, SESSION, PORT };

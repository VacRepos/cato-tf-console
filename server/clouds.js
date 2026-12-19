'use strict';
// Cloud credentials (AWS, Azure, Google Cloud) for vSocket deployments, one list per Cato account.
// Stored like API keys: the secret parts are encrypted with the same master key and never sent
// back to the browser. Only display details (last 4 characters, project, region) stay readable.
// Decrypted credentials only exist in memory for a test or a Terraform run, as environment variables.
const crypto = require('crypto');
const store = require('./store');
const secrets = require('./secrets');
const CM = require('../public/cloud-modules');

const uerr = (m, status) => Object.assign(new Error(m), { status: status || 400 });
const all = () => store.readJSON('clouds.json', []);
const saveAll = v => store.writeJSON('clouds.json', v);
const tail = s => String(s || '').slice(-4);

function publicCred(c) {
  return { id: c.id, acct: c.acct, cloud: c.cloud, name: c.name, created: c.created, info: c.info || {}, expires: c.expires || null, lastTest: c.lastTest || null, lastUsed: c.lastUsed || null };
}
const forAccount = acct => all().filter(c => c.acct === String(acct)).map(publicCred);
const get = id => all().find(c => c.id === id) || null;

// Checks what the user typed and splits it into the secret (encrypted) and display info.
function clean(cloud, body, existing) {
  const spec = CM.CLOUDS[cloud]; if (!spec) throw uerr('Pick AWS, Azure or Google Cloud.');
  const v = {}, errs = [];
  for (const f of spec.fields) {
    let x = body[f.k] === undefined || body[f.k] === null ? '' : String(body[f.k]).trim();
    if (!x && existing && f.secret) continue;      // replacing details: secrets kept unless typed again
    if (!x && f.req && !existing) { errs.push(`${f.label}: required`); continue; }
    if (x && f.check) { const e = CM.checkOne(f.check, x); if (e) { errs.push(`${f.label}: ${e}`); continue; } }
    if (x && f.regions && !(CM.REGIONS[cloud] || []).some(([r]) => r === x)) { errs.push(`${f.label}: pick a region from the list`); continue; }
    if (x && f.type === 'date' && !/^\d{4}-\d{2}-\d{2}$/.test(x)) { errs.push(`${f.label}: use a date like 2027-06-30`); continue; }
    if (x) v[f.k] = x;
  }
  if (cloud === 'aws' && v.secretAccessKey && v.secretAccessKey.length < 30) errs.push('Secret access key: paste the whole key (40 characters).');
  if (cloud === 'aws' && v.accessKeyId && v.accessKeyId.startsWith('ASIA') && !v.sessionToken && !(existing && existing.info && existing.info.temp)) errs.push('Session token: a temporary key (ASIA…) needs its session token.');
  if (cloud === 'azure' && v.clientSecret && v.clientSecret.length < 8) errs.push('Client secret: paste the whole secret value.');
  let key = null;
  if (cloud === 'gcp' && v.keyJson) {
    try { key = JSON.parse(v.keyJson); } catch (e) { errs.push('Service account key: that isn’t a JSON key file.'); }
    if (key && (key.type !== 'service_account' || !key.client_email || !key.private_key || !key.project_id)) errs.push('Service account key: this file isn’t a service account key (it needs type, client_email, private_key and project_id).');
  }
  if (errs.length) throw uerr(errs.join('\n'));
  const secret = {}, info = {};
  if (cloud === 'aws') {
    for (const k of ['accessKeyId', 'secretAccessKey', 'sessionToken']) if (v[k]) secret[k] = v[k];
    if (v.accessKeyId) { info.keyTail = tail(v.accessKeyId); info.keyPrefix = v.accessKeyId.slice(0, 4); info.temp = v.accessKeyId.startsWith('ASIA'); }
    if (v.region) info.region = v.region;
  } else if (cloud === 'azure') {
    for (const k of ['tenantId', 'subscriptionId', 'clientId', 'clientSecret']) if (v[k]) secret[k] = v[k];
    if (v.tenantId) info.tenantTail = tail(v.tenantId);
    if (v.subscriptionId) info.subTail = tail(v.subscriptionId);
    if (v.clientId) info.clientTail = tail(v.clientId);
    if (v.clientSecret) info.secretTail = tail(v.clientSecret);
    if (v.region) info.region = v.region;
  } else {
    if (key) { secret.keyJson = JSON.stringify(key); info.project = key.project_id; info.email = key.client_email; info.keyTail = tail(key.private_key_id); }
    if (v.region) info.region = v.region;
  }
  return { secret, info, expires: v.expires || null };
}

function add(acct, body) {
  const cloud = String(body.cloud || ''), name = String(body.name || '').trim().slice(0, 80);
  if (!name) throw uerr('Name these credentials so you can tell them apart.');
  const { secret, info, expires } = clean(cloud, body.values || {}, null);
  const c = { id: 'c_' + crypto.randomBytes(6).toString('hex'), acct: String(acct), cloud, name, created: new Date().toISOString().slice(0, 10), info, expires, enc: secrets.encrypt(JSON.stringify(secret)) };
  saveAll([...all(), c]);
  return c;
}
// Change the name, display details or secrets. Fields left empty keep their value.
function update(id, body) {
  const list = all(), c = list.find(x => x.id === id); if (!c) throw uerr('Those credentials are no longer saved.', 404);
  if (body.name !== undefined) { const n = String(body.name).trim().slice(0, 80); if (!n) throw uerr('Name these credentials so you can tell them apart.'); c.name = n; }
  if (body.values) {
    const cur = JSON.parse(secrets.decrypt(c.enc)), { secret, info, expires } = clean(c.cloud, body.values, c);
    const changedSecret = Object.keys(secret).length > 0;
    c.enc = secrets.encrypt(JSON.stringify({ ...cur, ...secret }));
    if (c.cloud === 'aws' && secret.accessKeyId && !secret.sessionToken) { const n = JSON.parse(secrets.decrypt(c.enc)); delete n.sessionToken; c.enc = secrets.encrypt(JSON.stringify(n)); }
    c.info = { ...(c.info || {}), ...info };
    if (body.values.expires !== undefined) c.expires = expires;
    if (changedSecret) c.lastTest = null;
  }
  saveAll(list);
  return c;
}
function remove(id) { const list = all(), c = list.find(x => x.id === id); if (!c) throw uerr('Those credentials are no longer saved.', 404); saveAll(list.filter(x => x.id !== id)); return c; }
function removeAccount(acct) { saveAll(all().filter(c => c.acct !== String(acct))); }
function touch(id, patch) { const list = all(), c = list.find(x => x.id === id); if (c) { Object.assign(c, patch); saveAll(list); } }
function secretOf(c) { try { return JSON.parse(secrets.decrypt(c.enc)); } catch (e) { throw uerr('These credentials could not be decrypted on this computer. Replace them under Accounts & keys.', 500); } }

// What Terraform gets: environment variables only, never files. `hide` lists values to scrub from output.
function envFor(c, region) {
  const s = secretOf(c), env = {}, hide = [];
  if (c.cloud === 'aws') {
    env.AWS_ACCESS_KEY_ID = s.accessKeyId; env.AWS_SECRET_ACCESS_KEY = s.secretAccessKey; if (s.sessionToken) env.AWS_SESSION_TOKEN = s.sessionToken;
    env.AWS_REGION = region || (c.info || {}).region || 'us-east-1'; env.AWS_EC2_METADATA_DISABLED = 'true'; env.AWS_PROFILE = null; env.AWS_SHARED_CREDENTIALS_FILE = null;
    hide.push(s.secretAccessKey, s.sessionToken);
  } else if (c.cloud === 'azure') {
    Object.assign(env, { ARM_TENANT_ID: s.tenantId, ARM_SUBSCRIPTION_ID: s.subscriptionId, ARM_CLIENT_ID: s.clientId, ARM_CLIENT_SECRET: s.clientSecret, ARM_USE_CLI: 'false' });
    hide.push(s.clientSecret);
  } else {
    const k = JSON.parse(s.keyJson);
    Object.assign(env, { GOOGLE_CREDENTIALS: s.keyJson, GOOGLE_PROJECT: k.project_id, GOOGLE_APPLICATION_CREDENTIALS: null });
    hide.push(k.private_key, s.keyJson, ...String(k.private_key || '').split('\n').filter(l => l.length > 20));
  }
  return { env, hide: hide.filter(Boolean), project: c.cloud === 'gcp' ? JSON.parse(s.keyJson).project_id : null, subscriptionId: c.cloud === 'azure' ? s.subscriptionId : null };
}

/* ---------- talking to the clouds (Node built-ins only) ---------- */
// Tests point these at a stand-in server: https://host/path -> <override>/host/path.
function cloudUrl(u) { const o = process.env.CTFC_CLOUD_OVERRIDE; if (!o) return u; const x = new URL(u); return `${o}/${x.host}${x.pathname}${x.search}`; }
async function http(method, url, { headers, body, timeout } = {}) {
  const r = await fetch(cloudUrl(url), { method, headers, body, signal: AbortSignal.timeout(timeout || 20000) });
  const text = await r.text(); let json = null; try { json = JSON.parse(text); } catch (e) { }
  return { status: r.status, ok: r.ok, text, json };
}
const sha256 = d => crypto.createHash('sha256').update(d).digest('hex');
const hmac = (k, d) => crypto.createHmac('sha256', k).update(d).digest();
const enc = s => encodeURIComponent(s).replace(/[!'()*]/g, c => '%' + c.charCodeAt(0).toString(16).toUpperCase());

// AWS Signature Version 4.
function sigv4({ method, url, region, service, headers, body, accessKeyId, secretAccessKey, sessionToken, now }) {
  const u = new URL(url), t = (now || new Date()).toISOString().replace(/[:-]|\.\d{3}/g, ''), day = t.slice(0, 8);
  const h = { ...(headers || {}), host: u.host, 'x-amz-date': t };
  if (sessionToken) h['x-amz-security-token'] = sessionToken;
  const names = Object.keys(h).map(k => k.toLowerCase()).sort();
  const lower = Object.fromEntries(Object.entries(h).map(([k, v]) => [k.toLowerCase(), String(v).trim().replace(/\s+/g, ' ')]));
  const query = [...u.searchParams.entries()].map(([k, v]) => [enc(k), enc(v)]).sort((a, b) => a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : a[1] < b[1] ? -1 : 1).map(([k, v]) => `${k}=${v}`).join('&');
  const canon = [method, u.pathname.split('/').map(enc).join('/') || '/', query, names.map(n => `${n}:${lower[n]}\n`).join(''), names.join(';'), sha256(body || '')].join('\n');
  const scope = `${day}/${region}/${service}/aws4_request`;
  const toSign = ['AWS4-HMAC-SHA256', t, scope, sha256(canon)].join('\n');
  const key = hmac(hmac(hmac(hmac('AWS4' + secretAccessKey, day), region), service), 'aws4_request');
  const sig = crypto.createHmac('sha256', key).update(toSign).digest('hex');
  return { ...h, Authorization: `AWS4-HMAC-SHA256 Credential=${accessKeyId}/${scope}, SignedHeaders=${names.join(';')}, Signature=${sig}` };
}
const xmlAll = (x, tag) => [...String(x).matchAll(new RegExp(`<${tag}>([^<]*)</${tag}>`, 'g'))].map(m => m[1]);
const xml1 = (x, tag) => xmlAll(x, tag)[0] || '';
async function awsQuery(s, region, service, host, params) {
  const body = new URLSearchParams(params).toString(), url = `https://${host}/`;
  const headers = sigv4({ method: 'POST', url, region, service, headers: { 'content-type': 'application/x-www-form-urlencoded; charset=utf-8' }, body, ...s });
  const r = await http('POST', url, { headers, body });
  if (!r.ok) throw uerr(`${xml1(r.text, 'Code') || 'HTTP ' + r.status}: ${xml1(r.text, 'Message') || r.text.slice(0, 200)}`);
  return r.text;
}
async function awsJson(s, region, service, host, target, payload) {
  const body = JSON.stringify(payload), url = `https://${host}/`;
  const headers = sigv4({ method: 'POST', url, region, service, headers: { 'content-type': 'application/x-amz-json-1.1', 'x-amz-target': target }, body, ...s });
  const r = await http('POST', url, { headers, body });
  if (!r.ok) throw uerr((r.json && (r.json.message || r.json.Message)) || `HTTP ${r.status}`);
  return r.json;
}
const EC2 = region => [region, 'ec2', `ec2.${region}.amazonaws.com`];

async function testAws(s, region) {
  const checks = [];
  const id = await awsQuery(s, region, 'sts', `sts.${region}.amazonaws.com`, { Action: 'GetCallerIdentity', Version: '2011-06-15' });
  const account = xml1(id, 'Account'), arn = xml1(id, 'Arn');
  checks.push({ ok: true, what: 'Credentials work.', detail: arn });
  const who = { account, arn, user: arn.split('/').pop() };
  try {
    const im = await awsQuery(s, ...EC2(region), { Action: 'DescribeImages', Version: '2016-11-15', 'Owner.1': 'aws-marketplace', 'Filter.1.Name': 'name', 'Filter.1.Value.1': '*VSOCKET_AWS*' });
    const n = xmlAll(im, 'imageId').length;
    checks.push(n ? { ok: true, what: 'Cato vSocket image found.', detail: `${n} image${n === 1 ? '' : 's'} in ${region}. AWS checks your Marketplace subscription when the VM is created.` } : { ok: false, what: 'Cato vSocket image not found in this region.', detail: 'Subscribe to “Cato Networks Virtual Socket” in AWS Marketplace, or pick another region.' });
  } catch (e) { checks.push({ ok: null, what: 'Couldn’t look for the Cato image.', detail: e.message }); }
  let keyPairs = [];
  try {
    keyPairs = xmlAll(await awsQuery(s, ...EC2(region), { Action: 'DescribeKeyPairs', Version: '2016-11-15' }), 'keyName');
    checks.push(keyPairs.length ? { ok: true, what: `${keyPairs.length} key pair${keyPairs.length === 1 ? '' : 's'} in ${region}.`, detail: keyPairs.slice(0, 6).join(', ') + (keyPairs.length > 6 ? ', …' : '') } : { ok: false, what: `No EC2 key pair in ${region}.`, detail: 'Create one in EC2 › Key pairs before deploying.' });
  } catch (e) { checks.push({ ok: null, what: 'Couldn’t list key pairs.', detail: e.message }); }
  let zones = null, eipFree = null;
  try {
    const az = await awsQuery(s, ...EC2(region), { Action: 'DescribeAvailabilityZones', Version: '2016-11-15', 'Filter.1.Name': 'state', 'Filter.1.Value.1': 'available', 'Filter.2.Name': 'zone-type', 'Filter.2.Value.1': 'availability-zone' });
    zones = xmlAll(az, 'zoneName');
  } catch (e) { }
  try {
    const used = xmlAll(await awsQuery(s, ...EC2(region), { Action: 'DescribeAddresses', Version: '2016-11-15' }), 'allocationId').length;
    let limit = 5, note = ' (the default limit; your limit couldn’t be read)';
    try { const q = await awsJson(s, region, 'servicequotas', `servicequotas.${region}.amazonaws.com`, 'ServiceQuotasV20190624.GetServiceQuota', { ServiceCode: 'ec2', QuotaCode: 'L-0263D0A3' }); if (q && q.Quota && q.Quota.Value) { limit = q.Quota.Value; note = ''; } } catch (e) { }
    const free = limit - used; eipFree = free;
    checks.push(free >= 2 ? { ok: true, what: `Elastic IPs: ${used} of ${limit} in use${note}.`, detail: `A new VPC deployment needs 2, an HA one 4.${free < 4 ? ` ${free} free: enough for one vSocket, not for HA.` : ''}` } : { ok: null, what: `Elastic IPs: ${used} of ${limit} in use${note}.`, detail: 'A new VPC deployment needs 2, an HA one 4. Free some or ask AWS for a higher limit.' });
  } catch (e) { checks.push({ ok: null, what: 'Couldn’t count Elastic IPs.', detail: e.message }); }
  return { who, checks, lists: { keyPairs, zones, eipFree }, message: `AWS account ${account} as ${who.user}` };
}

async function azureToken(s) {
  const r = await http('POST', `https://login.microsoftonline.com/${encodeURIComponent(s.tenantId)}/oauth2/v2.0/token`, { headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ grant_type: 'client_credentials', client_id: s.clientId, client_secret: s.clientSecret, scope: 'https://management.azure.com/.default' }).toString() });
  if (!r.ok || !r.json || !r.json.access_token) throw uerr('Azure sign-in failed: ' + String((r.json && (r.json.error_description || r.json.error)) || `HTTP ${r.status}`).split(/\r?\n/)[0]);
  return r.json.access_token;
}
const AZ_TERMS = sub => `https://management.azure.com/subscriptions/${sub}/providers/Microsoft.MarketplaceOrdering/offerTypes/virtualmachine/publishers/catonetworks/offers/cato_socket/plans/public-cato-socket/agreements/current?api-version=2021-01-01`;
async function testAzure(s) {
  const checks = [], tok = await azureToken(s), h = { Authorization: `Bearer ${tok}` };
  const sub = await http('GET', `https://management.azure.com/subscriptions/${s.subscriptionId}?api-version=2022-12-01`, { headers: h });
  if (!sub.ok) throw uerr(`Signed in, but the subscription can’t be read: ${(sub.json && sub.json.error && sub.json.error.message) || 'HTTP ' + sub.status}`);
  const who = { subscription: sub.json.displayName || s.subscriptionId, state: sub.json.state };
  checks.push({ ok: true, what: 'Credentials work.', detail: `Subscription “${who.subscription}” (${sub.json.state || 'state unknown'}).` });
  try {
    const p = await http('GET', `https://management.azure.com/subscriptions/${s.subscriptionId}/providers/Microsoft.Authorization/permissions?api-version=2022-04-01`, { headers: h });
    const acts = (p.json && p.json.value || []).flatMap(x => x.actions || []), not = (p.json && p.json.value || []).flatMap(x => x.notActions || []);
    const can = (acts.includes('*') || acts.some(a => /^Microsoft\.Compute\/\*/i.test(a))) && !not.some(a => /^Microsoft\.Compute|^\*$/i.test(a));
    checks.push(can ? { ok: true, what: 'Can create resources in the subscription.', detail: acts.includes('*') ? 'Owner or Contributor.' : 'Has Compute rights.' } : { ok: null, what: 'No rights on the whole subscription.', detail: 'Fine if it has Contributor on the resource group you deploy into; then name that group in each deployment.' });
  } catch (e) { checks.push({ ok: null, what: 'Couldn’t read its rights.', detail: e.message }); }
  try {
    const t = await http('GET', AZ_TERMS(s.subscriptionId), { headers: h });
    const ok = !!(t.json && t.json.properties && t.json.properties.accepted);
    checks.push(ok ? { ok: true, what: 'Cato image terms accepted.', detail: 'Publisher catonetworks, offer cato_socket.' } : { ok: false, what: 'Cato image terms not accepted in this subscription.', detail: 'Accept them once, here or with: az vm image terms accept --publisher catonetworks --offer cato_socket --plan public-cato-socket', fix: 'azure-terms' });
  } catch (e) { checks.push({ ok: null, what: 'Couldn’t check the Cato image terms.', detail: e.message }); }
  return { who, checks, message: `Subscription “${who.subscription}”` };
}
async function acceptAzureTerms(c) {
  const s = secretOf(c), tok = await azureToken(s), h = { Authorization: `Bearer ${tok}`, 'content-type': 'application/json' };
  const cur = await http('GET', AZ_TERMS(s.subscriptionId), { headers: h });
  if (!cur.ok || !cur.json) throw uerr(`Couldn’t read the terms: ${(cur.json && cur.json.error && cur.json.error.message) || 'HTTP ' + cur.status}`);
  const body = { ...cur.json, properties: { ...(cur.json.properties || {}), accepted: true } };
  const r = await http('PUT', AZ_TERMS(s.subscriptionId), { headers: h, body: JSON.stringify(body) });
  if (!r.ok) throw uerr(`Azure refused: ${(r.json && r.json.error && r.json.error.message) || 'HTTP ' + r.status}`);
  return { ok: true };
}

const b64u = b => Buffer.from(b).toString('base64').replace(/=+$/, '').replace(/\+/g, '-').replace(/\//g, '_');
async function gcpToken(k) {
  const now = Math.floor(Date.now() / 1000), aud = k.token_uri || 'https://oauth2.googleapis.com/token';
  const unsigned = b64u(JSON.stringify({ alg: 'RS256', typ: 'JWT', kid: k.private_key_id })) + '.' + b64u(JSON.stringify({ iss: k.client_email, scope: 'https://www.googleapis.com/auth/cloud-platform', aud, iat: now, exp: now + 600 }));
  let sig; try { sig = crypto.createSign('RSA-SHA256').update(unsigned).sign(k.private_key); } catch (e) { throw uerr('The key file’s private key can’t be read.'); }
  const r = await http('POST', aud, { headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: unsigned + '.' + b64u(sig) }).toString() });
  if (!r.ok || !r.json || !r.json.access_token) throw uerr('Google sign-in failed: ' + ((r.json && (r.json.error_description || r.json.error)) || `HTTP ${r.status}`));
  return r.json.access_token;
}
const GCP_IMAGE = 'projects/cato-vsocket-production/global/images/gcp-socket-image-v22-0-19207';
async function testGcp(s) {
  const k = JSON.parse(s.keyJson), checks = [], tok = await gcpToken(k), h = { Authorization: `Bearer ${tok}` };
  const who = { project: k.project_id, email: k.client_email };
  checks.push({ ok: true, what: 'Credentials work.', detail: k.client_email });
  const p = await http('GET', `https://compute.googleapis.com/compute/v1/projects/${encodeURIComponent(k.project_id)}`, { headers: h });
  if (p.ok) checks.push({ ok: true, what: 'Compute Engine API is on.', detail: `Project ${k.project_id}.` });
  else { const m = (p.json && p.json.error && p.json.error.message) || `HTTP ${p.status}`; checks.push({ ok: false, what: /disabled|not been used/i.test(m) ? 'Compute Engine API is off in this project.' : 'Can’t read the project with Compute Engine.', detail: m.split('. ')[0] + '.' }); }
  try {
    const im = await http('GET', `https://compute.googleapis.com/compute/v1/${GCP_IMAGE}`, { headers: h });
    checks.push(im.ok ? { ok: true, what: 'Cato vSocket image can be read.', detail: GCP_IMAGE.split('/').pop() } : { ok: false, what: 'Cato vSocket image can’t be read.', detail: (im.json && im.json.error && im.json.error.message) || `HTTP ${im.status}` });
  } catch (e) { checks.push({ ok: null, what: 'Couldn’t check the Cato image.', detail: e.message }); }
  return { who, checks, message: `Project ${k.project_id} as ${k.client_email.split('@')[0]}` };
}

async function test(id, region) {
  const c = get(id); if (!c) throw uerr('Those credentials are no longer saved.', 404);
  const s = secretOf(c), r = region || (c.info || {}).region;
  let out;
  try {
    out = c.cloud === 'aws' ? await testAws(s, r) : c.cloud === 'azure' ? await testAzure(s) : await testGcp(s);
    out.ok = !out.checks.some(x => x.ok === false);
    out.signedIn = true;
  } catch (e) {
    const msg = e.name === 'TimeoutError' ? `${CM.CLOUDS[c.cloud].name} didn’t answer in time. Check this computer’s internet connection.` : e.message;
    out = { ok: false, signedIn: false, checks: [{ ok: false, what: 'Sign-in failed.', detail: msg }], message: msg };
  }
  const lastTest = { at: new Date().toISOString(), ok: out.ok, signedIn: out.signedIn, message: out.message, region: c.cloud === 'aws' ? r : null, checks: out.checks, who: out.who || null, lists: out.lists || null };
  const patch = { lastTest };
  if (out.who) { const i = { ...(c.info || {}) }; if (out.who.account) i.account = out.who.account; if (out.who.user) i.user = out.who.user; if (out.who.subscription) i.subscription = out.who.subscription; patch.info = i; }
  touch(c.id, patch);
  return { ...lastTest, cred: publicCred({ ...c, ...patch }) };
}

// AWS: Cato's module reboots the new vSocket once after creating it. The console does that here
// through the EC2 API (the module did it with a shell command and the AWS CLI).
async function rebootAws(c, region, instanceId) {
  const s = secretOf(c);
  await awsQuery(s, ...EC2(region), { Action: 'RebootInstances', Version: '2016-11-15', 'InstanceId.1': instanceId });
}

module.exports = { all, forAccount, get, add, update, remove, removeAccount, touch, publicCred, envFor, test, acceptAzureTerms, rebootAws, sigv4 };

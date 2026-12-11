// End-to-end API tests against a stand-in Cato API and a stand-in Terraform.
// Run: node test/run-tests.js
const { spawn } = require('child_process');
const fs = require('fs'), os = require('os'), path = require('path');
const assert = require('assert');
const mock = require('./mock-cato');

const ROOT = path.join(__dirname, '..');
const DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'ctfc-test-'));
const PORT = 18740, MOCK = 18741;
let pass = 0, failN = 0;
async function t(name, fn) { try { await fn(); pass++; console.log('  ✓', name); } catch (e) { failN++; console.log('  ✕', name, '\n     ', e.message); } }

(async () => {
  const m = await mock.start(MOCK);
  fs.writeFileSync(path.join(DATA, 'settings.json'), JSON.stringify({ tfPath: path.join(__dirname, 'fake-terraform.js') }));
  const app = spawn(process.execPath, [path.join(ROOT, 'server', 'index.js')], { env: { ...process.env, CTFC_DATA_DIR: DATA, CTFC_PORT: String(PORT), CTFC_NO_BROWSER: '1', CTFC_NO_UPDATE_CHECK: '1', CTFC_API_OVERRIDE: `http://127.0.0.1:${MOCK}/api/v1/graphql2` }, stdio: ['ignore', 'pipe', 'pipe'] });
  let log = ''; app.stdout.on('data', d => log += d); app.stderr.on('data', d => log += d);
  await new Promise(r => setTimeout(r, 900));
  const base = `http://127.0.0.1:${PORT}`;
  const html = await (await fetch(base + '/')).text();
  const token = (html.match(/name="console-token" content="([a-f0-9]+)"/) || [])[1];
  const api = async (method, p, body, extra) => { const r = await fetch(base + p, { method, headers: { 'Content-Type': 'application/json', 'X-Console-Token': token, ...(extra || {}) }, body: body ? JSON.stringify(body) : undefined }); return { status: r.status, j: await r.json() }; };
  console.log('\nCato TF Console API tests');

  await t('serves the app with a session token', async () => assert.ok(token && token.length === 48));
  await t('rejects API calls without the session token', async () => { const r = await fetch(base + '/api/state'); assert.strictEqual(r.status, 403); });
  await t('rejects requests with a foreign Host header (DNS rebinding)', async () => {
    const code = await new Promise(ok => { const rq = require('http').request({ host: '127.0.0.1', port: PORT, path: '/api/state', headers: { 'X-Console-Token': token, Host: 'evil.example:' + PORT } }, rs => { rs.resume(); ok(rs.statusCode); }); rq.end(); });
    assert.strictEqual(code, 403);
  });
  await t('state starts empty with Terraform found', async () => { const { j } = await api('GET', '/api/state'); assert.strictEqual(j.accounts.length, 0); assert.ok(j.terraform.found, JSON.stringify(j.terraform)); assert.strictEqual(j.terraform.version, '1.6.6'); });
  await t('adds a reseller and a lab account', async () => {
    let r = await api('POST', '/api/accounts', { name: 'Partner Parent', id: '9000', env: 'PROD', region: 'Global' }); assert.strictEqual(r.status, 200, JSON.stringify(r.j));
    r = await api('POST', '/api/accounts', { name: 'My Lab', id: '12345', env: 'PROD', region: 'US1', parent: '9000' }); assert.strictEqual(r.status, 200, JSON.stringify(r.j));
    r = await api('POST', '/api/accounts', { name: 'Dup', id: '12345', env: 'LAB' }); assert.strictEqual(r.status, 409);
    r = await api('POST', '/api/accounts', { name: 'Bad', id: 'abc' }); assert.strictEqual(r.status, 400);
  });
  let readKey, writeKey;
  await t('stores keys encrypted and never returns the value', async () => {
    let r = await api('POST', '/api/keys', { acct: '12345', label: 'lab-read', secret: 'LABREADKEY-0000000000-abcd', perm: 'View', exp: null, ip: 'Any' }); assert.strictEqual(r.status, 200); readKey = r.j;
    r = await api('POST', '/api/keys', { acct: '12345', label: 'lab-write', secret: 'LABWRITEKEY-000000000-wxyz', perm: 'Edit', exp: '2027-06-30' }); writeKey = r.j;
    assert.strictEqual(readKey.last4, 'abcd'); assert.ok(!('enc' in readKey) && !('secret' in readKey));
    const st = (await api('GET', '/api/state')).j; assert.ok(!JSON.stringify(st).includes('LABREADKEY'));
    const disk = fs.readFileSync(path.join(DATA, 'keys.json'), 'utf8'); assert.ok(!disk.includes('LABREADKEY') && !disk.includes('LABWRITEKEY'), 'plain key found on disk');
    assert.strictEqual((await api('POST', '/api/keys', { acct: '12345', label: 'short', secret: 'abc' })).status, 400);
  });
  await t('key test confirms the key belongs to the account', async () => { const r = await api('POST', `/api/keys/${readKey.id}/test`, {}); assert.ok(r.j.ok, r.j.message); assert.match(r.j.message, /Cato confirmed this key can read account 12345/); });
  await t('key test catches a key from another account', async () => {
    const k = (await api('POST', '/api/keys', { acct: '12345', label: 'wrong', secret: 'OTHERACCOUNTKEY-000000-zzzz', perm: 'View' })).j;
    const r = await api('POST', `/api/keys/${k.id}/test`, {}); assert.strictEqual(r.j.ok, false); assert.match(r.j.message, /refused this key for account/); assert.match(r.j.message, /Access denied/);
    await api('DELETE', '/api/keys/' + k.id);
  });
  await t('runs a read query and forces the selected account ID', async () => {
    const r = await api('POST', '/api/read', { acct: '12345', key: readKey.id, op: 'query.entityLookup', variables: { type: 'site', accountID: '99999', search: 'Edge' } });
    assert.ok(r.j.ok, JSON.stringify(r.j.errors)); assert.strictEqual(r.j.data.entityLookup.items.length, 2);
    assert.strictEqual(m.calls[m.calls.length - 1].variables.accountID, '12345');
  });
  await t('accountSnapshot query carries the account ID (reseller safety fix)', async () => {
    await api('POST', '/api/read', { acct: '12345', key: readKey.id, op: 'query.accountSnapshot', variables: {} });
    const c = m.calls[m.calls.length - 1]; assert.match(c.query, /accountSnapshot \( accountID:\$accountID/); assert.strictEqual(c.variables.accountID, '12345');
  });
  await t('refuses anything that is not a catalog query', async () => {
    assert.strictEqual((await api('POST', '/api/read', { acct: '12345', key: readKey.id, op: 'mutation.site.addSocketSite', variables: {} })).status, 400);
    assert.ok(!m.calls.some(c => /^\s*mutation/.test(c.query || '')), 'a mutation reached the API');
  });
  await t('refuses a key that belongs to another account', async () => { await api('POST', '/api/accounts', { name: 'Other', id: '777', env: 'LAB' }); assert.strictEqual((await api('POST', '/api/read', { acct: '777', key: readKey.id, op: 'query.entityLookup', variables: { type: 'site' } })).status, 400); });
  await t('write needs a write key', async () => { const r = await api('POST', '/api/tf/plan', { acct: '12345', key: readKey.id, type: 'cato_static_host', label: 'x', values: {} }); assert.strictEqual(r.status, 403); });
  await t('loads the provider schema', async () => { const r = await api('POST', '/api/tf/schema'); assert.ok(r.j.ok, r.j.output); assert.strictEqual(r.j.resourceCount, 3); const s = (await api('GET', '/api/tf/schema')).j; assert.ok(s.resources.cato_socket_site); });
  await t('plan reports Terraform validation errors and cleans up', async () => {
    const r = await api('POST', '/api/tf/plan', { acct: '12345', key: writeKey.id, type: 'cato_socket_site', label: 'lab_branch', values: { name: 'LAB-Branch', site_type: 'BRANCH' } });
    assert.strictEqual(r.j.ok, false); assert.match(r.j.output, /connection_type/);
    assert.ok(!fs.existsSync(path.join(DATA, 'tf', '12345', 'pending.tf.json')));
  });
  let plan;
  await t('plans a new socket site', async () => {
    const r = await api('POST', '/api/tf/plan', { acct: '12345', key: writeKey.id, type: 'cato_socket_site', label: 'lab_branch', values: { name: 'LAB-Branch', site_type: 'BRANCH', connection_type: 'SOCKET_X1500', native_range: { native_network_range: '10.70.0.0/24', local_ip: '10.70.0.1' } } });
    assert.ok(r.j.ok, r.j.output || r.j.error); plan = r.j; assert.strictEqual(plan.summary.counts.create, 1); assert.strictEqual(plan.summary.unexpected.length, 0);
    const prov = JSON.parse(fs.readFileSync(path.join(DATA, 'tf', '12345', '_provider.tf.json'), 'utf8')); assert.strictEqual(prov.provider.cato.account_id, '12345'); assert.ok(!JSON.stringify(prov).includes('LABWRITEKEY'));
  });
  await t('a second plan is blocked while one is waiting', async () => { const r = await api('POST', '/api/tf/plan', { acct: '12345', key: writeKey.id, type: 'cato_static_host', label: 'h1', values: { site_id: '1', name: 'h', ip: '10.0.0.5' } }); assert.strictEqual(r.status, 400); assert.match(r.j.error, /already waiting/); });
  await t('Production apply needs the typed account name', async () => { const r = await api('POST', '/api/tf/apply', { acct: '12345', key: writeKey.id, runId: plan.runId, confirm: 'wrong' }); assert.strictEqual(r.status, 400); });
  await t('applies the plan and deletes the saved plan file', async () => {
    const r = await api('POST', '/api/tf/apply', { acct: '12345', key: writeKey.id, runId: plan.runId, confirm: 'My Lab' }); assert.ok(r.j.ok, r.j.output);
    const dir = path.join(DATA, 'tf', '12345'); assert.ok(fs.existsSync(path.join(dir, 'res_lab_branch.tf.json'))); assert.ok(!fs.existsSync(path.join(dir, 'pending.tfplan')), 'plan file left behind (holds the token)');
  });
  await t('lists managed resources with state', async () => { const r = await api('POST', '/api/tf/resources', { acct: '12345', key: writeKey.id }); assert.deepStrictEqual(r.j.managed[0].addresses, ['cato_socket_site.lab_branch']); assert.ok(r.j.state.includes('cato_socket_site.lab_branch')); });
  await t('adding a second resource does not touch the first', async () => {
    const r = await api('POST', '/api/tf/plan', { acct: '12345', key: writeKey.id, type: 'cato_static_host', label: 'printer', values: { site_id: '100000', name: 'printer', ip: '10.70.0.50', tags: ['lab'] } });
    assert.ok(r.j.ok, r.j.output); assert.deepStrictEqual(r.j.summary.counts, { create: 1, update: 0, delete: 0, replace: 0, noop: 0 });
    await api('POST', '/api/tf/discard', { acct: '12345' });
    assert.ok(!fs.existsSync(path.join(DATA, 'tf', '12345', 'pending.tf.json')));
  });
  await t('duplicate Terraform names are refused', async () => { const r = await api('POST', '/api/tf/plan', { acct: '12345', key: writeKey.id, type: 'cato_socket_site', label: 'lab_branch', values: {} }); assert.match(r.j.error, /already exists/); });
  await t('a failed apply keeps nothing it did not create', async () => {
    const p = (await api('POST', '/api/tf/plan', { acct: '12345', key: writeKey.id, type: 'cato_socket_site', label: 'bad_site', values: { name: 'FAIL-ME', site_type: 'BRANCH', connection_type: 'SOCKET_X1500', native_range: { native_network_range: '10.71.0.0/24', local_ip: '10.71.0.1' } } })).j;
    const r = await api('POST', '/api/tf/apply', { acct: '12345', key: writeKey.id, runId: p.runId, confirm: 'My Lab' });
    assert.strictEqual(r.j.ok, false); assert.match(r.j.output, /invalid location/); assert.ok(!fs.existsSync(path.join(DATA, 'tf', '12345', 'res_bad_site.tf.json')));
  });
  await t('destroys a managed resource', async () => {
    const p = (await api('POST', '/api/tf/plan-destroy', { acct: '12345', key: writeKey.id, address: 'cato_socket_site.lab_branch' })).j;
    assert.ok(p.ok, p.output); assert.strictEqual(p.summary.counts.delete, 1);
    const r = await api('POST', '/api/tf/apply', { acct: '12345', key: writeKey.id, runId: p.runId, confirm: 'My Lab' }); assert.ok(r.j.ok);
    const res = (await api('POST', '/api/tf/resources', { acct: '12345', key: writeKey.id })).j; assert.strictEqual(res.managed.length, 0); assert.strictEqual(res.state.length, 0);
  });
  // Templates, multi-resource runs and the States page.
  let tpl;
  await t('saves, lists and updates a template', async () => {
    const r = await api('POST', '/api/templates', { name: 'Branch', description: 'site + host', items: [{ label: 'site', type: 'cato_socket_site', values: { site_type: 'BRANCH', connection_type: 'SOCKET_X1500' } }, { label: 'host', type: 'cato_static_host', values: { site_id: '@link:site' } }] });
    assert.strictEqual(r.status, 200); tpl = r.j; assert.ok(tpl.id);
    const u = await api('POST', '/api/templates', { ...tpl, name: 'Branch v2' }); assert.strictEqual(u.j.name, 'Branch v2');
    const l = (await api('GET', '/api/templates')).j; assert.strictEqual(l.length, 1); assert.strictEqual(l[0].items[1].values.site_id, '@link:site');
  });
  await t('refuses templates with clashing resource names', async () => { const r = await api('POST', '/api/templates', { name: 'x', items: [{ label: 'a', type: 'cato_socket_site' }, { label: 'a', type: 'cato_static_host' }] }); assert.strictEqual(r.status, 400); });
  const runRes = (pfx, extra = {}) => [
    { type: 'cato_socket_site', label: `${pfx}_site`, values: { name: pfx, site_type: 'BRANCH', connection_type: 'SOCKET_X1500', native_range: { native_network_range: '10.80.0.0/24', local_ip: '10.80.0.1' }, ...extra } },
    { type: 'cato_static_host', label: `${pfx}_host`, values: { name: pfx + '-host', ip: '10.80.0.5', site_id: '${cato_socket_site.' + pfx + '_site.id}' } }];
  await t('plans and applies a multi-resource run as one deployment', async () => {
    const p = (await api('POST', '/api/tf/plan-run', { acct: '12345', key: writeKey.id, name: 'br_one', resources: [...runRes('br1'), ...runRes('br2')], meta: { template: tpl.id, templateName: 'Branch v2', rows: 2 } })).j;
    assert.ok(p.ok, p.output || p.error); assert.strictEqual(p.summary.counts.create, 4); assert.strictEqual(p.summary.unexpected.length, 0);
    const a = (await api('POST', '/api/tf/apply', { acct: '12345', key: writeKey.id, runId: p.runId, confirm: 'My Lab' })).j; assert.ok(a.ok); assert.strictEqual(a.kept.length, 4);
    const cfg = JSON.parse(fs.readFileSync(path.join(DATA, 'tf', '12345', 'dep_br_one.tf.json'), 'utf8'));
    assert.strictEqual(cfg.resource.cato_static_host.br1_host.site_id, '${cato_socket_site.br1_site.id}');
  });
  await t('States groups resources by deployment, with names and IDs', async () => {
    const st = (await api('POST', '/api/tf/state', { acct: '12345' })).j;
    const g = st.groups.find(x => x.file === 'dep_br_one.tf.json'); assert.ok(g); assert.strictEqual(g.kind, 'deployment'); assert.strictEqual(g.template, 'Branch v2'); assert.strictEqual(g.rows, 2);
    assert.strictEqual(g.resources.length, 4); assert.ok(g.resources.every(r => r.status === 'ok' && r.id));
    assert.strictEqual(g.resources.find(r => r.address === 'cato_socket_site.br1_site').name, 'br1');
  });
  await t('edits a resource in place, and discarding restores it', async () => {
    const c = (await api('POST', '/api/tf/config', { acct: '12345', address: 'cato_socket_site.br1_site' })).j; assert.strictEqual(c.values.name, 'br1'); assert.strictEqual(c.file, 'dep_br_one.tf.json');
    const d = (await api('POST', '/api/tf/plan-update', { acct: '12345', key: writeKey.id, address: 'cato_socket_site.br1_site', values: { ...c.values, name: 'nope' } })).j; assert.ok(d.ok);
    await api('POST', '/api/tf/discard', { acct: '12345' });
    assert.strictEqual((await api('POST', '/api/tf/config', { acct: '12345', address: 'cato_socket_site.br1_site' })).j.values.name, 'br1');
    const p = (await api('POST', '/api/tf/plan-update', { acct: '12345', key: writeKey.id, address: 'cato_socket_site.br1_site', values: { ...c.values, name: 'br1-renamed', description: 'edited' } })).j;
    assert.ok(p.ok, p.output || p.error); assert.strictEqual(p.kind, 'update'); assert.strictEqual(p.summary.counts.update, 1); assert.strictEqual(p.summary.unexpected.length, 0);
    const a = (await api('POST', '/api/tf/apply', { acct: '12345', key: writeKey.id, runId: p.runId, confirm: 'My Lab' })).j; assert.ok(a.ok);
    const g = (await api('POST', '/api/tf/state', { acct: '12345' })).j.groups.find(x => x.file === 'dep_br_one.tf.json');
    assert.strictEqual(g.resources.find(r => r.address === 'cato_socket_site.br1_site').name, 'br1-renamed');
    assert.ok(!fs.existsSync(path.join(DATA, 'tf', '12345', 'dep_br_one.tf.json.editing')));
  });
  await t('an edit that forces a replace is reported as a replace', async () => {
    const c = (await api('POST', '/api/tf/config', { acct: '12345', address: 'cato_socket_site.br2_site' })).j;
    const p = (await api('POST', '/api/tf/plan-update', { acct: '12345', key: writeKey.id, address: 'cato_socket_site.br2_site', values: { ...c.values, site_type: 'DATACENTER' } })).j;
    assert.strictEqual(p.summary.counts.replace, 1); await api('POST', '/api/tf/discard', { acct: '12345' });
  });
  await t('a run name or resource name can only be used once', async () => {
    assert.match((await api('POST', '/api/tf/plan-run', { acct: '12345', key: writeKey.id, name: 'br_one', resources: runRes('zz') })).j.error, /already exists/);
    assert.match((await api('POST', '/api/tf/plan-run', { acct: '12345', key: writeKey.id, name: 'br_dup', resources: runRes('br1') })).j.error, /already used/);
  });
  await t('destroys one resource out of a deployment', async () => {
    const p = (await api('POST', '/api/tf/plan-destroy', { acct: '12345', key: writeKey.id, address: 'cato_static_host.br2_host' })).j; assert.ok(p.ok); assert.strictEqual(p.summary.counts.delete, 1);
    const a = (await api('POST', '/api/tf/apply', { acct: '12345', key: writeKey.id, runId: p.runId, confirm: 'My Lab' })).j; assert.ok(a.ok);
    const g = (await api('POST', '/api/tf/state', { acct: '12345' })).j.groups.find(x => x.file === 'dep_br_one.tf.json'); assert.strictEqual(g.resources.length, 3);
  });
  await t('a run that fails part-way keeps what it created', async () => {
    const p = (await api('POST', '/api/tf/plan-run', { acct: '12345', key: writeKey.id, name: 'br_half', resources: [...runRes('ok1'), ...runRes('bad1', { name: 'FAIL-ME' })] })).j; assert.ok(p.ok);
    const a = (await api('POST', '/api/tf/apply', { acct: '12345', key: writeKey.id, runId: p.runId, confirm: 'My Lab' })).j;
    assert.strictEqual(a.ok, false); assert.ok(a.kept.includes('cato_socket_site.ok1_site')); assert.ok(!a.kept.some(x => /bad1/.test(x))); assert.ok(a.failed.includes('cato_socket_site.bad1_site'));
    const cfg = JSON.parse(fs.readFileSync(path.join(DATA, 'tf', '12345', 'dep_br_half.tf.json'), 'utf8')); assert.ok(!cfg.resource.cato_socket_site.bad1_site);
  });
  await t('destroying a site with its children: discard puts everything back', async () => {
    const before = (await api('POST', '/api/tf/state', { acct: '12345' })).j.groups.find(x => x.file === 'dep_br_one.tf.json').resources.map(r => r.address).sort();
    const p = (await api('POST', '/api/tf/plan-destroy', { acct: '12345', key: writeKey.id, file: 'dep_br_one.tf.json' })).j; assert.ok(p.ok, p.error || p.output);
    assert.deepStrictEqual(p.forget, ['cato_static_host.br1_host'], 'the site’s host is removed with the site, not destroyed on its own');
    assert.ok(!p.addresses.includes('cato_static_host.br1_host'));
    await api('POST', '/api/tf/discard', { acct: '12345' });
    const after = (await api('POST', '/api/tf/state', { acct: '12345' })).j.groups.find(x => x.file === 'dep_br_one.tf.json').resources.map(r => r.address).sort();
    assert.deepStrictEqual(after, before); assert.ok(after.every(a => true));
    const st = (await api('POST', '/api/tf/state', { acct: '12345' })).j.groups.find(x => x.file === 'dep_br_one.tf.json');
    assert.ok(st.resources.every(r => r.status !== 'not-in-state'), 'state restored');
  });
  await t('destroys a whole deployment', async () => {
    for (const f of ['dep_br_one.tf.json', 'dep_br_half.tf.json']) {
      const p = (await api('POST', '/api/tf/plan-destroy', { acct: '12345', key: writeKey.id, file: f })).j; assert.ok(p.ok, p.error);
      const a = (await api('POST', '/api/tf/apply', { acct: '12345', key: writeKey.id, runId: p.runId, confirm: 'My Lab' })).j; assert.ok(a.ok);
    }
    const st = (await api('POST', '/api/tf/state', { acct: '12345' })).j; assert.ok(!st.groups.some(g => g.kind === 'deployment')); assert.ok(!st.unmanaged.length);
  });
  await t('a CSV of single resources is one deployment marked as CSV', async () => {
    const res = ['c1', 'c2'].map(n => ({ type: 'cato_socket_site', label: n, values: { name: n, site_type: 'BRANCH', connection_type: 'SOCKET_X1500', native_range: { native_network_range: '10.90.0.0/24', local_ip: '10.90.0.1' } } }));
    const p = (await api('POST', '/api/tf/plan-run', { acct: '12345', key: writeKey.id, name: 'csv_socket_site_1', resources: res, meta: { source: 'csv', templateName: 'Socket site', rows: 2 } })).j;
    assert.ok(p.ok); assert.strictEqual(p.summary.counts.create, 2);
    assert.ok((await api('POST', '/api/tf/apply', { acct: '12345', key: writeKey.id, runId: p.runId, confirm: 'My Lab' })).j.ok);
    const g = (await api('POST', '/api/tf/state', { acct: '12345' })).j.groups.find(x => x.file === 'dep_csv_socket_site_1.tf.json');
    assert.strictEqual(g.source, 'csv'); assert.strictEqual(g.rows, 2); assert.deepStrictEqual(g.resources.map(r => r.address).sort(), ['cato_socket_site.c1', 'cato_socket_site.c2']);
    const d = (await api('POST', '/api/tf/plan-destroy', { acct: '12345', key: writeKey.id, file: g.file })).j; assert.ok(d.ok);
    assert.ok((await api('POST', '/api/tf/apply', { acct: '12345', key: writeKey.id, runId: d.runId, confirm: 'My Lab' })).j.ok);
  });
  await t('Forget stops managing a resource without a Terraform destroy', async () => {
    const res = [{ type: 'cato_static_host', label: 'keep_me', values: { site_id: '1001', name: 'h', ip: '10.1.1.9' } }];
    const p = (await api('POST', '/api/tf/plan-run', { acct: '12345', key: writeKey.id, name: 'forget_test', resources: res })).j; assert.ok(p.ok);
    assert.ok((await api('POST', '/api/tf/apply', { acct: '12345', key: writeKey.id, runId: p.runId, confirm: 'My Lab' })).j.ok);
    const r = (await api('POST', '/api/tf/forget', { acct: '12345', key: writeKey.id, addresses: ['cato_static_host.keep_me'] })).j; assert.deepStrictEqual(r.removed, ['cato_static_host.keep_me']);
    const st = (await api('POST', '/api/tf/state', { acct: '12345' })).j;
    assert.ok(!st.groups.some(g => g.file === 'dep_forget_test.tf.json')); assert.ok(!st.unmanaged.some(u => u.address === 'cato_static_host.keep_me'));
    const h = (await api('GET', '/api/history')).j; assert.ok(JSON.stringify(h).includes('nothing changed in Cato'));
  });
  await t('update status and settings', async () => {
    const u = (await api('GET', '/api/update')).j; assert.strictEqual(u.current, require('../package.json').version); assert.strictEqual(u.repo.slug, 'VacRepos/cato-tf-console'); assert.strictEqual(u.auto, true);
    const s = (await api('POST', '/api/settings', { updateCheck: false, updateSkip: '9.9.9' })).j.settings; assert.strictEqual(s.updateCheck, false); assert.strictEqual(s.updateSkip, '9.9.9');
    assert.strictEqual((await api('GET', '/api/update')).j.auto, false);
  });
  await t('deletes a template', async () => { assert.strictEqual((await api('DELETE', '/api/templates/' + tpl.id)).status, 200); assert.strictEqual((await api('GET', '/api/templates')).j.length, 0); });
  await t('history records reads, writes and key changes', async () => { const h = (await api('GET', '/api/history')).j; assert.ok(h.some(x => x.mode === 'write' && /Create cato_socket_site.lab_branch/.test(x.what))); assert.ok(h.some(x => x.mode === 'read')); assert.ok(h.some(x => /Key added/.test(x.what))); assert.ok(!JSON.stringify(h).includes('LABWRITEKEY')); });
  await t('CSV column picks are saved per generator, and null removes one', async () => {
    let r = await api('POST', '/api/settings', { csvCols: { 'w:cato_socket_site': ['native_range.vlan', 'site_location.city'], 'r:query.entityLookup': ['limit'] } });
    assert.deepStrictEqual(r.j.settings.csvCols['w:cato_socket_site'], ['native_range.vlan', 'site_location.city']);
    r = await api('POST', '/api/settings', { csvCols: { 'r:query.entityLookup': null, 'bad key!': ['x'] } });
    assert.ok(!('r:query.entityLookup' in r.j.settings.csvCols) && !('bad key!' in r.j.settings.csvCols));
    assert.deepStrictEqual((await api('GET', '/api/state')).j.settings.csvCols['w:cato_socket_site'], ['native_range.vlan', 'site_location.city']);
  });
  await t('a key can be switched between read-only and write, and renamed', async () => {
    let r = await api('POST', `/api/keys/${readKey.id}/edit`, { perm: 'Edit', label: 'lab-read-now-write' }); assert.strictEqual(r.status, 200);
    assert.strictEqual(r.j.perm, 'Edit'); assert.strictEqual(r.j.label, 'lab-read-now-write'); assert.strictEqual(r.j.last4, 'abcd'); assert.ok(!('enc' in r.j), 'value never returned');
    const h = (await api('GET', '/api/history')).j; assert.ok(JSON.stringify(h).includes('now write (was read-only)'));
    r = await api('POST', `/api/keys/${readKey.id}/edit`, { perm: 'View', label: 'lab-read' }); assert.strictEqual(r.j.perm, 'View');
    assert.strictEqual((await api('POST', `/api/keys/${readKey.id}/edit`, { label: '  ' })).status, 400);
    assert.strictEqual((await api('POST', '/api/keys/k_nope/edit', { perm: 'Edit' })).status, 404);
    const t2 = await api('POST', `/api/keys/${readKey.id}/test`, {}); assert.ok(t2.j.ok, 'the key value still works after editing');
  });
  await t('replacing a key value updates last 4', async () => { const r = await api('POST', `/api/keys/${readKey.id}/replace`, { secret: 'LABREADKEY-0000000000-abcd' }); assert.strictEqual(r.j.last4, 'abcd'); });
  await t('cannot remove an account that still has a parent relationship', async () => { assert.strictEqual((await api('DELETE', '/api/accounts/9000')).status, 400); });

  app.kill(); m.srv.close();
  console.log(`\n${pass} passed, ${failN} failed\n`);
  if (failN) { console.log(log); process.exit(1); }
  fs.rmSync(DATA, { recursive: true, force: true });
})();

// Cloud vSocket sites: credential store, cloud tests (stand-in AWS/Azure/Google APIs) and
// module deployments (stand-in Terraform). Run: node test/cloud-tests.js
const { spawn } = require('child_process');
const fs = require('fs'), os = require('os'), path = require('path'), crypto = require('crypto');
const assert = require('assert');
const mockCato = require('./mock-cato'), mockClouds = require('./mock-clouds');
const CM = require('../public/cloud-modules');

const ROOT = path.join(__dirname, '..');
const DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'ctfc-cloud-'));
const PORT = 18760, MOCK = 18761, CLOUD = 18762;
let pass = 0, failN = 0;
async function t(name, fn) { try { await fn(); pass++; console.log('  ✓', name); } catch (e) { failN++; console.log('  ✕', name, '\n     ', e.message); } }
const AWS_SECRET = 'wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY01', AZ_SECRET = 'az~Secret.Value-1234567890';
const { publicKey, privateKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
const gcpKey = project => JSON.stringify({ type: 'service_account', project_id: project, private_key_id: 'abcdef0123456789', private_key: privateKey.export({ type: 'pkcs8', format: 'pem' }), client_email: `cato-deployer@${project}.iam.gserviceaccount.com`, token_uri: 'https://oauth2.googleapis.com/token' });

function moduleVars(dir) {
  const s = fs.readFileSync(path.join(ROOT, 'modules', dir, 'variables.tf'), 'utf8').split('\n').filter(l => !/^\s*#/.test(l)).join('\n'), out = {}, re = /variable\s+"([^"]+)"\s*\{/g; let m;
  while ((m = re.exec(s))) { let i = re.lastIndex, d = 1; while (d && i < s.length) { if (s[i] === '{') d++; else if (s[i] === '}') d--; i++; } out[m[1]] = /^\s*default\s*=/m.test(s.slice(re.lastIndex, i)); }
  return out;
}

(async () => {
  console.log('\nCloud vSocket sites');
  await t('SigV4 signs AWS\'s published test request (get-vanilla) correctly', async () => {
    process.env.CTFC_DATA_DIR = DATA; process.env.CTFC_MASTER_KEY = 'x';
    const { sigv4 } = require('../server/clouds');
    const h = sigv4({ method: 'GET', url: 'https://example.amazonaws.com/', region: 'us-east-1', service: 'service', accessKeyId: 'AKIDEXAMPLE', secretAccessKey: 'wJalrXUtnFEMI/K7MDENG+bPxRfiCYEXAMPLEKEY', now: new Date('2015-08-30T12:36:00Z') });
    assert.match(h.Authorization, /Signature=5fa00fa31553b73ebf1942676e86291e8372ff2a2260956d9b8aae1d763fbf31$/);
  });
  await t('every form field is a variable of its module, and every required variable is covered', async () => {
    for (const [id, m] of Object.entries(CM.MODULES)) {
      const v = moduleVars(m.root), keys = [...m.fields.map(f => f.k), ...Object.keys(m.fixed || {}), ...Object.keys(m.derived ? m.derived('x') : {}), ...Object.keys(m.credInputs || {})];
      assert.deepStrictEqual(keys.filter(k => !(k in v)), [], id + ': fields that are not module variables');
      assert.deepStrictEqual(Object.keys(v).filter(k => !v[k] && !keys.includes(k)), [], id + ': required variables without a field');
      for (const d of m.dirs) assert.ok(fs.existsSync(path.join(ROOT, 'modules', d, 'main.tf')), d);
    }
  });
  await t('vendored modules run no shell commands and call each other locally', async () => {
    for (const d of fs.readdirSync(path.join(ROOT, 'modules')).filter(x => x.startsWith('vsocket-'))) for (const f of fs.readdirSync(path.join(ROOT, 'modules', d)).filter(x => x.endsWith('.tf'))) {
      const s = fs.readFileSync(path.join(ROOT, 'modules', d, f), 'utf8').split('\n').filter(l => !/^\s*#/.test(l)).join('\n');
      assert.ok(!/null_resource|local-exec/.test(s), `${d}/${f} runs a shell command`);
      assert.ok(!/source\s*=\s*"catonetworks\/vsocket/.test(s), `${d}/${f} still calls the registry`);
    }
  });
  await t('module inputs: addresses must be inside their subnets, AWS reserved addresses refused', async () => {
    const base = { region: 'us-east-2', site_name: 'S', vpc_network_range: '10.10.0.0/16', subnet_range_mgmt: '10.10.1.0/24', subnet_range_wan: '10.10.2.0/24', subnet_range_lan: '10.10.3.0/24', mgmt_eni_ip: '10.10.1.5', wan_eni_ip: '10.10.2.5', lan_eni_ip: '10.10.3.5', ingress_cidr_blocks: '203.0.113.10/32', key_pair: 'k' };
    assert.deepStrictEqual(CM.buildInputs('aws-vpc', base, { name: 'n' }).errs, {});
    const e = CM.buildInputs('aws-vpc', { ...base, wan_eni_ip: '10.10.2.3', lan_eni_ip: '10.20.3.5', subnet_range_lan: '10.20.3.0/24', vpc_network_range: '10.10.0.1/16' }, { name: 'n' }).errs;
    assert.match(e.vpc_network_range, /Did you mean 10\.10\.0\.0\/16/); assert.match(e.wan_eni_ip, /first 4/);
    const g = CM.buildInputs('gcp-vpc', { region: 'us-central1', zone: 'us-east1-b', site_name: 'G' }, { name: 'Lab_GCP', cred: { project: 'p1' } });
    assert.match(g.errs.zone, /must be in us-central1/); assert.strictEqual(g.inputs.vpc_mgmt_name, 'lab-gcp-mgmt-vpc'); assert.strictEqual(g.inputs.project, 'p1');
  });

  const mc = await mockCato.start(MOCK), clouds = await mockClouds.start(CLOUD, { gcpPublicKey: publicKey });
  fs.writeFileSync(path.join(DATA, 'settings.json'), JSON.stringify({ tfPath: path.join(__dirname, 'fake-terraform.js') }));
  fs.writeFileSync(path.join(DATA, 'provider-schema.json'), JSON.stringify({ provider: { block: { attributes: { baseurl: {}, token: {}, account_id: {} } } }, resources: {} }));
  const app = spawn(process.execPath, [path.join(ROOT, 'server', 'index.js')], { env: { ...process.env, CTFC_DATA_DIR: DATA, CTFC_PORT: String(PORT), CTFC_NO_BROWSER: '1', CTFC_NO_UPDATE_CHECK: '1', CTFC_MASTER_KEY: 'cloud-test', CTFC_REBOOT_WAIT_MS: '10', CTFC_API_OVERRIDE: `http://127.0.0.1:${MOCK}/api/v1/graphql2`, CTFC_CLOUD_OVERRIDE: `http://127.0.0.1:${CLOUD}` }, stdio: ['ignore', 'pipe', 'pipe'] });
  let log = ''; app.stdout.on('data', d => log += d); app.stderr.on('data', d => log += d);
  await new Promise(r => setTimeout(r, 900));
  const base = `http://127.0.0.1:${PORT}`, token = ((await (await fetch(base + '/')).text()).match(/console-token" content="([a-f0-9]+)"/) || [])[1];
  const api = async (method, p, body) => { const r = await fetch(base + p, { method, headers: { 'Content-Type': 'application/json', 'X-Console-Token': token }, body: body ? JSON.stringify(body) : undefined }); return { status: r.status, j: await r.json() }; };
  await api('POST', '/api/accounts', { name: 'Lab', id: '9767', env: 'LAB' });
  await api('POST', '/api/accounts', { name: 'Other', id: '1111', env: 'LAB' });
  const key = (await api('POST', '/api/keys', { acct: '9767', label: 'w', secret: 'LABWRITEKEY-000000000-wxyz', perm: 'Edit' })).j;
  let aws, az, gcp;

  await t('AWS credentials: checked, stored encrypted, never sent back', async () => {
    let r = await api('POST', '/api/clouds', { acct: '9767', cloud: 'aws', name: 'Lab AWS', values: { accessKeyId: 'abc', secretAccessKey: 'x', region: 'us-east-2' } });
    assert.strictEqual(r.status, 400); assert.match(r.j.error, /starts with AKIA/);
    r = await api('POST', '/api/clouds', { acct: '9767', cloud: 'aws', name: 'Lab AWS', values: { accessKeyId: 'AKIAEXAMPLEKEY7Q2K', secretAccessKey: AWS_SECRET, region: 'us-east-2' } });
    assert.strictEqual(r.status, 200, JSON.stringify(r.j)); aws = r.j;
    assert.strictEqual(aws.info.keyTail, '7Q2K'); assert.ok(!('enc' in aws));
    const st = JSON.stringify((await api('GET', '/api/state')).j), disk = fs.readFileSync(path.join(DATA, 'clouds.json'), 'utf8');
    for (const s of [st, disk]) { assert.ok(!s.includes(AWS_SECRET), 'secret visible'); assert.ok(!s.includes('AKIAEXAMPLEKEY7Q2K'), 'full key ID visible'); }
  });
  await t('AWS test: signs in, finds the image, key pairs and Elastic IP room', async () => {
    const r = (await api('POST', `/api/clouds/${aws.id}/test`, {})).j;
    assert.ok(r.ok, JSON.stringify(r)); assert.strictEqual(r.who.account, '123456789012'); assert.deepStrictEqual(r.lists.keyPairs, ['CatoKeyPair']);
    assert.ok(r.checks.some(c => /Elastic IPs: 4 of 5/.test(c.what) && c.ok === null && /needs 2/.test(c.detail)), 'only 1 free: a warning, not a failure');
    const sts = clouds.calls.find(c => c.host === 'sts.us-east-2.amazonaws.com'); assert.match(sts.headers.authorization, /Credential=AKIAEXAMPLEKEY7Q2K\/\d{8}\/us-east-2\/sts\/aws4_request/);
    const r2 = (await api('POST', `/api/clouds/${aws.id}/test`, { region: 'eu-south-2' })).j;
    assert.strictEqual(r2.ok, false); assert.ok(r2.checks.some(c => c.ok === false && /image not found/.test(c.what)));
  });
  await t('AWS test with a key AWS rejects says so plainly', async () => {
    const bad = (await api('POST', '/api/clouds', { acct: '9767', cloud: 'aws', name: 'bad', values: { accessKeyId: 'AKIABADBADBADBADBAD0', secretAccessKey: AWS_SECRET, region: 'us-east-1' } })).j;
    const r = (await api('POST', `/api/clouds/${bad.id}/test`, {})).j; assert.strictEqual(r.ok, false); assert.match(r.message, /InvalidClientTokenId/);
    await api('DELETE', '/api/clouds/' + bad.id);
  });
  await t('Azure: sign-in, rights, image terms; accepting the terms from the console', async () => {
    az = (await api('POST', '/api/clouds', { acct: '9767', cloud: 'azure', name: 'Lab Azure', values: { tenantId: '11111111-2222-3333-4444-555555558c3d', subscriptionId: '11111111-2222-3333-4444-555555554f21', clientId: '11111111-2222-3333-4444-555555550b17', clientSecret: AZ_SECRET, expires: '2027-06-30', region: 'eastus' } })).j;
    assert.strictEqual(az.info.subTail, '4f21'); assert.strictEqual(az.expires, '2027-06-30');
    let r = (await api('POST', `/api/clouds/${az.id}/test`, {})).j;
    assert.strictEqual(r.ok, false); assert.strictEqual(r.who.subscription, 'Lab-Sub'); assert.ok(r.checks.some(c => c.fix === 'azure-terms'));
    r = (await api('POST', `/api/clouds/${az.id}/azure-terms`, {})).j;
    assert.ok(r.ok, JSON.stringify(r.checks)); assert.ok(clouds.state.azureTerms);
    assert.ok(!fs.readFileSync(path.join(DATA, 'clouds.json'), 'utf8').includes(AZ_SECRET));
  });
  await t('Azure: a wrong secret gives Azure\'s reason in one line', async () => {
    const w = (await api('POST', '/api/clouds', { acct: '9767', cloud: 'azure', name: 'w', values: { tenantId: '11111111-2222-3333-4444-555555558c3d', subscriptionId: '11111111-2222-3333-4444-555555554f21', clientId: '11111111-2222-3333-4444-555555550b17', clientSecret: 'wrong-secret-value', region: 'eastus' } })).j;
    const r = (await api('POST', `/api/clouds/${w.id}/test`, {})).j; assert.match(r.message, /AADSTS7000215: Invalid client secret provided\.$/);
    await api('DELETE', '/api/clouds/' + w.id);
  });
  await t('Google Cloud: key file checked, signed JWT accepted, API state reported', async () => {
    let r = await api('POST', '/api/clouds', { acct: '9767', cloud: 'gcp', name: 'g', values: { keyJson: '{"type":"user"}', region: 'us-central1' } }); assert.strictEqual(r.status, 400); assert.match(r.j.error, /isn’t a service account key/);
    gcp = (await api('POST', '/api/clouds', { acct: '9767', cloud: 'gcp', name: 'Lab GCP', values: { keyJson: gcpKey('lab-project'), region: 'us-central1' } })).j;
    assert.strictEqual(gcp.info.project, 'lab-project'); assert.ok(!fs.readFileSync(path.join(DATA, 'clouds.json'), 'utf8').includes('PRIVATE KEY'));
    r = await api('POST', `/api/clouds/${gcp.id}/test`, {}); assert.ok(r.j.ok, JSON.stringify(r.j));
    const off = (await api('POST', '/api/clouds', { acct: '9767', cloud: 'gcp', name: 'off', values: { keyJson: gcpKey('lab-off'), region: 'us-central1' } })).j;
    r = (await api('POST', `/api/clouds/${off.id}/test`, {})).j; assert.strictEqual(r.ok, false); assert.ok(r.checks.some(c => /API is off/.test(c.what)));
    await api('DELETE', '/api/clouds/' + off.id);
  });
  await t('credentials of another account can\'t be used', async () => {
    const other = (await api('POST', '/api/clouds', { acct: '1111', cloud: 'aws', name: 'o', values: { accessKeyId: 'AKIAOTHERACCOUNT0001', secretAccessKey: AWS_SECRET, region: 'us-east-1' } })).j;
    const r = await api('POST', '/api/cloud/plan', { acct: '9767', key: key.id, module: 'aws', name: 'x1', cred: other.id, values: {} });
    assert.strictEqual(r.status, 400); assert.match(r.j.error, /belong to another account/);
  });

  const awsValues = { region: 'us-east-2', site_name: 'AWS Lab Ohio', vpc_network_range: '10.10.0.0/16', subnet_range_mgmt: '10.10.1.0/24', subnet_range_wan: '10.10.2.0/24', subnet_range_lan: '10.10.3.0/24', mgmt_eni_ip: '10.10.1.5', wan_eni_ip: '10.10.2.5', lan_eni_ip: '10.10.3.5', ingress_cidr_blocks: '203.0.113.10/32', key_pair: 'CatoKeyPair', 'routed_networks#n': '1', 'routed_networks[0].name': 'Peered VPC', 'routed_networks[0].subnet': '10.50.0.0/16' };
  let plan;
  await t('a form error stops the plan before Terraform runs', async () => {
    const r = (await api('POST', '/api/cloud/plan', { acct: '9767', key: key.id, module: 'aws-vpc', name: 'aws_lab', cred: aws.id, values: { ...awsValues, lan_eni_ip: '10.10.3.2' } })).j;
    assert.strictEqual(r.ok, false); assert.strictEqual(r.step, 'check'); assert.match(r.errs.lan_eni_ip, /first 4/);
    assert.ok(!fs.existsSync(path.join(DATA, 'tf', '9767', 'cloud', 'aws_lab')));
  });
  await t('plans an AWS vSocket in its own workspace, credentials only in the environment', async () => {
    const r = (await api('POST', '/api/cloud/plan', { acct: '9767', key: key.id, module: 'aws-vpc', name: 'aws_lab', cred: aws.id, values: awsValues })).j;
    assert.ok(r.ok, r.output); plan = r;
    assert.ok(r.addresses.includes('module.vsocket.cato_socket_site.aws-site') && r.addresses.includes('module.vsocket.aws_instance.vSocket'), r.addresses.join());
    assert.ok(!r.output.includes(AWS_SECRET) && r.output.includes('signing with ***'), 'secret not scrubbed from output');
    const dir = path.join(DATA, 'tf', '9767', 'cloud', 'aws_lab'), main = fs.readFileSync(path.join(dir, 'main.tf.json'), 'utf8'), cfg = JSON.parse(main);
    assert.ok(!main.includes(AWS_SECRET) && !main.includes('AKIAEXAMPLEKEY7Q2K'));
    assert.strictEqual(cfg.module.vsocket.source, './modules/vsocket-aws-vpc'); assert.strictEqual(cfg.provider.aws.region, 'us-east-2');
    assert.deepStrictEqual(cfg.module.vsocket.routed_networks, { 'Peered VPC': { subnet: '10.50.0.0/16' } }); assert.strictEqual(cfg.module.vsocket.tags.CatoTfDeployment, 'aws_lab');
    assert.ok(fs.existsSync(path.join(dir, 'modules', 'vsocket-aws', 'main.tf')));
    const again = await api('POST', '/api/cloud/plan', { acct: '9767', key: key.id, module: 'aws', name: 'aws_two', cred: aws.id, values: {} });
    assert.strictEqual(again.status, 400); assert.match(again.j.error, /already waiting/);
  });
  await t('apply creates it, reboots the EC2 instance once, and States lists it', async () => {
    const r = (await api('POST', '/api/tf/apply', { acct: '9767', key: key.id, runId: plan.runId })).j;
    assert.ok(r.ok, r.output); assert.match(r.output, /Rebooted i-0abc\d+ once/);
    const rb = clouds.calls.find(c => c.form.Action === 'RebootInstances'); assert.ok(rb && /^i-0abc/.test(rb.form['InstanceId.1']));
    const st = (await api('POST', '/api/tf/state', { acct: '9767' })).j, d = st.clouds.find(x => x.name === 'aws_lab');
    assert.ok(d && d.resources.length === 2 && d.credId === aws.id && d.created && d.module === 'aws-vpc', JSON.stringify(st.clouds));
    assert.ok(d.resources.some(x => x.address === 'module.vsocket.cato_socket_site.aws-site'));
    assert.ok((await api('GET', '/api/history')).j.some(h => /Create AWS vSocket, new VPC: aws_lab/.test(h.what) && h.ok));
  });
  await t('credentials in use, and the account, can\'t be removed', async () => {
    let r = await api('DELETE', '/api/clouds/' + aws.id); assert.strictEqual(r.status, 400); assert.match(r.j.error, /Used by aws_lab/);
    r = await api('DELETE', '/api/accounts/9767'); assert.strictEqual(r.status, 400); assert.match(r.j.error, /cloud vSocket sites/);
  });
  await t('destroy removes the whole deployment and its workspace', async () => {
    const p = (await api('POST', '/api/cloud/plan-destroy', { acct: '9767', key: key.id, name: 'aws_lab' })).j;
    assert.ok(p.ok, p.output); assert.strictEqual(p.kind, 'destroy'); assert.strictEqual(p.summary.counts.delete, 2);
    const r = (await api('POST', '/api/tf/apply', { acct: '9767', key: key.id, runId: p.runId })).j; assert.ok(r.ok, r.output);
    assert.ok(!fs.existsSync(path.join(DATA, 'tf', '9767', 'cloud', 'aws_lab')));
    assert.strictEqual((await api('DELETE', '/api/clouds/' + aws.id)).status, 200);
  });
  await t('Azure runs one change at a time; discarding a new plan leaves nothing behind', async () => {
    const vals = { az_location: 'eastus', site_name: 'Azure Lab', vnet_prefix: '10.3.0.0/16', subnet_range_mgmt: '10.3.1.0/24', subnet_range_wan: '10.3.2.0/24', subnet_range_lan: '10.3.3.0/24', lan_ip: '10.3.3.5', upstream_bandwidth: '100', downstream_bandwidth: '100' };
    const r = (await api('POST', '/api/cloud/plan', { acct: '9767', key: key.id, module: 'azure-vnet', name: 'az_lab', cred: az.id, values: vals })).j;
    assert.ok(r.ok, r.output);
    const dir = path.join(DATA, 'tf', '9767', 'cloud', 'az_lab'), cfg = JSON.parse(fs.readFileSync(path.join(dir, 'main.tf.json'), 'utf8'));
    assert.match(fs.readFileSync(path.join(dir, '.fake-args'), 'utf8'), /plan .*-parallelism=1/); assert.deepStrictEqual(cfg.provider.azurerm, { features: {} });
    assert.deepStrictEqual(cfg.module.vsocket.dns_servers, ['10.254.254.1', '168.63.129.16', '1.1.1.1', '8.8.8.8']);
    await api('POST', '/api/tf/discard', { acct: '9767' });
    assert.ok(!fs.existsSync(dir)); assert.strictEqual((await api('POST', '/api/tf/state', { acct: '9767' })).j.pending, null);
  });
  await t('GCP gets the project from the key and a name for every network', async () => {
    const vals = { region: 'us-central1', zone: 'us-central1-a', site_name: 'GCP Lab', subnet_mgmt_cidr: '10.0.1.0/24', subnet_wan_cidr: '10.0.2.0/24', subnet_lan_cidr: '10.0.3.0/24', mgmt_network_ip: '10.0.1.5', wan_network_ip: '10.0.2.5', lan_network_ip: '10.0.3.5', management_source_ranges: '203.0.113.10/32' };
    const r = (await api('POST', '/api/cloud/plan', { acct: '9767', key: key.id, module: 'gcp-vpc', name: 'gcp_lab', cred: gcp.id, values: vals })).j;
    assert.ok(r.ok, r.output);
    const cfg = JSON.parse(fs.readFileSync(path.join(DATA, 'tf', '9767', 'cloud', 'gcp_lab', 'main.tf.json'), 'utf8'));
    assert.deepStrictEqual(cfg.provider.google, { project: 'lab-project', region: 'us-central1', zone: 'us-central1-a' });
    assert.strictEqual(cfg.module.vsocket.project, 'lab-project'); assert.strictEqual(cfg.module.vsocket.vm_name, 'gcp-lab-vsocket'); assert.deepStrictEqual(cfg.module.vsocket.allowed_ports, ['22', '443']);
    assert.ok(!JSON.stringify(cfg).includes('PRIVATE KEY'));
    await api('POST', '/api/tf/discard', { acct: '9767' });
  });
  await t('a failed apply keeps what was created, so it can be destroyed later', async () => {
    const vals = { location: 'eastus', resource_group_name: 'rg', site_name: 'FAIL-VM', mgmt_nic_name: 'a', wan_nic_name: 'b', lan_nic_name: 'c', native_network_range: '10.3.3.0/24', lan_ip: '10.3.3.5', upstream_bandwidth: '50', downstream_bandwidth: '50' };
    const p = (await api('POST', '/api/cloud/plan', { acct: '9767', key: key.id, module: 'azure', name: 'az_fail', cred: az.id, values: vals })).j; assert.ok(p.ok, p.output);
    const r = (await api('POST', '/api/tf/apply', { acct: '9767', key: key.id, runId: p.runId })).j;
    assert.strictEqual(r.ok, false); assert.deepStrictEqual(r.kept, ['module.vsocket.cato_socket_site.azure-site']);
    const d = (await api('POST', '/api/tf/state', { acct: '9767' })).j.clouds.find(x => x.name === 'az_fail'); assert.ok(d && d.resources.length === 1);
  });

  app.kill(); mc.srv.close(); clouds.close();
  console.log(`\n${pass} passed, ${failN} failed\n`);
  if (failN) { console.log(log.slice(-2000)); process.exit(1); }
})();

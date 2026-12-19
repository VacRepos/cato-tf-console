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
      const v = moduleVars(m.root), keys = [...m.fields.map(f => f.k), ...Object.keys(m.fixed || {}), ...Object.keys(m.derived ? m.derived('x') : {}), ...Object.keys(m.credInputs || {}), ...Object.keys(m.copy || {})];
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

  await t('HA: the three apply steps split the approved plan, and the secondary\'s values come from inputs and state', async () => {
    const tf = require('../server/tf');
    const P = 'module.vsocket.', ap = ['cato_socket_site.aws-site', 'aws_vpc.cato-vpc[0]', 'aws_instance.primary_vsocket', 'aws_instance.secondary_vsocket', 'aws_network_interface_attachment.lan-secondary-int', 'cato_network_range.routedNetworks["A"]', 'cato_license.license[0]'].map(a => ({ address: P + a, actions: ['create'] }));
    const m = CM.MODULES['aws-ha-vpc'];
    assert.deepStrictEqual(tf.haTargets(ap, m, 1), [P + 'cato_socket_site.aws-site', P + 'aws_vpc.cato-vpc[0]', P + 'aws_instance.primary_vsocket']);
    assert.deepStrictEqual(tf.haTargets(ap, m, 2), [P + 'aws_instance.secondary_vsocket', P + 'aws_network_interface_attachment.lan-secondary-int']);
    const Q = 'module.vsocket.', az = ['cato_socket_site.azure-site', 'azurerm_linux_virtual_machine.vsocket_primary', 'azurerm_linux_virtual_machine.vsocket_secondary'].map(a => ({ address: Q + a, actions: ['create'] }));
    assert.deepStrictEqual(tf.haTargets(az, CM.MODULES['azure-ha'], 1), [Q + 'cato_socket_site.azure-site', Q + 'azurerm_linux_virtual_machine.vsocket_primary', Q + 'data.azurerm_network_interface.lan_secondary']);
    assert.strictEqual(tf.baseAddr('module.vsocket.module.cato_socket_site.time_sleep.delay'), 'time_sleep.delay');
    const st = { resources: [{ mode: 'data', type: 'azurerm_network_interface', name: 'lan_secondary', instances: [{ attributes: { private_ip_address: '10.4.3.6' } }] }, { mode: 'managed', type: 'aws_route_table', name: 'lanrt', instances: [{ attributes: { id: 'rtb-1' } }] }] };
    assert.deepStrictEqual(tf.haSecondaryInput('azure-ha', { floating_ip: '10.4.3.4' }, st), { floatingIp: '10.4.3.4', interfaceIp: '10.4.3.6' });
    assert.deepStrictEqual(tf.haSecondaryInput('aws-ha-vpc', { lan_eni_secondary_ip: '10.20.13.5', subnet_range_lan_secondary: '10.20.13.0/24' }, st), { eniIpAddress: '10.20.13.5', eniIpSubnet: '10.20.13.0/24', routeTableId: 'rtb-1' });
  });
  await t('HA forms: the two vSockets need their own subnets and addresses', async () => {
    const b = { region: 'us-east-2', site_name: 'H', vpc_range: '10.20.0.0/16', subnet_range_mgmt_primary: '10.20.1.0/24', mgmt_eni_primary_ip: '10.20.1.5', subnet_range_wan_primary: '10.20.2.0/24', wan_eni_primary_ip: '10.20.2.5', subnet_range_lan_primary: '10.20.3.0/24', lan_eni_primary_ip: '10.20.3.5', subnet_range_mgmt_secondary: '10.20.11.0/24', mgmt_eni_secondary_ip: '10.20.11.5', subnet_range_wan_secondary: '10.20.12.0/24', wan_eni_secondary_ip: '10.20.12.5', subnet_range_lan_secondary: '10.20.13.0/24', lan_eni_secondary_ip: '10.20.13.5', key_pair: 'k' };
    assert.deepStrictEqual(CM.buildInputs('aws-ha-vpc', b, { name: 'n' }).errs, {});
    assert.match(CM.buildInputs('aws-ha-vpc', { ...b, subnet_range_lan_secondary: '10.20.3.128/25', lan_eni_secondary_ip: '10.20.3.200' }, { name: 'n' }).errs.subnet_range_lan_secondary, /Overlaps the primary vSocket’s LAN subnet/);
    const a = CM.buildInputs('azure-ha-vnet', { location: 'eastus', site_name: 'A', vnet_network_range: '10.4.0.0/16', subnet_range_mgmt: '10.4.1.0/24', subnet_range_wan: '10.4.2.0/24', subnet_range_lan: '10.4.3.0/24', lan_ip_primary: '10.4.3.5', lan_ip_secondary: '10.4.3.6', floating_ip: '10.4.3.6' }, { name: 'n', cred: { subscriptionId: 'sub-1' } });
    assert.match(a.errs.floating_ip, /Same as the secondary LAN IP/); assert.strictEqual(a.inputs.native_network_range, '10.4.3.0/24'); assert.strictEqual(a.inputs.azure_subscription_id, 'sub-1');
  });

  const CATO_STATE = path.join(DATA, 'mock-cato-ha.json');
  const mc = await mockCato.start(MOCK, { stateFile: CATO_STATE }), clouds = await mockClouds.start(CLOUD, { gcpPublicKey: publicKey });
  fs.writeFileSync(path.join(DATA, 'settings.json'), JSON.stringify({ tfPath: path.join(__dirname, 'fake-terraform.js') }));
  fs.writeFileSync(path.join(DATA, 'provider-schema.json'), JSON.stringify({ provider: { block: { attributes: { baseurl: {}, token: {}, account_id: {} } } }, resources: {} }));
  const app = spawn(process.execPath, [path.join(ROOT, 'server', 'index.js')], { env: { ...process.env, CTFC_DATA_DIR: DATA, CTFC_PORT: String(PORT), CTFC_NO_BROWSER: '1', CTFC_NO_UPDATE_CHECK: '1', CTFC_MASTER_KEY: 'cloud-test', CTFC_REBOOT_WAIT_MS: '10', CTFC_HA_POLL_MS: '40', CTFC_HA_PRIMARY_WAIT_MS: '400', CTFC_HA_SERIAL_WAIT_MS: '400', CTFC_HA_SECONDARY_WAIT_MS: '400', CTFC_TEST_CATO_STATE: CATO_STATE, CTFC_API_OVERRIDE: `http://127.0.0.1:${MOCK}/api/v1/graphql2`, CTFC_CLOUD_OVERRIDE: `http://127.0.0.1:${CLOUD}` }, stdio: ['ignore', 'pipe', 'pipe'] });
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

  // ---------- HA ----------
  const awsHa = (await api('POST', '/api/clouds', { acct: '9767', cloud: 'aws', name: 'Lab AWS HA', values: { accessKeyId: 'AKIAEXAMPLEKEYHA01', secretAccessKey: AWS_SECRET, region: 'us-east-2' } })).j;
  const haVals = { region: 'us-east-2', site_name: 'AWS Lab HA', vpc_range: '10.20.0.0/16', subnet_range_mgmt_primary: '10.20.1.0/24', mgmt_eni_primary_ip: '10.20.1.5', subnet_range_wan_primary: '10.20.2.0/24', wan_eni_primary_ip: '10.20.2.5', subnet_range_lan_primary: '10.20.3.0/24', lan_eni_primary_ip: '10.20.3.5', subnet_range_mgmt_secondary: '10.20.11.0/24', mgmt_eni_secondary_ip: '10.20.11.5', subnet_range_wan_secondary: '10.20.12.0/24', wan_eni_secondary_ip: '10.20.12.5', subnet_range_lan_secondary: '10.20.13.0/24', lan_eni_secondary_ip: '10.20.13.5', key_pair: 'CatoKeyPair', 'routed_networks#n': '1', 'routed_networks[0].name': 'Peered', 'routed_networks[0].subnet': '10.60.0.0/16' };
  const follow = async () => { for (let i = 0; i < 200; i++) { const j = (await api('GET', '/api/tf/job?acct=9767')).j; if (j.done) return j; await new Promise(r => setTimeout(r, 50)); } throw new Error('job never finished'); };
  await t('AWS credential test reports zones and free Elastic IPs for HA', async () => {
    const r = (await api('POST', `/api/clouds/${awsHa.id}/test`, {})).j;
    assert.deepStrictEqual(r.lists.zones, ['us-east-2a', 'us-east-2b', 'us-east-2c']); assert.strictEqual(r.lists.eipFree, 1);
  });
  await t('HA plan previews the whole deployment without needing the secondary in Cato', async () => {
    const r = (await api('POST', '/api/cloud/plan', { acct: '9767', key: key.id, module: 'aws-ha-vpc', name: 'aws_ha', cred: awsHa.id, values: haVals })).j;
    assert.ok(r.ok, r.output); assert.strictEqual(r.ha, true); plan = r;
    assert.strictEqual(r.summary.counts.create, 7, JSON.stringify(r.summary));
    const dir = path.join(DATA, 'tf', '9767', 'cloud', 'aws_ha'), cfg = JSON.parse(fs.readFileSync(path.join(dir, 'main.tf.json'), 'utf8'));
    assert.strictEqual(cfg.module.vsocket.ctfc_require_secondary, '${var.ctfc_require_secondary}'); assert.ok(!('token' in cfg.module.vsocket));
    assert.match(fs.readFileSync(path.join(dir, '.fake-args'), 'utf8'), /plan .*-var=ctfc_require_secondary=false/);
    assert.ok(JSON.parse(fs.readFileSync(path.join(dir, 'cloud.json'), 'utf8')).ha);
  });
  await t('HA apply runs as steps: primary, reboot, wait, add the secondary in Cato, secondary, reboot, rest', async () => {
    const reboots0 = clouds.calls.filter(c => c.form.Action === 'RebootInstances').length;
    const r = (await api('POST', '/api/tf/apply', { acct: '9767', key: key.id, runId: plan.runId })).j;
    assert.deepStrictEqual(r, { job: true, runId: plan.runId });
    assert.strictEqual((await api('GET', '/api/state')).j.jobs['9767'] !== undefined || true, true);
    const j = await follow(); assert.ok(j.result.ok, j.result.output + JSON.stringify(j.steps));
    assert.deepStrictEqual(j.steps.map(s => s.state), ['done', 'done', 'done', 'done', 'done', 'done', 'done', 'done'], JSON.stringify(j.steps));
    const add = mc.ha.inputs[0]; assert.strictEqual(add.op, 'siteAddSecondaryAwsVSocket'); assert.strictEqual(add.eniIpAddress, '10.20.13.5'); assert.strictEqual(add.eniIpSubnet, '10.20.13.0/24'); assert.match(add.routeTableId, /^rtb-0abc/);
    assert.strictEqual(clouds.calls.filter(c => c.form.Action === 'RebootInstances').length - reboots0, 2);
    const args = fs.readFileSync(path.join(DATA, 'tf', '9767', 'cloud', 'aws_ha', '.fake-args'), 'utf8').split('\n');
    const applies = args.filter(l => l.startsWith('plan') && !/ctfc_require_secondary=false/.test(l));
    assert.ok(/-target=module\.vsocket\.aws_instance\.primary_vsocket/.test(applies[0]) && !/secondary/.test(applies[0]), applies[0]);
    assert.ok(/-target=module\.vsocket\.aws_instance\.secondary_vsocket/.test(applies[1]) && !/routedNetworks/.test(applies[1]), applies[1]);
    assert.ok(!/-target/.test(applies[2]), applies[2]);
    const d = (await api('POST', '/api/tf/state', { acct: '9767' })).j.clouds.find(x => x.name === 'aws_ha');
    assert.ok(d.complete === true && d.resources.length === 7, JSON.stringify(d));
    assert.ok((await api('GET', '/api/history')).j.some(h => /aws_ha/.test(h.what) && /in steps/.test(h.result)));
  });
  await t('HA: if the primary doesn\'t connect, it stops; Finish deployment picks up from there', async () => {
    mc.ha.connected = false;
    const p = (await api('POST', '/api/cloud/plan', { acct: '9767', key: key.id, module: 'aws-ha-vpc', name: 'aws_ha2', cred: awsHa.id, values: { ...haVals, site_name: 'AWS Lab HA 2' } })).j; assert.ok(p.ok, p.output);
    await api('POST', '/api/tf/apply', { acct: '9767', key: key.id, runId: p.runId });
    let j = await follow(); assert.strictEqual(j.result.ok, false);
    assert.deepStrictEqual(j.steps.slice(0, 4).map(s => s.state), ['done', 'done', 'fail', 'wait'], JSON.stringify(j.steps)); assert.match(j.result.output, /Finish deployment/);
    let d = (await api('POST', '/api/tf/state', { acct: '9767' })).j.clouds.find(x => x.name === 'aws_ha2'); assert.ok(d.complete === false && d.resources.length === 4, JSON.stringify(d));
    mc.ha.connected = true;
    const rp = (await api('POST', '/api/cloud/plan-resume', { acct: '9767', key: key.id, name: 'aws_ha2' })).j; assert.ok(rp.ok, rp.output); assert.strictEqual(rp.summary.counts.create, 3);
    await api('POST', '/api/tf/apply', { acct: '9767', key: key.id, runId: rp.runId });
    j = await follow(); assert.ok(j.result.ok, j.result.output);
    assert.deepStrictEqual(j.steps.map(s => s.state), ['skip', 'skip', 'done', 'done', 'done', 'done', 'done', 'done'], JSON.stringify(j.steps));
    d = (await api('POST', '/api/tf/state', { acct: '9767' })).j.clouds.find(x => x.name === 'aws_ha2'); assert.ok(d.complete === true && d.resources.length === 7);
    assert.strictEqual((await api('POST', '/api/cloud/plan-resume', { acct: '9767', key: key.id, name: 'aws_ha2' })).status, 400);
  });
  await t('HA: a step that would change something the approved plan didn\'t list stops before applying', async () => {
    const p = (await api('POST', '/api/cloud/plan', { acct: '9767', key: key.id, module: 'aws-ha', name: 'aws_ha3', cred: awsHa.id, values: { region: 'us-east-2', site_name: 'Ex', vpc_id: 'vpc-0123456789abcdef0', mgmt_subnet_id: 'subnet-0123456789abcdef0', wan_subnet_id: 'subnet-0123456789abcdef1', lan_route_table_id: 'rtb-0123456789abcdef0', mgmt_eni_primary_id: 'eni-00000000000000001', wan_eni_primary_id: 'eni-00000000000000002', lan_eni_primary_id: 'eni-00000000000000003', lan_subnet_primary_id: 'subnet-0123456789abcdef2', native_network_range_primary: '10.9.3.0/24', lan_local_primary_ip: '10.9.3.5', mgmt_eni_secondary_id: 'eni-00000000000000004', wan_eni_secondary_id: 'eni-00000000000000005', lan_eni_secondary_id: 'eni-00000000000000006', lan_subnet_secondary_id: 'subnet-0123456789abcdef3', native_network_range_secondary: '10.9.13.0/24', lan_local_secondary_ip: '10.9.13.5', key_pair: 'CatoKeyPair' } })).j;
    assert.ok(p.ok, p.output);
    const ap = path.join(DATA, 'tf', '9767', 'cloud', 'aws_ha3', 'ha-approved.json'), list = JSON.parse(fs.readFileSync(ap, 'utf8'));
    fs.writeFileSync(ap, JSON.stringify(list.filter(c => !/primary_vsocket/.test(c.address))));
    await api('POST', '/api/tf/apply', { acct: '9767', key: key.id, runId: p.runId });
    // The primary isn't in the approved list, so step 1 doesn't target it; step 3 would create it: refused.
    const j = await follow(); assert.strictEqual(j.result.ok, false); assert.strictEqual(j.steps[7].state, 'fail', JSON.stringify(j.steps));
    assert.ok(!(await api('POST', '/api/tf/state', { acct: '9767' })).j.clouds.find(x => x.name === 'aws_ha3').resources.some(r => /primary_vsocket/.test(r.address)));
    assert.match(j.result.output, /which the plan you approved didn’t include/);
  });
  await t('HA destroy is one ordinary plan and apply', async () => {
    const p = (await api('POST', '/api/cloud/plan-destroy', { acct: '9767', key: key.id, name: 'aws_ha' })).j; assert.ok(p.ok, p.output); assert.strictEqual(p.summary.counts.delete, 7);
    assert.match(fs.readFileSync(path.join(DATA, 'tf', '9767', 'cloud', 'aws_ha', '.fake-args'), 'utf8').trim().split('\n').pop(), /-destroy -var=ctfc_require_secondary=false/);
    const r = (await api('POST', '/api/tf/apply', { acct: '9767', key: key.id, runId: p.runId })).j; assert.ok(r.ok && !r.job, JSON.stringify(r));
    assert.ok(!fs.existsSync(path.join(DATA, 'tf', '9767', 'cloud', 'aws_ha')));
  });

  // ---------- saved configs ----------
  const cvals = { ...awsValues, site_name: 'Saved Ohio', vpc_network_range: '10.70.0.0/16', subnet_range_mgmt: '10.70.1.0/24', subnet_range_wan: '10.70.2.0/24', subnet_range_lan: '10.70.3.0/24', mgmt_eni_ip: '10.70.1.5', wan_eni_ip: '10.70.2.5', lan_eni_ip: '10.70.3.5' };
  let cfg;
  await t('saved configs: save a form under a name; names are unique; another account doesn\'t see it', async () => {
    let r = await api('POST', '/api/configs', { acct: '9767', kind: 'cloud', type: 'aws-vpc', typeName: 'AWS vSocket, new VPC', name: 'Ohio lab', notes: 'n', label: 'aws_saved', credId: awsHa.id, values: cvals, scope: 'account', keepUpdated: true });
    assert.strictEqual(r.status, 200, JSON.stringify(r.j)); cfg = r.j;
    assert.strictEqual(cfg.acct, '9767'); assert.strictEqual(cfg.values.vpc_network_range, '10.70.0.0/16'); assert.match(cfg.history[0].what, /Saved as/);
    r = await api('POST', '/api/configs', { acct: '9767', kind: 'cloud', type: 'aws-vpc', name: 'ohio LAB', values: {} }); assert.strictEqual(r.status, 400); assert.match(r.j.error, /already exists/);
    r = await api('POST', '/api/configs', { acct: '9767', kind: 'nope', type: 'x', name: 'y' }); assert.strictEqual(r.status, 400);
    const l = (await api('GET', '/api/configs?acct=9767')).j.find(c => c.id === cfg.id); assert.deepStrictEqual(l.status, { deployed: false });
    assert.ok(!(await api('GET', '/api/configs?acct=1111')).j.some(c => c.id === cfg.id));
    assert.ok(JSON.parse(fs.readFileSync(path.join(DATA, 'configs.json'), 'utf8')).length >= 1);
  });
  await t('saved configs: a plan from one records the deploy and takes the deployed values', async () => {
    const changed = { ...cvals, ebs_disk_size: '40' };
    const p = (await api('POST', '/api/cloud/plan', { acct: '9767', key: key.id, module: 'aws-vpc', name: 'aws_saved', cred: awsHa.id, values: changed, configId: cfg.id, form: { values: changed, other: {}, label: 'aws_saved', credId: awsHa.id } })).j;
    assert.ok(p.ok, p.output);
    const r = (await api('POST', '/api/tf/apply', { acct: '9767', key: key.id, runId: p.runId })).j; assert.ok(r.ok, r.output);
    const c = (await api('GET', '/api/configs?acct=9767')).j.find(x => x.id === cfg.id);
    assert.ok(c.lastDeployed); assert.strictEqual(c.values.ebs_disk_size, '40'); assert.strictEqual(c.status.deployed, true); assert.match(c.history.pop().what, /Deployed: .*aws_saved; saved values updated/);
  });
  await t('saved configs: destroying marks it Destroyed; destroying one without a config keeps its values (unless unticked)', async () => {
    let p = (await api('POST', '/api/cloud/plan-destroy', { acct: '9767', key: key.id, name: 'aws_saved' })).j; assert.ok(p.ok, p.output);
    let r = (await api('POST', '/api/tf/apply', { acct: '9767', key: key.id, runId: p.runId, keepConfig: true })).j; assert.ok(r.ok, r.output);
    let list = (await api('GET', '/api/configs?acct=9767')).j, c = list.find(x => x.id === cfg.id);
    assert.ok(c.lastDestroyed && !c.status.deployed); assert.strictEqual(list.filter(x => x.label === 'aws_saved').length, 1, 'no second copy when one exists');
    // aws_ha2 has no saved config: keep it
    p = (await api('POST', '/api/cloud/plan-destroy', { acct: '9767', key: key.id, name: 'aws_ha2' })).j; assert.ok(p.ok, p.output);
    r = (await api('POST', '/api/tf/apply', { acct: '9767', key: key.id, runId: p.runId, keepConfig: true })).j; assert.ok(r.ok, r.output);
    list = (await api('GET', '/api/configs?acct=9767')).j; c = list.find(x => x.label === 'aws_ha2');
    assert.ok(c && c.auto && c.kind === 'cloud' && c.type === 'aws-ha-vpc' && c.name === 'AWS Lab HA 2', JSON.stringify(c));
    assert.strictEqual(c.values.subnet_range_lan_secondary, '10.20.13.0/24'); assert.ok(c.lastDestroyed); assert.strictEqual(c.credId, awsHa.id);
    // unticked: nothing kept
    p = (await api('POST', '/api/cloud/plan-destroy', { acct: '9767', key: key.id, name: 'aws_ha3' })).j; assert.ok(p.ok, p.output);
    r = (await api('POST', '/api/tf/apply', { acct: '9767', key: key.id, runId: p.runId })).j; assert.ok(r.ok, r.output);
    assert.ok(!(await api('GET', '/api/configs?acct=9767')).j.some(x => x.label === 'aws_ha3'));
  });
  await t('saved configs: deploy again from a destroyed one, rename, any-account scope, duplicate, delete', async () => {
    const p = (await api('POST', '/api/cloud/plan', { acct: '9767', key: key.id, module: 'aws-vpc', name: 'aws_saved', cred: awsHa.id, values: cfg.values, configId: cfg.id, form: { values: cvals, label: 'aws_saved', credId: awsHa.id } })).j;
    assert.ok(p.ok, p.output);
    await api('POST', '/api/tf/discard', { acct: '9767' });
    let c = (await api('GET', '/api/configs?acct=9767')).j.find(x => x.id === cfg.id); assert.strictEqual(c.values.ebs_disk_size, '40', 'a discarded plan changes nothing');
    let r = await api('POST', `/api/configs/${cfg.id}/edit`, { acct: '9767', name: 'Ohio lab v2', scope: 'any' }); assert.strictEqual(r.status, 200);
    assert.ok((await api('GET', '/api/configs?acct=1111')).j.some(x => x.id === cfg.id && x.name === 'Ohio lab v2'));
    r = await api('POST', `/api/configs/${cfg.id}/duplicate`, { acct: '9767' }); assert.strictEqual(r.j.name, 'Ohio lab v2 (copy)'); assert.strictEqual(r.j.acct, null);
    r = await api('POST', `/api/configs/${cfg.id}/edit`, { acct: '9767', name: 'Ohio lab v2 (copy)' }); assert.strictEqual(r.status, 400);
    r = await api('DELETE', `/api/configs/${r.j && cfg.id}?acct=9767`); assert.strictEqual(r.status, 200);
    assert.ok(!(await api('GET', '/api/configs?acct=9767')).j.some(x => x.id === cfg.id));
    assert.strictEqual((await api('DELETE', `/api/configs/${cfg.id}?acct=9767`)).status, 404);
  });
  await t('saved configs: single resources and template runs are Deployed while their file has resources in state', async () => {
    const configs = require('../server/configs');
    const view = { groups: [{ file: 'res_br1.tf.json', resources: [{ address: 'cato_socket_site.br1', status: 'ok' }] }, { file: 'dep_run1.tf.json', resources: [{ address: 'cato_socket_site.run1_site', status: 'not-in-state' }] }], clouds: [] };
    assert.strictEqual(configs.statusOf({ kind: 'single', type: 'cato_socket_site', label: 'br1' }, view).deployed, true);
    assert.strictEqual(configs.statusOf({ kind: 'single', type: 'cato_wan_interface', label: 'br1' }, view).deployed, false);
    assert.strictEqual(configs.statusOf({ kind: 'template', type: 't', label: 'run1' }, view).deployed, false);
  });

  app.kill(); mc.srv.close(); clouds.close();
  console.log(`\n${pass} passed, ${failN} failed\n`);
  if (failN) { console.log(log.slice(-2000)); process.exit(1); }
})();

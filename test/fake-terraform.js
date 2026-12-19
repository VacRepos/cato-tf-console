#!/usr/bin/env node
// Stand-in for terraform used by the test suite. Mimics init/plan/show/apply/state/schema.
const fs = require('fs'), path = require('path');
const args = process.argv.slice(2), cwd = process.cwd();
const out = s => process.stdout.write(s + '\n'), fail = s => { process.stderr.write(s + '\n'); process.exit(1); };
const SCHEMA = { format_version: '1.0', provider_schemas: { 'registry.terraform.io/catonetworks/cato': {
  provider: { block: { attributes: { baseurl: { type: 'string', optional: true }, token: { type: 'string', optional: true, sensitive: true }, account_id: { type: 'string', optional: true } } } },
  resource_schemas: {
    cato_socket_site: { block: { attributes: { id: { type: 'string', computed: true }, name: { type: 'string', required: true, description: 'Site name' }, site_type: { type: 'string', required: true }, connection_type: { type: 'string', required: true }, description: { type: 'string', optional: true } },
      block_types: { native_range: { nesting_mode: 'single', min_items: 1, max_items: 1, block: { attributes: { native_network_range: { type: 'string', required: true }, local_ip: { type: 'string', required: true } } } }, site_location: { nesting_mode: 'single', block: { attributes: { country_code: { type: 'string', required: true }, city: { type: 'string', optional: true } } } } } } },
    cato_if_rule: { block: { attributes: { id: { type: 'string', computed: true }, at: { nested_type: { nesting_mode: 'single', attributes: { position: { type: 'string', required: true }, ref: { type: 'string', optional: true } } }, required: true }, rule: { nested_type: { nesting_mode: 'single', attributes: { name: { type: 'string', required: true }, enabled: { type: 'bool', required: true }, action: { type: 'string', required: true } } }, required: true } } } },
    cato_static_host: { block: { attributes: { id: { type: 'string', computed: true }, site_id: { type: 'string', required: true }, name: { type: 'string', required: true }, ip: { type: 'string', required: true }, mac_address: { type: 'string', optional: true }, tags: { type: ['set', 'string'], optional: true } } } }
  }, data_source_schemas: { cato_siteLocation: {} } } } };
// Cloud vSocket workspaces call one module; it stands for a few resources per cloud.
const CLOUD_RES = { aws: ['cato_socket_site.aws-site', 'aws_instance.vSocket'], azurerm: ['cato_socket_site.azure-site', 'azurerm_linux_virtual_machine.vsocket'], google: ['cato_socket_site.gcp-site', 'google_compute_instance.vsocket'] };
// HA modules: a few resources each, enough to test the console's three apply steps.
const HA_RES = {
  'vsocket-aws-ha-vpc': { res: ['cato_socket_site.aws-site', 'aws_route_table.lanrt', 'aws_iam_role.cato_ha_role', 'aws_instance.primary_vsocket', 'aws_instance.secondary_vsocket', 'aws_network_interface_attachment.lan-secondary-int'], routes: 'cato_network_range.routedNetworks' },
  'vsocket-aws-ha': { res: ['cato_socket_site.aws-site', 'aws_iam_role.cato_ha_role', 'aws_instance.primary_vsocket', 'aws_instance.secondary_vsocket'], routes: 'cato_network_range.routedNetworks' },
  'vsocket-azure-ha-vnet': { inner: 'cato_socket_site', res: ['cato_socket_site.azure-site', 'azurerm_linux_virtual_machine.vsocket_primary', 'azurerm_linux_virtual_machine.vsocket_secondary', 'time_sleep.delay'], routes: 'cato_network_range.routedAzure' },
  'vsocket-azure-ha': { res: ['cato_socket_site.azure-site', 'azurerm_linux_virtual_machine.vsocket_primary', 'azurerm_linux_virtual_machine.vsocket_secondary', 'time_sleep.delay'], routes: 'cato_network_range.routedAzure' }
};
const CLOUD_ENV = { aws: ['AWS_ACCESS_KEY_ID', 'AWS_SECRET_ACCESS_KEY'], azurerm: ['ARM_TENANT_ID', 'ARM_CLIENT_ID', 'ARM_CLIENT_SECRET', 'ARM_SUBSCRIPTION_ID'], google: ['GOOGLE_CREDENTIALS'] };
function config() {
  const res = {}; let prov = null, providers = {};
  for (const f of fs.readdirSync(cwd).filter(f => f.endsWith('.tf.json'))) {
    const j = JSON.parse(fs.readFileSync(path.join(cwd, f), 'utf8'));
    if (j.provider) { prov = j.provider.cato; providers = j.provider; }
    for (const [t, m] of Object.entries(j.resource || {})) for (const [n, v] of Object.entries(m)) res[`${t}.${n}`] = { type: t, values: v };
    for (const [mn, m] of Object.entries(j.module || {})) {
      const src = path.join(cwd, m.source);
      if (!fs.existsSync(path.join(src, 'main.tf'))) fail(`Error: Module not installed: ${m.source}`);
      for (const line of fs.readFileSync(path.join(src, 'main.tf'), 'utf8').split('\n')) { const sm = /source\s*=\s*"(\.\.\/[^"]+)"/.exec(line); if (sm && !fs.existsSync(path.join(src, sm[1], 'main.tf'))) fail(`Error: Module not installed: ${sm[1]}`); }
      if (/null_resource|local-exec/.test(fs.readFileSync(path.join(src, 'main.tf'), 'utf8').split('\n').filter(l => !/^\s*#/.test(l)).join('\n'))) fail('Error: a vendored module still runs a local shell command');
      const cloud = Object.keys(CLOUD_RES).find(c => providers[c]);
      if (!cloud) fail('Error: no cloud provider block');
      for (const v of CLOUD_ENV[cloud]) if (!process.env[v]) fail(`Error: No valid credential sources found (${v} not set)`);
      if (cloud === 'aws' && !providers.aws.region) fail('Error: Missing region');
      const ha = HA_RES[path.basename(src)];
      if (ha) {
        const pre = `module.${mn}.${ha.inner ? `module.${ha.inner}.` : ''}`;
        for (const a of ha.res) res[pre + a] = { type: a.split('.')[0], values: { name: m.site_name, __module: true, __ha: true } };
        for (const k of Object.keys(m.routed_networks || {})) res[`${pre}${ha.routes}["${k}"]`] = { type: 'cato_network_range', values: { name: k, __module: true, __ha: true } };
        continue;
      }
      for (const a of CLOUD_RES[cloud]) res[`module.${mn}.${a}`] = { type: a.split('.')[0], values: { name: m.site_name, __module: true } };
    }
  }
  return { res, prov };
}
const statePath = path.join(cwd, 'terraform.tfstate');
// State is written in Terraform's real v4 layout so the console's state reader is tested too.
const state = () => {
  if (!fs.existsSync(statePath)) return { resources: [] };
  const j = JSON.parse(fs.readFileSync(statePath, 'utf8'));
  return { resources: (j.resources || []).map(r => ({ address: `${r.module ? r.module + '.' : ''}${r.type}.${r.name}`, id: r.instances[0].attributes.id, name: r.instances[0].attributes.name, cfg: r.instances[0].attributes.__cfg, tainted: r.instances[0].status === 'tainted' })) };
};
const splitAddr = a => { const m = /^((?:module\.[^.]+\.)+)(.+)$/.exec(a); const rest = m ? m[2] : a; return { module: m ? m[1].replace(/\.$/, '') : undefined, type: rest.split('.')[0], name: rest.split('.').slice(1).join('.') }; };
const saveState = st => fs.writeFileSync(statePath, JSON.stringify({ version: 4, serial: Date.now(), resources: st.resources.map(r => { const x = splitAddr(r.address); return { ...(x.module ? { module: x.module } : {}), mode: 'managed', type: x.type, name: x.name, provider: 'provider["registry.terraform.io/catonetworks/cato"]', instances: [{ ...(r.tainted ? { status: 'tainted' } : {}), attributes: { id: r.id, name: r.name, __cfg: r.cfg } }] }; }) }));
if (['plan', 'apply'].includes(args[0])) fs.appendFileSync(path.join(cwd, '.fake-args'), args.join(' ') + '\n');
const cmd = args[0];
if (cmd === 'version') { out(JSON.stringify({ terraform_version: '1.6.6', provider_selections: fs.existsSync(path.join(cwd, '.terraform')) ? { 'registry.terraform.io/catonetworks/cato': '0.0.92' } : {} })); process.exit(0); }
if (cmd === 'init') { fs.mkdirSync(path.join(cwd, '.terraform'), { recursive: true }); fs.writeFileSync(path.join(cwd, '.terraform.lock.hcl'), '# lock'); out('Terraform has been successfully initialized!'); process.exit(0); }
if (cmd === 'providers') { out(JSON.stringify(SCHEMA)); process.exit(0); }
if (cmd === 'plan') {
  if (!process.env.TF_VAR_cato_token) fail('Error: No value for required variable cato_token');
  const { res, prov } = config();
  if (!prov || prov.token !== '${var.cato_token}' || !prov.account_id || !prov.baseurl) fail('Error: provider block is incomplete');
  const sch = SCHEMA.provider_schemas['registry.terraform.io/catonetworks/cato'].resource_schemas;
  for (const [addr, r] of Object.entries(res)) {
    if (r.values.__module) continue;
    const b = sch[r.type]; if (!b) fail(`Error: Invalid resource type "${r.type}"`);
    for (const [k, a] of Object.entries(b.block.attributes)) if (a.required && r.values[k] === undefined) fail(`Error: Missing required argument\n  on pending.tf.json: The argument "${k}" is required, but no definition was found. (${addr})`);
    for (const [k, bt] of Object.entries(b.block.block_types || {})) if (bt.min_items > 0 && r.values[k] === undefined) fail(`Error: Insufficient ${k} blocks (${addr})`);
  }
  const have = new Set(state().resources.map(r => r.address));
  const changes = [];
  if (args.includes('-destroy')) { for (const a of have) changes.push({ address: a, actions: ['delete'] }); for (const k of Object.keys(res)) delete res[k]; }
  const cur = Object.fromEntries(state().resources.map(r => [r.address, r]));
  for (const a of Object.keys(res)) if (!have.has(a)) changes.push({ address: a, actions: ['create'], values: res[a].values });
    else if (cur[a].cfg && cur[a].cfg !== JSON.stringify(res[a].values)) changes.push({ address: a, actions: JSON.parse(cur[a].cfg).site_type !== res[a].values.site_type ? ['delete', 'create'] : ['update'], values: res[a].values });
  if (!args.includes('-destroy')) for (const a of have) if (!res[a]) changes.push({ address: a, actions: ['delete'] });
  // -target: only those addresses (data sources are read, not planned).
  const targets = args.filter(x => x.startsWith('-target=')).map(x => x.slice(8)).filter(x => !/(^|\.)data\./.test(x));
  if (targets.length) for (let i = changes.length - 1; i >= 0; i--) if (!targets.includes(changes[i].address)) changes.splice(i, 1);
  // The HA modules' precondition: the secondary VM needs the secondary vSocket in Cato first.
  if (!args.includes('-var=ctfc_require_secondary=false') && !args.includes('-destroy')) {
    const sec = changes.find(c => c.actions[0] === 'create' && /(aws_instance\.secondary_vsocket|vsocket_secondary)$/.test(c.address));
    if (sec) {
      const site = state().resources.find(r => /cato_socket_site/.test(r.address)), cato = process.env.CTFC_TEST_CATO_STATE && fs.existsSync(process.env.CTFC_TEST_CATO_STATE) ? JSON.parse(fs.readFileSync(process.env.CTFC_TEST_CATO_STATE, 'utf8')) : {};
      if (!site || !(cato.secondary || {})[site.id]) fail(`Error: Resource precondition failed\n  Cato has no secondary vSocket for this site yet. (${sec.address})`);
    }
  }
  const outFile = (args.find(x => x.startsWith('-out=')) || '').slice(5);
  fs.writeFileSync(path.join(cwd, outFile), JSON.stringify({ changes, variables: { cato_token: process.env.TF_VAR_cato_token } }));
  if (process.env.AWS_SECRET_ACCESS_KEY) out(`(stand-in) signing with ${process.env.AWS_SECRET_ACCESS_KEY}`);
  out('Terraform will perform the following actions:\n');
  for (const c of changes) { if (c.actions.join() === 'update' || c.actions.join() === 'delete,create') { out(`  # ${c.address} will be ${c.actions.join() === 'update' ? 'updated in-place' : 'replaced'}\n  ~ resource "${c.address.split('.')[0]}" "${c.address.split('.')[1]}" {}\n`); continue; } if (c.actions[0] === 'create') out(`  # ${c.address} will be created\n  + resource "${c.address.split('.')[0]}" "${c.address.split('.')[1]}" {\n      + id = (known after apply)\n${Object.entries(c.values).map(([k, v]) => `      + ${k} = ${JSON.stringify(v)}`).join('\n')}\n    }\n`); else out(`  # ${c.address} will be destroyed\n  - resource "${c.address.split('.')[0]}" "${c.address.split('.')[1]}" {}\n`); }
  out(`Plan: ${changes.filter(c => c.actions[0] === 'create').length} to add, 0 to change, ${changes.filter(c => c.actions[0] === 'delete').length} to destroy.`);
  process.exit(0);
}
if (cmd === 'show') { const p = JSON.parse(fs.readFileSync(path.join(cwd, args[args.length - 1]), 'utf8')); out(JSON.stringify({ resource_changes: p.changes.map(c => ({ address: c.address, change: { actions: c.actions } })) })); process.exit(0); }
if (cmd === 'apply') {
  if (!process.env.TF_VAR_cato_token) fail('Error: No value for required variable cato_token');
  const p = JSON.parse(fs.readFileSync(path.join(cwd, args[args.length - 1]), 'utf8'));
  const st = state();
  for (const c of p.changes) { if (c.actions[0] === 'create') { if (c.values.name === 'FAIL-ME' || (c.values.__module && c.values.name === 'FAIL-VM' && !/cato_socket_site/.test(c.address))) { saveState(st); fail('Error: creating site: API error: invalid location'); } const n = c.values.__ha ? 100000 + Math.floor(Math.random() * 800000) : 100000 + st.resources.length; st.resources.push({ address: c.address, id: /aws_instance/.test(c.address) ? 'i-0abc' + n : /aws_route_table/.test(c.address) ? 'rtb-0abc' + n : String(n), name: c.values.name, cfg: JSON.stringify(c.values) }); } else if (c.actions.join() === 'update' || c.actions.join() === 'delete,create') { const r = st.resources.find(x => x.address === c.address); r.name = c.values.name; r.cfg = JSON.stringify(c.values); } else st.resources = st.resources.filter(r => r.address !== c.address); }
  saveState(st);
  out(`Apply complete! Resources: ${p.changes.filter(c => c.actions[0] === 'create').length} added, 0 changed, ${p.changes.filter(c => c.actions[0] === 'delete').length} destroyed.`);
  process.exit(0);
}
if (cmd === 'state' && args[1] === 'rm') { const rm = args.slice(2).filter(x => !x.startsWith('-')), st = state(); const miss = rm.filter(a => !st.resources.some(r => r.address === a)); if (miss.length) fail(`Error: Invalid target address ${miss[0]}`); st.resources = st.resources.filter(r => !rm.includes(r.address)); saveState(st); rm.forEach(a => out(`Removed ${a}`)); out(`Successfully removed ${rm.length} resource instance(s).`); process.exit(0); }
if (cmd === 'state' && args[1] === 'list') { out(state().resources.map(r => r.address).join('\n')); process.exit(0); }
fail('fake terraform: unsupported command ' + args.join(' '));

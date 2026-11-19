// Unit tests for public/fields.js against a sample of the real Cato provider schema (0.0.98).
const assert = require('assert');
const F = require('../public/fields.js');
const E = require('../catalog/enums.json'), G = require('../catalog/geo.json');
const S = require('./fixtures/provider-schema-sample.json');
const ctx = { E, G, lookup: () => ({ status: 'ok', items: [] }) }; // no states unless a test says so
const fieldsOf = (t, v = {}) => F.buildFields(ctx, t, S.resources[t].block, v);
const byKey = fl => Object.fromEntries(fl.map(f => [f.k, f]));
const tests = [];
const t = (n, fn) => tests.push([n, fn]);

t('socket site: known values are dropdowns', () => {
  const f = byKey(fieldsOf('cato_socket_site'));
  assert.strictEqual(f.connection_type.type, 'choice'); assert.ok(f.connection_type.opts.some(o => o.v === 'SOCKET_X1500'));
  assert.deepStrictEqual(f.site_type.opts.map(o => o.v), ['BRANCH', 'HEADQUARTERS', 'CLOUD_DC', 'DATACENTER']); assert.ok(f.site_type.strict);
  assert.strictEqual(f['site_location.country_code'].type, 'choice'); assert.ok(f['site_location.country_code'].opts.some(o => o.v === 'US'));
  assert.ok(f['native_range.dhcp_settings.dhcp_type'].opts.some(o => o.v === 'DHCP_RANGE'));
});
t('socket site: nested objects become grouped fields, not JSON', () => {
  const f = byKey(fieldsOf('cato_socket_site'));
  assert.ok(!Object.values(f).some(x => x.type === 'json' && /native_range|site_location/.test(x.k)));
  assert.strictEqual(f['native_range.local_ip'].group, 'Native range'); assert.ok(f['native_range.local_ip'].req);
  assert.ok(f['site_location.timezone'].req); assert.ok(!f['native_range.dhcp_settings.dhcp_type'].req); assert.ok(f['native_range.dhcp_settings.dhcp_type'].reqInGroup);
  assert.ok(!f['native_range.gateway'], 'computed-only fields are hidden');
});
t('timezone list follows the country', () => {
  const tz = byKey(fieldsOf('cato_socket_site', { 'site_location.country_code': 'FR' }))['site_location.timezone'];
  assert.deepStrictEqual(tz.opts.map(o => o.v), ['Europe/Paris']);
  assert.ok(byKey(fieldsOf('cato_socket_site', { 'site_location.country_code': 'US' }))['site_location.timezone'].opts.some(o => o.v === 'America/Chicago'));
});
t('free-entry fields say what to type', () => {
  const s = byKey(fieldsOf('cato_socket_site')), w = byKey(fieldsOf('cato_wan_interface'));
  assert.match(s['native_range.native_network_range'].entry, /CIDR/); assert.match(s['native_range.local_ip'].entry, /IPv4/);
  assert.strictEqual(w.upstream_bandwidth.unit, 'Mbps'); assert.match(w.upstream_bandwidth.entry, /bandwidth in Mbps/);
});
t('internet firewall rule picks the internet firewall action list', () => {
  const f = byKey(fieldsOf('cato_if_rule'));
  const a = Object.values(f).find(x => /(^|\.)action$/.test(x.k) && x.type === 'choice');
  assert.ok(a, 'action is a dropdown'); assert.strictEqual(a.src, 'InternetFirewallActionEnum');
});
t('state is a required dropdown when Cato has states for the country', () => {
  const lk = { 'countryState|US': { status: 'ok', items: [{ v: 'US-IL', l: 'Illinois (US-IL)' }] }, 'countryState|FR': { status: 'ok', items: [] } };
  const c = { E, G, lookup: (k, id) => lk[k + '|' + id] };
  const us = byKey(F.buildFields(c, 'cato_socket_site', S.resources.cato_socket_site.block, { 'site_location.country_code': 'US' }))['site_location.state_code'];
  assert.strictEqual(us.type, 'choice'); assert.ok(us.req); assert.deepStrictEqual(us.opts.map(o => o.v), ['US-IL']);
  const fr = byKey(F.buildFields(c, 'cato_socket_site', S.resources.cato_socket_site.block, { 'site_location.country_code': 'FR' }))['site_location.state_code'];
  assert.strictEqual(fr.type, 'text'); assert.ok(!fr.req); assert.match(fr.entry, /no states/);
  const none = byKey(F.buildFields(c, 'cato_socket_site', S.resources.cato_socket_site.block, {}));
  assert.ok(none['site_location.state_code'].needCountry && none['site_location.timezone'].needCountry, 'state and time zone wait for the country');
  const r = F.assemble(F.buildFields(c, 'cato_socket_site', S.resources.cato_socket_site.block, { 'site_location.country_code': 'US' }), f => ({ 'site_location.country_code': 'US' })[f.k]);
  assert.strictEqual(r.errs['site_location.state_code'], 'Required');
});
t('interface port list follows the socket model', () => {
  const f = v => byKey(fieldsOf('cato_socket_site', v))['native_range.interface_index'];
  assert.ok(f({}).needFirst, 'waits for the connection type');
  assert.deepStrictEqual(f({ connection_type: 'SOCKET_X1500' }).opts.map(o => o.v), ['LAN1', 'LAN2', 'WAN1', 'WAN2', 'USB1']);
  assert.ok(f({ connection_type: 'SOCKET_X1700' }).opts.some(o => o.v === 'INT_3' && /default/.test(o.l)));
  assert.strictEqual(F.portsFor('SOCKET_X1600').def, 'INT_5');
});
t('values are assembled into nested objects', () => {
  const v = { name: 'lab', connection_type: 'SOCKET_X1500', site_type: 'BRANCH', 'native_range.local_ip': '10.1.0.1', 'native_range.native_network_range': '10.1.0.0/24', 'site_location.country_code': 'US', 'site_location.timezone': 'America/Chicago' };
  const fl = fieldsOf('cato_socket_site', v);
  const r = F.assemble(fl, f => v[f.k]);
  assert.deepStrictEqual(r.errs, {});
  assert.strictEqual(r.vals.description, '', 'unset description is sent as "" (provider quirk)');
  assert.deepStrictEqual(r.vals.native_range, { local_ip: '10.1.0.1', native_network_range: '10.1.0.0/24' });
  assert.deepStrictEqual(r.vals.site_location, { country_code: 'US', timezone: 'America/Chicago' });
  assert.ok(!('dhcp_settings' in r.vals.native_range), 'empty optional groups are left out');
});
t('a started optional group needs its required fields', () => {
  const r = F.assemble(fieldsOf('cato_socket_site'), f => ({ 'native_range.dhcp_settings.ip_range': '10.1.0.10-10.1.0.20' })[f.k]);
  assert.match(r.errs['native_range.dhcp_settings.dhcp_type'], /Required when Native range › DHCP settings is filled in/);
  assert.strictEqual(r.errs.name, 'Required');
});

let pass = 0, fail = 0;
console.log('\nField builder tests');
for (const [n, fn] of tests) { try { fn(); pass++; console.log('  ✓ ' + n); } catch (e) { fail++; console.log('  ✕ ' + n + '\n      ' + e.message); } }
console.log(`\n${pass} passed, ${fail} failed\n`);
module.exports = { pass, fail };
if (require.main === module) process.exit(fail ? 1 : 0);

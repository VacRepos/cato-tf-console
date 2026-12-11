// Every read query and every write resource must be fillable with form boxes: no JSON boxes.
// Read forms come from catalog/inputs.json; write forms from the real Cato provider schema
// (test/fixtures/provider-schema-0.0.98.json). Also checks how rows, keys and references are
// turned back into the values Cato and Terraform expect.
const path = require('path');
const F = require('../public/fields.js');
const root = path.join(__dirname, '..');
const I = require(path.join(root, 'catalog/inputs.json')), C = require(path.join(root, 'catalog/read.json'));
const E = require(path.join(root, 'catalog/enums.json')), G = require(path.join(root, 'catalog/geo.json'));
const P = require('./fixtures/provider-schema-0.0.98.json');
const isAcct = n => /^account(ID|Id|IDs|Ids)$/.test(n);
let pass = 0, fail = 0;
function t(name, fn) { try { fn(); pass++; console.log('  ✓ ' + name); } catch (e) { fail++; console.log('  ✕ ' + name + '\n     ' + e.message); } }
function eq(a, b, m) { const x = JSON.stringify(a), y = JSON.stringify(b); if (x !== y) throw new Error((m || 'not equal') + `\n     got      ${x}\n     expected ${y}`); }
function walk(fl, cb, where) { for (const f of fl) { cb(f, where); if (f.type === 'rows') { walk(f.rowFields(0), cb, where); if (f.rowFields(0).some(g => g.type === 'rows')) walk(f.rowFields(1), cb, where); } } }
const readForm = (o, v) => F.buildFields({ E, G, lookup: () => null }, o.p, F.readBlock(o, I, isAcct), v || {});
const writeForm = (t, v) => F.buildFields({ E, G, lookup: () => null }, t, P.resources[t].block, v || {});

console.log('Form coverage');
t(`all ${C.ops.length} read queries: every option has a form box (no JSON)`, () => {
  const bad = [], types = {};
  for (const o of C.ops) walk(readForm(o), f => { types[f.type] = (types[f.type] || 0) + 1; if (f.type === 'json') bad.push(`${o.p} ${f.k}`); });
  if (bad.length) throw new Error(`${bad.length} JSON boxes:\n     ` + bad.slice(0, 20).join('\n     '));
  console.log('     field types:', JSON.stringify(types));
});
t('every input type a read query uses is in catalog/inputs.json', () => {
  const miss = new Set();
  for (const o of C.ops) for (const a of o.a) if (a.k === 'INPUT_OBJECT' && !I.types[a.t]) miss.add(a.t);
  for (const T of Object.values(I.types)) for (const f of Object.values(T)) { if (f.k === 'INPUT_OBJECT' && !I.types[f.t]) miss.add(f.t); if (f.k === 'ENUM' && !I.enums[f.t]) miss.add(f.t); }
  eq([...miss], []);
});
t(`all ${Object.keys(P.resources).length} write resources (provider ${P.providerVersion}): every setting has a form box (no JSON)`, () => {
  const bad = [], types = {};
  for (const r of Object.keys(P.resources)) walk(writeForm(r), f => { types[f.type] = (types[f.type] || 0) + 1; if (f.type === 'json') bad.push(`${r} ${f.k}`); });
  if (bad.length) throw new Error(`${bad.length} JSON boxes:\n     ` + bad.slice(0, 20).join('\n     '));
  console.log('     field types:', JSON.stringify(types));
});
t('every required read option is a box the user can fill (no required field without a control)', () => {
  const ok = new Set(['text', 'number', 'bool', 'choice', 'multi', 'lines', 'rows']), bad = [];
  for (const o of C.ops) walk(readForm(o), f => { if (f.req && !ok.has(f.type)) bad.push(`${o.p} ${f.k} (${f.type})`); });
  eq(bad, []);
});

console.log('Read values');
const op = p => C.ops.find(o => o.p === p);
t('a site reference picks from a list and is sent as {by: ID, input}', () => {
  const o = op('query.site.wifiSsidList'), fl = F.buildFields({ E, lookup: () => ({ status: 'ok', items: [{ v: '1001', l: 'HQ (1001)' }] }) }, o.p, F.readBlock(o, I, isAcct), {});
  const f = fl.find(x => x.k === 'wifiSsidListInput.site');
  eq([f.type, f.req, f.opts.length], ['choice', true, 1]);
  eq(F.assemble(fl, g => ({ 'wifiSsidListInput.site': '1001' })[g.k]).vals, { wifiSsidListInput: { site: { by: 'ID', input: '1001' } } });
  eq(F.assemble(fl, g => ({ 'wifiSsidListInput.site': 'Chicago HQ' })[g.k]).vals.wifiSsidListInput.site, { by: 'NAME', input: 'Chicago HQ' }, 'a typed name is sent by NAME');
  eq(F.assemble(fl, () => undefined).errs, { 'wifiSsidListInput.site': 'Required' });
});
t('enum lists become tick boxes and only accept listed values', () => {
  let found = null;
  for (const o of C.ops) { walk(readForm(o), f => { if (!found && f.type === 'multi' && f.path.length === 2) found = { o, f }; }); if (found) break; }
  if (!found) throw new Error('no multi field');
  const { o, f } = found, fl = readForm(o);
  const ok = F.assemble(fl, g => g.k === f.k ? f.opts[0] : g.def);
  eq(ok.vals[f.path[0]][f.path[1]], [f.opts[0]]);
  eq(F.assemble(fl, g => g.k === f.k ? 'NOT_A_VALUE' : g.def).errs[f.k], 'Not a valid value: NOT_A_VALUE');
});
t('rows: untouched rows are ignored, filled rows become a list, CSV can give the list as JSON', () => {
  let found = null;
  for (const o of C.ops) { for (const f of readForm(o)) if (!found && f.type === 'rows' && !f.req && f.rowFields(0).every(g => g.type !== 'rows' && !g.req && g.fill === undefined) && f.rowFields(0).some(g => g.type === 'text')) found = { o, f }; if (found) break; }
  if (!found) throw new Error('no simple rows field');
  const { o, f } = found, text = f.rowFields(0).find(g => g.type === 'text');
  const v = { [f.k + '#n']: '3', [text.k]: 'a', [text.k.replace('[0]', '[2]')]: 'c' };
  const fl = readForm(o, v), r = F.assemble(fl, g => v[g.k]);
  const list = f.rel.reduce((x, k) => x && x[k], r.vals);
  eq(list, [{ [text.rel[0]]: 'a' }, { [text.rel[0]]: 'c' }]);
  const r2 = F.assemble(readForm(o), g => g.k === f.k ? '[{"x":1}]' : undefined);
  eq(f.rel.reduce((x, k) => x && x[k], r2.vals), [{ x: 1 }]);
  eq(F.assemble(readForm(o), g => g.k === f.k ? '{"x":1}' : undefined).errs[f.k], 'Must be a JSON list: [ … ]');
});
t('a default inside an optional group is only sent once the group is filled in', () => {
  // Ref inputs without a live list keep "Find by" (default ID) + "ID or name".
  let found = null;
  for (const o of C.ops) { walk(readForm(o), g => { if (!found && g.label === 'Find by' && !g.req && g.reqInGroup && g.fill === 'ID' && !/\[/.test(g.k)) found = { o, g }; }); if (found) break; }
  if (!found) throw new Error('no optional Find by field');
  const { o, g } = found, inputK = g.k.replace(/by$/, 'input');
  eq(F.assemble(readForm(o), f => f.def), F.assemble(readForm(o), f => f.def), 'stable');
  const empty = F.assemble(readForm(o), f => f.def), filled = F.assemble(readForm(o), f => f.k === inputK ? '42' : f.def);
  const at = (vals, p) => p.reduce((x, k) => x && x[k], vals), parent = g.path.slice(0, -1);
  eq(at(empty.vals, parent), undefined, 'untouched group stays out');
  eq(at(filled.vals, parent), { input: '42', by: 'ID' });
});

console.log('Write values');
t('a list block becomes rows and assembles to a list', () => {
  const t0 = Object.keys(P.resources).find(r => writeForm(r).some(f => f.type === 'rows' && !f.map));
  const fl = writeForm(t0), f = fl.find(x => x.type === 'rows' && !x.map), sub = f.rowFields(0).find(g => g.type === 'text' || g.type === 'choice');
  const v = { [f.k + '#n']: '1', [sub.k]: 'X' }, r = F.assemble(writeForm(t0, v), g => v[g.k]);
  eq(f.rel.reduce((x, k) => x && x[k], r.vals), [sub.rel.reduceRight((acc, k) => ({ [k]: acc }), 'X')]);
});
t('a map of objects becomes rows with a Key box', () => {
  const v = { 'section_data#n': '2', 'section_data[0]._key': 's1', 'section_data[0].section_index': '1', 'section_data[1]._key': 's1', 'section_data[1].section_index': '2' };
  const fl = writeForm('cato_bulk_lf_move_rule', v), r = F.assemble(fl, g => v[g.k]);
  eq(r.errs['section_data[1]._key'], 'This key is used twice');
  v['section_data[1]._key'] = 's2';
  eq(F.assemble(writeForm('cato_bulk_lf_move_rule', v), g => v[g.k]).vals.section_data, { s1: { section_index: 1 }, s2: { section_index: 2 } });
  eq(F.assemble(writeForm('cato_bulk_lf_move_rule', {}), () => undefined).errs.section_data, 'Add at least one section data');
});
t('site and host ID boxes become live lists from Cato', () => {
  const calls = [], ctx = { E, G, lookup: (k, id) => { calls.push(k + ':' + id); return { status: 'ok', items: [{ v: '1001', l: 'HQ (1001)' }] }; } };
  const r = Object.keys(P.resources).find(r => P.resources[r].block.attributes && P.resources[r].block.attributes.site_id);
  const f = F.buildFields(ctx, r, P.resources[r].block, {}).find(x => x.k === 'site_id');
  eq([f.type, f.strict, f.opts.length], ['choice', false, 1]);
  if (!calls.includes('entity:site')) throw new Error('site list not asked for');
});

t('network range: Routed needs a gateway, VLAN a VLAN ID, and settings for other types are not sent', () => {
  const vals = v => ({ interface_index: 'LAN1', name: 'a', range_type: v, site_id: '1', subnet: '10.0.0.0/24' });
  const run = (v, extra) => { const x = { ...vals(v), ...(extra || {}) }; return F.assemble(writeForm('cato_network_range', x), f => x[f.k]); };
  eq(run('Routed').errs, { gateway: 'Required' });
  eq(run('Routed', { gateway: '10.0.0.1' }).errs, {});
  eq(run('VLAN').errs, { vlan: 'Required' });
  eq(run('Direct', { gateway: '10.0.0.1', vlan: '5' }).vals, vals('Direct'), 'gateway and VLAN are dropped for Direct');
  const g = writeForm('cato_network_range', {}).find(f => f.k === 'gateway');
  eq([g.req, g.whenNote], [false, 'Required when Range type is Routed. The next-hop router: an address inside the range of the LAN it sits on (usually the site’s native/transit range)']);
});
t('network range must say which LAN interface it is on; a link counts', () => {
  const run = x => F.assemble(writeForm('cato_network_range', x), f => x[f.k]);
  const base = { name: 'a', range_type: 'Direct', site_id: '1', subnet: '10.0.0.0/24' };
  eq(Object.keys(run(base).errs), ['interface_id']);
  eq(run({ ...base, interface_id: '@link:lan' }).errs, {});
  eq(run({ ...base, interface_index: 'INT_5' }).errs, {});
});
t('LAN interface of a LAN type needs local IP and subnet; a LAG member does not', () => {
  const run = x => F.assemble(writeForm('cato_lan_interface', x), f => x[f.k]);
  const base = { name: 'L', site_id: '1', interface_id: 'INT_6' };
  eq(run({ ...base, dest_type: 'LAN' }).errs, { local_ip: 'Required', subnet: 'Required' });
  eq(run({ ...base, dest_type: 'LAN', local_ip: '10.6.0.1', subnet: '10.6.0.0/24' }).errs, {});
  eq(run({ ...base, dest_type: 'LAN_LAG_MEMBER' }).errs, {});
});
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);

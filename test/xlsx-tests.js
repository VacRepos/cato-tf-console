// Excel writer/reader: the workbook the console generates, and reading files saved by other tools.
const fs = require('fs'), path = require('path'), { execFileSync } = require('child_process');
const XL = require('../public/xlsx.js');
let pass = 0, fail = 0;
const tests = [];
const t = (n, fn) => tests.push([n, fn]);
const eq = (a, b, m) => { const x = JSON.stringify(a), y = JSON.stringify(b); if (x !== y) throw new Error((m || 'not equal') + `\n     got      ${x}\n     expected ${y}`); };
const cols = [
  { name: 'terraform_name', req: true, prompt: 'Required. A short unique name.', help: ['Basics', 'Terraform name', 'letters…', ''] },
  { name: 'connection_type', req: true, list: ['SOCKET_X1500', 'SOCKET_X1600', 'SOCKET_X1700'], strict: true, prompt: 'Required. Pick the socket model.', help: ['Basics', 'Connection type', '3 values', ''] },
  { name: 'site_id', req: true, list: ['LAB-Core (1000)', 'Smith & Co <HQ> (1001)'], strict: false, prompt: 'Pick the site.', help: ['Basics', 'Site', 'Name (ID)', ''] },
  { name: 'description', req: false, help: ['Basics', 'Description', '', 'optional'] }
];
t('the generated workbook reads back: header and example row', async () => {
  const wb = XL.workbook({ columns: cols, example: ['example_1', 'SOCKET_X1600', '', 'It’s "quoted" & <ok>'], title: 'Socket site' });
  const rows = await XL.readRows(wb);
  eq(rows, [['terraform_name', 'connection_type', 'site_id', 'description'], ['example_1', 'SOCKET_X1600', '', 'It’s "quoted" & <ok>']]);
});
t('the workbook has Rows, Help and a hidden Lists sheet, dropdowns on list columns, and named ranges', async () => {
  const z = await XL.unzip(XL.workbook({ columns: cols, example: ['x'] }));
  const txt = n => new TextDecoder().decode(z[n].data);
  const wb = txt('xl/workbook.xml'), s1 = txt('xl/worksheets/sheet1.xml'), s3 = txt('xl/worksheets/sheet3.xml');
  if (!/name="Rows"/.test(wb) || !/name="Help"/.test(wb) || !/name="Lists"[^>]*state="hidden"|state="hidden"[^>]*name="Lists"/.test(wb.replace(/sheetId="3" /, ''))) throw new Error('sheets missing: ' + wb);
  if (!/<definedName name="L_1">Lists!\$A\$2:\$A\$4<\/definedName>/.test(wb) || !/<definedName name="L_2">Lists!\$B\$2:\$B\$3<\/definedName>/.test(wb)) throw new Error('named ranges wrong: ' + wb);
  if (!/sqref="B2:B2000"><formula1>L_1<\/formula1>/.test(s1) || !/errorStyle="stop"[^>]*sqref="B2/.test(s1) || !/errorStyle="warning"[^>]*sqref="C2/.test(s1)) throw new Error('dropdowns wrong');
  if (!/Smith &amp; Co &lt;HQ&gt; \(1001\)/.test(s3)) throw new Error('list values not escaped');
  if (!/state="frozen"/.test(s1)) throw new Error('header not frozen');
});
t('opens in a real spreadsheet library: dropdowns and hidden Lists sheet survive', () => {
  const f = path.join(require('os').tmpdir(), 'ctfc-xlsx-test.xlsx'); fs.writeFileSync(f, XL.workbook({ columns: cols, example: ['example_1', 'SOCKET_X1600'] }));
  let out;
  try { out = execFileSync('python3', ['-c', `import openpyxl,sys,json;wb=openpyxl.load_workbook(sys.argv[1]);r=wb['Rows'];print(json.dumps({"sheets":wb.sheetnames,"hidden":wb['Lists'].sheet_state,"dv":sorted([(str(d.sqref),d.formula1,d.errorStyle) for d in r.data_validations.dataValidation if d.type=='list']),"a2":r['B2'].value,"names":sorted(wb.defined_names.keys())}))`, f], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }); }
  catch (e) { if (/No module named|not found|ENOENT/.test(String(e.stderr || e.message))) { console.log('     (skipped: python3 with openpyxl not installed)'); return; } throw e; }
  const j = JSON.parse(out);
  eq(j.sheets, ['Rows', 'Help', 'Lists']); eq(j.hidden, 'hidden'); eq(j.a2, 'SOCKET_X1600'); eq(j.names, ['L_1', 'L_2']);
  eq(j.dv, [['B2:B2000', 'L_1', 'stop'], ['C2:C2000', 'L_2', 'warning']]);
});
t('reads a compressed workbook saved by another tool (shared strings, numbers, booleans, blank rows)', async () => {
  const rows = await XL.readRows(fs.readFileSync(path.join(__dirname, 'fixtures', 'openpyxl-rows.xlsx')));
  eq(rows, [['terraform_name', 'name', 'site_id', 'vlan', 'mdns_reflector', 'subnet'], ['r1', 'Users & Guests', 'LAB-Edge-01 (1001)', '100', 'true', '10.1.0.0/24'], ['r2', 'Café <Main>', '1002', '', 'false', '10.2.0.0/24']]);
});
t('a file that is not a workbook gives a plain error', async () => {
  let msg = ''; try { await XL.readRows(new TextEncoder().encode('a,b\n1,2')); } catch (e) { msg = e.message; }
  eq(msg, 'This file is not an Excel workbook (.xlsx).');
});
(async () => {
  console.log('Excel tests');
  for (const [n, fn] of tests) { try { await fn(); pass++; console.log('  ✓ ' + n); } catch (e) { fail++; console.log('  ✕ ' + n + '\n     ' + e.message); } }
  console.log(`\n${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
})();

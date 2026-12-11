/* Minimal Excel (.xlsx) writer and reader, no libraries.
   Writer: a "Rows" sheet (header + example row, a dropdown per column with a known list, a short
   prompt when a cell is selected), a "Help" sheet (one line per column) and a hidden "Lists" sheet
   that the dropdowns point at. Files are stored uncompressed in the zip.
   Reader: the "Rows" sheet (or the first sheet) of any .xlsx, as rows of strings. Excel compresses
   its files, so reading uses the built-in DecompressionStream (browsers and Node 18+). */
(function (root) {
  'use strict';
  const enc = new TextEncoder();
  const X = s => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '');
  const colName = i => { let s = ''; i++; while (i) { const m = (i - 1) % 26; s = String.fromCharCode(65 + m) + s; i = Math.floor((i - 1) / 26); } return s; };
  const colIndex = ref => { let n = 0; for (const ch of ref.replace(/\d+$/, '')) n = n * 26 + (ch.charCodeAt(0) - 64); return n - 1; };

  /* ---------- zip ---------- */
  const CRC = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
  function crc32(b) { let c = 0xffffffff; for (let i = 0; i < b.length; i++) c = CRC[(c ^ b[i]) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; }
  function zip(files) {
    const parts = [], central = []; let off = 0;
    for (const f of files) {
      const name = enc.encode(f.name), data = typeof f.data === 'string' ? enc.encode(f.data) : f.data, crc = crc32(data);
      const h = new DataView(new ArrayBuffer(30));
      h.setUint32(0, 0x04034b50, true); h.setUint16(4, 20, true); h.setUint16(6, 0x0800, true); h.setUint16(8, 0, true);
      h.setUint16(10, 0, true); h.setUint16(12, 0x21, true); h.setUint32(14, crc, true); h.setUint32(18, data.length, true); h.setUint32(22, data.length, true);
      h.setUint16(26, name.length, true); h.setUint16(28, 0, true);
      parts.push(new Uint8Array(h.buffer), name, data);
      const c = new DataView(new ArrayBuffer(46));
      c.setUint32(0, 0x02014b50, true); c.setUint16(4, 20, true); c.setUint16(6, 20, true); c.setUint16(8, 0x0800, true); c.setUint16(10, 0, true);
      c.setUint16(12, 0, true); c.setUint16(14, 0x21, true); c.setUint32(16, crc, true); c.setUint32(20, data.length, true); c.setUint32(24, data.length, true);
      c.setUint16(28, name.length, true); c.setUint32(42, off, true);
      central.push(new Uint8Array(c.buffer), name);
      off += 30 + name.length + data.length;
    }
    const cdSize = central.reduce((n, p) => n + p.length, 0), e = new DataView(new ArrayBuffer(22));
    e.setUint32(0, 0x06054b50, true); e.setUint16(8, files.length, true); e.setUint16(10, files.length, true); e.setUint32(12, cdSize, true); e.setUint32(16, off, true);
    const all = [...parts, ...central, new Uint8Array(e.buffer)], out = new Uint8Array(all.reduce((n, p) => n + p.length, 0));
    let p = 0; for (const a of all) { out.set(a, p); p += a.length; }
    return out;
  }
  async function unzip(buf) {
    const b = new Uint8Array(buf), v = new DataView(b.buffer, b.byteOffset, b.byteLength), out = {};
    let eo = -1; for (let i = b.length - 22; i >= Math.max(0, b.length - 70000); i--) if (v.getUint32(i, true) === 0x06054b50) { eo = i; break; }
    if (eo < 0) throw new Error('This file is not an Excel workbook (.xlsx).');
    let p = v.getUint32(eo + 16, true); const n = v.getUint16(eo + 10, true), dec = new TextDecoder();
    for (let i = 0; i < n; i++) {
      if (v.getUint32(p, true) !== 0x02014b50) throw new Error('The Excel file looks damaged.');
      const method = v.getUint16(p + 10, true), csize = v.getUint32(p + 20, true), nl = v.getUint16(p + 28, true), xl = v.getUint16(p + 30, true), cl = v.getUint16(p + 32, true), lo = v.getUint32(p + 42, true);
      const name = dec.decode(b.subarray(p + 46, p + 46 + nl)); p += 46 + nl + xl + cl;
      const ds = lo + 30 + v.getUint16(lo + 26, true) + v.getUint16(lo + 28, true), data = b.subarray(ds, ds + csize);
      out[name] = { method, data };
    }
    return out;
  }
  async function entryText(e) {
    if (!e) return null;
    if (e.method === 0) return new TextDecoder().decode(e.data);
    if (e.method !== 8) throw new Error('The Excel file uses an unsupported compression.');
    if (typeof DecompressionStream === 'undefined') throw new Error('This browser cannot open Excel files. Save the sheet as CSV and upload that.');
    const s = new Blob([e.data]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
    return new Response(s).text();
  }

  /* ---------- reader ---------- */
  const unX = s => s.replace(/&(#x[0-9a-f]+|#\d+|amp|lt|gt|quot|apos);/gi, (m, c) => c[0] === '#' ? String.fromCodePoint(c[1].toLowerCase() === 'x' ? parseInt(c.slice(2), 16) : parseInt(c.slice(1), 10)) : { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" }[c.toLowerCase()]);
  const textOf = xml => unX((xml.replace(/<rPh\b[\s\S]*?<\/rPh>/g, '').match(/<t\b[^>]*>[\s\S]*?<\/t>|<t\b[^>]*\/>/g) || []).map(t => t.replace(/^<t\b[^>]*>|<\/t>$|^<t\b[^>]*\/>$/g, '')).join(''));
  async function readRows(buf) {
    const z = await unzip(buf);
    const wb = await entryText(z['xl/workbook.xml']); if (!wb) throw new Error('This file is not an Excel workbook (.xlsx).');
    const rels = (await entryText(z['xl/_rels/workbook.xml.rels'])) || '';
    const sheets = [...wb.matchAll(/<sheet\b([^>]*)\/?>/g)].map(m => ({ name: unX((/\bname="([^"]*)"/.exec(m[1]) || [])[1] || ''), rid: (/\br:id="([^"]*)"/.exec(m[1]) || [])[1] }));
    const pick = sheets.find(s => s.name.toLowerCase() === 'rows') || sheets[0]; if (!pick) throw new Error('The workbook has no sheets.');
    const rel = [...rels.matchAll(/<Relationship\b([^>]*)\/?>/g)].map(m => m[1]).find(a => new RegExp(`\\bId="${pick.rid}"`).test(a));
    let target = rel ? (/\bTarget="([^"]*)"/.exec(rel) || [])[1] : 'worksheets/sheet1.xml';
    target = target.startsWith('/') ? target.slice(1) : 'xl/' + target.replace(/^\.\//, '');
    const xml = await entryText(z[target]); if (!xml) throw new Error(`Couldn't find the sheet “${pick.name}” in the file.`);
    const ssx = await entryText(z['xl/sharedStrings.xml']), shared = ssx ? [...ssx.matchAll(/<si>([\s\S]*?)<\/si>/g)].map(m => textOf(m[1])) : [];
    const rows = []; let rn = 0;
    for (const rm of xml.matchAll(/<row\b([^>]*?)(?:\/>|>([\s\S]*?)<\/row>)/g)) {
      const r = (/\br="(\d+)"/.exec(rm[1]) || [])[1]; rn = r ? Number(r) : rn + 1;
      const cells = []; let cn = 0;
      for (const cm of (rm[2] || '').matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
        const ref = (/\br="([A-Z]+\d*)"/.exec(cm[1]) || [])[1], t = (/\bt="([^"]*)"/.exec(cm[1]) || [])[1] || 'n', inner = cm[2] || '';
        const ci = ref ? colIndex(ref) : cn; cn = ci + 1;
        const vv = (/<v>([\s\S]*?)<\/v>/.exec(inner) || [])[1];
        let val = '';
        if (t === 's') val = shared[Number(vv)] ?? '';
        else if (t === 'inlineStr') val = textOf((/<is>([\s\S]*?)<\/is>/.exec(inner) || [])[1] || '');
        else if (t === 'b') val = vv === '1' ? 'true' : vv === '0' ? 'false' : '';
        else if (t === 'e') val = '';
        else val = vv !== undefined ? unX(vv) : '';
        cells[ci] = val;
      }
      rows[rn - 1] = Array.from(cells, c => c ?? '');
    }
    const dense = Array.from(rows, r => (r || []).map(c => String(c).trim()));
    while (dense.length && !dense[dense.length - 1].some(Boolean)) dense.pop();
    return dense.filter((r, i) => i === 0 || r.some(Boolean));
  }

  /* ---------- writer ---------- */
  const cell = (r, c, v, s) => `<c r="${colName(c)}${r}" t="inlineStr"${s ? ` s="${s}"` : ''}><is><t xml:space="preserve">${X(v)}</t></is></c>`;
  const cut = (s, n) => { s = String(s || ''); return s.length > n ? s.slice(0, n - 1) + '…' : s; };
  // columns: [{ name, req, list: [values] | null, strict, prompt, help: [section, what, allowed, notes], width }]
  function workbook({ columns, example, title }) {
    const lists = columns.map((c, i) => ({ c, i })).filter(x => x.c.list && x.c.list.length);
    const names = lists.map((x, j) => ({ name: `L_${j + 1}`, ref: `Lists!$${colName(j)}$2:$${colName(j)}$${x.c.list.length + 1}`, col: x.i }));
    const nameOf = Object.fromEntries(names.map(n => [n.col, n.name]));
    const rows = `<row r="1">${columns.map((c, i) => cell(1, i, c.name, c.req ? 2 : 1)).join('')}</row>` + (example ? `<row r="2">${columns.map((c, i) => example[i] !== undefined && example[i] !== '' ? cell(2, i, example[i], 4) : '').join('')}</row>` : '');
    const dv = columns.map((c, i) => {
      const ref = `${colName(i)}2:${colName(i)}2000`, pr = c.prompt ? ` showInputMessage="1" promptTitle="${X(cut(c.name, 32))}" prompt="${X(cut(c.prompt, 250))}"` : '';
      if (nameOf[i]) return `<dataValidation type="list" allowBlank="1"${pr} showErrorMessage="1" errorStyle="${c.strict ? 'stop' : 'warning'}" errorTitle="Not in the list" error="${X(c.strict ? 'Pick a value from the dropdown.' : 'This value is not in the list. Keep it only if you are sure (for example an ID).')}" sqref="${ref}"><formula1>${nameOf[i]}</formula1></dataValidation>`;
      return pr ? `<dataValidation type="none" allowBlank="1"${pr} sqref="${ref}"/>` : '';
    }).filter(Boolean);
    const sheetRows = `<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetViews><sheetView workbookViewId="0" tabSelected="1"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/><selection pane="bottomLeft" activeCell="A2" sqref="A2"/></sheetView></sheetViews><sheetFormatPr defaultRowHeight="15"/>`
      + `<cols>${columns.map((c, i) => `<col min="${i + 1}" max="${i + 1}" width="${c.width || Math.min(48, Math.max(14, c.name.length + 4))}" style="4" customWidth="1"/>`).join('')}</cols>`
      + `<sheetData>${rows}</sheetData>${dv.length ? `<dataValidations count="${dv.length}">${dv.join('')}</dataValidations>` : ''}</worksheet>`;
    const hh = ['Column', 'Required', 'Section', 'What it is', 'Allowed values', 'Notes'];
    const helpRows = [`<row r="1">${cell(1, 0, title || 'How to fill this in', 1)}</row>`,
      `<row r="2">${cell(2, 0, 'Fill one row per item on the Rows sheet, starting at row 2 (replace the example row). Columns with a dropdown only take values from the list. Then upload this file in Cato TF Console: it checks every row before anything is planned.', 3)}</row>`,
      `<row r="4">${hh.map((h, i) => cell(4, i, h, 1)).join('')}</row>`,
      ...columns.map((c, k) => `<row r="${k + 5}">${[c.name, c.req ? 'Yes' : 'No', ...(c.help || [])].map((v, i) => v !== undefined && v !== '' ? cell(k + 5, i, v, 3) : '').join('')}</row>`)];
    const sheetHelp = `<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetViews><sheetView workbookViewId="0"><pane ySplit="4" topLeftCell="A5" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews><sheetFormatPr defaultRowHeight="15"/><cols><col min="1" max="1" width="40" customWidth="1"/><col min="2" max="2" width="10" customWidth="1"/><col min="3" max="3" width="24" customWidth="1"/><col min="4" max="4" width="34" customWidth="1"/><col min="5" max="5" width="50" customWidth="1"/><col min="6" max="6" width="60" customWidth="1"/></cols><sheetData>${helpRows.join('')}</sheetData><mergeCells count="1"><mergeCell ref="A2:F2"/></mergeCells></worksheet>`;
    const maxLen = Math.max(0, ...lists.map(x => x.c.list.length));
    const listRows = [`<row r="1">${lists.map((x, j) => cell(1, j, x.c.name, 1)).join('')}</row>`];
    for (let r = 0; r < maxLen; r++) listRows.push(`<row r="${r + 2}">${lists.map((x, j) => x.c.list[r] !== undefined ? cell(r + 2, j, x.c.list[r]) : '').join('')}</row>`);
    const sheetLists = `<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>${listRows.join('')}</sheetData></worksheet>`;
    const wbx = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><bookViews><workbookView activeTab="0"/></bookViews><sheets><sheet name="Rows" sheetId="1" r:id="rId1"/><sheet name="Help" sheetId="2" r:id="rId2"/><sheet name="Lists" sheetId="3" state="hidden" r:id="rId3"/></sheets>${names.length ? `<definedNames>${names.map(n => `<definedName name="${n.name}">${n.ref}</definedName>`).join('')}</definedNames>` : ''}</workbook>`;
    const styles = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts><fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FFFFE699"/><bgColor indexed="64"/></patternFill></fill></fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="5"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="49" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1" applyNumberFormat="1"/><xf numFmtId="49" fontId="1" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1" applyNumberFormat="1"/><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0" applyAlignment="1"><alignment wrapText="1" vertical="top"/></xf><xf numFmtId="49" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/></cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`;
    const ws = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
    return zip([
      { name: '[Content_Types].xml', data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/worksheets/sheet2.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/worksheets/sheet3.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>` },
      { name: '_rels/.rels', data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>` },
      { name: 'xl/workbook.xml', data: wbx },
      { name: 'xl/_rels/workbook.xml.rels', data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet2.xml"/><Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet3.xml"/><Relationship Id="rId4" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>` },
      { name: 'xl/styles.xml', data: styles },
      { name: 'xl/worksheets/sheet1.xml', data: ws + sheetRows },
      { name: 'xl/worksheets/sheet2.xml', data: ws + sheetHelp },
      { name: 'xl/worksheets/sheet3.xml', data: ws + sheetLists }
    ]);
  }
  const api = { workbook, readRows, zip, unzip, crc32 };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.CTFC_XLSX = api;
})(typeof window !== 'undefined' ? window : globalThis);

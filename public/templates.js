'use strict';
// Templates (sets of Terraform resources with prefilled values, shared by all accounts),
// template runs (by hand or one set of resources per CSV row, planned and applied together),
// and the States page (everything in each account's Terraform state).
// Loaded after app.js and uses its helpers.

Object.assign(S, { templates: null, tpl: null, tplDirty: false, tplOpen: {}, wmode: 'single', trun: null, tfstate: null });

const LABEL_OK = /^[a-zA-Z_][a-zA-Z0-9_-]{0,63}$/;
const slug = s => String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '').replace(/^(\d)/, '_$1').slice(0, 40);
const clone = o => JSON.parse(JSON.stringify(o));
const isLink = v => typeof v === 'string' && v.startsWith('@link:');
const tplById = id => (S.templates || []).find(t => t.id === id);
const runTpl = () => S.trun && tplById(S.trun.tplId);

// Forms for template items: "tpl:<label>" while editing a template, "run:<label>" in a run.
EXTRA_FORMS.push(id => {
  let m = /^tpl:(.+)$/.exec(id);
  if (m && S.tpl) {
    const it = S.tpl.items.find(i => i.label === m[1]); if (!it) return null;
    it.other = it.other || {};
    return { id, type: it.type, values: it.values, other: it.other, errs: {}, linkItems: S.tpl.items, self: it.label, onChange: () => markDirty() };
  }
  m = /^run:(.+)$/.exec(id);
  if (m && S.trun) {
    const t = runTpl(), it = t && t.items.find(i => i.label === m[1]); if (!it) return null;
    return { id, type: it.type, values: S.trun.values[it.label], other: S.trun.other[it.label], errs: S.trun.errs[it.label] || {}, linkItems: t.items, self: it.label, pre: it.values, onChange: () => { S.trun.check = null; } };
  }
  return null;
});
function markDirty() { if (!S.tplDirty) { S.tplDirty = true; const b = $('tplSave'); if (b) { b.disabled = false; b.textContent = 'Save template'; } } }

async function loadTemplates() { try { S.templates = await api('GET', '/api/templates'); } catch (e) { S.templates = []; toast(e.message); } }
function needSchemaHTML(what) {
  return `<div class="callout"><b>Load the Cato provider schema first</b><p>${what} are built from the provider's list of resources. Load it once under Setup (it needs Terraform, not a key).</p><button class="btn" data-act="view" data-v="setup">Open Setup</button></div>`;
}

/* ---------- templates list + editor ---------- */
function templatesViewHTML() {
  if (!S.schema) return `<div class="page">${needSchemaHTML('Templates')}</div>`;
  if (!S.templates) { loadTemplates().then(render); return '<div class="page"><div class="spin">Loading templates…</div></div>'; }
  if (S.tpl) return templateEditorHTML();
  const list = S.templates.slice().sort((a, b) => a.name.localeCompare(b.name));
  return `<div class="page"><div class="page-h"><div><h1>Templates</h1><p class="lede">A template is a set of Terraform resources with values filled in ahead of time. Run it in Write mode, by hand or once for every row of a CSV. Templates are shared by all your accounts.</p></div><button class="btn primary" data-act="tpl-new">New template</button></div>
    <ol class="steps-line"><li><b>Create</b> pick the resources</li><li><b>Prefill</b> values that stay the same</li><li><b>Run</b> from Write mode, by hand or with a CSV</li></ol>
    ${list.length ? `<div class="tpl-grid">${list.map(t => `<article class="tpl-card"><div class="tpl-card-h"><h2>${esc(t.name)}</h2><span class="muted">${t.items.length} resource${t.items.length === 1 ? '' : 's'}</span></div>
      ${t.description ? `<p class="tpl-desc">${esc(t.description)}</p>` : ''}
      <div class="tpl-chips">${t.items.map(i => `<span class="chip" title="${esc(i.type)}"><b>${esc(i.label)}</b> ${esc(wInfo(i.type).name)}</span>`).join('')}</div>
      <div class="tpl-card-f"><span class="muted">Updated ${fmtWhen(t.updated)}</span><div class="btn-row"><button class="btn sm" data-act="tpl-open" data-id="${t.id}">Open</button><button class="btn sm" data-act="tpl-run" data-id="${t.id}" data-csv="1" title="Open the run with Values from CSV: pick columns, generate the CSV, upload it">CSV…</button><button class="btn sm primary-w" data-act="tpl-run" data-id="${t.id}">Run…</button></div></div></article>`).join('')}</div>`
      : '<div class="empty">No templates yet. Create one, tick the resources it should deploy, then prefill the values that stay the same every time.</div>'}</div>`;
}

function itemLabelFor(type, taken) {
  const base = type.replace(/^cato_/, '').replace(/^socket_site$/, 'site').replace(/^ipsec_site$/, 'ipsec');
  let l = base, n = 2; while (taken.includes(l)) l = `${base}_${n++}`; return l;
}
let TM = { sel: [], q: '', name: '', desc: '', addTo: false };
function tplPickModal() {
  const add = TM.addTo, q = TM.q.trim().toLowerCase();
  const items = Object.keys(S.schema.resources).sort().map(t => ({ t, ...wInfo(t) }));
  return `<div class="modal-h"><h2>${add ? 'Add resources to the template' : 'New template'}</h2><button class="btn ghost sm" data-act="m-close">Close</button></div>
  <div class="modal-b">
    ${add ? '' : `<div class="field"><label for="tm_name">Name<span class="req">Required</span></label><input id="tm_name" data-tm="name" type="text" value="${esc(TM.name)}" placeholder="e.g. Branch site with WAN link" autocomplete="off"></div>
    <div class="field"><label for="tm_desc">Description</label><input id="tm_desc" data-tm="desc" type="text" value="${esc(TM.desc)}" placeholder="What this deploys and when to use it" autocomplete="off"></div>`}
    <div class="field"><label for="tm_q">Resources <span class="muted">(${TM.sel.length} selected)</span></label><input id="tm_q" class="search" data-tm="q" type="text" value="${esc(TM.q)}" placeholder="Search ${items.length} resources" autocomplete="off"></div>
    <div class="tm-list" id="tm-list">${tplPickListHTML(items, q)}</div>
  </div>
  <div class="modal-f"><span class="muted tm-count">${TM.sel.length ? TM.sel.map(t => esc(wInfo(t).name)).join(', ') : 'Tick one or more resources'}</span><button class="btn ghost" data-act="m-close">Cancel</button><button class="btn primary" data-act="${add ? 'tm-add' : 'tm-create'}"${TM.sel.length ? '' : ' disabled'}>${add ? `Add ${TM.sel.length || ''}` : 'Create template'}</button></div>`;
}
function tplPickListHTML(items, q) {
  const hits = items.filter(x => !q || (x.t + ' ' + x.name + ' ' + x.group).toLowerCase().includes(q));
  if (!hits.length) return '<p class="muted">Nothing matches.</p>';
  const groups = {}; hits.forEach(x => (groups[x.group] = groups[x.group] || []).push(x));
  return Object.keys(groups).sort().map(g => `<div class="tm-g"><div class="tm-gh">${esc(g)}</div>${groups[g].map(x => `<label class="tm-row"><input type="checkbox" data-tmsel="${esc(x.t)}"${TM.sel.includes(x.t) ? ' checked' : ''}><span class="tm-n">${esc(x.name)}</span><code>${esc(x.t)}</code></label>`).join('')}</div>`).join('');
}

function templateEditorHTML() {
  const t = S.tpl;
  return `<div class="page wide tpl-ed"><div class="page-h"><div><button class="linkbtn" data-act="tpl-back">← All templates</button><h1>${esc(t.name || 'Untitled template')}</h1></div>
    <div class="btn-row"><button class="btn ghost" data-act="tpl-del">Delete</button><button class="btn" data-act="tm-open-add">Add resources</button><button class="btn" data-act="tpl-run" data-id="${t.id}" data-csv="1"${S.tplDirty ? ' disabled title="Save first"' : ' title="Open the run with Values from CSV: pick columns, generate the CSV, upload it"'}>Generate CSV…</button><button class="btn" data-act="tpl-run" data-id="${t.id}"${S.tplDirty ? ' disabled title="Save first"' : ''}>Run…</button><button class="btn primary" id="tplSave" data-act="tpl-save"${S.tplDirty ? '' : ' disabled'}>${S.tplDirty ? 'Save template' : 'Saved'}</button></div></div>
    <div class="form-grid tpl-meta"><div class="field"><label for="tp_name">Name<span class="req">Required</span></label><input id="tp_name" data-tp="name" type="text" value="${esc(t.name)}" autocomplete="off"></div>
      <div class="field"><label for="tp_desc">Description</label><input id="tp_desc" data-tp="description" type="text" value="${esc(t.description || '')}" autocomplete="off"></div></div>
    <div class="callout plain"><b>Prefill what stays the same every time.</b><p>Leave the rest empty and fill it in when you run the template, by hand or with a CSV. Prefilled values aren't locked: you can still change any of them in a run. For ID fields, pick “Use … from this template” to link to a resource the template creates. Terraform then creates them in the right order and passes the new ID along.</p></div>
    ${t.items.length ? t.items.map((it, i) => tplItemHTML(it, i)).join('') : '<div class="empty">This template has no resources. Add some.</div>'}
  </div>`;
}
function tplItemHTML(it, i) {
  const form = formOf('tpl:' + it.label), fields = formFields(form), open = S.tplOpen[it.label] !== false;
  wantLookups(it.values);
  const filled = Object.entries(it.values).filter(([k, v]) => !k.endsWith('#n') && v !== '' && v != null).length;
  const req = fields.filter(f => f.req), opt = fields.filter(f => !f.req);
  return `<section class="tpl-item"><div class="tpl-item-h">
      <button class="tpl-tog" data-act="tpl-tog" data-l="${esc(it.label)}" aria-expanded="${open}" aria-label="${open ? 'Collapse' : 'Expand'}">${open ? '▾' : '▸'}</button>
      <div class="tpl-item-t"><input class="mono tpl-lab" data-tpllabel="${i}" value="${esc(it.label)}" aria-label="Resource name in the template" spellcheck="false"><span class="muted">${esc(wInfo(it.type).name)} · <code>${esc(it.type)}</code></span></div>
      <span class="pill plain">${filled} prefilled</span><button class="btn ghost sm" data-act="tpl-rm" data-i="${i}">Remove</button></div>
    ${open ? `<div class="tpl-item-b"><div class="form-grid">${groupedFieldsHTML(req, {}, form)}</div>
      ${opt.length ? `<details class="more"${S.tplOpen[it.label + ':opt'] ? ' open' : ''} data-tplopt="${esc(it.label)}"><summary>Optional settings (${opt.length})</summary><div class="form-grid">${groupedFieldsHTML(opt, {}, form)}</div></details>` : ''}</div>` : ''}
  </section>`;
}

/* ---------- CSV helpers shared by template runs and single resources ---------- */
// Extra checks for values typed into a CSV: a dropdown value must be one of its options.
function csvValueErrors(fields, values, prefix) {
  const errs = [];
  for (const f of fields) {
    const v = values[f.k]; if (v === undefined || v === '' || isLink(v)) continue;
    if (f.type === 'choice' && f.strict && f.opts.length && !f.opts.some(o => o.v === v)) {
      const sample = f.opts.slice(0, 6).map(o => o.v).join(', ');
      errs.push(`${prefix}${f.k}: “${v}” isn't a valid value${f.opts.length <= 6 ? ` (use ${sample})` : ` (e.g. ${sample}…)`}`);
    }
  }
  return errs;
}
// Rows can't be checked until Cato's state list has loaded (it decides if a state is required).
function csvLookupsPending(values) {
  let pending = false;
  for (const [k, v] of Object.entries(values)) if (/(^|\.)country_code$/.test(k) && v && !isLink(v)) { ensureLookup('countryState', 'country', v); const L = lookupFor('countryState', v); if (!L || L.status === 'loading') pending = true; }
  return pending;
}
function csvStamp() { const d = new Date(), p2 = n => String(n).padStart(2, '0'); return `${d.getFullYear()}${p2(d.getMonth() + 1)}${p2(d.getDate())}_${p2(d.getHours())}${p2(d.getMinutes())}${p2(d.getSeconds())}`; }
/* ---------- CSV column picker, shared by every Generate CSV ----------
   Columns: { c: column name, label, req: needs a value in every row, group, note, ex: example value }.
   Required columns are always in the CSV; optional ones are ticked by the user and remembered
   per generator in settings.csvCols[key]. An uploaded CSV may still hold any known column. */
S.csvPickOpen = S.csvPickOpen || {};
const LOCK_SVG = (c, label) => `<svg width="12" height="12" viewBox="0 0 16 16" ${label ? 'role="img" aria-label="Required"' : 'aria-hidden="true"'}><rect x="3" y="7" width="10" height="7" rx="1.5" fill="none" stroke="${c}" stroke-width="1.6"/><path d="M5.5 7V5a2.5 2.5 0 0 1 5 0v2" fill="none" stroke="${c}" stroke-width="1.6"/></svg>`;
function csvPicked(key) { const s = S.st && S.st.settings && S.st.settings.csvCols; return new Set((s && Array.isArray(s[key]) && s[key]) || []); }
const colOn = (x, p) => x.req || p.has(x.c) || (x.def && !p.has('!' + x.c));
function csvChosen(key, cols) { const p = csvPicked(key); return cols.filter(x => colOn(x, p)); }
async function saveCsvPicks(key, list) {
  const st = S.st.settings || {}; S.st.settings = { ...st, csvCols: { ...(st.csvCols || {}), [key]: list } };
  try { await api('POST', '/api/settings', { csvCols: { [key]: list } }); } catch (e) { toast('Could not save your column choice: ' + e.message); }
}
function csvPickerHTML(key, cols) {
  const p = csvPicked(key), nReq = cols.filter(x => x.req).length, opt = cols.filter(x => !x.req), nExtra = opt.filter(x => colOn(x, p)).length;
  const open = S.csvPickOpen[key] ?? true;
  const chip = x => { const on = colOn(x, p); return `<label class="cp-chip${x.req ? ' req' : on ? ' on' : ''}"><input type="checkbox"${on ? ' checked' : ''}${x.req ? ' disabled' : ` data-act="csvcol-toggle" data-key="${esc(key)}" data-col="${esc(x.c)}"`}><span class="cp-t"><span class="cp-l">${esc(x.label || x.c)}${x.req ? LOCK_SVG('var(--warn)', true) : ''}</span><code>${esc(x.c)}</code>${x.note ? `<span class="cp-note">${esc(x.note)}</span>` : ''}${x.hint ? `<span class="cp-hint">${esc(x.hint)}</span>` : ''}</span></label>`; };
  const counts = list => { const r = list.filter(x => x.req).length, o = list.length - r, e = list.filter(x => !x.req && colOn(x, p)).length; return [r ? `${r} required` : '', o ? `${e} of ${o} optional` : ''].filter(Boolean).join(' · '); };
  const links = (list, sec) => list.some(x => !x.req) ? `<span class="cp-links"><button type="button" class="linkbtn" data-act="csvcol-all" data-key="${esc(key)}"${sec !== undefined ? ` data-sec="${esc(sec)}"` : ''}>Add all optional</button><span aria-hidden="true">|</span><button type="button" class="linkbtn" data-act="csvcol-none" data-key="${esc(key)}"${sec !== undefined ? ` data-sec="${esc(sec)}"` : ''}>Required only</button></span>` : '';
  // Groups inside a list (Basics, Native range, Location…), as in the form.
  const groupsHTML = list => { const g = new Map(); for (const x of list) { const n = x.group || 'Other'; if (!g.has(n)) g.set(n, []); g.get(n).push(x); } return [...g].map(([n, l]) => `<div class="cp-group"><div class="cp-gh"><h4>${esc(n)}</h4><span class="muted">${counts(l)}</span></div><div class="cp-grid">${l.map(chip).join('')}</div></div>`).join(''); };
  // Sections: one per resource of a template, each its own collapsible block.
  const secs = new Map(); for (const x of cols) { const n = x.section || ''; if (!secs.has(n)) secs.set(n, []); secs.get(n).push(x); }
  const body = secs.size > 1 || !secs.has('') ? [...secs].map(([n, l]) => !n ? groupsHTML(l) : (() => { const sk = key + '|' + n, so = S.csvPickOpen[sk] ?? true; return `<details class="cp-sec" data-csvpick="${esc(sk)}"${so ? ' open' : ''}><summary><span class="cp-sec-t">${esc(n)}</span><span class="muted">${counts(l)}</span></summary><div class="cp-sec-b">${links(l, n) ? `<div class="cp-tools">${links(l, n)}</div>` : ''}${groupsHTML(l)}</div></details>`; })()).join('') : groupsHTML(cols);
  return `<details class="csvpick" data-csvpick="${esc(key)}"${open ? ' open' : ''}><summary><span class="csv-cols-h">Columns in your CSV</span><span class="cp-count"><b>${nReq + nExtra}</b> column${nReq + nExtra === 1 ? '' : 's'}: ${nReq} required · <span class="cp-x">${nExtra} extra you picked</span></span></summary>
    <div class="cp-body">
      <div class="cp-tools"><span class="cp-legend"><span>${LOCK_SVG('currentColor')} Required: always included</span><span><i class="cp-box"></i> Optional: tick to add</span></span>${opt.length ? links(cols) : ''}</div>
      ${body}
    </div></details>`;
}
// The CSV file: header of the chosen columns, then two example rows.
function csvFromCols(cols, first) { return [cols.map(x => x.c).join(','), [first, ...cols.slice(1).map(x => x.ex ?? '')].map(csvEsc).join(',')].join('\n') + '\n'; }
Object.assign(ACT, {
  'csvcol-toggle': async el => { const k = el.dataset.key, c = el.dataset.col, p = csvPicked(k), x = ((S.csvPickCols || {})[k] || []).find(y => y.c === c);
    if (x && x.def) { if (colOn(x, p)) { p.delete(c); p.add('!' + c); } else p.delete('!' + c); } else if (p.has(c)) p.delete(c); else p.add(c);
    await saveCsvPicks(k, [...p]); },
  'csvcol-all': async el => { const k = el.dataset.key, sec = el.dataset.sec, cols = ((S.csvPickCols || {})[k] || []).filter(x => !x.req && (sec === undefined || (x.section || '') === sec)), p = csvPicked(k); cols.forEach(x => { p.add(x.c); p.delete('!' + x.c); }); await saveCsvPicks(k, [...p]); },
  'csvcol-none': async el => { const k = el.dataset.key, sec = el.dataset.sec, cols = ((S.csvPickCols || {})[k] || []).filter(x => !x.req && (sec === undefined || (x.section || '') === sec)), p = csvPicked(k); cols.forEach(x => { p.delete(x.c); if (x.def) p.add('!' + x.c); }); await saveCsvPicks(k, [...p]); }
});
document.addEventListener('toggle', e => { if (e.target.dataset && e.target.dataset.csvpick !== undefined) S.csvPickOpen[e.target.dataset.csvpick] = e.target.open; }, true);
function csvBoxHTML({ has, name, cols, check, units, genAct, fileAttr, textAttr, textVal, openKey, openVal, note, pickKey, fix }) {
  if (pickKey) (S.csvPickCols = S.csvPickCols || {})[pickKey] = cols;
  const c = check, bad = c.rows.filter(r => r.errs.length);
  return `<div class="csvbox ${has ? 'has' : 'need'}" id="csvbox" data-dropzone>
    ${has ? '' : '<div class="csv-need" role="alert"><b>CSV required to continue.</b> Pick the columns you want, generate the CSV, fill in one row per resource, then upload it.</div>'}
    <div class="csv-btns"><button class="btn primary" data-act="${genAct}">⬇ Generate CSV</button><button class="btn" data-act="xlsx-gen" data-kind="${genAct === 'w-csv-gen' ? 'w' : 'tpl'}" title="An Excel file with a dropdown in every column that has a fixed list, and a Help sheet">⬇ Excel with dropdowns</button><label class="btn">⬆ Upload CSV or Excel<input type="file" accept="${UPLOAD_ACCEPT}" ${fileAttr} hidden></label><span class="csv-file">${has ? esc(name || 'pasted.csv') : 'No file yet'}</span>${has ? `<button class="btn ghost sm" data-act="csv-clear">Remove</button>` : ''}</div>
    <div class="csv-cols">${pickKey ? csvPickerHTML(pickKey, cols) : `<span class="csv-cols-h">Columns <span class="muted">(${cols.length}, <b>bold</b> = needs a value in every row)</span></span><div class="cols">${cols.map(x => `<code class="${x.req ? 'rq' : ''}">${esc(x.c)}</code>`).join('')}</div>`}<span class="tagline">${note}</span></div>
    <details data-csvopen="${esc(openKey)}"${openVal ? ' open' : ''}><summary>Paste or edit the CSV text</summary><textarea ${textAttr} rows="6" spellcheck="false" aria-label="CSV text">${esc(textVal)}</textarea></details>
    ${has ? `<div class="csv-res">${c.errors.map(e => `<div class="errbox">${esc(e)}</div>`).join('')}
      ${c.pending ? '<p class="muted">Looking up names and states in Cato…</p>' : `<p><b>${c.rows.length}</b> row${c.rows.length === 1 ? '' : 's'} → <b>${c.rows.length * units}</b> resource${c.rows.length * units === 1 ? '' : 's'}. ${bad.length ? `<span class="st-bad">${bad.length} row${bad.length === 1 ? '' : 's'} need fixing.</span>` : c.rows.length ? '<span class="st-ok">All rows look complete.</span>' : ''}</p>
      ${!bad.length && !c.errors.length && !c.pending ? confirmHTML(c) : ''}
      ${bad.length ? `<ul class="rowerrs">${bad.slice(0, 12).map(r => `<li><b>Row ${r.rowNo}${r.name ? ` (${esc(r.name)})` : ''}:</b> ${r.errs.slice(0, 4).map(esc).join('; ')}${r.errs.length > 4 ? ` +${r.errs.length - 4} more` : ''}</li>`).join('')}${bad.length > 12 ? `<li>…and ${bad.length - 12} more rows</li>` : ''}</ul>${fix ? fix(bad) : ''}` : ''}`}</div>` : ''}
  </div>`;
}

/* ---------- single resource from a CSV (Write mode) ---------- */
// Columns: terraform_name, then every field that isn't JSON. The form's values are the
// defaults: a cell left empty keeps the form's value.
Object.assign(S, { wInput: 'manual', wCsv: { text: '', name: '', check: null, open: false } });
const STATE_NOTE = 'Needed when the country has states (e.g. US)';
// IDs from Cato (sites, hosts, a site's LAN interfaces…): a CSV cell may hold the name instead,
// and it is looked up in the account. Unknown or shared names are row errors.
const REF_NAME = { site: 'site', host: 'host', vpnUser: 'VPN user', networkInterface: 'LAN interface', siteRange: 'network range', admin: 'admin', dhcpRelayGroup: 'DHCP relay group' };
function refHint(f) { return `${(REF_NAME[f.ref] || 'item').replace(/^./, c => c.toUpperCase())} name or ID: looked up in Cato${f.refSite ? ' (in the row’s site)' : ''}`; }
function refExample() { return ''; }   // never a sample site: the site must be chosen on purpose
// What a row will touch in Cato that already exists (sites, hosts, interfaces) and the ports it uses.
// Rows that touch something must be ticked before they are planned.
const PORT_FIELD = /(^|\.)(interface_id|interface_index)$/;
function rowTargets(type, values, typed, prefix) {
  const out = { refs: [], ports: [] };
  for (const f of allFields(writeFields(type, values))) {
    const v = String(values[f.k] ?? '').trim(); if (!v || isLink(v)) continue;
    if (f.src === 'ref') { const o = (f.opts || []).find(x => x.v === v); out.refs.push({ what: REF_NAME[f.ref] || 'item', label: prefix + f.label, id: v, name: o ? o.n : '', typed: String(typed[f.k] ?? '') }); }
    else if (PORT_FIELD.test(f.k)) out.ports.push(`${prefix}${f.label}: ${v}`);
  }
  return out;
}
S.csvOk = S.csvOk || new Set();
const rowKey = (name, t) => JSON.stringify([name, t.refs.map(r => r.id), t.ports]);
const rowNeedsOk = r => r.targets && r.targets.refs.length;
const rowsToPlan = c => c.rows.filter(r => !rowNeedsOk(r) || S.csvOk.has(r.ckey));
function confirmHTML(c) {
  const need = c.rows.filter(rowNeedsOk); if (!need.length) return '';
  const ok = need.filter(r => S.csvOk.has(r.ckey)).length;
  return `<div class="csv-confirm"><div class="cc-h"><h4>Check before planning</h4><span class="${ok === need.length ? 'st-ok' : 'st-warn'}">${ok} of ${need.length} row${need.length === 1 ? '' : 's'} confirmed</span><span class="grow"></span><button type="button" class="linkbtn" data-act="csvok-all">Confirm all</button><span aria-hidden="true">|</span><button type="button" class="linkbtn" data-act="csvok-none">Clear</button></div>
    <p class="tagline">These rows change things that already exist in this account. Check each site (as Cato names it) and the ports, then tick the rows to apply. Unticked rows are left out of the plan.</p>
    <div class="cc-list">${need.map(r => `<label class="cc-row${S.csvOk.has(r.ckey) ? ' on' : ''}"><input type="checkbox" aria-label="Apply row ${r.rowNo}" data-act="csvok" data-ck="${esc(r.ckey)}"${S.csvOk.has(r.ckey) ? ' checked' : ''}><span class="cc-b"><span class="cc-t">Row ${r.rowNo} · <span class="mono">${esc(r.name)}</span></span>${r.targets.refs.map(x => `<span>${esc(x.label)}: <b>${esc(x.name || 'Unknown ' + x.what)}</b> <span class="mono muted">(${esc(x.what)} ${esc(x.id)})</span>${x.typed && x.typed !== x.id && x.typed !== x.name && x.typed !== `${x.name} (${x.id})` ? ` <span class="muted">you entered “${esc(x.typed)}”</span>` : ''}</span>`).join('')}${r.targets.ports.length ? `<span class="mono">${r.targets.ports.map(esc).join(' · ')}</span>` : ''}</span></label>`).join('')}</div></div>`;
}
Object.assign(ACT, {
  'csvok': el => { const k = el.dataset.ck; if (S.csvOk.has(k)) S.csvOk.delete(k); else S.csvOk.add(k); },
  'csvok-all': () => { const c = S.wmode === 'template' && S.trun ? runCsvCheck(runTpl()) : singleCsvCheck(S.wType); c.rows.filter(rowNeedsOk).forEach(r => S.csvOk.add(r.ckey)); },
  'csvok-none': () => { S.csvOk.clear(); }
});
function resolveCsvRefs(type, values, prefix) {
  const errs = []; let pending = false;
  for (let pass = 0; pass < 2; pass++) {          // a second pass after the site, for per-site lists
    for (const f of allFields(writeFields(type, values))) {
      if (f.src !== 'ref') continue;
      const v = String(values[f.k] ?? '').trim(); if (!v || isLink(v)) continue;
      if (f.loading) { pending = true; continue; }
      if (f.opts.some(o => o.v === v)) continue;
      const pid = /\(([^()]+)\)\s*$/.exec(v);                   // "Name (ID)" from the Excel dropdown
      if (pid && f.opts.some(o => o.v === pid[1])) { values[f.k] = pid[1]; continue; }
      const m = f.opts.filter(o => o.n && o.n.toLowerCase() === v.toLowerCase());
      if (m.length === 1) { values[f.k] = m[0].v; continue; }
      if (pass === 0 || f.type !== 'choice') continue;
      const what = REF_NAME[f.ref] || 'item';
      if (f.refErr) errs.push(`${prefix}${f.k}: couldn't load the ${what} list from Cato to look up “${v}”. Use the ID, or try again.`);
      else if (m.length > 1) errs.push(`${prefix}${f.k}: ${m.length} ${what}s are named “${v}”. Use the ID instead.`);
      else if (!/^\d+$/.test(v)) errs.push(`${prefix}${f.k}: no ${what} named “${v}”${f.refSite ? ' in that site' : ' in this account'}.`);
      else errs.push(`${prefix}${f.k}: no ${what} with ID ${v}${f.refSite ? ' in that site' : ' in this account'}.`);
    }
  }
  return { errs, pending };
}
let DEFVALS = null;   // values that already fill a column (form or template), while columns are built
function singleCsvColumns(type) {
  DEFVALS = S.wvalues;
  const cols = [{ c: 'terraform_name', label: 'Terraform name', req: true, group: 'Basics' }];
  const fields = writeFields(type, S.wvalues).filter(f => f.type !== 'json' && f.type !== 'rows' && f.ph !== 'Set by Cato');
  for (const f of fields) {
    const v = S.wvalues[f.k], has = v !== undefined && v !== '';
    cols.push({ f, c: f.k, label: f.label, req: f.req && !has, group: f.group || 'Basics', note: f.src === 'state' ? STATE_NOTE : f.whenNote || '', def: !!(f.whenNote && /^Required/.test(f.whenNote)) || !!(f.oneOf && !f.oneOf.keys.some(k => String((DEFVALS || {})[k] ?? '').trim())), hint: [f.src === 'ref' ? refHint(f) : '', has ? 'Form value used when left empty' : ''].filter(Boolean).join('. '), ex: has ? v : f.src === 'ref' ? refExample(f) : '' });
  }
  return cols;
}
function singleCsvGen(type) { return csvFromCols(csvChosen('w:' + type, singleCsvColumns(type)), S.wLabel || suggestLabel() || 'example_1'); }
function singleCsvCheck(type) {
  const C = S.wCsv, key = C.text + '|' + type + '|' + (S.lookGen || 0) + '|' + JSON.stringify(S.wvalues);
  if (C.check && C.check.key === key) return C.check;
  const out = { key, empty: !C.text.trim(), rows: [], errors: [], pending: false };
  if (out.empty) return (C.check = out);
  const rows = parseCSV(C.text); if (!rows.length) return (C.check = out);
  const head = rows[0].map(h => h.trim()), known = new Set(['terraform_name', ...writeFields(type, S.wvalues).map(f => f.k)]);
  if (!head.includes('terraform_name')) out.errors.push('The CSV needs a terraform_name column.');
  const unknown = head.filter(h => h && !known.has(h)); if (unknown.length) out.errors.push(`Unknown column${unknown.length > 1 ? 's' : ''}: ${unknown.join(', ')}. Use Generate CSV to see the right names.`);
  const taken = new Set(((S.resources && S.resources.managed) || []).flatMap(m => m.addresses)), names = new Set();
  rows.slice(1).forEach((r, ri) => {
    const get = c => { const i = head.indexOf(c); return i < 0 ? '' : (r[i] || '').trim(); };
    const name = get('terraform_name'), errs = [], values = clone(S.wvalues);
    for (const h of head) if (h !== 'terraform_name' && known.has(h)) { const v = get(h); if (v !== '') values[h] = v; }
    if (!LABEL_OK.test(name)) errs.push('terraform_name must start with a letter or _ and use letters, numbers, _ or -');
    else if (names.has(name)) errs.push(`terraform_name ${name} is used twice`);
    else if (taken.has(`${type}.${name}`)) errs.push(`${type}.${name} already exists in this account`);
    names.add(name);
    if (csvLookupsPending(values)) out.pending = true;
    const typed = { ...values }, rr = resolveCsvRefs(type, values, ''); if (rr.pending) out.pending = true; errs.push(...rr.errs);
    const fl = writeFields(type, values), res = CTFC_FIELDS.assemble(fl, f => values[f.k] === undefined ? (f.def || '') : values[f.k]);
    for (const [k, e] of Object.entries(res.errs)) errs.push(`${k}: ${e}` + (!head.includes(k) ? ` (your file has no ${k} column: tick it in the column list and generate again, or add the column)` : ''));
    errs.push(...csvValueErrors(fl, values, ''));
    const targets = rowTargets(type, values, typed, '');
    out.rows.push({ rowNo: ri + 2, name, vals: res.vals, errs, targets, ckey: rowKey(name, targets) });
  });
  return (C.check = out);
}
function singleCsvHTML(type) {
  const C = S.wCsv, c = singleCsvCheck(type);
  return csvBoxHTML({ has: !c.empty, name: C.name, cols: singleCsvColumns(type), pickKey: 'w:' + type, check: c, units: 1, genAct: 'w-csv-gen', fileAttr: 'data-wcsvfile', textAttr: 'data-wcsvtext', textVal: C.text, openKey: 'single', openVal: C.open,
    note: 'Your column choice is remembered for this resource. Each row becomes one resource. Values you fill in the form below are used for every row; a cell left empty keeps the form’s value.' });
}
async function sPlanCsv() {
  const type = S.wType, c = singleCsvCheck(type);
  if (c.empty) { toast('CSV is required to continue.'); render(); return; }
  if (c.pending) { toast('Still looking up names and states in Cato. Try again in a moment.'); return; }
  if (c.errors.length || !c.rows.length || c.rows.some(r => r.errs.length)) { toast('Fix the CSV rows first.'); render(); return; }
  const go = rowsToPlan(c);
  if (!go.length) { toast('Tick the rows to apply under “Check before planning”.'); return; }
  const name = `csv_${type.replace(/^cato_/, '')}_${csvStamp()}`.slice(0, 64);
  const resources = go.map(r => ({ type, label: r.name, values: r.vals }));
  S.wbusy = `Running terraform plan for ${resources.length} resource${resources.length === 1 ? '' : 's'}…`; S.wErr = null; S.plan = null; S.applied = null; S.ackUnexpected = false; render();
  try { const r = await api('POST', '/api/tf/plan-run', { acct: S.acct, key: S.key, name, resources, meta: { source: 'csv', templateName: wInfo(type).name, rows: resources.length } }); if (r.ok) S.plan = r; else S.wErr = `Terraform ${r.step} failed:\n\n${r.output}`; }
  catch (e) { S.wErr = e.message; }
  S.wbusy = null; render();
}
async function readSingleCsv(f) { try { S.wCsv.text = await fileToText(f); S.wCsv.name = f.name; S.wCsv.check = null; render(); toast(`Loaded ${f.name}`); } catch (e) { toast(e.message); } }

/* ---------- template run (Write mode) ---------- */
function startRun(tplId) {
  const t = tplById(tplId); if (!t) return;
  S.trun = { tplId, name: '', values: {}, other: {}, errs: {}, input: 'manual', csvText: '', csvName: '', check: null };
  for (const it of t.items) { S.trun.values[it.label] = clone(it.values); S.trun.other[it.label] = {}; }
}
// A template that creates a site: other items' Site ID normally means "that site". Linking it
// fills it in on every run (and keeps it out of the CSV). Only when the template has one site.
const SITE_TYPES = ['cato_socket_site', 'cato_ipsec_site'];
const hasSiteId = type => !!(S.schema && S.schema.resources[type] && S.schema.resources[type].block.attributes && S.schema.resources[type].block.attributes.site_id);
function siteItemOf(items) { const s = items.filter(i => SITE_TYPES.includes(i.type)); return s.length === 1 ? s[0] : null; }
function unlinkedSiteItems(items) { const site = siteItemOf(items); return site ? items.filter(i => i !== site && hasSiteId(i.type) && !String(i.values.site_id || '').trim()) : []; }
// Where a network range sits by default: the native LAN of the socket site the template creates
// (the transit range, where the next hop lives). Without one, the template's only LAN interface.
// Either can be changed in the template (Interface ID → link).
function lanItemOf(items) { const l = items.filter(i => i.type === 'cato_lan_interface'); return l.length === 1 ? l[0] : null; }
function rangeLinkOf(items) {
  const s = items.filter(i => i.type === 'cato_socket_site'); if (s.length === 1) return { v: '@link:' + s[0].label + '#native', l: `the native LAN of ${s[0].label}` };
  const lan = lanItemOf(items); return lan ? { v: '@link:' + lan.label, l: `the LAN interface ${lan.label}` } : null;
}
function unlinkedRangeItems(items) { return rangeLinkOf(items) ? items.filter(i => i.type === 'cato_network_range' && !String(i.values.interface_id || '').trim() && !String(i.values.interface_index || '').trim()) : []; }
function autoLinkSites(items) {
  const site = siteItemOf(items), list = unlinkedSiteItems(items), rl = rangeLinkOf(items), ranges = unlinkedRangeItems(items);
  for (const i of list) i.values.site_id = '@link:' + site.label;
  for (const i of ranges) i.values.interface_id = rl.v;
  return list.length + ranges.length;
}
// IPv4 helpers for the checks below.
const ip4 = s => { const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(String(s || '').trim()); return m && m.slice(1).every(x => +x < 256) ? ((+m[1] << 24) >>> 0) + (+m[2] << 16) + (+m[3] << 8) + +m[4] : null; };
const cidr4 = s => { const m = /^([\d.]+)\/(\d{1,2})$/.exec(String(s || '').trim()); const b = m && ip4(m[1]), n = m ? +m[2] : -1; if (b === null || !m || n > 32) return null; const mask = n === 0 ? 0 : (0xffffffff << (32 - n)) >>> 0; return { net: (b & mask) >>> 0, mask }; };
const inCidr = (ip, c) => { const a = ip4(ip), r = cidr4(c); return a === null || !r ? null : ((a & r.mask) >>> 0) === r.net; };
// Ports and addresses in one template run, checked before planning:
// - a LAN interface must not take the new site's native LAN port, and two interfaces can't share a port;
// - a LAN interface's local IP sits inside its subnet;
// - a Routed range's gateway (next hop) sits inside the subnet of the LAN interface it is on.
function templatePortIssues(t, valsBy, fixAt = 'right under this message') {
  const errs = [], site = siteItemOf(t.items); if (!site) return errs;
  for (const it of t.items) {
    const v = valsBy[it.label] || {};
    if (it.type === 'cato_lan_interface' && v.local_ip && v.subnet && inCidr(v.local_ip, v.subnet) === false) errs.push(`${it.label}.local_ip: ${v.local_ip} isn't inside its subnet ${v.subnet}.`);
    if (it.type === 'cato_network_range' && v.range_type === 'Routed' && v.gateway) {
      const link = /^@link:([^#]+)(#native)?$/.exec(String(v.interface_id || '')), tgt = link && t.items.find(i => i.label === link[1]);
      const sv = valsBy[site.label] || {}, p = CTFC_FIELDS.portsFor(sv.connection_type), nativePort = sv['native_range.interface_index'] || (p && p.def);
      const onNative = (tgt && link[2] && tgt === site) || (!tgt && v.interface_index && v.interface_index === nativePort);
      const where = onNative ? { sub: sv['native_range.native_network_range'], name: 'the site’s native range' } : tgt && tgt.type === 'cato_lan_interface' ? { sub: (valsBy[tgt.label] || {}).subnet, name: `${tgt.label}’s subnet` } : null;
      if (where && where.sub && inCidr(v.gateway, where.sub) === false) errs.push(`${it.label}.gateway: ${v.gateway} isn't inside ${where.name} (${where.sub}). For a Routed range the gateway is the next-hop router on the LAN the range is on (the transit range), so it must be an address in that subnet.` + (!onNative && inCidr(v.gateway, sv['native_range.native_network_range']) ? ` It is inside the site’s native range, so the range probably belongs on the native LAN: click “Put ${it.label} on the native LAN of ${site.label}” (${fixAt}).` : ''));
    }
  }
  const sv = valsBy[site.label] || {}, conn = sv.connection_type, p = CTFC_FIELDS.portsFor(conn), native = sv['native_range.interface_index'] || (p && p.def) || '';
  const used = {};
  for (const it of t.items) {
    if (!['cato_lan_interface', 'cato_wan_interface'].includes(it.type)) continue;
    const v = valsBy[it.label] || {}; if (String(v.site_id || '') !== '@link:' + site.label) continue;
    const port = String(v.interface_id || '').trim(); if (!port) continue;
    if (port === native) errs.push(`${it.label}.interface_id: ${port} is the new site’s native LAN port (set by the site’s Native range${sv['native_range.interface_index'] ? '' : `, the default for ${String(conn).replace(/^SOCKET_/, '')}`}). Pick another port, or this would reconfigure the native LAN.`);
    if (used[port]) errs.push(`${it.label}.interface_id: ${port} is already used by ${used[port]} in this run.`); else used[port] = it.label;
  }
  return errs;
}
function runFieldsOf(it) {
  const form = formOf('run:' + it.label), fields = formFields(form);
  for (const f of fields) { const pv = it.values[f.k]; f.pre = pv !== undefined && pv !== ''; }
  return { form, fields };
}
// Network ranges in a template that sit on one of its LAN interfaces while it also creates a socket site.
function rangesOnLan(t) {
  if (!t || !t.items.some(i => i.type === 'cato_socket_site')) return [];
  return t.items.filter(i => i.type === 'cato_network_range' && /^@link:[^#]+$/.test(String(i.values.interface_id || '')) && (t.items.find(x => x.label === i.values.interface_id.slice(6)) || {}).type === 'cato_lan_interface');
}
const moveBtnHTML = (i, site, primary) => `<button class="btn${primary ? ' primary' : ''}" data-act="tpl-range-native" data-item="${esc(i.label)}">Put ${esc(i.label)} on the native LAN of ${esc(site.label)}</button>`;
function templateRunHTML() {
  const list = (S.templates || []).slice().sort((a, b) => a.name.localeCompare(b.name));
  if (S.trun && !runTpl()) S.trun = null;
  const t = runTpl();
  const pick = `<section class="pane cat" aria-label="Templates">${catTogHTML('template list')}${wmodeSegHTML()}<div class="pane-h"><h2>Templates</h2><span class="count">${list.length}</span></div><p class="src">Shared by all accounts</p>
    ${list.length ? list.map(x => `<button class="cat-item" data-act="trun-pick" data-id="${x.id}" aria-current="${!!t && t.id === x.id}"><span class="cat-name">${esc(x.name)}</span><span class="cat-op">${x.items.map(i => esc(i.label)).join(' · ')}</span></button>`).join('') : '<p class="muted">No templates yet.</p>'}
    <button class="btn ghost sm" data-act="view" data-v="templates" style="margin-top:10px">Manage templates</button></section>`;
  if (!t) return `${pick}<section class="pane form"><div class="empty">${list.length ? 'Pick a template on the left to run it.' : 'Create a template first under Templates.'}</div></section>${outBackdropHTML()}<section class="pane out${outPaneClass()}" aria-label="Plan and apply"><div id="woutput">${writeOutputHTML()}</div></section>`;
  const R = S.trun, csv = R.input === 'csv', unl = unlinkedSiteItems(t.items), siteIt = siteItemOf(t.items), unr = unlinkedRangeItems(t.items), rl = rangeLinkOf(t.items);
  const linkLines = [...unl.map(i => `<li><b>${esc(i.label)}</b> → Site ID: the new site (${esc(siteIt.label)})</li>`), ...unr.map(i => `<li><b>${esc(i.label)}</b> → Interface ID: ${esc(rl.l)} <span class="muted">(change it in the template to put the range on a LAN interface instead)</span></li>`)];
  const sockSite = t.items.find(i => i.type === 'cato_socket_site'), onLan = rangesOnLan(t);
  const moveNote = onLan.map(i => `<div class="callout"><b>${esc(i.label)} sits on the LAN interface ${esc(i.values.interface_id.slice(6))}.</b><p>So its gateway must be inside that interface’s subnet. If this range belongs on the site’s native LAN (the transit range), move it.</p><div class="btn-row">${moveBtnHTML(i, sockSite)}</div></div>`).join('');
  const linkCallout = moveNote + (linkLines.length ? `<div class="callout"><b>Some resources aren’t connected to the others in this template.</b><p>Without these links each run asks for the IDs (or fails). Link them and they’re filled in on every run:</p><ul class="m0">${linkLines.join('')}</ul><div class="btn-row"><button class="btn primary" data-act="tpl-autolink">Link ${linkLines.length === 1 ? 'it' : 'them'}</button></div></div>` : '');
  const items = t.items.map(it => {
    wantLookups(R.values[it.label]);
    const { form, fields } = runFieldsOf(it), errs = R.errs[it.label] || {};
    const need = fields.filter(f => f.req && !f.pre), pre = fields.filter(f => f.pre), opt = fields.filter(f => !f.req && !f.pre);
    const prefix = R.name && LABEL_OK.test(R.name) ? R.name : '<run name>';
    return `<div class="run-item"><div class="run-item-h"><b>${esc(it.label)}</b><span class="muted">${esc(wInfo(it.type).name)}</span><code class="run-addr" data-t="${esc(it.type)}" data-i="${esc(it.label)}">${esc(it.type)}.${esc(csv ? '<run_name>' : prefix)}_${esc(it.label)}</code></div>
      ${need.length ? `<div class="form-grid">${groupedFieldsHTML(need, errs, form)}</div>` : `<p class="muted">${csv ? 'Nothing required is left for the CSV.' : 'Everything required is prefilled.'}</p>`}
      ${pre.length ? `<details class="more" data-ro="${esc(it.label)}:pre"${R['open_' + it.label + ':pre'] ? ' open' : ''}><summary>Prefilled by the template (${pre.length})</summary><div class="form-grid">${groupedFieldsHTML(pre, errs, form)}</div></details>` : ''}
      ${opt.length ? `<details class="more" data-ro="${esc(it.label)}:opt"${R['open_' + it.label + ':opt'] ? ' open' : ''}><summary>Other optional settings (${opt.length})</summary><div class="form-grid">${groupedFieldsHTML(opt, errs, form)}</div></details>` : ''}</div>`;
  }).join('');
  const body = `<section class="pane form" aria-label="Run values"><div class="pane-h"><div><div class="eyebrow">Template</div><h2>${esc(t.name)}</h2></div><div class="btn-row tight">${savedToolsHTML()}<button class="btn ghost sm" data-act="tpl-open" data-id="${t.id}">Edit template</button></div></div>${savedBannerHTML()}
    ${t.description ? `<p class="tagline">${esc(t.description)}</p>` : ''}
    ${linkCallout}
    <div class="form-tools"><div class="inmode" role="group" aria-label="How values are entered"><span class="inmode-l">Values from</span><button data-act="trun-input" data-v="manual" aria-pressed="${!csv}">Manual form</button><button data-act="trun-input" data-v="csv" aria-pressed="${csv}">CSV file</button></div></div>
    ${csv ? runCsvHTML(t) : `<div class="form-grid"><div class="field${R.errs._name ? ' has-err' : ''}"><label for="trun_name">Run name<span class="req">Required</span></label><input id="trun_name" data-trunname type="text" class="mono" value="${esc(R.name)}" placeholder="e.g. br_chicago" autocomplete="off" spellcheck="false">${R.errs._name ? `<div class="err">${esc(R.errs._name)}</div>` : '<div class="hint">Names this deployment and its resources: each one becomes <code>&lt;run name&gt;_&lt;resource&gt;</code>.</div>'}</div></div>`}
    ${csv ? `<details class="more" data-ro="defaults"${R.open_defaults ? ' open' : ''}><summary>Values for every row (template values; CSV columns override them)</summary>${items}</details>` : items}
  </section>`;
  return `${pick}${body}${outBackdropHTML()}<section class="pane out${outPaneClass()}" aria-label="Plan and apply"><div id="woutput">${writeOutputHTML()}</div></section>`;
}

// CSV columns: run_name, then <resource>.<field> for what still needs a value, then the prefilled
// fields (their template value is in the example row; leave a cell empty to keep it).
function runCsvColumns(t) {
  const cols = [{ c: 'run_name', label: 'Run name', req: true, group: 'Every run' }];
  for (const it of t.items) {
    DEFVALS = it.values;
    const fields = writeFields(it.type, it.values), pre = it.values, rname = CTFC_FIELDS.humanize(it.type.replace(/^cato_/, ''));
    for (const f of fields) {
      if (f.type === 'json' || f.type === 'rows' || f.ph === 'Set by Cato' || isLink(pre[f.k])) continue;
      const has = pre[f.k] !== undefined && pre[f.k] !== '';
      cols.push({ f, c: `${it.label}.${f.k}`, label: f.label, req: f.req && !has, section: `${it.label} · ${rname}`, group: f.group || 'Basics', note: f.src === 'state' ? STATE_NOTE : f.whenNote || '', def: !!(f.whenNote && /^Required/.test(f.whenNote)) || !!(f.oneOf && !f.oneOf.keys.some(k => String((DEFVALS || {})[k] ?? '').trim())), hint: [f.src === 'ref' ? refHint(f) : '', has ? 'Template value used when left empty' : ''].filter(Boolean).join('. '), ex: has ? pre[f.k] : f.src === 'ref' ? refExample(f) : '' });
    }
  }
  return cols;
}
function runCsvGen(t) { return csvFromCols(csvChosen('tpl:' + t.id, runCsvColumns(t)), 'example_1'); }
// Checks every CSV row against the template; returns rows ready to plan.
function runCsvCheck(t) {
  const R = S.trun, key = R.csvText + '|' + (S.lookGen || 0) + '|' + JSON.stringify(R.values);
  if (R.check && R.check.key === key) return R.check;
  const out = { key, text: R.csvText, empty: !R.csvText.trim(), rows: [], errors: [], header: [], pending: false };
  if (out.empty) return (R.check = out);
  const rows = parseCSV(R.csvText); if (!rows.length) return (R.check = out);
  const head = rows[0].map(h => h.trim()); out.header = head;
  const known = new Set(['run_name']); const fieldsBy = {};
  for (const it of t.items) { fieldsBy[it.label] = runFieldsOf(it).fields; for (const f of fieldsBy[it.label]) known.add(`${it.label}.${f.k}`); }
  if (!head.includes('run_name')) out.errors.push('The CSV needs a run_name column.');
  const unknown = head.filter(h => h && !known.has(h)); if (unknown.length) out.errors.push(`Unknown column${unknown.length > 1 ? 's' : ''}: ${unknown.join(', ')}. Use Generate CSV to see the right names.`);
  const names = new Set();
  rows.slice(1).forEach((r, ri) => {
    const rowNo = ri + 2, get = c => { const i = head.indexOf(c); return i < 0 ? '' : (r[i] || '').trim(); };
    const name = get('run_name'), errs = [], targets = { refs: [], ports: [] };
    if (!LABEL_OK.test(name)) errs.push('run_name must start with a letter or _ and use letters, numbers, _ or -');
    else if (names.has(name)) errs.push(`run_name ${name} is used twice`); names.add(name);
    const items = t.items.map(it => {
      const values = clone(R.values[it.label]);
      for (const h of head) if (h.startsWith(it.label + '.')) { const v = get(h); if (v !== '') values[h.slice(it.label.length + 1)] = v; }
      if (csvLookupsPending(values)) out.pending = true;
      const typed = { ...values }, rr = resolveCsvRefs(it.type, values, it.label + '.'); if (rr.pending) out.pending = true; errs.push(...rr.errs);
      const fl = writeFields(it.type, values), res = CTFC_FIELDS.assemble(fl, f => values[f.k] === undefined ? (f.def || '') : values[f.k]);
      for (const [k, e] of Object.entries(res.errs)) errs.push(`${it.label}.${k}: ${e}` + (k === 'site_id' && siteItemOf(t.items) ? ` (for the new site, use “Link them” at the top of this page)` : k === 'interface_id' && it.type === 'cato_network_range' && rangeLinkOf(t.items) ? ` (to put it on ${rangeLinkOf(t.items).l}, use “Link them” at the top of this page; no column needed)` : !head.includes(`${it.label}.${k}`) ? ` (your file has no ${it.label}.${k} column: tick it in the column list and generate again, or add the column)` : ''));
      errs.push(...csvValueErrors(fl, values, it.label + '.'));
      const tg = rowTargets(it.type, values, typed, it.label + ' › '); targets.refs.push(...tg.refs); targets.ports.push(...tg.ports);
      return { type: it.type, item: it.label, vals: res.vals, raw: values };
    });
    errs.push(...templatePortIssues(t, Object.fromEntries(items.map(x => [x.item, x.raw]))));
    out.rows.push({ rowNo, name, items, errs, targets, ckey: rowKey(name, targets) });
  });
  return (R.check = out);
}
function runCsvHTML(t) {
  const R = S.trun, c = runCsvCheck(t);
  return csvBoxHTML({ has: !c.empty, name: R.csvName, cols: runCsvColumns(t), pickKey: 'tpl:' + t.id, check: c, units: t.items.length, genAct: 'trun-csv-gen', fileAttr: 'data-truncsv', textAttr: 'data-truncsvtext', textVal: R.csvText, openKey: 'run', openVal: R.open_paste,
    note: 'Your column choice is remembered for this template. Every row becomes one deployment of the whole template. Leave a prefilled column empty to keep the template’s value.',
    fix: bad => { const site = t.items.find(i => i.type === 'cato_socket_site'), on = rangesOnLan(t).filter(i => bad.some(r => r.errs.some(e => e.startsWith(i.label + '.gateway') && e.includes('native LAN'))));
      return on.length ? `<div class="btn-row">${on.map(i => moveBtnHTML(i, site, true)).join('')}</div>` : ''; } });
}
// Turns "@link:<item>" into a Terraform reference to that item's resource in the same deployment.
function resolveLinks(v, prefix, items) {
  // "@link:<item>" → its ID; "@link:<site>#native" → the ID of that site's native LAN interface.
  if (isLink(v)) { const [label, part] = v.slice(6).split('#'), it = items.find(i => i.label === label); return it ? '${' + `${it.type}.${prefix}_${it.label}.${part === 'native' ? 'native_range.interface_id' : 'id'}` + '}' : ''; }
  if (Array.isArray(v)) return v.map(x => resolveLinks(x, prefix, items));
  if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, resolveLinks(x, prefix, items)]));
  return v;
}
async function tPlan() {
  const t = runTpl(), R = S.trun; if (!t) return;
  let name, resources, rows = null;
  if (R.input === 'csv') {
    const c = runCsvCheck(t);
    if (c.empty) { toast('CSV is required to continue.'); render(); return; }
    if (c.pending) { toast('Still looking up names and states in Cato. Try again in a moment.'); return; }
    if (c.errors.length || !c.rows.length || c.rows.some(r => r.errs.length)) { toast('Fix the CSV rows first.'); render(); return; }
    name = `${slug(t.name) || 'template'}_${csvStamp()}`.replace(/^(\d)/, '_$1');
    const go = rowsToPlan(c);
    if (!go.length) { toast('Tick the rows to apply under “Check before planning”.'); return; }
    resources = go.flatMap(r => r.items.map(x => ({ type: x.type, label: `${r.name}_${x.item}`, values: resolveLinks(x.vals, r.name, t.items) })));
    rows = go.length;
  } else {
    R.errs = {};
    if (!LABEL_OK.test(R.name || '')) R.errs._name = 'Start with a letter or _, then letters, numbers, _ or -';
    resources = t.items.map(it => {
      const form = formOf('run:' + it.label), res = CTFC_FIELDS.assemble(formFields(form), f => wVal(f, form));
      if (Object.keys(res.errs).length) R.errs[it.label] = res.errs;
      return { type: it.type, label: `${R.name}_${it.label}`, values: resolveLinks(res.vals, R.name, t.items) };
    });
    if (Object.keys(R.errs).length) { render(); toast('Fix the highlighted fields first.'); return; }
    const pi = templatePortIssues(t, Object.fromEntries(t.items.map(it => [it.label, formOf('run:' + it.label).values])), 'at the top of the run values');
    if (pi.length) { S.wErr = 'Check these before planning:\n\n' + pi.join('\n'); render(); return; }
    name = R.name;
  }
  S.wbusy = `Running terraform plan for ${resources.length} resource${resources.length === 1 ? '' : 's'}…`; S.wErr = null; S.plan = null; S.applied = null; S.ackUnexpected = false; render();
  try { const r = await api('POST', '/api/tf/plan-run', { acct: S.acct, key: S.key, name, resources, meta: { template: t.id, templateName: t.name, rows }, ...savedPlanExtra() }); if (r.ok) S.plan = r; else S.wErr = `Terraform ${r.step} failed:\n\n${r.output}`; }
  catch (e) { S.wErr = e.message; }
  S.wbusy = null; render();
}

/* ---------- States ---------- */
async function loadTfState() { if (!S.acct) return; try { S.tfstate = await api('POST', '/api/tf/state', { acct: S.acct }); } catch (e) { S.tfstate = { error: e.message }; } }
function statesViewHTML() {
  const a = acct(S.acct);
  if (!a) return '<div class="page"><div class="empty">Add an account first.</div></div>';
  const st = S.tfstate;
  if (!st || st.acct !== S.acct) { if (!st || !st.loading) { S.tfstate = { loading: true, acct: S.acct }; loadTfState().then(() => { if (S.tfstate) S.tfstate.acct = S.acct; render(); }); } return '<div class="page"><div class="spin">Reading Terraform state…</div></div>'; }
  if (st.error) return `<div class="page"><div class="errbox">${esc(st.error)}</div></div>`;
  const wr = canWrite(), busy = !!(S.wbusy || S.plan || st.pending);
  const statusPill = r => r.status === 'tainted' ? '<span class="pill st-bad plain" title="Created, but the apply did not finish cleanly. Terraform will replace it on the next run that touches it.">Tainted</span>' : r.status === 'not-in-state' ? '<span class="pill st-warn plain" title="In the config here but not in the state: it was never created or was removed.">Not in state</span>' : '<span class="pill st-ok plain">In state</span>';
  const rowHTML = (r, canDestroy) => `<tr><td><code title="${esc(r.address)}">${esc(r.address)}</code><div class="st-type">${esc(wInfo(r.type).name)}</div></td><td>${esc(r.name || '—')}</td><td class="mono">${esc(r.id || '—')}</td><td>${statusPill(r)}</td><td class="act">${canDestroy ? `${r.status !== 'not-in-state' ? `<button class="btn ghost sm" data-act="st-edit" data-a="${esc(r.address)}"${!wr || busy ? ' disabled' : ''}>Edit…</button>` : ''}<button class="btn ghost sm" data-act="st-destroy" data-a="${esc(r.address)}"${!wr || busy ? ' disabled' : ''}>Destroy…</button><button class="btn ghost sm" data-act="st-forget" data-a="${esc(r.address)}"${!wr || busy ? ' disabled' : ''} title="Stop managing it here, without changing anything in Cato">Forget…</button>` : ''}</td></tr>`;
  const groups = st.groups.map(g => `<section class="st-group"><div class="st-group-h"><div><b>${esc(g.name)}</b><span class="muted">${g.kind === 'deployment' ? (g.source === 'csv' ? `${esc(g.template || 'Resources')} from a CSV${g.rows ? ` · ${g.rows} rows` : ''}` : `Deployment${g.template ? ` from template “${esc(g.template)}”` : ''}${g.rows ? ` · ${g.rows} CSV rows` : ''}`) : 'Single resource'}${g.created ? ` · ${fmtWhen(g.created)}` : ''}</span></div>
      ${g.kind === 'deployment' && g.resources.length > 1 ? `<button class="btn ghost sm" data-act="st-destroy-file" data-f="${esc(g.file)}"${!wr || busy ? ' disabled' : ''}>Destroy all ${g.resources.length}…</button>` : ''}</div>
      <div class="tbl-wrap"><table class="tbl st-tbl"><thead><tr><th>Resource</th><th>Name</th><th>Cato ID</th><th>Status</th><th></th></tr></thead><tbody>${g.resources.map(r => rowHTML(r, true)).join('')}</tbody></table></div></section>`).join('');
  const un = st.unmanaged.length ? `<section class="st-group"><div class="st-group-h"><div><b>In state, without a config here</b><span class="muted">For example imported from an existing (brownfield) account. Shown for reference; managing these comes with import.</span></div></div><div class="tbl-wrap"><table class="tbl st-tbl"><thead><tr><th>Resource</th><th>Name</th><th>Cato ID</th><th>Status</th><th></th></tr></thead><tbody>${st.unmanaged.map(r => rowHTML({ ...r, status: r.tainted ? 'tainted' : 'ok' }, false)).join('')}</tbody></table></div></section>` : '';
  const count = st.groups.reduce((n, g) => n + g.resources.length, 0) + st.unmanaged.length + (st.clouds || []).reduce((n, d) => n + d.resources.length, 0);
  return `<div class="states"><div class="page wide"><div class="page-h"><div><h1>States</h1><p class="lede">Everything Terraform manages in <b>${esc(a.name)}</b> (${esc(a.id)}), grouped by the run that created it. Switch account in the top bar to see another account's state.</p></div><button class="btn ghost" data-act="st-refresh">Refresh</button></div>
    <div class="st-sum"><span class="pill plain">${count} resource${count === 1 ? '' : 's'}</span>${(() => { const d = st.groups.filter(g => g.kind === 'deployment').length, n1 = st.groups.length - d; const cl = (st.clouds || []).length; return `${cl ? `<span class="pill plain">${cl} cloud vSocket site${cl === 1 ? '' : 's'}</span>` : ''}${d ? `<span class="pill plain">${d} deployment${d === 1 ? '' : 's'}</span>` : ''}${n1 ? `<span class="pill plain">${n1} single resource${n1 === 1 ? '' : 's'}</span>` : ''}`; })()}${st.updated ? `<span class="muted">State last changed ${fmtWhen(st.updated)}</span>` : ''}</div>
    ${!wr ? '<div class="callout warn"><b>Read-only key selected.</b> Pick a write key in the top bar to destroy resources.</div>' : ''}
    ${st.pending ? `<div class="callout warn"><b>A plan is waiting for this account</b> (${esc(st.pending.address)}). Apply or discard it in Write mode before starting another.</div>` : ''}
    ${typeof cloudStatesHTML === 'function' ? cloudStatesHTML(st, wr, busy) : ''}
    ${groups || un ? groups + un : (st.clouds || []).length ? '' : '<div class="empty">Nothing in this account\'s state yet. Resources you create in Write mode, single or from templates, show up here.</div>'}
    <p class="tagline">Workspace folder: <span class="mono">${esc(st.folder)}</span></p></div>
    ${S.plan || S.wbusy || S.applied || S.wErr ? `<aside class="pane out st-out"><div id="woutput">${writeOutputHTML()}</div></aside>` : ''}</div>`;
}
async function stDestroy(body) {
  S.wbusy = 'Planning destroy…'; S.wErr = null; S.plan = null; S.applied = null; S.ackUnexpected = false; render();
  try { const r = await api('POST', '/api/tf/plan-destroy', { acct: S.acct, key: S.key, ...body }); if (r.ok) S.plan = r; else S.wErr = `Terraform ${r.step} failed:\n\n${r.output}`; }
  catch (e) { S.wErr = e.message; }
  S.wbusy = null; render();
}

/* ---------- edit an existing resource ---------- */
// Saved Terraform values -> the flat form values the write form uses.
function valuesToForm(type, values) {
  const get = (o, p) => p.reduce((x, k) => (x && typeof x === 'object' ? x[k] : undefined), o);
  const out = {};
  (function fill(fields, obj) {
    for (const f of fields) {
      const v = get(obj, f.rel || f.path); if (v === undefined || v === null) continue;
      if (f.type === 'rows') {
        const arr = f.map && !Array.isArray(v) ? Object.entries(v).map(([key, row]) => ({ ...row, _key: key })) : Array.isArray(v) ? v : Object.values(v);
        out[f.k + '#n'] = String(arr.length);
        arr.forEach((row, i) => fill(f.rowFields(i), row));
        continue;
      }
      out[f.k] = f.type === 'json' ? JSON.stringify(v, null, 2) : f.type === 'lines' && f.map ? Object.entries(v).map(([a, b]) => `${a}=${b}`).join('\n') : f.type === 'lines' || f.type === 'multi' ? (Array.isArray(v) ? v.join('\n') : String(v)) : String(v);
    }
  })(writeFields(type, {}), values);
  return out;
}
async function startEdit(address) {
  if (S.plan) { toast('Apply or discard the current plan first.'); return; }
  const c = await api('POST', '/api/tf/config', { acct: S.acct, address });
  if (!S.schema || !S.schema.resources[c.type]) { toast('Load the provider schema first (Setup).'); return; }
  S.view = 'run'; S.mode = 'write'; S.wmode = 'single'; S.wType = c.type; S.wLabel = c.label;
  S.wvalues = valuesToForm(c.type, c.values); S.wother = {}; S.wErrs = {}; S.applied = null; S.wErr = null; S.moreOpen = true;
  S.wEdit = { address, file: c.file, original: JSON.stringify(c.values) };
  render(); loadResources();
}

/* ---------- actions ---------- */
Object.assign(ACT, {
  'tpl-new': () => { TM = { sel: [], q: '', name: '', desc: '', addTo: false }; openModal(tplPickModal()); return false; },
  'tm-open-add': () => { TM = { sel: [], q: '', name: '', desc: '', addTo: true }; openModal(tplPickModal()); return false; },
  'tm-create': async () => {
    if (!TM.name.trim()) { toast('Give the template a name.'); const n = $('tm_name'); if (n) n.focus(); return false; }
    const items = []; for (const t of TM.sel) items.push({ label: itemLabelFor(t, items.map(i => i.label)), type: t, values: {} });
    await loadSchema(); autoLinkSites(items);
    const saved = await api('POST', '/api/templates', { name: TM.name.trim(), description: TM.desc.trim(), items });
    closeModal(); await loadTemplates(); S.tpl = clone(saved); S.tplDirty = false; S.tplOpen = {}; S.view = 'templates'; toast(`Created ${saved.name}. Now prefill the values that stay the same.`);
  },
  'tm-add': async () => {
    for (const t of TM.sel) S.tpl.items.push({ label: itemLabelFor(t, S.tpl.items.map(i => i.label)), type: t, values: {} });
    await loadSchema(); const n = autoLinkSites(S.tpl.items);
    closeModal(); S.tplDirty = true; if (n) toast(`Linked ${n} field${n === 1 ? '' : 's'} to the site or LAN interface this template creates. You can change them.`);
  },
  'tpl-range-native': async el => {
    const t = clone(runTpl()), it = t && t.items.find(i => i.label === el.dataset.item), site = t && t.items.find(i => i.type === 'cato_socket_site'); if (!it || !site) return false;
    it.values.interface_id = '@link:' + site.label + '#native'; delete it.values.interface_index;
    await api('POST', '/api/templates', { id: t.id, name: t.name, description: t.description, items: t.items.map(i => ({ label: i.label, type: i.type, values: Object.fromEntries(Object.entries(i.values).filter(([, v]) => v !== '' && v != null)) })) });
    const input = S.trun.input, text = S.trun.csvText, name = S.trun.csvName;
    await loadTemplates(); startRun(t.id); Object.assign(S.trun, { input, csvText: text, csvName: name, check: null });
    toast(`${it.label} now sits on the native LAN of ${site.label}. Its gateway is checked against the site’s native range.`);
  },
  'tpl-autolink': async () => {
    const t = clone(runTpl()); if (!t) return false;
    const n = autoLinkSites(t.items); if (!n) return false;
    await api('POST', '/api/templates', { id: t.id, name: t.name, description: t.description, items: t.items.map(i => ({ label: i.label, type: i.type, values: Object.fromEntries(Object.entries(i.values).filter(([, v]) => v !== '' && v != null)) })) });
    const input = S.trun.input, text = S.trun.csvText, name = S.trun.csvName;
    await loadTemplates(); startRun(t.id); Object.assign(S.trun, { input, csvText: text, csvName: name, check: null });
    toast(`Linked ${n} field${n === 1 ? '' : 's'}. Empty cells for them in your file now use the links, and new CSV or Excel files leave those columns out.`);
  },
  'tpl-open': async el => { if (!S.templates) await loadTemplates(); const t = tplById(el.dataset.id); if (!t) return; S.tpl = clone(t); S.tplDirty = false; S.tplOpen = {}; S.view = 'templates'; },
  'tpl-back': () => { if (S.tplDirty && !window.confirm('Leave without saving your changes to this template?')) return false; S.tpl = null; S.tplDirty = false; },
  'tpl-tog': el => { const l = el.dataset.l; S.tplOpen[l] = S.tplOpen[l] === false; },
  'tpl-rm': el => {
    const i = Number(el.dataset.i), it = S.tpl.items[i];
    const users = S.tpl.items.filter(x => x !== it && Object.values(x.values).includes('@link:' + it.label));
    if (users.length && !window.confirm(`${users.map(u => u.label).join(', ')} link${users.length === 1 ? 's' : ''} to ${it.label}. Remove it anyway? Those links are cleared.`)) return false;
    for (const u of users) for (const [k, v] of Object.entries(u.values)) if (v === '@link:' + it.label) u.values[k] = '';
    S.tpl.items.splice(i, 1); S.tplDirty = true;
  },
  'tpl-save': async () => {
    const t = S.tpl;
    const body = { id: t.id, name: t.name, description: t.description, items: t.items.map(i => ({ label: i.label, type: i.type, values: Object.fromEntries(Object.entries(i.values).filter(([, v]) => v !== '' && v != null)) })) };
    const saved = await api('POST', '/api/templates', body);
    await loadTemplates(); S.tpl = clone(saved); S.tplDirty = false; toast('Template saved');
  },
  'tpl-del': () => { openModal(confirmModal(`Delete template “${esc(S.tpl.name)}”?`, 'This removes the template from this computer. Anything already deployed with it stays as it is, and stays under States.', 'm-tpl-del', `data-id="${S.tpl.id}"`, true, 'Delete')); return false; },
  'm-tpl-del': async el => { await api('DELETE', '/api/templates/' + el.dataset.id); closeModal(); S.tpl = null; S.tplDirty = false; await loadTemplates(); toast('Template deleted'); },
  'tpl-run': async el => {
    if (S.tplDirty) { toast('Save the template first.'); return false; }
    if (!S.templates) await loadTemplates();
    if (S.plan) { toast('Apply or discard the current plan first.'); S.view = 'run'; S.mode = canWrite() ? 'write' : S.mode; return; }
    startRun(el.dataset.id); S.tpl = null; S.view = 'run'; S.wmode = 'template';
    if (el.dataset.csv && S.trun) S.trun.input = 'csv';
    if (!canWrite()) { S.lockPop = true; toast('Running a template needs a write key for this account.'); return; }
    S.mode = 'write'; await loadSchema(); loadResources();
  },
  'wmode': async el => { if (S.wEdit) { toast(`You're editing ${S.wEdit.address}. Press Cancel edit (next to Run plan) to leave it.`); return false; } if (S.plan) { toast('Apply or discard the current plan first.'); return false; } S.wmode = el.dataset.v; if (S.wmode === 'template' && !S.templates) await loadTemplates(); },
  'trun-pick': el => { if (S.plan) { toast('Apply or discard the current plan first.'); return false; } startRun(el.dataset.id); },
  'trun-input': el => { S.trun.input = el.dataset.v; if (S.applied) S.applied = null; if (el.dataset.v === 'csv' && !S.trun.csvText.trim()) toast('CSV is required to continue. Generate it, fill it in, then upload it.'); },
  'trun-csv-gen': () => { const t = runTpl(); download(`${slug(t.name) || 'template'}_runs.csv`, runCsvGen(t), 'text/csv'); toast('Downloaded the CSV. Fill in one row per deployment, then upload it.'); return false; },
  'csv-clear': () => { if (S.wmode === 'template' && S.trun) { S.trun.csvText = ''; S.trun.csvName = ''; S.trun.check = null; } else { S.wCsv = { text: '', name: '', check: null, open: false }; } },
  'w-input': el => { if (S.plan) { toast('Apply or discard the current plan first.'); return false; } S.wInput = el.dataset.v; S.applied = null; if (S.wInput === 'csv' && !S.wCsv.text.trim()) toast('CSV is required to continue. Generate it, fill it in, then upload it.'); },
  'w-csv-gen': () => { download(`${S.wType.replace(/^cato_/, '')}_rows.csv`, singleCsvGen(S.wType), 'text/csv'); toast('Downloaded the CSV. Fill in one row per resource, then upload it.'); return false; },
  'st-refresh': async () => { S.tfstate = null; },
  'st-edit': el => { if (!canWrite()) { toast('Editing needs a write key.'); return false; } startEdit(el.dataset.a).catch(e => toast(e.message)); return false; },
  'w-edit-cancel': () => { S.wEdit = null; S.wvalues = {}; S.wother = {}; S.wLabel = ''; S.wErrs = {}; S.view = 'states'; S.tfstate = null; },
  'st-destroy': el => { stDestroy({ address: el.dataset.a }); return false; },
  'st-destroy-file': el => { stDestroy({ file: el.dataset.f }); return false; },
  'st-forget': el => { const a = el.dataset.a; openModal(confirmModal('Forget this resource?', `<b class="mono">${esc(a)}</b> stops being managed here: it's removed from Terraform's state and this console's config. <b>Nothing changes in Cato</b>: it keeps running as it is, and you manage it in the CMA from now on.<br><br>Use this for something Terraform can't destroy (for example a socket's native LAN port), or that you'll remove in the CMA yourself.`, 'm-st-forget', `data-a="${esc(a)}"`, true, 'Forget it')); return false; },
  'm-st-forget': async el => { closeModal(); try { await api('POST', '/api/tf/forget', { acct: S.acct, key: S.key, addresses: [el.dataset.a] }); toast(`${el.dataset.a} is no longer managed here. Nothing changed in Cato.`); } catch (e) { toast(e.message); } S.tfstate = null; await loadResources(); }
});

/* ---------- inputs ---------- */
document.addEventListener('input', e => {
  const el = e.target, d = el.dataset || {};
  if (d.tm) { TM[d.tm] = el.value; if (d.tm === 'q') { const l = $('tm-list'); if (l) l.innerHTML = tplPickListHTML(Object.keys(S.schema.resources).sort().map(t => ({ t, ...wInfo(t) })), TM.q.trim().toLowerCase()); } return; }
  if (d.tmsel !== undefined) { const t = d.tmsel; TM.sel = el.checked ? [...new Set([...TM.sel, t])] : TM.sel.filter(x => x !== t); const y = ($('tm-list') || {}).scrollTop || 0; modalBox().innerHTML = tplPickModal(); const l = $('tm-list'); if (l) l.scrollTop = y; return; }
  if (d.tp && S.tpl) { S.tpl[d.tp] = el.value; markDirty(); return; }
  if (d.trunname !== undefined && S.trun) { S.trun.name = el.value.trim(); if (S.trun.errs._name) { delete S.trun.errs._name; const fd = el.closest('.field'); if (fd) { fd.classList.remove('has-err'); const er = fd.querySelector('.err'); if (er) er.remove(); } } document.querySelectorAll('.run-addr').forEach(c => { c.textContent = `${c.dataset.t}.${LABEL_OK.test(S.trun.name) ? S.trun.name : '<run name>'}_${c.dataset.i}`; }); return; }
  if (d.truncsvtext !== undefined && S.trun) { S.trun.csvText = el.value; S.trun.csvName = S.trun.csvName || 'pasted.csv'; S.trun.check = null; return; }
  if (d.wcsvtext !== undefined) { S.wCsv.text = el.value; S.wCsv.name = S.wCsv.name || 'pasted.csv'; S.wCsv.check = null; return; }
});
document.addEventListener('change', e => {
  const el = e.target, d = el.dataset || {};
  if (d.tpllabel !== undefined && S.tpl) {
    const i = Number(d.tpllabel), it = S.tpl.items[i], old = it.label, nu = el.value.trim();
    if (nu === old) return;
    if (!/^[a-zA-Z_][a-zA-Z0-9_-]{0,40}$/.test(nu) || S.tpl.items.some((x, j) => j !== i && x.label === nu)) { toast(S.tpl.items.some((x, j) => j !== i && x.label === nu) ? `${nu} is already used in this template.` : 'Use letters, numbers, _ and -, starting with a letter or _.'); el.value = old; return; }
    it.label = nu; for (const x of S.tpl.items) for (const [k, v] of Object.entries(x.values)) if (v === '@link:' + old) x.values[k] = '@link:' + nu;
    if (S.tplOpen[old] !== undefined) { S.tplOpen[nu] = S.tplOpen[old]; delete S.tplOpen[old]; }
    markDirty(); render(); return;
  }
  if (d.truncsvtext !== undefined || d.wcsvtext !== undefined) { render(); return; }
  if (d.wcsvfile !== undefined && el.files && el.files[0]) { readSingleCsv(el.files[0]); return; }
  if (d.truncsv !== undefined && el.files && el.files[0]) { readRunCsv(el.files[0]); }
});
document.addEventListener('toggle', e => {
  const d = e.target.dataset || {};
  if (d.ro !== undefined && S.trun) S.trun['open_' + d.ro] = e.target.open;
  if (d.csvopen === 'run' && S.trun) S.trun.open_paste = e.target.open;
  if (d.csvopen === 'single') S.wCsv.open = e.target.open;
  if (d.tplopt !== undefined) S.tplOpen[d.tplopt + ':opt'] = e.target.open;
}, true);
async function readRunCsv(f) { try { S.trun.csvText = await fileToText(f); S.trun.csvName = f.name; S.trun.check = null; render(); toast(`Loaded ${f.name}`); } catch (e) { toast(e.message); } }

/* ---------- Excel with dropdowns (every Generate CSV) ----------
   Same columns as the CSV (the ones picked). Every column with a fixed list from Cato gets a
   dropdown; sites come as "Name (ID)" so the one picked is unmistakable; IDs nobody can know
   (a site's LAN interface) are looked up from the name when the file is uploaded. */
const BOOL_LIST = ['true', 'false'];
function allZones() { return [...new Set(Object.values((S.geo && S.geo.zones) || {}).flat())].sort(); }
function allPorts() { const P = CTFC_FIELDS.PORTS || {}, s = new Set(); Object.values(P).forEach(p => p.ports.forEach(x => s.add(x))); ['LAN1', 'LAN2', 'WAN1', 'WAN2'].forEach(x => s.add(x)); return [...s]; }
function favStates() { const L = S.lookups['countryState|*'], favs = favCountries(); return L && L.status === 'ok' ? L.items.filter(o => favs.some(c => o.v.startsWith(c + '-'))).map(o => o.v) : []; }
const cleanDesc = d => String(d || '').replace(/\s*\((?:https?:[^)]*)\)/g, '').replace(/\s+/g, ' ').trim();
function xlsxColumn(col) {
  const f = col.f, req = !!col.req;
  let list = null, strict = true, allowed = '';
  if (f) {
    if (f.type === 'bool') { list = BOOL_LIST; allowed = 'true or false'; }
    else if (f.src === 'country') { list = ((S.geo && S.geo.countries) || []).map(([c]) => c); allowed = 'Two-letter country code, e.g. US. Pick from the dropdown.'; }
    else if (f.src === 'timezone') { list = allZones(); allowed = 'A time zone in the row’s country, e.g. America/Chicago. Pick from the dropdown.'; }
    else if (f.src === 'state') { list = favStates(); strict = false; allowed = `State code in the row’s country, e.g. US-IL. The dropdown lists your starred countries (${favCountries().join(', ')}); other countries’ codes are accepted.`; }
    else if (f.src === 'port') { list = allPorts(); strict = false; allowed = 'A port of the socket model in Connection type (X1500: LAN1, LAN2…; X1600/X1700: INT_1, INT_2…).'; }
    else if (f.src === 'ref' && f.refSite) { allowed = 'Name of one of the row’s site’s LAN interfaces (e.g. LAN 01), or its ID. Looked up in Cato when you upload; leave empty to use Interface index instead.'; }
    else if (f.src === 'ref') { list = (f.opts || []).map(o => o.l); strict = false; allowed = `Pick the ${REF_NAME[f.ref] || 'item'} from the dropdown (Name (ID)), or type its ID. You confirm each row before anything is planned.`; }
    else if (f.type === 'choice' && f.opts && f.opts.length) { list = f.opts.map(o => o.v); strict = f.strict !== false; allowed = list.length <= 20 ? list.join(', ') : `${list.length} values: pick from the dropdown.`; }
    else if (f.type === 'multi') allowed = 'One or more of: ' + f.opts.join(', ') + ' (separate with commas).';
    else if (f.type === 'lines') allowed = 'One or more values, separated by commas.';
    else if (f.type === 'rows') allowed = 'A list, written as JSON, e.g. [{"id":"123"}].';
    else if (f.type === 'number') allowed = f.entry || 'A number.';
    else allowed = f.entry || '';
  } else if (/^(terraform_name|run_name)$/.test(col.c)) allowed = 'A short unique name for this row: letters, numbers, _ or -, starting with a letter. It names the resource in Terraform.';
  if (list && !list.length) list = null;
  const what = [col.label, f && cleanDesc(f.help) && cleanDesc(f.help) !== col.label ? cleanDesc(f.help) : ''].filter(Boolean).join(': ');
  const notes = [col.note, col.hint].filter(Boolean).join('. ');
  return { name: col.c, req, list, strict, prompt: `${req ? 'Required. ' : ''}${allowed || col.label}`, help: [col.section || col.group || '', what, allowed, notes] };
}
const waitIdle = async (ms = 15000) => { const t = Date.now(); while (Object.values(S.lookups).some(l => l && l.status === 'loading') && Date.now() - t < ms) await new Promise(r => setTimeout(r, 200)); };
Object.assign(ACT, {
  'xlsx-gen': async el => {
    const kind = el.dataset.kind; toast('Building the Excel file…');
    ensureLookup('countryState', 'country', 'US');
    const build = () => {
      if (kind === 'r') { const o = curOp(), cols = csvChosen('r:' + o.p, readCsvColumns(o)); return { cols, ex: cols.map(c => readCsvExample(c.f)), file: opInfo(o).id.replace(/\./g, '_') + '_rows.xlsx', title: `Read query: ${opInfo(o).name}` }; }
      if (kind === 'w') { const type = S.wType, all = singleCsvColumns(type), cols = csvChosen('w:' + type, all); return { cols, ex: [S.wLabel || suggestLabel() || 'example_1', ...cols.slice(1).map(c => c.ex ?? '')], file: `${type.replace(/^cato_/, '')}_rows.xlsx`, title: `${wInfo(type).name}: one row per resource` }; }
      const t = runTpl(), cols = csvChosen('tpl:' + t.id, runCsvColumns(t)); return { cols, ex: ['example_1', ...cols.slice(1).map(c => c.ex ?? '')], file: `${slug(t.name) || 'template'}_runs.xlsx`, title: `Template “${t.name}”: one row per deployment` };
    };
    build(); await waitIdle();                    // let the site, state… lists arrive from Cato
    const b = build(), data = CTFC_XLSX.workbook({ columns: b.cols.map(xlsxColumn), example: b.ex, title: b.title });
    const url = URL.createObjectURL(new Blob([data], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }));
    const a = document.createElement('a'); a.href = url; a.download = b.file; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 5000);
    toast('Downloaded the Excel file. Fill in the Rows sheet (the Help sheet explains each column), then upload it here.');
  }
});

'use strict';
/* Saved configs: name the values in a Write form (single resource, cloud vSocket site, or a
   template run) and open them again later, e.g. to deploy again after a destroy.
   The server keeps them in configs.json (server/configs.js); this file is the Saved tab, the
   Save config dialog, and the banner on a form that came from a saved config. */

// Values never saved: anything that looks like a secret (the provider marks psk, md5_auth_key
// and header values sensitive; the rest is caution).
const SECRET_KEY = /(^|[._\]])(psk|md5_auth_key|password|passwd|secret|private_key|api_key|token|shared_key)$|headers\[\d+\]\.value$/i;
const noSecrets = v => Object.fromEntries(Object.entries(v || {}).filter(([k, x]) => !SECRET_KEY.test(k) && x !== undefined && x !== null && x !== ''));
const SAVED_KIND = { cloud: 'Cloud vSocket site', single: 'Single resource', template: 'Template run' };
const SAVED_KINDS = [['cloud', 'Cloud vSocket sites'], ['single', 'Single resources'], ['template', 'Template runs']];

async function loadSaved(force) {
  if (!S.acct) { S.saved = []; return; }
  if (S.saved && S.savedAcct === S.acct && !force) return;
  try { S.saved = await api('GET', '/api/configs?acct=' + encodeURIComponent(S.acct)); S.savedAcct = S.acct; } catch (e) { S.saved = []; toast(e.message); }
}
const savedById = id => (S.saved || []).find(c => c.id === id);

// What the form on screen holds right now, as a config (or why it can't be saved).
function formSnapshot() {
  if (S.wmode === 'template') {
    const t = typeof runTpl === 'function' ? runTpl() : null;
    if (!t || !S.trun) return { why: 'Pick a template first.' };
    if (S.trun.input === 'csv') return { why: 'Runs from a CSV file aren’t saved: the CSV is the saved copy. Switch to the manual form to save one run.' };
    const values = {}, other = {};
    for (const it of t.items) { values[it.label] = noSecrets(S.trun.values[it.label]); other[it.label] = noSecrets(S.trun.other[it.label]); }
    return { kind: 'template', type: t.id, typeName: t.name, label: S.trun.name || '', values, other };
  }
  if (isCloudType(S.wType)) {
    const R = S.cloudRun; if (!R) return { why: 'Pick a cloud vSocket site first.' };
    return { kind: 'cloud', type: R.mod, typeName: CM.MODULES[R.mod].title, label: R.name || '', credId: R.cred || null, values: noSecrets(R.values), other: {} };
  }
  if (S.wEdit) return { why: 'This is an edit of something already deployed. Cancel the edit to save a new config.' };
  if (S.wInput === 'csv') return { why: 'Runs from a CSV file aren’t saved: the CSV is the saved copy. Switch to the manual form to save one.' };
  if (!S.wType) return { why: 'Pick a resource first.' };
  return { kind: 'single', type: S.wType, typeName: wInfo(S.wType).name, label: S.wLabel || '', values: noSecrets(S.wvalues), other: noSecrets(S.wother) };
}
// Is the form on screen the one that was opened from (or saved as) S.fromSaved?
function fromSavedHere() {
  const f = S.fromSaved; if (!f) return null;
  const s = formSnapshot(); if (s.why || s.kind !== f.kind || s.type !== f.type) return null;
  return savedById(f.id) || f;
}
// For the plan request: lets the server record the deploy on the config.
function savedPlanExtra() { const c = fromSavedHere(); if (!c) return {}; const s = formSnapshot(); return { configId: c.id, form: { values: s.values, other: s.other, label: s.label, credId: s.credId } }; }

function savedToolsHTML() {
  const s = formSnapshot();
  const icon = '<svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M5 3h11l3 3v15H5z"/><path d="M8 3v5h7V3"/><path d="M8 21v-7h8v7"/></svg>';
  return `<button class="btn cfg-save-btn" data-act="cfg-save"${s.why ? ` disabled title="${esc(s.why)}"` : ' title="Keep these values under a name in Write › Saved"'}>${icon}<span>Save config</span></button>`;
}
function savedBannerHTML() {
  const c = fromSavedHere(); if (!c) return '';
  return `<div class="callout saved-banner"><b>From saved config “${esc(c.name)}”.</b><p>Changes here don’t change the saved copy until you save them.${c.keepUpdated ? ' After a successful apply it takes the values that were deployed.' : ''}</p><div class="btn-row"><button class="btn sm" data-act="cfg-save-over">Save</button><button class="btn ghost sm" data-act="cfg-save" data-new="1">Save as new…</button><button class="linkbtn" data-act="cfg-show" data-id="${esc(c.id)}">Open in Saved</button></div></div>`;
}

/* ---------- the Save config dialog (also used to rename / change scope) ---------- */
function saveCfgModal(edit) {
  const s = edit ? null : formSnapshot(), a = acct(S.acct);
  const name = edit ? edit.name : (s.kind === 'cloud' ? (s.values.site_name || s.label) : s.label) || '';
  const scope = edit ? (edit.acct === null ? 'any' : 'account') : 'account', keep = edit ? edit.keepUpdated !== false : true;
  const n = s ? Object.keys(s.kind === 'template' ? Object.assign({}, ...Object.values(s.values)) : s.values).length : 0;
  return `<div class="modal-h"><h2>${edit ? `Change “${esc(edit.name)}”` : 'Save config'}</h2><button class="btn ghost sm" data-act="m-close">Close</button></div>
  <div class="modal-b">
    <p class="tagline m0">${esc(edit ? `${SAVED_KIND[edit.kind]} · ${edit.typeName}` : `${SAVED_KIND[s.kind]} · ${s.typeName}`)}</p>
    <div class="field"><label for="cfg_name">Name<span class="req">Required</span></label><input id="cfg_name" type="text" value="${esc(name)}" maxlength="120" autocomplete="off"><div class="hint">How it’s listed under Write › Saved.</div></div>
    <div class="field"><label for="cfg_notes">Notes</label><textarea id="cfg_notes" rows="2" maxlength="2000">${esc(edit ? edit.notes || '' : '')}</textarea></div>
    <fieldset class="cfg-scope"><legend>Saved for</legend>
      <label class="radio-line"><input type="radio" name="cfg_scope" value="account"${scope === 'account' ? ' checked' : ''}><span><b>This account only (${esc(a.name)})</b><span class="hint">Shows in Saved only while ${esc(a.name)} is selected.</span></span></label>
      <label class="radio-line"><input type="radio" name="cfg_scope" value="any"${scope === 'any' ? ' checked' : ''}><span><b>Any account</b><span class="hint">Opened in another account, values that belong to this one (site IDs, interface IDs, cloud credentials) are left for you to fill in again.</span></span></label>
    </fieldset>
    <label class="radio-line"><input type="checkbox" id="cfg_keep"${keep ? ' checked' : ''}><span><b>Keep it up to date when I apply</b><span class="hint">After a successful apply from this config, it takes the values that were deployed.</span></span></label>
    ${s ? `<div class="cfg-what"><b>What’s saved</b><span>✓ ${n} value${n === 1 ? '' : 's'} from the form${s.label ? ` and the name ${esc(s.label)}` : ''}</span>${s.kind === 'cloud' ? '<span>✓ Which cloud credentials, by name</span>' : ''}<span>✕ No secrets: keys, passwords and pre-shared keys are left out</span></div>` : ''}
  </div>
  <div class="modal-f"><button class="btn ghost" data-act="m-close">Cancel</button><button class="btn primary" data-act="cfg-save-go"${edit ? ` data-id="${esc(edit.id)}"` : ''}>${edit ? 'Save changes' : 'Save config'}</button></div>`;
}
function modalCfgFields() {
  const v = id => (document.getElementById(id) || {}).value || '';
  const sc = document.querySelector('input[name=cfg_scope]:checked');
  return { name: v('cfg_name').trim(), notes: v('cfg_notes'), scope: sc ? sc.value : 'account', keepUpdated: !!(document.getElementById('cfg_keep') || {}).checked };
}

/* ---------- the Saved tab ---------- */
const fmtShort = iso => { try { return new Date(iso).toLocaleDateString(undefined, { month: 'short', day: 'numeric' }); } catch (e) { return ''; } };
function savedStatus(c) {
  if (c.status && c.status.deployed) return c.status.unfinished ? { t: 'Not finished', cls: 'warn' } : { t: 'Deployed', cls: 'live' };
  if (c.lastDestroyed) return { t: `Destroyed ${fmtShort(c.lastDestroyed)}`, cls: 'gone' };
  if (c.lastDeployed) return { t: 'Not deployed', cls: 'gone' };
  return { t: 'Never deployed', cls: 'never' };
}
function savedFiltered() {
  const q = (S.savedQ || '').toLowerCase();
  return (S.saved || []).filter(c => (!S.savedKind || c.kind === S.savedKind) && (!q || `${c.name} ${c.typeName} ${c.label} ${c.notes || ''}`.toLowerCase().includes(q)))
    .sort((a, b) => String(b.updated).localeCompare(String(a.updated)));
}
function savedCardsHTML() {
  const list = savedFiltered();
  if (!S.saved) return '<div class="spin">Loading…</div>';
  if (!S.saved.length) return '<div class="empty sm">Nothing saved yet. Fill in a Write form and press <b>Save config…</b> at the top of it. Destroying a cloud vSocket site also keeps its values here.</div>';
  if (!list.length) return '<div class="empty sm">No saved config matches.</div>';
  return list.map(c => { const st = savedStatus(c); return `<button class="cfg-card${S.savedSel === c.id ? ' on' : ''}" data-act="cfg-pick" data-id="${esc(c.id)}"><span class="cfg-top"><b>${esc(c.name)}</b><span class="cfg-st cfg-${st.cls}">${esc(st.t)}</span></span><span class="cfg-type">${esc(c.typeName)}${c.label ? ` · <span class="mono">${esc(c.label)}</span>` : ''}</span><span class="cfg-meta">${c.acct === null ? 'Any account · ' : ''}${c.lastDeployed ? `Deployed ${fmtShort(c.lastDeployed)}` : `Saved ${fmtShort(c.created)}`}${c.auto ? ' · kept when destroyed' : ''}</span></button>`; }).join('');
}
// Labels for a config's values, from the form it belongs to.
function savedRows(c) {
  const shown = (k, v) => v !== undefined && v !== null && String(v) !== '' && !/#n$/.test(k);
  if (c.kind === 'cloud') {
    const mod = CM.MODULES[c.type]; if (!mod) return [{ name: 'Values', rows: Object.entries(c.values).filter(([k, v]) => shown(k, v)).map(([k, v]) => [k, v]) }];
    const groups = [], cred = (S.st.clouds || []).find(x => x.id === c.credId);
    groups.push({ name: 'Cloud', rows: [['Deployment name', c.label || '—'], [`${cloudName(mod.cloud)} credentials`, cred ? cred.name : c.credId ? '(removed)' : '—']] });
    for (const g of [...new Set(mod.fields.map(f => f.group))]) {
      const rows = [];
      for (const f of mod.fields.filter(x => x.group === g)) {
        if (f.type === 'routes') { const n = Number(c.values['routed_networks#n'] || 0); for (let i = 0; i < n; i++) rows.push([`Routed network ${i + 1}`, `${c.values[`routed_networks[${i}].name`] || ''} ${c.values[`routed_networks[${i}].subnet`] || ''}`.trim()]); continue; }
        if (shown(f.k, c.values[f.k])) rows.push([f.label, f.type === 'lines' ? String(c.values[f.k]).split('\n').join(', ') : c.values[f.k]]);
      }
      if (rows.length) { const ex = groups.find(x => x.name === g); if (ex) ex.rows.push(...rows); else groups.push({ name: g, rows }); }
    }
    return groups;
  }
  const label = (type, k) => { try { const f = writeFields(type, {}).find(x => x.k === k); if (f) return f.group ? `${f.group} › ${f.label}` : f.label; } catch (e) { } return k.replace(/\[(\d+)\]/g, (m, i) => ` ${Number(i) + 1}`).replace(/[._]/g, ' '); };
  if (c.kind === 'single') return [{ name: 'Resource', rows: [['Terraform name', c.label || '—']] }, { name: 'Values', rows: Object.entries(c.values).filter(([k, v]) => shown(k, v)).map(([k, v]) => [label(c.type, k), /^@link:/.test(String(v)) ? `linked to ${String(v).slice(6)}` : v]) }];
  const t = (S.templates || []).find(x => x.id === c.type), groups = [{ name: 'Run', rows: [['Run name', c.label || '—'], ['Template', t ? t.name : `${c.typeName} (no longer exists)`]] }];
  for (const [item, vals] of Object.entries(c.values)) { const it = t && t.items.find(i => i.label === item); const rows = Object.entries(vals).filter(([k, v]) => shown(k, v)).map(([k, v]) => [it ? label(it.type, k) : k, v]); if (rows.length) groups.push({ name: item, rows }); }
  return groups.map(g => ({ ...g, rows: g.rows.map(([k, v]) => [k, /^@link:/.test(String(v)) ? `linked to ${String(v).slice(6)}` : v]) }));
}
function savedChecks(c) {
  const out = [], ok = t => out.push({ ok: true, t }), warn = t => out.push({ ok: null, t });
  if (c.status && c.status.deployed) { ok(`Deployed now: ${c.status.where} (${c.status.count} resource${c.status.count === 1 ? '' : 's'}).`); return out; }
  if (c.kind === 'cloud') {
    const mod = CM.MODULES[c.type]; if (!mod) { warn('This kind of cloud deployment isn’t in this version of the console.'); return out; }
    const cred = credsOf(S.acct).find(x => x.id === c.credId);
    if (cred) ok(`Credentials “${cred.name}” are saved${cred.lastTest && cred.lastTest.ok ? ' and tested' : ''}.`);
    else warn(credsOf(S.acct).some(x => x.cloud === mod.cloud) ? `Its credentials aren’t in this account: pick ${cloudName(mod.cloud)} credentials in the form.` : `Add ${cloudName(mod.cloud)} credentials for this account first.`);
  }
  if (c.kind === 'template' && !(S.templates || []).some(t => t.id === c.type)) warn('Its template was deleted, so it can’t be opened.');
  if (c.kind === 'single' && !(S.schema && S.schema.resources[c.type])) warn(`${c.type} isn’t in the loaded provider schema.`);
  if (c.acct === null && c.fromAcct !== S.acct) warn('Saved in another account: site IDs, interface IDs and credentials are left for you to fill in.');
  else if (c.acct !== null) ok('Saved for this account.');
  return out;
}
function savedViewHTML() {
  const shown = savedFiltered(), c = shown.find(x => x.id === S.savedSel) || shown[0] || null;
  if (c) S.savedSel = c.id;
  const counts = Object.fromEntries(SAVED_KINDS.map(([k]) => [k, (S.saved || []).filter(x => x.kind === k).length]));
  const chips = `<div class="cfg-chips"><button class="chip" aria-pressed="${!S.savedKind}" data-act="cfg-kind" data-v="">All ${(S.saved || []).length}</button>${SAVED_KINDS.filter(([k]) => counts[k]).map(([k, l]) => `<button class="chip" aria-pressed="${S.savedKind === k}" data-act="cfg-kind" data-v="${k}">${l} ${counts[k]}</button>`).join('')}</div>`;
  const left = `<section class="pane cat" aria-label="Saved configs">${catTogHTML('saved list')}${wmodeSegHTML()}<div class="pane-h"><h2>Saved configs</h2><span class="count">${(S.saved || []).length}</span></div><p class="src">Values you saved from Write forms. Never secrets.</p>
    <input class="search" data-savedq placeholder="Search saved configs…" value="${esc(S.savedQ || '')}" aria-label="Search saved configs">${chips}<div id="cfg-list" class="cfg-list">${savedCardsHTML()}</div></section>`;
  if (!c) return `<div class="run">${left}<section class="pane form"><div class="empty">${(S.saved || []).length ? 'Pick a saved config on the left.' : 'When you save a Write form’s values, they show here, ready to plan again.'}</div></section>${outBackdropHTML()}<section class="pane out${outPaneClass()}" aria-label="Plan and apply"><div id="woutput">${writeOutputHTML()}</div></section></div>`;
  const st = savedStatus(c), live = c.status && c.status.deployed, checks = savedChecks(c), blocked = checks.some(x => x.ok === null && /can’t be opened|isn’t in this version|isn’t in the loaded/.test(x.t));
  const banner = live ? `<div class="callout cfg-banner live"><b>Deployed now.</b><p>It’s on States as ${esc(c.status.where)}. Deploying again would make a second copy: change it from States, or Duplicate this config and change the names first.</p></div>`
    : c.lastDestroyed ? `<div class="callout cfg-banner warn"><b>Not deployed right now.</b><p>Destroyed ${esc(fmtShort(c.lastDestroyed))}. Deploy again opens the form with these values; change anything before you plan.</p></div>`
    : `<div class="callout cfg-banner"><b>${c.lastDeployed ? 'Not deployed right now.' : 'Saved, never deployed.'}</b><p>Open it in the form, check the values, then run the plan.</p></div>`;
  const mid = `<section class="pane form" aria-label="Saved config"><div class="pane-h"><div><div class="eyebrow">Saved config · ${esc(SAVED_KIND[c.kind])}</div><h2>${esc(c.name)}</h2></div><span class="cfg-st cfg-${st.cls}">${esc(st.t)}</span></div>
    <p class="tagline">${esc(c.typeName)} · ${c.acct === null ? 'any account' : `account ${esc(acct(c.acct) ? acct(c.acct).name : c.acct)}`}${c.keepUpdated ? ' · keeps itself up to date when applied' : ''}</p>
    <div class="btn-row cfg-acts"><button class="btn ghost sm" data-act="cfg-edit" data-id="${esc(c.id)}">Rename…</button><button class="btn ghost sm" data-act="cfg-dup" data-id="${esc(c.id)}">Duplicate</button><button class="btn ghost sm" data-act="cfg-del" data-id="${esc(c.id)}">Delete…</button></div>
    ${banner}${c.notes ? `<p class="cfg-notes">${esc(c.notes)}</p>` : ''}
    ${savedRows(c).map(g => `<div class="cgroup"><h3>${esc(g.name)}</h3>${g.rows.length ? `<dl class="cfg-kv">${g.rows.map(([k, v]) => `<div><dt>${esc(k)}</dt><dd class="mono">${esc(v)}</dd></div>`).join('')}</dl>` : '<p class="muted">Nothing filled in.</p>'}</div>`).join('')}
    <div class="cgroup"><h3>History</h3><ol class="cfg-hist">${(c.history || []).slice().reverse().map(h => `<li><span class="muted">${esc(fmtWhen(h.when))}</span><span>${esc(h.what)}</span></li>`).join('')}</ol></div></section>`;
  const right = `${outBackdropHTML()}<section class="pane out${outPaneClass()}" aria-label="Deploy"><div class="cfg-side"><h2>${live ? 'It’s deployed' : c.lastDeployed ? 'Deploy it again' : 'Deploy it'}</h2>
    <ul class="cchecks">${checks.map(x => `<li>${mark(x.ok)}<span>${esc(x.t)}</span></li>`).join('')}</ul>
    ${live ? '<button class="btn" data-act="view" data-v="states">Show it on States</button>' : `<button class="btn primary" data-act="cfg-open" data-id="${esc(c.id)}"${blocked ? ' disabled' : ''}>${c.lastDeployed ? 'Deploy again…' : 'Open in the form…'}</button><p class="tagline">Opens the form with these values. Nothing changes until you plan and approve.</p>`}
    <div class="callout"><b>Use it in another account</b><p>Save it for <b>any account</b> (Rename…), then pick the other account in the top bar. Values that belong to this account are left for you to fill in again.</p></div></div>
    <div id="woutput">${S.plan || S.applied || S.wbusy || S.wErr ? writeOutputHTML() : ''}</div></section>`;
  return `<div class="run">${left}${mid}${right}</div>`;
}

// Open a saved config in its form. Values tied to another account are left out.
const ACCOUNT_BOUND = /(^|[._\]])(site_id|interface_id|lan_interface_id|host_id|network_interface_id|user_id|group_id|id)$/;
function openSaved(c) {
  if (S.plan) { toast('Apply or discard the current plan first.'); return false; }
  const other = c.fromAcct && c.fromAcct !== S.acct;
  const strip = v => { const out = clone(v || {}); if (other) for (const k of Object.keys(out)) if (ACCOUNT_BOUND.test(k) && !/^@link:/.test(String(out[k]))) delete out[k]; return out; };
  S.applied = null; S.wErr = null; S.wEdit = null; S.wErrs = {};
  if (c.kind === 'cloud') {
    const mod = CM.MODULES[c.type]; if (!mod) { toast('This kind of cloud deployment isn’t in this version of the console.'); return false; }
    S.wmode = 'single'; S.wType = 'cloud:' + c.type; cloudStart(c.type);
    Object.assign(S.cloudRun.values, clone(c.values)); S.cloudRun.name = c.label || '';
    const cred = credsOf(S.acct).find(x => x.id === c.credId && x.cloud === mod.cloud);
    if (cred) cloudSetCred(cred.id);
  } else if (c.kind === 'single') {
    if (!S.schema || !S.schema.resources[c.type]) { toast(`${c.type} isn’t in the loaded provider schema.`); return false; }
    S.wmode = 'single'; S.wType = c.type; S.wInput = 'manual'; S.wvalues = strip(c.values); S.wother = clone(c.other || {}); S.wLabel = c.label || ''; S.moreOpen = true;
    S.wCsv = { text: '', name: '', check: null, open: false };
  } else {
    const t = (S.templates || []).find(x => x.id === c.type); if (!t) { toast('Its template was deleted.'); return false; }
    S.wmode = 'template'; startRun(t.id); S.trun.name = c.label || ''; S.trun.input = 'manual';
    for (const it of t.items) { if (c.values[it.label]) Object.assign(S.trun.values[it.label], strip(c.values[it.label])); if (c.other && c.other[it.label]) Object.assign(S.trun.other[it.label], clone(c.other[it.label])); }
  }
  S.fromSaved = { id: c.id, name: c.name, kind: c.kind, type: c.type, keepUpdated: c.keepUpdated };
  if (other) toast('Opened from another account: fill in its site IDs, interface IDs and credentials for this one.');
  return true;
}

Object.assign(ACT, {
  'cfg-save': el => {
    const s = formSnapshot(); if (s.why) { toast(s.why); return false; }
    S.cfgSaveNew = !!el.dataset.new; openModal(saveCfgModal()); return false;
  },
  'cfg-save-go': async el => {
    const f = modalCfgFields(); if (!f.name) { toast('Give the config a name.'); return false; }
    try {
      if (el.dataset.id) {
        const c = await api('POST', `/api/configs/${el.dataset.id}/edit`, { acct: S.acct, ...f });
        toast(`Saved “${c.name}”`);
        if (S.fromSaved && S.fromSaved.id === c.id) Object.assign(S.fromSaved, { name: c.name, keepUpdated: c.keepUpdated });
      } else {
        const s = formSnapshot(); if (s.why) { toast(s.why); return false; }
        const c = await api('POST', '/api/configs', { acct: S.acct, ...s, ...f });
        S.fromSaved = { id: c.id, name: c.name, kind: c.kind, type: c.type, keepUpdated: c.keepUpdated };
        toast(`Saved “${c.name}”. Find it under Write › Saved.`);
      }
      closeModal(); await loadSaved(true);
    } catch (e) { toast(e.message); return false; }
  },
  'cfg-save-over': async () => {
    const c = fromSavedHere(), s = formSnapshot(); if (!c || s.why) return false;
    try { await api('POST', `/api/configs/${c.id}/edit`, { acct: S.acct, values: s.values, other: s.other, label: s.label, credId: s.credId }); toast(`Saved the form into “${c.name}”`); await loadSaved(true); }
    catch (e) { toast(e.message); }
    return false;
  },
  'cfg-show': async el => { S.wmode = 'saved'; S.savedSel = el.dataset.id; await loadSaved(true); },
  'cfg-pick': el => { S.savedSel = el.dataset.id; },
  'cfg-kind': el => { S.savedKind = el.dataset.v || null; },
  'cfg-edit': el => { const c = savedById(el.dataset.id); if (c) openModal(saveCfgModal(c)); return false; },
  'cfg-dup': async el => { try { const c = await api('POST', `/api/configs/${el.dataset.id}/duplicate`, { acct: S.acct }); await loadSaved(true); S.savedSel = c.id; toast(`Copied as “${c.name}”`); } catch (e) { toast(e.message); } },
  'cfg-del': el => { const c = savedById(el.dataset.id); if (c) openModal(confirmModal(`Delete “${esc(c.name)}”?`, 'Only the saved values go. Anything it deployed stays as it is on States.', 'cfg-del-go', `data-id="${esc(c.id)}"`, true, 'Delete')); return false; },
  'cfg-del-go': async el => { try { await api('DELETE', `/api/configs/${el.dataset.id}?acct=${encodeURIComponent(S.acct)}`, { acct: S.acct }); closeModal(); if (S.fromSaved && S.fromSaved.id === el.dataset.id) S.fromSaved = null; S.savedSel = null; await loadSaved(true); toast('Deleted.'); } catch (e) { toast(e.message); } },
  'cfg-open': el => { const c = savedById(el.dataset.id); if (!c) return false; return openSaved(c) ? undefined : false; }
});
// Leaving a form (another resource, a reset) leaves its saved config too.
for (const k of ['write-type', 'cloud-type', 'w-reset']) {
  const orig = ACT[k];
  ACT[k] = (el, e) => { const r = orig ? orig(el, e) : undefined; if (r !== false) S.fromSaved = null; return r; };
}
const origWmode = ACT.wmode;
ACT.wmode = async (el, e) => {
  if (el.dataset.v === 'saved') { if (S.wEdit) { toast(`You're editing ${S.wEdit.address}. Press Cancel edit (next to Run plan) to leave it.`); return false; } if (S.plan) { toast('Apply or discard the current plan first.'); return false; } S.wmode = 'saved'; S.applied = null; S.wErr = null; if (!S.templates) await loadTemplates(); await loadSaved(true); return; }
  return origWmode(el, e);
};
document.addEventListener('input', e => {
  const el = e.target; if (el.dataset.savedq === undefined) return;
  S.savedQ = el.value; const l = document.getElementById('cfg-list'); if (l) l.innerHTML = savedCardsHTML();
});

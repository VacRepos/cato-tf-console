'use strict';
/* Cato TF Console - browser app. Talks only to the local server on 127.0.0.1. */
const TOKEN = document.querySelector('meta[name=console-token]').content;
const ENV_LABEL = { PROD: 'Production', STAGING: 'Staging', LAB: 'Lab' };
const MODE_ICON = {
  read: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/></svg>',
  write: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z"/></svg>'
};
const ICON = {
  run: '<svg viewBox="0 0 24 24"><path d="M7 5v14l11-7z"/></svg>',
  guide: '<svg viewBox="0 0 24 24"><path d="M4 5.5A2.5 2.5 0 0 1 6.5 3H20v15H6.5A2.5 2.5 0 0 0 4 20.5z"/><path d="M4 20.5A2.5 2.5 0 0 0 6.5 23H20v-5"/><path d="M9 8h7M9 11.5h5"/></svg>',
  accounts: '<svg viewBox="0 0 24 24"><circle cx="8" cy="15" r="4"/><path d="M11 12l9-9M17 6l3 3M15 8l2 2"/></svg>',
  templates: '<svg viewBox="0 0 24 24"><rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><path d="M14 17.5h7M17.5 14v7"/></svg>',
  states: '<svg viewBox="0 0 24 24"><ellipse cx="12" cy="5" rx="8" ry="3"/><path d="M4 5v14c0 1.7 3.6 3 8 3s8-1.3 8-3V5"/><path d="M4 12c0 1.7 3.6 3 8 3s8-1.3 8-3"/></svg>',
  history: '<svg viewBox="0 0 24 24"><path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5M12 7v5l3 3"/></svg>',
  setup: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/></svg>'
};
const COMMON = ['query.entityLookup', 'query.accountSnapshot', 'query.accountMetrics', 'query.licensing', 'query.admins', 'query.appStats', 'query.appStatsTimeSeries', 'query.eventsFeed', 'query.auditFeed', 'query.policy.internetFirewall.policy', 'query.policy.wanFirewall.policy', 'query.hardware'];
const TIMEFRAMES = ['last.PT1H', 'last.PT6H', 'last.P1D', 'last.P7D', 'last.P14D', 'last.P1M'];

/* ---------- state ---------- */
const saved = (() => { try { return JSON.parse(localStorage.getItem('ctfc.ui') || '{}'); } catch (e) { return {}; } })();
const S = {
  st: null, catalog: null, schema: null,
  acct: saved.acct || null, key: saved.key || null, railMin: !!saved.railMin, catMin: !!saved.catMin, mode: 'read', view: 'run', selAcct: null,
  readOp: 'query.entityLookup', values: {}, input: 'manual', csvText: '', csvName: '', search: '', openCats: saved.openCats && typeof saved.openCats === 'object' ? saved.openCats : { Common: true },
  out: null, outTab: 'table', busy: null,
  wType: typeof saved.wType === 'string' ? saved.wType : null, wLabel: '', wvalues: {}, wother: {}, enums: null, geo: null, lookups: {}, rother: {}, readOpen: {}, picker: null, pickerQ: '', wsearch: '', plan: null, applied: null, wbusy: null, wErr: null, resources: null, ackUnexpected: false,
  lockPop: false, keyTests: {}, history: null, setupLog: null, publicIp: null
};
// Kept in this browser across uses: account and key, collapsed panes, which list groups are open, and the last Write resource.
function persist() { try { localStorage.setItem('ctfc.ui', JSON.stringify({ acct: S.acct, key: S.key, railMin: !!S.railMin, catMin: !!S.catMin, openCats: S.openCats, wType: S.wType && !S.wEdit ? S.wType : saved.wType || null })); } catch (e) { } }

/* ---------- helpers ---------- */
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const $ = id => document.getElementById(id);
const accounts = () => (S.st ? S.st.accounts : []);
const keys = () => (S.st ? S.st.keys : []);
const acct = id => accounts().find(a => a.id === id);
const keyOf = id => keys().find(k => k.id === id);
const keysForUse = id => { const a = acct(id); return keys().filter(k => k.acct === id || (a && a.parent && k.acct === a.parent)); };
const keysOwned = id => keys().filter(k => k.acct === id);
const today = () => new Date().toISOString().slice(0, 10);
const neverExp = k => !k.exp;
function daysLeft(k) { if (neverExp(k)) return Infinity; return Math.round((new Date(k.exp + 'T12:00:00') - new Date(today() + 'T12:00:00')) / 864e5); }
function keyStatus(k) { if (!k) return { t: 'No key', c: 'bad' }; if (neverExp(k)) return { t: 'Valid · no expiry', c: 'ok' }; const d = daysLeft(k); if (d < 0) return { t: 'Expired', c: 'bad' }; if (d <= 30) return { t: `Expires in ${d} days`, c: 'warn' }; return { t: 'Valid', c: 'ok' }; }
const keyUsable = k => !!k && keyStatus(k).c !== 'bad';
const isWrite = k => k && k.perm === 'Edit';
const canWrite = () => { const k = keyOf(S.key); return isWrite(k) && keyUsable(k); };
function fmtDate(iso) { if (!iso) return 'Never'; const d = new Date(iso.length === 10 ? iso + 'T12:00:00' : iso); return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' }); }
function fmtWhen(iso) { if (!iso) return 'Never'; const d = new Date(iso), diff = (Date.now() - d) / 1000; if (diff < 60) return 'Just now'; if (diff < 3600) return Math.round(diff / 60) + ' min ago'; if (diff < 86400) return Math.round(diff / 3600) + ' h ago'; return fmtDate(iso); }
function expiryText(k) { if (neverExp(k)) return 'Never expires'; const d = daysLeft(k); return d < 0 ? `Expired ${-d} day${d === -1 ? '' : 's'} ago` : d === 0 ? 'Expires today' : `${d} day${d === 1 ? '' : 's'} left`; }
const envPill = e => `<span class="pill env-${e}">${ENV_LABEL[e] || e}</span>`;
function statusPill(k) { const s = keyStatus(k); return `<span class="pill st-${s.c}">${s.t}</span>`; }
const keyType = k => isWrite(k) ? 'write' : 'read';
const keyBadge = k => `<span class="kbadge k-${keyType(k)}">${MODE_ICON[keyType(k)]}${isWrite(k) ? 'Write key' : 'Read-only key'}</span>`;
const keyChip = k => `<span class="kchip k-${keyType(k)}${keyUsable(k) ? '' : ' k-dead'}"><span class="kc-type">${MODE_ICON[keyType(k)]}${isWrite(k) ? 'WRITE' : 'READ'}</span><span class="kc-name">${esc(k.label)}</span><span class="kc-tail">…${esc(k.last4)}</span></span>`;
const humanize = s => String(s).replace(/_/g, ' ').replace(/([a-z0-9])([A-Z])/g, '$1 $2').replace(/^./, c => c.toUpperCase());
let toastT;
function toast(m) { const t = $('toast'); t.textContent = m; t.classList.add('show'); clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove('show'), 4000); }
function copyText(t, msg) {
  const done = () => toast(msg || 'Copied to clipboard');
  try { navigator.clipboard.writeText(t).then(done, fb); } catch (e) { fb(); }
  function fb() { const a = document.createElement('textarea'); a.value = t; document.body.appendChild(a); a.select(); try { document.execCommand('copy'); done(); } catch (e) { toast('Copy failed'); } a.remove(); }
}
function download(name, text, type) {
  const url = URL.createObjectURL(new Blob([text], { type: type || 'text/plain' }));
  const a = document.createElement('a'); a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 3000);
}
async function api(method, path, body) {
  let r;
  try { r = await fetch(path, { method, headers: { 'Content-Type': 'application/json', 'X-Console-Token': TOKEN }, body: body ? JSON.stringify(body) : undefined }); }
  catch (e) { throw new Error('The console server is not running. Start it again with start.bat.'); }
  const j = await r.json().catch(() => ({ error: 'Unexpected response from the server' }));
  if (!r.ok) throw new Error(j.error || 'HTTP ' + r.status);
  return j;
}
async function refreshState() {
  S.st = await api('GET', '/api/state');
  if (S.st.jobs && S.acct && S.st.jobs[S.acct] && !S.wjobFollowing) setTimeout(() => followJob(S.acct), 0);
  if (!acct(S.acct)) { S.acct = accounts()[0] ? accounts()[0].id : null; S.key = null; }
  if (S.acct && !keysForUse(S.acct).some(k => k.id === S.key)) S.key = bestKey(S.acct, S.mode === 'write');
  if (S.mode === 'write' && !canWrite()) S.mode = 'read';
  if (!S.selAcct || !acct(S.selAcct)) S.selAcct = S.acct;
  persist();
}
function bestKey(acctId, wantWrite) {
  const ks = keysForUse(acctId), ok = ks.filter(keyUsable);
  const own = ok.filter(k => k.acct === acctId);
  const pick = list => (wantWrite ? list.find(isWrite) : list.find(k => !isWrite(k))) || list[0];
  return ((pick(own) || pick(ok) || ks[0]) || {}).id || null;
}

/* ---------- top bar ---------- */
function contextBarHTML() {
  const a = acct(S.acct), k = keyOf(S.key), w = S.mode === 'write', cw = canWrite();
  document.body.classList.toggle('m-write', w); document.body.classList.toggle('m-read', !w);
  if (!a) return `<div class="ctxbar empty"><div class="cb-in"><div class="cb-mode">${MODE_ICON.read}<div><b>SETUP</b><span>No account yet</span></div></div><div class="cb-acct"><div class="cb-name">Add your first account and key</div><div class="cb-line"><span class="mono">Accounts &amp; keys → Add account</span></div></div><button class="cb-btn" data-act="add-acct">Add account</button></div></div>`;
  return `<div class="ctxbar ${w ? 'is-write' : 'is-read'}" role="region" aria-label="Current account and mode"><div class="cb-in">
    <div class="cb-mode">${MODE_ICON[S.mode]}<div><b>${w ? 'WRITE' : 'READ'}</b><span>${w ? 'Changes go live' : 'Nothing changes'}</span></div></div>
    <div class="cb-acct"><div class="cb-name" title="${esc(a.name)}">${esc(a.name)}</div><div class="cb-line"><span class="cb-env env-${a.env}">${ENV_LABEL[a.env]}</span><span class="mono">Account ${esc(a.id)}</span><span class="mono">${esc(a.region)}</span>${k ? keyChip(k) : '<span class="mono">No key for this account</span>'}</div></div>
    <button class="cb-btn" data-act="ctx">Change account / key</button>
    <div class="cb-segwrap"><div class="cb-seg" role="group" aria-label="Mode"><button data-act="mode" data-v="read" aria-pressed="${!w}">${MODE_ICON.read}Read</button><button data-act="mode" data-v="write" aria-pressed="${w}" class="${cw ? '' : 'lk'}" title="${cw ? 'Plan and apply with Terraform' : 'Needs a write key'}">${MODE_ICON.write}Write${cw ? '' : ' <small>locked</small>'}</button></div>${S.lockPop ? lockPopHTML() : ''}</div>
  </div></div>`;
}
function lockPopHTML() {
  const a = acct(S.acct), k = keyOf(S.key);
  const wk = keysForUse(S.acct).filter(isWrite), usable = wk.filter(keyUsable), dead = wk.filter(x => !keyUsable(x));
  const why = !k ? 'No key is selected for this account.' : !isWrite(k) ? `You're using ${keyChip(k)}, which is a <b>read-only</b> key.` : `Your key ${keyChip(k)} has expired.`;
  return `<div class="lockpop" role="alertdialog" aria-labelledby="lp-h"><div class="lp-h" id="lp-h">${MODE_ICON.write}Write is locked</div>
    <p class="lp-why">${why} Terraform changes to <b>${esc(a.name)}</b> need a write key.</p>
    ${usable.length ? `<div class="lp-keys"><span class="lp-l">Switch to a write key</span>${usable.map(x => `<button class="lp-key" data-act="use-key" data-id="${x.id}">${keyChip(x)}<span class="lp-exp">${expiryText(x)}</span><span class="lp-go">Use and switch to Write →</span></button>`).join('')}</div>`
      : `<p class="lp-none">No working write key is saved for ${esc(a.name)}${dead.length ? ` (${dead.map(x => esc(x.label)).join(', ')} expired)` : ''}.</p><button class="btn danger sm" data-act="lp-addkey">Add a write key</button>`}
    <div class="lp-f"><button class="btn ghost sm" data-act="lp-close">Stay in Read</button></div></div>`;
}
function railHTML() {
  const nav = [['run', 'Run'], ['templates', 'Templates'], ['states', 'States'], ['accounts', 'Accounts & keys'], ['history', 'History'], ['setup', 'Setup'], ['guide', 'Guide']];
  const t = S.st && S.st.terraform, sch = S.st && S.st.schema;
  const setupWarn = !(t && t.found) || !sch;
  const chev = d => `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${d}"/></svg>`;
  return `<div class="brand"><span class="logo">TF</span><div><b>Cato TF Console</b><small>v${S.st ? S.st.version : ''} · local</small></div><button class="rail-tog" data-act="rail-min" title="${S.railMin ? 'Show the menu' : 'Collapse the menu'}" aria-label="${S.railMin ? 'Show the menu' : 'Collapse the menu'}" aria-expanded="${!S.railMin}">${chev(S.railMin ? 'M9 6l6 6-6 6' : 'M15 6l-6 6 6 6')}</button></div>` +
    nav.map(([v, l]) => `<button data-act="view" data-v="${v}" aria-current="${S.view === v}" title="${l}">${ICON[v]}<span class="lbl">${l}</span>${v === 'accounts' ? `<span class="n">${accounts().length}</span>` : v === 'setup' && setupWarn ? '<span class="n st-warn">!</span>' : ''}</button>`).join('') +
    `<div class="foot">Runs on this computer only (127.0.0.1). Keys are encrypted with ${S.st ? ({ dpapi: 'Windows DPAPI', keychain: 'the macOS Keychain', file: 'a local key file', env: 'an environment key' }[S.st.secretStore]) : '…'}.<button class="linkbtn stopbtn" data-act="stop-console">Stop the console</button></div>`;
}

/* ---------- accounts ---------- */
function accountGroupsHTML(row) {
  const all = accounts();
  const resellers = all.filter(a => !a.parent && all.some(c => c.parent === a.id));
  const direct = all.filter(a => !a.parent && !all.some(c => c.parent === a.id));
  const box = (head, body) => `<section class="agrp">${head}<div class="agrp-rows">${body}</div></section>`;
  return resellers.map(r => { const kids = all.filter(c => c.parent === r.id);
    return box(`<header class="agrp-h"><span class="agrp-tag">Reseller</span><b title="${esc(r.name)}">${esc(r.name)}</b><span class="agrp-n">${kids.length} customer account${kids.length === 1 ? '' : 's'}</span></header>`, `<div class="agrp-sub">Reseller account</div>${row(r)}<div class="agrp-sub">Customer accounts</div>${kids.map(row).join('')}`); }).join('')
    + (direct.length ? box(`<header class="agrp-h"><span class="agrp-tag">Direct</span><b>Not under a reseller</b><span class="agrp-n">${direct.length} account${direct.length === 1 ? '' : 's'}</span></header>`, direct.map(row).join('')) : '');
}
function acctAlert(a) { const ks = keysOwned(a.id); if (!ks.length) return '<span class="pill plain st-warn">No key</span>'; if (ks.some(k => keyStatus(k).c === 'bad')) return '<span class="pill st-bad plain">Key expired</span>'; if (ks.some(k => keyStatus(k).c === 'warn')) return '<span class="pill st-warn plain">Key expiring</span>'; return ''; }
function accountTreeHTML(sel) {
  return `<div class="acct-tree">${accountGroupsHTML(a => `<button class="acct-row env-${a.env}${sel === a.id ? ' on' : ''}" data-act="sel-acct" data-id="${a.id}"><span class="bar"></span><span class="acct-main"><b title="${esc(a.name)}">${esc(a.name)}</b><span class="mono">${esc(a.id)} · ${ENV_LABEL[a.env]}</span></span>${acctAlert(a)}</button>`)}</div>`;
}
function keyCardHTML(k) {
  const st = keyStatus(k), t = S.keyTests[k.id] || k.lastTest, d = daysLeft(k);
  const pct = neverExp(k) ? 100 : Math.max(0, Math.min(100, Math.round(d / 365 * 100)));
  return `<article class="kcard k-${keyType(k)} ks-${st.c}${S.key === k.id ? ' k-current' : ''}">
    <div class="kc-band">${MODE_ICON[keyType(k)]}<span>${isWrite(k) ? 'WRITE' : 'READ'}</span></div>
    <div class="kc-body">
      <div class="kc-top">${keyBadge(k)}<h3>${esc(k.label)}</h3>${S.key === k.id ? '<span class="pill plain kc-inuse">In use now</span>' : ''}<span class="grow"></span>${statusPill(k)}</div>
      <div class="kc-grid">
        <div class="kc-cell kc-last4"><span class="lbl">Last 4</span><span class="val"><span class="dots">••••</span>${esc(k.last4)}</span></div>
        <div class="kc-cell kc-exp"><span class="lbl">Expires</span><span class="val">${fmtDate(k.exp)}</span><span class="ksub st-${st.c}">${neverExp(k) ? 'No expiry date set' : expiryText(k)}</span><span class="meter${neverExp(k) ? ' never' : ''}"><i style="width:${pct}%"></i></span></div>
        <div class="kc-cell"><span class="lbl">Can do</span><span class="val">${isWrite(k) ? 'Read and write' : 'Read only'}</span><span class="ksub">${isWrite(k) ? 'Queries, plus Terraform apply' : 'Queries only. Write stays locked.'}</span></div>
        <div class="kc-cell"><span class="lbl">IP allowlist</span><span class="val mono">${esc(k.ip || 'Not recorded')}</span></div>
        <div class="kc-cell"><span class="lbl">Last used</span><span class="val">${fmtWhen(k.lastUsed)}</span></div>
        <div class="kc-cell"><span class="lbl">Added</span><span class="val">${fmtDate(k.created)}</span></div>
      </div>
      ${t ? `<p class="kc-test ${t.ok ? 'st-ok' : 'st-bad'}">${t.ok ? '✓ ' : '✕ '}${esc(t.message)}${t.at ? ` <span class="muted">(${fmtWhen(t.at)})</span>` : ''}</p>` : ''}
      <div class="kc-acts"><button class="btn sm" data-act="test-key" data-id="${k.id}">${S.busyKey === k.id ? 'Testing…' : 'Test key'}</button><button class="btn ghost sm" data-act="edit-key" data-id="${k.id}">Edit details</button><button class="btn ghost sm" data-act="replace-key" data-id="${k.id}">Replace value</button><button class="btn ghost sm" data-act="del-key" data-id="${k.id}">Remove</button></div>
    </div></article>`;
}
function accountsViewHTML() {
  if (!accounts().length) return onboardHTML();
  const a = acct(S.selAcct) || accounts()[0], ks = keysOwned(a.id), parent = a.parent ? acct(a.parent) : null;
  const w = ks.filter(isWrite).length, dead = ks.filter(k => !keyUsable(k)).length;
  const sorted = [...ks].sort((x, y) => (isWrite(y) - isWrite(x)) || x.label.localeCompare(y.label));
  const parentKeys = parent ? keysOwned(parent.id) : [];
  return `<div class="page"><h1>Accounts &amp; keys</h1><p class="lede">Each key belongs to one account. Key values are encrypted on this computer and can't be shown again after you save them.</p>
  <div class="acct-grid"><div class="acct-side"><button class="btn primary" data-act="add-acct">Add account</button>${accountTreeHTML(a.id)}</div><div>
    <div class="acct-head"><div><div class="eyebrow">${parent ? `Customer · under ${esc(parent.name)}` : accounts().some(c => c.parent === a.id) ? 'Reseller account' : 'Account'}</div><h2>${esc(a.name)}</h2><div class="acct-facts">${envPill(a.env)}<span class="mono">ID ${esc(a.id)}</span><span class="mono">${esc(a.baseUrl || (S.st.regions[a.region] || ''))}</span></div></div>
      <div class="inline" style="width:auto">${S.acct === a.id ? '<span class="pill st-ok">You are working here</span>' : `<button class="btn primary" data-act="use-acct" data-id="${a.id}">Work in this account</button>`}<button class="btn ghost sm" data-act="edit-acct" data-id="${a.id}">Edit</button><button class="btn ghost sm" data-act="del-acct" data-id="${a.id}">Remove</button></div></div>
    <div class="ksum"><span><b>${ks.length}</b> key${ks.length === 1 ? '' : 's'}</span><span class="ksum-w"><i></i><b>${w}</b> write</span><span class="ksum-r"><i></i><b>${ks.length - w}</b> read-only</span>${dead ? `<span class="st-bad"><b>${dead}</b> expired</span>` : ''}<span class="grow"></span><span class="klegend"><span class="kl-r">Green = read-only</span><span class="kl-w">Red = write</span></span></div>
    <div class="kcards">${sorted.map(keyCardHTML).join('') || `<div class="callout"><b>No keys saved for ${esc(a.name)} yet.</b><p>In the CMA go to Administration → API Management → API Keys → New. Pick View for a read-only key or Edit for a write key.</p></div>`}</div>
    ${parentKeys.length ? `<p class="tagline" style="margin-top:10px">Keys saved on ${esc(parent.name)} can also be used here (${parentKeys.map(k => esc(k.label)).join(', ')}).</p>` : ''}
    <div class="btn-row"><button class="btn" data-act="add-key" data-id="${a.id}">+ Add a key to ${esc(a.name)}</button></div>
    ${typeof cloudCredsHTML === 'function' ? cloudCredsHTML(a) : ''}
  </div></div></div>`;
}
function onboardHTML() {
  return `<div class="onboard"><h1>Welcome. Let's add your lab account.</h1><p>Everything stays on this computer. Keys are encrypted and can't be read back after you save them.</p>
  <ol><li>Find the account ID in the CMA address bar: <span class="mono">…/#/account/<b>12345</b>/…</span></li><li>In the CMA, create a key under Administration → API Management → API Keys. Make one <b>View</b> key (read) and one <b>Edit</b> key (write).</li><li>Add the account here, then add both keys and press Test key.</li></ol>
  <div class="btn-row"><button class="btn primary" data-act="add-acct">Add account</button><button class="btn ghost" data-act="view" data-v="setup">Check setup first</button></div></div>`;
}

/* ---------- modals ---------- */
function modalBox() { return document.querySelector('#modal .modal'); }
function openModal(html) { const w = $('modal'); modalBox().innerHTML = html; w.hidden = false; const f = w.querySelector('input:not([type=radio]):not([type=checkbox]):not([disabled]),select'); if (f) f.focus(); }
function closeModal() { $('modal').hidden = true; }
let M = {};
function ctxModal() {
  if (!M.acct) { M.acct = S.acct; M.key = S.key; }
  const list = accountGroupsHTML(a => { const ks = keysOwned(a.id); return `<button class="pick env-${a.env}${M.acct === a.id ? ' on' : ''}" data-act="m-acct" data-id="${a.id}"><span class="pick-bar"></span><span class="pick-main"><b>${esc(a.name)}</b><span class="mono muted">${esc(a.id)} · ${esc(a.region)}</span></span>${envPill(a.env)}${!ks.length ? '<span class="pill plain st-warn">No key</span>' : ks.some(k => keyStatus(k).c !== 'ok') ? '<span class="pill st-warn plain">Key alert</span>' : ''}</button>`; });
  const ks = keysForUse(M.acct), sel = acct(M.acct);
  const keysH = ks.length ? ks.map(k => { const dis = !keyUsable(k), st = keyStatus(k); return `<label class="keyopt k-${keyType(k)}${dis ? ' dis' : ''}${M.key === k.id ? ' on' : ''}"><input type="radio" name="mkey" value="${k.id}" data-act="m-key"${M.key === k.id ? ' checked' : ''}${dis ? ' disabled' : ''}>${keyBadge(k)}<span class="ko-main"><b>${esc(k.label)}</b><span class="mono muted">ends …${esc(k.last4)} · ${neverExp(k) ? 'never expires' : 'expires ' + fmtDate(k.exp)}${k.acct !== M.acct ? ' · parent account key' : ''}</span></span><span class="pill st-${st.c}">${dis ? 'Expired' : st.c === 'warn' ? expiryText(k) : 'Valid'}</span></label>`; }).join('') : '<p class="muted">No keys saved for this account yet. Add one under Accounts &amp; keys.</p>';
  const ok = ks.find(k => k.id === M.key && keyUsable(k));
  return `<div class="modal-h"><h2>Choose account and key</h2><button class="btn ghost sm" data-act="m-close">Close</button></div>
  <div class="modal-b"><p class="muted m0">A key belongs to one account. Only keys saved for the account you choose (or its reseller) can be picked.</p><div class="picklist">${list}</div><div><h3 class="sub">Keys for ${esc(sel.name)}</h3><div class="keylist">${keysH}</div></div></div>
  <div class="modal-f"><button class="btn ghost" data-act="m-close">Cancel</button><button class="btn primary" data-act="m-ctx-ok"${ok ? '' : ' disabled'}>Work in ${esc(sel.name)}</button></div>`;
}
function acctModal(a) {
  const parents = accounts().filter(x => !x.parent && (!a || x.id !== a.id));
  const regions = Object.keys(S.st.regions);
  return `<div class="modal-h"><h2>${a ? 'Edit account' : 'Add an account'}</h2><button class="btn ghost sm" data-act="m-close">Close</button></div>
  <div class="modal-b"><div class="form-grid">
    <div class="field"><label for="na_name">Account name</label><input id="na_name" type="text" value="${esc(a ? a.name : '')}" placeholder="e.g. My Lab"></div>
    <div class="field"><label for="na_id">Cato account ID</label><input id="na_id" type="text" class="mono" inputmode="numeric" value="${esc(a ? a.id : '')}"${a ? ' disabled' : ''} placeholder="e.g. 12345"><div class="hint">The number in the CMA address bar</div></div>
    <div class="field"><label for="na_env">Environment</label><select id="na_env">${['LAB', 'STAGING', 'PROD'].map(e => `<option value="${e}"${(a ? a.env : 'LAB') === e ? ' selected' : ''}>${ENV_LABEL[e]}</option>`).join('')}</select><div class="hint">Production asks you to type the account name before any apply.</div></div>
    <div class="field"><label for="na_region">API region</label><select id="na_region">${regions.map(r => `<option${(a ? a.region : 'Global') === r ? ' selected' : ''}>${r}</option>`).join('')}<option value="Custom"${a && a.region === 'Custom' ? ' selected' : ''}>Custom URL</option></select></div>
    <div class="field wide"><label for="na_url">Custom API URL (only if region is Custom)</label><input id="na_url" type="text" class="mono" value="${esc(a ? a.baseUrl : '')}" placeholder="https://api.<region>.catonetworks.com/api/v1/graphql2"></div>
    <div class="field"><label for="na_parent">Reseller (parent account)</label><select id="na_parent"><option value="">None</option>${parents.map(p => `<option value="${p.id}"${a && a.parent === p.id ? ' selected' : ''}>${esc(p.name)} (${p.id})</option>`).join('')}</select></div>
  </div><div id="m_err" class="err" role="alert"></div></div>
  <div class="modal-f"><button class="btn ghost" data-act="m-close">Cancel</button><button class="btn primary" data-act="m-save-acct" data-update="${a ? '1' : ''}">${a ? 'Save changes' : 'Save account'}</button></div>`;
}
function keyModal(acctId, replaceId) {
  const a = acct(acctId), rk = replaceId ? keyOf(replaceId) : null;
  return `<div class="modal-h"><h2>${rk ? `Replace the value of “${esc(rk.label)}”` : `Add a key to ${esc(a.name)}`}</h2><button class="btn ghost sm" data-act="m-close">Close</button></div>
  <div class="modal-b"><div class="form-grid">
    ${rk ? '' : `<div class="field"><label for="nk_label">Key name</label><input id="nk_label" type="text" placeholder="e.g. lab-read"></div>`}
    <div class="field${rk ? ' wide' : ''}"><label for="nk_secret">Key value</label><input id="nk_secret" type="password" autocomplete="off" spellcheck="false" placeholder="Paste from the CMA"><div class="hint">Encrypted on save. Never shown again; only the last 4 characters are kept visible.</div></div>
    ${rk ? '' : `<div class="field"><label for="nk_perm">Permission set in the CMA</label><select id="nk_perm"><option value="View">View (read only)</option><option value="Edit">Edit (read + write)</option></select></div>`}
    <div class="field"><label for="nk_exp">Expires</label><input id="nk_exp" type="date" value="${rk && rk.exp ? rk.exp : ''}"${rk && !rk.exp ? ' disabled' : ''}><label class="switch nev"><input type="checkbox" id="nk_never" data-never${!rk || !rk.exp ? ' checked' : ''}><span>Never expires</span></label></div>
    ${rk ? '' : `<div class="field"><label for="nk_ip">IP allowlist (as set in the CMA)</label><input id="nk_ip" type="text" class="mono" placeholder="Any, or e.g. 203.0.113.10/32"><div class="hint">For your reference. Setup → “Check my public IP” shows the address to allow.</div></div>`}
  </div><div id="m_err" class="err" role="alert"></div></div>
  <div class="modal-f"><button class="btn ghost" data-act="m-close">Cancel</button><button class="btn primary" data-act="m-save-key" data-acct="${a.id}" data-replace="${replaceId || ''}">${rk ? 'Replace value' : 'Save key'}</button><button class="btn" data-act="m-save-key" data-acct="${a.id}" data-replace="${replaceId || ''}" data-test="1">Save and test</button></div>`;
}
// Name, permission (read/write), expiry and IP note of a saved key. The value itself is changed with Replace value.
function keyEditModal(k) {
  return `<div class="modal-h"><h2>Edit “${esc(k.label)}”</h2><button class="btn ghost sm" data-act="m-close">Close</button></div>
  <div class="modal-b"><div class="form-grid">
    <div class="field"><label for="ek_label">Key name</label><input id="ek_label" type="text" value="${esc(k.label)}"></div>
    <div class="field"><label for="ek_perm">Permission set in the CMA</label><select id="ek_perm"><option value="View"${k.perm !== 'Edit' ? ' selected' : ''}>View (read only)</option><option value="Edit"${k.perm === 'Edit' ? ' selected' : ''}>Edit (read + write)</option></select><div class="hint">Match what the key is in the CMA. Changing it here doesn't change the key in Cato: it tells the console whether to use it for Write.</div></div>
    <div class="field"><label for="nk_exp">Expires</label><input id="nk_exp" type="date" value="${k.exp || ''}"${!k.exp ? ' disabled' : ''}><label class="switch nev"><input type="checkbox" id="nk_never" data-never${!k.exp ? ' checked' : ''}><span>Never expires</span></label></div>
    <div class="field"><label for="ek_ip">IP allowlist (as set in the CMA)</label><input id="ek_ip" type="text" class="mono" value="${esc(k.ip || '')}" placeholder="Any, or e.g. 203.0.113.10/32"></div>
  </div><p class="tagline">The key value stays as it is. To paste a new value, use Replace value.</p><div id="m_err" class="err" role="alert"></div></div>
  <div class="modal-f"><button class="btn ghost" data-act="m-close">Cancel</button><button class="btn primary" data-act="m-edit-key" data-id="${k.id}">Save changes</button></div>`;
}
function confirmModal(title, text, act, attrs, danger, label) {
  return `<div class="modal-h"><h2>${title}</h2><button class="btn ghost sm" data-act="m-close">Close</button></div><div class="modal-b"><p class="m0">${text}</p></div><div class="modal-f"><button class="btn ghost" data-act="m-close">Cancel</button><button class="btn ${danger ? 'danger' : 'primary'}" data-act="${act}" ${attrs || ''}>${label || (danger ? 'Remove' : 'Confirm')}</button></div>`;
}

/* ---------- read: catalog + forms ---------- */
const GROUPS = { xdr: 'XDR', rbac: 'RBAC', ztnaAppConnector: 'ZTNA app connector', aiSecurity: 'AI security', popLocations: 'PoP locations', networkConfig: 'Network config', businessPlatform: 'Business platform', enterpriseDirectory: 'Enterprise directory', customAppData: 'Custom apps', socketPortMetrics: 'Socket port metrics', socketPortMetricsTimeSeries: 'Socket port metrics', appStats: 'App stats', appStatsTimeSeries: 'App stats', eventsTimeSeries: 'Events', eventsFeed: 'Events', auditFeed: 'Audit', accountMetrics: 'Account', accountSnapshot: 'Account', accountRoles: 'Account', accountBySubdomain: 'Account', accountManagement: 'Account', subDomains: 'Account', connectivitySnapshots: 'Connectivity', hardwareManagement: 'Hardware' };
function opInfo(o) {
  const id = o.p.replace(/^query\./, ''), parts = id.split('.');
  const name = parts.length === 1 ? humanize(parts[0]) : parts[0] === 'policy' ? humanize(parts[1]) + ' · ' + humanize(parts.slice(2).join(' ')) : parts.slice(1).map(humanize).join(' · ');
  return { id, name, group: GROUPS[parts[0]] || humanize(parts[0]), common: COMMON.includes(o.p) };
}
const isAcctArg = n => /^account(ID|Id|IDs|Ids)$/.test(n);
// Read forms come from the query's GraphQL input types (catalog/inputs.json): nested inputs
// become groups, lists of inputs become rows, enums dropdowns, site/user references pickers.
function readFields(o) {
  return CTFC_FIELDS.buildFields({ E: S.enums, G: S.geo, lookup: readLookup }, o.p, CTFC_FIELDS.readBlock(o, S.inputs || { types: {}, enums: {} }, isAcctArg), S.values);
}
function readLookup(kind, id, parentType, parentId) {
  if (kind !== 'entity') return lookupFor(kind, id);
  const pid = parentId || '*';
  if (!S.lookups[id + '|' + pid] && S.acct && keyUsable(keyOf(S.key))) ensureLookup(id, parentId ? parentType : null, pid);
  return S.lookups[id + '|' + pid];
}
// Every field of a list, including the fields inside each row of a row list.
function allFields(list) { const out = []; for (const f of list) { out.push(f); if (f.type === 'rows') for (let i = 0; i < f.count; i++) out.push(...allFields(f.rowFields(i))); } return out; }
// Searchable pickers for country, state and time zone. Countries can be starred; starred ones
// stay at the top. The United States starts starred and can be unstarred like any other.
const DEFAULT_FAVS = ['US'];
const PICKER_SRC = new Set(['country', 'state', 'timezone']);
function favCountries() { const s = S.st && S.st.settings; return s && Array.isArray(s.favCountries) ? s.favCountries : DEFAULT_FAVS; }
function pickerListHTML(f, q, form) {
  form = form || formOf('single');
  const val = form.values[f.k] || '', ql = (q || '').trim().toLowerCase(), star = f.src === 'country', favs = star ? favCountries() : [];
  const match = o => !ql || o.l.toLowerCase().includes(ql) || o.v.toLowerCase().includes(ql);
  const row = o => `<div class="pk-row${o.v === val ? ' on' : ''}" role="option" aria-selected="${o.v === val}">${star ? `
      <button type="button" class="pk-star${favs.includes(o.v) ? ' on' : ''}" data-act="pick-fav" data-v="${esc(o.v)}" title="${favs.includes(o.v) ? 'Remove from favourites' : 'Add to favourites'}" aria-label="${favs.includes(o.v) ? 'Remove' : 'Add'} ${esc(o.l)} ${favs.includes(o.v) ? 'from' : 'to'} favourites">${favs.includes(o.v) ? '★' : '☆'}</button>` : ''}
      <button type="button" class="pk-name" data-act="pick-set" data-form="${esc(form.id)}" data-k="${esc(f.k)}" data-v="${esc(o.v)}">${esc(o.l)}</button></div>`;
  const hits = f.opts.filter(match);
  if (!hits.length) return `<div class="pk-empty">Nothing matches “${esc(q)}”.</div>`;
  if (!star) return hits.map(row).join('');
  const fav = hits.filter(o => favs.includes(o.v)).sort((a, b) => a.l.localeCompare(b.l)), rest = hits.filter(o => !favs.includes(o.v));
  return (fav.length ? `<div class="pk-h">Favourites</div>${fav.map(row).join('')}` : '') + (rest.length ? `<div class="pk-h">${fav.length ? 'All countries' : 'Countries'}</div>${rest.map(row).join('')}` : '');
}
function pickerHTML(f, id, form) {
  form = form || formOf('single');
  const what = { country: 'a country', state: 'a state', timezone: 'a time zone' }[f.src];
  if (f.needCountry) return `<button type="button" id="${id}" class="pk-btn empty" disabled>Pick the country first</button>`;
  if (f.loading) return `<button type="button" id="${id}" class="pk-btn empty" disabled>Loading from Cato…</button>`;
  const val = form.values[f.k] || '', cur = f.opts.find(o => o.v === val), pk = form.id + '|' + f.k, open = S.picker === pk;
  const label = cur ? cur.l : val ? `${val} (not in the list)` : f.req || f.reqInGroup ? `Choose ${what}…` : '(not set)';
  return `<div class="picker${open ? ' open' : ''}">
    <button type="button" id="${id}" class="pk-btn${cur || val ? '' : ' empty'}" data-act="pick-open" data-k="${esc(pk)}" aria-haspopup="listbox" aria-expanded="${open}">${esc(label)}</button>
    ${open ? `<div class="pk-pop"><input type="text" class="pk-q" data-pickq="${esc(pk)}" placeholder="Search ${f.opts.length} ${f.src === 'timezone' ? 'time zones' : f.src === 'state' ? 'states' : 'countries'}" value="${esc(S.pickerQ || '')}" autocomplete="off" spellcheck="false">
      <div class="pk-list" id="pk-list" role="listbox">${pickerListHTML(f, S.pickerQ, form)}</div>
      ${f.src === 'country' ? '<div class="pk-foot">Click ☆ to keep a country at the top. Click ★ again to remove it.</div>' : val && !f.req && !f.reqInGroup ? `<div class="pk-foot"><button type="button" class="linkbtn" data-act="pick-set" data-form="${esc(form.id)}" data-k="${esc(f.k)}" data-v="">Clear</button></div>` : ''}</div>` : ''}
  </div>`;
}
function setChoice(form, k, v) {
  const V = form.values;
  form.other[k] = false; V[k] = v;
  if (form.errs) delete form.errs[k];
  if (form.onChange) form.onChange(k);
  if (k === 'connection_type') {
    // Ports differ per model: keep the port only if the new model has it, else use its default.
    const p = CTFC_FIELDS.portsFor(v), cur = V['native_range.interface_index'];
    if (p && (!cur || !p.ports.includes(cur))) V['native_range.interface_index'] = p.def;
    return true;
  }
  if (/(^|\.)country_code$/.test(k) && S.geo) {
    const tz = k.replace(/country_code$/, 'timezone'), zs = S.geo.zones[v] || [];
    if (zs.length === 1) V[tz] = zs[0]; else if (V[tz] && !zs.includes(V[tz])) V[tz] = '';
    V[k.replace(/country_code$/, 'state_code')] = '';
    if (v) ensureLookup('countryState', 'country', v);
    return true;
  }
  // Other fields depend on these: the range type decides which settings apply, the site lists its LAN interfaces.
  if (/(^|\.)(range_type|site_id)$/.test(k)) return true;
  return false;
}
function pickerField(pk) { const i = pk.indexOf('|'), form = formOf(pk.slice(0, i)), k = pk.slice(i + 1); return form ? { form, f: allFields(formFields(form)).find(f => f.k === k) } : {}; }

function fieldId(f, scope, form) { return form && form.id !== 'single' ? `f_${form.id}_${f.k}` : `f_${scope}_${f.k}`; }
function fieldControl(f, v, scope, form) {
  const id = fieldId(f, scope, form), base = `data-field="${esc(f.k)}" data-scope="${scope}"${form ? ` data-form="${esc(form.id)}"` : ''}`;
  if (scope === 'write' && f.links && f.links.length) {
    const isLink = typeof v === 'string' && v.startsWith('@link:');
    return `<select id="${id}_link" ${base} data-linksel><option value=""${isLink ? '' : ' selected'}>Enter a value</option>${f.links.map(l => `<option value="${esc(l.v)}"${l.v === v ? ' selected' : ''}>${esc(l.l)}</option>`).join('')}</select>` + (isLink ? '' : `<div class="linkval">${fieldControl({ ...f, links: null }, v, scope, form)}</div>`);
  }
  if (f.type === 'choice' && PICKER_SRC.has(f.src) && form) return pickerHTML(f, id, form);
  if (f.type === 'choice') {
    const other0 = form ? !!form.other[f.k] : false;
    const val = v ?? '', known = f.opts.some(o => o.v === val), other = !f.strict && (other0 || (val !== '' && !known));
    const portDef = f.src === 'port' ? f.opts.find(o => /default/.test(o.l)) : null;
    const first = portDef && !f.req ? `Not set (Cato uses ${portDef.v})` : f.src === 'timezone' && !f.country ? 'Choose… (pick the country first to shorten this list)' : f.req || f.reqInGroup ? 'Choose…' : '(not set)';
    if (f.loading) return `<select id="${id}" disabled><option>Loading from Cato…</option></select>`;
    if (f.needFirst) return `<select id="${id}" disabled><option>Pick ${esc(f.needFirst)} first</option></select>`;
    let h = `<select id="${id}" ${base} data-choice><option value=""${val === '' && !other ? ' selected' : ''}>${esc(first)}</option>`;
    if (f.strict && val && !known) h += `<option value="${esc(val)}" selected>${esc(val)} (not in the list)</option>`;
    h += f.opts.map(o => `<option value="${esc(o.v)}"${o.v === val && !other ? ' selected' : ''}>${esc(o.l)}</option>`).join('');
    if (!f.strict) h += `<option value="__other__"${other ? ' selected' : ''}>Other (type a value)</option>`;
    h += '</select>';
    if (other) h += `<input id="${id}_other" ${base} type="text" class="mono" value="${esc(val)}" placeholder="Type the exact value" autocomplete="off" spellcheck="false">`;
    return h;
  }
  if (f.type === 'select') return `<select id="${id}" ${base}>${f.opts.map(x => `<option value="${esc(x)}"${x === (v ?? f.opts[0]) ? ' selected' : ''}>${x === '' ? '(not set)' : esc(x)}</option>`).join('')}</select>`;
  if (f.type === 'bool') return `<select id="${id}" ${base}><option value=""${v === '' || v == null ? ' selected' : ''}>(not set)</option><option value="true"${v === 'true' ? ' selected' : ''}>true</option><option value="false"${v === 'false' ? ' selected' : ''}>false</option></select>`;
  if (f.type === 'json') return `<textarea id="${id}" ${base} class="json" rows="${v ? Math.min(14, String(v).split('\n').length + 1) : 4}" spellcheck="false" placeholder="${esc(f.ph || '')}">${esc(v ?? '')}</textarea>`;
  if (f.type === 'lines') return `<textarea id="${id}" ${base} rows="3" spellcheck="false" placeholder="${f.map ? 'One key=value per line' : 'One value per line'}">${esc(v ?? '')}</textarea>`;
  if (f.type === 'multi') {
    const on = new Set(String(v ?? '').split(/\r?\n|,/).map(x => x.trim()).filter(Boolean)), mk = `${form ? form.id : scope}|${f.k}`;
    return `<div class="multi" id="${id}" role="group">${f.opts.map((o, i) => `<label class="mchk"><input type="checkbox" data-multi="${esc(mk)}" value="${esc(o)}"${on.has(o) ? ' checked' : ''}> ${esc(o)}</label>`).join('')}</div>`;
  }
  return `<input id="${id}" ${base} type="${f.type === 'number' ? 'number' : 'text'}" value="${esc(v ?? '')}" placeholder="${esc(f.ph || '')}" autocomplete="off" spellcheck="false"${f.list ? ` list="${f.list}"` : ''}${f.mono ? ' class="mono"' : ''}>`;
}
function rowsHTML(f, scope, err, form) {
  const errs = (form && form.errs) || {}, fid = form ? form.id : scope, cards = [];
  for (let i = 0; i < f.count; i++) cards.push(`<div class="rowcard"><div class="rowcard-h"><b>${esc(f.item)} ${i + 1}</b><button type="button" class="btn ghost sm" data-act="row-del" data-form="${esc(fid)}" data-k="${esc(f.k)}" data-i="${i}">Remove</button></div><div class="form-grid">${groupedFieldsHTML(f.rowFields(i), errs, form, scope)}</div></div>`);
  const desc = f.help ? String(f.help).replace(/\s+/g, ' ').slice(0, 260) : '';
  const reqTag = f.req ? '<span class="req">Required</span>' : f.reqInGroup && f.group ? '<span class="req soft">Required with this group</span>' : '';
  return `<div class="field wide rows${err ? ' has-err' : ''}"><label>${esc(f.label)}${reqTag}</label>${err ? `<div class="err">${esc(err)}</div>` : desc ? `<div class="hint">${esc(desc)}</div>` : ''}
    ${cards.join('')}<button type="button" class="btn sm row-add" data-act="row-add" data-form="${esc(fid)}" data-k="${esc(f.k)}">+ Add ${esc(f.item.replace(/^[A-Z](?=[a-z])/, c => c.toLowerCase()))}</button></div>`;
}
function fieldHTML(f, v, scope, err, form) {
  if (f.type === 'rows') return rowsHTML(f, scope, err, form);
  const wide = f.type === 'json' || f.type === 'lines' || f.type === 'multi' || f.wide ? ' wide' : '';
  const desc = f.help ? String(f.help).replace(/\s+/g, ' ').slice(0, 260) : '';
  const help0 = f.entry ? f.entry + (desc && !/^(site |network range |)?(name|description|id)$/i.test(desc) ? ' ' + desc : '') : desc, help = f.whenNote ? f.whenNote + '. ' + help0 : help0;
  const reqTag = (f.pre ? '<span class="pre-tag" title="Prefilled by the template. You can still change it.">Prefilled</span>' : '') + (f.req ? '<span class="req">Required</span>' : f.reqInGroup && f.group ? '<span class="req soft">Required with this group</span>' : '');
  return `<div class="field${wide}${err ? ' has-err' : ''}${f.pre ? ' is-pre' : ''}"><label for="${esc(fieldId(f, scope, form))}${f.links && f.links.length ? '_link' : ''}">${esc(f.label)}${f.unit ? ` <span class="unit">(${esc(f.unit)})</span>` : ''}${reqTag}</label>${fieldControl(f, v, scope, form)}${err ? `<div class="err">${esc(err)}</div>` : help ? `<div class="hint">${esc(help)}</div>` : ''}</div>`;
}
function readVars(o, get) {
  const fl = readFields(o);
  const { vals, errs } = CTFC_FIELDS.assemble(fl, f => { const v = get(f.k); return v === undefined ? f.def : v; });
  // A value typed into a CSV for a dropdown must be one of its options.
  for (const f of allFields(fl)) { const v = get(f.k); if (f.type === 'choice' && f.strict && v && f.opts.length && !f.opts.some(x => x.v === v)) errs[f.k] = `Use one of: ${f.opts.slice(0, 8).map(x => x.v).join(', ')}${f.opts.length > 8 ? '…' : ''}`; }
  return { vars: vals, errs };
}
const curOp = () => S.catalog && S.catalog.ops.find(o => o.p === S.readOp);
function catalogHTML() {
  const q = S.search.trim().toLowerCase();
  const items = S.catalog.ops.map(o => ({ o, ...opInfo(o) })).filter(x => !q || (x.name + ' ' + x.o.p + ' ' + x.group).toLowerCase().includes(q));
  if (!items.length) return `<p class="muted">Nothing matches “${esc(S.search)}”.</p>`;
  const groups = {};
  items.forEach(x => { const g = x.common ? 'Common' : x.group; (groups[g] = groups[g] || []).push(x); });
  const order = Object.keys(groups).sort((a, b) => a === 'Common' ? -1 : b === 'Common' ? 1 : a.localeCompare(b));
  if (groups.Common) groups.Common.sort((a, b) => COMMON.indexOf(a.o.p) - COMMON.indexOf(b.o.p));
  return (q ? `<p class="cat-count">${items.length} match${items.length === 1 ? '' : 'es'}</p>` : '') + order.map(g => {
    const its = groups[g], open = q || (S.openCats[g] ?? its.some(x => x.o.p === S.readOp));
    return `<div class="cat-group"><button class="cat-toggle" data-act="cat-toggle" data-v="${esc(g)}" aria-expanded="${!!open}"><span>${esc(g)}</span><span class="n">${its.length}</span></button>${open ? its.map(x => `<button class="cat-item" data-act="read-op" data-id="${x.o.p}" aria-current="${S.readOp === x.o.p}" title="${esc(x.name)}"><span class="cat-name">${esc(x.name)}</span><span class="cat-op">${esc(x.id)}</span></button>`).join('') : ''}</div>`;
  }).join('');
}

/* ---------- read: CSV ---------- */
function parseCSV(t) {
  const rows = []; let row = [], cur = '', q = false;
  for (let i = 0; i < t.length; i++) {
    const ch = t[i];
    if (q) { if (ch === '"') { if (t[i + 1] === '"') { cur += '"'; i++; } else q = false; } else cur += ch; }
    else if (ch === '"') q = true; else if (ch === ',') { row.push(cur); cur = ''; }
    else if (ch === '\n' || ch === '\r') { if (ch === '\r' && t[i + 1] === '\n') i++; row.push(cur); rows.push(row); row = []; cur = ''; }
    else cur += ch;
  }
  if (cur !== '' || row.length) { row.push(cur); rows.push(row); }
  return rows.filter(r => r.some(c => c.trim() !== ''));
}
const csvEsc = v => { v = String(v ?? ''); return /[",\n]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v; };
// Read CSV columns: one per top-level option; a list option is one column holding JSON.
function readCsvColumns(o) {
  const cols = readFields(o).map(f => ({ c: f.k, label: f.label + (f.type === 'rows' ? ' (list, as JSON)' : ''), req: !!f.req, f, group: f.req ? 'Required' : f.group || 'Options' }));
  const rank = x => x.req ? 0 : x.group === 'Options' ? 1 : 2;
  return cols.map((x, i) => [x, i]).sort((a, b) => rank(a[0]) - rank(b[0]) || a[1] - b[1]).map(([x]) => x);
}
function readCsvExample(f) {
    const v = S.values[f.k]; if (v !== undefined && v !== '') return v;
    if (f.type === 'rows') { const r = CTFC_FIELDS.assemble([f], g => S.values[g.k] === undefined ? g.def : S.values[g.k]); const arr = r.vals[f.rel[0]]; return arr ? JSON.stringify(arr) : f.req ? '[]' : ''; }
    if (f.src === 'ref') return '';
    if (f.type === 'choice') return f.def || (f.req && f.opts[0] ? f.opts[0].v : '');
    if (f.type === 'json') return f.req ? (f.ph || '') : '';
    return f.def || f.ph || '';
}
function genReadCSV(o) {
  const fs_ = csvChosen('r:' + o.p, readCsvColumns(o)).map(x => x.f);
  if (!fs_.length) return 'run\n1\n2\n';
  const ex = f => {
    const v = S.values[f.k]; if (v !== undefined && v !== '') return v;
    if (f.type === 'rows') { const r = CTFC_FIELDS.assemble([f], g => S.values[g.k] === undefined ? g.def : S.values[g.k]); const arr = r.vals[f.rel[0]]; return arr ? JSON.stringify(arr) : f.req ? '[]' : ''; }
    if (f.type === 'choice') return f.def || (f.req && f.opts[0] ? f.opts[0].v : '');
    if (f.type === 'json') return f.req ? (f.ph || '') : '';
    return f.def || f.ph || '';
  };
  return [fs_.map(f => f.k).join(','), fs_.map(f => csvEsc(ex(f))).join(','), fs_.map(f => csvEsc(ex(f))).join(',')].join('\n');
}
function csvCheck(o) {
  const raw = parseCSV(S.csvText || '');
  if (!raw.length) return { empty: true, rows: [], ready: [], bad: [] };
  const head = raw[0].map(h => h.trim()), fs_ = readFields(o);
  const missing = fs_.filter(f => f.req && !head.includes(f.k)).map(f => f.k);
  const rows = raw.slice(1).map((r, i) => { const obj = {}; head.forEach((h, j) => obj[h] = (r[j] ?? '').trim()); const { vars, errs } = readVars(o, k => obj[k]); return { n: i + 2, obj, vars, errors: Object.entries(errs).map(([k, m]) => `${k}: ${m}`) }; });
  return { head, missing, rows, ready: missing.length ? [] : rows.filter(r => !r.errors.length), bad: rows.filter(r => r.errors.length) };
}
function csvPanelHTML(o) {
  const c = csvCheck(o), has = !c.empty, fs_ = readFields(o);
  return `<div class="csvbox ${has ? 'has' : 'need'}" id="csvbox" data-dropzone>
    ${has ? '' : '<div class="csv-need" role="alert"><b>CSV required to continue.</b> Pick the columns you want, generate the CSV, fill in one row per query run, then upload it.</div>'}
    <div class="csv-btns"><button class="btn primary" data-act="csv-gen">⬇ Generate CSV</button><button class="btn" data-act="xlsx-gen" data-kind="r" title="An Excel file with a dropdown in every column that has a fixed list, and a Help sheet">⬇ Excel with dropdowns</button><label class="btn" for="csvFile">⬆ Upload CSV or Excel<input type="file" id="csvFile" accept="${UPLOAD_ACCEPT}" data-csvfile hidden></label><span class="csv-file">${has ? esc(S.csvName || 'pasted.csv') : 'No file yet'}</span>${has ? '<button class="btn ghost sm" data-act="csv-clear">Remove</button>' : ''}</div>
    <div class="csv-cols">${fs_.length ? (() => { const cols = readCsvColumns(o); (S.csvPickCols = S.csvPickCols || {})['r:' + o.p] = cols; return csvPickerHTML('r:' + o.p, cols); })() : '<span class="csv-cols-h">Columns</span><span class="muted">No columns. Each row just repeats the query.</span>'}<span class="tagline">Your column choice is remembered for this query. Each row is one run.</span></div>
    <details><summary>Paste or edit the CSV text</summary><textarea data-csvtext rows="6" spellcheck="false" aria-label="CSV text">${esc(S.csvText)}</textarea></details>
    <div id="csvResult">${csvResultHTML(o, c)}</div></div>`;
}
function csvResultHTML(o, c) {
  c = c || csvCheck(o);
  if (c.empty) return '';
  if (c.missing.length) return `<div class="callout bad"><b>Missing required columns: ${c.missing.map(esc).join(', ')}</b><p>Use Generate CSV to get the right header row.</p></div>`;
  const cols = c.head;
  return `<div class="csv-sum"><span class="pill plain">${c.rows.length} rows</span><span class="pill st-ok">${c.ready.length} ready</span>${c.bad.length ? `<span class="pill st-bad">${c.bad.length} need fixing</span><span class="muted csv-note">Rows with errors are skipped.</span>` : ''}</div>
  <div class="tbl-wrap csv-tbl"><table class="tbl"><thead><tr><th>Line</th><th>Check</th>${cols.map(k => `<th>${esc(k)}</th>`).join('')}</tr></thead><tbody>${c.rows.map(r => `<tr class="${r.errors.length ? 'bad' : ''}"><td class="mono">${r.n}</td><td>${r.errors.length ? `<div class="rowerr">${r.errors.map(esc).join('<br>')}</div>` : '<span class="st-ok">Ready</span>'}</td>${cols.map(k => `<td>${esc(r.obj[k])}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`;
}

/* ---------- read: results ---------- */
function bestArray(data) {
  let best = null;
  (function walk(v, depth, path) {
    if (depth > 8 || v == null) return;
    if (Array.isArray(v)) {
      if (v.length && v.every(x => x && typeof x === 'object' && !Array.isArray(x)) && (!best || v.length > best.arr.length)) best = { arr: v, path };
      v.slice(0, 3).forEach((x, i) => walk(x, depth + 1, path + '[' + i + ']'));
    } else if (typeof v === 'object') Object.entries(v).forEach(([k, x]) => walk(x, depth + 1, path ? path + '.' + k : k));
  })(data, 0, '');
  return best;
}
function flatten(o, prefix, out, depth) {
  out = out || {};
  for (const [k, v] of Object.entries(o || {})) {
    const key = prefix ? prefix + '.' + k : k;
    if (v && typeof v === 'object' && !Array.isArray(v) && depth < 2) flatten(v, key, out, depth + 1);
    else out[key] = Array.isArray(v) ? (v.every(x => typeof x !== 'object') ? v.join(', ') : JSON.stringify(v)) : v && typeof v === 'object' ? JSON.stringify(v) : v;
  }
  return out;
}
function resultRows() {
  if (!S.out || !S.out.runs) return [];
  let rows = [];
  for (const r of S.out.runs) {
    if (!r.data) continue;
    const b = bestArray(r.data);
    const list = b ? b.arr.map(x => flatten(x, '', {}, 0)) : [flatten(r.data, '', {}, 0)];
    rows = rows.concat(S.out.runs.length > 1 ? list.map(x => ({ 'CSV line': r.line, ...x })) : list);
  }
  return rows;
}
function tableHTML(rows) {
  if (!rows.length) return '<div class="empty">The query ran but returned no rows.</div>';
  const cols = [...new Set(rows.slice(0, 80).flatMap(r => Object.keys(r)))].slice(0, 40);
  return `<div class="tbl-wrap"><table class="tbl"><thead><tr>${cols.map(c => `<th>${esc(c)}</th>`).join('')}</tr></thead><tbody>${rows.slice(0, 500).map(r => `<tr>${cols.map(c => `<td title="${esc(r[c])}">${esc(String(r[c] ?? '').slice(0, 120))}</td>`).join('')}</tr>`).join('')}</tbody></table></div>${rows.length > 500 ? `<p class="tagline">Showing 500 of ${rows.length} rows. Download CSV for all of them.</p>` : ''}`;
}
// Tab-separated: pastes into Excel or Google Sheets as columns. Every row and column, not just the ones on screen.
function toTSV(rows) { if (!rows.length) return ''; const cols = [...new Set(rows.flatMap(r => Object.keys(r)))], cell = v => String(v ?? '').replace(/[\t\r\n]+/g, ' '); return [cols.join('\t'), ...rows.map(r => cols.map(c => cell(r[c])).join('\t'))].join('\n'); }
function toCSV(rows) { if (!rows.length) return ''; const cols = [...new Set(rows.flatMap(r => Object.keys(r)))]; return [cols.join(','), ...rows.map(r => cols.map(c => csvEsc(r[c])).join(','))].join('\n'); }
// Results / plan pane can be enlarged: 'big' = 92% of the window, 'full' = browser full screen.
// Full screen is requested on the whole page (not the pane), so re-renders don't drop out of it.
const MAX_ICON = '<svg viewBox="0 0 16 16" width="13" height="13" aria-hidden="true"><path d="M2 6V2h4M10 2h4v4M14 10v4h-4M6 14H2v-4" fill="none" stroke="currentColor" stroke-width="1.6"/></svg>';
function outMaxBtnsHTML() {
  if (!S.outMax) return `<button class="btn ghost sm out-max" data-act="out-max" data-v="big" title="Show this larger">${MAX_ICON} Expand</button>`;
  return (S.outMax === 'big' ? `<button class="btn ghost sm out-max" data-act="out-max" data-v="full" title="Fill the whole screen">${MAX_ICON} Full screen</button>` : `<button class="btn ghost sm out-max" data-act="out-max" data-v="big" title="Leave full screen">Exit full screen</button>`) +
    `<button class="btn ghost sm" data-act="out-max" data-v="" title="Back to normal size (Esc)">Close</button>`;
}
function outPaneClass() { return S.outMax ? ` maxed${S.outMax === 'full' ? ' full' : ''} ${S.mode === 'write' ? 'is-write' : 'is-read'}` : ''; }
// The enlarged pane hides the top bar, so it repeats the mode and account.
function outCtxHTML() { if (!S.outMax) return ''; const a = acct(S.acct); return `<span class="out-ctx ${S.mode === 'write' ? 'is-write' : 'is-read'}">${S.mode === 'write' ? 'Write' : 'Read'}${a ? ` · ${esc(a.name)} · ${esc(a.id)}` : ''}</span>`; }
function outBackdropHTML() { return S.outMax ? '<div class="out-backdrop" data-act="out-max" data-v=""></div>' : ''; }
function readOutputHTML() {
  const o = curOp(); if (!o) return '';
  const c = S.input === 'csv' ? csvCheck(o) : null;
  const needCsv = S.input === 'csv' && (!c || c.empty || c.missing.length || !c.ready.length);
  const errs = S.out && S.out.runs ? S.out.runs.filter(r => r.errors) : [];
  const rows = resultRows();
  const tabs = [['table', 'Results'], ['json', 'Raw JSON'], ['request', 'Request']];
  let body;
  if (S.busy) body = `<div class="spin">${esc(S.busy)}</div>`;
  else if (!S.out) body = '<div class="empty">Results show up here. Read queries never change the account.</div>';
  else if (S.outTab === 'json') body = `<div class="code-wrap"><button class="btn ghost sm copy" data-act="copy-json">Copy</button><pre class="code">${esc(JSON.stringify(S.out.runs.length === 1 ? (S.out.runs[0].data ?? S.out.runs[0].errors) : S.out.runs.map(r => ({ line: r.line, data: r.data, errors: r.errors })), null, 2))}</pre></div>`;
  else if (S.outTab === 'request') body = `<div class="code-wrap"><button class="btn ghost sm copy" data-act="copy-req">Copy</button><pre class="code">${esc(requestText())}</pre></div>`;
  else body = (errs.length ? `<div class="errbox">${errs.slice(0, 5).map(r => (S.out.runs.length > 1 ? `Line ${r.line}: ` : '') + (r.errors || []).map(e => e.message).join('; ')).map(esc).join('\n')}</div>` : '') + (rows.length || !errs.length ? tableHTML(rows) : '');
  const meta = S.out && !S.busy ? `${S.out.runs.length > 1 ? S.out.runs.length + ' runs · ' : ''}${rows.length} rows · ${S.out.ms} ms${errs.length ? ` · <span class="st-bad">${errs.length} failed</span>` : ''}` : '';
  return `<div class="out-head"><div class="out-title">${outCtxHTML()}<b>Results</b><span class="out-meta">${meta}</span></div><div class="out-acts">${outMaxBtnsHTML()}${S.out && !S.busy ? `<button class="btn ghost sm" data-act="copy-out" title="Copy everything in this tab${S.outTab === 'table' ? ', as columns you can paste into Excel' : ''}">Copy all</button>` : ''}${rows.length ? '<button class="btn ghost sm" data-act="dl-csv">Download CSV</button><button class="btn ghost sm" data-act="dl-json">Download JSON</button>' : ''}<button class="btn primary" data-act="run-read"${S.busy || needCsv || !keyUsable(keyOf(S.key)) ? ' disabled' : ''}>${S.input === 'csv' && c && c.ready.length ? `Run ${c.ready.length} queries` : 'Run query'}</button></div></div>
  ${needCsv ? '<div class="csv-gate" role="alert"><b>CSV is required to continue.</b> Generate the CSV, fill it in and upload it.</div>' : ''}
  ${!keyUsable(keyOf(S.key)) ? '<div class="csv-gate"><b>No working key for this account.</b> Add or pick one first.</div>' : ''}
  <div class="tabs sm" role="tablist">${tabs.map(([k, l]) => `<button role="tab" class="tab" data-act="out-tab" data-v="${k}" aria-selected="${S.outTab === k}">${l}</button>`).join('')}</div><div style="height:12px"></div>${body}`;
}
function requestText() {
  const o = curOp(), a = acct(S.acct), sent = S.out && S.out.runs && S.out.runs[0] && S.out.runs[0].sent;
  const vars = sent ? sent.variables : readVars(o, k => S.values[k]).vars;
  return `# POST ${a ? (a.baseUrl || S.st.regions[a.region] || '') : ''}\n# Header x-api-key: (your key, added by the local server)\n# The account ID is always set to the account you picked.\n\n${o.q}\n\n# variables\n${JSON.stringify(vars, null, 2)}`;
}
function readViewHTML() {
  const o = curOp(), info = opInfo(o), errs = S.readErrs || {};
  return `<div class="run">
    <section class="pane cat" aria-label="Catalog">${catTogHTML('query list')}<div class="pane-h"><h2>Read queries</h2><span class="count">${S.catalog.ops.length}</span></div><p class="src">Every query in the Cato API schema</p><input class="search" data-search placeholder="Search queries…" value="${esc(S.search)}" aria-label="Search queries"><div id="catalog">${catalogHTML()}</div></section>
    <section class="pane form" aria-label="Options"><div class="pane-h"><div><div class="eyebrow">${esc(info.group)}${info.common ? ' · common' : ''}</div><h2>${esc(info.name)}</h2></div></div><p class="desc">${esc(o.d || 'Runs ' + o.p + ' against the account you picked.')}</p>
      <p class="apiline"><span class="tag">API</span><code>${esc(o.p)}</code><a href="https://api.catonetworks.com/documentation/#query-${esc(o.p)}" target="_blank" rel="noopener">Cato docs ↗</a></p>
      <div class="form-tools"><div class="inmode" role="group" aria-label="How values are entered"><span class="inmode-l">Values from</span><button data-act="input" data-v="manual" aria-pressed="${S.input === 'manual'}">Manual form</button><button data-act="input" data-v="csv" aria-pressed="${S.input === 'csv'}">CSV file</button></div></div>
      ${S.input === 'csv' ? csvPanelHTML(o) : readFormHTML(o, errs)}
      <datalist id="tf-list">${TIMEFRAMES.map(t => `<option value="${t}">`).join('')}</datalist></section>
    ${outBackdropHTML()}<section class="pane out${outPaneClass()}" aria-label="Results"><div id="output">${readOutputHTML()}</div></section></div>`;
}
function readFormHTML(o, errs) {
  const fs_ = readFields(o), form = formOf('read');
  if (!fs_.length) return '<p class="muted no-opts">No options needed. This runs as-is.</p>';
  // Required fields first; the optional ones in one collapsible section per part of the input
  // (Filter, Sort, Paging…), each opened when something in it is filled or wrong.
  const main = fs_.filter(f => f.req), secs = new Map();
  for (const f of fs_.filter(f => !f.req)) {
    const sk = f.path.length > 2 || (f.path.length === 2 && f.type === 'rows') ? f.path.slice(0, 2).join('.') : f.path.length === 2 ? f.path[0] + '.' : '';
    if (!secs.has(sk)) secs.set(sk, []); secs.get(sk).push(f);
  }
  const used = (list) => allFields(list).some(f => (S.values[f.k] !== undefined && S.values[f.k] !== '') || errs[f.k] || (f.type === 'rows' && f.count));
  const secLabel = (sk, list) => sk === '' ? 'More options' : sk.endsWith('.') ? `Other ${humanize(sk.slice(0, -1)).toLowerCase()} options` : humanize(sk.split('.')[1]);
  const strip = sk => sk === '' ? 0 : sk.endsWith('.') ? 1 : 2;
  const top = secs.get('') || []; secs.delete('');
  const mainH = main.length || top.length ? `<div class="form-grid">${groupedFieldsHTML(main, errs, form, 'read', 1)}${top.length ? groupedFieldsHTML(top, errs, form, 'read', 1) : ''}</div>` : '';
  const secH = [...secs].map(([sk, list]) => { const open = S.readOpen[o.p + '|' + sk] ?? used(list); return `<details class="more readsec"${open ? ' open' : ''} data-readsec="${esc(o.p + '|' + sk)}"><summary>${esc(secLabel(sk, list))} <span class="muted">(optional)</span></summary><div class="form-grid">${groupedFieldsHTML(list, errs, form, 'read', strip(sk))}</div></details>`; }).join('');
  return mainH + secH;
}
async function runRead() {
  const o = curOp(), info = opInfo(o);
  let jobs;
  if (S.input === 'csv') { const c = csvCheck(o); jobs = c.ready.map(r => ({ line: r.n, vars: r.vars })); }
  else { const { vars, errs } = readVars(o, k => S.values[k]); S.readErrs = errs; if (Object.keys(errs).length) { render(); toast('Fix the highlighted fields first.'); return; } jobs = [{ line: null, vars }]; }
  S.busy = jobs.length > 1 ? `Running 1 of ${jobs.length}…` : 'Running…'; S.out = null; render();
  const t0 = Date.now(), runs = [];
  for (let i = 0; i < jobs.length; i++) {
    if (jobs.length > 1) { S.busy = `Running ${i + 1} of ${jobs.length}…`; const n = $('output'); if (n) n.innerHTML = readOutputHTML(); }
    try { const r = await api('POST', '/api/read', { acct: S.acct, key: S.key, op: o.p, variables: jobs[i].vars, title: info.name + (jobs.length > 1 ? ` (CSV line ${jobs[i].line})` : '') }); runs.push({ line: jobs[i].line, ...r }); }
    catch (e) { runs.push({ line: jobs[i].line, errors: [{ message: e.message }] }); }
    if (jobs.length > 1) await new Promise(r => setTimeout(r, 250));
  }
  S.busy = null; S.out = { runs, ms: Date.now() - t0 }; S.outTab = 'table';
  render(); refreshKeysQuiet();
}
async function refreshKeysQuiet() { try { const st = await api('GET', '/api/state'); S.st.keys = st.keys; } catch (e) { } }

/* ---------- write: provider-schema driven ---------- */
const WGROUP = { if: 'Internet firewall', wf: 'WAN firewall', wnw: 'WAN network', tls: 'TLS inspection', socket: 'Sites', ipsec: 'Sites', network: 'Sites', lan: 'Sites', wan: 'Sites', static: 'Sites', site: 'Sites', wifi: 'Sites', bgp: 'Routing', license: 'Account', admin: 'Account', bulk: 'Bulk moves', lf: 'Sites', group: 'Objects', application: 'App control', private: 'Private access', split: 'Client', always: 'Client', client: 'Client', dhcp: 'Network', dynamic: 'Network', sdp: 'Network', remote: 'Network', terminal: 'Network', anti: 'Threat prevention', app: 'App control' };
const wInfo = t => { const parts = t.replace(/^cato_/, '').split('_'); return { name: humanize(parts.join(' ')), group: WGROUP[parts[0]] || humanize(parts[0]) }; };
function writeFields(type, values) {
  const r = S.schema && S.schema.resources[type]; if (!r) return [];
  return CTFC_FIELDS.buildFields({ E: S.enums, G: S.geo, lookup: readLookup }, type, r.block, values || S.wvalues);
}
// A form is one resource's values being edited: the single write form, a template item
// (prefill), or a template item in a run. Templates add forms through EXTRA_FORMS.
const EXTRA_FORMS = [];
function formOf(id) {
  if (!id || id === 'single') return { id: 'single', type: S.wType, values: S.wvalues, other: S.wother, errs: S.wErrs || {} };
  if (id === 'read') return { id: 'read', read: true, values: S.values, other: S.rother, errs: S.readErrs || (S.readErrs = {}) };
  for (const fn of EXTRA_FORMS) { const f = fn(id); if (f) return f; }
  return null;
}
// Fields of a form, plus "use the resource from this template" choices for *_id fields.
function formFields(form) {
  if (form.read) return readFields(curOp());
  const fl = writeFields(form.type, form.values);
  if (form.linkItems) for (const f of fl) {
    const m = /^(.*)_id$/.exec(f.path[f.path.length - 1]);
    if (!m || f.type === 'json' || f.type === 'lines' || f.type === 'rows' || f.type === 'multi') continue;
    const re = new RegExp(`^cato_(?:[a-z0-9]+_)*${m[1]}$`);
    // A network range sits on a LAN interface: one from this template, or the native LAN of the site it creates.
    if (form.type === 'cato_network_range' && f.k === 'interface_id') {
      f.links = [...form.linkItems.filter(i => i.type === 'cato_socket_site').map(i => ({ v: '@link:' + i.label + '#native', l: `Use the native LAN of “${i.label}” (the site’s native range) from this template` })),
        ...form.linkItems.filter(i => i.type === 'cato_lan_interface').map(i => ({ v: '@link:' + i.label, l: `Use “${i.label}” (LAN interface) from this template` }))];
      if (!f.links.length) delete f.links;
      continue;
    }
    const c = form.linkItems.filter(i => i.label !== form.self && re.test(i.type));
    if (c.length) f.links = c.map(i => ({ v: '@link:' + i.label, l: `Use “${i.label}” (${wInfo(i.type).name}) from this template` }));
  }
  return fl;
}
// Live lists from Cato. Cato's state list ignores the country it's given and returns every
// country's states (IDs like "US-IL"), so it's loaded once and filtered by the ID prefix.
function lookupFor(kind, id) {
  if (kind !== 'countryState') return S.lookups[kind + '|' + id];
  const L = S.lookups['countryState|*'];
  if (!L || L.status !== 'ok') return L;
  const pre = String(id).toUpperCase() + '-';
  return { status: 'ok', items: L.items.filter(i => i.v.toUpperCase().startsWith(pre)) };
}
async function ensureLookup(kind, parentType, parentId) {
  const all = kind === 'countryState', ck = kind + '|' + (all ? '*' : parentId);
  if (S.lookups[ck]) return; // loaded, loading, or failed (retried after an account switch)
  S.lookups[ck] = { status: 'loading', items: [] };
  const done = () => { S.lookGen = (S.lookGen || 0) + 1; };
  try {
    let items = [], from = 0;
    for (let page = 0; page < 20; page++) {
      const variables = { type: kind, limit: 1000, from };
      if (!all && parentType) variables.entityInput = { type: parentType, id: parentId };
      const r = await api('POST', '/api/read', { acct: S.acct, key: S.key, op: 'query.entityLookup', quiet: true, variables });
      const el = r.ok && r.data && r.data.entityLookup; if (!el) { items = null; break; }
      items.push(...(el.items || []));
      from += 1000;
      if (!(el.items || []).length || items.length >= (el.total || 0)) break;
    }
    S.lookups[ck] = items ? { status: 'ok', items: items.map(i => ({ v: String(i.entity.id), n: String(i.entity.name || ''), l: `${i.entity.name} (${i.entity.id})` })).sort((a, b) => a.l.localeCompare(b.l)) } : { status: 'err', items: [] };
  } catch (e) { S.lookups[ck] = { status: 'err', items: [] }; }
  done(); render();
}
function wantLookups(values) {
  for (const [k, v] of Object.entries(values || S.wvalues)) if (/(^|\.)country_code$/.test(k) && v && !String(v).startsWith('@link:')) ensureLookup('countryState', 'country', v);
}
function wVal(f, form) { const vals = form ? form.values : S.wvalues, v = vals[f.k]; return v === undefined ? (f.def || '') : v; }
function writeValues(type) {
  const { vals, errs } = CTFC_FIELDS.assemble(writeFields(type), f => wVal(f));
  if (!/^[a-zA-Z_][a-zA-Z0-9_-]{0,63}$/.test(S.wLabel || '')) errs._label = 'Start with a letter or _, then letters, numbers, _ or -';
  return { vals, errs };
}
// Fields with a heading each time the group (nested object) changes.
function groupedFieldsHTML(list, errs, form, scope, strip) {
  let prev = null, h = '';
  for (const f of list) {
    const g = strip ? String(f.group || '').split(' › ').slice(strip).join(' › ') : f.group;
    if (g !== prev) { if (g) h += `<div class="fgroup">${esc(g)}</div>`; prev = g; }
    h += fieldHTML(f, wVal(f, form), scope || 'write', errs[f.k], form);
  }
  return h;
}
function suggestLabel() { const n = S.wvalues.name; return n ? String(n).toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '').replace(/^(\d)/, '_$1').slice(0, 60) : ''; }
function writeCatalogHTML() {
  const q = S.wsearch.trim().toLowerCase();
  const items = Object.keys(S.schema.resources).sort().map(t => ({ t, ...wInfo(t) })).filter(x => !q || (x.t + ' ' + x.name + ' ' + x.group).toLowerCase().includes(q));
  const cloud = typeof cloudCatalogHTML === 'function' ? cloudCatalogHTML(q) : '';
  if (!items.length) return cloud || `<p class="muted">Nothing matches.</p>`;
  const groups = {}; items.forEach(x => (groups[x.group] = groups[x.group] || []).push(x));
  const CLOUD_GROUP = 'Cloud vSocket sites', names = Object.keys(groups); if (cloud) names.push(CLOUD_GROUP);
  return names.sort((a, b) => a.localeCompare(b)).map(g => { if (g === CLOUD_GROUP) return cloud; const its = groups[g], open = q || (S.openCats['w:' + g] ?? false);
    return `<div class="cat-group"><button class="cat-toggle" data-act="cat-toggle" data-v="w:${esc(g)}" aria-expanded="${!!open}"><span>${esc(g)}</span><span class="n">${its.length}</span></button>${open ? its.map(x => `<button class="cat-item" data-act="write-type" data-id="${x.t}" aria-current="${S.wType === x.t}" title="${esc(x.t)}"><span class="cat-name">${esc(x.name)}</span><span class="cat-op">${esc(x.t)}</span></button>`).join('') : ''}</div>`; }).join('');
}
function planLinesHTML(text) {
  return esc(text).split('\n').map(l => { const s = l.trimStart(); if (s.startsWith('-/+') || s.startsWith('+/-')) return `<span class="del">${l}</span>`; if (s.startsWith('+')) return `<span class="add">${l}</span>`; if (s.startsWith('-')) return `<span class="del">${l}</span>`; if (s.startsWith('~')) return `<span class="chg">${l}</span>`; if (s.startsWith('#')) return `<span class="cmt">${l}</span>`; return l; }).join('\n');
}
function writeOutputHTML() {
  const a = acct(S.acct), p = S.plan, ap = S.applied;
  let body = '';
  if (S.wbusy) body += `<div class="spin">${esc(S.wbusy)}</div>`;
  if (S.wjob) body += haJobHTML(S.wjob);
  if (S.wErr) body += `<div class="errbox">${esc(S.wErr)}</div>`;
  if (ap) {
    const n = (ap.addresses || [ap.address]).length, kept = (ap.kept || []).length;
    const okMsg = ap.cloud ? (ap.kind === 'destroy' ? `Destroyed ${esc(ap.address)}: the VM, its network and the Cato site.` : `Deployed ${esc(ap.address)}. The vSocket VM is starting; it shows as connected in the CMA after a few minutes.${ap.rebootFailed ? ' <b>Reboot it once in the cloud console</b> (see the output).' : ''}`) : ap.kind === 'update' ? `Updated ${esc(ap.address)}.` : ap.kind === 'destroy' ? `Destroyed ${esc(ap.address)}.` : n > 1 ? `Created ${n} resources.` : `Created ${esc(ap.address)}.`;
    const badMsg = ap.cloud ? `${ap.kind === 'destroy' ? 'Destroy' : 'Deploy'} failed for ${esc(ap.address)}. ${kept ? `${kept} resource${kept === 1 ? ' is' : 's are'} in its state and stay${kept === 1 ? 's' : ''} managed here: fix the cause, then destroy it on States and deploy again.` : 'Nothing was kept.'}` : ap.kind === 'update' ? `Update failed for ${esc(ap.address)}. Your new settings are kept in the config, so running the plan again retries them.` : ap.kind === 'destroy' ? `Destroy failed for ${esc(ap.address)}. ${kept ? `${kept} resource${kept === 1 ? ' is' : 's are'} still in state and stay managed here.` : ''}` : n > 1 ? `Apply failed. ${kept ? `${kept} of ${n} resources were created and stay managed here (see States). The rest were not kept.` : 'Nothing was created.'}` : `Apply failed for ${esc(ap.address)}. ${ap.inState ? 'Part of it exists in state, so it stays managed here.' : 'Nothing was kept.'}`;
    if (ap.ha) {
      const okHa = `Deployed ${esc(ap.address)}: one Cato site with a primary and a secondary vSocket. Check the site’s HA status in the CMA.`;
      const badHa = `${esc(ap.address)} stopped part way. ${kept ? `${kept} resource${kept === 1 ? ' is' : 's are'} in its state. Fix the cause (see the steps and the output), then use <b>Finish deployment</b> on States: it plans only what’s missing and picks up from there. Or destroy it on States.` : 'Nothing was kept.'}`;
      body += `<div class="${ap.ok ? 'applied' : 'errbox'}">${ap.ok ? okHa : badHa} <button class="linkbtn" data-act="view" data-v="states">Open States</button></div>${S.wjobLast ? haJobHTML(S.wjobLast) : ''}<details${ap.ok ? '' : ' open'}><summary>Terraform output</summary><pre class="log">${esc(ap.output)}</pre></details>`;
    } else
    body += `<div class="${ap.ok ? 'applied' : 'errbox'}">${ap.ok ? okMsg : badMsg} <button class="linkbtn" data-act="view" data-v="states">Open States</button></div><details${ap.ok ? '' : ' open'}><summary>Terraform output</summary><pre class="log">${esc(ap.output)}</pre></details>`;
  }
  if (p && !ap && p.forget && p.forget.length) body += `<div class="callout"><b>Removed together with the site:</b><p class="mono">${p.forget.map(esc).join('<br>')}</p><p>These are part of the site, so Cato deletes them when the site is deleted. Terraform stops tracking them instead of removing them one by one, which some ports (like a socket's native LAN) don't allow.</p></div>`;
  if (p && !ap) {
    const c = p.summary ? p.summary.counts : null, un = p.summary ? p.summary.unexpected : [];
    body += c ? `<div class="sumpills">${c.create ? `<span class="pill st-ok">${c.create} to add</span>` : ''}${c.update ? `<span class="pill st-warn">${c.update} to change</span>` : ''}${c.replace ? `<span class="pill st-bad">${c.replace} to replace</span>` : ''}${c.delete ? `<span class="pill st-bad">${c.delete} to destroy</span>` : ''}${!c.create && !c.update && !c.replace && !c.delete ? '<span class="pill plain">No changes</span>' : ''}</div>` : '';
    if (p.kind === 'update' && c && c.replace) body += `<div class="callout bad"><b>This edit replaces the resource.</b><p>Cato can't change one of these settings in place, so Terraform will destroy it and create it again. It gets a new ID and anything attached to it may be affected.</p></div>`;
    if (p.kind === 'update' && c && !c.update && !c.replace) body += `<div class="callout"><b>No changes.</b><p>The values match what's already in Cato.</p></div>`;
    if (un.length) body += `<div class="callout bad"><b>This plan also changes things you didn't ask for:</b><p class="mono">${un.map(u => esc(u.action + ' ' + u.address)).join('<br>')}</p><p>Usually this means something was changed outside Terraform (drift). Read the plan before applying.</p><label class="switch"><input type="checkbox" data-ack${S.ackUnexpected ? ' checked' : ''}><span>I've read the plan and want to apply these changes too</span></label></div>`;
    body += `<pre class="code plan">${planLinesHTML(p.output)}</pre>`;
  }
  if (!body) body = '<div class="empty">Plan shows exactly what Terraform will do in the account. Nothing changes until you approve and apply.</div>';
  let btns = '';
  if (!S.wbusy) {
    if (p && !ap) btns = `<button class="btn danger" data-act="w-approve"${p.summary && p.summary.unexpected.length && !S.ackUnexpected ? ' disabled' : ''}>Approve and apply to ${esc(a.name)}…</button><button class="btn ghost" data-act="w-discard">Discard plan</button>${S.wEdit && S.view === 'run' ? '<button class="btn ghost" data-act="w-edit-cancel-discard">Cancel edit</button>' : ''}`;
    else if (ap) btns = S.wEdit && ap.ok ? '<button class="btn" data-act="w-edit-cancel">Back to States</button>' : S.wmode === 'template' && S.view === 'run' ? '<button class="btn" data-act="w-reset">Run the template again</button>' : '<button class="btn" data-act="w-reset">Make another change</button>';
    else btns = `<button class="btn primary" data-act="w-plan"${(S.wmode === 'template' ? runTpl() : S.wType) ? '' : ' disabled'}>${S.wEdit ? 'Run plan for this edit' : (S.wmode === 'template' ? S.trun && S.trun.input === 'csv' : S.wInput === 'csv') ? 'Run plan for every CSV row' : 'Run plan'}</button>${S.wEdit ? '<button class="btn ghost" data-act="w-edit-cancel">Cancel edit</button>' : ''}`;
  }
  return `<div class="out-head"><div class="out-title">${outCtxHTML()}<b>Run</b><span class="out-meta">${p && !ap ? 'Plan ready · waiting for your approval' : ''}</span></div><div class="out-acts">${(p || ap) && !S.wbusy ? '<button class="btn ghost sm" data-act="copy-plan" title="Copy the full Terraform output">Copy all</button>' : ''}${outMaxBtnsHTML()}</div></div>${body}<div class="btn-row">${btns}</div>${resourcesHTML()}`;
}
function resourcesHTML() {
  const r = S.resources; if (!r || S.view !== 'run') return '';
  const n = r.managed.reduce((x, m) => x + m.addresses.length, 0);
  return `<div class="divider"></div><div class="out-head"><div class="out-title"><b>Managed here</b><span class="out-meta">${n} resource${n === 1 ? '' : 's'} in this account's workspace</span></div><button class="btn ghost sm" data-act="view" data-v="states">Open States</button></div><p class="tagline">See, check and destroy everything in this account's Terraform state under States.</p>`;
}
function wmodeSegHTML() { const m = S.wmode === 'template' || S.wmode === 'saved' ? S.wmode : 'single', n = S.saved && S.savedAcct === S.acct ? S.saved.length : 0; return `<div class="inmode wmode wmode3" role="group" aria-label="What to run"><button data-act="wmode" data-v="single" aria-pressed="${m === 'single'}" title="Single resource">Resource</button><button data-act="wmode" data-v="template" aria-pressed="${m === 'template'}">Template</button><button data-act="wmode" data-v="saved" aria-pressed="${m === 'saved'}">Saved${n ? ` <span class="n">${n}</span>` : ''}</button></div>`; }
function writeViewHTML() {
  const t = S.st.terraform;
  if (!t.found) return `<div class="page"><div class="callout warn"><b>Terraform isn't installed for the console yet.</b><p>Write mode needs Terraform ${TF_DEFAULT}. The console downloads it from HashiCorp into its own folder and checks it against HashiCorp's published checksum. Or point to an existing Terraform under Setup.</p><div class="btn-row"><button class="btn primary" data-act="tf-install"${S.tfInstalling ? ' disabled' : ''}>${S.tfInstalling ? 'Downloading…' : `Download Terraform ${TF_DEFAULT}`}</button><button class="btn ghost" data-act="view" data-v="setup">Open Setup</button></div></div></div>`;
  if (!S.schema) return `<div class="page"><div class="callout"><b>Load the Cato provider schema</b><p>The console downloads the Cato Terraform provider once and reads its schema, so every write form matches the provider exactly. This takes up to a minute the first time.</p><button class="btn primary" data-act="fetch-schema"${S.wbusy ? ' disabled' : ''}>${S.wbusy ? 'Loading…' : 'Load provider schema'}</button>${S.setupLog ? `<pre class="log">${esc(S.setupLog)}</pre>` : ''}</div></div>`;
  if (!canWrite()) return `<div class="page"><div class="locked"><b>Writing is locked for this key.</b><p>Pick a write (Edit) key for ${esc(acct(S.acct).name)} to plan changes.</p><button class="btn" data-act="ctx">Change key</button></div></div>`;
  if (S.wmode === 'template') return `<div class="run">${templateRunHTML()}</div>`;
  if (S.wmode === 'saved') return savedViewHTML();
  if (S.wType && !String(S.wType).startsWith('cloud:') && !S.schema.resources[S.wType]) S.wType = null;
  if (S.wType && String(S.wType).startsWith('cloud:') && !CloudModules.MODULES[S.wType.slice(6)]) S.wType = null;
  if (!S.wType) S.wType = Object.keys(S.schema.resources).sort().find(x => x === 'cato_socket_site') || Object.keys(S.schema.resources).sort()[0];
  if (typeof cloudWriteHTML === 'function' && String(S.wType).startsWith('cloud:') && !S.wEdit) return cloudWriteHTML();
  wantLookups();
  const type = S.wType, info = wInfo(type), fields = writeFields(type), errs = S.wErrs || {};
  const req = fields.filter(f => f.req), opt = fields.filter(f => !f.req);
  const { vals } = writeValues(type);
  const preview = { resource: { [type]: { [S.wLabel || '<name>']: vals } } };
  return `<div class="run">
    <section class="pane cat" aria-label="Resources">${catTogHTML('resource list')}${wmodeSegHTML()}<div class="pane-h"><h2>Terraform resources</h2><span class="count">${Object.keys(S.schema.resources).length}</span></div><p class="src">From catonetworks/cato ${esc(S.schema.providerVersion || '')}</p><input class="search" data-wsearch placeholder="Search resources…" value="${esc(S.wsearch)}" aria-label="Search resources"><div id="wcatalog">${writeCatalogHTML()}</div></section>
    <section class="pane form" aria-label="Values"><div class="pane-h"><div><div class="eyebrow">${esc(info.group)}</div><h2>${esc(info.name)}</h2></div>${S.wEdit ? '' : savedToolsHTML()}</div>${savedBannerHTML()}
      <p class="apiline"><span class="tag">Terraform</span><code>${esc(type)}</code><a href="https://registry.terraform.io/providers/catonetworks/cato/latest/docs/resources/${esc(type.replace(/^cato_/, ''))}" target="_blank" rel="noopener">Provider docs ↗</a></p>
      ${S.wEdit ? '' : `<div class="form-tools"><div class="inmode" role="group" aria-label="How values are entered"><span class="inmode-l">Values from</span><button data-act="w-input" data-v="manual" aria-pressed="${S.wInput !== 'csv'}">Manual form</button><button data-act="w-input" data-v="csv" aria-pressed="${S.wInput === 'csv'}">CSV file</button></div></div>`}
      ${S.wInput === 'csv' && !S.wEdit ? `${singleCsvHTML(type)}<details class="more" data-more${S.moreOpen ? ' open' : ''}><summary>Values for every row (CSV columns override them)</summary><div class="form-grid">${groupedFieldsHTML(req, {}, formOf('single'))}</div>${opt.length ? `<div class="form-grid">${groupedFieldsHTML(opt, {}, formOf('single'))}</div>` : ''}</details>` : `
      ${S.wEdit ? `<div class="callout edit"><b>Editing ${esc(S.wEdit.address)}</b><p>These are its current settings. Change what you need (optional settings are below), then run the plan. The plan shows whether Cato can change it in place or has to replace it.</p><button class="btn ghost sm" data-act="w-edit-cancel">Cancel edit</button></div>` : ''}
      <div class="form-grid">
        <div class="field${errs._label ? ' has-err' : ''}"><label for="f_wl">Terraform name<span class="req">Required</span></label><input id="f_wl" data-wlabel type="text" class="mono" value="${esc(S.wLabel)}"${S.wEdit ? ' disabled title="The name of an existing resource can\'t change here."' : ''} placeholder="${esc(suggestLabel() || 'e.g. lab_branch_01')}" autocomplete="off" spellcheck="false">${errs._label ? `<div class="err">${esc(errs._label)}</div>` : '<div class="hint">How this resource is known in Terraform. Letters, numbers, _ and -.</div>'}</div>
        ${groupedFieldsHTML(req, errs, formOf('single'))}
      </div>
      ${opt.length ? `<details class="more"${S.moreOpen ? ' open' : ''} data-more><summary>Optional settings (${opt.length})</summary><div class="form-grid">${groupedFieldsHTML(opt, errs, formOf('single'))}</div></details>` : ''}
      <details class="more"><summary>What will be written (${esc(type)}.tf.json)</summary><div class="code-wrap"><pre class="code" id="wpreview">${esc(JSON.stringify(preview, null, 2))}</pre></div></details>`}
    </section>
    ${outBackdropHTML()}<section class="pane out${outPaneClass()}" aria-label="Plan and apply"><div id="woutput">${writeOutputHTML()}</div></section></div>`;
}
async function loadSchema(force) {
  if (S.schema && !force) return;
  try { S.schema = await api('GET', '/api/tf/schema'); } catch (e) { S.schema = null; }
}
async function loadResources() {
  if (!S.acct) return;
  try { S.resources = await api('POST', '/api/tf/resources', { acct: S.acct, key: S.key }); } catch (e) { S.resources = null; }
  const n = $('woutput'); if (n) n.innerHTML = writeOutputHTML();
}
async function wPlan() {
  const { vals, errs } = writeValues(S.wType);
  if (!S.wLabel && suggestLabel()) { S.wLabel = suggestLabel(); return wPlan(); }
  S.wErrs = errs; if (Object.keys(errs).length) { render(); toast('Fix the highlighted fields first.'); return; }
  S.wbusy = 'Running terraform plan… (the first run in an account also runs terraform init)'; S.wErr = null; S.plan = null; S.applied = null; S.ackUnexpected = false; render();
  try {
    const r = S.wEdit ? await api('POST', '/api/tf/plan-update', { acct: S.acct, key: S.key, address: S.wEdit.address, values: vals }) : await api('POST', '/api/tf/plan', { acct: S.acct, key: S.key, type: S.wType, label: S.wLabel, values: vals, ...savedPlanExtra() });
    if (r.ok) S.plan = r; else S.wErr = `Terraform ${r.step} failed:\n\n${r.output}`;
  }
  catch (e) { S.wErr = e.message; }
  S.wbusy = null; render();
}
async function wDestroyPlan(address) {
  S.wbusy = `Planning destroy of ${address}…`; S.wErr = null; S.plan = null; S.applied = null; S.ackUnexpected = false; render();
  try { const r = await api('POST', '/api/tf/plan-destroy', { acct: S.acct, key: S.key, address }); if (r.ok) S.plan = r; else S.wErr = `Terraform ${r.step} failed:\n\n${r.output}`; }
  catch (e) { S.wErr = e.message; }
  S.wbusy = null; render();
}
function approveModal() {
  const a = acct(S.acct), p = S.plan, prod = a.env === 'PROD', c = p.summary ? p.summary.counts : {};
  return `<div class="modal-h"><h2>Apply this plan?</h2><button class="btn ghost sm" data-act="m-close">Close</button></div>
  <div class="modal-b"><div class="confirm-banner"><span>WRITE · CHANGES GO LIVE</span><b>${esc(a.name)}</b><span class="cb-line"><span class="cb-env env-${a.env}">${ENV_LABEL[a.env]}</span><span class="mono">Account ${esc(a.id)}</span>${keyChip(keyOf(S.key))}</span></div>
  <p class="m0">${p.kind === 'update' ? `Terraform will <b>${c.replace ? 'replace (destroy and recreate)' : 'update'} ${esc(p.address)}</b>` : p.kind === 'destroy' ? `Terraform will <b>destroy ${esc(p.address)}</b>` : (p.addresses || []).length > 1 ? `Terraform will create <b>${p.addresses.length} resources</b>` : `Terraform will create <b>${esc(p.address)}</b>`}${(p.summary && p.summary.unexpected.length) ? ', plus the other changes listed in the plan' : ''}. This changes the live account.</p>
  ${p.cloud ? `<p class="tagline">${p.kind === 'destroy' ? 'This also deletes the VMs and the network it created in your cloud account.' : 'This also creates the VMs and their network in your cloud account, which your cloud provider bills.'}</p>` : ''}
  ${p.cloud && p.kind === 'destroy' ? '<label class="radio-line keepcfg"><input type="checkbox" id="keepCfg" checked><span><b>Keep its config in Saved so I can deploy it again</b><span class="hint">The values it was deployed with stay under Write › Saved, marked Destroyed, with Deploy again. Untick to forget them.</span></span></label>' : ''}
  ${p.ha ? '<p class="tagline st-warn">HA applies in steps and takes about 20–30 minutes. Each step is checked against this plan; anything this plan doesn’t list stops the run.</p>' : ''}
  ${prod ? `<div class="field"><label for="confirmName">This is a Production account. Type <b>${esc(a.name)}</b> to confirm.</label><input id="confirmName" type="text" autocomplete="off" spellcheck="false" placeholder="${esc(a.name)}"></div>` : ''}</div>
  <div class="modal-f"><button class="btn ghost" data-act="m-close">Cancel</button><button class="btn danger" id="applyBtn" data-act="m-apply"${prod ? ' disabled' : ''}>Apply to ${esc(a.name)}</button></div>`;
}
async function wApply() {
  const confirm = ($('confirmName') || {}).value || '', keepConfig = !!($('keepCfg') || {}).checked;
  closeModal();
  S.wbusy = 'Applying… Terraform is making the change in Cato.'; render();
  try {
    const r = await api('POST', '/api/tf/apply', { acct: S.acct, key: S.key, runId: S.plan.runId, confirm, keepConfig });
    if (r.job) { S.plan = null; return followJob(S.acct); }
    S.applied = r; S.plan = null; if (S.applied.kind === 'update' && S.applied.ok && S.wEdit) S.wEdit.done = true;
  }
  catch (e) { S.wErr = e.message; }
  S.wbusy = null; S.tfstate = null; if (typeof loadSaved === 'function' && S.saved) await loadSaved(true); render(); loadResources();
}
// HA vSocket applies run on the server as a job with steps; the page follows it.
const HA_MARK = { wait: '·', run: '…', done: '✓', skip: '–', warn: '!', fail: '✕' };
function haJobHTML(j) {
  const mins = Math.max(0, Math.round(((j.ended ? Date.parse(j.ended) : Date.now()) - Date.parse(j.started)) / 60000));
  return `<div class="hajob-wrap"><p class="tagline">${esc(j.title)} · ${j.done ? 'finished' : 'running'} · ${mins} min</p><ol class="hajob">${j.steps.map(s => `<li class="st-${s.state}"><span class="hs hs-${s.state}" aria-label="${esc(s.state)}">${HA_MARK[s.state] || '·'}</span><span><b>${esc(s.label)}</b>${s.detail ? `<span class="hd">${esc(s.detail)}</span>` : ''}</span></li>`).join('')}</ol></div>`;
}
async function followJob(acctId) {
  if (S.wjobFollowing) return; S.wjobFollowing = acctId;
  S.wbusy = 'Applying the HA deployment in steps. This takes 20–30 minutes; keep the console running. You can use other pages meanwhile.'; S.wErr = null; render();
  for (;;) {
    let j; try { j = await api('GET', '/api/tf/job?acct=' + encodeURIComponent(acctId)); } catch (e) { S.wErr = e.message; break; }
    if (j.none) break;
    S.wjob = j; const el = $('woutput'); if (el && S.acct === acctId) el.innerHTML = writeOutputHTML();
    if (j.done) { if (S.acct === acctId) { S.applied = j.result; S.wjobLast = j; } break; }
    await new Promise(ok => setTimeout(ok, 3000));
  }
  S.wjobFollowing = null; S.wjob = null; S.wbusy = null; S.tfstate = null; if (typeof loadSaved === 'function' && S.saved) await loadSaved(true); render(); loadResources();
}

/* ---------- setup + history ---------- */
function setupViewHTML() {
  const st = S.st, t = st.terraform, sch = st.schema;
  const okp = ok => `<span class="pill ${ok ? 'st-ok' : 'st-warn'}">${ok ? 'Ready' : 'Needs attention'}</span>`;
  return `<div class="page"><h1>Setup</h1><p class="lede">Everything the console needs to run on this computer. Read mode only needs a saved key. Write mode also needs Terraform and the provider schema.</p>
  <div class="diag">
    <div class="row"><b>Data folder</b><div><span class="mono">${esc(st.dataDir)}</span><span class="tagline">Accounts, encrypted keys, history and each account's Terraform workspace and state live here. Back this folder up.</span></div></div>
    <div class="row"><b>Key encryption</b><div>${okp(true)}<span>${({ dpapi: 'Windows DPAPI, tied to your Windows login', keychain: 'macOS Keychain', file: 'Local key file (protect this computer)', env: 'Key from the CTFC_MASTER_KEY environment variable' })[st.secretStore]}</span></div></div>
    <div class="row"><b>Terraform</b><div>${okp(t.found)}${t.found ? `<span>Version ${esc(t.version)} at <span class="mono">${esc(t.path)}</span></span>` : `<span>Not found. Download it (checked against HashiCorp's checksum), or point to an existing Terraform:</span><div class="inline"><button class="btn sm primary" data-act="tf-install"${S.tfInstalling ? ' disabled' : ''}>${S.tfInstalling ? 'Downloading…' : `Download Terraform ${TF_DEFAULT}`}</button></div>`}
      <div class="inline"><input id="tfpath" placeholder="C:\\path\\to\\terraform.exe" value="${esc(st.settings.tfPath || '')}"><button class="btn sm" data-act="save-tfpath">Save path</button></div></div></div>
    <div class="row"><b>Cato provider</b><div>${okp(!!sch)}${sch ? `<span>catonetworks/cato ${esc(sch.providerVersion)} · ${sch.resourceCount} resources · loaded ${fmtWhen(sch.fetched)}</span>` : '<span>Not loaded yet.</span>'}
      <div class="inline"><input id="pver" value="${esc(st.settings.providerVersion || '')}" aria-label="Provider version constraint"><button class="btn sm" data-act="save-pver">Save version</button><button class="btn sm primary" data-act="fetch-schema"${!t.found || S.wbusy ? ' disabled' : ''}>${S.wbusy ? 'Loading…' : sch ? 'Reload schema' : 'Load schema'}</button></div>
      <span class="tagline">Version constraint for the provider. Reloading picks the newest version that matches.</span>${S.setupLog ? `<pre class="log">${esc(S.setupLog)}</pre>` : ''}</div></div>
    ${typeof updSetupRowHTML === 'function' ? updSetupRowHTML() : ''}
    <div class="row"><b>Cloud vSocket sites</b><div><span>Deploy vSockets in AWS, Azure or Google Cloud from Write mode with Cato's modules. Each cloud needs some setup in its own account first, and credentials saved per Cato account.</span><div class="inline"><button class="btn sm" data-act="open-guide" data-v="cloud">Open the cloud guide</button></div></div></div>
    <div class="row"><b>Read catalog</b><div>${okp(true)}<span>${S.catalog ? S.catalog.ops.length : '…'} queries from ${esc(st.catalogSource)}</span></div></div>
    <div class="row"><b>Your public IP</b><div><button class="btn sm" data-act="check-ip">Check my public IP</button>${S.publicIp ? `<span class="mono">${esc(S.publicIp)}</span><span class="tagline">If a key has an IP allowlist, this address (as seen by Cato) must be on it. With the Cato client connected, this is your Cato egress IP.</span>` : ''}</div></div>
  </div></div>`;
}
function historyViewHTML() {
  const h = S.history;
  if (!h) return '<div class="page"><div class="spin">Loading history…</div></div>';
  return `<div class="page"><h1>History</h1><p class="lede">Every query, change and key update on this computer.</p>${h.length ? `<div class="tbl-wrap"><table class="tbl hist"><thead><tr><th>When</th><th>Account</th><th>Mode</th><th>What</th><th>Result</th></tr></thead><tbody>${h.map(x => { const a = acct(x.acct); return `<tr><td title="${esc(x.ts)}">${fmtWhen(x.ts)}</td><td>${a ? `<span class="dot env-${a.env}"></span>${esc(a.name)} <span class="mono muted">${esc(a.id)}</span>` : esc(x.acct || '—')}</td><td><span class="pill plain ${x.mode === 'write' ? 'perm-Edit' : x.mode === 'read' ? 'perm-View' : ''}">${esc(x.mode)}</span></td><td>${esc(x.what)}</td><td class="${x.ok === false ? 'st-bad' : x.ok ? 'st-ok' : 'muted'}" title="${esc(x.result || '')}">${esc(String(x.result || '').slice(0, 140))}</td></tr>`; }).join('')}</tbody></table></div>` : '<div class="empty">Nothing yet.</div>'}</div>`;
}

/* ---------- render ---------- */
// Re-drawing replaces the page's HTML, which would reset every scrolled area to the top.
// Keep scroll positions (and the focused control) when the same page is drawn again;
// the form pane starts at the top only when another query or resource is opened.
function viewKey() { return `${S.view}|${S.mode}|${S.wmode || ''}`; }
function formKey() { return S.mode === 'write' ? `${S.wmode}|${S.wType || ''}|${(S.trun && S.trun.tplId) || ''}` : String(S.readOp || ''); }
function scrollSig(e, fk) { return `${e.tagName}.${e.className}|${e.id}|${e.getAttribute('aria-label') || ''}${e.classList.contains('form') ? '|' + fk : ''}`; }
const SCROLLERS = 'main,section,div,details,pre,textarea,ul,ol,aside,nav';
function snapScroll(root, fk) {
  const seen = {}, out = {}, all = root.querySelectorAll(SCROLLERS);
  for (const e of all) { if (e.scrollHeight <= e.clientHeight && e.scrollWidth <= e.clientWidth) continue; const g = scrollSig(e, fk), n = seen[g] = (seen[g] || 0) + 1; if (e.scrollTop || e.scrollLeft) out[g + '#' + n] = [e.scrollTop, e.scrollLeft]; }
  return out;
}
function restoreScroll(root, snap, fk) {
  const seen = {};
  for (const e of root.querySelectorAll(SCROLLERS)) { if (e.scrollHeight <= e.clientHeight && e.scrollWidth <= e.clientWidth) continue; const g = scrollSig(e, fk), n = seen[g] = (seen[g] || 0) + 1, v = snap[g + '#' + n]; if (v) { e.scrollTop = v[0]; e.scrollLeft = v[1]; } }
}
function focusSig(e) { if (!e || !e.closest || !e.closest('#main') || !e.dataset) return null; const d = e.dataset; return d.act || d.field || d.multi ? JSON.stringify([e.tagName, d.act, d.key, d.col, d.k, d.i, d.field, d.form, d.multi, e.value]) : null; }
function render() {
  const same = S._viewKey === viewKey(), m0 = $('main');
  const snap = same && m0 ? snapScroll(m0, S._formKey) : null, winY = same ? window.scrollY : 0, fsig = same ? focusSig(document.activeElement) : null;
  renderInner();
  if (S.wType !== S._pType) { S._pType = S.wType; persist(); }
  const m1 = $('main');
  if (snap && m1) { restoreScroll(m1, snap, formKey()); if (winY) window.scrollTo(0, winY); }
  if (fsig && m1) { for (const e of m1.querySelectorAll('[data-act],[data-field],[data-multi]')) if (focusSig(e) === fsig) { e.focus({ preventScroll: true }); break; } }
  S._viewKey = viewKey(); S._formKey = formKey();
}
// The list column (queries, resources, templates) can be collapsed to a thin strip.
function catTogHTML(what) { return `<button class="cat-tog" data-act="cat-min" title="${S.catMin ? 'Show the ' + what : 'Hide the ' + what}" aria-label="${S.catMin ? 'Show the ' + what : 'Hide the ' + what}" aria-expanded="${!S.catMin}"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="${S.catMin ? 'M9 6l6 6-6 6' : 'M15 6l-6 6 6 6'}"/></svg><span class="cat-tog-l">${S.catMin ? esc(what) : ''}</span></button>`; }
function renderInner() {
  { const sh = document.querySelector('.shell'); if (sh) sh.classList.toggle('rail-min', !!S.railMin); const m = $('main'); if (m) m.classList.toggle('cat-min', !!S.catMin); }
  $('ctx').innerHTML = contextBarHTML();
  $('rail').innerHTML = railHTML();
  { const ub = $('updbar'); if (ub) ub.innerHTML = typeof updBarHTML === 'function' ? updBarHTML() : ''; }
  const m = $('main');
  if (!S.st) { m.innerHTML = '<div class="page"><div class="spin">Starting…</div></div>'; return; }
  if (S.view === 'accounts') m.innerHTML = accountsViewHTML();
  else if (S.view === 'history') m.innerHTML = historyViewHTML();
  else if (S.view === 'setup') m.innerHTML = setupViewHTML();
  else if (S.view === 'guide') m.innerHTML = guideViewHTML();
  else if (S.view === 'templates') m.innerHTML = templatesViewHTML();
  else if (S.view === 'states') m.innerHTML = accounts().length ? statesViewHTML() : onboardHTML();
  else if (!accounts().length) m.innerHTML = onboardHTML();
  else if (S.mode === 'write') m.innerHTML = writeViewHTML();
  else m.innerHTML = S.catalog ? readViewHTML() : '<div class="page"><div class="spin">Loading catalog…</div></div>';
}

/* ---------- actions ---------- */
async function guard(fn) { try { await fn(); } catch (e) { toast(e.message); } }
const TF_DEFAULT = '1.6.6';
// Lists of objects ("rows"): each row's fields are keyed  <list>[i].<field>; the count is <list>#n.
function shiftRows(obj, k, i, n) {
  if (!obj) return;
  for (const key of Object.keys(obj)) if (key.startsWith(`${k}[${i}].`) || key.startsWith(`${k}[${i}]#`)) delete obj[key];
  for (let j = i + 1; j < n; j++) for (const key of Object.keys(obj)) {
    const pre = `${k}[${j}]`; if (!key.startsWith(pre + '.') && !key.startsWith(pre + '#')) continue;
    obj[`${k}[${j - 1}]` + key.slice(pre.length)] = obj[key]; delete obj[key];
  }
}
function setOutMax(v) {
  const was = S.outMax; S.outMax = v || null;
  try {
    if (S.outMax === 'full' && !document.fullscreenElement && document.documentElement.requestFullscreen) document.documentElement.requestFullscreen().catch(() => {});
    if (S.outMax !== 'full' && was === 'full' && document.fullscreenElement) document.exitFullscreen().catch(() => {});
  } catch (e) { /* full screen not allowed: the pane still fills the window */ }
}
// Esc in full screen is handled by the browser: drop back to the large view.
document.addEventListener('fullscreenchange', () => { if (!document.fullscreenElement && S.outMax === 'full') { S.outMax = 'big'; render(); } });
const ACT = {
  'rail-min': () => { S.railMin = !S.railMin; persist(); },
  'cat-min': () => { S.catMin = !S.catMin; persist(); },
  'out-max': el => { setOutMax(el.dataset.v); },
  'row-add': el => { const form = formOf(el.dataset.form), k = el.dataset.k; if (!form) return false; const f = allFields(formFields(form)).find(x => x.k === k); form.values[k + '#n'] = String((f ? f.count : 0) + 1); if (form.errs) delete form.errs[k]; if (form.onChange) form.onChange(k); },
  'row-del': el => { const form = formOf(el.dataset.form), k = el.dataset.k, i = Number(el.dataset.i); if (!form) return false; const f = allFields(formFields(form)).find(x => x.k === k), n = f ? f.count : 0; shiftRows(form.values, k, i, n); shiftRows(form.other, k, i, n); if (form.errs) for (const e of Object.keys(form.errs)) if (e.startsWith(k + '[')) delete form.errs[e]; form.values[k + '#n'] = String(Math.max(0, n - 1)); if (form.onChange) form.onChange(k); },
  'pick-open': el => { const k = el.dataset.k; S.picker = S.picker === k ? null : k; S.pickerQ = ''; render(); const q = document.querySelector('.pk-q'); if (q) q.focus(); const on = document.querySelector('#pk-list .pk-row.on'); if (on) on.scrollIntoView({ block: 'nearest' }); return false; },
  'pick-set': el => { const form = formOf(el.dataset.form), k = el.dataset.k; if (!form) return false; setChoice(form, k, el.dataset.v); S.picker = null; S.pickerQ = ''; render(); const b = document.getElementById(form.id === 'single' ? 'f_write_' + k : `f_${form.id}_${k}`); if (b) b.focus(); return false; },
  'pick-fav': async el => {
    const c = el.dataset.v, favs = favCountries(), next = favs.includes(c) ? favs.filter(x => x !== c) : [...favs, c];
    S.st.settings = { ...(S.st.settings || {}), favCountries: next };
    const pf = S.picker ? pickerField(S.picker) : {}, l = $('pk-list'); if (pf.f && l) l.innerHTML = pickerListHTML(pf.f, S.pickerQ, pf.form);
    try { const r = await api('POST', '/api/settings', { favCountries: next }); S.st.settings = { ...S.st.settings, ...r.settings }; } catch (e) { toast('Could not save favourites: ' + e.message); }
    return false;
  },
  view: async el => { S.view = el.dataset.v; S.lockPop = false; setOutMax(null); if (S.view === 'states') S.tfstate = null; if (S.view === 'history') { S.history = null; render(); S.history = await api('GET', '/api/history'); } if (S.view === 'run' && S.mode === 'write') { await loadSchema(); loadResources(); } },
  mode: async el => {
    setOutMax(null);
    const m = el.dataset.v; if (m === S.mode) return;
    if (m === 'write' && !canWrite()) { S.lockPop = true; return; }
    S.mode = m; S.lockPop = false; S.view = 'run';
    if (m === 'write') { await loadSchema(); render(); loadResources(); }
  },
  'use-key': async el => { S.key = el.dataset.id; persist(); S.lockPop = false; S.mode = 'write'; S.view = 'run'; await loadSchema(); render(); loadResources(); toast(`Now using write key “${keyOf(S.key).label}”`); },
  'lp-close': () => { S.lockPop = false; },
  'lp-addkey': () => { S.lockPop = false; openModal(keyModal(S.acct)); },
  ctx: () => { M = {}; openModal(ctxModal()); return false; },
  'm-acct': el => { M.acct = el.dataset.id; M.key = bestKey(M.acct, S.mode === 'write'); modalBox().innerHTML = ctxModal(); return false; },
  'm-key': el => { M.key = el.value; modalBox().innerHTML = ctxModal(); return false; },
  'm-ctx-ok': () => { closeModal(); switchAccount(M.acct, M.key); },
  'm-close': () => { closeModal(); return false; },
  'use-acct': el => { M = { acct: el.dataset.id, key: bestKey(el.dataset.id, false) }; openModal(ctxModal()); return false; },
  'sel-acct': el => { S.selAcct = el.dataset.id; },
  'add-acct': () => { openModal(acctModal(null)); return false; },
  'edit-acct': el => { openModal(acctModal(acct(el.dataset.id))); return false; },
  'm-save-acct': async el => {
    const g = id => ($(id) || {}).value || '';
    const body = { name: g('na_name'), id: g('na_id'), env: g('na_env'), region: g('na_region'), baseUrl: g('na_region') === 'Custom' ? g('na_url').trim() : '', parent: g('na_parent') || null, update: !!el.dataset.update };
    if (body.region === 'Custom' && !body.baseUrl) { $('m_err').textContent = 'Enter the custom API URL.'; return false; }
    try { const a = await api('POST', '/api/accounts', body); closeModal(); await refreshState(); S.selAcct = a.id; if (!S.acct || accounts().length === 1) switchAccount(a.id, null, true); S.view = 'accounts'; toast(`Saved ${a.name}. Now add its keys.`); if (!keysOwned(a.id).length && !el.dataset.update) setTimeout(() => openModal(keyModal(a.id)), 50); }
    catch (e) { $('m_err').textContent = e.message; return false; }
  },
  'del-acct': el => { const a = acct(el.dataset.id); openModal(confirmModal(`Remove ${esc(a.name)}?`, `This removes the account and its saved keys from this computer. Nothing changes in Cato.`, 'm-del-acct', `data-id="${a.id}"`, true)); return false; },
  'm-del-acct': async el => { try { await api('DELETE', '/api/accounts/' + el.dataset.id); closeModal(); await refreshState(); toast('Account removed'); } catch (e) { closeModal(); toast(e.message); } },
  'add-key': el => { openModal(keyModal(el.dataset.id)); return false; },
  'edit-key': el => { openModal(keyEditModal(keyOf(el.dataset.id))); return false; },
  'm-edit-key': async el => {
    const g = id => ($(id) || {}).value || '', never = ($('nk_never') || {}).checked, exp = never ? null : g('nk_exp') || null;
    if (!never && !exp) { $('m_err').textContent = 'Pick an expiry date or tick Never expires.'; return false; }
    const old = keyOf(el.dataset.id);
    try {
      const k = await api('POST', `/api/keys/${el.dataset.id}/edit`, { label: g('ek_label'), perm: g('ek_perm'), exp, ip: g('ek_ip') });
      closeModal(); await refreshState(); render();
      const flipped = old && old.perm !== k.perm;
      toast(flipped ? `“${k.label}” is now a ${k.perm === 'Edit' ? 'write (red)' : 'read-only (green)'} key.${k.perm !== 'Edit' && S.key === k.id && S.mode === 'write' ? ' Pick a write key to keep using Write.' : ''}` : `Saved “${k.label}”.`);
    } catch (e) { $('m_err').textContent = e.message; return false; }
  },
  'replace-key': el => { const k = keyOf(el.dataset.id); openModal(keyModal(k.acct, k.id)); return false; },
  'm-save-key': async el => {
    const g = id => ($(id) || {}).value || '';
    const exp = ($('nk_never') || {}).checked ? null : g('nk_exp') || null;
    if (!($('nk_never') || {}).checked && !exp) { $('m_err').textContent = 'Pick an expiry date or tick Never expires.'; return false; }
    try {
      let k;
      if (el.dataset.replace) k = await api('POST', `/api/keys/${el.dataset.replace}/replace`, { secret: g('nk_secret'), exp });
      else k = await api('POST', '/api/keys', { acct: el.dataset.acct, label: g('nk_label'), secret: g('nk_secret'), perm: g('nk_perm'), exp, ip: g('nk_ip') });
      closeModal(); await refreshState();
      if (S.acct === k.acct && !keyUsable(keyOf(S.key))) { S.key = k.id; persist(); }
      S.selAcct = k.acct; S.view = 'accounts'; render();
      toast(`Saved key “${k.label}” (…${k.last4}). The value is now encrypted.`);
      if (el.dataset.test) await testKey(k.id);
    } catch (e) { $('m_err').textContent = e.message; return false; }
  },
  'del-key': el => { const k = keyOf(el.dataset.id); openModal(confirmModal(`Remove key “${esc(k.label)}”?`, `The encrypted value is deleted from this computer. The key itself still works in Cato until you revoke it in the CMA.`, 'm-del-key', `data-id="${k.id}"`, true)); return false; },
  'm-del-key': async el => { await api('DELETE', '/api/keys/' + el.dataset.id); closeModal(); await refreshState(); toast('Key removed'); },
  'test-key': async el => { await testKey(el.dataset.id); return false; },
  'cat-toggle': el => { const k = el.dataset.v; S.openCats[k] = el.getAttribute('aria-expanded') !== 'true'; persist(); if (k.startsWith('w:')) { const n = $('wcatalog'); if (n) n.innerHTML = writeCatalogHTML(); } else { const n = $('catalog'); if (n) n.innerHTML = catalogHTML(); } return false; },
  'read-op': el => { S.readOp = el.dataset.id; S.values = {}; S.rother = {}; S.readErrs = {}; S.out = null; S.csvText = ''; S.csvName = ''; },
  input: el => { if (S.input === el.dataset.v) return false; S.input = el.dataset.v; S.out = null; if (S.input === 'csv') toast('CSV is required to continue. Generate the CSV, fill it in and upload it.'); },
  'csv-gen': () => { const o = curOp(); download(opInfo(o).id.replace(/\./g, '_') + '_template.csv', genReadCSV(o), 'text/csv'); toast('Downloaded the CSV template. Fill in one row per run, then upload it.'); return false; },
  'csv-clear': () => { S.csvText = ''; S.csvName = ''; S.out = null; },
  'run-read': () => { runRead(); return false; },
  'out-tab': el => { S.outTab = el.dataset.v; const n = $('output'); if (n) n.innerHTML = readOutputHTML(); return false; },
  'copy-json': () => { copyText(JSON.stringify(S.out.runs.length === 1 ? S.out.runs[0].data : S.out.runs, null, 2)); return false; },
  'copy-req': () => { copyText(requestText()); return false; },
  'copy-out': () => {
    if (!S.out) return false;
    if (S.outTab === 'json') ACT['copy-json']();
    else if (S.outTab === 'request') ACT['copy-req']();
    else {
      const rows = resultRows(), errs = S.out.runs.filter(r => r.errors).map(r => (S.out.runs.length > 1 ? `Line ${r.line}: ` : '') + r.errors.map(e => e.message).join('; '));
      if (rows.length) copyText(toTSV(rows), `Copied ${rows.length} row${rows.length === 1 ? '' : 's'}. Paste into Excel or a sheet.`);
      else copyText(errs.join('\n') || 'The query ran but returned no rows.');
    }
    return false;
  },
  'copy-plan': () => { const t = S.applied ? S.applied.output : S.plan ? S.plan.output : ''; if (t) copyText(t, 'Copied the Terraform output'); return false; },
  'dl-csv': () => { download(opInfo(curOp()).id.replace(/\./g, '_') + '.csv', toCSV(resultRows()), 'text/csv'); return false; },
  'dl-json': () => { download(opInfo(curOp()).id.replace(/\./g, '_') + '.json', JSON.stringify(S.out.runs.length === 1 ? S.out.runs[0].data : S.out.runs, null, 2), 'application/json'); return false; },
  'write-type': el => { if (S.plan) { toast('Apply or discard the current plan first.'); return false; } if (S.wEdit) { toast(`You're editing ${S.wEdit.address}. Press Cancel edit (next to Run plan) to leave it.`); return false; } S.wType = el.dataset.id; S.wvalues = {}; S.wother = {}; S.wLabel = ''; S.wErrs = {}; S.applied = null; S.wErr = null; S.wCsv = { text: '', name: '', check: null, open: false }; },
  'w-plan': () => { if (S.wmode === 'template') tPlan(); else if (S.wInput === 'csv' && !S.wEdit) sPlanCsv(); else wPlan(); return false; },
  'w-approve': () => { openModal(approveModal()); return false; },
  'm-apply': () => { wApply(); return false; },
  'w-edit-cancel-discard': async () => { await api('POST', '/api/tf/discard', { acct: S.acct }); S.plan = null; S.ackUnexpected = false; ACT['w-edit-cancel'](); },
  'w-discard': async () => { await api('POST', '/api/tf/discard', { acct: S.acct }); S.plan = null; S.ackUnexpected = false; loadResources(); },
  'w-reset': () => {
    S.applied = null; S.wErr = null;
    if (S.wmode === 'template' && S.trun) { const input = S.trun.input; startRun(S.trun.tplId); S.trun.input = input; return; }
    S.wvalues = {}; S.wother = {}; S.wLabel = ''; S.wEdit = null; S.wCsv = { text: '', name: '', check: null, open: false };
  },
  'w-destroy': el => { wDestroyPlan(el.dataset.id); return false; },
  'w-refresh-res': () => { loadResources(); return false; },
  'fetch-schema': async () => {
    S.wbusy = 'Downloading the Cato provider and reading its schema…'; S.setupLog = null; render();
    try { const r = await api('POST', '/api/tf/schema'); S.setupLog = r.ok ? `Loaded catonetworks/cato ${r.providerVersion}: ${r.resourceCount} resources.` : `Failed at ${r.step}:\n${r.output}`; if (r.ok) { await loadSchema(true); toast(`Provider schema loaded: ${r.resourceCount} resources`); } }
    catch (e) { S.setupLog = e.message; }
    S.wbusy = null; await refreshState();
  },
  'tf-install': async () => {
    S.tfInstalling = true; render();
    try { const r = await api('POST', '/api/tf/install', {}); await refreshState(); toast(`Terraform ${r.version} installed`); }
    catch (e) { toast(e.message); }
    S.tfInstalling = false; render(); return false;
  },
  'stop-console': () => { openModal(confirmModal('Stop the console?', 'The console stops running on this computer. Start it again from its icon (or start.bat / start.sh). A plan waiting for approval is discarded.', 'm-stop', '', true, 'Stop')); return false; },
  'm-stop': async () => { closeModal(); try { await api('POST', '/api/shutdown'); } catch (e) { } document.body.innerHTML = '<div class="stopped"><h1>The console has stopped.</h1><p>Start it again from its icon, or with start.bat (Windows) / bash start.sh (Mac). You can close this tab.</p></div>'; return false; },
  'save-tfpath': async () => { await api('POST', '/api/settings', { tfPath: $('tfpath').value.trim() }); await refreshState(); toast('Saved'); },
  'save-pver': async () => { await api('POST', '/api/settings', { providerVersion: $('pver').value.trim() }); await refreshState(); toast('Saved. Reload the schema to use it.'); },
  'check-ip': async () => { const r = await api('GET', '/api/public-ip'); S.publicIp = r.ip || ('Could not check: ' + r.error); }
};
async function testKey(id) {
  S.busyKey = id; render();
  try { const r = await api('POST', `/api/keys/${id}/test`, {}); S.keyTests[id] = { ...r, at: new Date().toISOString() }; toast(r.ok ? 'Key works' : 'Key test failed'); }
  catch (e) { S.keyTests[id] = { ok: false, message: e.message, at: new Date().toISOString() }; }
  S.busyKey = null; await refreshKeysQuiet(); render();
}
function switchAccount(acctId, keyId, quiet) {
  const changed = acctId !== S.acct;
  S.acct = acctId; S.key = keyId || bestKey(acctId, S.mode === 'write'); S.selAcct = acctId; persist();
  if (changed) { S.values = {}; S.out = null; S.plan = null; S.applied = null; S.wErr = null; S.resources = null; S.csvText = ''; S.tfstate = null; S.lookups = {}; }
  if (S.mode === 'write' && !canWrite()) { S.mode = 'read'; if (!quiet) toast(`Now in ${acct(acctId).name}. This key is read-only, so you're in Read mode.`); }
  else if (!quiet) toast(`Now working in ${acct(acctId).name} (${acctId})`);
  render(); if (S.mode === 'write') loadResources();
}
document.addEventListener('click', async e => {
  if (e.target === $('modal')) { closeModal(); return; }
  const el = e.target.closest('[data-act]');
  if (S.picker && !e.target.closest('.picker')) { S.picker = null; S.pickerQ = ''; if (!el) { render(); return; } }
  if (S.lockPop && !e.target.closest('.lockpop') && !(el && el.dataset.act === 'mode' && el.dataset.v === 'write')) { S.lockPop = false; if (!el) { render(); return; } }
  if (!el) return;
  const fn = ACT[el.dataset.act]; if (!fn) return;
  if (el.tagName === 'A') e.preventDefault();
  try { const r = await fn(el, e); if (r !== false) render(); } catch (err) { toast(err.message); render(); }
});
document.addEventListener('input', e => {
  const el = e.target;
  if (el.dataset.pickq !== undefined) { S.pickerQ = el.value; const { f, form } = pickerField(el.dataset.pickq), l = $('pk-list'); if (f && l) l.innerHTML = pickerListHTML(f, S.pickerQ, form); return; }
  if (el.dataset.multi !== undefined) { const i = el.dataset.multi.indexOf('|'), form = formOf(el.dataset.multi.slice(0, i)), k = el.dataset.multi.slice(i + 1); if (!form) return; form.values[k] = [...document.querySelectorAll('input[data-multi]')].filter(x => x.dataset.multi === el.dataset.multi && x.checked).map(x => x.value).join('\n'); if (form.errs) delete form.errs[k]; if (form.onChange) form.onChange(k); return; }
  if (el.dataset.field && el.dataset.scope === 'read' && !el.dataset.form) { S.values[el.dataset.field] = el.value; if (S.readErrs) delete S.readErrs[el.dataset.field]; if (S.out) { /* keep results */ } }
  else if (el.dataset.field && el.dataset.form) {
    const k = el.dataset.field, form = formOf(el.dataset.form); if (!form) return;
    if (el.dataset.linksel !== undefined) { form.values[k] = el.value; if (form.onChange) form.onChange(k); render(); return; }
    if (el.dataset.choice !== undefined) {
      if (el.value === '__other__') { form.other[k] = true; form.values[k] = ''; if (form.onChange) form.onChange(k); render(); const o = $(`${el.id}_other`); if (o) o.focus(); return; }
      if (setChoice(form, k, el.value)) { render(); return; }
    } else { form.values[k] = el.value; if (form.onChange) form.onChange(k); }
    if (form.errs && form.errs[k]) { delete form.errs[k]; const fd = el.closest('.field'); if (fd) { fd.classList.remove('has-err'); const er = fd.querySelector('.err'); if (er) er.remove(); } }
    const p = $('wpreview'); if (p && form.id === 'single') { const { vals } = writeValues(S.wType); p.textContent = JSON.stringify({ resource: { [S.wType]: { [S.wLabel || '<name>']: vals } } }, null, 2); } }
  else if (el.dataset.wlabel !== undefined) { S.wLabel = el.value.trim(); }
  else if (el.dataset.search !== undefined) { S.search = el.value; $('catalog').innerHTML = catalogHTML(); }
  else if (el.dataset.wsearch !== undefined) { S.wsearch = el.value; $('wcatalog').innerHTML = writeCatalogHTML(); }
  else if (el.dataset.csvtext !== undefined) { S.csvText = el.value; S.csvName = S.csvName || 'pasted.csv'; const o = curOp(); $('csvResult').innerHTML = csvResultHTML(o); $('output').innerHTML = readOutputHTML(); const b = $('csvbox'); if (b) { b.classList.toggle('need', !S.csvText.trim()); b.classList.toggle('has', !!S.csvText.trim()); } }
  else if (el.dataset.never !== undefined) { const d = $('nk_exp'); if (d) d.disabled = el.checked; }
  else if (el.dataset.ack !== undefined) { S.ackUnexpected = el.checked; $('woutput').innerHTML = writeOutputHTML(); }
  else if (el.id === 'confirmName') { const b = $('applyBtn'); if (b) b.disabled = el.value.trim() !== acct(S.acct).name; }
});
document.addEventListener('toggle', e => { if (!e.target.dataset) return; if (e.target.dataset.more !== undefined) S.moreOpen = e.target.open; if (e.target.dataset.moreread !== undefined) S.moreRead = e.target.open; if (e.target.dataset.readsec !== undefined) S.readOpen[e.target.dataset.readsec] = e.target.open; }, true);
document.addEventListener('change', e => { const el = e.target; if (el.dataset.csvfile !== undefined && el.files && el.files[0]) readFile(el.files[0]); });
// Ctrl+A / Cmd+A after clicking in the results pane selects just the results, not the whole page.
document.addEventListener('mousedown', e => { S.inOut = !!(e.target.closest && e.target.closest('.pane.out')); }, true);
document.addEventListener('keydown', e => {
  if ((e.ctrlKey || e.metaKey) && (e.key === 'a' || e.key === 'A') && S.inOut && !/^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName) && $('modal').hidden) {
    const pane = document.querySelector('.pane.out'), el = pane && (pane.querySelector('.tbl-wrap, pre.code, pre.log') || pane);
    if (el) { e.preventDefault(); const r = document.createRange(); r.selectNodeContents(el); const sel = window.getSelection(); sel.removeAllRanges(); sel.addRange(r); return; }
  }
  if (S.picker && e.key === 'Escape') { S.picker = null; S.pickerQ = ''; render(); return; }
  if (S.picker && e.key === 'Enter' && e.target.dataset.pickq !== undefined) { e.preventDefault(); const b = document.querySelector('#pk-list .pk-name'); if (b) b.click(); return; }
  if (e.key === 'Escape') { if (S.lockPop) { S.lockPop = false; render(); } else if (!$('modal').hidden) closeModal(); else if (S.outMax) { setOutMax(null); render(); } } });
document.addEventListener('dragover', e => { e.preventDefault(); const z = e.target.closest && e.target.closest('[data-dropzone]'); if (z) z.classList.add('over'); });
document.addEventListener('dragleave', e => { const z = e.target.closest && e.target.closest('[data-dropzone]'); if (z) z.classList.remove('over'); });
document.addEventListener('drop', e => { e.preventDefault(); const z = e.target.closest && e.target.closest('[data-dropzone]'); if (!z) return; z.classList.remove('over'); const f = e.dataTransfer.files[0]; if (f) readFile(f); });
const UPLOAD_ACCEPT = '.csv,.xlsx,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
// A CSV as text; an Excel file's Rows sheet (or first sheet) turned into CSV text.
async function fileToText(f) {
  if (/\.xlsx$/i.test(f.name) || /spreadsheetml/.test(f.type)) { const rows = await CTFC_XLSX.readRows(await f.arrayBuffer()); return rows.map(r => r.map(csvEsc).join(',')).join('\n') + '\n'; }
  if (/\.xls$/i.test(f.name)) throw new Error('Old .xls files can’t be read. Save it as .xlsx or CSV and upload that.');
  return f.text();
}
async function readFile(f) { if (S.mode === 'write' && S.wmode === 'template' && S.trun && S.view === 'run') return readRunCsv(f); if (S.mode === 'write' && S.view === 'run' && S.wInput === 'csv') return readSingleCsv(f); try { S.csvText = await fileToText(f); S.csvName = f.name; S.out = null; render(); toast(`Loaded ${f.name}`); } catch (e) { toast(e.message); } }

/* ---------- start ---------- */
(async function init() {
  render();
  try {
    await refreshState();
    render();
    const getJSON = u => fetch(u).then(r => r.ok ? r.json() : null).catch(() => null);
    const [cat, enums, geo, inputs] = await Promise.all([fetch('/catalog/read.json').then(r => r.json()), getJSON('/catalog/enums.json'), getJSON('/catalog/geo.json'), getJSON('/catalog/inputs.json'), loadSchema()]);
    S.catalog = cat; S.enums = enums; S.geo = geo; S.inputs = inputs;
    if (!accounts().length) S.view = 'run';
    render();
  } catch (e) { $('main').innerHTML = `<div class="page"><div class="callout bad"><b>Could not start.</b><p>${esc(e.message)}</p></div></div>`; }
})();

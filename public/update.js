'use strict';
// "Update available" bar and the Updates row under Setup. Loaded after app.js.
S.upd = null; S.updHide = false; S.updBusy = null;

async function loadUpdate(force) {
  try { if (force) await api('POST', '/api/update/check'); S.upd = await api('GET', '/api/update'); } catch (e) { }
  if (S.st) render();
}
function updAvailable() {
  const u = S.upd, l = u && u.last; if (!l || !l.ok || !l.available) return null;
  const skip = S.st && S.st.settings && S.st.settings.updateSkip;
  return skip === l.latest ? null : l;
}
function updBarHTML() {
  if (S.updBusy) return `<div class="updbar busy" role="status"><span class="upd-dot"></span><b>${esc(S.updBusy)}</b></div>`;
  const l = updAvailable(); if (!l || S.updHide) return '';
  return `<div class="updbar" role="status"><span class="upd-dot"></span><span><b>Update available: ${esc(l.latest)}</b> <span class="upd-sub">You have ${esc(l.current)}.</span></span>
    <span class="upd-btns"><button class="btn sm" data-act="upd-notes">What's new</button><button class="btn sm primary" data-act="upd-apply">Update now</button><button class="btn sm ghost" data-act="upd-later">Later</button></span></div>`;
}
function updNotesHTML(l) {
  if (!l.notes || !l.notes.length) return '<p class="muted">No change notes for this version.</p>';
  return l.notes.map(n => `<div class="upd-note"><h3>${esc(n.version)}${n.date ? ` <span class="muted">${esc(n.date)}</span>` : ''}</h3><ul>${n.items.map(i => `<li>${esc(i)}</li>`).join('')}</ul></div>`).join('');
}
function updModal() {
  const l = updAvailable() || (S.upd && S.upd.last), u = S.upd;
  const how = u.kind === 'git' ? 'This copy was cloned with Git, so the update runs <span class="mono">git pull</span>.' : 'This copy was downloaded, so the update downloads the new files from GitHub and replaces the changed ones.';
  return `<div class="modal-h"><h2>Update to ${esc(l.latest)}</h2><button class="btn ghost sm" data-act="m-close">Close</button></div>
  <div class="modal-b"><p class="m0">You have ${esc(l.current)}. ${how}</p>
    <div class="upd-notes">${updNotesHTML(l)}</div>
    <div class="callout plain"><b>What stays the same</b><p>Your accounts, keys, templates and Terraform state are kept: they live in your data folder, not in the app folder. The console restarts by itself, and this page reloads. A plan waiting for approval is discarded.</p></div></div>
  <div class="modal-f"><button class="btn ghost" data-act="upd-skip">Skip this version</button><button class="btn ghost" data-act="m-close">Not now</button><button class="btn primary" data-act="upd-apply">Update now</button></div>`;
}
function updSetupRowHTML() {
  const u = S.upd; if (!u) return '';
  const l = u.last, auto = u.auto !== false, r = u.repo;
  let line = '<span class="muted">Not checked yet.</span>';
  if (l && !l.ok) line = `<span class="st-warn">Couldn't check: ${esc(l.error)}</span>`;
  else if (l && l.available) line = `<span><b>${esc(l.latest)} is available.</b> <button class="linkbtn" data-act="upd-notes">What's new</button></span>`;
  else if (l) line = `<span>You have the latest version.</span>`;
  return `<div class="row"><b>Updates</b><div><span class="pill ${l && l.ok && !l.available ? 'st-ok' : l && l.available ? 'st-warn' : ''}">Version ${esc(u.current)}</span>${line}
    <span class="tagline">${u.kind === 'git' ? 'Installed with Git: updates run git pull.' : 'Downloaded copy: updates download the changed files from GitHub.'} From ${r ? `<a href="${esc(r.url)}" target="_blank" rel="noopener">${esc(r.slug)}</a>` : 'no repository set'}${l ? ` · last checked ${fmtWhen(l.checked)}` : ''}.</span>
    <div class="inline"><button class="btn sm" data-act="upd-check"${S.updChecking ? ' disabled' : ''}>${S.updChecking ? 'Checking…' : 'Check now'}</button>${l && l.available ? '<button class="btn sm primary" data-act="upd-apply">Update now</button>' : ''}
      <label class="chk"><input type="checkbox" data-updauto${auto ? ' checked' : ''}> Check for updates automatically (at start and every 6 hours)</label></div></div></div>`;
}
// After the update the server restarts with a new session; reload once it answers again.
async function waitForRestart(target) {
  const old = document.querySelector('meta[name="console-token"]').content, t0 = Date.now();
  while (Date.now() - t0 < 90000) {
    await new Promise(r => setTimeout(r, 1200));
    try { const h = await (await fetch('/index.html', { cache: 'no-store' })).text(); const m = /console-token" content="([a-f0-9]+)"/.exec(h); if (m && m[1] !== old) { location.reload(); return; } } catch (e) { }
  }
  S.updBusy = null; render();
  openModal(`<div class="modal-h"><h2>Updated to ${esc(target)}</h2></div><div class="modal-b"><p>The new version is installed, but the console didn't start again by itself. Close the console window and run <span class="mono">start.bat</span> (Mac: <span class="mono">bash start.sh</span>) again.</p></div><div class="modal-f"><button class="btn" data-act="m-close">OK</button></div>`);
}

Object.assign(ACT, {
  'upd-notes': () => { if (!S.upd || !S.upd.last) return false; openModal(updModal()); return false; },
  'upd-later': () => { S.updHide = true; },
  'upd-skip': async () => { const v = S.upd.last.latest; closeModal(); const r = await api('POST', '/api/settings', { updateSkip: v }); S.st.settings = { ...S.st.settings, ...r.settings }; toast(`Skipped ${v}. You'll be told about the next version.`); },
  'upd-check': async () => { S.updChecking = true; render(); await loadUpdate(true); S.updChecking = false; render(); const l = S.upd && S.upd.last; toast(!l ? 'Checked.' : !l.ok ? "Couldn't check for updates." : l.available ? `${l.latest} is available.` : 'You have the latest version.'); },
  'upd-apply': async () => {
    const l = S.upd && S.upd.last; if (!l) return false;
    if (S.wbusy) { toast('Wait for Terraform to finish first.'); return false; }
    closeModal(); S.updBusy = `Installing ${l.latest}…`; render();
    try {
      const r = await api('POST', '/api/update/apply');
      S.updBusy = `Installed ${r.to}. Restarting the console…`; render();
      waitForRestart(r.to);
    } catch (e) {
      S.updBusy = null; render();
      openModal(`<div class="modal-h"><h2>The update didn't install</h2><button class="btn ghost sm" data-act="m-close">Close</button></div><div class="modal-b"><p>Nothing was changed. The reason:</p><pre class="log">${esc(e.message)}</pre></div><div class="modal-f"><button class="btn" data-act="m-close">OK</button></div>`);
    }
    return false;
  }
});
document.addEventListener('change', async e => {
  if (e.target.dataset && e.target.dataset.updauto !== undefined) {
    const r = await api('POST', '/api/settings', { updateCheck: e.target.checked }); S.st.settings = { ...S.st.settings, ...r.settings };
    if (S.upd) S.upd.auto = e.target.checked; toast(e.target.checked ? 'Automatic update checks are on.' : 'Automatic update checks are off.');
  }
});
loadUpdate(false);
setInterval(() => loadUpdate(false), 10 * 60 * 1000);

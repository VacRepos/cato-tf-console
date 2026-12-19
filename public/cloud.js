// Cloud vSocket sites: cloud credentials per account (Accounts & keys), the vSocket
// modules in Write mode, cloud deployments on States, and the cloud setup guide.
'use strict';
const CM = window.CloudModules;
const CLOUD_ICON = { aws: 'AWS', azure: 'Azure', gcp: 'GCP' };
const credsOf = acctId => ((S.st && S.st.clouds) || []).filter(c => c.acct === acctId);
const credById = id => ((S.st && S.st.clouds) || []).find(c => c.id === id);
const cloudName = c => CM.CLOUDS[c].name;
const isCloudType = t => String(t || '').startsWith('cloud:');
function credLine(c) {
  const i = c.info || {};
  if (c.cloud === 'aws') return `Access key <span class="mono">${esc(i.keyPrefix || 'AKIA')}…${esc(i.keyTail || '')}</span>${i.account ? ` · AWS account <span class="mono">${esc(i.account.replace(/(\d{4})(?=\d)/g, '$1 '))}</span>` : ''}${i.user ? ` · ${esc(i.user)}` : ''}${i.region ? ` · default region <span class="mono">${esc(i.region)}</span>` : ''}`;
  if (c.cloud === 'azure') return `Client secret <span class="mono">…${esc(i.secretTail || '')}</span> · subscription ${i.subscription ? `“${esc(i.subscription)}” ` : ''}<span class="mono">…${esc(i.subTail || '')}</span> · tenant <span class="mono">…${esc(i.tenantTail || '')}</span>${i.region ? ` · default region <span class="mono">${esc(i.region)}</span>` : ''}`;
  return `Project <span class="mono">${esc(i.project || '')}</span> · <span class="mono">${esc(i.email || '')}</span> · key …${esc(i.keyTail || '')}${i.region ? ` · default region <span class="mono">${esc(i.region)}</span>` : ''}`;
}
function credExpiry(c) {
  if (!c.expires) return null;
  const d = Math.round((new Date(c.expires + 'T12:00:00') - new Date(today() + 'T12:00:00')) / 864e5);
  return { d, text: d < 0 ? `Secret expired ${fmtDate(c.expires)}` : d <= 30 ? `Secret expires in ${d} day${d === 1 ? '' : 's'}` : `Secret expires ${fmtDate(c.expires)}`, cls: d < 0 ? 'st-bad' : d <= 30 ? 'st-warn' : '' };
}
const mark = ok => ok === true ? '<span class="ck ok" aria-label="OK">✓</span>' : ok === false ? '<span class="ck bad" aria-label="Problem">✕</span>' : '<span class="ck warn" aria-label="Check">!</span>';
function checksHTML(t, c) {
  if (!t || !t.checks) return '';
  return `<ul class="cchecks">${t.checks.map(x => `<li>${mark(x.ok)}<span><b>${esc(x.what)}</b> <span class="muted">${esc(x.detail || '')}</span>${x.fix === 'azure-terms' && c ? ` <button class="linkbtn" data-act="cl-terms" data-id="${c.id}">Accept them now…</button>` : ''}</span></li>`).join('')}</ul>`;
}
function usedBy(c) { const st = S.tfstate && S.tfstate.acct === c.acct ? S.tfstate : null; return st && st.clouds ? st.clouds.filter(d => d.credId === c.id && d.resources.length).map(d => d.name) : null; }
function credCardHTML(c) {
  const t = c.lastTest, ex = credExpiry(c), busy = S.busyCred === c.id, used = usedBy(c);
  return `<article class="ccard">
    <span class="cbadge c-${c.cloud}">${CLOUD_ICON[c.cloud]}</span>
    <div class="cc-main"><div class="cc-top"><h3>${esc(c.name)}</h3>${t ? `<span class="pill ${t.ok ? 'st-ok' : t.signedIn ? 'st-warn' : 'st-bad'}">${t.ok ? 'Ready' : t.signedIn ? 'Needs attention' : 'Sign-in failed'}</span>` : '<span class="pill plain">Not tested</span>'}</div>
      <p class="cc-line">${credLine(c)}</p>
      <p class="cc-meta">${t ? `Tested ${fmtWhen(t.at)}${t.region ? ` in ${esc(t.region)}` : ''}` : 'Not tested yet'}${ex ? ` · <span class="${ex.cls}">${esc(ex.text)}</span>` : ''}${used ? ` · ${used.length ? `Used by ${used.map(esc).join(', ')}` : 'Not used yet'}` : ''} · Added ${fmtDate(c.created)}</p>
      ${t ? `<details class="cc-checks"${t.ok ? '' : ' open'}><summary>${t.ok ? 'What the test checked' : 'What needs attention'}</summary>${checksHTML(t, c)}</details>` : ''}
      <div class="kc-acts"><button class="btn sm" data-act="cl-test" data-id="${c.id}"${busy ? ' disabled' : ''}>${busy ? 'Testing…' : 'Test'}</button><button class="btn ghost sm" data-act="cl-edit" data-id="${c.id}">Edit</button><button class="btn ghost sm" data-act="cl-replace" data-id="${c.id}">Replace values</button><button class="btn ghost sm" data-act="cl-del" data-id="${c.id}">Remove</button></div>
    </div></article>`;
}
// Accounts & keys: the cloud credentials section of one account.
function cloudCredsHTML(a) {
  const list = credsOf(a.id);
  if (S.view === 'accounts' && (!S.tfstate || S.tfstate.acct !== a.id) && !S.tfstateFor) { S.tfstateFor = a.id; api('POST', '/api/tf/state', { acct: a.id }).then(st => { S.tfstate = { ...st, acct: a.id }; S.tfstateFor = null; render(); }).catch(() => { S.tfstateFor = null; }); }
  return `<section class="clouds-sec"><div class="cs-h"><div><h2>Cloud credentials <span class="muted">(${list.length})</span></h2><p class="tagline">For vSocket sites in your own AWS, Azure or Google Cloud account. Encrypted like your API keys and never shown again after you save them. Only ${esc(a.name)} can use them.</p></div>
    <div class="inline" style="width:auto"><button class="btn" data-act="cl-add" data-acct="${a.id}">+ Add cloud credentials</button><button class="btn ghost sm" data-act="open-guide" data-v="cloud">What do I need?</button></div></div>
    ${list.length ? `<div class="ccards">${list.map(credCardHTML).join('')}</div>` : '<div class="callout"><b>No cloud credentials yet.</b><p>Add them to deploy vSocket sites in AWS, Azure or Google Cloud from Write mode. The guide shows what to set up in each cloud first.</p></div>'}
  </section>`;
}

/* ---------- add / edit credentials ---------- */
let CMO = null;   // the credentials form in the modal
function credModalHTML() {
  const m = CMO, a = acct(m.acct), ed = m.id ? credById(m.id) : null, spec = CM.CLOUDS[m.cloud];
  const fields = m.mode === 'edit' ? spec.fields.filter(f => !f.secret && (f.k === 'region' || f.k === 'expires')) : spec.fields;
  const fieldHTML = f => {
    const v = m.values[f.k] ?? (ed && f.k === 'region' ? ed.info.region : ed && f.k === 'expires' ? ed.expires : f.def) ?? '', id = 'cm_' + f.k;
    let ctl;
    if (f.type === 'choice') ctl = `<select id="${id}" data-cm="${f.k}">${CM.REGIONS[m.cloud].map(([r, city]) => `<option value="${r}"${r === v ? ' selected' : ''}>${r} (${esc(city)})</option>`).join('')}</select>`;
    else if (f.type === 'file') ctl = `<label class="btn filebtn">⬆ Choose the key file (.json)<input type="file" accept=".json,application/json" data-cmfile hidden></label><span class="hint">${m.fileInfo ? `${esc(m.fileName)}: ${esc(m.fileInfo)}` : ed ? 'Leave empty to keep the saved key.' : 'No file yet.'}</span>`;
    else ctl = `<input id="${id}" data-cm="${f.k}" type="${f.secret ? 'password' : f.type === 'date' ? 'date' : 'text'}" class="mono" autocomplete="off" spellcheck="false" placeholder="${esc(m.mode === 'replace' && f.secret ? 'Leave empty to keep the saved value' : f.ph || '')}" value="${f.secret ? '' : esc(v)}">`;
    return `<div class="field${f.type === 'file' ? ' wide' : ''}"><label for="${id}">${esc(f.label)}${f.req && m.mode === 'add' ? '<span class="req">Required</span>' : ''}</label>${ctl}${f.hint ? `<div class="hint">${esc(f.hint)}</div>` : ''}</div>`;
  };
  const tabs = m.mode === 'add' ? `<div class="ctabs" role="tablist" aria-label="Cloud">${Object.keys(CM.CLOUDS).map(c => `<button role="tab" aria-selected="${c === m.cloud}" data-act="cm-cloud" data-v="${c}">${cloudName(c)}</button>`).join('')}</div>` : '';
  const title = m.mode === 'add' ? `Add cloud credentials to ${esc(a.name)}` : m.mode === 'edit' ? `Edit “${esc(ed.name)}”` : `Replace the values of “${esc(ed.name)}”`;
  return `<div class="modal-h"><h2>${title}</h2><button class="btn ghost sm" data-act="m-close">Close</button></div>
  <div class="modal-b">${tabs}
    ${m.mode === 'replace' ? '<p class="tagline">Type only what changed. Empty secret fields keep their saved value.</p>' : ''}
    <div class="form-grid">${m.mode !== 'replace' ? `<div class="field wide"><label for="cm_name">Name</label><input id="cm_name" data-cmname type="text" value="${esc(m.name ?? (ed ? ed.name : ''))}" placeholder="e.g. Lab ${esc(cloudName(m.cloud))} deployer"></div>` : ''}${fields.map(fieldHTML).join('')}</div>
    ${m.mode === 'add' ? `<p class="tagline">${m.cloud === 'aws' ? 'Use the access key of a dedicated IAM user for deployments, not your admin user.' : m.cloud === 'azure' ? 'An app registration with Contributor on the subscription, or on the resource group you deploy into.' : 'A service account with the roles Compute Admin and Service Account User in the project.'} <button class="linkbtn" data-act="m-guide" data-v="${m.cloud}">What does ${esc(cloudName(m.cloud))} need?</button></p>` : ''}
    <div id="m_err" class="err" role="alert">${esc(m.err || '')}</div></div>
  <div class="modal-f"><button class="btn ghost" data-act="m-close">Cancel</button><button class="btn" data-act="cm-save">${m.mode === 'add' ? 'Save' : 'Save changes'}</button><button class="btn primary" data-act="cm-save" data-test="1">${m.mode === 'add' ? 'Save and test' : 'Save and test'}</button></div>`;
}
function openCredModal(o) { CMO = { values: {}, ...o }; openModal(credModalHTML()); }
async function testCred(id, region) {
  S.busyCred = id; render();
  try { const r = await api('POST', `/api/clouds/${id}/test`, region ? { region } : {}); await refreshState(); toast(r.ok ? `${r.message}: ready` : r.signedIn ? `${r.message}: needs attention` : r.message); }
  catch (e) { toast(e.message); }
  S.busyCred = null; render();
}
Object.assign(ACT, {
  'cl-add': el => { openCredModal({ mode: 'add', acct: el.dataset.acct, cloud: 'aws' }); return false; },
  'cl-edit': el => { const c = credById(el.dataset.id); openCredModal({ mode: 'edit', acct: c.acct, cloud: c.cloud, id: c.id }); return false; },
  'cl-replace': el => { const c = credById(el.dataset.id); openCredModal({ mode: 'replace', acct: c.acct, cloud: c.cloud, id: c.id }); return false; },
  'cl-del': el => { const c = credById(el.dataset.id); openModal(confirmModal('Remove these cloud credentials?', `<b>${esc(c.name)}</b> (${esc(cloudName(c.cloud))}) is removed from this computer. Nothing changes in ${esc(cloudName(c.cloud))}: the key or secret stays valid there until you delete it in ${esc(cloudName(c.cloud))}.`, 'm-cl-del', `data-id="${c.id}"`, true, 'Remove')); return false; },
  'm-cl-del': async el => { closeModal(); try { await api('DELETE', '/api/clouds/' + el.dataset.id); await refreshState(); toast('Cloud credentials removed'); } catch (e) { toast(e.message); } },
  'cl-test': el => { testCred(el.dataset.id); return false; },
  'cl-terms': el => { const c = credById(el.dataset.id); openModal(confirmModal('Accept the Cato vSocket image terms in Azure?', `This accepts Azure Marketplace's terms for the Cato vSocket image (publisher catonetworks, offer cato_socket, plan public-cato-socket) in subscription ${esc(c.info.subscription || '…' + c.info.subTail)}, as <span class="mono">az vm image terms accept</span> does. It is needed once per subscription before a vSocket VM can be created there.`, 'm-cl-terms', `data-id="${c.id}"`, false, 'Accept the terms')); return false; },
  'm-cl-terms': async el => { closeModal(); S.busyCred = el.dataset.id; render(); try { const r = await api('POST', `/api/clouds/${el.dataset.id}/azure-terms`, {}); await refreshState(); toast(r.ok ? 'Terms accepted. The subscription is ready.' : 'Terms accepted.'); } catch (e) { toast(e.message); } S.busyCred = null; },
  'cm-cloud': el => { CMO = { ...CMO, cloud: el.dataset.v, values: {}, err: '', fileInfo: null, fileName: null }; modalBox().innerHTML = credModalHTML(); return false; },
  'm-guide': el => { closeModal(); S.guideCloud = el.dataset.v; S.guideSec = 'cloud'; S.view = 'guide'; },
  'cm-save': async el => {
    const m = CMO, body = { name: m.name, values: { ...m.values } };
    const box = $('m_err');
    try {
      let c;
      if (m.mode === 'add') { if (!body.values.region) body.values.region = CM.CLOUDS[m.cloud].fields.find(f => f.k === 'region').def; c = await api('POST', '/api/clouds', { acct: m.acct, cloud: m.cloud, ...body }); }
      else c = await api('POST', `/api/clouds/${m.id}/edit`, m.mode === 'edit' ? { name: m.name, values: { region: m.values.region, expires: m.values.expires } } : { values: body.values });
      closeModal(); await refreshState(); render();
      if (el.dataset.test) await testCred(c.id); else toast(m.mode === 'add' ? 'Saved. Press Test to check them.' : 'Saved');
    } catch (e) { if (box) box.textContent = e.message; m.err = e.message; }
    return false;
  }
});
document.addEventListener('input', e => {
  const el = e.target; if (!CMO) return;
  if (el.dataset.cm !== undefined) CMO.values[el.dataset.cm] = el.value;
  else if (el.dataset.cmname !== undefined) CMO.name = el.value;
});
document.addEventListener('change', e => {
  const el = e.target;
  if (el.dataset.cm !== undefined && CMO) CMO.values[el.dataset.cm] = el.value;
  if (el.dataset.cmfile !== undefined && el.files && el.files[0] && CMO) {
    const f = el.files[0], r = new FileReader();
    r.onload = () => { const text = String(r.result || ''); let k = null; try { k = JSON.parse(text); } catch (x) { } CMO.values.keyJson = text; CMO.fileName = f.name; CMO.fileInfo = k && k.client_email ? `service account ${k.client_email}, project ${k.project_id}` : 'this doesn’t look like a key file'; if (!CMO.name && k && k.project_id) CMO.name = `${k.project_id} deployer`; modalBox().innerHTML = credModalHTML(); };
    r.readAsText(f);
  }
  if (el.dataset.cfield !== undefined && S.cloudRun) { S.cloudRun.values[el.dataset.cfield] = el.type === 'checkbox' ? String(el.checked) : el.value; if (el.dataset.redraw !== undefined) render(); }
  if (el.dataset.ccred !== undefined && S.cloudRun) { cloudSetCred(el.value); render(); }
});

/* ---------- Write mode: cloud vSocket sites ---------- */
function cloudCatalogHTML(q) {
  const pick = ids => ids.map(id => ({ id, m: CM.MODULES[id] })).filter(x => !q || `${x.m.title} ${x.m.short} vsocket cloud ${x.m.cloud} ${cloudName(x.m.cloud)}${x.m.ha ? ' ha high availability secondary' : ''}`.toLowerCase().includes(q));
  const one = pick(CM.ORDER), ha = pick(CM.HA_ORDER), n = one.length + ha.length;
  if (!n) return '';
  const open = q || (S.openCats['w:cloud'] ?? (isCloudType(S.wType) || true));
  const item = x => `<button class="cat-item" data-act="cloud-type" data-id="${x.id}" aria-current="${S.wType === 'cloud:' + x.id}"><span class="cat-name">${esc(x.m.short)} <span class="cbadge sm c-${x.m.cloud}">${CLOUD_ICON[x.m.cloud]}</span></span><span class="cat-op">${esc(x.m.root)}</span></button>`;
  return `<div class="cat-group cloud-group"><button class="cat-toggle" data-act="cat-toggle" data-v="w:cloud" aria-expanded="${!!open}"><span>Cloud vSocket sites</span><span class="n">${n}</span></button>${open ? `<p class="cg-note">Each one deploys vSocket VMs in your cloud and their Cato site. “+ new” also builds the network around them; “in your” uses a network you already have.</p>
    ${one.length ? `<div class="cg-sub">One vSocket</div>${one.map(item).join('')}` : ''}
    ${ha.length ? `<div class="cg-sub">High availability · two vSockets</div>${ha.map(item).join('')}` : ''}` : ''}</div>`;
}
function cloudSetCred(id) {
  const R = S.cloudRun, c = credById(id), mod = CM.MODULES[R.mod]; R.cred = id;
  if (c) for (const f of mod.fields) if (f.fromCred && !R.touched[f.k] && c.info[f.fromCred]) R.values[f.k] = c.info[f.fromCred];
}
function cloudStart(modId) {
  const mod = CM.MODULES[modId], R = { mod: modId, name: '', values: {}, errs: {}, touched: {} };
  for (const f of mod.fields) if (f.def !== undefined && f.type !== 'routes') R.values[f.k] = f.def;
  S.cloudRun = R;
  const creds = credsOf(S.acct).filter(c => c.cloud === mod.cloud);
  if (creds.length) cloudSetCred((creds.find(c => c.lastTest && c.lastTest.ok) || creds[0]).id);
}
function cFieldHTML(f, R, mod) {
  const v = R.values[f.k] ?? '', err = R.errs[f.k], id = 'cf_' + f.k, cred = credById(R.cred);
  const label = `<label for="${id}">${esc(f.label)}${f.unit ? ` <span class="unit">(${esc(f.unit)})</span>` : ''}${f.req ? '<span class="req">Required</span>' : ''}</label>`;
  let ctl;
  if (f.type === 'choice') ctl = `<select id="${id}" data-cfield="${f.k}"${f.fromCred ? ' data-redraw' : ''}>${f.req || v ? '' : '<option value="">—</option>'}${!v && f.req ? '<option value="" selected>Pick one…</option>' : ''}${f.opts.map(o => `<option value="${esc(o.v)}"${o.v === v ? ' selected' : ''}>${esc(o.l)}</option>`).join('')}</select>`;
  else if (f.type === 'bool') ctl = `<label class="switch"><input type="checkbox" id="${id}" data-cfield="${f.k}" data-redraw${v === 'true' ? ' checked' : ''}><span>${v === 'true' ? 'On' : 'Off'}</span></label>`;
  else if (f.type === 'lines') ctl = `<textarea id="${id}" data-cfield="${f.k}" rows="3" class="mono" spellcheck="false" placeholder="${esc(f.ph || 'One per line')}">${esc(v)}</textarea>`;
  else {
    const list = f.listFrom && cred && cred.lastTest && cred.lastTest.lists ? cred.lastTest.lists[f.listFrom] || [] : [];
    ctl = `<input id="${id}" data-cfield="${f.k}" type="${f.type === 'number' ? 'number' : 'text'}" class="mono" autocomplete="off" spellcheck="false" placeholder="${esc(f.ph || '')}" value="${esc(v)}"${list.length ? ` list="${id}_l"` : ''}>${list.length ? `<datalist id="${id}_l">${list.map(x => `<option value="${esc(x)}">`).join('')}</datalist>` : ''}`;
  }
  const hint = f.listFrom && cred && cred.lastTest && cred.lastTest.lists && (cred.lastTest.lists[f.listFrom] || []).length ? `${f.hint} In ${esc(cred.lastTest.region || '')}: ${esc(cred.lastTest.lists[f.listFrom].join(', '))}.` : f.hint;
  return `<div class="field${f.type === 'lines' ? ' wide' : ''}${err ? ' has-err' : ''}">${label}${ctl}${err ? `<div class="err">${esc(err)}</div>` : hint ? `<div class="hint">${esc(hint)}</div>` : ''}</div>`;
}
function cRoutesHTML(f, R) {
  const n = Number(R.values[f.k + '#n'] || 0), cols = [['name', 'Name', 'e.g. Peered VPC'], ['subnet', 'Subnet', 'e.g. 10.50.0.0/16'], ['interface_index', 'Port', ''], ...(f.azure ? [['gateway', 'Gateway', 'LAN IP by default'], ['translated_subnet', 'Translated subnet', 'optional']] : [])];
  const rows = Array.from({ length: n }, (_, i) => `<div class="crow">${cols.map(([c, l, ph]) => { const k = `${f.k}[${i}].${c}`, v = R.values[k] ?? '', err = R.errs[k];
      return `<div class="field${err ? ' has-err' : ''}"><label for="cf_${esc(k)}">${l}</label>${c === 'interface_index' ? `<select id="cf_${esc(k)}" data-cfield="${esc(k)}">${['LAN1', 'LAN2'].map(p => `<option${p === (v || 'LAN1') ? ' selected' : ''}>${p}</option>`).join('')}</select>` : `<input id="cf_${esc(k)}" data-cfield="${esc(k)}" type="text" class="mono" placeholder="${esc(ph)}" value="${esc(v)}">`}${err ? `<div class="err">${esc(err)}</div>` : ''}</div>`; }).join('')}<button class="btn ghost sm" data-act="c-row-del" data-i="${i}" aria-label="Remove routed network ${i + 1}">Remove</button></div>`).join('');
  return `<div class="field wide"><span class="flabel">${esc(f.label)}</span>${rows}<div><button class="btn sm" data-act="c-row-add">+ Add a routed network</button></div><div class="hint">${esc(f.hint)}</div></div>`;
}
function cloudPreflightHTML(R, mod) {
  const c = credById(R.cred), region = CM.regionOf(R.mod, R.values), t = c && c.lastTest;
  if (!c) return `<div class="callout warn"><b>No ${esc(cloudName(mod.cloud))} credentials for ${esc(acct(S.acct).name)}.</b><p>Add them under Accounts &amp; keys first.</p><div class="btn-row"><button class="btn" data-act="cl-add" data-acct="${S.acct}">+ Add cloud credentials</button><button class="btn ghost sm" data-act="open-guide" data-v="cloud">What do I need?</button></div></div>`;
  const stale = mod.cloud === 'aws' && t && region && t.region !== region;
  return `<div class="cpre"><div class="out-head"><div class="out-title"><b>Before you plan</b><span class="out-meta">${t ? `${esc(c.name)} · tested ${fmtWhen(t.at)}${t.region ? ` in ${esc(t.region)}` : ''}` : `${esc(c.name)} · not tested yet`}</span></div><button class="btn ghost sm" data-act="c-test"${S.busyCred === c.id ? ' disabled' : ''}>${S.busyCred === c.id ? 'Testing…' : stale ? `Test in ${esc(region)}` : t ? 'Test again' : 'Test now'}</button></div>
    ${stale ? `<p class="tagline st-warn">The last test was in ${esc(t.region)}. Test again in ${esc(region)}: the image, key pairs and Elastic IPs are per region.</p>` : ''}
    ${t ? checksHTML(t, c) : '<p class="tagline">Testing checks the credentials and what this cloud account needs for a vSocket. It creates nothing.</p>'}
    ${mod.ha ? haPreflightHTML(mod, t, stale) : ''}
    <div class="ccreates"><b>What this creates</b><span><b>In Cato:</b> ${esc(mod.creates.cato)}.</span><span><b>In ${esc(cloudName(mod.cloud))}:</b> ${esc(mod.creates.cloud)}. ${esc(cloudName(mod.cloud))} bills these to your account.</span><span class="muted">On States it is one deployment. Destroy removes the VM and the Cato site together.</span></div></div>`;
}
// HA: what the credential test can't decide on its own, plus how the apply runs.
function haPreflightHTML(mod, t, stale) {
  const L = t && !stale && t.lists ? t.lists : null, rows = [];
  if (mod.cloud === 'aws') {
    if (L && L.zones) rows.push(L.zones.length >= 2 ? { ok: true, what: `${L.zones.length} availability zones in ${t.region}.`, detail: `The two vSockets go in ${L.zones.slice(0, 2).join(' and ')}.` } : { ok: false, what: `Only ${L.zones.length} availability zone in ${t.region}.`, detail: 'HA needs two. Pick another region.' });
    if (mod.eips && L && L.eipFree != null) rows.push(L.eipFree >= mod.eips ? { ok: true, what: `Elastic IPs: ${L.eipFree} free.`, detail: `HA needs ${mod.eips}.` } : { ok: null, what: `Needs ${mod.eips} Elastic IPs: ${L.eipFree} free.`, detail: 'Free some or ask AWS for a higher limit, or the apply stops part way.' });
    rows.push({ ok: null, what: 'Creates an IAM role for failover.', detail: 'The deployment user also needs IAM rights: create role, policy and instance profile, and pass role.' });
  } else rows.push({ ok: null, what: 'Creates a managed identity with role assignments for failover.', detail: 'The app needs Owner or User Access Administrator (role assignments) as well as Contributor.' });
  return `<ul class="cchecks">${rows.map(x => `<li>${mark(x.ok)}<span><b>${esc(x.what)}</b> <span class="muted">${esc(x.detail)}</span></span></li>`).join('')}</ul>
    <div class="callout warn ha-time"><b>Takes about 20–30 minutes.</b><p>The console applies it in steps: the primary vSocket first, then it waits until the primary is connected, adds the secondary in Cato, and creates the secondary. It shows each step while it runs. Keep the console running until it’s done; if it stops, use Finish deployment on States.</p></div>`;
}
function cloudWriteHTML() {
  const modId = S.wType.slice(6), mod = CM.MODULES[modId];
  if (!S.cloudRun || S.cloudRun.mod !== modId) cloudStart(modId);
  const R = S.cloudRun, creds = credsOf(S.acct).filter(c => c.cloud === mod.cloud), groups = [...new Set(mod.fields.map(f => f.group))];
  const nameErr = R.errs._name;
  const form = `<section class="pane form" aria-label="Values"><div class="pane-h"><div><div class="eyebrow">Cloud vSocket site · Cato module</div><h2>${esc(mod.title)}</h2></div>${savedToolsHTML()}</div>${savedBannerHTML()}
    <p class="apiline"><span class="tag">Module</span><code>catonetworks/${esc(mod.root)}</code><a href="https://registry.terraform.io/modules/catonetworks/${esc(mod.root.replace(/^vsocket-/, 'vsocket-'))}/cato/latest" target="_blank" rel="noopener">Module docs ↗</a></p>
    <p class="tagline cblurb">${esc(mod.blurb)}</p>
    <div class="form-grid">
      <div class="field${nameErr ? ' has-err' : ''}"><label for="cf__name">Deployment name<span class="req">Required</span></label><input id="cf__name" data-cname type="text" class="mono" value="${esc(R.name)}" placeholder="e.g. aws_lab_ohio" autocomplete="off" spellcheck="false">${nameErr ? `<div class="err">${esc(nameErr)}</div>` : '<div class="hint">How this deployment is known here and on States. Letters, numbers, _ and -.</div>'}</div>
      <div class="field"><label for="cf__cred">${esc(cloudName(mod.cloud))} credentials<span class="req">Required</span></label>${creds.length ? `<select id="cf__cred" data-ccred>${creds.map(c => `<option value="${c.id}"${c.id === R.cred ? ' selected' : ''}>${esc(c.name)}${c.lastTest ? c.lastTest.ok ? '' : ' (needs attention)' : ' (not tested)'}</option>`).join('')}</select><div class="hint">From Accounts &amp; keys › Cloud credentials.</div>` : `<div class="hint">None saved for this account yet.</div><button class="btn sm" data-act="cl-add" data-acct="${S.acct}">+ Add cloud credentials</button>`}</div>
    </div>
    ${groups.map(g => { const fs = mod.fields.filter(f => f.group === g); return `<div class="cgroup"><h3>${esc(g)}</h3><div class="form-grid">${fs.map(f => f.type === 'routes' ? cRoutesHTML(f, R) : cFieldHTML(f, R, mod)).join('')}</div></div>`; }).join('')}
    <p class="tagline">The first plan downloads the ${esc(cloudName(mod.cloud))} Terraform provider into the console's cache (it can take a few minutes). Later plans reuse it.</p>
  </section>`;
  return `<div class="run">
    <section class="pane cat" aria-label="Resources">${catTogHTML('resource list')}${wmodeSegHTML()}<div class="pane-h"><h2>Terraform resources</h2><span class="count">${Object.keys(S.schema.resources).length + CM.ORDER.length + CM.HA_ORDER.length}</span></div><p class="src">From catonetworks/cato ${esc(S.schema.providerVersion || '')} and Cato's vSocket modules</p><input class="search" data-wsearch placeholder="Search resources…" value="${esc(S.wsearch)}" aria-label="Search resources"><div id="wcatalog">${writeCatalogHTML()}</div></section>
    ${form}
    ${outBackdropHTML()}<section class="pane out${outPaneClass()}" aria-label="Plan and apply">${S.plan || S.applied || S.wbusy || S.wErr ? '' : cloudPreflightHTML(R, mod)}<div id="woutput">${writeOutputHTML()}</div></section></div>`;
}
async function cloudPlan() {
  const R = S.cloudRun, mod = CM.MODULES[R.mod];
  R.errs = {};
  if (!/^[a-zA-Z_][a-zA-Z0-9_-]{0,63}$/.test(R.name)) R.errs._name = R.name ? 'Start with a letter or _, then letters, numbers, _ and -.' : 'Required';
  const local = CM.buildInputs(R.mod, R.values, { name: R.name || 'x', cred: { project: (credById(R.cred) || { info: {} }).info.project } }).errs;
  delete local._cred; Object.assign(R.errs, local);
  if (!R.cred) { toast(`Add ${cloudName(mod.cloud)} credentials for this account first.`); render(); return; }
  if (Object.keys(R.errs).length) { render(); toast('Fix the highlighted fields first.'); const e = document.querySelector('.pane.form .has-err'); if (e) e.scrollIntoView({ block: 'center' }); return; }
  S.wbusy = `Running terraform init and plan for ${mod.title}… The first time this downloads the ${cloudName(mod.cloud)} provider and can take a few minutes.`; S.wErr = null; S.plan = null; S.applied = null; S.ackUnexpected = false; render();
  try {
    const r = await api('POST', '/api/cloud/plan', { acct: S.acct, key: S.key, module: R.mod, name: R.name, cred: R.cred, values: R.values, ...savedPlanExtra() });
    if (r.ok) S.plan = r; else if (r.step === 'check') { Object.assign(R.errs, r.errs || {}); S.wErr = 'Some values need fixing (highlighted in the form).'; } else S.wErr = `Terraform ${r.step} failed:\n\n${r.output}`;
  } catch (e) { S.wErr = e.message; }
  S.wbusy = null; render();
}
const origPlan = ACT['w-plan'];
Object.assign(ACT, {
  'cloud-type': el => { if (S.plan) { toast('Apply or discard the current plan first.'); return false; } if (S.wEdit) { toast(`You're editing ${S.wEdit.address}. Press Cancel edit first.`); return false; } S.wType = 'cloud:' + el.dataset.id; S.applied = null; S.wErr = null; },
  'w-plan': el => { if (S.wmode !== 'template' && isCloudType(S.wType) && !S.wEdit) { cloudPlan(); return false; } return origPlan(el); },
  'c-row-add': () => { const R = S.cloudRun; R.values['routed_networks#n'] = String(Number(R.values['routed_networks#n'] || 0) + 1); },
  'c-row-del': el => { const R = S.cloudRun, i = Number(el.dataset.i), n = Number(R.values['routed_networks#n'] || 0), cols = ['name', 'subnet', 'interface_index', 'gateway', 'translated_subnet'];
    for (let j = i; j < n - 1; j++) for (const c of cols) R.values[`routed_networks[${j}].${c}`] = R.values[`routed_networks[${j + 1}].${c}`];
    for (const c of cols) delete R.values[`routed_networks[${n - 1}].${c}`]; R.values['routed_networks#n'] = String(Math.max(0, n - 1)); },
  'c-test': () => { const R = S.cloudRun; testCred(R.cred, CM.MODULES[R.mod].cloud === 'aws' ? CM.regionOf(R.mod, R.values) : undefined); return false; }
});
const origReset = ACT['w-reset'];
ACT['w-reset'] = el => { if (isCloudType(S.wType) && S.wmode !== 'template') { S.applied = null; S.wErr = null; S.cloudRun = null; return; } return origReset(el); };
document.addEventListener('input', e => {
  const el = e.target, R = S.cloudRun; if (!R) return;
  if (el.dataset.cname !== undefined) { R.name = el.value.trim(); if (R.errs._name) { delete R.errs._name; const f = el.closest('.field'); if (f) f.classList.remove('has-err'); } }
  else if (el.dataset.cfield !== undefined && el.tagName !== 'SELECT' && el.type !== 'checkbox') {
    R.values[el.dataset.cfield] = el.value; R.touched[el.dataset.cfield] = true;
    if (R.errs[el.dataset.cfield]) { delete R.errs[el.dataset.cfield]; const f = el.closest('.field'); if (f) { f.classList.remove('has-err'); const er = f.querySelector('.err'); if (er) er.remove(); } }
  }
});
document.addEventListener('change', e => { const el = e.target; if (el.dataset.cfield !== undefined && S.cloudRun) S.cloudRun.touched[el.dataset.cfield] = true; }, true);

/* ---------- States: cloud deployments ---------- */
function cloudStatesHTML(st, wr, busy) {
  const list = st.clouds || [];
  if (!list.length) return '';
  return list.map(d => { const c = credById(d.credId), mod = CM.MODULES[d.module] || { title: d.title || 'Cloud vSocket site', cloud: d.cloud };
    const unfinished = d.ha && d.complete === false && d.resources.length;
    return `<section class="st-group"><div class="st-group-h"><div><b>${esc(d.name)} <span class="cbadge sm c-${esc(d.cloud)}">${CLOUD_ICON[d.cloud] || ''}</span>${d.ha ? ' <span class="pill plain">HA</span>' : ''}${unfinished ? ' <span class="pill st-warn">Not finished</span>' : ''}</b><span class="muted">${esc(mod.title)}${d.siteName ? ` · site “${esc(d.siteName)}”` : ''}${d.region ? ` · ${esc(d.region)}` : ''} · ${c ? `credentials “${esc(c.name)}”` : '<span class="st-bad">its credentials were removed</span>'}${d.created ? ` · ${fmtWhen(d.created)}` : ''}</span>${unfinished ? '<span class="tagline st-warn">The step-by-step apply stopped part way. Finish deployment plans what’s missing and picks up where it stopped.</span>' : ''}</div>
      <div class="st-acts">${unfinished ? `<button class="btn sm" data-act="cloud-resume" data-n="${esc(d.name)}"${!wr || busy || !c ? ' disabled' : ''}>Finish deployment…</button>` : ''}<button class="btn ghost sm" data-act="cloud-destroy" data-n="${esc(d.name)}"${!wr || busy || !c ? ' disabled' : ''}${!c ? ' title="Add credentials for this cloud account again first"' : ''}>Destroy all ${d.resources.length}…</button></div></div>
      <div class="tbl-wrap"><table class="tbl st-tbl"><thead><tr><th>Resource</th><th>Name</th><th>ID</th><th>Status</th></tr></thead><tbody>${d.resources.map(r => `<tr><td><code title="${esc(r.address)}">${esc(r.address.replace(/^module\.vsocket\.(module\.[^.]+\.)?/, ''))}</code></td><td>${esc(r.name || '—')}</td><td class="mono">${esc(r.id || '—')}</td><td>${r.tainted ? '<span class="pill st-bad plain">Tainted</span>' : '<span class="pill st-ok plain">In state</span>'}</td></tr>`).join('')}</tbody></table></div></section>`; }).join('');
}
Object.assign(ACT, {
  'cloud-resume': async el => {
    const name = el.dataset.n;
    S.wbusy = `Planning what’s left of ${name}…`; S.wErr = null; S.plan = null; S.applied = null; S.ackUnexpected = false; render();
    try { const r = await api('POST', '/api/cloud/plan-resume', { acct: S.acct, key: S.key, name }); if (r.ok) S.plan = r; else S.wErr = `Terraform ${r.step} failed:\n\n${r.output}`; }
    catch (e) { S.wErr = e.message; }
    S.wbusy = null; render(); return false;
  },
  'cloud-destroy': async el => {
    const name = el.dataset.n;
    S.wbusy = `Planning destroy of ${name}…`; S.wErr = null; S.plan = null; S.applied = null; S.ackUnexpected = false; render();
    try { const r = await api('POST', '/api/cloud/plan-destroy', { acct: S.acct, key: S.key, name }); if (r.ok) S.plan = r; else S.wErr = `Terraform ${r.step} failed:\n\n${r.output}`; }
    catch (e) { S.wErr = e.message; }
    S.wbusy = null; render(); return false;
  }
});

/* ---------- the cloud guide ---------- */
const GUIDE = {
  aws: { once: [
      ['Subscribe to the Cato vSocket image', 'AWS Marketplace › Discover products › “Cato Networks Virtual Socket” › View purchase options › Subscribe. Without it the VM can’t be launched. Do it in the AWS account you deploy into.'],
      ['Make an IAM user for deployments', 'Not your admin user. It needs rights to create VPCs, subnets, internet gateways, route tables, security groups, network interfaces, Elastic IPs, EC2 instances and encrypted EBS volumes, and to reboot instances. Reading service quotas is optional (the test uses it).'],
      ['Create an access key for that user', 'IAM › Users › the user › Security credentials › Create access key. Paste the key ID and secret straight into the console.'],
      ['Have an EC2 key pair, and room for 2 Elastic IPs, in the region', 'The module asks for an existing key pair by name. A new-VPC deployment uses 2 Elastic IPs (HA: 4); AWS allows 5 per region unless you asked for more.'],
      ['For HA vSockets: IAM rights too', 'HA creates an IAM role, policy and instance profile so the secondary can move the LAN route on failover. Give the deployment user iam:CreateRole, CreatePolicy, AttachRolePolicy, CreateInstanceProfile, AddRoleToInstanceProfile, PassRole and their delete/get/list counterparts. The region needs at least 2 availability zones.']],
    store: [['Access key ID', 'last 4 shown'], ['Secret access key', 'never shown again'], ['Session token', 'only for temporary keys'], ['Default region', 'e.g. us-east-2']],
    test: 'Test asks AWS who the key belongs to, then looks for the Cato image, key pairs and Elastic IPs in the region. It creates nothing. AWS checks the Marketplace subscription itself when the VM is created.',
    ask: [['New VPC', 'Region, site name and type, VPC range, management/WAN/LAN subnets, the vSocket’s three IPs, allowed inbound ranges, instance type, key pair.'], ['Existing VPC', 'Region, site name and type, VPC, the three network interfaces (management, WAN, LAN), LAN subnet and the vSocket’s LAN IP, instance type, key pair.'], ['HA, new VPC', 'As a new VPC, with three subnets and three IPs per vSocket (two zones).'], ['HA, existing VPC', 'Six network interfaces, the management/WAN subnet IDs, each zone’s LAN subnet ID, range and LAN IP, and the LAN route table ID.'], ['Optional', 'License ID, routed networks behind the vSocket.']],
    know: ['AWS keeps the first 4 addresses of every subnet, so none of the vSocket’s IPs can be one of them.', 'AWS sites have no VLAN or DHCP ranges.', 'Cato’s module reboots the VM once after creating it, with the AWS CLI. The console does that step itself through the EC2 API, so the AWS CLI isn’t needed.', 'HA takes 20–30 minutes: the console creates the primary, waits until it’s connected to Cato, adds the secondary in Cato, then creates and reboots the secondary. Cato’s module did those steps with shell commands; the console does them itself and shows each one.'] },
  azure: { once: [
      ['Accept the Cato vSocket image terms', 'Once per subscription. The credentials test offers to do it for you, or run this in Cloud Shell:', 'az vm image terms accept --publisher catonetworks --offer cato_socket --plan public-cato-socket'],
      ['Register an app (service principal)', 'Microsoft Entra ID › App registrations › New registration, for example “cato-vsocket-deploy”.'],
      ['Give it Contributor', 'On the subscription, or only on the resource group you deploy into. With only a resource group, name that group in every deployment.'],
      ['Create a client secret', 'The app › Certificates & secrets › New client secret. Copy its Value (not the Secret ID) and note when it expires.'],
      ['For HA vSockets: role assignments too', 'HA gives a managed identity “Virtual Machine Contributor” on the LAN network interfaces and subnet, so the app also needs Owner or User Access Administrator where you deploy. Contributor alone can’t create role assignments.']],
    store: [['Tenant ID', 'last 4 shown'], ['Subscription ID', 'last 4 shown'], ['Client (application) ID', 'last 4 shown'], ['Client secret', 'never shown again'], ['Secret expiry date', 'for the 30-day warning']],
    test: 'Test signs in with the secret, reads the subscription and your rights on it, and checks the image terms. It creates nothing.',
    ask: [['New VNet', 'Region, resource group (new or existing), VNet range, management/WAN/LAN subnets, the vSocket’s LAN IP, VM size, WAN bandwidth up and down.'], ['Existing VNet', 'Region, resource group, the three network interfaces by name (management, WAN, LAN), LAN subnet, the vSocket’s LAN IP, VM size, bandwidth.'], ['HA, new VNet', 'As a new VNet, with LAN IPs for both vSockets and a floating IP in the LAN subnet.'], ['HA, existing VNet', 'Resource group, VNet and LAN subnet names, LAN subnet range, floating IP, six network interfaces by name.'], ['Optional', 'License ID, routed networks, static range translation.']],
    know: ['Cato recommends applying Azure deployments one change at a time; the console does that for you (Terraform parallelism 1).', 'The module makes a random admin user and password for the VM. Terraform keeps them in the deployment’s state file in the console’s data folder on this computer.', 'Client secrets expire. A deployment can’t be changed or destroyed with an expired secret: replace the values first.'] },
  gcp: { once: [
      ['Turn on the Compute Engine API', 'In the project you deploy into: APIs & Services › Enable APIs › Compute Engine API.'],
      ['Make a service account for deployments', 'IAM & Admin › Service accounts › Create, for example “cato-deployer”. Give it the roles Compute Admin and Service Account User (the vSocket VM runs as the project’s default compute service account).'],
      ['Create a JSON key for it', 'The service account › Keys › Add key › JSON. Upload the file in the console, then delete the downloaded copy.']],
    store: [['Service account key', 'the whole file, never shown again'], ['Project ID', 'read from the key'], ['Default region', 'e.g. us-central1']],
    test: 'Test signs in with the key, reads the project, and checks the Compute Engine API is on and Cato’s image can be read. It creates nothing.',
    ask: [['New VPCs', 'Region and zone, site name, management/WAN/LAN subnets, the vSocket’s three IPs, who may reach the management address. Network and VM names are made from the deployment name.'], ['Existing VPCs', 'Region and zone, site name and type, the three networks and subnets, two reserved static addresses, LAN subnet range, the vSocket’s three IPs, machine type.'], ['Optional', 'License ID.']],
    know: ['The vSocket image comes from Cato’s public image project: nothing to subscribe to.', 'Cato’s module waited with a shell “sleep” before destroying the site; the console’s copy waits inside Terraform instead, so it works on Windows.'] }
};
function cloudGuideBody() {
  const c = S.guideCloud || 'aws', g = GUIDE[c];
  return `<p>Do part 1 once per cloud account. After that each deployment only asks for the values in part 3.</p>
    <div class="ctabs" role="tablist" aria-label="Cloud">${Object.keys(GUIDE).map(k => `<button role="tab" aria-selected="${k === c}" data-act="guide-cloud" data-v="${k}">${esc(CM.CLOUDS[k].long)}</button>`).join('')}</div>
    <section class="gsec"><h2>1 · In your ${esc(CM.CLOUDS[c].long)} account, once</h2><ol class="gsteps">${g.once.map(([t, d, cmd]) => `<li><b>${esc(t)}</b><span>${esc(d)}</span>${cmd ? `<span class="gcmd"><code>${esc(cmd)}</code><button class="btn ghost sm" data-act="copy-cmd" data-v="${esc(cmd)}">Copy</button></span>` : ''}</li>`).join('')}</ol></section>
    <div class="gcols"><section class="gsec"><h2>2 · What the console stores</h2><p class="tagline">Accounts &amp; keys › your account › Cloud credentials. Encrypted like your API keys.</p><dl class="gstore">${g.store.map(([k, v]) => `<dt>${esc(k)}</dt><dd>${esc(v)}</dd>`).join('')}</dl><p class="tagline">${esc(g.test)}</p></section>
      <section class="gsec"><h2>3 · What each deployment asks for</h2><dl class="gask">${g.ask.map(([k, v]) => `<dt>${esc(k)}</dt><dd>${esc(v)}</dd>`).join('')}</dl></section></div>
    <section class="gsec gknow"><h2>Good to know</h2><ul>${g.know.map(x => `<li>${esc(x)}</li>`).join('')}</ul></section>
    <div class="btn-row">${S.acct ? `<button class="btn primary" data-act="guide-add">+ Add ${esc(CM.CLOUDS[c].name)} credentials to ${esc(acct(S.acct).name)}</button>` : ''}</div>`;
}
Object.assign(ACT, {
  'guide-cloud': el => { S.guideCloud = el.dataset.v; },
  'open-guide': el => { S.guideSec = el.dataset.v || 'start'; S.view = 'guide'; },
  'guide-add': () => { openCredModal({ mode: 'add', acct: S.acct, cloud: S.guideCloud || 'aws' }); return false; },
  'copy-cmd': el => { copyText(el.dataset.v, 'Command copied'); return false; }
});

'use strict';
// Saved configs: the values someone typed into a Write form, kept under a name so they can be
// planned again later (after a destroy, in another account, or just to not type them twice).
// Stored in configs.json in the data folder. Never holds secrets: cloud credentials are saved by
// id (shown by name), and the browser leaves out fields the provider marks sensitive.
const crypto = require('crypto');
const store = require('./store');

const FILE = 'configs.json', KINDS = ['single', 'cloud', 'template'], MAX = 500, MAX_HISTORY = 30;
const all = () => store.readJSON(FILE, []);
const save = list => store.writeJSON(FILE, list);
const now = () => new Date().toISOString();
const uerr = (msg, status = 400) => Object.assign(new Error(msg), { status });

// Form values are flat: "path" -> string (rows use list[i].field and list#n).
function cleanValues(v) {
  const out = {};
  if (!v || typeof v !== 'object' || Array.isArray(v)) return out;
  for (const [k, x] of Object.entries(v)) {
    if (typeof k !== 'string' || k.length > 300 || /^(__proto__|constructor|prototype)$/.test(k)) continue;
    if (x === null || x === undefined) continue;
    if (typeof x === 'string') out[k] = x.slice(0, 20000);
    else if (typeof x === 'number' || typeof x === 'boolean') out[k] = String(x);
  }
  return out;
}
// Template runs keep one set of values per template item.
function cleanNested(v) {
  const out = {};
  if (!v || typeof v !== 'object' || Array.isArray(v)) return out;
  for (const [k, x] of Object.entries(v)) if (typeof k === 'string' && k.length <= 120 && !/^(__proto__|constructor|prototype)$/.test(k)) out[k] = cleanValues(x);
  return out;
}
const text = (s, n) => String(s == null ? '' : s).trim().slice(0, n);

function clean(b, acct) {
  const kind = String(b.kind || '');
  if (!KINDS.includes(kind)) throw uerr('Unknown kind of config.');
  const name = text(b.name, 120);
  if (!name) throw uerr('Give the config a name.');
  const type = text(b.type, 120);
  if (!type) throw uerr('Missing what the config is for.');
  return {
    name, notes: text(b.notes, 2000), kind, type, typeName: text(b.typeName, 160) || type,
    acct: b.scope === 'any' ? null : String(acct), fromAcct: String(acct),
    label: text(b.label, 64), credId: kind === 'cloud' ? text(b.credId, 64) || null : null,
    values: kind === 'template' ? cleanNested(b.values) : cleanValues(b.values),
    other: kind === 'template' ? cleanNested(b.other) : cleanValues(b.other),
    keepUpdated: b.keepUpdated !== false
  };
}
const visible = (c, acct) => c.acct === null || c.acct === String(acct);
function nameTaken(list, name, acct, exceptId) {
  const n = name.toLowerCase();
  return list.find(c => c.id !== exceptId && c.name.toLowerCase() === n && (visible(c, acct) || c.acct === null));
}
const log = (c, what) => { c.history = [...(c.history || []), { when: now(), what }].slice(-MAX_HISTORY); };

function list(acct) { return all().filter(c => visible(c, acct)); }
function get(id) { return all().find(c => c.id === id) || null; }
function create(b, acct, how) {
  const items = all();
  if (items.length >= MAX) throw uerr(`There are already ${MAX} saved configs. Delete some first.`);
  const c = clean(b, acct);
  if (nameTaken(items, c.name, acct)) throw uerr(`A saved config called “${c.name}” already exists. Pick another name, or open that one and save over it.`);
  const t = now();
  const full = { id: crypto.randomBytes(6).toString('hex'), ...c, created: t, updated: t, lastDeployed: null, lastDestroyed: null, auto: !!(how && how.auto), history: [] };
  log(full, how && how.what ? how.what : `Saved as “${c.name}”`);
  items.push(full); save(items);
  return full;
}
// Rename, notes, scope, keep-updated, or new values from the form ("Save" over it).
function update(id, b, acct) {
  const items = all(), c = items.find(x => x.id === id);
  if (!c || !visible(c, acct)) throw uerr('That saved config no longer exists.', 404);
  const changes = [];
  if (b.name !== undefined) {
    const name = text(b.name, 120); if (!name) throw uerr('Give the config a name.');
    if (nameTaken(items, name, acct, id)) throw uerr(`A saved config called “${name}” already exists.`);
    if (name !== c.name) { changes.push(`Renamed from “${c.name}”`); c.name = name; }
  }
  if (b.notes !== undefined) c.notes = text(b.notes, 2000);
  if (b.scope !== undefined) { const a = b.scope === 'any' ? null : String(acct); if (a !== c.acct) { changes.push(a === null ? 'Now usable in any account' : 'Now for this account only'); c.acct = a; } }
  if (b.keepUpdated !== undefined) c.keepUpdated = !!b.keepUpdated;
  if (b.values !== undefined) {
    c.values = c.kind === 'template' ? cleanNested(b.values) : cleanValues(b.values);
    if (b.other !== undefined) c.other = c.kind === 'template' ? cleanNested(b.other) : cleanValues(b.other);
    if (b.label !== undefined) c.label = text(b.label, 64);
    if (b.credId !== undefined && c.kind === 'cloud') c.credId = text(b.credId, 64) || null;
    c.fromAcct = String(acct); c.auto = false;
    changes.push('Saved new values from the form');
  }
  c.updated = now();
  for (const x of changes) log(c, x);
  save(items);
  return c;
}
function duplicate(id, name, acct) {
  const c = get(id);
  if (!c || !visible(c, acct)) throw uerr('That saved config no longer exists.', 404);
  return create({ ...c, name: name || `${c.name} (copy)`, scope: c.acct === null ? 'any' : 'account' }, acct, { what: `Copied from “${c.name}”` });
}
function remove(id, acct) {
  const items = all(), i = items.findIndex(x => x.id === id);
  if (i < 0 || !visible(items[i], acct)) throw uerr('That saved config no longer exists.', 404);
  const [c] = items.splice(i, 1); save(items);
  return c;
}
function removeAccount(acct) { save(all().filter(c => c.acct !== String(acct))); }

// After an apply that came from a saved config.
function deployed(id, acct, form, what) {
  const items = all(), c = items.find(x => x.id === id);
  if (!c || !visible(c, acct)) return null;
  c.lastDeployed = now(); c.updated = c.lastDeployed;
  if (c.keepUpdated && form) {
    c.values = c.kind === 'template' ? cleanNested(form.values) : cleanValues(form.values);
    if (form.other !== undefined) c.other = c.kind === 'template' ? cleanNested(form.other) : cleanValues(form.other);
    if (form.label) c.label = text(form.label, 64);
    if (form.credId && c.kind === 'cloud') c.credId = text(form.credId, 64);
    c.fromAcct = String(acct);
  }
  log(c, `${what}${c.keepUpdated && form ? '; saved values updated to what was deployed' : ''}`);
  save(items);
  return c;
}
// After a destroy: mark the configs it matches. match(c) decides which.
function destroyed(acct, match, what) {
  const items = all(), t = now(), hit = [];
  for (const c of items) if (visible(c, acct) && match(c)) { c.lastDestroyed = t; c.updated = t; log(c, what); hit.push(c); }
  if (hit.length) save(items);
  return hit;
}

// Deployed now? Worked out from the account's Terraform state every time.
function statusOf(c, view) {
  if (!view) return { deployed: false };
  if (c.kind === 'cloud') {
    const d = (view.clouds || []).find(x => x.name === c.label && x.module === c.type);
    return d && d.resources.length ? { deployed: true, where: `cloud deployment ${d.name}`, count: d.resources.length, unfinished: d.ha && d.complete === false } : { deployed: false };
  }
  const file = c.kind === 'template' ? `dep_${c.label}.tf.json` : `res_${c.label}.tf.json`;
  const g = (view.groups || []).find(x => x.file === file);
  const live = g ? g.resources.filter(r => r.status !== 'not-in-state') : [];
  if (c.kind === 'single' && g && !g.resources.some(r => r.address === `${c.type}.${c.label}`)) return { deployed: false };
  return live.length ? { deployed: true, where: c.kind === 'template' ? `deployment ${c.label}` : `${c.type}.${c.label}`, count: live.length } : { deployed: false };
}

module.exports = { list, get, create, update, duplicate, remove, removeAccount, deployed, destroyed, statusOf, visible };

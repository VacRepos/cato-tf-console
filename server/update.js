'use strict';
// Updates from GitHub. Checks the repo's main branch for a newer package.json version and
// shows what changed (CHANGELOG.md). Applying an update:
//  - Git install (folder has .git): git pull --ff-only, refused if you've changed files.
//  - ZIP install: downloads the main branch as a .tar.gz and copies the changed files over.
// Your data (keys, templates, Terraform state) lives outside the app folder and isn't touched.
// After an update the server exits with code 75; server/run.js starts it again.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFile, execFileSync } = require('child_process');

const APP_DIR = () => process.env.CTFC_APP_DIR || path.join(__dirname, '..');
const API = () => (process.env.CTFC_UPDATE_API || 'https://api.github.com').replace(/\/$/, '');
const BRANCH = 'main';
const SKIP = new Set(['.git', 'bin', 'runtime', 'node_modules', 'Claude outputs']);
const RESTART_CODE = 75;

const uerr = (m, status = 400) => Object.assign(new Error(m), { status });
function pkg(dir = APP_DIR()) { return JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8')); }
function localVersion() { return pkg().version; }
function repo() {
  const r = process.env.CTFC_UPDATE_REPO || String((pkg().repository || {}).url || pkg().repository || '');
  const m = /([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+?)(?:\.git)?$/.exec(r.replace(/^github:/, ''));
  return m ? { owner: m[1], name: m[2], slug: `${m[1]}/${m[2]}`, url: `https://github.com/${m[1]}/${m[2]}` } : null;
}
function cmpVersion(a, b) {
  const pa = String(a).split(/[.-]/).map(n => parseInt(n, 10) || 0), pb = String(b).split(/[.-]/).map(n => parseInt(n, 10) || 0);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) { const d = (pa[i] || 0) - (pb[i] || 0); if (d) return d > 0 ? 1 : -1; }
  return 0;
}
function has(cmd, args) { try { execFileSync(cmd, args, { stdio: 'ignore', timeout: 8000, windowsHide: true }); return true; } catch (e) { return false; } }
function installKind() { return fs.existsSync(path.join(APP_DIR(), '.git')) && has('git', ['--version']) ? 'git' : 'zip'; }

// A GitHub sign-in is only needed while the repo is private: GITHUB_TOKEN/GH_TOKEN, or the gh CLI's.
let tokenCache;
function token() {
  if (tokenCache !== undefined) return tokenCache;
  tokenCache = process.env.GITHUB_TOKEN || process.env.GH_TOKEN || '';
  if (!tokenCache && !process.env.CTFC_UPDATE_API) { try { tokenCache = execFileSync('gh', ['auth', 'token'], { encoding: 'utf8', timeout: 8000, windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] }).trim(); } catch (e) { tokenCache = ''; } }
  return tokenCache;
}
async function gh(p, accept = 'application/vnd.github+json', asBuffer = false) {
  const r = repo(); if (!r) throw uerr('No GitHub repository is set in package.json.');
  const headers = { Accept: accept, 'User-Agent': 'cato-tf-console', 'X-GitHub-Api-Version': '2022-11-28' };
  if (token()) headers.Authorization = `Bearer ${token()}`;
  let res;
  try { res = await fetch(`${API()}/repos/${r.slug}${p}`, { headers, redirect: 'follow', signal: AbortSignal.timeout(asBuffer ? 120000 : 15000) }); }
  catch (e) { throw uerr(`Couldn't reach GitHub (${e.cause ? e.cause.code || e.message : e.message}). Check your internet connection or proxy.`, 502); }
  if (res.status === 404) throw uerr(token() ? `GitHub says ${r.slug} doesn't exist or your GitHub account can't see it.` : `GitHub says ${r.slug} doesn't exist, or it's private. To get updates from a private repo, sign in once with: gh auth login`, 404);
  if (res.status === 401) throw uerr('Your GitHub sign-in was refused. Run gh auth login again.', 401);
  if (res.status === 403 || res.status === 429) throw uerr('GitHub is limiting requests right now. Try again in an hour.', 429);
  if (!res.ok) throw uerr(`GitHub answered HTTP ${res.status}.`, 502);
  return asBuffer ? Buffer.from(await res.arrayBuffer()) : res.text();
}

// "## 0.2.0 — 2026-12-10" headings with "- item" lines below.
function parseChangelog(md) {
  const out = []; let cur = null;
  for (const line of String(md || '').split(/\r?\n/)) {
    const h = /^##\s+v?(\d+\.\d+\.\d+[^\s]*)\s*(?:[—–-]\s*(.+))?$/.exec(line.trim());
    if (h) { cur = { version: h[1], date: (h[2] || '').trim(), items: [] }; out.push(cur); continue; }
    const it = /^[-*]\s+(.+)$/.exec(line.trim());
    if (cur && it) cur.items.push(it[1].replace(/\*\*/g, ''));
  }
  return out;
}

let last = null, checking = null;
function status() { return { current: localVersion(), kind: installKind(), repo: repo(), last }; }
async function check() {
  if (checking) return checking;
  checking = (async () => {
    const current = localVersion();
    try {
      const remotePkg = JSON.parse(await gh(`/contents/package.json?ref=${BRANCH}`, 'application/vnd.github.raw+json'));
      let notes = [];
      try { notes = parseChangelog(await gh(`/contents/CHANGELOG.md?ref=${BRANCH}`, 'application/vnd.github.raw+json')).filter(n => cmpVersion(n.version, current) > 0); } catch (e) { }
      last = { ok: true, checked: new Date().toISOString(), current, latest: remotePkg.version, available: cmpVersion(remotePkg.version, current) > 0, notes };
    } catch (e) {
      last = { ok: false, checked: new Date().toISOString(), current, error: e.message };
    }
    return last;
  })();
  try { return await checking; } finally { checking = null; }
}

function run(cmd, args, cwd, timeout = 180000) {
  return new Promise(resolve => execFile(cmd, args, { cwd, timeout, windowsHide: true, maxBuffer: 20 * 1024 * 1024 }, (err, stdout, stderr) =>
    resolve({ code: err ? (typeof err.code === 'number' ? err.code : 1) : 0, out: String(stdout || '') + String(stderr || '') + (err && typeof err.code !== 'number' ? err.message : '') })));
}

// Copies new or changed files from src over dst. Never deletes anything, never touches bin/ or .git.
function copyChanged(src, dst, changed = []) {
  for (const e of fs.readdirSync(src, { withFileTypes: true })) {
    if (SKIP.has(e.name)) continue;
    const s = path.join(src, e.name), d = path.join(dst, e.name);
    if (e.isDirectory()) { fs.mkdirSync(d, { recursive: true }); copyChanged(s, d, changed); continue; }
    if (!e.isFile()) continue;
    const nu = fs.readFileSync(s);
    if (fs.existsSync(d) && fs.readFileSync(d).equals(nu)) continue;
    fs.writeFileSync(d + '.ctfc-new', nu); fs.renameSync(d + '.ctfc-new', d);
    try { fs.chmodSync(d, fs.statSync(s).mode); } catch (e) { }
    changed.push(path.relative(APP_DIR(), d).replace(/\\/g, '/'));
  }
  return changed;
}

let applying = false;
async function apply() {
  if (applying) throw uerr('An update is already running.');
  applying = true;
  const dir = APP_DIR(), from = localVersion();
  try {
    if (installKind() === 'git') {
      // core.fileMode=false: a permission-only change (e.g. chmod +x start.sh on a Mac) is not an edit.
      const st = await run('git', ['-c', 'core.fileMode=false', 'status', '--porcelain', '--untracked-files=no'], dir);
      if (st.code !== 0) throw uerr('git status failed:\n' + st.out);
      if (st.out.trim()) {
        const files = st.out.trim().split(/\r?\n/).map(l => l.trim().replace(/^\S+\s+/, '').replace(/^"|"$/g, '')).filter(Boolean);
        throw uerr(`These app files were edited on this computer, and the update would overwrite them:\n${files.join('\n')}\n\nTo throw away those edits, run this in the app folder, then update again:\ngit checkout -- ${files.map(f => /\s/.test(f) ? `"${f}"` : f).join(' ')}`, 409);
      }
      const p = await run('git', ['-c', 'core.fileMode=false', 'pull', '--ff-only', 'origin', BRANCH], dir);
      if (p.code !== 0) throw uerr('git pull failed:\n' + p.out, 502);
      return { ok: true, kind: 'git', from, to: localVersion(), output: p.out.trim() };
    }
    if (!has('tar', ['--version'])) throw uerr('Updating a downloaded copy needs the tar tool (built into Windows 10+ and macOS). Download the new version from GitHub instead.');
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ctfc-update-'));
    try {
      const tgz = path.join(tmp, 'update.tar.gz'), out = path.join(tmp, 'x');
      fs.writeFileSync(tgz, await gh(`/tarball/${BRANCH}`, 'application/vnd.github+json', true));
      fs.mkdirSync(out);
      const x = await run('tar', ['-xzf', tgz, '-C', out], tmp);
      if (x.code !== 0) throw uerr('Could not unpack the update:\n' + x.out, 502);
      const top = fs.readdirSync(out, { withFileTypes: true }).filter(e => e.isDirectory());
      const root = top.length === 1 ? path.join(out, top[0].name) : out;
      let np; try { np = pkg(root); } catch (e) { throw uerr('The download does not look like the Cato TF Console.', 502); }
      if (np.name !== pkg().name) throw uerr('The download does not look like the Cato TF Console.', 502);
      const changed = copyChanged(root, dir);
      return { ok: true, kind: 'zip', from, to: np.version, changed };
    } finally { try { fs.rmSync(tmp, { recursive: true, force: true }); } catch (e) { } }
  } finally { applying = false; }
}

// Checks at startup and every 6 hours, unless turned off in Setup.
function schedule(enabled) {
  const go = () => { if (enabled()) check().catch(() => { }); };
  setTimeout(go, 4000).unref();
  setInterval(go, 6 * 3600 * 1000).unref();
}

module.exports = { status, check, apply, schedule, parseChangelog, cmpVersion, localVersion, repo, installKind, RESTART_CODE };

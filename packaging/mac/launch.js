'use strict';
// macOS app launcher. The app bundle holds the launcher, Node and a copy of the console.
// The console runs from a copy in ~/Library/Application Support/Cato TF Console/app, so in-app
// updates never change the signed bundle. A newer bundle (new .dmg) refreshes that copy.
// If the console is already running, this just opens it in the browser.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn, execFile } = require('child_process');

const SEED = path.join(__dirname, 'app');
const HOME = process.env.CTFC_APP_HOME || path.join(os.homedir(), 'Library', 'Application Support', 'Cato TF Console');
const APP = path.join(HOME, 'app');
const PORT = Number(process.env.CTFC_PORT || 8740);
const URL = `http://127.0.0.1:${PORT}/`;

const version = d => { try { return JSON.parse(fs.readFileSync(path.join(d, 'package.json'), 'utf8')).version; } catch (e) { return null; } };
function cmp(a, b) { const x = String(a).split('.').map(Number), y = String(b).split('.').map(Number); for (let i = 0; i < 3; i++) { if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0) ? 1 : -1; } return 0; }
function openBrowser() { if (!process.env.CTFC_NO_BROWSER) execFile('open', [URL], () => { }); }

async function running() {
  try { const r = await fetch(URL, { signal: AbortSignal.timeout(1500) }); return /console-token/.test(await r.text()); } catch (e) { return false; }
}

(async () => {
  if (await running()) { openBrowser(); return; }
  fs.mkdirSync(HOME, { recursive: true });
  const have = version(APP), seed = version(SEED);
  if (!have || cmp(seed, have) > 0) fs.cpSync(SEED, APP, { recursive: true, force: true }); // bin/ (Terraform) is kept
  const log = fs.openSync(path.join(HOME, 'console.log'), 'a');
  const child = spawn(process.execPath, [path.join(APP, 'server', 'run.js')], { cwd: APP, detached: true, stdio: ['ignore', log, log], env: { ...process.env } });
  child.unref();
})();

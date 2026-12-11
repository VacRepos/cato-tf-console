'use strict';
// Starts the console and starts it again after an in-app update (exit code 75).
// start.bat / start.sh run this file, so they never need to change for an update.
const { spawn } = require('child_process');
const path = require('path');
const RESTART = 75;
let child;
function start(first) {
  const env = { ...process.env };
  if (!first) { env.CTFC_NO_BROWSER = '1'; env.CTFC_RESTARTED = '1'; }
  child = spawn(process.execPath, [path.join(__dirname, 'index.js')], { stdio: 'inherit', env });
  child.on('exit', code => {
    if (code === RESTART) { console.log('\n  Updated. Starting the new version…\n'); setTimeout(() => start(false), 400); }
    else process.exit(code == null ? 0 : code);
  });
}
// Ctrl+C reaches both processes; let the server close and pass on its exit code.
process.on('SIGINT', () => { }); process.on('SIGTERM', () => { if (child) child.kill('SIGTERM'); });
start(true);

'use strict';
// API keys are encrypted with AES-256-GCM. The master key never sits on disk in the clear:
//  - Windows: protected with DPAPI for the current Windows user (via Windows PowerShell)
//  - macOS:   stored in the login Keychain
//  - Linux:   a 0600 file in the data folder (fallback)
// Decrypted keys only exist in memory for the length of one API call or Terraform run.
const crypto = require('crypto');
const fs = require('fs');
const { execFileSync } = require('child_process');
const store = require('./store');

let MASTER = null;
const SERVICE = 'CatoTFConsole';

function psRun(script, input) {
  return execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], {
    env: { ...process.env, CTFC_IN: input }, encoding: 'utf8', windowsHide: true, timeout: 30000
  }).trim();
}
const PS_PROTECT = "Add-Type -AssemblyName System.Security; $d=[Convert]::FromBase64String($env:CTFC_IN); $r=[System.Security.Cryptography.ProtectedData]::Protect($d,$null,[System.Security.Cryptography.DataProtectionScope]::CurrentUser); [Convert]::ToBase64String($r)";
const PS_UNPROTECT = "Add-Type -AssemblyName System.Security; $d=[Convert]::FromBase64String($env:CTFC_IN); $r=[System.Security.Cryptography.ProtectedData]::Unprotect($d,$null,[System.Security.Cryptography.DataProtectionScope]::CurrentUser); [Convert]::ToBase64String($r)";

function method() {
  if (process.env.CTFC_MASTER_KEY) return 'env';
  if (process.platform === 'win32') return 'dpapi';
  if (process.platform === 'darwin') return 'keychain';
  return 'file';
}

function loadMaster() {
  if (MASTER) return MASTER;
  const m = method();
  if (m === 'env') { MASTER = crypto.createHash('sha256').update(process.env.CTFC_MASTER_KEY).digest(); return MASTER; }
  if (m === 'dpapi') {
    const p = store.file('master.dpapi');
    if (fs.existsSync(p)) MASTER = Buffer.from(psRun(PS_UNPROTECT, fs.readFileSync(p, 'utf8').trim()), 'base64');
    else { MASTER = crypto.randomBytes(32); fs.writeFileSync(p, psRun(PS_PROTECT, MASTER.toString('base64')), { mode: 0o600 }); }
    return MASTER;
  }
  if (m === 'keychain') {
    try { MASTER = Buffer.from(execFileSync('security', ['find-generic-password', '-s', SERVICE, '-a', 'master', '-w'], { encoding: 'utf8' }).trim(), 'base64'); }
    catch (e) {
      MASTER = crypto.randomBytes(32);
      execFileSync('security', ['add-generic-password', '-U', '-s', SERVICE, '-a', 'master', '-w', MASTER.toString('base64')]);
    }
    return MASTER;
  }
  const p = store.file('master.key');
  if (fs.existsSync(p)) MASTER = Buffer.from(fs.readFileSync(p, 'utf8').trim(), 'base64');
  else { MASTER = crypto.randomBytes(32); fs.writeFileSync(p, MASTER.toString('base64'), { mode: 0o600 }); }
  return MASTER;
}

function encrypt(plain) {
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv('aes-256-gcm', loadMaster(), iv);
  const ct = Buffer.concat([c.update(String(plain), 'utf8'), c.final()]);
  return { v: 1, iv: iv.toString('base64'), tag: c.getAuthTag().toString('base64'), ct: ct.toString('base64') };
}

function decrypt(enc) {
  const d = crypto.createDecipheriv('aes-256-gcm', loadMaster(), Buffer.from(enc.iv, 'base64'));
  d.setAuthTag(Buffer.from(enc.tag, 'base64'));
  return Buffer.concat([d.update(Buffer.from(enc.ct, 'base64')), d.final()]).toString('utf8');
}

module.exports = { encrypt, decrypt, method, loadMaster };

'use strict';
// Local JSON storage. Single user, small data, so plain files with atomic writes.
const fs = require('fs');
const path = require('path');
const os = require('os');

const DATA_DIR = process.env.CTFC_DATA_DIR || (process.platform === 'win32'
  ? path.join(process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local'), 'CatoTFConsole')
  : path.join(os.homedir(), '.cato-tf-console'));

fs.mkdirSync(DATA_DIR, { recursive: true });

function file(name) { return path.join(DATA_DIR, name); }

function readJSON(name, fallback) {
  try { return JSON.parse(fs.readFileSync(file(name), 'utf8')); } catch (e) { return fallback; }
}

function writeJSON(name, value) {
  const p = file(name), tmp = p + '.tmp-' + process.pid;
  fs.writeFileSync(tmp, JSON.stringify(value, null, 2), { mode: 0o600 });
  fs.renameSync(tmp, p);
}

function appendHistory(entry) {
  const line = JSON.stringify({ ts: new Date().toISOString(), ...entry }) + '\n';
  fs.appendFileSync(file('history.jsonl'), line, { mode: 0o600 });
}

function readHistory(limit = 500) {
  try {
    const lines = fs.readFileSync(file('history.jsonl'), 'utf8').trim().split('\n').filter(Boolean);
    return lines.slice(-limit).reverse().map(l => { try { return JSON.parse(l); } catch (e) { return null; } }).filter(Boolean);
  } catch (e) { return []; }
}

module.exports = { DATA_DIR, file, readJSON, writeJSON, appendHistory, readHistory };

'use strict';
// Downloads the latest Node.js LTS of a major version for one platform, checks it against
// nodejs.org's SHASUMS256.txt, and writes the node binary to --out.
//   node packaging/fetch-node.js --platform win-x64|darwin-arm64|darwin-x64 --out build/node-win-x64
const fs = require('fs'), path = require('path'), crypto = require('crypto');
const { execFileSync } = require('child_process');
const unzip = require('../server/unzip');
const arg = n => { const i = process.argv.indexOf('--' + n); return i > 0 ? process.argv[i + 1] : undefined; };
const PLATFORM = arg('platform'), OUT = arg('out'), MAJOR = arg('major') || process.env.NODE_MAJOR || '24';
const DIST = (process.env.CTFC_NODE_DIST || 'https://nodejs.org/dist').replace(/\/$/, '');
async function get(u) { const r = await fetch(u); if (!r.ok) throw new Error(`${u}: HTTP ${r.status}`); return Buffer.from(await r.arrayBuffer()); }
(async () => {
  if (!PLATFORM || !OUT) throw new Error('Usage: --platform <win-x64|darwin-arm64|darwin-x64> --out <dir>');
  const index = JSON.parse(await get(`${DIST}/index.json`));
  const rel = index.find(v => v.lts && v.version.startsWith(`v${MAJOR}.`));
  if (!rel) throw new Error(`No LTS release of Node ${MAJOR} found.`);
  const v = rel.version, file = PLATFORM.startsWith('win') ? `node-${v}-${PLATFORM}.zip` : `node-${v}-${PLATFORM}.tar.gz`;
  const [pkg, sums] = await Promise.all([get(`${DIST}/${v}/${file}`), get(`${DIST}/${v}/SHASUMS256.txt`)]);
  const want = (sums.toString().split('\n').find(l => l.trim().endsWith('  ' + file)) || '').split(/\s+/)[0];
  const got = crypto.createHash('sha256').update(pkg).digest('hex');
  if (!want || want !== got) throw new Error(`Checksum mismatch for ${file}.`);
  fs.mkdirSync(OUT, { recursive: true });
  if (file.endsWith('.zip')) {
    const e = unzip.entries(pkg).find(x => /\/node\.exe$/.test(x.name));
    fs.writeFileSync(path.join(OUT, 'node.exe'), unzip.read(pkg, e));
  } else {
    const tgz = path.join(OUT, file); fs.writeFileSync(tgz, pkg);
    execFileSync('tar', ['-xzf', tgz, '-C', OUT, `node-${v}-${PLATFORM}/bin/node`]);
    fs.renameSync(path.join(OUT, `node-${v}-${PLATFORM}`, 'bin', 'node'), path.join(OUT, 'node'));
    fs.rmSync(path.join(OUT, `node-${v}-${PLATFORM}`), { recursive: true, force: true }); fs.unlinkSync(tgz);
    fs.chmodSync(path.join(OUT, 'node'), 0o755);
  }
  fs.writeFileSync(path.join(OUT, 'VERSION'), v);
  console.log(`Node ${v} for ${PLATFORM} → ${OUT} (sha256 ${got.slice(0, 12)}…)`);
})().catch(e => { console.error(e.message); process.exit(1); });

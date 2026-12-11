// Tests for the in-app Terraform download, the zip reader, the Node download for builds,
// and the installer staging + macOS launcher (run on Linux with a stand-in launcher).
const assert = require('assert');
const fs = require('fs'), os = require('os'), path = require('path'), http = require('http'), zlib = require('zlib'), crypto = require('crypto');
const { execFileSync, spawnSync } = require('child_process');
const ROOT = path.join(__dirname, '..');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ctfc-pkg-test-'));

// Tiny zip writer for the stand-in downloads.
function makeZip(files) {
  const locals = [], centrals = []; let off = 0;
  for (const [name, data, deflate] of files) {
    const body = deflate ? zlib.deflateRawSync(data) : data, n = Buffer.from(name), crc = zlib.crc32(data);
    const lh = Buffer.alloc(30); lh.writeUInt32LE(0x04034b50, 0); lh.writeUInt16LE(20, 4); lh.writeUInt16LE(deflate ? 8 : 0, 8); lh.writeUInt32LE(crc, 14); lh.writeUInt32LE(body.length, 18); lh.writeUInt32LE(data.length, 22); lh.writeUInt16LE(n.length, 26);
    const ch = Buffer.alloc(46); ch.writeUInt32LE(0x02014b50, 0); ch.writeUInt16LE(20, 4); ch.writeUInt16LE(20, 6); ch.writeUInt16LE(deflate ? 8 : 0, 10); ch.writeUInt32LE(crc, 16); ch.writeUInt32LE(body.length, 20); ch.writeUInt32LE(data.length, 24); ch.writeUInt16LE(n.length, 28); ch.writeUInt32LE(off, 42);
    locals.push(lh, n, body); centrals.push(ch, n); off += 30 + n.length + body.length;
  }
  const cd = Buffer.concat(centrals), end = Buffer.alloc(22); end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(files.length, 8); end.writeUInt16LE(files.length, 10); end.writeUInt32LE(cd.length, 12); end.writeUInt32LE(off, 16);
  return Buffer.concat([...locals, cd, end]);
}
const sha = b => crypto.createHash('sha256').update(b).digest('hex');
const plat = ({ win32: 'windows', darwin: 'darwin', linux: 'linux' })[process.platform] + '_' + ({ x64: 'amd64', arm64: 'arm64' })[process.arch];
const tfExe = process.platform === 'win32' ? 'terraform.exe' : 'terraform';
const tfZip = makeZip([['LICENSE.txt', Buffer.from('license'), false], [tfExe, Buffer.from('#!/bin/sh\necho fake terraform\n'.repeat(50)), true]]);
let badSum = false;
// Stand-in node dist: a darwin-x64 tarball and a win-x64 zip.
const nv = 'v24.9.9';
fs.mkdirSync(path.join(tmp, 'nd', `node-${nv}-darwin-x64`, 'bin'), { recursive: true });
fs.writeFileSync(path.join(tmp, 'nd', `node-${nv}-darwin-x64`, 'bin', 'node'), 'mac node');
execFileSync('tar', ['-czf', path.join(tmp, 'mac.tgz'), '-C', path.join(tmp, 'nd'), `node-${nv}-darwin-x64`]);
const nodeTgz = fs.readFileSync(path.join(tmp, 'mac.tgz')), nodeZip = makeZip([[`node-${nv}-win-x64/node.exe`, Buffer.from('win node'), true]]);

const srv = http.createServer((req, res) => {
  const u = req.url, send = b => { res.writeHead(200); res.end(b); };
  if (u === `/terraform/1.6.6/terraform_1.6.6_${plat}.zip`) return send(tfZip);
  if (u === '/terraform/1.6.6/terraform_1.6.6_SHA256SUMS') return send(`${badSum ? '0'.repeat(64) : sha(tfZip)}  terraform_1.6.6_${plat}.zip\nabc  other.zip\n`);
  if (u === '/node/index.json') return send(JSON.stringify([{ version: 'v25.0.0', lts: false }, { version: nv, lts: 'Krypton' }, { version: 'v24.1.0', lts: 'Krypton' }]));
  if (u === `/node/${nv}/node-${nv}-darwin-x64.tar.gz`) return send(nodeTgz);
  if (u === `/node/${nv}/node-${nv}-win-x64.zip`) return send(nodeZip);
  if (u === `/node/${nv}/SHASUMS256.txt`) return send(`${sha(nodeTgz)}  node-${nv}-darwin-x64.tar.gz\n${sha(nodeZip)}  node-${nv}-win-x64.zip\n`);
  res.writeHead(404); res.end();
});

(async () => {
  await new Promise(r => srv.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${srv.address().port}`;
  process.env.CTFC_TF_RELEASES = base + '/terraform';
  const tests = []; const t = (n, fn) => tests.push([n, fn]);
  const unzip = require('../server/unzip'), TI = require('../server/terraform-install');

  t('zip reader handles stored and deflated files', () => {
    const z = makeZip([['a.txt', Buffer.from('hello'), false], ['dir/b.bin', Buffer.from('x'.repeat(5000)), true]]), e = unzip.entries(z);
    assert.deepStrictEqual(e.map(x => x.name), ['a.txt', 'dir/b.bin']); assert.strictEqual(unzip.read(z, e[0]).toString(), 'hello'); assert.strictEqual(unzip.read(z, e[1]).length, 5000);
  });
  t('downloads Terraform, checks the checksum and installs it into bin/', async () => {
    const app = path.join(tmp, 'app1'); fs.mkdirSync(app);
    const r = await TI.install(app); assert.strictEqual(r.version, '1.6.6'); assert.strictEqual(r.sha256, sha(tfZip));
    const f = path.join(app, 'bin', tfExe); assert.ok(fs.existsSync(f)); assert.match(fs.readFileSync(f, 'utf8'), /fake terraform/);
    if (process.platform !== 'win32') assert.ok(fs.statSync(f).mode & 0o100, 'executable');
  });
  t('refuses a download that fails the checksum', async () => {
    const app = path.join(tmp, 'app2'); fs.mkdirSync(app); badSum = true;
    await assert.rejects(TI.install(app), /checksum/); badSum = false;
    assert.ok(!fs.existsSync(path.join(app, 'bin', tfExe)));
  });
  // The stand-in server runs in this process, so the download script must run without blocking it.
  const runAsync = (args, env) => new Promise((res, rej) => require('child_process').execFile(process.execPath, args, { env }, (e, so, se) => e ? rej(new Error(se || e.message)) : res(so)));
  t('build Node download picks the newest LTS of the major and checks it', async () => {
    const env = { ...process.env, CTFC_NODE_DIST: base + '/node' };
    await runAsync([path.join(ROOT, 'packaging', 'fetch-node.js'), '--platform', 'darwin-x64', '--out', path.join(tmp, 'nm'), '--major', '24'], env);
    assert.strictEqual(fs.readFileSync(path.join(tmp, 'nm', 'node'), 'utf8'), 'mac node'); assert.strictEqual(fs.readFileSync(path.join(tmp, 'nm', 'VERSION'), 'utf8'), nv);
    await runAsync([path.join(ROOT, 'packaging', 'fetch-node.js'), '--platform', 'win-x64', '--out', path.join(tmp, 'nw'), '--major', '24'], env);
    assert.strictEqual(fs.readFileSync(path.join(tmp, 'nw', 'node.exe'), 'utf8'), 'win node');
  });
  t('Windows staging has the app, Node, icon and shortcut script, but no tests', () => {
    const out = path.join(tmp, 'dist');
    execFileSync(process.execPath, [path.join(ROOT, 'packaging', 'build.js'), 'win', '--node', path.join(tmp, 'nw', 'node.exe'), '--out', out], { cwd: ROOT, stdio: 'pipe' });
    const st = path.join(out, 'win-stage');
    for (const f of ['runtime/node.exe', 'icon.ico', 'Cato TF Console.cmd', 'server/run.js', 'server/update.js', 'public/index.html', 'catalog/read.json', 'package.json', 'CHANGELOG.md']) assert.ok(fs.existsSync(path.join(st, f)), f);
    for (const f of ['test', 'docs', 'packaging', 'start.bat', 'CLAUDE.md']) assert.ok(!fs.existsSync(path.join(st, f)), f + ' should not ship');
    assert.match(fs.readFileSync(path.join(st, 'Cato TF Console.cmd'), 'utf8'), /\r\n/);
  });
  t('macOS app: first open copies the app and starts it, second open finds it running, Stop ends it', async () => {
    const out = path.join(tmp, 'dist');
    execFileSync(process.execPath, [path.join(ROOT, 'packaging', 'build.js'), 'mac', '--node-arm64', process.execPath, '--node-x64', process.execPath, '--out', out], { cwd: ROOT, stdio: 'pipe' });
    const exe = path.join(out, 'mac-stage', 'Cato TF Console.app', 'Contents', 'MacOS', 'Cato TF Console');
    assert.ok(fs.existsSync(path.join(out, 'mac-stage', 'Cato TF Console.app', 'Contents', 'Info.plist')));
    const home = path.join(tmp, 'apphome'), port = 18000 + Math.floor(Math.random() * 1000);
    const env = { ...process.env, CTFC_APP_HOME: home, CTFC_PORT: String(port), CTFC_DATA_DIR: path.join(tmp, 'data'), CTFC_NO_BROWSER: '1', CTFC_MASTER_KEY: 'pkgtest', CTFC_NO_UPDATE_CHECK: '1' };
    const r1 = spawnSync(exe, [], { env, timeout: 10000 }); assert.strictEqual(r1.status, 0, String(r1.stderr));
    assert.ok(fs.existsSync(path.join(home, 'app', 'server', 'run.js')), 'app copied out of the bundle');
    let html = '';
    for (let i = 0; i < 40 && !/console-token/.test(html); i++) { await new Promise(r => setTimeout(r, 250)); try { html = await (await fetch(`http://127.0.0.1:${port}/`)).text(); } catch (e) { } }
    assert.match(html, /console-token/, 'console started');
    const t0 = Date.now(), r2 = spawnSync(exe, [], { env, timeout: 10000 }); assert.strictEqual(r2.status, 0); assert.ok(Date.now() - t0 < 5000);
    const tok = /console-token" content="([a-f0-9]+)/.exec(html)[1];
    await fetch(`http://127.0.0.1:${port}/api/shutdown`, { method: 'POST', headers: { 'X-Console-Token': tok, 'Content-Type': 'application/json' }, body: '{}' });
    let down = false; for (let i = 0; i < 20 && !down; i++) { await new Promise(r => setTimeout(r, 250)); try { await fetch(`http://127.0.0.1:${port}/`); } catch (e) { down = true; } }
    assert.ok(down, 'console stopped');
    assert.match(fs.readFileSync(path.join(home, 'console.log'), 'utf8'), /Cato TF Console/);
  });

  let pass = 0, fail = 0; console.log('\nPackaging tests');
  for (const [n, fn] of tests) { try { await fn(); pass++; console.log('  ✓ ' + n); } catch (e) { fail++; console.log('  ✕ ' + n + '\n      ' + (e.stack || e.message).split('\n').slice(0, 3).join('\n      ')); } }
  console.log(`\n${pass} passed, ${fail} failed\n`);
  srv.close(); fs.rmSync(tmp, { recursive: true, force: true }); process.exit(fail ? 1 : 0);
})();

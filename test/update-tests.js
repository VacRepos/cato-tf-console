// Updater tests against a stand-in GitHub API, on a throwaway copy of the app.
const assert = require('assert');
const fs = require('fs'), os = require('os'), path = require('path'), http = require('http');
const { execFileSync } = require('child_process');

const ROOT = path.join(__dirname, '..');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ctfc-upd-test-'));
const app = path.join(tmp, 'app'), next = path.join(tmp, 'VacRepos-cato-tf-console-abc123');
const copy = (s, d) => { fs.mkdirSync(d, { recursive: true }); for (const e of fs.readdirSync(s, { withFileTypes: true })) { if (['.git', 'bin', 'node_modules'].includes(e.name)) continue; const a = path.join(s, e.name), b = path.join(d, e.name); e.isDirectory() ? copy(a, b) : fs.copyFileSync(a, b); } };
copy(ROOT, app); copy(ROOT, next);
const nextPkg = JSON.parse(fs.readFileSync(path.join(next, 'package.json'), 'utf8')); nextPkg.version = '9.9.0';
fs.writeFileSync(path.join(next, 'package.json'), JSON.stringify(nextPkg, null, 2));
fs.writeFileSync(path.join(next, 'public', 'new-file.js'), '// added upstream\n');
fs.writeFileSync(path.join(next, 'CHANGELOG.md'), '# Changelog\n\n## 9.9.0 — 2027-01-01\n- **Big** thing\n- Small thing\n\n## 0.0.1 — old\n- ancient\n');
execFileSync('tar', ['-czf', path.join(tmp, 'main.tar.gz'), '-C', tmp, path.basename(next)]);

let mode = 'ok', seenAuth = null;
const gh = http.createServer((req, res) => {
  seenAuth = req.headers.authorization || null;
  if (mode === 'private') { res.writeHead(404); return res.end('{}'); }
  const u = req.url;
  if (u.startsWith('/repos/VacRepos/cato-tf-console/contents/package.json')) { res.writeHead(200); return res.end(JSON.stringify(nextPkg)); }
  if (u.startsWith('/repos/VacRepos/cato-tf-console/contents/CHANGELOG.md')) { res.writeHead(200); return res.end(fs.readFileSync(path.join(next, 'CHANGELOG.md'))); }
  if (u === '/repos/VacRepos/cato-tf-console/tarball/main') { res.writeHead(302, { Location: '/codeload/main.tar.gz' }); return res.end(); }
  if (u === '/codeload/main.tar.gz') { res.writeHead(200, { 'Content-Type': 'application/gzip' }); return res.end(fs.readFileSync(path.join(tmp, 'main.tar.gz'))); }
  res.writeHead(404); res.end('{}');
});

(async () => {
  await new Promise(r => gh.listen(0, '127.0.0.1', r));
  process.env.CTFC_UPDATE_API = `http://127.0.0.1:${gh.address().port}`;
  process.env.CTFC_APP_DIR = app;
  delete process.env.GITHUB_TOKEN; delete process.env.GH_TOKEN;
  const U = require('../server/update.js');
  const tests = []; const t = (n, fn) => tests.push([n, fn]);
  t('compares versions', () => { assert.strictEqual(U.cmpVersion('0.10.0', '0.9.9'), 1); assert.strictEqual(U.cmpVersion('1.0.0', '1.0.0'), 0); assert.strictEqual(U.cmpVersion('0.2.0', '0.2.1'), -1); });
  t('reads the repo from package.json', () => assert.strictEqual(U.repo().slug, 'VacRepos/cato-tf-console'));
  t('a downloaded copy is a zip install', () => assert.strictEqual(U.installKind(), 'zip'));
  t('finds a newer version with its notes', async () => {
    const r = await U.check(); assert.ok(r.ok, r.error); assert.strictEqual(r.latest, '9.9.0'); assert.ok(r.available);
    assert.deepStrictEqual(r.notes.map(n => n.version), ['9.9.0']); assert.deepStrictEqual(r.notes[0].items, ['Big thing', 'Small thing']);
  });
  t('a private repo without a sign-in says how to sign in', async () => { mode = 'private'; const r = await U.check(); mode = 'ok'; assert.strictEqual(r.ok, false); assert.match(r.error, /gh auth login/); });
  t('sends a GitHub token when one is set', async () => { process.env.GITHUB_TOKEN = 'tok123'; delete require.cache[require.resolve('../server/update.js')]; const U2 = require('../server/update.js'); await U2.check(); delete process.env.GITHUB_TOKEN; assert.strictEqual(seenAuth, 'Bearer tok123'); });
  t('installs the update over a downloaded copy, keeping bin/', async () => {
    fs.mkdirSync(path.join(app, 'bin'), { recursive: true }); fs.writeFileSync(path.join(app, 'bin', 'terraform.exe'), 'keep me');
    fs.writeFileSync(path.join(app, 'my-notes.txt'), 'mine');
    const r = await U.apply(); assert.ok(r.ok); assert.strictEqual(r.to, '9.9.0');
    assert.ok(r.changed.includes('package.json') && r.changed.includes('public/new-file.js') && r.changed.includes('CHANGELOG.md'));
    assert.ok(!r.changed.includes('server/index.js'), 'unchanged files are not rewritten');
    assert.strictEqual(JSON.parse(fs.readFileSync(path.join(app, 'package.json'), 'utf8')).version, '9.9.0');
    assert.strictEqual(fs.readFileSync(path.join(app, 'bin', 'terraform.exe'), 'utf8'), 'keep me');
    assert.strictEqual(fs.readFileSync(path.join(app, 'my-notes.txt'), 'utf8'), 'mine');
  });
  t('after updating there is nothing newer', async () => { const r = await U.check(); assert.ok(r.ok); assert.strictEqual(r.available, false); });
  t('a Git install ignores permission changes but refuses to update over edited files', async () => {
    execFileSync('git', ['init', '-q', '-b', 'main'], { cwd: app }); execFileSync('git', ['-c', 'user.email=t@t', '-c', 'user.name=t', 'add', '-A'], { cwd: app }); execFileSync('git', ['-c', 'user.email=t@t', '-c', 'user.name=t', 'commit', '-qm', 'x'], { cwd: app });
    assert.strictEqual(U.installKind(), 'git');
    // A permission-only change (chmod +x) is not an edit: the update goes past the check (and then
    // fails only because this test repo has no GitHub remote).
    fs.chmodSync(path.join(app, 'README.md'), 0o755);
    await assert.rejects(U.apply(), e => /git pull failed/.test(e.message));
    fs.appendFileSync(path.join(app, 'README.md'), '\nedited');
    await assert.rejects(U.apply(), e => /edited on this computer/.test(e.message) && /git checkout -- README\.md/.test(e.message));
  });
  t('the launcher restarts the server after exit code 75', () => {
    const fake = path.join(tmp, 'runner'); fs.mkdirSync(path.join(fake, 'server'), { recursive: true });
    fs.copyFileSync(path.join(ROOT, 'server', 'run.js'), path.join(fake, 'server', 'run.js'));
    fs.writeFileSync(path.join(fake, 'server', 'index.js'), `const fs=require('fs'),f=${JSON.stringify(path.join(fake, 'n'))};const n=fs.existsSync(f)?+fs.readFileSync(f,'utf8'):0;fs.writeFileSync(f,String(n+1));console.log('run',n,process.env.CTFC_NO_BROWSER||'');process.exit(n===0?75:0);`);
    const out = execFileSync(process.execPath, [path.join(fake, 'server', 'run.js')], { encoding: 'utf8', env: { ...process.env, CTFC_NO_BROWSER: '' } });
    assert.match(out, /run 0 \n/); assert.match(out, /Updated\. Starting the new version/); assert.match(out, /run 1 1/);
  });

  let pass = 0, fail = 0; console.log('\nUpdater tests');
  for (const [n, fn] of tests) { try { await fn(); pass++; console.log('  ✓ ' + n); } catch (e) { fail++; console.log('  ✕ ' + n + '\n      ' + (e.stack || e.message).split('\n').slice(0, 3).join('\n      ')); } }
  console.log(`\n${pass} passed, ${fail} failed\n`);
  gh.close(); fs.rmSync(tmp, { recursive: true, force: true });
  process.exit(fail ? 1 : 0);
})();

'use strict';
// Builds the optional installers. The ZIP/Git install keeps working without any of this.
//   Windows: node packaging/build.js win --node <node.exe> [--compile]          -> dist/CatoTFConsole-Setup-<v>.exe
//   macOS:   node packaging/build.js mac --node-arm64 <node> --node-x64 <node> [--compile]
//              [--sign "Developer ID Application: …"] [--notarize]             -> dist/CatoTFConsole-<v>.dmg
// --compile needs Inno Setup (Windows) or Xcode command line tools (macOS); without it, only the
// staged folder is produced (useful for checking what goes in). Run from the repo root.
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const ROOT = path.join(__dirname, '..');
const target = process.argv[2];
const arg = n => { const i = process.argv.indexOf('--' + n); return i > 0 ? process.argv[i + 1] : undefined; };
const flag = n => process.argv.includes('--' + n);
const OUT = path.resolve(arg('out') || path.join(ROOT, 'dist'));
const VERSION = require('../package.json').version;
const run = (cmd, args, opts = {}) => { console.log('> ' + [cmd, ...args].join(' ')); execFileSync(cmd, args, { stdio: 'inherit', ...opts }); };

// The app's own files: everything tracked by Git except tests, docs, packaging and dev files.
const EXCLUDE = [/^test\//, /^docs\//, /^packaging\//, /^\.github\//, /^\.git/, /^CLAUDE\.md$/, /^setup\./, /^start\./, /^bin\//, /^Claude outputs\//];
function appFiles() {
  let list;
  try { list = execFileSync('git', ['ls-files'], { cwd: ROOT, encoding: 'utf8' }).split('\n').filter(Boolean); }
  catch (e) { throw new Error('Run the build inside the Git checkout (it uses git ls-files to pick the app files).'); }
  return list.filter(f => !EXCLUDE.some(r => r.test(f)) && fs.existsSync(path.join(ROOT, f)));
}
function copyApp(dest) {
  for (const f of appFiles()) { const d = path.join(dest, f); fs.mkdirSync(path.dirname(d), { recursive: true }); fs.copyFileSync(path.join(ROOT, f), d); }
}
function fresh(d) { fs.rmSync(d, { recursive: true, force: true }); fs.mkdirSync(d, { recursive: true }); return d; }
function need(p, what) { if (!p || !fs.existsSync(p)) throw new Error(`Missing ${what}${p ? ` at ${p}` : ''}. Use packaging/fetch-node.js first.`); return path.resolve(p); }

function buildWindows() {
  const node = need(arg('node'), 'node.exe (--node)');
  const stage = fresh(path.join(OUT, 'win-stage'));
  copyApp(stage);
  fs.mkdirSync(path.join(stage, 'runtime')); fs.copyFileSync(node, path.join(stage, 'runtime', 'node.exe'));
  fs.copyFileSync(path.join(__dirname, 'icon', 'icon.ico'), path.join(stage, 'icon.ico'));
  fs.copyFileSync(path.join(__dirname, 'windows', 'Cato TF Console.cmd'), path.join(stage, 'Cato TF Console.cmd'));
  console.log(`Staged Windows app in ${stage}`);
  if (!flag('compile')) return;
  const iscc = [process.env.ISCC, 'C:\\Program Files (x86)\\Inno Setup 6\\ISCC.exe', 'C:\\Program Files\\Inno Setup 6\\ISCC.exe'].find(p => p && fs.existsSync(p)) || 'iscc';
  run(iscc, [`/DAppVersion=${VERSION}`, `/DStageDir=${stage}`, `/DOutDir=${OUT}`, path.join(__dirname, 'windows', 'installer.iss')]);
  console.log(`Built ${path.join(OUT, `CatoTFConsole-Setup-${VERSION}.exe`)}`);
}

function infoPlist() {
  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>CFBundleName</key><string>Cato TF Console</string>
  <key>CFBundleDisplayName</key><string>Cato TF Console</string>
  <key>CFBundleIdentifier</key><string>com.vacrepos.cato-tf-console</string>
  <key>CFBundleExecutable</key><string>Cato TF Console</string>
  <key>CFBundleIconFile</key><string>AppIcon</string>
  <key>CFBundlePackageType</key><string>APPL</string>
  <key>CFBundleShortVersionString</key><string>${VERSION}</string>
  <key>CFBundleVersion</key><string>${VERSION}</string>
  <key>LSMinimumSystemVersion</key><string>11.0</string>
  <key>LSUIElement</key><true/>
  <key>NSHighResolutionCapable</key><true/>
</dict>
</plist>
`;
}

function buildMac() {
  const arm = need(arg('node-arm64'), 'Node for Apple Silicon (--node-arm64)'), x64 = need(arg('node-x64'), 'Node for Intel (--node-x64)');
  const stage = fresh(path.join(OUT, 'mac-stage')), app = path.join(stage, 'Cato TF Console.app'), C = path.join(app, 'Contents');
  const R = path.join(C, 'Resources'), M = path.join(C, 'MacOS');
  fs.mkdirSync(path.join(R, 'runtime'), { recursive: true }); fs.mkdirSync(M, { recursive: true });
  copyApp(path.join(R, 'app'));
  fs.copyFileSync(path.join(__dirname, 'mac', 'launch.js'), path.join(R, 'launch.js'));
  fs.copyFileSync(path.join(__dirname, 'icon', 'AppIcon.icns'), path.join(R, 'AppIcon.icns'));
  fs.writeFileSync(path.join(C, 'Info.plist'), infoPlist());
  const exe = path.join(M, 'Cato TF Console'), node = path.join(R, 'runtime', 'node');
  if (process.platform === 'darwin') {
    run('lipo', ['-create', arm, x64, '-output', node]);                     // one Node for both chip types
    run('clang', ['-arch', 'arm64', '-arch', 'x86_64', '-mmacosx-version-min=11.0', '-O2', '-o', exe, path.join(__dirname, 'mac', 'launcher.c')]);
  } else {
    // Not on a Mac: stage a runnable layout for checks (shell launcher, one Node). Not for release.
    fs.copyFileSync(process.arch === 'arm64' ? arm : x64, node);
    fs.writeFileSync(exe, '#!/bin/sh\nR="$(cd "$(dirname "$0")/../Resources" && pwd)"\nexec "$R/runtime/node" "$R/launch.js"\n');
  }
  fs.chmodSync(node, 0o755); fs.chmodSync(exe, 0o755);
  console.log(`Staged ${app}`);
  if (!flag('compile')) return;
  if (process.platform !== 'darwin') throw new Error('--compile for macOS needs a Mac (lipo, clang, hdiutil).');

  const id = arg('sign'), ent = path.join(__dirname, 'mac', 'entitlements.plist');
  if (id) {
    // Inside out: Node and the launcher, then the bundle. Hardened runtime, as notarization requires.
    run('codesign', ['--force', '--options', 'runtime', '--timestamp', '--entitlements', ent, '--sign', id, node]);
    run('codesign', ['--force', '--options', 'runtime', '--timestamp', '--sign', id, exe]);
    run('codesign', ['--force', '--options', 'runtime', '--timestamp', '--sign', id, app]);
    run('codesign', ['--verify', '--deep', '--strict', '--verbose=2', app]);
  } else console.log('Not signed (no --sign). macOS will warn people opening it.');

  fs.symlinkSync('/Applications', path.join(stage, 'Applications'));
  const dmg = path.join(OUT, `CatoTFConsole-${VERSION}.dmg`);
  run('hdiutil', ['create', '-volname', 'Cato TF Console', '-srcfolder', stage, '-ov', '-format', 'UDZO', dmg]);
  if (id) run('codesign', ['--force', '--timestamp', '--sign', id, dmg]);
  if (flag('notarize')) {
    const { APPLE_ID, APPLE_TEAM_ID, APPLE_APP_PASSWORD } = process.env;
    if (!APPLE_ID || !APPLE_TEAM_ID || !APPLE_APP_PASSWORD) throw new Error('Notarizing needs APPLE_ID, APPLE_TEAM_ID and APPLE_APP_PASSWORD.');
    run('xcrun', ['notarytool', 'submit', dmg, '--apple-id', APPLE_ID, '--team-id', APPLE_TEAM_ID, '--password', APPLE_APP_PASSWORD, '--wait']);
    run('xcrun', ['stapler', 'staple', dmg]);
  }
  console.log(`Built ${dmg}`);
}

try {
  if (target === 'win') buildWindows(); else if (target === 'mac') buildMac();
  else throw new Error('Usage: node packaging/build.js win|mac … (see the top of this file)');
} catch (e) { console.error(e.message); process.exit(1); }

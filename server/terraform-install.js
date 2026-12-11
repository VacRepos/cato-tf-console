'use strict';
// Downloads Terraform from HashiCorp into the app's bin folder and checks it against the
// published SHA256SUMS, so setup works from inside the app (installers, Mac, no PowerShell).
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const unzip = require('./unzip');

const DEFAULT_VERSION = '1.6.6';
const BASE = () => (process.env.CTFC_TF_RELEASES || 'https://releases.hashicorp.com/terraform').replace(/\/$/, '');
const uerr = (m, status = 400) => Object.assign(new Error(m), { status });
function platform() {
  const os = { win32: 'windows', darwin: 'darwin', linux: 'linux' }[process.platform];
  const arch = { x64: 'amd64', arm64: 'arm64' }[process.arch];
  if (!os || !arch) throw uerr(`No Terraform build for ${process.platform}/${process.arch}.`);
  return { os, arch };
}
async function get(url) {
  let r; try { r = await fetch(url, { signal: AbortSignal.timeout(180000) }); }
  catch (e) { throw uerr(`Couldn't reach ${new URL(url).host} (${e.cause ? e.cause.code || e.message : e.message}). Check your internet connection or proxy.`, 502); }
  if (!r.ok) throw uerr(`${url} answered HTTP ${r.status}.`, 502);
  return Buffer.from(await r.arrayBuffer());
}
async function install(appDir, version = DEFAULT_VERSION) {
  if (!/^\d+\.\d+\.\d+$/.test(version)) throw uerr('Terraform version must look like 1.6.6.');
  const { os, arch } = platform(), name = `terraform_${version}_${os}_${arch}.zip`, base = `${BASE()}/${version}`;
  const [zip, sums] = await Promise.all([get(`${base}/${name}`), get(`${base}/terraform_${version}_SHA256SUMS`)]);
  const line = sums.toString('utf8').split(/\r?\n/).find(l => l.trim().endsWith(' ' + name) || l.trim().endsWith('*' + name));
  if (!line) throw uerr(`HashiCorp's checksum list has no entry for ${name}.`, 502);
  const want = line.trim().split(/\s+/)[0].toLowerCase(), got = crypto.createHash('sha256').update(zip).digest('hex');
  if (want !== got) throw uerr('The download does not match HashiCorp\'s checksum. Nothing was installed.', 502);
  const exe = os === 'windows' ? 'terraform.exe' : 'terraform';
  const entry = unzip.entries(zip).find(e => !e.dir && path.basename(e.name) === exe);
  if (!entry) throw uerr('The Terraform download has no terraform program in it.', 502);
  const bin = path.join(appDir, 'bin'); fs.mkdirSync(bin, { recursive: true });
  const dst = path.join(bin, exe), tmp = dst + '.download';
  fs.writeFileSync(tmp, unzip.read(zip, entry), { mode: 0o755 });
  fs.renameSync(tmp, dst);
  if (os !== 'windows') fs.chmodSync(dst, 0o755);
  return { version, path: dst, sha256: got };
}
module.exports = { install, DEFAULT_VERSION };

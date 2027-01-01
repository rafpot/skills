// Maintainers run this on Apple Silicon only when the native sources change.
// The small manifest travels with every skill install. The zip stays on GitHub.
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const app = fileURLToPath(new URL('../skills/pick-design/app/', import.meta.url));
const manifest = path.join(app, 'release.json');
const out = path.join(app, 'build');
const asset = 'Pick-Design-macOS-arm64.zip';
const zip = path.join(out, asset);

function sources() {
  const hash = createHash('sha256');
  const files = [...fs.readdirSync(app), ...fs.readdirSync(path.join(app, 'engine')).map(f => 'engine/' + f)];
  for (const file of files.filter(f => /\.(swift|blood|sh)$/.test(f)).sort()) {
    hash.update(file + '\0').update(fs.readFileSync(path.join(app, file))).update('\0');
  }
  return hash.digest('hex');
}

export function checkNativeRelease() {
  const release = JSON.parse(fs.readFileSync(manifest, 'utf8'));
  if (!/^v\d+\.\d+\.\d+$/.test(release.tag) || release.asset !== asset ||
      !/^[a-f0-9]{64}$/.test(release.sha256) || !/^\d+\.\d+\.\d+$/.test(release.version) ||
      !Number.isSafeInteger(release.build) || release.build < 1 || release.sources !== sources()) {
    throw new Error('Pick Design needs a new package. Bump its build and run node scripts/package-pick-design.mjs vX.Y.Z.');
  }
  return release;
}

function pack(tag) {
  if (!/^v\d+\.\d+\.\d+$/.test(tag)) throw new Error('Usage: node scripts/package-pick-design.mjs vX.Y.Z');
  const before = sources();
  fs.mkdirSync(out, { recursive: true });
  const tmp = fs.mkdtempSync(path.join(out, 'package-'));
  try {
    execFileSync('bash', [path.join(app, 'build.sh')], {
      stdio: 'inherit', env: { ...process.env, PICK_DESIGN_APP_DIR: tmp, PICK_DESIGN_PACKAGE: '1' },
    });
    const bundle = path.join(tmp, 'Pick Design.app');
    const info = JSON.parse(execFileSync('plutil', ['-convert', 'json', '-o', '-', path.join(bundle, 'Contents/Info.plist')]));
    const build = Number(info.CFBundleVersion);
    const previous = fs.existsSync(manifest) && JSON.parse(fs.readFileSync(manifest));
    if (previous && previous.tag !== tag && build <= previous.build) throw new Error('Increase CFBundleVersion in build.sh.');
    const staged = path.join(tmp, asset);
    execFileSync('ditto', ['-c', '-k', '--keepParent', '--norsrc', '--noextattr', bundle, staged]);
    const sha256 = createHash('sha256').update(fs.readFileSync(staged)).digest('hex');
    if (before !== sources()) throw new Error('Native sources changed while packaging.');
    fs.renameSync(staged, zip);
    fs.writeFileSync(manifest, JSON.stringify({ tag, asset, version: info.CFBundleShortVersionString, build, sha256, sources: before }, null, 2) + '\n');
    console.log(checkNativeRelease());
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) pack(process.argv[2]);

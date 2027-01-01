// Also called by review.mjs, so a plugin update that only replaces the
// skill folder picks up the corresponding Mac app on the next review.
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { createHash } from 'node:crypto';
import { execFileSync, spawnSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';

const name = 'Pick Design.app';
const releaseFile = new URL('./release.json', import.meta.url);
export const appSupport = path.join(os.homedir(), 'Library', 'Application Support', 'PickDesign');
const executable = bundle => path.join(bundle, 'Contents/MacOS/PickDesign');

function run(command, args) {
  return execFileSync('/usr/bin/' + command, args, { encoding: 'utf8', stdio: 'pipe', timeout: 30000 }).trim();
}

const mac = {
  release() {
    return JSON.parse(fs.readFileSync(releaseFile, 'utf8'));
  },
  supported() {
    // A translated Node process can still launch the Apple Silicon app.
    return process.platform === 'darwin' && parseInt(run('sw_vers', ['-productVersion'])) >= 15 &&
      (process.arch === 'arm64' || execFileSync('/usr/sbin/sysctl', ['-n', 'hw.optional.arm64']).toString().trim() === '1');
  },
  running() {
    const { status } = spawnSync('/usr/bin/pgrep', ['-x', '-u', String(process.getuid()), 'PickDesign']);
    if (status !== 0 && status !== 1) throw new Error('Could not check for open reviews.');
    return status === 0;
  },
  lock(file) {
    // shlock acquires atomically and reclaims locks from dead installers.
    const result = spawnSync('/usr/bin/shlock', ['-f', file, '-p', String(process.pid)]);
    if (result.error) throw result.error;
    return result.status === 0;
  },
  info(bundle) {
    const plist = path.join(bundle, 'Contents/Info.plist');
    return JSON.parse(run('plutil', ['-convert', 'json', '-o', '-', plist]));
  },
  verify(bundle) {
    fs.accessSync(executable(bundle), fs.constants.X_OK);
    run('codesign', ['--verify', '--strict', bundle]);
  },
  download(url, dest) {
    run('curl', ['-q', '--proto', '=https', '--proto-redir', '=https', '-fsSL', '--connect-timeout', '5',
      '--max-time', '22', '--max-filesize', '33554432', '-o', dest, url]);
  },
  unpack(zip, dir) {
    run('ditto', ['-x', '-k', zip, dir]);
  },
};

function identify(bundle, host) {
  if (!fs.lstatSync(bundle).isDirectory()) throw new Error('Expected a regular Pick Design bundle.');
  const info = host.info(bundle);
  const build = Number(info.CFBundleVersion);
  if (info.CFBundleIdentifier !== 'com.rafpot.pick-design' || info.CFBundleExecutable !== 'PickDesign' ||
      !Number.isSafeInteger(build) || build < 1) throw new Error('Unrecognized app. Leaving it untouched.');
  return { build, version: info.CFBundleShortVersionString };
}

function install(dir, bundle, installed, target, host) {
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  const lock = path.join(dir, '.install.lock');
  const busy = { status: 'deferred', reason: 'Another installer or review is open. Will retry next time.' };
  if (!host.lock(lock)) return busy;
  let tmp;
  try {
    // An overlapping install may have finished since the initial version check.
    const existing = fs.lstatSync(bundle, { throwIfNoEntry: false });
    if (existing?.ino !== installed?.ino || host.running()) return busy;
    tmp = fs.mkdtempSync(path.join(dir, '.install-'));
    const zip = path.join(tmp, 'release.zip');
    const staged = path.join(tmp, name);
    host.download('https://github.com/rafpot/skills/releases/download/' + target.tag + '/' + target.asset, zip);
    if (createHash('sha256').update(fs.readFileSync(zip)).digest('hex') !== target.sha256) {
      throw new Error('Pick Design download checksum mismatch.');
    }
    host.unpack(zip, tmp);
    const info = identify(staged, host);
    if (info.build !== target.build || info.version !== target.version) throw new Error('Wrong Pick Design release.');
    host.verify(staged);
    if (host.running() || fs.lstatSync(bundle, { throwIfNoEntry: false })?.ino !== installed?.ino) return busy;

    // Stage on the same volume. Never touch sessions, layout or answers.
    const backup = path.join(tmp, 'previous.app');
    if (installed) fs.renameSync(bundle, backup);
    try {
      fs.renameSync(staged, bundle);
    } catch (error) {
      if (installed) {
        try { fs.renameSync(backup, bundle); }
        catch {
          tmp = null; // Never discard a backup that could not be restored.
          throw new Error('Could not restore the previous app. It is safe at ' + backup);
        }
      }
      throw error;
    }
    return { status: installed ? 'updated' : 'installed', bundle, ...info };
  } finally {
    try { if (tmp) fs.rmSync(tmp, { recursive: true, force: true }); }
    finally { fs.unlinkSync(lock); }
  }
}

// A result without a bundle always means use the browser. Never launch a
// stale client after a failed update or replace a newer app from another route.
export function ensureApp({ checkOnly = false, env = process.env, host = mac } = {}) {
  host = { ...mac, ...host };
  try {
    if (env.PICK_DESIGN_BROWSER === '1') return { status: 'browser' };
    if (!host.supported()) return { status: 'unsupported' };
    if (env.PICK_DESIGN_APP) {
      const bundle = path.resolve(env.PICK_DESIGN_APP);
      fs.accessSync(executable(bundle), fs.constants.X_OK);
      return { status: 'custom', bundle };
    }
    const target = host.release();
    const dir = path.resolve(env.PICK_DESIGN_APP_DIR || appSupport);
    const bundle = path.join(dir, name);
    const installed = fs.lstatSync(bundle, { throwIfNoEntry: false });
    if (installed) {
      const info = identify(bundle, host);
      if (info.build > target.build || (info.build === target.build && info.version === target.version)) {
        try {
          host.verify(bundle);
          return { status: info.build > target.build ? 'newer' : 'current', bundle, ...info };
        } catch (error) {
          if (info.build > target.build) throw error;
        }
      }
    }
    if (checkOnly) return { status: installed ? 'outdated' : 'missing', version: target.version };
    return install(dir, bundle, installed, target, host);
  } catch (error) {
    return { status: 'unavailable', reason: error.message };
  }
}

if (process.argv[1] && fs.existsSync(process.argv[1]) && pathToFileURL(fs.realpathSync(process.argv[1])).href === import.meta.url) {
  const args = process.argv.slice(2);
  if (args.length > 1 || (args.length && args[0] !== '--check')) {
    console.error('Usage: node app/install.mjs [--check]');
    process.exitCode = 2;
  } else {
    const result = ensureApp({ checkOnly: args[0] === '--check' });
    console.log(JSON.stringify(result));
    if (['unavailable', 'missing', 'outdated'].includes(result.status)) process.exitCode = 1;
  }
}

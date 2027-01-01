import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { ensureApp } from './app/install.mjs';

// Use the real staging, hashing, locking protocol and file moves on every OS.
// Stand in for macOS tools and GitHub so CI never downloads or opens an app.
export function testInstall(root) {
  const dir = path.join(root, 'App Support');
  const env = { PICK_DESIGN_APP_DIR: dir };
  const bundle = path.join(dir, 'Pick Design.app');
  const id = 'com.rafpot.pick-design';
  const target = JSON.parse(fs.readFileSync(new URL('./app/release.json', import.meta.url)));
  const bytes = 'test archive';
  let downloads = 0;
  let unpacked = 0;
  const host = {
    release: () => ({ ...target, sha256: createHash('sha256').update(bytes).digest('hex') }),
    supported: () => true,
    running: () => false,
    lock(file) {
      if (fs.existsSync(file)) return false;
      fs.writeFileSync(file, 'locked', { flag: 'wx' });
      return true;
    },
    download(url, file) {
      downloads++;
      assert.equal(url, 'https://github.com/rafpot/skills/releases/download/' + target.tag + '/' + target.asset);
      fs.writeFileSync(file, bytes);
    },
    unpack(file, staging) {
      unpacked++;
      assert.equal(fs.readFileSync(file, 'utf8'), bytes);
      const dest = path.join(staging, path.basename(bundle));
      fs.mkdirSync(dest);
      fs.writeFileSync(path.join(dest, 'build'), String(target.build));
    },
    info: b => ({
      CFBundleIdentifier: id, CFBundleExecutable: 'PickDesign',
      CFBundleVersion: fs.readFileSync(path.join(b, 'build'), 'utf8'),
      CFBundleShortVersionString: target.version,
    }),
    verify: b => assert.ok(fs.existsSync(path.join(b, 'build'))),
  };
  const sync = (overrides = {}, options = {}) => ensureApp({ host: { ...host, ...overrides }, env, ...options });
  assert.equal(sync({ supported: () => false }).status, 'unsupported');
  assert.equal(sync({}, { env: { ...env, PICK_DESIGN_BROWSER: '1' } }).status, 'browser');
  assert.equal(sync({}, { checkOnly: true }).status, 'missing');
  assert.ok(!fs.existsSync(dir));
  assert.equal(sync().status, 'installed');
  assert.equal(sync().bundle, bundle);
  assert.equal(downloads, 1);
  assert.equal(unpacked, 1);

  const build = path.join(bundle, 'build');
  fs.writeFileSync(build, String(target.build + 1));
  assert.equal(sync().status, 'newer');
  fs.writeFileSync(build, '1');
  fs.writeFileSync(path.join(dir, 'layout.json'), 'saved');
  assert.equal(sync({}, { checkOnly: true }).status, 'outdated');
  assert.equal(sync({ running: () => true }).status, 'deferred');
  assert.equal(sync({ lock: () => false }).status, 'deferred');
  assert.equal(sync({ info: b => ({ ...host.info(b), CFBundleIdentifier: 'other.app' }) }).status, 'unavailable');
  assert.equal(downloads, 1);
  assert.match(sync({ download: (_, file) => fs.writeFileSync(file, 'damaged') }).reason, /checksum/);
  assert.equal(unpacked, 1);
  assert.equal(sync({ download() { throw new Error('offline'); } }).bundle, undefined);
  assert.match(sync({ verify() { throw new Error('bad signature'); } }).reason, /signature/);
  assert.match(sync({ info: b => ({ ...host.info(b), CFBundleVersion: '1' }) }).reason, /Wrong Pick Design/);
  let running = false;
  assert.equal(sync({ running: () => running, download(url, file) {
    assert.equal(sync().status, 'deferred'); // concurrent installer
    host.download(url, file);
    running = true; // review opened during download
  } }).status, 'deferred');
  assert.equal(fs.readFileSync(build, 'utf8'), '1');
  assert.equal(sync().status, 'updated');
  assert.equal(sync({}, { checkOnly: true }).status, 'current');
  assert.equal(fs.readFileSync(path.join(dir, 'layout.json'), 'utf8'), 'saved');
  assert.deepEqual(fs.readdirSync(dir).sort(), ['Pick Design.app', 'layout.json']);
  assert.equal(sync({ verify(b) { if (b === bundle) throw new Error('damaged app'); } }).status, 'updated');
  console.log('Mac installation, upgrade, integrity, deferred updates and fallback passed.');
}

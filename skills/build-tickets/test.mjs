#!/usr/bin/env node
// Tests for queue.mjs. Zero dependencies: node test.mjs
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { mkdtempSync, writeFileSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const script = join(dirname(fileURLToPath(import.meta.url)), 'queue.mjs');
const baseEnv = (dir, extra = {}) => ({
  ...process.env,
  RAFPOT_QUEUE_DIR: dir,
  RAFPOT_QUEUE_POLL_MS: '30',
  RAFPOT_QUEUE_NO_CAFFEINATE: '1',
  RAFPOT_QUEUE_LOAD: '1.0',
  RAFPOT_QUEUE_MEM_PRESSURE: 'normal',
  ...extra,
});

function runSync(dir, args, extraEnv = {}) {
  try {
    const stdout = execFileSync(process.execPath, [script, ...args], {
      env: baseEnv(dir, extraEnv),
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    return { code: 0, stdout, stderr: '' };
  } catch (e) {
    return { code: e.status, stdout: e.stdout?.toString() ?? '', stderr: e.stderr?.toString() ?? '' };
  }
}

function runAsync(dir, args, extraEnv = {}) {
  return new Promise((resolve) => {
    const p = spawn(process.execPath, [script, ...args], {
      env: baseEnv(dir, extraEnv),
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let stdout = '';
    let stderr = '';
    p.stdout.on('data', (d) => { stdout += d; });
    p.stderr.on('data', (d) => { stderr += d; });
    p.on('exit', (code) => resolve({ code, stdout, stderr }));
  });
}

// Helper command that records start/end timestamps to a shared log file and sleeps `ms`.
const timedJob = (logFile, tag, ms) => [
  process.execPath, '-e',
  `const fs=require('fs'); const s=Date.now(); setTimeout(()=>{ const e=Date.now(); fs.appendFileSync(${JSON.stringify(logFile)}, JSON.stringify({tag:${JSON.stringify(tag)},s,e})+'\\n'); }, ${ms});`,
];

const parseEvents = (logFile) =>
  readFileSync(logFile, 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l));

const fresh = () => mkdtempSync(join(tmpdir(), 'rafpot-queue-test-'));
let passed = 0;
async function test(name, fn) {
  const dir = fresh();
  try {
    await fn(dir);
    passed++;
    console.log('ok  ', name);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

await test('auto-sizes profiles for weak, mid, and strong laptops', async (d) => {
  const weak = JSON.parse(runSync(d, ['status'], { RAFPOT_QUEUE_CPUS: '8', RAFPOT_QUEUE_MEM_GB: '16' }).stdout).profile;
  assert.equal(weak.tier, 'weak');
  assert.equal(weak.heavySlots, 1);
  assert.equal(weak.lightSlots, 1);
  assert.equal(weak.lightDuringHeavy, 0);

  const mid = JSON.parse(runSync(d, ['status'], { RAFPOT_QUEUE_CPUS: '12', RAFPOT_QUEUE_MEM_GB: '24' }).stdout).profile;
  assert.equal(mid.tier, 'mid');
  assert.equal(mid.heavySlots, 1);
  assert.equal(mid.lightSlots, 2);
  assert.equal(mid.lightDuringHeavy, 1);

  const strong = JSON.parse(runSync(d, ['status'], { RAFPOT_QUEUE_CPUS: '16', RAFPOT_QUEUE_MEM_GB: '64' }).stdout).profile;
  assert.equal(strong.tier, 'strong');
  assert.equal(strong.heavySlots, 1);
  assert.equal(strong.lightSlots, 3);
  assert.equal(strong.lightDuringHeavy, 1);
});

await test('heavy lane strictly serializes two concurrent jobs even on a strong machine', async (d) => {
  const log = join(d, 'events.jsonl');
  const env = { RAFPOT_QUEUE_CPUS: '16', RAFPOT_QUEUE_MEM_GB: '64' };
  const [a, b] = await Promise.all([
    runAsync(d, ['heavy', '--label', 'h1', '--', ...timedJob(log, 'h1', 250)], env),
    runAsync(d, ['heavy', '--label', 'h2', '--', ...timedJob(log, 'h2', 250)], env),
  ]);
  assert.equal(a.code, 0);
  assert.equal(b.code, 0);
  const events = parseEvents(log).sort((x, y) => x.s - y.s);
  assert.equal(events.length, 2);
  assert.ok(events[1].s >= events[0].e - 10, `heavy jobs overlapped: ${JSON.stringify(events)}`);
});

await test('light lane runs in parallel on a strong laptop and serializes on a weak laptop', async (d) => {
  const strongLog = join(d, 'strong.jsonl');
  const strongEnv = { RAFPOT_QUEUE_CPUS: '16', RAFPOT_QUEUE_MEM_GB: '64' };
  const [s1, s2] = await Promise.all([
    runAsync(d, ['light', '--', ...timedJob(strongLog, 'l1', 350)], strongEnv),
    runAsync(d, ['light', '--', ...timedJob(strongLog, 'l2', 350)], strongEnv),
  ]);
  assert.equal(s1.code, 0);
  assert.equal(s2.code, 0);
  const sEvents = parseEvents(strongLog).sort((x, y) => x.s - y.s);
  assert.ok(sEvents[1].s < sEvents[0].e - 50, `expected strong light jobs to overlap: ${JSON.stringify(sEvents)}`);

  const weakLog = join(d, 'weak.jsonl');
  const weakEnv = { RAFPOT_QUEUE_CPUS: '8', RAFPOT_QUEUE_MEM_GB: '16' };
  const [w1, w2] = await Promise.all([
    runAsync(d, ['light', '--', ...timedJob(weakLog, 'w1', 250)], weakEnv),
    runAsync(d, ['light', '--', ...timedJob(weakLog, 'w2', 250)], weakEnv),
  ]);
  assert.equal(w1.code, 0);
  assert.equal(w2.code, 0);
  const wEvents = parseEvents(weakLog).sort((x, y) => x.s - y.s);
  assert.ok(wEvents[1].s >= wEvents[0].e - 10, `expected weak light jobs to serialize: ${JSON.stringify(wEvents)}`);
});

await test('weak laptop blocks light jobs while heavy runs; waiting heavy is not starved by later light jobs', async (d) => {
  const log = join(d, 'order.jsonl');
  const weakEnv = { RAFPOT_QUEUE_CPUS: '8', RAFPOT_QUEUE_MEM_GB: '16' };
  const p1 = runAsync(d, ['heavy', '--label', 'first-heavy', '--', ...timedJob(log, 'h1', 350)], weakEnv);
  await new Promise((r) => setTimeout(r, 80));
  const p2 = runAsync(d, ['heavy', '--label', 'second-heavy', '--', ...timedJob(log, 'h2', 200)], weakEnv);
  await new Promise((r) => setTimeout(r, 80));
  const p3 = runAsync(d, ['light', '--label', 'late-light', '--', ...timedJob(log, 'l1', 100)], weakEnv);
  const res = await Promise.all([p1, p2, p3]);
  assert.deepEqual(res.map((r) => r.code), [0, 0, 0]);
  const events = parseEvents(log);
  assert.deepEqual(events.map((e) => e.tag), ['h1', 'h2', 'l1'], `unexpected order: ${JSON.stringify(events)}`);
});

await test('reaps dead PIDs left behind by crashed builders', async (d) => {
  writeFileSync(join(d, 'state.json'), JSON.stringify({
    active: [{ id: 'dead-1', pid: 999999, lane: 'heavy', label: 'crashed', startedAt: Date.now() - 5000 }],
    waiting: [{ id: 'dead-2', pid: 999998, lane: 'heavy', label: 'crashed-wait', enqueuedAt: Date.now() - 4000 }],
  }));
  const r = runSync(d, ['heavy', '--', process.execPath, '-e', 'console.log("recovered")']);
  assert.equal(r.code, 0);
  assert.match(r.stdout, /recovered/);
  const status = JSON.parse(runSync(d, ['status']).stdout);
  assert.deepEqual(status.active, []);
  assert.deepEqual(status.waiting, []);
});

await test('high CPU load waits, then bypasses after idle-queue timeout so a lone job never deadlocks', async (d) => {
  const start = Date.now();
  const r = runSync(
    d,
    ['light', '--label', 'under-load', '--', process.execPath, '-e', 'console.log("ran")'],
    { RAFPOT_QUEUE_CPUS: '8', RAFPOT_QUEUE_LOAD: '99.0', RAFPOT_QUEUE_LOAD_BYPASS_MS: '250' }
  );
  const elapsed = Date.now() - start;
  assert.equal(r.code, 0);
  assert.match(r.stdout, /ran/);
  assert.ok(elapsed >= 220, `expected load wait before bypass, got ${elapsed}ms`);
});

await test('propagates non-zero exit codes, supports --sh, and records history', async (d) => {
  const fail = runSync(d, ['light', '--label', 'failing-test', '--', process.execPath, '-e', 'process.exit(42)']);
  assert.equal(fail.code, 42);
  const sh = runSync(d, ['light', '--label', 'shell-pipe', '--sh', 'echo hello && echo world']);
  assert.equal(sh.code, 0);
  assert.match(sh.stdout, /hello[\r\n]+world/);
  const status = JSON.parse(runSync(d, ['status']).stdout);
  assert.equal(status.active.length, 0);
  assert.equal(status.recent.length, 2);
  assert.equal(status.recent[0].exitCode, 42);
  assert.equal(status.recent[1].label, 'shell-pipe');
});

console.log(`All ${passed} tests passed.`);

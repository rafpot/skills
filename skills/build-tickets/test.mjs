#!/usr/bin/env node
// Tests for the local queue and verification batches. Zero dependencies: node test.mjs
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
      timeout: 6000,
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

await test('a queued heavy leaves one light slot available on mid and strong machines', async (d) => {
  // Keep both heavy jobs in place until the light command proves it got through.
  for (const cpus of ['12', '18']) {
    const env = { RAFPOT_QUEUE_CPUS: cpus, RAFPOT_QUEUE_MEM_GB: '64' };
    const entry = { pid: process.pid, lane: 'heavy' };
    writeFileSync(join(d, 'state.json'), JSON.stringify({
      active: [{ ...entry, id: 'busy' }], waiting: [{ ...entry, id: 'next' }],
    }));
    const log = join(d, 'light-' + cpus);
    const results = await Promise.all(['a', 'b'].map(tag =>
      runAsync(d, ['light', '--', ...timedJob(log, tag, 180)], env)));
    assert.deepEqual(results.map(r => r.code), [0, 0]);
    const [first, second] = parseEvents(log);
    assert.ok(first.e <= second.s, 'only one light may run alongside a heavy');
    const state = JSON.parse(runSync(d, ['status'], env).stdout);
    assert.deepEqual(state.waiting.map(w => w.id), ['next']);
  }
});

await test('wait statistics use the full run across lanes, excluding concurrent runs and legacy jobs', async (d) => {
  const rows = Array.from({ length: 20 }, (_, i) => ({
    run: 'red', lane: i % 2 ? 'light' : 'heavy', waitMs: i * 5,
  }));
  rows.push({ run: 'blue', waitMs: 5000 }, { waitMs: 666 }, { run: 'red', waitMs: null });
  writeFileSync(join(d, 'history.jsonl'), rows.map(x => JSON.stringify(x)).join('\n') + '\nbroken\n');
  const stats = run => JSON.parse(runSync(d, ['stats', '--run', run]).stdout);
  assert.deepEqual(stats('red'), { run: 'red', jobs: 20, medianWaitMs: 47.5, maxWaitMs: 95 });
  assert.deepEqual(stats('empty'), { run: 'empty', jobs: 0, medianWaitMs: null, maxWaitMs: null });
  assert.equal(runSync(d, ['stats']).code, 1);
  assert.equal(runSync(d, ['heavy', '--run', 'green', '--label', 'unit', '--sh', 'echo ok']).code, 0);
  const event = JSON.parse(runSync(d, ['status']).stdout).recent.at(-1);
  assert.equal(event.run, 'green');
  assert.deepEqual(stats('green'), { run: 'green', jobs: 1, medianWaitMs: event.waitMs, maxWaitMs: event.waitMs });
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

// Use disposable integration branches with real commits. These tests never
// depend on the maintainer's identity, signing settings, checkout or queue.
function integration(dir) {
  const git = (...args) => execFileSync('git', args, { cwd: dir, stdio: 'pipe' }).toString().trim();
  const commit = message => {
    git('-c', 'user.name=Builder', '-c', 'user.email=builder@example.org', 'commit',
      '--no-gpg-sign', '--allow-empty', '-m', message);
    return git('rev-parse', 'HEAD');
  };
  git('init', '-b', 'integration');
  commit('start');
  const batch = join(dirname(script), 'batch.mjs');
  const invoke = (...args) => JSON.parse(execFileSync(process.execPath, [batch, ...args], {
    cwd: dir, stdio: 'pipe', encoding: 'utf8',
  }));
  const { run } = invoke('start');
  const call = (...args) => invoke(run, ...args);
  const add = (id, ...flags) => {
    commit(id);
    return call('add', id, ...flags);
  };
  return { call, add, commit, git };
}

await test('five staggered merges trigger verification, and only a pass on the pinned tip releases them', d => {
  const { add, call, git, commit } = integration(d);
  for (const id of ['1', '2', '3', '4']) {
    const state = add(id);
    assert.equal(state.next, 'collect');
    assert.equal(state.totals.verifiedTickets, 0);
  }
  assert.throws(() => call('pass', git('rev-parse', 'HEAD')), /missing verification/);
  const ready = add('5', '--visual');
  assert.equal(ready.next, 'verify');
  assert.equal(ready.pending.length, 5);
  assert.throws(() => call('add', '6'), /finish the current batch/);
  const revised = commit('integrated steer');
  assert.throws(() => call('pass', ready.checkSha), /stale/);
  assert.throws(() => call('pass', revised), /stale/);
  assert.equal(call('check').checkSha, revised);
  writeFileSync(join(d, 'change'), 'unverified');
  git('add', 'change');
  assert.throws(() => call('pass', revised), /differ from the checked commit/);
  git('restore', '--staged', 'change');
  rmSync(join(d, 'change'));
  const passed = call('pass', revised);
  assert.deepEqual(passed.lastVerified, ['1', '2', '3', '4', '5']);
  assert.deepEqual(passed.totals, { verifiedTickets: 5, batches: 1, visualOnly: 1, autoRepairedBatches: 0 });
  assert.deepEqual(call('status').pending, []);
  assert.throws(() => call('add', '3'), /already recorded/);
  assert.equal(git('status', '--porcelain'), '');
});

await test('shared changes, waiting dependents and the final partial batch all trigger early verification', d => {
  const { add, call, git } = integration(d);
  for (const flag of ['--shared', '--unblocks']) {
    const ready = add('ticket' + flag, flag);
    assert.equal(ready.next, 'verify');
    call('pass', ready.checkSha);
  }
  add('last');
  const ready = call('check');
  assert.equal(ready.next, 'verify');
  assert.equal(call('pass', ready.checkSha).totals.batches, 3);
  assert.throws(() => call('check'), /no pending/);
  git('switch', '-c', 'unrelated');
  assert.throws(() => call('status'), /integration branch/);
});

await test('repair attempts stay in the same batch and escalate after three without closing tickets', d => {
  const { add, call, commit } = integration(d);
  add('a');
  const ready = add('b', '--unblocks');
  assert.throws(() => call('fail', 'unrelated'), /isolate/);
  assert.equal(call('fail', 'a').next, 'repair');
  assert.throws(() => call('pass', ready.checkSha), /stale/);
  commit('repair a');
  const passed = call('pass', call('check').checkSha);
  assert.equal(passed.totals.autoRepairedBatches, 1);
  assert.equal(passed.totals.verifiedTickets, 2);
  add('c', '--shared');
  for (let i = 1; i <= 3; i++) {
    const attempt = call('fail', 'c');
    assert.equal(attempt.next, 'repair');
    assert.equal(attempt.repairs.length, i);
    commit('try ' + i);
    call('check');
  }
  const held = call('fail', 'c');
  assert.equal(held.next, 'escalate');
  assert.equal(held.totals.verifiedTickets, 2);
  assert.throws(() => call('add', 'd'), /finish the current batch/);
  commit('investigated fix');
  const result = call('pass', call('check').checkSha);
  assert.equal(result.totals.autoRepairedBatches, 1);
  assert.equal(result.totals.verifiedTickets, 3);
});

console.log(`All ${passed} tests passed.`);

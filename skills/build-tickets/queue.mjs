#!/usr/bin/env node
// Machine-adaptive queue for local builds, tests, typechecks, and simulators/emulators.
// Zero dependencies. Shared across every worktree on the same machine so parallel builders
// think in the cloud while taking turns on the local CPU and RAM.
//
//   node queue.mjs light [--label <name>] -- <cmd> [args...]
//   node queue.mjs heavy [--isolated] [--priority] [--label <name>] -- <cmd> [args...]
//   node queue.mjs light [--label <name>] --sh "<shell command>"
//   node queue.mjs status
//   node queue.mjs stats --run <id>   (pass --run <id> on each light/heavy call)
//
// Lanes:
//   heavy  full suites, whole-project typechecks, builds, simulators, Docker (exclusive by default)
//   light  isolated browser specs, focused tests, scoped typechecks and lint (1-3 by CPU/RAM)
//
// Automatic mode (Conservative caps heavy jobs at one; env vars are test overrides):
//   weak   <= 8 CPUs or <= 16 GB RAM  -> heavy=1, light=1, lightDuringHeavy=0
//   mid    <= 14 CPUs or <= 32 GB RAM -> heavy=1, light=2, lightDuringHeavy=1
//   strong >= 15 CPUs and > 32 GB RAM -> heavy=1-2, light=3, lightDuringHeavy=1 (+1 with spare capacity beside one heavy)
//
// Exit code matches the wrapped command. Dead/crashed holders are reaped automatically by PID.

import {
  readFileSync, writeFileSync, renameSync, mkdirSync, rmdirSync,
  statSync, existsSync, appendFileSync, realpathSync,
} from 'node:fs';
import { open } from 'node:fs/promises';
import { execFileSync, spawn } from 'node:child_process';
import { cpus, freemem, loadavg, homedir, tmpdir, platform } from 'node:os';
import { join } from 'node:path';
import { randomBytes, createHash } from 'node:crypto';
import { canPair, machineProfile, nextHeavy } from './queue-policy.mjs';

// A standalone or partially updated installation can still run checks safely.
const prefs = await import('../rafpot-preferences/prefs.mjs').catch(() => null);
let warned = false;
function queueMode() {
  try {
    return prefs.readQueueMode();
  } catch {
    if (!warned) console.error('[queue] Cannot read Rafpot Preferences. Limiting heavy checks to one.');
    warned = true;
    return 'conservative';
  }
}

// Resolve once, outside the lock. Linked worktrees share a project, but not outputs.
function identity() {
  try {
    const roots = execFileSync('git', ['rev-parse', '--path-format=absolute', '--git-common-dir', '--show-toplevel'],
      { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trimEnd().split('\n');
    if (roots.length !== 2) return {};
    const [project, workspace] = roots.map(root => createHash('sha256').update(realpathSync(root)).digest('hex').slice(0, 20));
    return { project, workspace };
  } catch {
    return {};
  }
}

const DEFAULT_QUEUE_DIR = (() => {
  try {
    return join(process.env.XDG_CACHE_HOME || join(homedir(), '.cache'), 'rafpot-skills', 'queue');
  } catch {
    return join(tmpdir(), 'rafpot-build-tickets-queue');
  }
})();
const QUEUE_DIR = process.env.RAFPOT_QUEUE_DIR || DEFAULT_QUEUE_DIR;
const STATE_FILE = join(QUEUE_DIR, 'state.json');
const HISTORY_FILE = join(QUEUE_DIR, 'history.jsonl');
const LOCK_DIR = join(QUEUE_DIR, '.lock');

const POLL_MS = Number(process.env.RAFPOT_QUEUE_POLL_MS || 250);
const LOAD_BYPASS_MS = Number(process.env.RAFPOT_QUEUE_LOAD_BYPASS_MS || 30_000);
const LOCK_STALE_MS = 10_000;
const CAFFEINATE = '/usr/bin/caffeinate';

function readCpuLoad() {
  if (process.env.RAFPOT_QUEUE_LOAD !== undefined) {
    return Number(process.env.RAFPOT_QUEUE_LOAD);
  }
  if (platform() === 'win32') return null; // Node returns [0, 0, 0] on Windows
  return loadavg()[0];
}

// Returns { ok: boolean, reason?: string }.
function checkMemoryPressure(memGB) {
  if (process.env.RAFPOT_QUEUE_MEM_PRESSURE !== undefined) {
    const p = process.env.RAFPOT_QUEUE_MEM_PRESSURE;
    return p === 'normal' ? { ok: true, normal: true } : { ok: false, reason: `memory pressure ${p}` };
  }
  if (platform() === 'darwin') {
    try {
      const level = Number(execFileSync('sysctl', ['-n', 'kern.memorystatus_vm_pressure_level'], {
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'ignore'],
      }).trim());
      // 1 = normal, 2 = warning, 4 = critical
      if (level >= 2) return { ok: false, reason: `macOS memory pressure level ${level}` };
      return { ok: true, normal: level === 1 };
    } catch {
      return { ok: true };
    }
  }
  if (platform() === 'linux') {
    try {
      const info = readFileSync('/proc/meminfo', 'utf8');
      const m = info.match(/^MemAvailable:\s+(\d+)\s+kB/m);
      if (m) {
        const availMB = Number(m[1]) / 1024;
        const minMB = Math.min(1024, Math.max(512, memGB * 1024 * 0.08));
        if (availMB < minMB) return { ok: false, reason: `low available memory (${Math.round(availMB)} MB)` };
        return { ok: true, normal: availMB >= memGB * 1024 * 0.15 };
      }
    } catch {}
  }
  const freeMB = freemem() / 1024 ** 2;
  const minMB = Math.min(1024, Math.max(256, memGB * 1024 * 0.08));
  if (freeMB < minMB) return { ok: false, reason: `low free memory (${Math.round(freeMB)} MB)` };
  return { ok: true };
}

function checkHealth(profile) {
  const load = readCpuLoad();
  if (load !== null && load > profile.maxLoad) {
    return { ok: false, reason: `CPU load ${load.toFixed(2)} > ${profile.maxLoad}` };
  }
  return { ...checkMemoryPressure(profile.memGB), load };
}

// Load average lags new work. Require a five-second head start and a recent
// three-second CPU sample taken while the existing workload was active.
const samples = [];
function sampleCpu() {
  const at = Date.now();
  try {
    const cores = cpus();
    const total = cores.reduce((sum, { times }) => sum + times.user + times.nice + times.sys + times.idle + times.irq, 0);
    const idle = cores.reduce((sum, { times }) => sum + times.idle, 0);
    samples.push({ at, idle, total });
    while (samples.length > 1 && samples[1].at <= at - 3000) samples.shift();
    const first = samples[0];
    if (at - first.at < 3000 || at - first.at > 5000 || total <= first.total) return null;
    const spare = (idle - first.idle) / (total - first.total);
    return spare >= 0 && spare <= 1 ? { since: first.at, spare } : null;
  } catch {
    return null;
  }
}

function hasHeadroom(startedAt, health) {
  if (!health.normal || !Number.isFinite(health.load) || health.load < 0) return false;
  // Short deterministic windows for the isolated queue test fixtures.
  if (process.env.RAFPOT_QUEUE_CPU_SPARE !== undefined) {
    const spare = Number(process.env.RAFPOT_QUEUE_CPU_SPARE);
    return spare >= 0.5 && spare <= 1;
  }
  const now = Date.now();
  return now - startedAt >= 5000 && health.cpu?.since >= startedAt &&
    now - health.cpu.since <= 5000 && health.cpu.spare >= 0.5;
}

function isPidAlive(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (e) {
    return e.code === 'EPERM';
  }
}

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

function withLock(fn) {
  mkdirSync(QUEUE_DIR, { recursive: true });
  const deadline = Date.now() + 15_000;
  for (;;) {
    try {
      mkdirSync(LOCK_DIR);
      break;
    } catch (e) {
      if (e.code !== 'EEXIST') throw e;
      try {
        if (Date.now() - statSync(LOCK_DIR).mtimeMs > LOCK_STALE_MS) {
          rmdirSync(LOCK_DIR);
          continue;
        }
      } catch {
        continue;
      }
      if (Date.now() > deadline) {
        throw new Error(`timed out waiting for queue lock ${LOCK_DIR}`);
      }
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 20);
    }
  }
  try {
    return fn();
  } finally {
    try { rmdirSync(LOCK_DIR); } catch {}
  }
}

function readState() {
  // Never treat an unreadable reservation as a free slot.
  let raw;
  try {
    raw = JSON.parse(readFileSync(STATE_FILE, 'utf8'));
  } catch (err) {
    if (err.code === 'ENOENT') return { active: [], waiting: [] };
    throw new Error('Cannot read queue state at ' + STATE_FILE, { cause: err });
  }
  if (!Array.isArray(raw?.active) || !Array.isArray(raw.waiting)) {
    throw new Error('Invalid queue state at ' + STATE_FILE);
  }
  const alive = job => isPidAlive(job?.pid);
  return { active: raw.active.filter(alive), waiting: raw.waiting.filter(alive) };
}

function writeState(state) {
  const tmp = `${STATE_FILE}.${process.pid}.${randomBytes(3).toString('hex')}.tmp`;
  writeFileSync(tmp, JSON.stringify(state, null, 2) + '\n');
  renameSync(tmp, STATE_FILE);
}

// A third job may use spare capacity in Automatic mode. A heavy pair has
// first claim on that capacity. Never add a fourth job or bypass a light waiter.
function spareLightSlot(state, profile, health, heavy, lights, lightAhead) {
  if (!health.ok || profile.tier !== 'strong' || heavy.length !== 1 || lights.length !== 1 || lightAhead) return false;
  const next = nextHeavy(state.waiting, heavy[0]).job;
  if (next && canPair(heavy[0], next)) return false;
  const newest = Math.max(lights[0].startedAt, heavy[0].startedAt);
  return hasHeadroom(newest, health) && queueMode() === 'auto';
}

// Decides whether entry `id` in state.waiting may start right now.
// Reserve capacity for waiting heavy jobs while keeping light work moving.
function canAcquire(state, id, profile, health, waitedMs) {
  const idx = state.waiting.findIndex((w) => w.id === id);
  if (idx === -1) return { ok: false, reason: 'not queued' };
  const entry = state.waiting[idx];
  const ahead = state.waiting.slice(0, idx);

  const heavy = state.active.filter((a) => a.lane === 'heavy');
  let skipped;
  const lights = state.active.filter((a) => a.lane === 'light');
  let extraLight = false;

  if (entry.lane === 'heavy') {
    if (heavy.length >= profile.heavySlots) return { ok: false, reason: 'heavy slot busy' };
    const turn = nextHeavy(state.waiting, heavy[0]);
    if (turn.job !== entry) return { ok: false, reason: 'waiting behind heavy job' };
    skipped = turn.skipped;
    const mode = queueMode();
    if (heavy.length) {
      if (!canPair(heavy[0], entry)) return { ok: false, reason: 'waiting for exclusive access' };
      if (mode !== 'auto') return { ok: false, reason: 'conservative mode' };
      if (!hasHeadroom(heavy[0].startedAt, health)) return { ok: false, reason: 'waiting for headroom' };
    }
    // Wait for any extra light work to drain before starting another heavy.
    if (lights.length > profile.lightDuringHeavy) return { ok: false, reason: 'waiting for light jobs to drain' };
  } else {
    // Reserve space for a waiting heavy even between consecutive heavy jobs.
    const sharing = heavy.length > 0 || ahead.some((w) => w.lane === 'heavy');
    const maxLightNow = sharing ? profile.lightDuringHeavy : profile.lightSlots;
    if (maxLightNow <= 0) return { ok: false, reason: 'heavy job owns the machine' };
    const lightAhead = ahead.filter((w) => w.lane === 'light').length;
    if (lights.length + lightAhead >= maxLightNow) {
      extraLight = spareLightSlot(state, profile, health, heavy, lights, lightAhead);
      if (!extraLight) return { ok: false, reason: 'light slots full' };
    }
  }

  // Health gate: if the machine is overloaded, pause unless the queue itself is completely empty
  // and we've already waited past LOAD_BYPASS_MS (prevents deadlock from unrelated background apps).
  if (!health.ok) {
    if (state.active.length === 0 && waitedMs >= LOAD_BYPASS_MS) {
      return { ok: true, skipped, bypassedHealth: health.reason };
    }
    return { ok: false, reason: health.reason };
  }
  return { ok: true, skipped, extraLight };
}

function appendHistory(record) {
  try {
    mkdirSync(QUEUE_DIR, { recursive: true });
    appendFileSync(HISTORY_FILE, JSON.stringify(record) + '\n');
  } catch {}
}

function readRecentHistory(limit = 20) {
  if (!existsSync(HISTORY_FILE)) return [];
  try {
    const lines = readFileSync(HISTORY_FILE, 'utf8').trim().split('\n').filter(Boolean);
    return lines.slice(-limit).map((l) => {
      try { return JSON.parse(l); } catch { return null; }
    }).filter(Boolean);
  } catch {
    return [];
  }
}

// History is shared by unrelated projects. Match the exact run across every
// worktree, including failed checks, without retaining old commands.
async function showStats(run) {
  const waits = [], integration = [], builder = [], light = [];
  let overlapped = 0, failedDuringOverlap = 0, slowLight = 0, extraLight = 0, unclassifiedHeavy = 0;
  if (existsSync(HISTORY_FILE)) {
    const file = await open(HISTORY_FILE, 'r');
    try {
      for await (const line of file.readLines()) {
        let row;
        try { row = JSON.parse(line); } catch { continue; }
        if (row?.run !== run || !Number.isFinite(row.waitMs) || row.waitMs < 0) continue;
        waits.push(row.waitMs);
        if (row.lane === 'light') {
          light.push(row.waitMs);
          if (row.runMs > 90_000) slowLight++;
          if (row.extraLight === true) extraLight++;
        } else if (row.lane === 'heavy') {
          if (typeof row.priority === 'boolean') (row.priority ? integration : builder).push(row.waitMs);
          else unclassifiedHeavy++;
          if (row.overlapped) {
            overlapped++;
            if (row.exitCode !== 0) failedDuringOverlap++;
          }
        }
      }
    } finally {
      await file.close();
    }
  }
  console.log(JSON.stringify({ run, ...summary(waits), integration: summary(integration),
    builder: summary(builder), light: summary(light), unclassifiedHeavy, overlapped, failedDuringOverlap, slowLight, extraLight }));
}

function summary(waits) {
  waits.sort((a, b) => a - b);
  const jobs = waits.length;
  const medianWaitMs = jobs ? (waits[Math.floor((jobs - 1) / 2)] + waits[Math.floor(jobs / 2)]) / 2 : null;
  return { jobs, medianWaitMs, maxWaitMs: waits.at(-1) ?? null };
}

function runId(value) {
  if (!value || !/^[a-zA-Z0-9][a-zA-Z0-9._-]{0,127}$/.test(value)) throw new Error('expected --run <id>');
  return value;
}

function parseArgs(argv) {
  const [cmd, ...rest] = argv;
  if (!cmd || cmd === '-h' || cmd === '--help') return { mode: 'help' };
  if (cmd === 'status') return { mode: 'status' };
  if (cmd === 'stats') {
    if (rest.length !== 2 || rest[0] !== '--run') throw new Error('usage: stats --run <id>');
    return { mode: 'stats', run: runId(rest[1]) };
  }
  if (cmd !== 'light' && cmd !== 'heavy') {
    throw new Error(`expected light, heavy, status or stats (got "${cmd}")`);
  }
  let run;
  let label = '', priority = false, isolated = false;
  let shellCmd = null;
  let cmdArgs = [];
  for (let i = 0; i < rest.length; i++) {
    const a = rest[i];
    if (a === '--') {
      cmdArgs = rest.slice(i + 1);
      break;
    } else if (a === '--priority' || a === '--isolated') {
      if (cmd !== 'heavy') throw new Error(a + ' requires the heavy lane');
      if (a === '--priority') priority = true;
      else isolated = true;
    } else if (a === '--run') {
      run = runId(rest[++i]);
    } else if (a === '--label') {
      label = rest[++i] ?? '';
    } else if (a === '--sh' || a === '-c') {
      shellCmd = rest[++i];
      if (shellCmd === undefined) throw new Error(`${a} requires a command string`);
      break;
    } else {
      cmdArgs = rest.slice(i);
      break;
    }
  }
  if (!shellCmd && cmdArgs.length === 0) {
    throw new Error('missing command after "--" or "--sh"');
  }
  return {
    mode: 'run',
    lane: cmd,
    run,
    label: label || cmd + ' check',
    priority, isolated,
    shellCmd,
    cmdArgs,
  };
}

function removeSelf(id, entry) {
  try {
    withLock(() => {
      const state = readState();
      const own = state.active.find(job => job.id === id);
      if (own?.overlapped) entry.overlapped = true;
      state.active = state.active.filter((x) => x.id !== id);
      state.waiting = state.waiting.filter((x) => x.id !== id);
      writeState(state);
    });
  } catch {}
}

function spawnCommand(parsed) {
  const useCaffeinate =
    platform() === 'darwin' &&
    process.env.RAFPOT_QUEUE_NO_CAFFEINATE !== '1' &&
    existsSync(CAFFEINATE);

  let file;
  let args;
  if (parsed.shellCmd !== null) {
    if (platform() === 'win32') {
      file = process.env.ComSpec || 'cmd.exe';
      args = ['/d', '/s', '/c', parsed.shellCmd];
    } else {
      file = '/bin/sh';
      args = ['-c', parsed.shellCmd];
    }
  } else {
    [file, ...args] = parsed.cmdArgs;
  }

  if (useCaffeinate) {
    return spawn(CAFFEINATE, ['-i', '--', file, ...args], { stdio: 'inherit' });
  }
  return spawn(file, args, { stdio: 'inherit' });
}

async function runJob(parsed) {
  const profile = machineProfile();
  const id = `${process.pid}-${Date.now()}-${randomBytes(4).toString('hex')}`;
  const enqueuedAt = Date.now();
  const entry = { id, pid: process.pid, run: parsed.run, lane: parsed.lane, label: parsed.label, enqueuedAt,
    priority: parsed.priority, isolated: parsed.isolated, ...(parsed.lane === 'heavy' ? identity() : {}) };
  let child = null;
  let cleaned = false;

  const cleanup = () => {
    if (cleaned) return;
    cleaned = true;
    removeSelf(id, entry);
  };

  for (const sig of ['SIGINT', 'SIGTERM', 'SIGHUP']) {
    process.on(sig, () => {
      if (child) {
        try { child.kill(sig); } catch {}
        return; // Keep the reservation until the command exits.
      }
      cleanup();
      process.exit(sig === 'SIGINT' ? 130 : 143);
    });
  }
  process.on('exit', cleanup);

  // Enqueue
  withLock(() => {
    const state = readState();
    state.waiting.push(entry);
    writeState(state);
  });

  // Wait until we hold a slot
  let announced = false;
  let bypassedHealth = null;
  for (;;) {
    const waitedMs = Date.now() - enqueuedAt;
    const health = checkHealth(profile);
    if ((entry.isolated || entry.lane === 'light') && profile.tier === 'strong') health.cpu = sampleCpu();
    let decision;
    withLock(() => {
      const state = readState();
      decision = canAcquire(state, id, profile, health, waitedMs);
      if (decision.ok) {
        state.waiting = state.waiting.filter((x) => x.id !== id);
        if (decision.skipped) decision.skipped.nextTurn = true;
        if (decision.extraLight) entry.extraLight = true;
        const other = entry.lane === 'heavy' && state.active.find(job => job.lane === 'heavy');
        if (other) other.overlapped = entry.overlapped = true;
        state.active.push({ ...entry, startedAt: Date.now() });
        writeState(state);
      }
    });
    if (decision.ok) {
      bypassedHealth = decision.bypassedHealth ?? null;
      break;
    }
    if (!announced && waitedMs >= 1000) {
      announced = true;
      process.stderr.write(`[queue] waiting (${parsed.lane}, ${decision.reason}): ${parsed.label}\n`);
    }
    await sleep(POLL_MS);
  }

  const startedAt = Date.now();
  const waitMs = startedAt - enqueuedAt;
  if (bypassedHealth) {
    process.stderr.write(`[queue] proceeding after ${Math.round(waitMs / 1000)}s idle-queue wait (${bypassedHealth}): ${parsed.label}\n`);
  }

  let exitCode = 1;
  try {
    exitCode = await new Promise((resolve) => {
      child = spawnCommand(parsed);
      child.on('error', (err) => {
        process.stderr.write(`[queue] failed to start command: ${err.message}\n`);
        resolve(127);
      });
      child.on('exit', (code, signal) => {
        if (code !== null) resolve(code);
        else resolve(signal === 'SIGINT' ? 130 : 143);
      });
    });
  } finally {
    const runMs = Date.now() - startedAt;
    cleanup();
    appendHistory({
      ts: new Date().toISOString(),
      run: parsed.run,
      lane: parsed.lane,
      priority: parsed.priority,
      overlapped: !!entry.overlapped,
      extraLight: entry.extraLight,
      waitMs,
      runMs,
      exitCode,
    });
  }
  process.exit(exitCode);
}

function showStatus() {
  const profile = machineProfile();
  profile.mode = queueMode();
  if (profile.mode === 'conservative') profile.heavySlots = 1;
  const health = checkHealth(profile);
  const state = existsSync(QUEUE_DIR) ? withLock(() => {
    const s = readState();
    writeState(s);
    return s;
  }) : { active: [], waiting: [] };
  const recent = readRecentHistory(15);
  process.stdout.write(JSON.stringify({
    queueDir: QUEUE_DIR,
    profile,
    health: { ok: health.ok, reason: health.reason ?? null, load1m: readCpuLoad() },
    active: state.active,
    waiting: state.waiting,
    recent,
  }, null, 2) + '\n');
}

try {
  const parsed = parseArgs(process.argv.slice(2));
  if (parsed.mode === 'help') {
    process.stdout.write(
      'usage:\n' +
      '  node queue.mjs light|heavy [--isolated] [--priority] [--run <id>] [--label <name>] -- <cmd> [args...]\n' +
      '  node queue.mjs light|heavy [--isolated] [--priority] [--run <id>] [--label <name>] --sh "<shell command>"\n' +
      '  --isolated and --priority apply only to heavy checks.\n' +
      '  node queue.mjs status\n  node queue.mjs stats --run <id>\n'
    );
  } else if (parsed.mode === 'stats') {
    await showStats(parsed.run);
  } else if (parsed.mode === 'status') {
    showStatus();
  } else {
    await runJob(parsed);
  }
} catch (e) {
  process.stderr.write(`queue: ${e.message}\n`);
  process.exit(1);
}

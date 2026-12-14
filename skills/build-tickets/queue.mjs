#!/usr/bin/env node
// Machine-adaptive queue for local builds, tests, typechecks, and simulators/emulators.
// Zero dependencies. Shared across every worktree on the same machine so parallel builders
// think in the cloud while taking turns on the local CPU and RAM.
//
//   node queue.mjs light [--label <name>] -- <cmd> [args...]
//   node queue.mjs heavy [--label <name>] -- <cmd> [args...]
//   node queue.mjs light [--label <name>] --sh "<shell command>"
//   node queue.mjs status
//   node queue.mjs stats --run <id>   (pass --run <id> on each light/heavy call)
//
// Lanes:
//   heavy  full suites, whole-project typechecks, builds, simulators, Docker (always 1 at a time)
//   light  isolated browser specs, focused tests, scoped typechecks and lint (1-3 by CPU/RAM)
//
// Auto-sizing (100% automatic; env vars exist only for tests):
//   weak   <= 8 CPUs or <= 16 GB RAM  -> heavy=1, light=1, lightDuringHeavy=0
//   mid    <= 14 CPUs or <= 32 GB RAM -> heavy=1, light=2, lightDuringHeavy=1
//   strong >= 15 CPUs and > 32 GB RAM -> heavy=1, light=3, lightDuringHeavy=1
//
// Exit code matches the wrapped command. Dead/crashed holders are reaped automatically by PID.

import {
  readFileSync, writeFileSync, renameSync, mkdirSync, rmdirSync,
  statSync, existsSync, appendFileSync,
} from 'node:fs';
import { open } from 'node:fs/promises';
import { execFileSync, spawn } from 'node:child_process';
import { cpus, totalmem, freemem, loadavg, homedir, tmpdir, platform } from 'node:os';
import { join } from 'node:path';
import { randomBytes } from 'node:crypto';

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

function machineProfile() {
  const cpuCount = Math.max(1, Number(process.env.RAFPOT_QUEUE_CPUS || cpus().length || 4));
  const memGB = Number(process.env.RAFPOT_QUEUE_MEM_GB || (totalmem() / 1024 ** 3));
  let tier = 'strong';
  let lightSlots = 3;
  let lightDuringHeavy = 1;
  if (cpuCount <= 8 || memGB <= 16) {
    tier = 'weak';
    lightSlots = 1;
    lightDuringHeavy = 0;
  } else if (cpuCount <= 14 || memGB <= 32) {
    tier = 'mid';
    lightSlots = 2;
    lightDuringHeavy = 1;
  }
  const maxLoad = Number((Math.max(2, cpuCount * 0.85)).toFixed(2));
  return {
    tier,
    cpuCount,
    memGB: Number(memGB.toFixed(1)),
    heavySlots: 1,
    lightSlots,
    lightDuringHeavy,
    maxLoad,
  };
}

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
    return p === 'normal' ? { ok: true } : { ok: false, reason: `memory pressure ${p}` };
  }
  if (platform() === 'darwin') {
    try {
      const level = Number(execFileSync('sysctl', ['-n', 'kern.memorystatus_vm_pressure_level'], {
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'ignore'],
      }).trim());
      // 1 = normal, 2 = warning, 4 = critical
      if (level >= 2) return { ok: false, reason: `macOS memory pressure level ${level}` };
      return { ok: true };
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
        return { ok: true };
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
  return checkMemoryPressure(profile.memGB);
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
  if (!existsSync(STATE_FILE)) return { active: [], waiting: [] };
  try {
    const raw = JSON.parse(readFileSync(STATE_FILE, 'utf8'));
    const active = Array.isArray(raw.active) ? raw.active.filter((x) => isPidAlive(x?.pid)) : [];
    const waiting = Array.isArray(raw.waiting) ? raw.waiting.filter((x) => isPidAlive(x?.pid)) : [];
    return { active, waiting };
  } catch {
    return { active: [], waiting: [] };
  }
}

function writeState(state) {
  const tmp = `${STATE_FILE}.${process.pid}.${randomBytes(3).toString('hex')}.tmp`;
  writeFileSync(tmp, JSON.stringify(state, null, 2) + '\n');
  renameSync(tmp, STATE_FILE);
}

// Decides whether entry `id` in state.waiting may start right now.
// Enforces lane limits + FIFO fairness so waiting heavy jobs are never starved by light jobs.
function canAcquire(state, id, profile, health, waitedMs) {
  const idx = state.waiting.findIndex((w) => w.id === id);
  if (idx === -1) return { ok: false, reason: 'not queued' };
  const entry = state.waiting[idx];
  const ahead = state.waiting.slice(0, idx);

  const activeHeavy = state.active.filter((a) => a.lane === 'heavy').length;
  const activeLight = state.active.filter((a) => a.lane === 'light').length;

  if (entry.lane === 'heavy') {
    // Must be first heavy job in line.
    if (ahead.some((w) => w.lane === 'heavy')) return { ok: false, reason: 'waiting behind heavy job' };
    // Never two heavy jobs at once.
    if (activeHeavy >= profile.heavySlots) return { ok: false, reason: 'heavy slot busy' };
    // On weak laptops, wait for active light jobs to drain; on mid/strong, allow at most lightDuringHeavy.
    if (activeLight > profile.lightDuringHeavy) return { ok: false, reason: 'waiting for light jobs to drain' };
  } else {
    // Reserve only the capacity that can coexist with a heavy job. A new light
    // never delays an older heavy, even between two consecutive heavy jobs.
    const sharing = activeHeavy > 0 || ahead.some((w) => w.lane === 'heavy');
    const maxLightNow = sharing ? profile.lightDuringHeavy : profile.lightSlots;
    if (maxLightNow <= 0) return { ok: false, reason: 'heavy job owns the machine' };
    const lightAhead = ahead.filter((w) => w.lane === 'light').length;
    if (activeLight + lightAhead >= maxLightNow) return { ok: false, reason: 'light slots full' };
  }

  // Health gate: if the machine is overloaded, pause unless the queue itself is completely empty
  // and we've already waited past LOAD_BYPASS_MS (prevents deadlock from unrelated background apps).
  if (!health.ok) {
    if (state.active.length === 0 && waitedMs >= LOAD_BYPASS_MS) {
      return { ok: true, bypassedHealth: health.reason };
    }
    return { ok: false, reason: health.reason };
  }
  return { ok: true };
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
// worktree, including failed checks, without loading old commands into memory.
async function showStats(run) {
  const waits = [];
  if (existsSync(HISTORY_FILE)) {
    const file = await open(HISTORY_FILE, 'r');
    try {
      for await (const line of file.readLines()) {
        let row;
        try { row = JSON.parse(line); } catch { continue; }
        if (row?.run === run && Number.isFinite(row.waitMs) && row.waitMs >= 0) waits.push(row.waitMs);
      }
    } finally {
      await file.close();
    }
  }
  waits.sort((a, b) => a - b);
  const jobs = waits.length;
  const medianWaitMs = jobs ? (waits[Math.floor((jobs - 1) / 2)] + waits[Math.floor(jobs / 2)]) / 2 : null;
  console.log(JSON.stringify({ run, jobs, medianWaitMs, maxWaitMs: waits.at(-1) ?? null }));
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
  let label = '';
  let shellCmd = null;
  let cmdArgs = [];
  for (let i = 0; i < rest.length; i++) {
    const a = rest[i];
    if (a === '--') {
      cmdArgs = rest.slice(i + 1);
      break;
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
  const displayCmd = shellCmd ?? cmdArgs.join(' ');
  return {
    mode: 'run',
    lane: cmd,
    run,
    label: label || displayCmd.slice(0, 80),
    shellCmd,
    cmdArgs,
    displayCmd,
  };
}

function removeSelf(id) {
  try {
    withLock(() => {
      const state = readState();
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
  let child = null;
  let cleaned = false;

  const cleanup = () => {
    if (cleaned) return;
    cleaned = true;
    removeSelf(id);
  };

  for (const sig of ['SIGINT', 'SIGTERM', 'SIGHUP']) {
    process.on(sig, () => {
      if (child && !child.killed) {
        try { child.kill(sig); } catch {}
      }
      cleanup();
      process.exit(sig === 'SIGINT' ? 130 : 143);
    });
  }
  process.on('exit', cleanup);

  // Enqueue
  withLock(() => {
    const state = readState();
    state.waiting.push({ id, pid: process.pid, run: parsed.run, lane: parsed.lane, label: parsed.label, enqueuedAt });
    writeState(state);
  });

  // Wait until we hold a slot
  let announced = false;
  let bypassedHealth = null;
  for (;;) {
    const waitedMs = Date.now() - enqueuedAt;
    const health = checkHealth(profile);
    let decision;
    withLock(() => {
      const state = readState();
      decision = canAcquire(state, id, profile, health, waitedMs);
      if (decision.ok) {
        state.waiting = state.waiting.filter((x) => x.id !== id);
        state.active.push({
          id,
          pid: process.pid,
          run: parsed.run,
          lane: parsed.lane,
          label: parsed.label,
          enqueuedAt,
          startedAt: Date.now(),
        });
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
      label: parsed.label,
      waitMs,
      runMs,
      exitCode,
      cmd: parsed.displayCmd.slice(0, 200),
    });
  }
  process.exit(exitCode);
}

function showStatus() {
  const profile = machineProfile();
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
      '  node queue.mjs light|heavy [--run <id>] [--label <name>] -- <cmd> [args...]\n' +
      '  node queue.mjs light|heavy [--run <id>] [--label <name>] --sh "<shell command>"\n' +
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

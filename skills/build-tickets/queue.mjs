#!/usr/bin/env node
// Machine-adaptive queue for local builds, tests, typechecks, and simulators/emulators.
// Zero dependencies. Shared across every worktree on the same machine so parallel builders
// think in the cloud while taking turns on the local CPU and RAM.
//
//   node queue.mjs submit quick|light|heavy --run <run> --ticket <id> --kind <name> -- <cmd> [args...]
//   node queue.mjs final --run <run> --ticket <id>  # JSON array of submit arguments on stdin
//   node queue.mjs jobs --run <run> | wait <id>... | cancel <id>
//   node queue.mjs quiet   # fail if this checkout still has waiting or running work
//   node queue.mjs light [--label <name>] -- <cmd> [args...]
//   node queue.mjs heavy [--isolated] [--priority] [--label <name>] -- <cmd> [args...]
//   node queue.mjs light [--label <name>] --sh "<shell command>"
//   node queue.mjs status
//   node queue.mjs stats --run <id>   (pass --run <id> on each light/heavy call)
//
// Lanes:
//   heavy  full suites, whole-project typechecks, builds, simulators, Docker (exclusive by default)
//   quick  short light checks expected to finish within 30s, with a stable --kind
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
import { cpus, freemem, loadavg, platform } from 'node:os';
import { join } from 'node:path';
import { randomBytes, createHash } from 'node:crypto';
import { canPair, machineProfile, nextHeavy, nextLight, served, classify } from './queue-policy.mjs';

import { QUEUE_DIR, submit, saveJob, loadJob, listJobs, collect, revision, newId, pruneJobs, finished } from './queue-jobs.mjs';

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
    return { project, workspace, projectName: realpathSync(roots[0]).split(/[\\/]/).slice(-2,-1)[0] };
  } catch {
    return {};
  }
}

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
  const memory = checkMemoryPressure(profile.memGB);
  if (!memory.ok) return { ...memory, load, pressure: true };
  if (load !== null && load > profile.maxLoad) {
    return { ...memory, load, ok: false, reason: 'CPU load above ' + profile.maxLoad };
  }
  return { ...memory, load };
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

function hasHeadroom(startedAt, health, required = 0.5) {
  if (!health.normal || !Number.isFinite(health.load) || health.load < 0) return false;
  // Short deterministic windows for the isolated queue test fixtures.
  if (process.env.RAFPOT_QUEUE_CPU_SPARE !== undefined) {
    const spare = Number(process.env.RAFPOT_QUEUE_CPU_SPARE);
    return spare >= required && spare <= 1;
  }
  const now = Date.now();
  return now - startedAt >= 5000 && health.cpu?.since >= startedAt &&
    now - health.cpu.since <= 5000 && health.cpu.spare >= required;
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

function bootSession() {
  try {
    if (platform() === 'darwin') return execFileSync('sysctl', ['-n', 'kern.bootsessionuuid'], { encoding: 'utf8' }).trim();
    if (platform() === 'linux') return readFileSync('/proc/sys/kernel/random/boot_id', 'utf8').trim();
  } catch {}
}
const boot = bootSession();

function runnerAlive(job) {
  return !(boot && job.boot && boot !== job.boot) && isPidAlive(job.pid);
}
function childAlive(job) {
  if (boot && job.boot && boot !== job.boot) return false;
  if (!job.childPid) return false;
  if (platform() !== 'win32') {
    try { process.kill(-job.childPid, 0); return true; } catch (e) { if (e.code === 'EPERM') return true; }
  }
  return isPidAlive(job.childPid);
}

function closeReceipt(entry, status, exitCode, detail) {
  if (entry.durable) saveJob({ ...entry, endedAt: Date.now(), status, exitCode, detail });
}

function keep(job) {
  if (runnerAlive(job)) return true;
  if (!job.durable) return false;
  if (childAlive(job)) {
    job.reason = 'Runner interrupted, check still running';
    return true;
  }
  const receipt = loadJob(job.id);
  if (!finished(receipt)) closeReceipt(job, 'interrupted', 125, 'Runner exited without a result');
  return false;
}

function readState() {
  let raw;
  try {
    raw = JSON.parse(readFileSync(STATE_FILE, 'utf8'));
  } catch (err) {
    if (err.code === 'ENOENT') return { active: [], waiting: [] };
    throw new Error('Cannot read queue state at ' + STATE_FILE, { cause: err });
  }
  if (!Array.isArray(raw?.active) || !Array.isArray(raw.waiting))
    throw new Error('Invalid queue state at ' + STATE_FILE);
  return { ...raw, active: raw.active.filter(keep), waiting: raw.waiting.filter(keep) };
}

function writeState(state) {
  const tmp = STATE_FILE + '.' + randomBytes(8).toString('hex') + '.tmp';
  writeFileSync(tmp, JSON.stringify(state) + '\n', { mode: 0o600 });
  renameSync(tmp, STATE_FILE);
}

// The runner may have died before registration, or a v1.16 process may
// already have pruned the reservation. Do not retry a surviving child.
function reconcile(job) {
  if (finished(job) || runnerAlive(job)) return;
  withLock(() => {
    const state = readState();
    const current = loadJob(job.id);
    if (!finished(current) && !childAlive(current))
      closeReceipt(current, 'interrupted', 125, 'Lost contact with runner');
    writeState(state);
  });
}

function cancel(id) {
  withLock(() => {
    const state = readState();
    const job = state.waiting.find(j => j.durable && j.id === id);
    if (!job) throw new Error('only a waiting job can be cancelled');
    closeReceipt(job, 'cancelled', 125, 'Explicit cancellation');
    state.waiting = state.waiting.filter(j => j !== job);
    writeState(state);
  });
}

// Called under the admission lock. Launchers can arrive out of order, so only
// the checkout's current commit may retire waiters. Do not hash a dirty tree
// under this lock or infer that two commands with the same kind are duplicates.
function registerJob(state, entry) {
  if (entry.durable) {
    let head;
    try {
      head = execFileSync('git', ['rev-parse', '--verify', 'HEAD'], {
        encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], timeout: 1000,
      }).trim();
    } catch {
      // If HEAD is temporarily unreadable, leave retirement to checkRevision.
    }
    if (head && entry.head !== head) {
      closeReceipt(entry, 'stale', 125, 'Superseded by checkout commit ' + head);
      return false;
    }
    saveJob(entry);
    if (head) state.waiting = state.waiting.filter(job => {
      if (!job.durable || job.run !== entry.run || job.ticket !== entry.ticket ||
          job.workspace !== entry.workspace || !job.head || job.head === head) return true;
      closeReceipt(job, 'stale', 125, 'Superseded by checkout commit ' + head);
      return false;
    });
  }
  state.waiting.push(entry);
  return true;
}

function capacity(state, entry, profile, health) {
  const heavy = state.active.filter(a => a.lane === 'heavy');
  const lights = state.active.filter(a => a.lane === 'light');
  const automatic = profile.tier === 'strong' && queueMode() === 'auto';
  const lastStart = Math.max(0, ...state.active.map(j => j.startedAt));
  const cooling = state.coolUntil > Date.now();
  const spare = () => automatic && !cooling && health.ok && hasHeadroom(lastStart, health);
  // A single genuinely short check can use modest headroom even when the
  // trailing load average still includes an earlier burst. Never relax heavy limits.
  const reserved = automatic && entry.quick && !lights.some(j => j.quick);
  const shortSlot = reserved && !cooling && heavy.length <= 1 && hasHeadroom(lastStart, health, 0.25);
  if (!health.ok && !shortSlot && (health.pressure || state.active.length || Date.now() - entry.enqueuedAt < LOAD_BYPASS_MS))
    return { reason: health.reason };
  const turn = nextHeavy(state.waiting, heavy, state.turns?.heavy);
  if (entry.lane === 'heavy') {
    if (turn.job !== entry) return { reason: 'Waiting for a heavy turn' };
    if (heavy.length >= profile.heavySlots) return { reason: 'Heavy slots full' };
    if (heavy.length) {
      if (!heavy.every(other => canPair(other, entry))) return { reason: 'Needs exclusive resources' };
      if (!automatic) return { reason: 'Conservative mode' };
      if (cooling) return { reason: 'Cooling down after overlapping failures' };
      if (!spare()) return { reason: 'Waiting for spare CPU and memory' };
    }
    // Allow the same three checks in either arrival order. Leave the second
    // heavy slot closed until one of the two light checks finishes.
    if (lights.length > profile.lightDuringHeavy) {
      if (heavy.length || lights.length !== 2 || !automatic)
        return { reason: 'Waiting for light checks to finish' };
      if (!spare()) return { reason: 'Waiting for spare CPU and memory' };
    }
    return { skipped: turn.skipped };
  }
  const quick = automatic && entry.quick;
  const light = nextLight(state.waiting, lights, state.turns?.light, automatic);
  if (light.job !== entry) return { reason: 'Waiting for a light turn' };
  const sharing = heavy.length || state.waiting.slice(0, state.waiting.indexOf(entry)).some(j => j.lane === 'heavy');
  const limit = sharing ? profile.lightDuringHeavy : profile.lightSlots;
  // A normal light job may borrow otherwise idle capacity beside one heavy.
  // A short check gets first claim even if a second heavy is waiting.
  if (lights.length >= limit) {
    const canBorrow = heavy.length === 1 && !(turn.job && canPair(heavy[0], turn.job));
    if (!heavy.length) return { reason: 'Waiting for heavy check to start' };
    if (lights.length !== 1 || !(reserved || canBorrow)) return { reason: 'Light slots full' };
    if (!shortSlot && !(canBorrow && spare())) return { reason: 'Waiting for spare CPU and memory' };
    return { extraLight: true, passed: light.skipped };
  }
  if (automatic && !quick && !sharing && lights.length >= 2 && !lights.some(j => j.quick))
    return { reason: 'Reserved for quick checks' };
  return { passed: light.skipped };
}

function canAcquire(state, entry, profile, health) {
  const decision = capacity(state, entry, profile, health);
  if (!decision.reason && !health.ok && !entry.quick) decision.bypassedHealth = health.reason;
  return decision;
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
  const waits = [], integration = [], builder = [], light = [], quick = [];
  const reasons = new Map();
  let reclassified = 0;
  let overlapped = 0, failedDuringOverlap = 0, slowLight = 0, extraLight = 0, unclassifiedHeavy = 0;
  if (existsSync(HISTORY_FILE)) {
    const file = await open(HISTORY_FILE, 'r');
    try {
      for await (const line of file.readLines()) {
        let row;
        try { row = JSON.parse(line); } catch { continue; }
        if (row?.run !== run || !Number.isFinite(row.waitMs) || row.waitMs < 0) continue;
        waits.push(row.waitMs);
        if (row.quick) quick.push(row.waitMs);
        if (row.requested === 'light' && row.lane === 'heavy') reclassified++;
        for (const reason of row.waitReasons ?? []) reasons.set(reason, (reasons.get(reason) ?? 0) + 1);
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
    quick: { ...summary(quick), withinMinute: quick.filter(ms => ms <= 60_000).length,
      p90WaitMs: quick[Math.ceil(quick.length * 0.9) - 1] ?? null },
    waitReasons: Object.fromEntries(reasons), reclassified,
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

function parseArgs(argv, inFinal = false) {
  let [cmd, ...rest] = argv;
  if (!cmd || cmd === '-h' || cmd === '--help') return { mode: 'help' };
  if (cmd === 'runner' && process.send) return { mode: 'runner' };
  if (cmd === 'jobs' && rest[0] === '--run') return { mode: 'jobs', run: runId(rest[1]) };
  if (cmd === 'wait' && rest.length) return { mode: cmd, ids: rest };
  if (cmd === 'cancel') return { mode: cmd, id: rest[0] };
  if (cmd === 'quiet' && !rest.length) return { mode: cmd };
  if (cmd === 'final') {
    if (rest.length !== 4 || rest[0] !== '--run' || rest[2] !== '--ticket')
      throw new Error('usage: final --run <run> --ticket <id> with JSON on stdin');
    return { mode: cmd, run: runId(rest[1]), ticket: runId(rest[3].replace(/^#/, '')) };
  }
  if (cmd === 'status') return { mode: 'status' };
  if (cmd === 'stats') {
    if (rest.length !== 2 || rest[0] !== '--run') throw new Error('usage: stats --run <id>');
    return { mode: 'stats', run: runId(rest[1]) };
  }
  const mode = cmd === 'submit' ? 'submit' : 'run';
  if (mode === 'submit') cmd = rest.shift();
  const quick = cmd === 'quick';
  if (quick) cmd = 'light';
  if (cmd !== 'light' && cmd !== 'heavy') {
    throw new Error(`expected light, heavy, status or stats (got "${cmd}")`);
  }
  let run, kind, ticket, owner;
  let label = '', priority = false, isolated = false, committed = false, first = quick;
  let shellCmd = null;
  let cmdArgs = [];
  for (let i = 0; i < rest.length; i++) {
    const a = rest[i];
    if (a === '--') {
      cmdArgs = rest.slice(i + 1);
      break;
    } else if (a === '--first') {
      if (!inFinal) throw new Error('--first requires a final group');
      first = true;
    } else if (a === '--isolated') {
      isolated = true;
    } else if (a === '--committed') {
      if (mode !== 'submit') throw new Error('--committed requires submit');
      committed = true;
    } else if (a === '--priority') {
      if (cmd !== 'heavy') throw new Error('--priority requires the heavy lane');
      priority = true;
    } else if (a === '--kind') {
      kind = runId(rest[++i]);
    } else if (a === '--ticket') {
      ticket = runId(rest[++i]?.replace(/^#/, ''));
    } else if (a === '--owner') {
      owner = runId(rest[++i]);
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
  if (mode === 'submit' && (!run || !ticket || !kind)) throw new Error('submit requires --run, --ticket and --kind');
  if (committed && kind === 'none') throw new Error('none is reserved for deferred checks');
  if (quick && !kind) throw new Error('quick requires --kind');
  return {
    mode, kind, ticket, owner, quick, committed, first,
    lane: cmd,
    run,
    label: label || cmd + ' check',
    priority, isolated,
    shellCmd,
    cmdArgs,
  };
}

// Validate the whole set before starting anything. Commands stay in memory.
// Announce each durable ID as soon as its runner acknowledges registration.
async function submitFinal({ run, ticket }) {
  let rows;
  try { rows = JSON.parse(readFileSync(0, 'utf8')); }
  catch { throw new Error('final expects a JSON array of submit argument arrays'); }
  if (!Array.isArray(rows) || !rows.length) throw new Error('expected at least one check');
  const checks = rows.map(row => {
    if (!Array.isArray(row) || !row.every(arg => typeof arg === 'string') ||
        !['quick', 'light', 'heavy'].includes(row[0]))
      throw new Error('each check needs a lane and submit arguments');
    const [lane, ...args] = row;
    const job = parseArgs(['submit', lane, '--run', run, '--ticket', ticket, ...args], true);
    if (job.run !== run || job.ticket !== ticket || (job.priority && ticket !== 'batch'))
      throw new Error('keep the assigned run and ticket, and reserve priority for batch checks');
    return job;
  });
  const kinds = checks.map(job => job.kind);
  if (new Set(kinds).size !== kinds.length || kinds.includes('none'))
    throw new Error('use distinct check kinds, reserving none for deferred work');
  const origin = { ...revision(true, ticket === 'batch'), finalKinds: kinds };
  // Keep one fingerprint and the full list on every receipt. An interrupted
  // prerequisite stage must never look like a complete final group.
  for (const first of [true, false]) {
    const group = checks.filter(job => job.first === first);
    if (!group.length) continue;
    const ids = await submitGroup(group, origin, run);
    const failure = await waitFor(ids);
    if (failure) return failure;
  }
  return 0;
}

async function submitGroup(checks, origin, run) {
  const ids = [];
  try {
    for (const job of checks) {
      const id = await submit(job, origin);
      console.error('[queue] submitted ' + job.kind + ' ' + id);
      ids.push(id);
    }
  } catch (err) {
    console.error('[queue] incomplete submission. Inspect jobs --run ' + run + ' before resubmitting.');
    await waitFor(ids);
    throw err;
  }
  return ids;
}

async function waitFor(ids) {
  let failure = 0;
  for (const id of ids) {
    try {
      const code = await collect(id, reconcile, POLL_MS, job => {
        if (identity().workspace !== job.workspace) throw new Error('collect from the original worktree');
        checkRevision(job);
      });
      failure ||= code;
    } catch (err) {
      console.error('queue: ' + err.message);
      failure ||= 1;
    }
  }
  return failure;
}

// A checkout may be shared by several tickets or runs. This is a snapshot,
// not a lock. The normal revision checks still protect against later edits.
function requireQuiet() {
  const { workspace } = identity();
  if (!workspace) throw new Error('run quiet from a Git checkout');
  const { active, waiting } = withLock(readState);
  const busy = [...active, ...waiting].filter(j => j.workspace === workspace);
  if (busy.length) throw new Error('checkout busy. Collect checks before changing it:\n' +
    busy.map(j => [j.status, j.ticket, j.kind, j.id].filter(Boolean).join(' ')).join('\n'));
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
    return spawn(CAFFEINATE, ['-i', '--', file, ...args], { stdio: ['ignore','inherit','inherit'], detached: !!parsed.id });
  }
  return spawn(file, args, { stdio: ['ignore','inherit','inherit'], detached: !!parsed.id });
}

// v1.17.0 and v1.18.0 recorded launch mode only in the private receipt.
// Keep old stats intact, but don't learn from throttled or unverifiable Mac runs.
function usableTiming(row) {
  if (row.launch) return row.launch !== 'macos-session';
  if (platform() !== 'darwin') return true;
  try { return loadJob(row.id).launch !== 'macos-session'; }
  catch { return false; }
}

// Keep a rolling duration sample per project and stable kind. Labels, paths,
// arguments and raw output never enter history. Unknown jobs use their brief.
function samplesFor(entry) {
  if (!entry.kind || !entry.project || !existsSync(HISTORY_FILE)) return [];
  const samples = [];
  const cutoff = Date.now() - 30 * 86400_000;
  for (const line of readFileSync(HISTORY_FILE, 'utf8').split('\n')) {
    if (!line.includes(entry.project)) continue;
    let row;
    try { row = JSON.parse(line); } catch { continue; }
    if (row.project !== entry.project || row.kind !== entry.kind || !(Date.parse(row.ts) >= cutoff) ||
        row.requested !== 'light' || !Number.isFinite(row.runMs) || row.exitCode !== 0 || !usableTiming(row)) continue;
    samples.push(row.runMs);
  }
  return samples.slice(-10);
}

function finish(entry, status, exitCode, detail) {
  withLock(() => {
    const state = readState();
    const own = [...state.active, ...state.waiting].find(j => j.id === entry.id);
    if (!own) return;
    const endedAt = Date.now();
    const { id, run, project, workspace, lane, kind, quick, requested, priority, extraLight,
      enqueuedAt, startedAt, overlapped = false, waitReasons } = own;
    closeReceipt(own, status, exitCode, detail);
    state.active = state.active.filter(j => j !== own);
    state.waiting = state.waiting.filter(j => j !== own);
    if (overlapped && status === 'failed') {
      if (endedAt - state.lastOverlapFailure < 60_000) state.coolUntil = endedAt + 60_000;
      state.lastOverlapFailure = endedAt;
    }
    if (startedAt) appendHistory({
      ts: new Date(endedAt).toISOString(), id, run, project, workspace, lane, kind, quick, requested,
      priority, overlapped, extraLight, startedAt, waitReasons, status, exitCode, launch: own.launch ?? 'direct',
      waitMs: startedAt - enqueuedAt, runMs: endedAt - startedAt,
    });
    writeState(state);
  });
}

function checkRevision(entry) {
  if (!entry.durable) return;
  if (entry.fingerprint !== revision().fingerprint) throw new Error('Code changed since submission');
}

async function runJob(parsed) {
  const profile = machineProfile();
  const { run, label, priority, isolated, ticket, kind, owner, quick } = parsed;
  const entry = { id: parsed.id ?? newId(), policy: 2, pid: process.pid, boot, run, label, priority,
    isolated, kind, ticket, owner, ...identity(), ...parsed.origin, durable: !!parsed.id, launch: parsed.launch,
    enqueuedAt: Date.now(), requested: parsed.lane, status: 'waiting' };
  Object.assign(entry, classify(parsed.lane, quick, samplesFor(entry)));
  if (entry.durable && !entry.workspace) throw new Error('Cannot identify checkout');
  let child, interrupted = false;
  const end = (status, code, detail) => {
    finish(entry, status, code, detail);
    process.exitCode = code;
    if (detail) console.error('[queue] ' + detail);
  };
  for (const sig of ['SIGINT', 'SIGTERM', 'SIGHUP']) {
    process.on(sig, () => {
      if (sig === 'SIGHUP' && entry.durable) return;
      interrupted = true;
      if (child) {
        try {
          if (entry.durable && platform() !== 'win32') process.kill(-child.pid, sig);
          else child.kill(sig);
        } catch {}
        return;
      }
      end('interrupted', sig === 'SIGINT' ? 130 : 143, 'Interrupted before start');
      process.exit();
    });
  }

  const queued = withLock(() => {
    const state = readState();
    const registered = registerJob(state, entry);
    writeState(state);
    return registered;
  });
  if (entry.durable && process.connected) {
    process.send(entry.id, () => { if (process.connected) process.disconnect(); });
  }
  if (!queued) return;
  let announced = false;
  for (;;) {
    const waitedMs = Date.now() - entry.enqueuedAt;
    const health = checkHealth(profile);
    if (profile.tier === 'strong') health.cpu = sampleCpu();
    const result = withLock(() => {
      const state = readState();
      const job = state.waiting.find(j => j.id === entry.id);
      if (!job) return { cancelled: true };
      const decision = canAcquire(state, job, profile, health);
      if (decision.reason) {
        if (decision.reason !== job.reason) {
          job.reason = decision.reason;
          job.waitReasons = [...new Set([...(job.waitReasons || []), job.reason])].slice(-8);
          writeState(state);
        }
        return decision;
      }
      state.waiting = state.waiting.filter(j => j !== job);
      if (decision.skipped) decision.skipped.nextTurn = true;
      if (decision.passed) decision.passed.passes = (decision.passed.passes || 0) + 1;
      if (decision.extraLight) job.extraLight = true;
      served(state, job.lane, job.project);
      for (const other of state.active) {
        if (job.lane === 'heavy' && other.lane === 'heavy') other.overlapped = job.overlapped = true;
      }
      delete job.reason;
      job.startedAt = Date.now();
      job.status = 'running';
      state.active.push(job);
      writeState(state);
      return decision;
    });
    if (result.cancelled) return;
    if (!result.reason) {
      if (result.bypassedHealth) console.error('[queue] idle queue bypass: ' + result.bypassedHealth);
      break;
    }
    if (!announced && waitedMs >= 1000) {
      announced = true;
      console.error('[queue] waiting (' + entry.lane + ', ' + result.reason + '): ' + label);
    }
    // Long waits need fresh CPU samples, but avoid spawning four memory
    // probes a second for every queued builder.
    await sleep(waitedMs > 3000 ? POLL_MS * 3 : POLL_MS);
  }

  try { checkRevision(entry); }
  catch (err) { end('stale', 125, err.message); return; }
  const code = await new Promise((resolve, reject) => {
    child = spawnCommand(parsed);
    child.once('error', err => { console.error('[queue] ' + err.message); resolve(127); });
    child.once('exit', (code, signal) => resolve(code ?? (signal === 'SIGINT' ? 130 : 143)));
    if (entry.durable) {
      withLock(() => {
        const state = readState();
        const active = state.active.find(job => job.id === entry.id);
        active.childPid = child.pid;
        writeState(state);
        saveJob(active);
      });
    }
  });
  child = null;
  if (interrupted) { end('interrupted', 125, 'Runner interrupted'); return; }
  try { checkRevision(entry); }
  catch (err) { end('stale', 125, err.message); return; }
  end(code ? 'failed' : 'passed', code);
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
  if (parsed.mode === 'runner') {
    const data = await new Promise((resolve, reject) => {
      process.once('message', resolve);
      process.once('disconnect', () => reject(new Error('submitter disconnected before sending a command')));
    });
    await runJob(data);
  } else if (parsed.mode === 'final') {
    pruneJobs();
    process.exitCode = await submitFinal(parsed);
  } else if (parsed.mode === 'quiet') {
    requireQuiet();
  } else if (parsed.mode === 'submit') {
    pruneJobs();
    console.log(await submit(parsed));
  } else if (parsed.mode === 'jobs') {
    const rows = listJobs(parsed.run);
    for (const row of rows) reconcile(row);
    const live = withLock(() => readState());
    const current = new Map([...live.active, ...live.waiting].map(job => [job.id, job]));
    console.log(JSON.stringify(listJobs(parsed.run).map(row => current.get(row.id) ?? row), null, 2));
  } else if (parsed.mode === 'wait') {
    process.exitCode = await waitFor(parsed.ids);
  } else if (parsed.mode === 'cancel') {
    cancel(parsed.id);
  } else if (parsed.mode === 'help') {
    process.stdout.write(
      'usage:\n' +
      '  node queue.mjs submit quick|light|heavy --run <run> --ticket <id|batch> --kind <check> [--owner <name>] [flags] -- <cmd> [args...]\n' +
      '  node queue.mjs final --run <run> --ticket <id>   # JSON array of submit argument arrays on stdin\n' +
      '  node queue.mjs jobs --run <run> | wait <id>... | cancel <id>\n' +
      '  node queue.mjs quiet   # exit 1 if this checkout has queued or running checks\n' +
      '  final runs quick and --first checks before submitting the rest.\n' +
      '  node queue.mjs light|heavy [--isolated] [--priority] [--run <id>] [--label <name>] -- <cmd> [args...]\n' +
      '  node queue.mjs light|heavy [--isolated] [--priority] [--run <id>] [--label <name>] --sh "<shell command>"\n' +
      '  submit --committed checks for pending edits. final always checks before submitting.\n' +
      '  --isolated applies on any lane. --priority applies only to heavy checks.\n' +
      '  node queue.mjs status\n  node queue.mjs stats --run <id>\n'
    );
  } else if (parsed.mode === 'stats') {
    await showStats(parsed.run);
  } else if (parsed.mode === 'status') {
    pruneJobs({ force: true });
    showStatus();
  } else {
    await runJob(parsed);
  }
} catch (e) {
  process.stderr.write(`queue: ${e.message}\n`);
  process.exit(1);
}

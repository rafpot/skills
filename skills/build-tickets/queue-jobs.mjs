// Private receipts for reconnecting to a check. The command and environment
// travel over private IPC and are never written to the queue or receipt.
import {
  closeSync, createReadStream, existsSync, lstatSync, mkdirSync, openSync,
  readdirSync, readFileSync, readSync, readlinkSync, renameSync, rmSync, writeFileSync,
} from 'node:fs';
import { execFileSync, fork } from 'node:child_process';
import { randomBytes, createHash } from 'node:crypto';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';

const base = join(process.env.XDG_CACHE_HOME || join(homedir() || tmpdir(), '.cache'), 'rafpot-skills', 'queue');
// Only paired, disposable test fixtures can redirect the queue. A stale
// queue-b export must not let builders escape machine-wide reservations.
const override = process.env.RAFPOT_QUEUE_DIR;
const fixture = override && override === process.env.RAFPOT_PREFS_DIR;
export const QUEUE_DIR = fixture ? override : base;
if (override && !fixture && override !== base)
  console.error('[queue] Ignoring private queue override. Using the shared machine queue.');

const jobs = join(QUEUE_DIR, 'jobs');
export const newId = () => randomBytes(12).toString('hex');
export const finished = job => job.endedAt != null;
const validId = id => /^[a-f0-9]{24}$/.test(id);
function path(id, suffix = '.json') {
  if (!validId(id)) throw new Error('expected a job ID');
  return join(jobs, id + suffix);
}

export function saveJob(job) {
  const target = path(job.id);
  const tmp = target + '.' + process.pid;
  writeFileSync(tmp, JSON.stringify(job) + '\n', { mode: 0o600 });
  renameSync(tmp, target);
}

export function loadJob(id) {
  return JSON.parse(readFileSync(path(id), 'utf8'));
}

export function listJobs(run) {
  if (!existsSync(jobs)) return [];
  const rows = [];
  for (const name of readdirSync(jobs)) {
    if (!/^[a-f0-9]{24}\.json$/.test(name)) continue;
    try {
      const row = loadJob(name.slice(0, -5));
      if (row.run === run) rows.push(row);
    } catch (err) {
      if (err.code !== 'ENOENT') console.error('[queue] Unable to read receipt ' + name);
    }
  }
  return rows.sort((a, b) => a.enqueuedAt - b.enqueuedAt);
}

// Called after the batch ledger was successfully committed. Never expire
// open or held work. Integration checks carry the reserved ticket "batch".
export function markVerified(run, tickets) {
  const done = new Set(tickets.map(t => String(t).replace(/^#/, '')));
  for (const row of listJobs(run)) {
    if (finished(row) && !row.verifiedAt && (done.has(row.ticket) || row.ticket === 'batch'))
      saveJob({ ...row, verifiedAt: Date.now() });
  }
}

export function pruneJobs({ force = false } = {}) {
  if (!existsSync(jobs)) return;
  const now = Date.now();
  // Avoid reading every receipt on every submission during a large build.
  const marker = join(jobs, '.sweep');
  if (!force && now - lstatSync(marker, { throwIfNoEntry: false })?.mtimeMs < 3600_000) return;
  const cutoff = now - 86400_000;
  for (const name of readdirSync(jobs)) {
    if (!/^[a-f0-9]{24}\.json$/.test(name)) continue;
    const id = name.slice(0, -5);
    try {
      if (!(loadJob(id).verifiedAt <= cutoff)) continue;
      rmSync(path(id, '.log'), { force: true });
      rmSync(path(id), { force: true });
    } catch (err) {
      if (err.code !== 'ENOENT') console.error('[queue] Unable to expire receipt ' + name);
    }
  }
  writeFileSync(marker, '', { mode: 0o600 });
}

// A dirty tree is valid for TDD. Hash the index plus actual changed and
// untracked file contents, including edits that don't change Git's status flags.
export function revision(committed = false, batch = false) {
  const git = (...args) => execFileSync('git', args, {
    stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 64 * 1024 ** 2,
  });
  const root = git('rev-parse', '--show-toplevel').toString().trimEnd();
  const head = git('rev-parse', '--verify', 'HEAD').toString().trim();
  const hash = createHash('sha256').update(head).update(git('-C', root, 'ls-files', '--stage', '-z'));
  const files = git('-C', root, 'ls-files', '--modified', '--others', '--exclude-standard', '-z');
  const buffer = files.length && Buffer.allocUnsafe(64 * 1024);
  for (const item of new Set(files.toString().split('\0').filter(Boolean))) {
    const file = join(root, item);
    const stat = lstatSync(file, { throwIfNoEntry: false });
    hash.update('\0' + item + '\0' + stat?.mode + '\0');
    if (!stat) continue;
    if (stat.isSymbolicLink()) hash.update(readlinkSync(file));
    else if (stat.isFile()) {
      const fd = openSync(file, 'r');
      try {
        const contents = createHash('sha256');
        let n;
        while ((n = readSync(fd, buffer))) contents.update(buffer.subarray(0, n));
        hash.update(contents.digest());
      } finally { closeSync(fd); }
    } else throw new Error('cannot verify a changed submodule or special file');
  }
  // Builder checkouts are dedicated. Integration may contain unrelated user
  // files, which remain covered by the fingerprint through batch pass.
  if (committed) {
    const dirty = git('-C', root, 'status', '--porcelain', batch ? '-uno' : '-unormal').toString();
    if (dirty) throw new Error('Commit changes before final checks:\n' + dirty);
  }
  return { head, fingerprint: hash.digest('hex'), committed };
}

export async function submit(parsed, origin = revision(parsed.committed, parsed.ticket === 'batch')) {
  mkdirSync(jobs, { recursive: true, mode: 0o700 });
  const id = newId();
  const data = { ...parsed, id, origin, launch: 'detached' };
  if (process.platform === 'darwin') {
    const { handoff } = await import('./queue-launch.mjs');
    if (await handoff(data)) return id;
  }
  await startRunner(data);
  return id;
}

export async function startRunner(data) {
  const { id } = data;
  const fd = openSync(path(id, '.log'), 'wx', 0o600);
  try {
    const runner = fork(new URL('./queue.mjs', import.meta.url), ['runner'], {
      detached: true, stdio: ['ignore', fd, fd, 'ipc'], execArgv: [],
    });
    await new Promise((resolve, reject) => {
      runner.once('error', reject);
      runner.once('exit', () => reject(new Error('runner stopped before enqueueing ' + id)));
      runner.once('message', result => result === id ? resolve() : reject(new Error('invalid job acknowledgement')));
      runner.send(data);
    });
    runner.unref();
  } catch (err) {
    if (!existsSync(path(id))) rmSync(path(id, '.log'), { force: true });
    throw err;
  } finally { closeSync(fd); }
}

export async function collect(id, reconcile, delay, verify) {
  for (;;) {
    const job = loadJob(id);
    if (finished(job)) {
      for await (const chunk of createReadStream(path(id, '.log'))) {
        if (!process.stdout.write(chunk)) await new Promise(resolve => process.stdout.once('drain', resolve));
      }
      if (job.status === 'passed') {
        try { verify(job); }
        catch (err) {
          console.error('[queue] ' + id + ' stale for this checkout: ' + err.message);
          return 125;
        }
      }
      console.error('[queue] ' + id + ' ' + job.status + (job.detail ? ': ' + job.detail : ''));
      return job.exitCode;
    }
    reconcile(job);
    await new Promise(resolve => setTimeout(resolve, delay));
  }
}

#!/usr/bin/env node
// Single writer: the orchestrator, in its integration checkout. Records evidence
// boundaries only. No checkout, test execution, tracker changes or network calls.
import { execFileSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const git = (...args) => execFileSync('git', args, { encoding: 'utf8' }).trim();
const usage = `node batch.mjs start
node batch.mjs <run> add <ticket> [--shared] [--unblocks] [--visual]
node batch.mjs <run> check | fail <ticket> | pass <checked-sha> | status`;

function main([id, action, ...args]) {
  if (!id || id === '--help') return console.log(usage);
  const start = id === 'start' && !action;
  const run = start ? randomBytes(12).toString('hex') : id;
  if (!/^[0-9a-f]{24}$/.test(run)) throw new Error(usage);
  const dir = join(git('rev-parse', '--absolute-git-dir'), 'rafpot-build-tickets');
  const path = join(dir, run + '.json');
  const branch = git('branch', '--show-current');
  const head = git('rev-parse', 'HEAD');
  const state = start
    ? { run, branch, base: head, verified: [], pending: [], repairs: [], checkSha: null }
    : JSON.parse(readFileSync(path, 'utf8'));
  if (!branch || branch !== state.branch) throw new Error('use the integration branch ' + state.branch);
  const { verified, pending, repairs } = state;
  const previous = pending.at(-1)?.sha ?? state.base;
  const checking = state.checkSha || repairs.length;
  const assertAdvance = () => git('merge-base', '--is-ancestor', previous, head);
  const requirePending = () => {
    if (!pending.length) throw new Error('no pending tickets');
  };

  if (action === 'add') {
    const [ticket, ...flags] = args;
    if (!ticket || flags.some(f => !['--shared', '--unblocks', '--visual'].includes(f))) throw new Error(usage);
    if (checking) throw new Error('finish the current batch before merging more tickets');
    if (verified.some(b => b.tickets.some(t => t.id === ticket)) || pending.some(t => t.id === ticket))
      throw new Error('ticket already recorded');
    assertAdvance();
    if (head === previous) throw new Error('record each ticket immediately after its merge');
    pending.push({ id: ticket, sha: head, visual: flags.includes('--visual') });
    if (pending.length >= 5 || flags.includes('--shared') || flags.includes('--unblocks')) state.checkSha = head;
  } else if (action === 'check' && !args.length) {
    // Flush a partial batch, or pin the new tip after a repair or steer.
    requirePending();
    assertAdvance();
    state.checkSha = head;
  } else if (action === 'fail' && args.length === 1) {
    const [ticket] = args;
    if (head !== state.checkSha || !pending.some(t => t.id === ticket))
      throw new Error('isolate the failing ticket on the pinned batch first');
    if (repairs.length < 3) repairs.push(ticket);
    else state.escalated = true;
    state.checkSha = null;
  } else if (action === 'pass' && args.length === 1) {
    requirePending();
    const [checkedSha] = args;
    if (checkedSha !== state.checkSha || head !== state.checkSha)
      throw new Error('stale or missing verification. Pin the current tip with check and rerun checks');
    if (git('status', '--porcelain', '--untracked-files=no'))
      throw new Error('tracked files differ from the checked commit. Verify a clean integration checkout');
    verified.push({ sha: head, tickets: pending, repairs, escalated: !!state.escalated });
    Object.assign(state, { base: head, pending: [], repairs: [], checkSha: null, escalated: false });
  } else if (!start && (action !== 'status' || args.length)) {
    throw new Error(usage);
  }

  if (action !== 'status') {
    mkdirSync(dir, { recursive: true });
    const tmp = path + '.' + process.pid;
    writeFileSync(tmp, JSON.stringify(state) + '\n', { mode: 0o600 });
    renameSync(tmp, path);
  }
  const tickets = verified.flatMap(b => b.tickets);
  console.log(JSON.stringify({
    run, branch, base: state.base, pending: state.pending, checkSha: state.checkSha,
    next: state.checkSha ? 'verify' : state.escalated ? 'escalate' : state.repairs.length ? 'repair' : 'collect',
    repairs: state.repairs, lastVerified: verified.at(-1)?.tickets.map(t => t.id) ?? [],
    totals: {
      verifiedTickets: tickets.length, batches: verified.length,
      visualOnly: tickets.filter(t => t.visual).length,
      autoRepairedBatches: verified.filter(b => b.repairs.length && !b.escalated).length,
    },
  }));
}

try {
  main(process.argv.slice(2));
} catch (e) {
  console.error('batch: ' + e.message);
  process.exitCode = 1;
}

#!/usr/bin/env node
// Single writer: the orchestrator, in its integration checkout. Records evidence
// boundaries only. No checkout, test execution, tracker changes or network calls.
import { execFileSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { markVerified } from './queue-jobs.mjs';
import { ticketEvidence, batchEvidence } from './review-evidence.mjs';

const git = (...args) => execFileSync('git', args, { encoding: 'utf8' }).trim();
const usage = `node batch.mjs start
node batch.mjs <run> add <ticket> [--shared]
node batch.mjs <run> check [reason] | fail <ticket|--baseline|--integration> | status
node batch.mjs <run> pass <checked-sha>
Legacy holds: repair <held-ticket>... | adjudicate <held-ticket> <checked-sha> <ruling>`;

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
    ? { run, branch, startSha: head, base: head, verified: [], pending: [], repairs: [], checkSha: null }
    : JSON.parse(readFileSync(path, 'utf8'));
  if (!branch || branch !== state.branch) throw new Error('use the integration branch ' + state.branch);
  // Runs opened by 1.9 have only the last technical baseline.
  if (!state.startSha) {
    state.startSha = state.base;
    state.historyPartial = state.verified.length > 0;
  }
  state.held ??= [];
  const reportsDir = join(dir, run);
  if (action !== 'status') mkdirSync(reportsDir, { recursive: true, mode: 0o700 });
  const { verified, pending, repairs } = state;
  const previous = pending.at(-1)?.sha ?? state.base;
  const checking = state.checkSha || repairs.length;
  const assertAdvance = () => git('merge-base', '--is-ancestor', state.checkSha ?? state.failedSha ?? previous, head);
  const known = id => pending.some(t => t.id === id) || verified.some(b => b.tickets.some(t => t.id === id));
  const pin = trigger => {
    state.checkSha = head;
    state.trigger = trigger;
  };
  const requirePending = () => {
    if (!pending.length && !repairs.length) throw new Error('no pending tickets');
  };

  if (action === 'add') {
    const [ticket, ...flags] = args;
    if (!ticket?.trim() || ticket.startsWith('--')) throw new Error(usage);
    if (checking) throw new Error('finish the current batch before merging more tickets');
    if (known(ticket))
      throw new Error('ticket already recorded');
    // Threads already using v1.14 can still supply evidence. Preserve their snapshots.
    const evidence = ticketEvidence(flags, state, ticket, head, previous);
    assertAdvance();
    if (head === previous) throw new Error('record each ticket immediately after its merge');
    pending.push({ id: ticket, sha: head, visual: flags.includes('--visual'), ...evidence });
    if (pending.length >= 5) pin('five');
    else if (flags.includes('--shared')) pin('sensitive');
  } else if (action === 'adjudicate' && args.length === 3) {
    // A documented escalation can overturn a finding on already checked code.
    // It cannot approve a new patch or substitute for a missing review.
    const [ticket, sha, ruling] = args;
    const hold = state.held.find(h => h.ticket === ticket);
    if (hold?.round !== 3 || !ruling.trim()) throw new Error('a third-round hold and ruling are required');
    if (pending.length || checking || sha !== state.base || sha !== head || git('status', '--porcelain', '--untracked-files=no'))
      throw new Error('adjudicate only on the clean, technically checked tip');
    state.held = state.held.filter(h => h.ticket !== ticket);
    state.adjudications ??= [];
    state.adjudications.push({ ticket, sha, ruling, hold });
  } else if (action === 'repair' && args.length) {
    // Repairs for technically green but structurally held work get their own
    // verification boundary. Unrelated tickets can integrate in the interim.
    if (pending.length || checking) throw new Error('finish the current batch before integrating a legacy repair');
    if (new Set(args).size !== args.length || !args.every(id => state.held.some(h => h.ticket === id)))
      throw new Error('repair requires distinct held ticket IDs');
    assertAdvance();
    if (head === previous) throw new Error('commit the structural fix first');
    for (const id of args) pending.push({ id, sha: head, structuralRepair: true });
    pin('legacy repair');
  } else if (action === 'check' && args.length <= 1) {
    requirePending();
    assertAdvance();
    if (head === state.failedSha) throw new Error('commit the fix before pinning a failed tip again');
    pin(state.trigger ?? (args[0]?.trim() || 'manual'));
  } else if (action === 'fail' && args.length === 1) {
    const [ticket] = args;
    // Final verification can expose an earlier regression with no open batch.
    const final = !pending.length && !checking && verified.length && head === state.base;
    if ((!final && head !== state.checkSha) ||
        (!known(ticket) && !['--baseline', '--integration'].includes(ticket)))
      throw new Error('isolate the failing ticket on the pinned batch or final verified tip first');
    if (final) state.trigger = 'final';
    state.failedSha = head;
    if (repairs.length < 3) repairs.push(ticket);
    else state.escalated = true;
    state.checkSha = null;
  } else if (action === 'pass' && args.length >= 1 && args.length <= 2) {
    requirePending();
    const [checkedSha] = args;
    if (checkedSha !== state.checkSha || head !== state.checkSha)
      throw new Error('stale or missing verification. Pin the current tip with check and rerun checks');
    if (git('status', '--porcelain', '--untracked-files=no'))
      throw new Error('tracked files differ from the checked commit. Verify a clean integration checkout');
    const batch = { sha: head, tickets: pending, repairs, escalated: !!state.escalated,
      trigger: state.trigger ?? 'legacy' };
    // An old hold can only clear through its own explicit repair or adjudication.
    const review = args.length === 2 ? batchEvidence(args[1], state, head) : undefined;
    state.held = state.held.filter(h => !pending.some(t => t.structuralRepair && t.id === h.ticket));
    if (review) {
      batch.review = review;
      batch.reused = args[1] === '--reuse';
      state.held.push(...batch.review.holds.map(h => ({ ...h, sha: head })));
    }
    verified.push(batch);
    delete state.trigger;
    delete state.failedSha;
    Object.assign(state, { base: head, pending: [], repairs: [], checkSha: null, escalated: false });
  } else if (!start && (action !== 'status' || args.length)) {
    throw new Error(usage);
  }

  if (action !== 'status') {
    const tmp = path + '.' + process.pid;
    writeFileSync(tmp, JSON.stringify(state) + '\n', { mode: 0o600 });
    renameSync(tmp, path);
  }
  const released = t => !state.held.some(h => h.ticket === t.id);
  if (action === 'pass' || action === 'adjudicate') {
    const done = action === 'pass' ? verified.at(-1).tickets.filter(released).map(t => t.id) : [args[0]];
    try { markVerified(run, done); } catch (e) { console.error('Queue retention: ' + e.message); }
  }
  const tickets = verified.flatMap(b => b.tickets).filter(t => !t.structuralRepair && released(t));
  console.log(JSON.stringify({
    run, branch, startSha: state.startSha, historyPartial: !!state.historyPartial, reportsDir,
    base: state.base, pending: state.pending, checkSha: state.checkSha, held: state.held,
    next: state.checkSha ? 'verify' : state.escalated ? 'escalate' : state.repairs.length ? 'repair' : 'collect',
    trigger: state.trigger ?? null, failedSha: state.failedSha ?? null,
    repairs: state.repairs, adjudications: state.adjudications ?? [],
    lastVerified: action === 'adjudicate' ? [args[0]] : verified.at(-1)?.tickets.filter(released).map(t => t.id) ?? [],
    reviews: {
      ticketReports: verified.flatMap(b => b.tickets).filter(t => t.review).length,
      batchReports: verified.filter(b => b.review && !b.reused).length,
      reused: verified.filter(b => b.reused).length,
    },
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

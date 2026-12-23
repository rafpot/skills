// Compatibility only for older threads that supply specialist reports. New runs need none.
import { readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';

const git = (...args) => execFileSync('git', args, { encoding: 'utf8', stdio: 'pipe' }).trim();
const text = value => typeof value === 'string' && value.trim().length > 0;

function readReport(path, run, scope, ids) {
  if (!path) throw new Error('a structural review report is required');
  const r = JSON.parse(readFileSync(path, 'utf8'));
  if (r?.run !== run || r.scope !== scope ||
      !Array.isArray(r.tickets) || r.tickets.length !== ids.length ||
      !ids.every(id => r.tickets.includes(id))) {
    throw new Error('review must cover this run, scope and exact ticket set');
  }
  if (!text(r.reviewer) || ![1, 2, 3].includes(r.round) || !text(r.summary) ||
      !Array.isArray(r.checked) || !r.checked.length || !r.checked.every(text) ||
      !Array.isArray(r.holds) || !r.holds.every(h => ids.includes(h?.ticket) && text(h.reason)) ||
      new Set(r.holds.map(h => h.ticket)).size !== r.holds.length) {
    throw new Error('review needs reviewer, round (1–3), checked areas, summary and distinct ticket holds with reasons');
  }
  return r;
}

export function ticketEvidence(flags, state, ticket, head, previous) {
  const i = flags.findIndex(flag => flag === '--review' || flag === '--routine');
  if (i < 0) {
    if (flags.some(f => !['--shared', '--unblocks', '--visual'].includes(f)))
      throw new Error('unknown ticket option');
    return {};
  }
  if (!text(flags[i + 1]) || flags[i + 1].startsWith('--'))
    throw new Error('provide --review <report> or --routine <reason> after triage');
  const [kind, value] = flags.splice(i, 2);
  if (flags.some(f => !['--shared', '--unblocks', '--visual'].includes(f)))
    throw new Error('unknown or duplicate ticket review option');
  if (kind === '--routine') return { routine: value };

  const r = readReport(value, state.run, 'ticket', [ticket]);
  if (r.holds.length) throw new Error('resolve structural holds before merging');
  // Fast-forward, or a two-parent merge of the reviewed branch onto this tip.
  const parents = git('show', '-s', '--format=%P', head).split(' ');
  const merged = parents.length === 2 && parents[0] === previous && parents[1] === r.head;
  if (r.head !== head && !merged) throw new Error('review head does not match this ticket');
  if (typeof r.base !== 'string' || !/^(?:[a-f0-9]{40}|[a-f0-9]{64})$/.test(r.base) ||
      r.base === r.head || git('merge-base', previous, r.head) !== r.base)
    throw new Error('review must start at the ticket merge base');
  return { review: r };
}

export function batchEvidence(path, state, head) {
  const { pending, run, base, held } = state;
  if (path === '--reuse') {
    const ticket = pending[0], r = ticket?.review;
    if (pending.length !== 1 || !r || r.base !== base || ticket.sha !== head ||
        git('rev-parse', r.head + '^{tree}') !== git('rev-parse', head + '^{tree}'))
      throw new Error('cannot reuse review across tickets, changed baselines, edits or repairs');
    return r;
  }
  const report = readReport(path, run, 'batch', pending.map(t => t.id));
  if (report.base !== base || report.head !== head)
    throw new Error('stale review range for this batch');
  for (const ticket of pending) {
    // A late-round ticket must not spend an unrelated ticket's repair budget.
    const hold = report.holds.find(h => h.ticket === ticket.id);
    const round = hold?.round ?? report.round;
    const prior = held.find(h => h.ticket === ticket.id);
    if (hold) hold.round = round;
    if (!Number.isInteger(round) || round < 1 || round > report.round ||
        (prior && round <= prior.round) || round < (ticket.review?.round ?? 1))
      throw new Error('review round must include previous reviews and advance after a structural fix');
  }
  return report;
}

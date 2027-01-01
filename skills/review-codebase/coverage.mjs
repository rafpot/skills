import { readFileSync } from 'node:fs';
import { join } from 'node:path';

function read(path) {
  try { return readFileSync(path, 'utf8').trim(); }
  catch (e) { if (e.code === 'ENOENT') return ''; throw e; }
}

// Count explicit reviewer attestations only. A file assignment or lead summary is insufficient.
function reviewed(report, size) {
  const lines = report.split(/\r?\n/);
  const marker = lines.pop().match(/^Reviewed: (.+)$/);
  if (!marker || !lines.join('').trim()) return null;
  const ids = new Set();
  if (marker[1] === 'none') return ids;
  for (const group of marker[1].split(',')) {
    const range = group.trim().match(/^(\d+)(?:-(\d+))?$/);
    if (!range) return null;
    const start = Number(range[1]), end = Number(range[2] ?? start);
    if (start < 1 || end < start || end > size) return null;
    for (let i = start; i <= end; i++) {
      if (ids.has(i)) return null;
      ids.add(i);
    }
  }
  return ids;
}

export function coverage(folder, plan, stale, added) {
  const reviewers = plan.models.reviewCodebaseReviewers;
  const gaps = [], partial = [], unreviewed = [];
  for (const area of plan.areas) {
    const dir = join(folder, area.id);
    if (!read(join(dir, 'summary.md'))) gaps.push({ area: area.id, missing: 'summary.md' });
    const counts = new Array(area.files.length).fill(0);
    reviewers.forEach((_, index) => {
      const report = 'review-' + (index + 1) + '.md';
      const body = read(join(dir, report));
      const ids = reviewed(body, counts.length);
      if (!ids) {
        gaps.push({ area: area.id, report, error: body ? 'Invalid coverage line or empty report' : 'Missing report' });
        return;
      }
      for (const id of ids) counts[id - 1]++;
      if (ids.size !== counts.length) {
        gaps.push({ area: area.id, report, skipped: area.files.filter((_, i) => !ids.has(i + 1)) });
      }
    });
    counts.forEach((n, i) => {
      if (!n) unreviewed.push(area.files[i]);
      else if (n < reviewers.length) partial.push(area.files[i]);
    });
  }
  const assigned = Object.keys(plan.hashes).length;
  return {
    complete: !gaps.length && !stale.length && !added.length,
    assigned, reportedByAll: assigned - partial.length - unreviewed.length,
    partial, unreviewed, stale, added, gaps,
  };
}

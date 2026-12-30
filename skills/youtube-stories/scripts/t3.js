// For hosts that can run JavaScript around T3 tool calls. No disk, network or global tool access.
// Supply one list or read callback at a time. Only the caller selects which threads to read.
function time(value) {
  if (typeof value !== 'string' || !/(?:Z|[+-]\d\d:\d\d)$/i.test(value)) return NaN;
  return Date.parse(value);
}

function bounds({ from, until }) {
  const start = time(from), end = time(until);
  if (!(start < end)) throw new Error('Expected ordered ISO instants with timezone offsets');
  return { start, end };
}

async function t3Page(call, args, key) {
  // Provider errors can contain private text. Report the missing page without echoing it.
  try {
    const result = await call(args);
    const page = result?.structuredContent ?? result;
    if (!result?.isError && Array.isArray(page?.[key])) return page;
  } catch {}
  return null;
}

async function inventory(list, scope) {
  const { start, end } = bounds(scope);
  const query = scope.projectId ? { projectId: scope.projectId } : { allProjects: true };
  const threads = new Map();
  const gaps = new Set();
  let cursor = 0;
  for (;;) {
    const page = await t3Page(list, {
      ...query, cursor, limit: 100, includeSubagents: false, archived: !!scope.archived
    }, 'threads');
    if (!page) {
      gaps.add('Thread list incomplete');
      break;
    }
    let older = page.threads.length > 0;
    for (const row of page.threads) {
      const updated = time(row.updatedAt);
      if (!(updated < start)) older = false;
      if (!row.threadId || row.threadId === page.currentThreadId ||
          row.relationshipToParent === 'subagent' || row.delegatedFrom ||
          row.movedTo || (scope.projectId && row.projectId !== scope.projectId)) continue;
      // An old thread can contain new work, even if it was also updated after this window.
      if (updated < start || time(row.createdAt) >= end) continue;
      if (!Number.isFinite(updated)) gaps.add('Some thread dates missing');
      const { threadId, title, projectId, updatedAt } = row;
      threads.set(threadId, { threadId, title, projectId, updatedAt });
    }
    if (older || page.nextCursor === null) break;
    if (!Number.isInteger(page.nextCursor) || page.nextCursor <= cursor) {
      gaps.add('Missing or stalled list cursor');
      break;
    }
    cursor = page.nextCursor;
  }
  return { threads: [...threads.values()], gaps: [...gaps] };
}

async function moments(read, threadId, scope) {
  const { start, end } = bounds(scope);
  if (!threadId) throw new Error('Choose a thread before reading');
  const turns = new Map();
  const gaps = new Set();
  let beforePosition, link, pages = 0;
  for (;;) {
    const page = await t3Page(read, {
      threadId, view: 'messages', limit: 100, maxCharsPerItem: 500,
      ...(beforePosition == null ? {} : { beforePosition })
    }, 'items');
    if (!page || (page.thread?.threadId && page.thread.threadId !== threadId)) {
      gaps.add('Message history incomplete');
      break;
    }
    pages++;
    link ??= page.thread?.link;
    let older = page.items.length > 0;
    for (const item of page.items) {
      const when = time(item.updatedAt);
      if (!(when < start)) older = false;
      if (item.type !== 'user_message' || item.createdBy !== 'user' || item.senderThreadId ||
          item.visibility === 'inherited' || item.visibility === 'synthetic' ||
          (item.sourceThreadId && item.sourceThreadId !== threadId)) continue;
      if (!Number.isFinite(when)) {
        gaps.add('Undated messages skipped');
        continue;
      }
      if (when < start || when >= end || !item.text || /^\s*\[T3 Code:/i.test(item.text)) continue;
      const preview = item.text.split(/<(?:t3_context|assistant_citations)\b/i)[0]
        .replace(/!?\[[^\]]*\]\([^)]*(?:\)|$)/g, ' ').replace(/\s+/g, ' ').trim();
      if (!preview) continue;
      const { position, itemId, updatedAt } = item;
      turns.set(itemId ?? position, { position, itemId, updatedAt, preview: preview.slice(0, 180) });
    }
    // hasMore describes newer items. Only earlierPosition signals older history.
    const next = page.earlierPosition;
    if (older || next == null) break;
    if (!Number.isInteger(next) || next < 0 || next >= (beforePosition ?? Infinity)) {
      gaps.add('Missing or stalled history cursor');
      break;
    }
    beforePosition = next;
  }
  return { link, pages, gaps: [...gaps], turns: [...turns.values()].sort((a, b) => a.position - b.position) };
}

if (typeof module !== 'undefined') module.exports = { inventory, moments };

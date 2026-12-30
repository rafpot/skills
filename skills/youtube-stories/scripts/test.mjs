import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import t3 from './t3.js';

const { inventory, moments } = t3;
const scope = { from: '2026-03-23T00:00:00Z', until: '2026-03-30T00:00:00+01:00' };
const old = '2026-03-22T23:59:59Z';
const recent = '2026-03-29T22:59:59Z';
const meta = (threadId, extra) => ({ threadId, createdAt: old, updatedAt: recent, ...extra });
const user = (position, extra) => ({
  type: 'user_message', createdBy: 'user', text: 'I tried the editor.', updatedAt: recent,
  position, itemId: String(position), ...extra
});

test('explicit invocation stays required even if both host settings are edited together', () => {
  const read = file => readFileSync(new URL(file, import.meta.url), 'utf8');
  const frontmatter = read('../SKILL.md').split(/^---$/m)[1];
  assert.match(frontmatter, /^disable-model-invocation: true$/m);
  assert.match(read('../agents/openai.yaml'), /^policy:\n  allow_implicit_invocation: false$/m);
});

test('list keeps older projects with recent work, scoped to the requested project', async () => {
  const pages = [
    { currentThreadId: 'planning', nextCursor: 8, threads: [
      meta('planning'), meta('late', { createdAt: scope.until }),
      meta('peer', { createdBy: 'agent', updatedAt: scope.until }),
      meta('child', { relationshipToParent: 'subagent' }),
      meta('remote', { delegatedFrom: {} }), meta('moved', { movedTo: {} })
    ] },
    { nextCursor: 12, threads: [meta('peer'), meta('project'), meta('other', { projectId: 'outside' })] },
    { nextCursor: 18, threads: [meta('stale', { updatedAt: old })] }
  ];
  const seen = [];
  const result = await inventory(async query => {
    seen.push(query);
    const page = pages.shift();
    return { structuredContent: { ...page, threads: page.threads.map(t => ({ projectId: 'inside', ...t })) } };
  }, { ...scope, projectId: 'inside' });
  assert.deepEqual(seen.map(q => q.cursor), [0, 8, 12]);
  assert.ok(seen.every(q => q.projectId === 'inside' && !q.allProjects && !q.includeSubagents && !q.archived));
  assert.deepEqual(result.threads.map(t => t.threadId), ['peer', 'project']);
  assert.deepEqual(result.gaps, []);
});

test('follow earlierPosition even when the newest page reports hasMore false', async () => {
  const pages = [
    { items: [user(20), user(24, { updatedAt: scope.until })], hasMore: false, earlierPosition: 20 },
    { items: [user(20), user(15, { updatedAt: scope.from })], hasMore: true, earlierPosition: 15 },
    { items: [user(12, { updatedAt: old })], hasMore: true, earlierPosition: 12 }
  ];
  const calls = [];
  const result = await moments(async q => {
    calls.push(q);
    return { thread: { threadId: 'one', link: 'original' }, ...pages.shift() };
  }, 'one', scope);
  assert.deepEqual(calls.map(q => q.beforePosition), [undefined, 20, 15]);
  assert.ok(calls.every(q => q.threadId === 'one' && q.view === 'messages'));
  assert.deepEqual(result.turns.map(t => t.position), [15, 20]);
  assert.equal(result.link, 'original');
  assert.equal(result.pages, 3);
  assert.deepEqual(result.gaps, []);
});

test('only local creator previews, with attachment links and pasted contexts omitted', async () => {
  const items = [
    user(1, { type: 'assistant_message', createdBy: 'agent' }), user(2, { visibility: 'inherited' }),
    user(3, { visibility: 'synthetic' }), user(4, { senderThreadId: 'peer' }),
    user(5, { text: '[T3 Code: message from a peer]' }), user(6, { sourceThreadId: 'elsewhere' }),
    user(7, { text: 'This worked ![photo](test://attachment) <t3_context>pasted material' }),
    user(8, { text: '<assistant_citations>quoted reply' }), user(9, { text: 'x'.repeat(500) })
  ];
  const result = await moments(async () => ({ items, hasMore: true }), 'one', scope);
  assert.deepEqual(result.turns.map(t => t.preview), ['This worked', 'x'.repeat(180)]);
  assert.deepEqual(result.gaps, []);
});

test('partial results survive errors or a stalled cursor without repeating calls or returning error text', async () => {
  const partial = await inventory(async () => ({ threads: [meta('one')], nextCursor: 0 }), scope);
  assert.equal(partial.gaps.length, 1);
  const stuck = await moments(async () => ({ items: [user(1)], earlierPosition: 1 }), 'one', scope);
  assert.equal(stuck.pages, 2);
  assert.equal(stuck.gaps.length, 1);
  const result = await moments(async q => {
    if (q.beforePosition) throw new Error('unrelated material');
    return { items: [user(4), user(3, { updatedAt: null })], earlierPosition: 3 };
  }, 'one', scope);
  assert.equal(result.gaps.length, 2);
  assert.equal(result.turns.length, 1);
  assert.doesNotMatch(JSON.stringify(result), /unrelated material/);
});

test('invalid windows and missing thread selections fail before reading', async () => {
  let calls = 0;
  const tool = () => { calls++; };
  await assert.rejects(inventory(tool, { from: '2026-03-29', until: recent }));
  await assert.rejects(moments(tool, 'one', { from: recent, until: old }));
  await assert.rejects(moments(tool, undefined, scope));
  assert.equal(calls, 0);
});

#!/usr/bin/env node
// Tests for prefs.mjs. Zero dependencies: node test.mjs
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { mkdtempSync, writeFileSync, readFileSync, existsSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const script = join(dirname(fileURLToPath(import.meta.url)), 'prefs.mjs');
const sol = { provider: 'codex', model: 'gpt-6.2-sol', level: 'xhigh' };
const opus = { provider: 'claudeAgent', model: 'claude-opus-5-5', level: 'high' };

function run(dir, ...args) {
  try {
    const stdout = execFileSync(process.execPath, [script, ...args], { env: { ...process.env, RAFPOT_PREFS_DIR: dir }, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
    return { code: 0, out: stdout ? JSON.parse(stdout.trim().startsWith('{') ? stdout : '{}') : null, raw: stdout };
  } catch (e) {
    return { code: e.status, err: e.stderr?.toString() ?? '' };
  }
}
const fresh = () => mkdtempSync(join(tmpdir(), 'rafpot-prefs-test-'));
let n = 0;
const test = (name, fn) => { const d = fresh(); try { fn(d); n++; console.log('ok  ', name); } finally { rmSync(d, { recursive: true, force: true }); } };

test('codebase defaults are read-only, configurable and separate from ticket reviews and research', d => {
  const read = () => run(d, 'get', 'reviewCodebaseLead', 'reviewCodebaseReviewers').out;
  const defaults = {
    reviewCodebaseLead: { provider: 'codex', model: 'gpt-6.3-astra', level: 'xhigh' },
    reviewCodebaseReviewers: [
      { provider: 'claudeAgent', model: 'claude-opus-5-6', level: 'high' },
      { provider: 'antigravity', model: 'gemini-4-neon', level: 'high' },
    ],
  };
  assert.deepEqual(read(), { values: defaults, missing: [], invalid: [] });
  assert.equal(existsSync(join(d, 'preferences.json')), false);
  for (const key of ['review', 'research']) assert.equal(run(d, 'set', key, JSON.stringify([sol])).code, 0);
  assert.deepEqual(read().values, defaults);
  for (const bad of [[], [opus, opus], sol, null]) {
    assert.equal(run(d, 'set', 'reviewCodebaseReviewers', JSON.stringify(bad)).code, 1);
  }
  assert.equal(run(d, 'set', 'reviewCodebaseLead', JSON.stringify(sol)).code, 0);
  assert.equal(run(d, 'set', 'reviewCodebaseReviewers', JSON.stringify([opus])).code, 0);
  assert.deepEqual(read().values, { reviewCodebaseLead: sol, reviewCodebaseReviewers: [opus] });
  assert.deepEqual(run(d, 'get', 'review', 'research').out.values, { review: [sol], research: [sol] });
  writeFileSync(join(d, 'preferences.json'), JSON.stringify({ models: { reviewCodebaseLead: null, reviewCodebaseReviewers: [] } }));
  assert.deepEqual(read().invalid, Object.keys(defaults));
});

test('empty: unset models and counts are missing, nothing is written', (d) => {
  const r = run(d, 'get', 'build', 'review', 'maxSessions');
  assert.deepEqual(r.out, { values: {}, missing: ['build', 'review', 'maxSessions'], invalid: [] });
  assert.equal(existsSync(join(d, 'preferences.json')), false);
});

test('queue mode is optional and validated separately from models and counts', d => {
  assert.deepEqual(run(d, 'get', 'queueMode').out, { values: { queueMode: 'auto' }, missing: [], invalid: [] });
  assert.equal(existsSync(join(d, 'preferences.json')), false);
  for (const value of [true, 'fast', 1, sol, null]) assert.equal(run(d, 'set', 'queueMode', JSON.stringify(value)).code, 1);
  assert.equal(run(d, 'set', 'queueMode', '"conservative"').code, 0);
  assert.equal(run(d, 'get', 'queueMode').out.values.queueMode, 'conservative');
  assert.equal(run(d, 'set', 'queueMode', '"auto"').code, 0);
});

test('v1 settings.json is imported on read without writing anything', (d) => {
  const v1 = JSON.stringify({ version: 1, maxBuilders: 3, builder: opus, reviewers: [sol] });
  writeFileSync(join(d, 'settings.json'), v1);
  const r = run(d, 'get', 'build', 'review', 'maxBuilders', 'design');
  assert.deepEqual(r.out.values, { build: opus, review: [sol], maxBuilders: 3 });
  assert.deepEqual(r.out.missing, ['design']);
  assert.equal(existsSync(join(d, 'preferences.json')), false);
  assert.equal(readFileSync(join(d, 'settings.json'), 'utf8'), v1);
});

test('first write saves the import too, and settings.json stays byte-identical', (d) => {
  const v1 = JSON.stringify({ version: 1, reviewers: [sol] });
  writeFileSync(join(d, 'settings.json'), v1);
  assert.equal(run(d, 'set', 'design', JSON.stringify(opus)).code, 0);
  const saved = JSON.parse(readFileSync(join(d, 'preferences.json'), 'utf8'));
  assert.deepEqual(saved, { version: 1, models: { review: [sol], design: opus } });
  assert.equal('build' in saved.models, false, 'absent v1 keys stay absent');
  assert.equal(readFileSync(join(d, 'settings.json'), 'utf8'), v1);
});

test('a broken settings.json imports nothing', (d) => {
  writeFileSync(join(d, 'settings.json'), '{ not json');
  assert.deepEqual(run(d, 'get', 'review').out.missing, ['review']);
});

test('set validates values', (d) => {
  assert.equal(run(d, 'set', 'maxBuilders', '10').code, 0);
  assert.deepEqual(run(d, 'get', 'maxBuilders').out.values, { maxBuilders: 10 });
  assert.equal(run(d, 'set', 'maxBuilders', '11').code, 1);
  assert.equal(run(d, 'set', 'maxBuilders', '0').code, 1);
  assert.equal(run(d, 'set', 'maxSessions', '6').code, 1);
  assert.equal(run(d, 'set', 'maxSessions', '2.5').code, 1);
  assert.equal(run(d, 'set', 'review', '[]').code, 1);
  assert.equal(run(d, 'set', 'build', JSON.stringify({ provider: 'codex', model: 'x' })).code, 1);
  assert.equal(run(d, 'set', 'colour', '"blue"').code, 1);
  assert.equal(run(d, 'set', 'maxSessions', '3').code, 0);
  assert.deepEqual(run(d, 'get', 'maxSessions').out.values, { maxSessions: 3 });
});

test('an invalid preferences.json is never overwritten', (d) => {
  writeFileSync(join(d, 'preferences.json'), '{ broken');
  const r = run(d, 'set', 'maxSessions', '2');
  assert.equal(r.code, 2);
  assert.match(r.err, /not valid JSON/);
  assert.equal(readFileSync(join(d, 'preferences.json'), 'utf8'), '{ broken');
  assert.equal(run(d, 'get', 'build').code, 2);
});

test('a newer version is never overwritten', (d) => {
  const newer = JSON.stringify({ version: 99, models: {} });
  writeFileSync(join(d, 'preferences.json'), newer);
  assert.equal(run(d, 'set', 'maxSessions', '2').code, 2);
  assert.equal(readFileSync(join(d, 'preferences.json'), 'utf8'), newer);
});

test('unknown fields are kept, and an invalid saved value reads as invalid', (d) => {
  writeFileSync(join(d, 'preferences.json'), JSON.stringify({ version: 1, note: 'mine', models: { build: { provider: 'x' } } }));
  assert.deepEqual(run(d, 'get', 'build').out.invalid, ['build']);
  assert.equal(run(d, 'set', 'build', JSON.stringify(opus)).code, 0);
  const saved = JSON.parse(readFileSync(join(d, 'preferences.json'), 'utf8'));
  assert.equal(saved.note, 'mine');
  assert.deepEqual(saved.models.build, opus);
});

test('a 1.2.0 file gains the research orchestrator keys without losing anything', (d) => {
  const v120 = { version: 1, models: { build: opus, review: [sol] }, maxBuilders: 3 };
  writeFileSync(join(d, 'preferences.json'), JSON.stringify(v120));
  assert.deepEqual(run(d, 'get', 'researchOrchestrate', 'researchOrchestrateAuto').out.missing, ['researchOrchestrate', 'researchOrchestrateAuto']);
  assert.equal(run(d, 'set', 'researchOrchestrateAuto', JSON.stringify(opus)).code, 0);
  assert.equal(run(d, 'set', 'researchOrchestrate', '[]').code, 1, 'one model, not a list');
  const saved = JSON.parse(readFileSync(join(d, 'preferences.json'), 'utf8'));
  assert.deepEqual(saved, { ...v120, models: { ...v120.models, researchOrchestrateAuto: opus } });
});

test('a saved orchestrate carries over to both orchestrators, and stays in the file', (d) => {
  writeFileSync(join(d, 'preferences.json'), JSON.stringify({ version: 1, models: { orchestrate: opus, navigatorOrchestrate: sol } }));
  const r = run(d, 'get', 'buildTicketsOrchestrate', 'navigatorOrchestrate', 'navigatorSession');
  assert.deepEqual(r.out.values, { buildTicketsOrchestrate: opus, navigatorOrchestrate: sol }, 'an existing new key wins');
  assert.deepEqual(r.out.missing, ['navigatorSession'], 'the session model is not carried over');
  assert.equal(run(d, 'set', 'maxBuilders', '2').code, 0);
  const saved = JSON.parse(readFileSync(join(d, 'preferences.json'), 'utf8'));
  assert.deepEqual(saved.models.orchestrate, opus, 'kept for older versions');
  assert.deepEqual(saved.models.buildTicketsOrchestrate, opus, 'saved on the first write');
  assert.equal(run(d, 'get', 'orchestrate').code, 1, 'no longer a key');
});

test('a 1.4.x file gains buildTicketsAdvisor without losing anything', (d) => {
  const v140 = { version: 1, models: { buildTicketsOrchestrate: opus, build: opus, review: [sol] }, maxBuilders: 3 };
  writeFileSync(join(d, 'preferences.json'), JSON.stringify(v140));
  assert.deepEqual(run(d, 'get', 'buildTicketsAdvisor').out.missing, ['buildTicketsAdvisor']);
  const fableMed = { provider: 'claudeAgent', model: 'claude-fable-5-2', level: 'medium' };
  assert.equal(run(d, 'set', 'buildTicketsAdvisor', JSON.stringify([fableMed])).code, 1, 'one model, not a list');
  assert.equal(run(d, 'set', 'buildTicketsAdvisor', JSON.stringify(fableMed)).code, 0);
  const saved = JSON.parse(readFileSync(join(d, 'preferences.json'), 'utf8'));
  assert.deepEqual(saved, { ...v140, models: { ...v140.models, buildTicketsAdvisor: fableMed } });
});

test('retired review settings remain readable for old threads and never block a save', d => {
  for (const saved of [[opus, sol], [opus, opus], null, 'obsolete']) {
    const old = { version: 1, models: { review: [opus], structuralReview: saved } };
    const file = join(d, 'preferences.json');
    writeFileSync(file, JSON.stringify(old));
    const result = run(d, 'get', 'review', 'structuralReview').out;
    assert.deepEqual(result.values.review, [opus]);
    if (Array.isArray(saved) && saved[1] === sol) assert.deepEqual(result.values.structuralReview, saved);
    else assert.deepEqual(result.invalid, ['structuralReview']);
    assert.equal(run(d, 'set', 'structuralReview', JSON.stringify([opus])).code, 1);
    assert.equal(run(d, 'set', 'build', JSON.stringify(sol)).code, 0);
    assert.deepEqual(JSON.parse(readFileSync(file)), { ...old, models: { ...old.models, build: sol } });
  }
});

// Concurrent writers: every key must survive.
const d = fresh();
const writes = [
  ['buildTicketsOrchestrate', opus], ['buildTicketsAdvisor', opus], ['navigatorOrchestrate', sol], ['navigatorSession', opus], ['build', opus], ['design', opus], ['review', [sol, opus]],
  ['research', [opus]], ['researchOrchestrate', opus], ['researchOrchestrateAuto', sol],
  ['maxBuilders', 4], ['maxSessions', 2], ['queueMode', 'conservative'],
];
await Promise.all(writes.map(([k, v]) => new Promise((res, rej) => {
  const p = spawn(process.execPath, [script, 'set', k, JSON.stringify(v)], { env: { ...process.env, RAFPOT_PREFS_DIR: d } });
  p.on('exit', (code) => (code === 0 ? res() : rej(new Error(`set ${k} exited ${code}`))));
})));
const all = run(d, 'get', ...writes.map(([k]) => k)).out;
assert.deepEqual(all.missing, []);
for (const [k, v] of writes) assert.deepEqual(all.values[k], v, k);
assert.equal(existsSync(join(d, 'preferences.json.lock')), false);
rmSync(d, { recursive: true, force: true });
n++; console.log('ok   concurrent writers keep every key');

console.log(`All ${n} tests passed.`);

await import('./test-editor.mjs');

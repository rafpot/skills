// node --test skills/review-codebase/test.mjs
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const helper = fileURLToPath(new URL('./plan.mjs', import.meta.url));
const read = p => readFileSync(p, 'utf8');
const parse = p => JSON.parse(read(p));
const pageData = html => JSON.parse(html.match(/<script id="review-plan" type="application\/json">([\s\S]*?)<\/script>/)[1]);
function fixture(t, git = true) {
  const dir = mkdtempSync(join(tmpdir(), 'check-plan-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const root = join(dir, 'app');
  const write = (path, body) => writeFileSync(join(root, path), body);
  const runGit = (...args) => execFileSync('git', args, { cwd: root, encoding: 'utf8' });
  mkdirSync(join(root, 'src'), { recursive: true });
  write('src/a', 'committed');
  write('src/b b', 'another');
  write('generated', 'generated');
  if (git) {
    runGit('init', '-q');
    write('.gitignore', 'ignored\n');
    runGit('add', '.');
    runGit('-c', 'user.name=Test', '-c', 'user.email=test@example.invalid', '-c', 'commit.gpgsign=false', 'commit', '-qm', 'base');
    write('ignored', 'ignored');
  }
  write('src/a', 'local edit');
  write('tests', 'untracked');
  const spec = {
    mode: 'fix',
    boundary: 'Client only',
    models: {
      reviewCodebaseLead: { provider: 'codex', model: 'gpt-6.3-astra', level: 'xhigh' },
      reviewCodebaseReviewers: [
        { provider: 'claudeAgent', model: 'claude-opus-5-6', level: 'high' },
        { provider: 'antigravity', model: 'gemini-4-neon', level: 'high' },
      ],
    },
    exclude: [{ path: 'generated', reason: 'Built from source' }],
    areas: [
      { name: 'Client', brief: 'Check behaviour', paths: ['src'] },
      { name: 'Tests', brief: 'Check test and tooling coverage', paths: git ? ['tests', '.gitignore'] : ['tests'] },
    ],
  };
  function run(args, expected = 0, temp = dir) {
    const { status, stdout, stderr } = spawnSync(process.execPath, [helper, ...args],
      { cwd: root, encoding: 'utf8', env: { ...process.env, TMPDIR: temp, TEMP: temp, TMP: temp } });
    assert.equal(status, expected, stderr || stdout);
    return status === 1 ? stderr : JSON.parse(stdout);
  }
  function prepare(expected) {
    const path = join(dir, 'spec.json');
    writeFileSync(path, JSON.stringify(spec));
    return run(['prepare', path], expected);
  }
  return { dir, root, write, runGit, spec, run, prepare };
}

test('assigns the working tree once and builds a portable, two-reviewer map without editing the project', t => {
  const { runGit, run, prepare } = fixture(t);
  const before = runGit('status', '--porcelain');
  assert.deepEqual(run(['inventory', 'src']).files, ['src/a', 'src/b b']);
  const result = prepare();
  const { folder } = result;
  assert.deepEqual(result, { folder, mode: 'fix', leads: 2, reviews: 4, assigned: 4, excluded: 1 });
  const plan = parse(join(folder, 'plan.json'));
  assert.equal(plan.head, runGit('rev-parse', 'HEAD').trim());
  assert.deepEqual(plan.excluded[0].files, ['generated']);
  assert.deepEqual(parse(join(folder, '01/files.json')), [{ id: 1, path: 'src/a' }, { id: 2, path: 'src/b b' }]);
  const html = read(join(folder, 'map.html'));
  const page = pageData(html);
  assert.deepEqual(page.lead, { model: 'Astra 6.3', reasoning: 'Extra High' });
  assert.deepEqual(page.reviewers, [{ model: 'Opus 5.6', reasoning: 'High' }, { model: 'Neon', reasoning: 'High' }]);
  assert.equal(page.areas.length, 2);
  assert.doesNotMatch(html, /__PLAN__|src\/a|claudeAgent|Fable|local edit/);
  assert.equal(runGit('status', '--porcelain'), before);
});

test('supports a scoped, report-only review outside Git and treats labels as untrusted text', t => {
  const { spec, prepare } = fixture(t, false);
  spec.mode = 'review only';
  spec.roots = ['src'];
  spec.exclude = [];
  spec.areas.pop();
  const label = '</script><script>window.bad=1</script>$&';
  spec.areas[0].name = label;
  spec.models.reviewCodebaseReviewers = [{ provider: 'custom', model: 'custom-model', level: 'low' }];
  const { folder, assigned, reviews } = prepare();
  assert.equal(assigned, 2);
  assert.equal(reviews, 1);
  const html = read(join(folder, 'map.html'));
  assert.ok(!html.includes(label));
  const page = pageData(html);
  assert.equal(page.areas[0].name, label);
  assert.equal(page.reviewers[0].model, 'custom-model');
  assert.doesNotMatch(page.coordinator + page.coordinatorAction, /fix/i);
});

test('keeps reports outside the project and rejects renumbered files', t => {
  const { root, dir, spec, prepare, run } = fixture(t);
  spec.mode = 'review only';
  const { folder } = prepare();
  assert.match(run(['prepare', join(dir, 'spec.json')], 1, root), /outside the project/);
  const list = join(folder, '01/files.json');
  writeFileSync(list, JSON.stringify(parse(list).reverse()));
  assert.match(run(['coverage', folder], 1), /File numbering changed/);
});

test('rejects ambiguous scope, empty panels and duplicate reviewers before dispatch', t => {
  const { spec, prepare } = fixture(t);
  delete spec.mode;
  assert.match(prepare(1), /Choose fix or review only/);
  spec.mode = 'review only';
  spec.areas[0].paths = ['src/a'];
  assert.match(prepare(1), /Unassigned: src\/b b/);
  spec.areas[0].paths = ['src', 'tests'];
  assert.match(prepare(1), /Multiple areas: tests/);
  spec.areas[0].paths = ['src', 'missing'];
  assert.match(prepare(1), /No files match: missing/);
  spec.areas[0].paths = ['../src'];
  assert.match(prepare(1), /project-relative/);
  spec.areas[0].paths = ['src'];
  spec.exclude[0].reason = '';
  assert.match(prepare(1), /Explain why/);
  spec.exclude[0].reason = 'Built from source';
  spec.models.reviewCodebaseReviewers.fill(spec.models.reviewCodebaseReviewers[0]);
  assert.match(prepare(1), /Duplicate/);
  spec.models.reviewCodebaseReviewers = [];
  assert.match(prepare(1), /reviewer list/);
});

test('requires explicit exclusions for links and missing entries', { skip: process.platform === 'win32' }, t => {
  const { root, spec, prepare } = fixture(t);
  symlinkSync('../tests', join(root, 'src/link'));
  assert.match(prepare(1), /explicitly exclude: src\/link/);
  spec.exclude.push({ path: 'src/link', reason: 'Target already covered' });
  rmSync(join(root, 'src/a'));
  assert.match(prepare(1), /explicitly exclude: src\/a/);
  spec.exclude.push({ path: 'src/a', reason: 'Deleted' });
  assert.equal(prepare().assigned, 3);
});

test('distinguishes assignment, missing reviewers, partial reads, stale evidence and new files', t => {
  const { run, root, write, prepare } = fixture(t);
  const { folder } = prepare();
  const check = (expected = 2) => run(['coverage', folder], expected);
  assert.equal(check().unreviewed.length, 4);
  const report = (id, name, body) => writeFileSync(join(folder, id, name + '.md'), body);
  for (const id of ['01', '02']) {
    report(id, 'summary', 'Lead report');
    report(id, 'review-1', 'Report\nReviewed: 1-2');
  }
  report('01', 'review-2', 'Report\nReviewed: 1');
  const partial = check();
  assert.equal(partial.reportedByAll, 1);
  assert.deepEqual(partial.partial, ['src/b b', '.gitignore', 'tests']);
  assert.deepEqual(partial.gaps[0].skipped, ['src/b b']);
  assert.equal(partial.gaps[1].error, 'Missing report');
  for (const invalid of ['all', '1-90000000000', '2-1', '1,1', '0']) {
    report('02', 'review-2', 'Report\nReviewed: ' + invalid);
    assert.match(check().gaps[1].error, /Invalid/);
  }
  report('02', 'review-2', 'Report\nReviewed: 1, 2');
  report('01', 'review-2', 'Report\nReviewed: 1-2');
  assert.equal(check(0).complete, true);
  write('src/a', 'committed');
  write('src/new', 'added');
  rmSync(join(root, 'tests'));
  const drift = check();
  assert.deepEqual(drift.stale, ['src/a', 'tests']);
  assert.deepEqual(drift.added, ['src/new']);
  assert.equal(drift.complete, false);
  assert.ok(!existsSync(join(root, 'map.html')));
});

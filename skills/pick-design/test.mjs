#!/usr/bin/env node
import assert from 'node:assert/strict';
import { freshAnswer, routes } from './model.mjs';
import { testRounds } from './test-rounds.mjs';
import { animationFixture } from './test-animation.mjs';
import { testInstall } from './test-install.mjs';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REVIEW_SCRIPT = path.join(__dirname, 'review.mjs');
const DEMO_DECK = path.join(__dirname, 'example', 'deck.json');

function startServer(deckPath, extraArgs = []) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [REVIEW_SCRIPT, deckPath, '--no-open', ...extraArgs], {
      stdio: ['ignore', 'pipe', 'pipe'],
      env: { ...process.env, PICK_DESIGN_SETTINGS_DIR: path.dirname(deckPath) },
    });

    let stdout = '';
    let stderr = '';
    let resolved = false;

    const exitPromise = new Promise((resExit) => {
      child.on('exit', (code, signal) => {
        resExit({ code, signal, stdout, stderr });
      });
    });

    child.stdout.on('data', (chunk) => {
      stdout += chunk.toString('utf8');
    });

    child.stderr.on('data', (chunk) => {
      stderr += chunk.toString('utf8');
      if (!resolved) {
        const match = stderr.match(/URL:\s*(http:\/\/127\.0\.0\.1:\d+\/\?token=[a-f0-9]+)/);
        if (match) {
          resolved = true;
          const url = new URL(match[1]);
          const base = `${url.protocol}//${url.host}`;
          const token = url.searchParams.get('token');
          resolve({ child, url: match[1], base, token, exitPromise, getStderr: () => stderr });
        }
      }
    });

    child.on('exit', (code) => {
      if (!resolved) {
        reject(new Error(`Server exited early with code ${code}.\nstderr:\n${stderr}`));
      }
    });
  });
}

async function runTests() {
  // Work on a temporary copy of example/ so test runs never leave dirty answers in example/
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pick-design-test-'));
  const tmpExample = path.join(tmpDir, 'example');
  fs.cpSync(path.join(__dirname, 'example'), tmpExample, { recursive: true });
  const deckPath = path.join(tmpExample, 'deck.json');
  const answersPath = path.join(tmpExample, 'deck.answers.json');

  try {
    testInstall(tmpDir);
    // 1. Start server on demo deck, check HTML, state, image, and security refusals
    console.log('1. Testing page load, state, images, and security checks...');
    const s1 = await startServer(deckPath);

    // Missing token must be 403 on /, /api/state, /img/...
    const noTokenPage = await fetch(`${s1.base}/`);
    assert.equal(noTokenPage.status, 403, 'GET / without token should return 403');

    const badTokenState = await fetch(`${s1.base}/api/state?token=wrong`);
    assert.equal(badTokenState.status, 403, 'GET /api/state with bad token should return 403');

    const noTokenPost = await fetch(`${s1.base}/api/answer`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id: 'q1', pick: 'A', note: '' }),
    });
    assert.equal(noTokenPost.status, 403, 'POST /api/answer without token should return 403');

    // Path traversal / outside image must be refused (404)
    const traversal1 = await fetch(`${s1.base}/img/../../review.mjs?token=${s1.token}`);
    assert.equal(traversal1.status, 404, 'Path traversal under /img/ should return 404');

    const traversal2 = await fetch(
      `${s1.base}/img/${encodeURIComponent('../../../etc/passwd')}?token=${s1.token}`
    );
    assert.equal(traversal2.status, 404, 'Encoded path traversal under /img/ should return 404');

    const arbitraryPath = await fetch(`${s1.base}/review.mjs?token=${s1.token}`);
    assert.equal(arbitraryPath.status, 404, 'Arbitrary file path should return 404');

    // Valid page fetch
    const pageRes = await fetch(s1.url);
    assert.equal(pageRes.status, 200, 'GET / with valid token should return 200');
    const html = await pageRes.text();
    assert.ok(html.includes('Pick Design'), 'HTML should render the Pick Design page');
    assert.ok(
      pageRes.headers.get('content-security-policy')?.includes("default-src 'none'"),
      'HTML should include strict CSP'
    );

    // Valid state fetch
    const stateRes = await fetch(`${s1.base}/api/state`, {
      headers: { 'X-Review-Token': s1.token },
    });
    assert.equal(stateRes.status, 200);
    const stateData = await stateRes.json();
    assert.equal(stateData.deck.questions.length, 4);
    assert.equal(stateData.answers.length, 4);

    // Valid image fetch
    const firstImgUrl = stateData.deck.questions[0].options[0].imageUrl;
    const imgRes = await fetch(`${s1.base}${firstImgUrl}`);
    assert.equal(imgRes.status, 200);
    assert.equal(imgRes.headers.get('content-type'), 'image/png');
    const imgBytes = new Uint8Array(await imgRes.arrayBuffer());
    assert.ok(imgBytes.length > 1000, 'PNG should have non-trivial byte length');

    // Invalid option ID rejected
    const badPick = await fetch(`${s1.base}/api/answer`, {
      method: 'POST',
      headers: { 'X-Review-Token': s1.token, 'Content-Type': 'application/json' },
      body: JSON.stringify({ id: 'q1', pick: 'NONEXISTENT', note: '' }),
    });
    assert.equal(badPick.status, 400, 'Unknown option id should return 400');

    // 2. Answer two questions, stop server, restart, verify resume
    console.log('2. Testing immediate save and resume after restart...');
    const ans1 = await fetch(`${s1.base}/api/answer`, {
      method: 'POST',
      headers: { 'X-Review-Token': s1.token, 'Content-Type': 'application/json' },
      body: JSON.stringify({ id: 'q1', pick: 'A', note: 'make rows tighter' }),
    });
    assert.equal(ans1.status, 200);

    const ans2 = await fetch(`${s1.base}/api/answer`, {
      method: 'POST',
      headers: { 'X-Review-Token': s1.token, 'Content-Type': 'application/json' },
      body: JSON.stringify({ id: 'q2', pick: null, note: 'Neither. Show tree on the left only.' }),
    });
    assert.equal(ans2.status, 200);

    assert.ok(fs.existsSync(answersPath), 'answers file should be written immediately');
    const savedMidway = JSON.parse(fs.readFileSync(answersPath, 'utf8'));
    assert.equal(savedMidway.submittedAt, null);
    assert.equal(savedMidway.answers[0].pick, 'A');
    assert.equal(savedMidway.answers[0].note, 'make rows tighter');
    assert.equal(savedMidway.answers[1].pick, null);
    assert.equal(savedMidway.answers[1].note, 'Neither. Show tree on the left only.');

    // Stop server via SIGTERM
    s1.child.kill('SIGTERM');
    const stopRes = await s1.exitPromise;
    assert.equal(stopRes.stdout, '', 'Stopped (unsubmitted) server must write nothing to stdout');

    // Restart and confirm saved answers resume
    const s2 = await startServer(deckPath);
    const resumedStateRes = await fetch(`${s2.base}/api/state`, {
      headers: { 'X-Review-Token': s2.token },
    });
    assert.equal(resumedStateRes.status, 200);
    const resumedState = await resumedStateRes.json();
    assert.equal(resumedState.answers[0].pick, 'A');
    assert.equal(resumedState.answers[0].note, 'make rows tighter');
    assert.equal(resumedState.answers[1].pick, null);
    assert.equal(resumedState.answers[1].note, 'Neither. Show tree on the left only.');
    assert.equal(resumedState.answers[2].pick, null);
    assert.equal(resumedState.answers[2].note, '');

    // 3. Answer q3, leave q4 unanswered, submit, check stdout JSON + answers file + exit 0
    console.log('3. Testing final submit, stdout JSON document, and exit code 0...');
    const ans3 = await fetch(`${s2.base}/api/answer`, {
      method: 'POST',
      headers: { 'X-Review-Token': s2.token, 'Content-Type': 'application/json' },
      body: JSON.stringify({ id: 'q3', pick: 'C', note: '' }),
    });
    assert.equal(ans3.status, 200);

    const submitRes = await fetch(`${s2.base}/api/submit`, {
      method: 'POST',
      headers: { 'X-Review-Token': s2.token, 'Content-Type': 'application/json' },
      body: JSON.stringify({}),
    });
    assert.equal(submitRes.status, 200);

    const exitRes = await s2.exitPromise;
    assert.equal(exitRes.code, 0, `Expected exit 0, got ${exitRes.code}\nstderr:\n${exitRes.stderr}`);

    const stdoutDoc = JSON.parse(exitRes.stdout);
    const fileDoc = JSON.parse(fs.readFileSync(answersPath, 'utf8'));

    assert.deepEqual(stdoutDoc, fileDoc, 'stdout JSON and saved answers file must match exactly');
    assert.equal(stdoutDoc.deck, 'Larkspur Bakery site editor · demo');
    assert.match(stdoutDoc.submittedAt, /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/);
    assert.deepEqual(stdoutDoc.answers, [
      { id: 'q1', pick: 'A', note: 'make rows tighter' },
      { id: 'q2', pick: null, note: 'Neither. Show tree on the left only.' },
      { id: 'q3', pick: 'C', note: '' },
      { id: 'q4', pick: null, note: '' },
    ]);

    // 4. Test --fresh ignores saved answers
    console.log('4. Testing --fresh flag...');
    const s3 = await startServer(deckPath, ['--fresh']);
    const freshStateRes = await fetch(`${s3.base}/api/state`, {
      headers: { 'X-Review-Token': s3.token },
    });
    const freshState = await freshStateRes.json();
    assert.ok(
      freshState.answers.every((a) => a.pick === null && a.note === ''),
      '--fresh must ignore previously saved answers'
    );
    s3.child.kill('SIGTERM');
    await s3.exitPromise;

    // 5. Test deck validation failure (missing image / duplicate id)
    console.log('5. Testing deck validation errors...');
    const badDeckPath = path.join(tmpDir, 'bad-deck.json');
    fs.writeFileSync(
      badDeckPath,
      JSON.stringify({
        title: 'Bad deck',
        questions: [
          {
            id: 'q1',
            title: 'Missing img',
            options: [
              { id: 'A', label: 'A', image: 'shots/does-not-exist.png' },
              { id: 'B', label: 'B', image: 'shots/does-not-exist-either.png' },
            ],
          },
        ],
      })
    );
    const badRun = await new Promise((resolve) => {
      const c = spawn(process.execPath, [REVIEW_SCRIPT, badDeckPath, '--no-open'], {
        stdio: ['ignore', 'pipe', 'pipe'],
      });
      let out = '';
      let err = '';
      c.stdout.on('data', (d) => (out += d));
      c.stderr.on('data', (d) => (err += d));
      c.on('exit', (code) => resolve({ code, out, err }));
    });
    assert.notEqual(badRun.code, 0, 'Deck with missing image must exit non-zero');
    assert.equal(badRun.out, '', 'Validation error must not write to stdout');
    assert.match(badRun.err, /Image file not found/i);

    const root = {
      id: 'a',
      title: 'Welcome',
      options: [{ id: 'A', label: 'Welcome', image: 'shots/q1-a.png', scale: 2, artboardId: 'top' }],
    };
    const singlePath = path.join(tmpExample, 'single.json');
    fs.writeFileSync(singlePath, JSON.stringify({ title: 'One screen', questions: [root] }));
    const single = await startServer(singlePath);
    const getState = async (s) => (await fetch(s.base + '/api/state?token=' + s.token)).json();
    const send = async (s, endpoint, body) =>
      fetch(s.base + '/api/' + endpoint, {
        method: 'POST',
        headers: { 'X-Review-Token': s.token, 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
    try {
      const one = await getState(single);
      assert.equal(one.deck.questions[0].options[0].width, stateData.deck.questions[0].options[0].width / 2);
      const screen = freshAnswer(root);
      const approval = { answers: [screen], review: { currentId: 'a', feedback: [], outcome: 'approved' } };
      assert.equal((await send(single, 'submit', approval)).status, 400);
      screen.seen = true;
      // An approval can still have work to do. Preserve unchecked feedback verbatim.
      screen.decision = 'approved';
      const comment = { id: 'edit', kind: 'comment', scope: 'screen', text: 'I need to see how this is edited' };
      const pin = {
        id: 'spot', kind: 'comment', scope: 'point', optionId: 'A', x: 0.2, y: 0.7,
        text: 'This label is hard to read.',
      };
      screen.feedback.push(comment, pin);
      approval.review.feedback.push({ id: 'cancel', kind: 'comment', scope: 'flow', text: 'Where does Cancel go?' });
      assert.equal((await send(single, 'submit', approval)).status, 200);
      const final = JSON.parse((await single.exitPromise).stdout);
      assert.equal(final.review.outcome, 'approved');
      assert.deepEqual(final.review.feedback, approval.review.feedback);
      assert.equal(final.answers[0].decision, 'approved');
      assert.equal(final.answers[0].pick, null);
      assert.deepEqual(final.answers[0].feedback, [comment, { ...pin, artboardId: 'top' }]);
    } finally {
      single.child.kill();
    }

    for (const [problem, message] of [
      [{ options: [] }, /one drawn frame/],
      [{ section: 42 }, /section/],
      [{ options: [{ ...root.options[0], scale: 0 }] }, /scale/],
      [{ branches: [{ label: 'Back', steps: ['a'] }] }, /cycle/],
      [{ branches: [{ label: 'Next', steps: ['nope'] }] }, /Unknown/],
      [{ branches: [{ label: 'Next', steps: [] }] }, /ordered list/],
    ]) {
      fs.writeFileSync(
        singlePath,
        JSON.stringify({ title: 'Invalid', questions: [{ ...root, ...problem }] })
      );
      await assert.rejects(
        startServer(singlePath).then((s) => {
          s.child.kill();
        }),
        message
      );
    }

    // 6. Verify real demo deck in repo validates cleanly
    console.log('6. Verifying example/deck.json validates cleanly...');
    const sDemo = await startServer(DEMO_DECK, ['--fresh']);
    const demoStateRes = await fetch(`${sDemo.base}/api/state`, {
      headers: { 'X-Review-Token': sDemo.token },
    });
    assert.equal(demoStateRes.status, 200);
    sDemo.child.kill('SIGTERM');
    await sDemo.exitPromise;

    console.log('7. Testing sidebar order, revisions, autosave, typed feedback and sign-off...');
    const flowPath = path.join(tmpExample, 'flow.json');
    let session = await startServer(flowPath);
    try {
      const { deck } = await getState(session);
      const graph = routes(deck.questions);
      assert.deepEqual(graph.order, ['pages', 'hover', 'navigation', 'business', 'redirects']);
      assert.equal(graph.byId.get('pages').section, 'Site structure');
      assert.equal(graph.edges.get('pages').next, 'hover');
      assert.equal(graph.edges.get('hover').next, 'navigation');
      assert.equal(graph.edges.get('navigation').back, 'hover');
      assert.equal(graph.byId.get('business').changed, true);
      const before = graph.byId.get('business').options[0].previous;
      assert.equal((await fetch(session.base + before.imageUrl)).status, 200);
      const answers = deck.questions.map((q) => freshAnswer(q));
      const [pages, hover, navigation] = answers;
      const pin = {
        id: 'p',
        kind: 'request',
        scope: 'point',
        optionId: 'pages',
        x: 0.4,
        y: 0.3,
        text: 'More space',
      };
      const transition = { id: 't', kind: 'comment', scope: 'transition', to: 'hover', text: 'Show the keyboard equivalent.' };
      const draft = {
        id: 'u',
        scope: 'option',
        kind: 'comment',
        text: 'Maybe',
        optionId: 'B',
        screenId: 'navigation',
      };
      const review = {
        currentId: 'navigation',
        feedback: [{ id: 'm', scope: 'flow', kind: 'comment', text: 'Show how to undo a change.' }],
        draft,
      };
      const snapshot = { answers, review };
      pages.feedback.push(pin, transition);
      hover.note = 'Keep the address visible.';
      pages.seen = true;
      navigation.flagged = true;
      const layout = { sidebar: false, layout: 'split', sync: true };
      assert.equal((await send(session, 'layout', layout)).status, 200);
      assert.deepEqual((await getState(session)).layout, layout);
      layout.autoplay = false;
      layout.looping = true;
      assert.equal((await send(session, 'layout', layout)).status, 200);
      for (const name of ['autoplay', 'looping']) {
        assert.equal((await send(session, 'layout', { ...layout, [name]: 'false' })).status, 400);
      }
      assert.equal((await send(session, 'progress', snapshot)).status, 200);
      session.child.kill();
      await session.exitPromise;
      session = await startServer(flowPath);
      const restored = await getState(session);
      assert.deepEqual(restored.layout, layout);
      assert.deepEqual(restored.review, review);
      assert.equal(restored.answers[0].feedback[0].artboardId, 'pages-tree');
      assert.equal(restored.answers[2].flagged, true);
      assert.equal(restored.answers[0].decision, 'pending');
      for (const [item, field, bad] of [
        [pin, 'x', 2],
        [pin, 'optionId', 'missing'],
        [transition, 'to', 'redirects'],
        [draft, 'screenId', 'pages'],
        [draft, 'kind', 'unknown'],
        [hover, 'id', 'pages'],
      ]) {
        const original = item[field];
        item[field] = bad;
        assert.equal((await send(session, 'progress', snapshot)).status, 400);
        item[field] = original;
      }
      assert.deepEqual(await getState(session), restored);
      review.outcome = 'approved';
      const rejected = async (pattern) => {
        const res = await send(session, 'submit', snapshot);
        assert.equal(res.status, 400);
        assert.match((await res.json()).error, pattern);
      };
      await rejected(/editing/);
      delete review.draft;
      await rejected(/flags/);
      navigation.flagged = false;
      await rejected(/picks/);
      navigation.pick = 'B';
      await rejected(/unseen/);
      review.acknowledgeUnseen = true;
      await rejected(/changes/);
      review.outcome = 'approve-with-changes';
      assert.equal((await send(session, 'submit', snapshot)).status, 200);
      const sent = JSON.parse((await session.exitPromise).stdout);
      assert.deepEqual(sent, JSON.parse(fs.readFileSync(path.join(tmpExample, 'flow.answers.json'))));
      assert.equal(sent.review.outcome, 'approve-with-changes');
      assert.equal(sent.answers[0].decision, 'approve-with-changes');
      assert.deepEqual(sent.answers[0].feedback[1], transition);
      assert.deepEqual(sent.review.feedback, review.feedback);
      assert.equal(sent.answers[1].note, hover.note);
      assert.equal(sent.answers[1].seen, false);
      assert.equal(sent.answers[2].pick, 'B');
    } finally {
      session.child.kill();
    }

    console.log('8. Testing older decks and saved transition feedback...');
    const nested = routes([
      { id: 'start', branches: [{ label: 'Details', steps: ['a', 'b'] }] },
      { id: 'end' },
      { id: 'a', branches: [{ label: 'Help', steps: ['hint'] }] },
      { id: 'b' },
      { id: 'hint' },
    ]);
    assert.deepEqual(nested.order, ['start', 'a', 'hint', 'b', 'end']);
    assert.equal(nested.byId.get('hint').section, 'Help');
    assert.equal(nested.byId.get('b').section, 'Details');
    assert.equal(nested.edges.get('hint').next, 'b');
    // The old sidebar inserted three screens between the first two entries in the file.
    const flow = JSON.parse(fs.readFileSync(flowPath, 'utf8'));
    const [first, second, third, fourth, last] = flow.questions.map(({ section, ...q }) => q);
    first.branches = [{ label: 'Site settings', steps: [second.id, third.id, fourth.id] }];
    const legacy = [first, last, second, third, fourth];
    const legacyPath = path.join(tmpExample, 'legacy.json');
    fs.writeFileSync(legacyPath, JSON.stringify({ ...flow, questions: legacy }));
    const saved = legacy.map((q) => freshAnswer(q));
    const oldJump = { id: 'jump', scope: 'transition', kind: 'comment', to: last.id, text: 'Check this' };
    saved[0].feedback.push(oldJump);
    const draft = { ...oldJump, id: 'return', screenId: fourth.id, to: first.id };
    const review = { currentId: fourth.id, feedback: [], draft };
    fs.writeFileSync(
      path.join(tmpExample, 'legacy.answers.json'),
      JSON.stringify({ answers: saved, review })
    );
    session = await startServer(legacyPath);
    try {
      const state = await getState(session);
      const graph = routes(state.deck.questions);
      assert.deepEqual(graph.order, flow.questions.map((q) => q.id));
      for (const [i, id] of graph.order.entries()) {
        const edge = graph.edges.get(id);
        assert.equal(edge.back, graph.order[i - 1] ?? null);
        assert.equal(edge.next, graph.order[i + 1] ?? null);
      }
      assert.deepEqual(state.review, review);
      assert.deepEqual(state.answers.find((a) => a.id === first.id).feedback, [oldJump]);
      const end = state.answers.find((a) => a.id === fourth.id);
      end.feedback.push({ ...oldJump, id: 'forward', to: last.id });
      assert.equal((await send(session, 'progress', state)).status, 200);
      end.feedback[0].to = second.id;
      assert.equal((await send(session, 'progress', state)).status, 400);
    } finally {
      session.child.kill();
    }

    console.log('9. Testing submitted rounds, image identity, scoped history and deliberate undo...');
    await testRounds(startServer, tmpExample);
    animationFixture(tmpExample);
    if (process.argv.includes('--mac')) {
      const { testMac } = await import('./test-mac.mjs');
      await testMac(startServer, tmpExample);
    }
    if (process.argv.includes('--ui')) {
      const { testViewer } = await import('./test-viewer.mjs');
      await testViewer(startServer, tmpExample);
    }
    console.log('All tests passed.');
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

runTests().catch((err) => {
  console.error('TEST FAILED:', err);
  process.exit(1);
});

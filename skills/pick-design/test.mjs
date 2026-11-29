#!/usr/bin/env node
import assert from 'node:assert/strict';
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

    // A question with one option is refused: every question is a choice between drawn frames.
    const oneOptionPath = path.join(tmpDir, 'one-option.json');
    fs.writeFileSync(
      oneOptionPath,
      JSON.stringify({
        title: 'One option',
        questions: [{ id: 'q1', title: 'As drawn?', options: [{ id: 'A', label: 'A', image: 'shots/a.png' }] }],
      })
    );
    const oneRun = await new Promise((resolve) => {
      const c = spawn(process.execPath, [REVIEW_SCRIPT, oneOptionPath, '--no-open'], {
        stdio: ['ignore', 'pipe', 'pipe'],
      });
      let out = '';
      let err = '';
      c.stdout.on('data', (d) => (out += d));
      c.stderr.on('data', (d) => (err += d));
      c.on('exit', (code) => resolve({ code, out, err }));
    });
    assert.notEqual(oneRun.code, 0, 'A one-option question must exit non-zero');
    assert.equal(oneRun.out, '', 'Validation error must not write to stdout');
    assert.match(oneRun.err, /at least two drawn frames/i);

    // 6. Verify real demo deck in repo validates cleanly
    console.log('6. Verifying example/deck.json validates cleanly...');
    const sDemo = await startServer(DEMO_DECK, ['--fresh']);
    const demoStateRes = await fetch(`${sDemo.base}/api/state`, {
      headers: { 'X-Review-Token': sDemo.token },
    });
    assert.equal(demoStateRes.status, 200);
    sDemo.child.kill('SIGTERM');
    await sDemo.exitPromise;

    console.log('All tests passed.');
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

runTests().catch((err) => {
  console.error('TEST FAILED:', err);
  process.exit(1);
});

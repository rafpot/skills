import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { RATE, auditSeam, inspectChunk, levelChunk, makeJoin, samples, wordBounds } from './seams.mjs';

import {
  DEFAULT_MODEL_ID,
  DEFAULT_OUTPUT_FORMAT,
  DEFAULT_VOICE_SETTINGS,
  REQUEST_ID_FRESHNESS_MS,
  buildChunks,
  buildFfmetadata,
  checkBinaryAvailable,
  detectSpeechRateOutliers,
  ffprobeJson,
  generateBriefing,
  lintBriefingScript,
  normalizeBriefingInput,
  resolveApiKey,
  saveConfig,
  selectContinuityContext,
  splitParagraphText,
  validateApiBaseUrl,
} from './generate_briefing.mjs';

const SCRIPT_PATH = fileURLToPath(new URL('./generate_briefing.mjs', import.meta.url));
const TEST_VOICE_ID = 'testVoiceId123';

function makeSyntheticMp3Base64(tempDir, name, { durationSec = 1.4, frequency = 330, volumeDb = -18 } = {}) {
  const outPath = path.join(tempDir, `${name}.mp3`);
  const res = spawnSync(
    'ffmpeg',
    [
      '-y',
      '-hide_banner',
      '-v',
      'error',
      '-f',
      'lavfi',
      '-i',
      `sine=frequency=${frequency}:sample_rate=44100:duration=${durationSec}`,
      '-af',
      `volume=${volumeDb}dB,afade=t=in:d=0.04,afade=t=out:st=${durationSec - 0.04}:d=0.04,adelay=100:all=1,apad=pad_dur=0.2`,
      '-c:a',
      'libmp3lame',
      '-ar',
      '44100',
      '-ac',
      '1',
      '-b:a',
      '128k',
      outPath,
    ],
    { encoding: 'utf8' }
  );
  assert.equal(res.status, 0, `ffmpeg fixture generation failed: ${res.stderr}`);
  return fs.readFileSync(outPath).toString('base64');
}

function makeAlignmentForText(text, durationSec, offset = 0.1) {
  const characters = Array.from(text);
  const step = durationSec / Math.max(1, characters.length);
  const starts = characters.map((_, idx) => Number((offset + idx * step).toFixed(4)));
  const ends = characters.map((_, idx) => Number((offset + (idx + 1) * step).toFixed(4)));
  return {
    characters,
    character_start_times_seconds: starts,
    character_end_times_seconds: ends,
  };
}

function startMockServer(handler) {
  return new Promise((resolve) => {
    const server = http.createServer((req, res) => {
      let body = '';
      req.on('data', (chunk) => {
        body += chunk;
      });
      req.on('end', () => {
        handler(req, res, body);
      });
    });
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      resolve({
        server,
        baseUrl: `http://127.0.0.1:${addr.port}`,
        close: () => new Promise((r) => server.close(r)),
      });
    });
  });
}

test('CLI executes normally when invoked through a symlinked skill directory', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'audio-briefing-symlink-'));
  try {
    const symlinkSkillDir = path.join(tmpDir, 'linked-skill');
    fs.symlinkSync(path.dirname(path.dirname(SCRIPT_PATH)), symlinkSkillDir);
    const linkedScript = path.join(symlinkSkillDir, 'scripts', 'generate_briefing.mjs');

    const res = spawnSync(process.execPath, [linkedScript, '--help'], { encoding: 'utf8' });
    assert.equal(res.status, 0);
    assert.match(res.stdout, /Usage:/);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('splitParagraphText preserves decimals, domains, quoted punctuation, and parentheticals without dropping text', () => {
  const text = [
    'Engine 3.2 is frozen on production right now, and app.example.com is serving traffic cleanly.',
    'The reviewer said "stop." Then we paused to check the numbers (roughly.) before continuing.',
    'Finally, version 4.0 will wait until next week when the retry cap settles down cleanly.',
  ].join(' ');
  const parts = splitParagraphText(text, 200);
  assert.ok(parts.length >= 2);
  assert.equal(parts.join(' '), text);
  assert.ok(parts.some((p) => p.includes('Engine 3.2')));
  assert.ok(parts.some((p) => p.includes('app.example.com')));
  assert.ok(parts.some((p) => p.includes('"stop."')));
  assert.ok(parts.some((p) => p.includes('(roughly.)')));
});

test('buildChunks assigns distinct pauses for chapters, paragraphs, and split continuations', () => {
  const longPara = `${'This is a natural spoken sentence for testing split behavior. '.repeat(6).trim()}`;
  const briefing = normalizeBriefingInput({
    title: 'Pause Test',
    maxChunkChars: 200,
    sections: [
      {
        title: 'Chapter One',
        paragraphs: [longPara, 'Second paragraph in chapter one.'],
      },
      {
        title: 'Chapter Two',
        paragraphs: ['Opening paragraph of chapter two.'],
      },
    ],
  });
  const chunks = buildChunks(briefing);
  assert.equal(chunks[0].pauseBeforeMs, 0);
  assert.equal(chunks[1].pauseBeforeMs, 220);
  const secondParaChunk = chunks.find((c) => c.sectionIndex === 0 && c.paragraphIndex === 1);
  assert.equal(secondParaChunk.pauseBeforeMs, 450);
  const secondChapterChunk = chunks.find((c) => c.sectionIndex === 1 && c.paragraphIndex === 0);
  assert.equal(secondChapterChunk.pauseBeforeMs, 900);
});

test('lintBriefingScript blocks common secret shapes and flags spoken-text artifacts', () => {
  const briefing = normalizeBriefingInput({
    title: 'Lint Test',
    sections: [
      {
        title: 'Artifacts',
        paragraphs: [
          'Check https://example.com/report and `src/worker.ts` for **details**.',
          '| colA | colB | and commit a1b2c3d4e5f6a7b8c9d0',
        ],
      },
    ],
  });
  const lint = lintBriefingScript(briefing);
  assert.equal(lint.errors.length, 0);
  const codes = new Set(lint.warnings.map((w) => w.code));
  assert.ok(codes.has('url'));
  assert.ok(codes.has('inline_code'));
  assert.ok(codes.has('markdown_bold'));
  assert.ok(codes.has('markdown_table'));
  assert.ok(codes.has('hex_hash'));

  const secretSamples = [
    'sk_live1234567890abcdef123456',
    'sk-proj-abcdef1234567890abcdef',
    'sk-ant-api03-1234567890abcdef',
    'rk_live_1234567890abcdef1234',
    'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.abc123def456ghi789',
  ];
  for (const sample of secretSamples) {
    const secretBriefing = normalizeBriefingInput({
      title: 'Secret Test',
      sections: [{ title: 'Oops', paragraphs: [`Do not send ${sample} out.`] }],
    });
    const secretLint = lintBriefingScript(secretBriefing);
    assert.ok(secretLint.errors.length > 0, `Expected secret lint to block: ${sample}`);
  }
});

test('security guards refuse CLI keys, redact mistyped flag values, block untrusted hosts, and handle missing binaries', () => {
  const cliRes = spawnSync(process.execPath, [SCRIPT_PATH, '--api-key', 'sk_test_1234567890abcdef'], {
    encoding: 'utf8',
  });
  assert.notEqual(cliRes.status, 0);
  assert.match(cliRes.stderr, /Refusing --api-key/i);

  const mistypedRes = spawnSync(process.execPath, [SCRIPT_PATH, '--apikey=sk_do_not_echo_this_secret'], {
    encoding: 'utf8',
  });
  assert.notEqual(mistypedRes.status, 0);
  assert.doesNotMatch(mistypedRes.stderr, /sk_do_not_echo_this_secret/);
  assert.match(mistypedRes.stderr, /Unknown argument: --apikey/);

  assert.throws(() => validateApiBaseUrl('https://evil.example.com'), /Refusing --api-base-url/i);
  assert.doesNotThrow(() => validateApiBaseUrl('https://api.elevenlabs.io'));
  assert.doesNotThrow(() => validateApiBaseUrl('http://127.0.0.1:4321'));

  assert.equal(checkBinaryAvailable('definitely-not-a-real-binary-xyz-999'), false);

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'audio-briefing-cfg-'));
  try {
    assert.throws(
      () =>
        saveConfig(
          {
            secretProvider: '1password',
            opRef: 'op://Private/ElevenLabs/sk_1234567890abcdef1234',
          },
          path.join(tmpDir, 'config.json')
        ),
      /raw secret/i
    );

    assert.throws(
      () =>
        saveConfig(
          {
            secretProvider: '1password',
            opRef: 'not-an-op-ref',
          },
          path.join(tmpDir, 'config.json')
        ),
      /op:\/\//i
    );

    assert.throws(
      () =>
        resolveApiKey(null, {
          mockAuth: true,
          apiBaseUrl: 'https://api.elevenlabs.io',
        }),
      /loopback/i
    );
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('synthesis requires a configured or explicit voice ID while dry-run succeeds cleanly without one', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'audio-briefing-novoice-'));
  try {
    const inputPath = path.join(tmpDir, 'briefing.json');
    fs.writeFileSync(
      inputPath,
      JSON.stringify({
        title: 'Voice Check',
        sections: [{ title: 'Intro', paragraphs: ['Short spoken check without a voice ID.'] }],
      })
    );

    const dry = await generateBriefing({
      inputPath,
      dryRun: true,
      configPath: path.join(tmpDir, 'no-config.json'),
    });
    assert.equal(dry.voiceId, null);
    assert.equal(dry.credentialsConfigured, false);

    await assert.rejects(
      () =>
        generateBriefing({
          inputPath,
          outputPath: path.join(tmpDir, 'out.mp3'),
          apiBaseUrl: 'http://127.0.0.1:1',
          mockAuth: true,
          configPath: path.join(tmpDir, 'no-config.json'),
        }),
      /No ElevenLabs voice ID configured/i
    );
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('selectContinuityContext uses fresh request IDs and falls back to previous_text when IDs are stale', () => {
  const now = 1_700_000_000_000;
  const fresh = selectContinuityContext(
    [
      { requestId: 'req_old', synthesizedAtMs: now - REQUEST_ID_FRESHNESS_MS - 60_000 },
      { requestId: 'req_1', synthesizedAtMs: now - 10_000 },
      { requestId: 'req_2', synthesizedAtMs: now - 5_000 },
    ],
    'Previous paragraph text.',
    now
  );
  assert.deepEqual(fresh.previousRequestIds, ['req_1', 'req_2']);
  assert.equal(fresh.previousText, null);

  const stale = selectContinuityContext(
    [{ requestId: 'req_stale', synthesizedAtMs: now - REQUEST_ID_FRESHNESS_MS - 1_000 }],
    'Previous paragraph text.',
    now
  );
  assert.deepEqual(stale.previousRequestIds, []);
  assert.equal(stale.previousText, 'Previous paragraph text.');
});

test('detectSpeechRateOutliers flags a chunk whose speech rate deviates sharply from run median', () => {
  const warnings = detectSpeechRateOutliers([
    { index: 0, chars: 150, durationSec: 10 },
    { index: 1, chars: 160, durationSec: 10 },
    { index: 2, chars: 150, durationSec: 4 },
    { index: 3, chars: 145, durationSec: 10 },
  ]);
  assert.equal(warnings.length, 1);
  assert.match(warnings[0], /Chunk 3/);
});

test('buildFfmetadata escapes FFmpeg metadata special characters', () => {
  const text = buildFfmetadata({
    title: 'Review = A; #1\\test',
    date: '2026-12-17',
    chapters: [{ title: 'Costs; Q=1 #check', startMs: 0, endMs: 5000 }],
  });
  assert.match(text, /title=Review \\= A\\; \\#1\\\\test/);
  assert.match(text, /title=Costs\\; Q\\=1 \\#check/);
});

test('end-to-end fixture run verifies ElevenLabs payload, continuity, non-flat credits, loudness convergence, and MP3 chapters', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'audio-briefing-e2e-'));
  try {
    const fixtures = [
      { base64: makeSyntheticMp3Base64(tmpDir, 'c0', { durationSec: 1.5, frequency: 300, volumeDb: -28 }), cost: 115 },
      { base64: makeSyntheticMp3Base64(tmpDir, 'c1', { durationSec: 1.6, frequency: 360, volumeDb: -10 }), cost: 89 },
      { base64: makeSyntheticMp3Base64(tmpDir, 'c2', { durationSec: 1.4, frequency: 420, volumeDb: -24 }), cost: 204 },
      { base64: makeSyntheticMp3Base64(tmpDir, 'c3', { durationSec: 1.5, frequency: 480, volumeDb: -14 }), cost: 132 },
      { base64: makeSyntheticMp3Base64(tmpDir, 'c4', { durationSec: 1.3, frequency: 520, volumeDb: -20 }), cost: 97 },
    ];

    const recordedRequests = [];
    const mock = await startMockServer((req, res, body) => {
      const idx = recordedRequests.length;
      const parsedBody = JSON.parse(body);
      recordedRequests.push({
        method: req.method,
        url: req.url,
        headers: req.headers,
        body: parsedBody,
      });

      const fixture = fixtures[idx];
      const reqId = `req_mock_${idx}`;
      res.writeHead(200, {
        'Content-Type': 'application/json',
        'request-id': reqId,
        'character-cost': String(fixture.cost),
      });
      res.end(
        JSON.stringify({
          audio_base64: fixture.base64,
          alignment: makeAlignmentForText(parsedBody.text, [1.5, 1.6, 1.4, 1.5, 1.3][idx]),
        })
      );
    });

    try {
      const inputPath = path.join(tmpDir, 'briefing.json');
      const outputPath = path.join(tmpDir, 'out', 'weekly-review #1?.mp3');
      fs.writeFileSync(
        inputPath,
        JSON.stringify({
          title: 'Weekly Review — Engine & Next Steps',
          voiceId: TEST_VOICE_ID,
          sections: [
            {
              title: 'What actually happened',
              paragraphs: [
                'Hey Alex, let us walk through what came out of the technical review today.',
                'The first thing we confirmed is that the timeout only happened on batched exports.',
              ],
            },
            {
              title: 'Tradeoffs; #2 = Costs',
              paragraphs: [
                'Looking at the two options side by side, keeping the simpler retry loop wins cleanly.',
                'My recommendation, which is a judgment call, is to ship that first before touching the queue.',
              ],
            },
            {
              title: 'What to do next',
              paragraphs: [
                'So for Monday morning, let us roll out the retry cap and check the metrics after lunch.',
              ],
            },
          ],
        })
      );

      const result = await generateBriefing({
        inputPath,
        outputPath,
        apiBaseUrl: mock.baseUrl,
        mockAuth: true,
        configPath: path.join(tmpDir, 'no-config.json'),
      });

      assert.equal(recordedRequests.length, 5);
      for (const req of recordedRequests) {
        assert.equal(req.method, 'POST');
        assert.equal(
          req.url,
          `/v1/text-to-speech/${TEST_VOICE_ID}/with-timestamps?output_format=${DEFAULT_OUTPUT_FORMAT}`
        );
        assert.equal(req.headers['xi-api-key'], 'mock-loopback-key');
        assert.equal(req.body.model_id, DEFAULT_MODEL_ID);
        assert.deepEqual(req.body.voice_settings, DEFAULT_VOICE_SETTINGS);
      }

      assert.equal(recordedRequests[0].body.previous_request_ids, undefined);
      for (const request of recordedRequests) assert.equal(request.body.next_text, undefined);

      assert.deepEqual(recordedRequests[1].body.previous_request_ids, ['req_mock_0']);
      assert.deepEqual(recordedRequests[2].body.previous_request_ids, ['req_mock_0', 'req_mock_1']);
      assert.deepEqual(recordedRequests[3].body.previous_request_ids, ['req_mock_0', 'req_mock_1', 'req_mock_2']);
      assert.deepEqual(recordedRequests[4].body.previous_request_ids, ['req_mock_1', 'req_mock_2', 'req_mock_3']);
      assert.equal(recordedRequests[4].body.next_text, undefined);

      assert.equal(result.chunkLoudness.length, 5);
      for (const entry of result.chunkLoudness) {
        assert.ok(Number.isFinite(entry.outputLufs), `Chunk ${entry.index} outputLufs should be finite`);
        assert.ok(
          Math.abs(entry.outputLufs - -16) <= 1.5,
          `Chunk ${entry.index} outputLufs ${entry.outputLufs} did not converge near -16 LUFS`
        );
      }

      assert.match(result.fileUrl, /%231%3F\.mp3$/);

      assert.equal(result.totalCredits, 115 + 89 + 204 + 132 + 97);
      assert.equal(result.missingCostHeaderChunks, 0);
      assert.equal(result.verification.decodeClean, true);
      assert.equal(result.verification.chaptersVerified, true);
      assert.ok(Math.abs(result.verification.loudnessLufs + 16) <= 1.5);
      assert.deepEqual(result.verification.seams.map(join => join.kind), ['paragraph', 'chapter', 'paragraph', 'chapter']);
      assert.equal(result.verification.seams.length, result.chunkCount - 1);
      assert.ok(fs.existsSync(outputPath));

      const probe = ffprobeJson(outputPath);
      assert.equal(probe.chapters.length, 3);
      assert.deepEqual(
        probe.chapters.map((c) => c.tags.title),
        ['What actually happened', 'Tradeoffs; #2 = Costs', 'What to do next']
      );
      assert.equal(Number(probe.chapters[0].start_time), 0);
      assert.ok(Number(probe.chapters[1].start_time) > Number(probe.chapters[0].start_time));
      assert.ok(Number(probe.chapters[2].start_time) > Number(probe.chapters[1].start_time));

      const dryRunResult = await generateBriefing({
        inputPath,
        outputPath,
        dryRun: true,
        configPath: path.join(tmpDir, 'no-config.json'),
      });
      assert.equal(dryRunResult.outputPath, path.join(tmpDir, 'out', 'weekly-review #1?-2.mp3'));
    } finally {
      await mock.close();
    }
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('resume after mid-run failure reports partial credits + workDir, reuses cached chunks, and handles stale IDs', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'audio-briefing-resume-'));
  try {
    const audioBase64 = makeSyntheticMp3Base64(tmpDir, 'tone', { durationSec: 1.2, frequency: 350, volumeDb: -18 });
    let failChunkTwo = true;
    const calls = [];

    const mock = await startMockServer((req, res, body) => {
      const parsed = JSON.parse(body);
      calls.push(parsed);
      if (parsed.text.includes('chunk two') && failChunkTwo) {
        res.writeHead(400, { 'Content-Type': 'text/plain' });
        res.end('simulated client error');
        return;
      }
      const id = `req_${calls.length}`;
      res.writeHead(200, {
        'Content-Type': 'application/json',
        'request-id': id,
        'character-cost': '75',
      });
      res.end(
        JSON.stringify({
          audio_base64: audioBase64,
          alignment: makeAlignmentForText(parsed.text, 1.2),
        })
      );
    });

    try {
      const inputPath = path.join(tmpDir, 'briefing.json');
      const workDir = path.join(tmpDir, 'work');
      const outputPath = path.join(tmpDir, 'resumed.mp3');
      fs.writeFileSync(
        inputPath,
        JSON.stringify({
          title: 'Resume Test',
          voiceId: TEST_VOICE_ID,
          sections: [
            {
              title: 'Only Chapter',
              paragraphs: [
                'This is chunk zero spoken naturally to Alex.',
                'This is chunk one spoken right after chunk zero.',
                'This is chunk two which fails on the first pass.',
              ],
            },
          ],
        })
      );

      let caughtError = null;
      try {
        await generateBriefing({
          inputPath,
          outputPath,
          workDir,
          apiBaseUrl: mock.baseUrl,
          mockAuth: true,
          configPath: path.join(tmpDir, 'no-config.json'),
        });
      } catch (err) {
        caughtError = err;
      }
      assert.ok(caughtError, 'Expected first run to fail on chunk two');
      assert.match(caughtError.message, /2\/3 chunks completed/);
      assert.match(caughtError.message, /credits this run: 150/);
      assert.match(caughtError.message, /--work-dir/);
      assert.equal(calls.length, 3);

      for (const idx of ['000', '001']) {
        const metaPath = path.join(workDir, `chunk-${idx}.meta.json`);
        const meta = JSON.parse(fs.readFileSync(metaPath, 'utf8'));
        meta.synthesizedAtMs = Date.now() - REQUEST_ID_FRESHNESS_MS - 60_000;
        fs.writeFileSync(metaPath, JSON.stringify(meta, null, 2));
      }

      failChunkTwo = false;
      const result = await generateBriefing({
        inputPath,
        outputPath,
        workDir,
        apiBaseUrl: mock.baseUrl,
        mockAuth: true,
        configPath: path.join(tmpDir, 'no-config.json'),
      });

      assert.equal(calls.length, 4);
      assert.equal(calls[3].previous_request_ids, undefined);
      assert.ok(calls[3].previous_text.includes('chunk one'));
      assert.equal(result.cachedChunksCount, 2);
      assert.equal(result.creditsThisRun, 75);
      assert.equal(result.totalCredits, 225);
    } finally {
      await mock.close();
    }
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('HTTP 200 with unusable body is not retried and still accounts for billed character-cost', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'audio-briefing-bad200-'));
  try {
    let callCount = 0;
    const mock = await startMockServer((req, res) => {
      callCount += 1;
      res.writeHead(200, {
        'Content-Type': 'application/json',
        'request-id': 'req_bad200',
        'character-cost': '63',
      });
      res.end(JSON.stringify({ audio_base64: '' }));
    });

    try {
      const inputPath = path.join(tmpDir, 'briefing.json');
      fs.writeFileSync(
        inputPath,
        JSON.stringify({
          title: 'Bad 200 Test',
          voiceId: TEST_VOICE_ID,
          sections: [{ title: 'Intro', paragraphs: ['Short spoken paragraph for bad 200 check.'] }],
        })
      );

      let caught = null;
      try {
        await generateBriefing({
          inputPath,
          outputPath: path.join(tmpDir, 'out.mp3'),
          apiBaseUrl: mock.baseUrl,
          mockAuth: true,
          configPath: path.join(tmpDir, 'no-config.json'),
        });
      } catch (err) {
        caught = err;
      }
      assert.ok(caught);
      assert.equal(callCount, 1);
      assert.equal(caught.partialCreditsThisRun, 63);
      assert.match(caught.message, /credits this run: 63/);
    } finally {
      await mock.close();
    }
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('reports missing character-cost headers transparently instead of assuming flat pricing', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'audio-briefing-nocost-'));
  try {
    const audioBase64 = makeSyntheticMp3Base64(tmpDir, 'tone', { durationSec: 1.2 });
    const mock = await startMockServer((req, res, body) => {
      const parsed = JSON.parse(body);
      res.writeHead(200, {
        'Content-Type': 'application/json',
        'request-id': 'req_nocost',
      });
      res.end(
        JSON.stringify({
          audio_base64: audioBase64,
          alignment: makeAlignmentForText(parsed.text, 1.2),
        })
      );
    });

    try {
      const inputPath = path.join(tmpDir, 'briefing.json');
      const outputPath = path.join(tmpDir, 'nocost.mp3');
      fs.writeFileSync(
        inputPath,
        JSON.stringify({
          title: 'Missing Cost Header Test',
          voiceId: TEST_VOICE_ID,
          sections: [{ title: 'Intro', paragraphs: ['Short spoken briefing with no cost header.'] }],
        })
      );

      const result = await generateBriefing({
        inputPath,
        outputPath,
        apiBaseUrl: mock.baseUrl,
        mockAuth: true,
        configPath: path.join(tmpDir, 'no-config.json'),
      });
      assert.equal(result.totalCredits, null);
      assert.equal(result.missingCostHeaderChunks, 1);
    } finally {
      await mock.close();
    }
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('word protection ignores punctuation padding and rejects incomplete or corrupt alignment', () => {
  const text = '“Wait!”';
  const alignment = makeAlignmentForText(text, 0.7);
  assert.deepEqual(wordBounds(text, alignment), { startSec: 0.2, wordEndSec: 0.6 });
  assert.match(wordBounds('“Wait for me!”', alignment).problem, /mismatched/);
  assert.match(wordBounds(text, null).problem, /missing/);
  alignment.character_start_times_seconds[2] = 0;
  assert.match(wordBounds(text, alignment).problem, /out-of-order/);
  assert.throws(() => splitParagraphText('abc ' + 'x'.repeat(201), 200), /word exceeds/);
});

// Deterministic signal envelopes only. The timestamps, quiet valleys and
// short bursts exercise the editor without any voice samples or API calls.
function burst(pcm, startMs, endMs, scale, rampMs = 0, seed = 1) {
  const start = samples(startMs);
  const end = samples(endMs);
  for (let i = start; i < end; i++) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    const envelope = rampMs ? Math.min(1, (i - start) / samples(rampMs), (end - i) / samples(rampMs)) : 1;
    pcm[i] = (seed / 2147483648 - 1) * scale * envelope;
  }
  return pcm;
}

function envelopeFixture({ length = 1800, start = 200, end = 1200, seed = 1, scale = 0.28 } = {}) {
  const pcm = burst(new Float32Array(samples(length)), 0, length, 0.00009);
  return burst(pcm, start, end, scale, 40, seed);
}

const WORD = { startSec: 0.2, wordEndSec: 1.2 };

test('preserves a connected soft breath, removes the detached clipped onset and keeps every timed sample', () => {
  const pcm = envelopeFixture({ length: 1580 });
  burst(pcm, 1200, 1510, 0.04, 30);
  burst(pcm, 1550, 1580, 0.09);
  const before = pcm.slice(samples(200), samples(1510));
  const clip = inspectChunk(pcm, WORD);
  assert.equal(clip.removedTail, true);
  assert.ok(clip.tailTrim >= samples(30));
  assert.ok(clip.tailTrim <= samples(70));
  levelChunk(clip, 0);
  const offset = samples(200) - clip.headTrim;
  assert.deepEqual(clip.pcm.slice(offset, offset + before.length), before);
  assert.equal(Math.abs(clip.pcm.at(-1)), 0);
});

test('removes a late burst after a second of quiet and a detached leading breath without stacking silence', () => {
  const source = envelopeFixture({ length: 2300 });
  burst(source, 2200, 2300, 0.3);
  const next = envelopeFixture({ start: 500, end: 1500 });
  burst(next, 40, 330, 0.04, 25);
  const left = inspectChunk(source, WORD);
  const right = inspectChunk(next, { startSec: 0.5, wordEndSec: 1.5 });
  levelChunk(left, 0);
  levelChunk(right, 0);
  const { bridge, seam } = makeJoin(left, right, { pauseBeforeMs: 450, index: 1 }, left.pcm.length);
  assert.equal(seam.removedTail, true);
  assert.equal(seam.removedLead, true);
  assert.equal(seam.targetMs, seam.trailingMs + seam.bridgeMs + seam.leadingMs);
  assert.equal(seam.rightStart - seam.leftEnd, samples(450));
  assert.ok(bridge.some(x => Math.abs(x) > 0.00001));
  assert.ok(bridge.every(x => Math.abs(x) < 0.0002));
  assert.equal(Math.abs(bridge[0] - left.pcm.at(-1)), 0);
  assert.equal(Math.abs(bridge.at(-1) - right.pcm[0]), 0);
});

test('refuses cuts, overloads, alignment overruns, close consonants and inseparable sounds', () => {
  const hotTail = envelopeFixture({ length: 1200 });
  burst(hotTail, 1150, 1200, 0.2);
  assert.throws(() => inspectChunk(hotTail, WORD), /hot edge/);
  const hotHead = envelopeFixture({ start: 0 });
  burst(hotHead, 0, 40, 0.2);
  assert.throws(() => inspectChunk(hotHead, { ...WORD, startSec: 0 }), /hot edge/);
  const paddedCut = envelopeFixture();
  burst(paddedCut, 1150, 1200, 0.2);
  assert.throws(() => inspectChunk(paddedCut, WORD), /abrupt/);
  const overloaded = envelopeFixture();
  overloaded.fill(1, samples(1100), samples(1110));
  assert.throws(() => inspectChunk(overloaded, WORD), /clipping/);
  const unclear = envelopeFixture();
  burst(unclear, 1240, 1310, 0.09);
  assert.throws(() => inspectChunk(unclear, WORD), /ambiguous/);
  const connected = envelopeFixture({ end: 1510 });
  assert.throws(() => inspectChunk(connected, WORD), /unseparated/);
  assert.throws(() => inspectChunk(connected, { ...WORD, wordEndSec: 1.9 }), /outside decoded/);
  assert.throws(() => inspectChunk(new Float32Array(RATE * 2), WORD), /no reliable speech/);
  assert.throws(() => inspectChunk(envelopeFixture(), { ...WORD, wordEndSec: 1.65 }), /no speech/);
});

test('ambiguous double breaths and insufficient pause budgets stop before encoding', () => {
  const tail = inspectChunk(burst(envelopeFixture(), 1200, 1500, 0.04, 30), WORD);
  const head = inspectChunk(burst(envelopeFixture({ start: 500 }), 200, 500, 0.04, 30), { ...WORD, startSec: 0.5 });
  assert.throws(() => makeJoin(tail, head, { pauseBeforeMs: 450 }, 0), /double breath/);
  assert.throws(() => makeJoin(tail, inspectChunk(envelopeFixture(), WORD), { pauseBeforeMs: 5 }, 0), /too short/);
});

test('final waveform audit catches a blip, missing speech, a hard mute, changed pause and repeated audio', () => {
  const pcm = envelopeFixture({ start: 0, end: 800, length: 2050 });
  burst(pcm, 1250, 2050, 0.2, 40, 17);
  const seam = { leftEnd: samples(800), rightStart: samples(1250), targetMs: 450, leftGate: -49, rightGate: -49 };
  assert.equal(auditSeam(seam, pcm, pcm, 0).measuredMs, 450);
  const burstInGap = burst(pcm.slice(), 920, 945, 0.09);
  assert.throws(() => auditSeam(seam, pcm, burstInGap, 0), /unexpected sound/);
  const missing = pcm.slice();
  missing.fill(0, samples(1250), samples(1310));
  assert.throws(() => auditSeam(seam, pcm, missing, 0), /dropout|changed/);
  const mute = pcm.slice();
  mute.fill(0, samples(900), samples(1000));
  assert.throws(() => auditSeam(seam, pcm, mute, 0), /digital silence/);
  assert.throws(() => auditSeam({ ...seam, targetMs: 220 }, pcm, pcm, 0), /measured pause/);
  const copied = pcm.slice();
  copied.set(pcm.subarray(samples(683), samples(800)), samples(1250));
  assert.throws(() => auditSeam(seam, copied, copied, 0), /repeated speech/);
});

function encodeFixture(file, pcm) {
  const res = spawnSync('ffmpeg', [
    '-y', '-v', 'error', '-f', 'f32le', '-ar', String(RATE), '-ac', '1', '-i', 'pipe:0',
    '-c:a', 'libmp3lame', '-b:a', '128k', file,
  ], { input: pcm });
  assert.equal(res.status, 0, res.stderr.toString());
  return fs.readFileSync(file).toString('base64');
}

function decodeFixture(file) {
  const res = spawnSync('ffmpeg', [
    '-v', 'error', '-i', file, '-ar', String(RATE), '-ac', '1', '-f', 'f32le', 'pipe:1',
  ], { maxBuffer: 16 * 1024 * 1024 });
  assert.equal(res.status, 0, res.stderr.toString());
  return new Float32Array(res.stdout.buffer, res.stdout.byteOffset, res.stdout.length / 4);
}

test('split, paragraph and chapter joins survive real MP3 encoding, with measured gaps, retimed chapters and free replay', async (t) => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'audio-briefing-joins-'));
  t.after(() => fs.rmSync(tmp, { recursive: true, force: true }));
  const fixtures = [
    burst(envelopeFixture({ length: 2300 }), 2200, 2300, 0.25),
    burst(envelopeFixture({ seed: 2, scale: 0.1 }), 1430, 1720, 0.019, 20),
    burst(burst(envelopeFixture({ seed: 3, length: 1580 }), 1200, 1510, 0.038, 30), 1550, 1580, 0.1),
    burst(envelopeFixture({ seed: 4, scale: 0.18 }), 0, 65, 0.025, 20),
  ].map((pcm, i) => encodeFixture(path.join(tmp, `source-${i}.mp3`), pcm));
  const requests = [];
  const mock = await startMockServer((_req, res, body) => {
    const index = requests.length;
    const request = JSON.parse(body);
    requests.push(request);
    res.writeHead(200, { 'request-id': 'fixture-' + index, 'character-cost': '17' });
    res.end(JSON.stringify({
      audio_base64: fixtures[index],
      alignment: makeAlignmentForText(request.text, 1, 0.2),
    }));
  });
  t.after(() => mock.close());
  const inputPath = path.join(tmp, 'input.json');
  const options = {
    inputPath, outputPath: path.join(tmp, 'out.mp3'), workDir: path.join(tmp, 'cache'), keepWorkDir: true,
    configPath: path.join(tmp, 'absent.json'), apiBaseUrl: mock.baseUrl, mockAuth: true,
  };
  const input = {
    title: 'Measured joins', voiceId: TEST_VOICE_ID, maxChunkChars: 200,
    sections: [
      { title: 'One', paragraphs: ['A single sentence fills the first part of this example. '.repeat(4), 'Another sentence.'] },
      { title: 'Two', paragraphs: ['So we can continue.'] },
    ],
  };
  fs.writeFileSync(inputPath, JSON.stringify(input));
  const result = await generateBriefing(options);
  assert.equal(requests.length, 4);
  assert.equal(requests[0].next_text, requests[1].text);
  assert.ok(requests.slice(1).every(request => !('next_text' in request)));
  const joins = result.verification.seams;
  assert.deepEqual(joins.map(j => j.kind), ['split', 'paragraph', 'chapter']);
  assert.deepEqual(joins.map(j => j.targetMs), [220, 450, 900]);
  assert.ok(joins.every(j => j.removedTail));
  assert.ok(joins.at(-1).removedLead);
  const encoded = decodeFixture(result.outputPath);
  for (const join of joins) {
    assert.ok(Math.abs(join.targetMs - join.measuredMs) <= 20);
    assert.ok(Math.abs(join.bridgeMs + join.leadingMs + join.trailingMs - join.targetMs) < 0.2);
    const middle = encoded.subarray(join.leftEnd + samples(15), join.rightStart - samples(15));
    assert.ok(middle.every(value => Math.abs(value) < 0.006), 'no leftover burst or breath');
    assert.ok(middle.some(value => Math.abs(value) > 1e-6), 'no digital mute');
    const audible = part => part.some(value => Math.abs(value) > 0.018);
    assert.ok(audible(encoded.subarray(join.leftEnd - samples(45), join.leftEnd)));
    assert.ok(audible(encoded.subarray(join.rightStart, join.rightStart + samples(45))));
  }
  const probe = ffprobeJson(result.outputPath);
  // First 200ms lead, three one-second phrases, the retained 310ms
  // exhale, all three target pauses and the chapter's 30ms preroll.
  assert.ok(Math.abs(Number(probe.chapters[1].start_time) - 5.05) < 0.035);
  assert.equal(result.chapters[1].startSec, Number(probe.chapters[1].start_time));
  assert.ok(Math.abs(Number(probe.chapters.at(-1).end_time) - encoded.length / RATE) <= 0.001);

  // Corrupt a middle join then encode again. The MP3 still decodes and
  // has the correct duration. The waveform check must catch the new sound.
  const changed = encoded.slice();
  const atMs = joins[1].leftEnd * 1000 / RATE + 170;
  burst(changed, atMs, atMs + 25, 0.05);
  const damagedFile = path.join(tmp, 'damaged.mp3');
  encodeFixture(damagedFile, changed);
  const damaged = decodeFixture(damagedFile);
  assert.equal(damaged.length, encoded.length);
  assert.throws(() => auditSeam(joins[1], encoded, damaged, 0), /unexpected sound/);

  input.chapterPauseMs = 710;
  fs.writeFileSync(inputPath, JSON.stringify(input));
  const replay = await generateBriefing({ ...options, cacheOnly: true, mockAuth: false });
  assert.equal(replay.creditsThisRun, 0);
  assert.equal(replay.totalCredits, 68);
  assert.equal(replay.cachedChunksCount, 4);
  assert.equal(replay.verification.seams.at(-1).targetMs, 710);
  assert.ok(Math.abs(result.chapters[1].startSec - replay.chapters[1].startSec - 0.19) < 0.001);
  assert.equal(requests.length, 4);
});

test('a questionable edge stops further spending, names the source, preserves the cache and never publishes', async (t) => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'audio-briefing-stop-'));
  t.after(() => fs.rmSync(tmp, { recursive: true, force: true }));
  const pcm = burst(envelopeFixture({ length: 1200 }), 1170, 1200, 0.2);
  const audio = encodeFixture(path.join(tmp, 'bad.mp3'), pcm);
  let calls = 0;
  const mock = await startMockServer((_req, res, body) => {
    calls++;
    res.writeHead(200, { 'request-id': 'paid', 'character-cost': '19' });
    res.end(JSON.stringify({ audio_base64: audio, alignment: makeAlignmentForText(JSON.parse(body).text, 1, 0.2) }));
  });
  t.after(() => mock.close());
  const options = {
    inputPath: path.join(tmp, 'input.json'), outputPath: path.join(tmp, 'existing.mp3'), overwrite: true,
    configPath: path.join(tmp, 'absent.json'), workDir: path.join(tmp, 'paid'), apiBaseUrl: mock.baseUrl, mockAuth: true,
  };
  fs.writeFileSync(options.inputPath, JSON.stringify({
    title: 'Check', voiceId: TEST_VOICE_ID, sections: [{ title: 'One', paragraphs: ['First.', 'Second.'] }],
  }));
  fs.writeFileSync(options.outputPath, 'existing');
  await assert.rejects(generateBriefing(options), err => {
    assert.match(err.message, /Review chunk 1 .*chunk-000.mp3.*hot edge/);
    assert.equal(err.partialCreditsThisRun, 19);
    assert.equal(err.completedChunks, 1);
    return true;
  });
  await assert.rejects(generateBriefing({ ...options, cacheOnly: true }), err => {
    assert.match(err.message, /hot edge/);
    assert.equal(err.partialCreditsThisRun, 0);
    assert.equal(err.partialTotalCredits, 19);
    return true;
  });
  const metaPath = path.join(options.workDir, 'chunk-000.meta.json');
  const cached = JSON.parse(fs.readFileSync(metaPath, 'utf8'));
  delete cached.words;
  fs.writeFileSync(metaPath, JSON.stringify(cached));
  await assert.rejects(generateBriefing(options), /lacks word timings/);
  await assert.rejects(generateBriefing({ ...options, voiceIdOverride: 'other', cacheOnly: true }), /No matching cache/);
  assert.equal(fs.readFileSync(options.outputPath, 'utf8'), 'existing');
  assert.equal(calls, 1);
});

test('encoded duplicate failures identify every affected join and block publication, including an overwrite', async (t) => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'audio-briefing-duplicate-'));
  t.after(() => fs.rmSync(tmp, { recursive: true, force: true }));
  const pcm = envelopeFixture();
  // The first and last 160ms share a waveform inside the timed words.
  // There is no safe point at which the automatic editor could remove it.
  const copy = new Float32Array(samples(160));
  for (let i = 0; i < copy.length; i++) {
    const ramp = Math.min(1, i / samples(25), (copy.length - i) / samples(25));
    copy[i] = 0.16 * ramp * Math.sin(0.032 * i + 0.000003 * i * i);
  }
  pcm.set(copy, samples(200));
  pcm.set(copy, samples(1040));
  const audio = encodeFixture(path.join(tmp, 'source.mp3'), pcm);
  const mock = await startMockServer((_req, res, body) => {
    res.writeHead(200, { 'character-cost': '11' });
    res.end(JSON.stringify({ audio_base64: audio, alignment: makeAlignmentForText(JSON.parse(body).text, 1, 0.2) }));
  });
  t.after(() => mock.close());
  const inputPath = path.join(tmp, 'input.json');
  const outputPath = path.join(tmp, 'output.mp3');
  const workDir = path.join(tmp, 'cache');
  fs.writeFileSync(outputPath, 'previous version');
  fs.writeFileSync(inputPath, JSON.stringify({
    title: 'Two uncertain joins', voiceId: TEST_VOICE_ID,
    sections: [{ title: 'One', paragraphs: ['First.', 'Second.'] }, { title: 'Two', paragraphs: ['Last.'] }],
  }));
  await assert.rejects(generateBriefing({
    inputPath, outputPath, workDir, overwrite: true, configPath: path.join(tmp, 'absent.json'),
    apiBaseUrl: mock.baseUrl, mockAuth: true,
  }), err => {
    assert.match(err.message, /paragraph join 1 → 2 at .*repeated speech/);
    assert.match(err.message, /chapter join 2 → 3 at .*repeated speech/);
    assert.equal(err.partialCreditsThisRun, 33);
    return true;
  });
  assert.equal(fs.readFileSync(outputPath, 'utf8'), 'previous version');
  assert.ok(fs.existsSync(path.join(workDir, 'assembled.mp3')));
});

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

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
      `volume=${volumeDb}dB`,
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

function makeAlignmentForText(text, durationSec) {
  const characters = Array.from(text);
  const step = durationSec / Math.max(1, characters.length);
  const starts = characters.map((_, idx) => Number((idx * step).toFixed(4)));
  const ends = characters.map((_, idx) => Number(((idx + 1) * step).toFixed(4)));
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
          alignment: makeAlignmentForText(parsedBody.text, 1.4),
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
      assert.ok(recordedRequests[0].body.next_text.includes('first thing we confirmed'));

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

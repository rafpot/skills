#!/usr/bin/env node
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const HTML_PATH = path.join(__dirname, 'review.html');
// The optional macOS app. build.sh installs it into Application Support, outside the skill
// folder, so plugin and skills.sh updates (which replace the skill folder) don't remove it.
const APP_SUPPORT_DIR = path.join(os.homedir(), 'Library', 'Application Support', 'PickDesign');
const APP_NAME = 'Pick Design.app';
const APP_EXECUTABLE = 'PickDesign';
const APP_BUNDLE_CANDIDATES = [
  process.env.PICK_DESIGN_APP,
  path.join(APP_SUPPORT_DIR, APP_NAME),
  path.join(__dirname, 'app', 'build', APP_NAME),
].filter(Boolean);
const APP_BUNDLE_PATH =
  APP_BUNDLE_CANDIDATES.find((p) => fs.existsSync(path.join(p, 'Contents', 'MacOS', APP_EXECUTABLE))) || null;
const SESSIONS_DIR =
  process.env.PICK_DESIGN_SESSIONS_DIR || path.join(APP_SUPPORT_DIR, 'sessions');

const MIME_TYPES = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.svg': 'image/svg+xml',
  '.avif': 'image/avif',
};

const MAX_BODY_BYTES = 256 * 1024;

function readPngDimensions(filePath) {
  try {
    const fd = fs.openSync(filePath, 'r');
    const buf = Buffer.alloc(24);
    const bytesRead = fs.readSync(fd, buf, 0, 24, 0);
    fs.closeSync(fd);
    if (
      bytesRead === 24 &&
      buf[0] === 0x89 &&
      buf[1] === 0x50 &&
      buf[2] === 0x4e &&
      buf[3] === 0x47
    ) {
      const width = buf.readUInt32BE(16);
      const height = buf.readUInt32BE(20);
      if (width > 0 && height > 0) return { width, height };
    }
  } catch {
    // Ignore; dimensions are optional layout hints
  }
  return null;
}

function printUsage() {
  console.error(
    [
      'Usage: node review.mjs <deck.json> [--no-open] [--browser] [--port <n>] [--fresh]',
      '',
      'Options:',
      '  --no-open     Do not open the app or browser automatically',
      '  --browser     Force opening in the default browser instead of Pick Design.app',
      '  --port <n>    Listen on a specific port on 127.0.0.1 (default: free port)',
      '  --fresh       Ignore any previously saved answers file',
      '  -h, --help    Show this help message',
    ].join('\n')
  );
}

function parseArgs(argv) {
  let deckPath = null;
  let noOpen = false;
  let forceBrowser = false;
  let fresh = false;
  let port = 0;

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '-h' || arg === '--help') {
      printUsage();
      process.exit(0);
    } else if (arg === '--no-open') {
      noOpen = true;
    } else if (arg === '--browser') {
      forceBrowser = true;
    } else if (arg === '--fresh') {
      fresh = true;
    } else if (arg === '--port') {
      const next = argv[++i];
      if (next === undefined || !/^\d+$/.test(next)) {
        throw new Error('Invalid --port value: expected an integer between 0 and 65535.');
      }
      port = Number(next);
    } else if (arg.startsWith('--port=')) {
      const val = arg.slice('--port='.length);
      if (!/^\d+$/.test(val)) {
        throw new Error('Invalid --port value: expected an integer between 0 and 65535.');
      }
      port = Number(val);
    } else if (arg.startsWith('-')) {
      throw new Error(`Unknown flag: ${arg}`);
    } else if (deckPath === null) {
      deckPath = arg;
    } else {
      throw new Error(`Unexpected extra argument: ${arg}`);
    }
  }

  if (!deckPath) {
    throw new Error('Missing required argument: <deck.json>');
  }
  if (!Number.isInteger(port) || port < 0 || port > 65535) {
    throw new Error(`Port out of range: ${port}`);
  }

  return { deckPath, noOpen, forceBrowser, fresh, port };
}

function validateLink(rawLink, ctx) {
  if (rawLink === undefined || rawLink === null || rawLink === '') return null;
  if (typeof rawLink !== 'string') {
    throw new Error(`${ctx}: "link" must be a string.`);
  }
  let parsed;
  try {
    parsed = new URL(rawLink);
  } catch {
    throw new Error(`${ctx}: invalid "link" URL "${rawLink}".`);
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error(`${ctx}: "link" must use http: or https:.`);
  }
  return parsed.toString();
}

function loadAndValidateDeck(deckPathArg) {
  const deckAbsPath = path.resolve(deckPathArg);
  if (!fs.existsSync(deckAbsPath) || !fs.statSync(deckAbsPath).isFile()) {
    throw new Error(`Deck file not found: ${deckAbsPath}`);
  }

  let raw;
  try {
    raw = JSON.parse(fs.readFileSync(deckAbsPath, 'utf8'));
  } catch (err) {
    throw new Error(`Failed to parse deck JSON (${deckAbsPath}): ${err.message}`);
  }

  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new Error('Deck root must be a JSON object.');
  }
  if (typeof raw.title !== 'string' || !raw.title.trim()) {
    throw new Error('Deck must have a non-empty string "title".');
  }
  if (raw.from !== undefined && typeof raw.from !== 'string') {
    throw new Error('Deck "from" must be a string when provided.');
  }
  if (!Array.isArray(raw.questions) || raw.questions.length === 0) {
    throw new Error('Deck must have a non-empty "questions" array.');
  }

  const deckDir = path.dirname(deckAbsPath);
  const imageMap = new Map();
  const seenQuestionIds = new Set();
  let imageCounter = 0;

  const questions = raw.questions.map((q, qi) => {
    const qCtx = `questions[${qi}]`;
    if (!q || typeof q !== 'object' || Array.isArray(q)) {
      throw new Error(`${qCtx} must be an object.`);
    }
    if (typeof q.id !== 'string' || !q.id.trim()) {
      throw new Error(`${qCtx} must have a non-empty string "id".`);
    }
    if (seenQuestionIds.has(q.id)) {
      throw new Error(`Duplicate question id "${q.id}".`);
    }
    seenQuestionIds.add(q.id);

    if (typeof q.title !== 'string' || !q.title.trim()) {
      throw new Error(`${qCtx} ("${q.id}") must have a non-empty string "title".`);
    }
    if (q.context !== undefined && typeof q.context !== 'string') {
      throw new Error(`${qCtx} ("${q.id}"): "context" must be a string.`);
    }
    if (!Array.isArray(q.options) || q.options.length < 2) {
      throw new Error(
        `${qCtx} ("${q.id}") has ${Array.isArray(q.options) ? q.options.length : 0} option(s). Every question is a choice between at least two drawn frames. ` +
          'A single frame with "as drawn?" is not a question: draw a real alternative beside it.'
      );
    }

    const seenOptionIds = new Set();
    const options = q.options.map((opt, oi) => {
      const oCtx = `${qCtx}.options[${oi}]`;
      if (!opt || typeof opt !== 'object' || Array.isArray(opt)) {
        throw new Error(`${oCtx} must be an object.`);
      }
      if (typeof opt.id !== 'string' || !opt.id.trim()) {
        throw new Error(`${oCtx} must have a non-empty string "id".`);
      }
      if (seenOptionIds.has(opt.id)) {
        throw new Error(`Duplicate option id "${opt.id}" in question "${q.id}".`);
      }
      seenOptionIds.add(opt.id);

      if (typeof opt.label !== 'string' || !opt.label.trim()) {
        throw new Error(`${oCtx} ("${opt.id}") must have a non-empty string "label".`);
      }
      if (opt.cost !== undefined && typeof opt.cost !== 'string') {
        throw new Error(`${oCtx} ("${opt.id}"): "cost" must be a string.`);
      }
      if (opt.recommended !== undefined && typeof opt.recommended !== 'boolean') {
        throw new Error(`${oCtx} ("${opt.id}"): "recommended" must be a boolean.`);
      }
      if (typeof opt.image !== 'string' || !opt.image.trim()) {
        throw new Error(`${oCtx} ("${opt.id}") must have a non-empty string "image".`);
      }

      const resolvedImg = path.isAbsolute(opt.image)
        ? path.resolve(opt.image)
        : path.resolve(deckDir, opt.image);

      let stat;
      try {
        stat = fs.statSync(resolvedImg);
      } catch {
        throw new Error(
          `Image file not found for ${q.id}/${opt.id}: "${opt.image}" (resolved to ${resolvedImg})`
        );
      }
      if (!stat.isFile()) {
        throw new Error(`Image path is not a file for ${q.id}/${opt.id}: ${resolvedImg}`);
      }

      const ext = path.extname(resolvedImg).toLowerCase();
      const mimeType = MIME_TYPES[ext] ?? 'application/octet-stream';
      const imageKey = `img_${imageCounter++}${ext || ''}`;
      const dims = ext === '.png' ? readPngDimensions(resolvedImg) : null;
      imageMap.set(imageKey, { absPath: resolvedImg, mimeType });

      const link = validateLink(opt.link, `${qCtx}.options[${oi}] ("${opt.id}")`);

      return {
        id: opt.id,
        label: opt.label,
        cost: opt.cost ?? '',
        recommended: Boolean(opt.recommended),
        link,
        imageKey,
        width: dims?.width ?? null,
        height: dims?.height ?? null,
      };
    });

    return {
      id: q.id,
      title: q.title,
      context: q.context ?? '',
      options,
    };
  });

  const baseName = path.basename(deckAbsPath).replace(/\.json$/i, '');
  const answersPath = path.join(deckDir, `${baseName}.answers.json`);

  return {
    deckAbsPath,
    answersPath,
    deck: {
      title: raw.title,
      from: raw.from ?? '',
      questions,
    },
    imageMap,
  };
}

function loadSavedAnswers(answersPath, deck) {
  const answersById = new Map();
  for (const q of deck.questions) {
    answersById.set(q.id, { id: q.id, pick: null, note: '' });
  }

  if (!fs.existsSync(answersPath)) {
    return { answersById, resumedCount: 0 };
  }

  let parsed;
  try {
    parsed = JSON.parse(fs.readFileSync(answersPath, 'utf8'));
  } catch (err) {
    console.error(`Warning: could not parse existing ${answersPath} (${err.message}); starting fresh.`);
    return { answersById, resumedCount: 0 };
  }

  const questionMap = new Map(deck.questions.map((q) => [q.id, q]));
  let resumedCount = 0;

  if (parsed && Array.isArray(parsed.answers)) {
    for (const entry of parsed.answers) {
      if (!entry || typeof entry !== 'object') continue;
      const q = questionMap.get(entry.id);
      if (!q) continue;
      const validPick =
        entry.pick === null || entry.pick === undefined
          ? null
          : q.options.some((o) => o.id === entry.pick)
            ? entry.pick
            : null;
      const note = typeof entry.note === 'string' ? entry.note : '';
      answersById.set(q.id, { id: q.id, pick: validPick, note });
      if (validPick !== null || note.trim().length > 0) {
        resumedCount++;
      }
    }
  }

  return { answersById, resumedCount };
}

function buildAnswersDocument(deck, answersById, submittedAt) {
  const doc = {
    deck: deck.title,
    submittedAt,
    answers: deck.questions.map((q) => {
      const a = answersById.get(q.id) ?? { id: q.id, pick: null, note: '' };
      return {
        id: q.id,
        pick: a.pick ?? null,
        note: a.note ?? '',
      };
    }),
  };
  return doc;
}

function writeJsonAtomic(filePath, data) {
  const tmpPath = `${filePath}.${process.pid}.${crypto.randomBytes(4).toString('hex')}.tmp`;
  fs.writeFileSync(tmpPath, JSON.stringify(data, null, 2) + '\n', 'utf8');
  fs.renameSync(tmpPath, filePath);
}

function timingSafeMatch(candidate, expected) {
  if (typeof candidate !== 'string') return false;
  const a = Buffer.from(candidate, 'utf8');
  const b = Buffer.from(expected, 'utf8');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;
    let settled = false;

    req.on('data', (chunk) => {
      if (settled) return;
      total += chunk.length;
      if (total > MAX_BODY_BYTES) {
        settled = true;
        reject(Object.assign(new Error('Request body too large'), { statusCode: 413 }));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });

    req.on('end', () => {
      if (settled) return;
      settled = true;
      const raw = Buffer.concat(chunks).toString('utf8').trim();
      if (!raw) {
        resolve({});
        return;
      }
      try {
        resolve(JSON.parse(raw));
      } catch {
        reject(Object.assign(new Error('Invalid JSON body'), { statusCode: 400 }));
      }
    });

    req.on('error', (err) => {
      if (settled) return;
      settled = true;
      reject(err);
    });
  });
}

function sendJson(res, statusCode, obj) {
  const body = JSON.stringify(obj);
  res.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'no-referrer',
  });
  res.end(body);
}

function openBrowser(url) {
  let cmd;
  let args;
  if (process.platform === 'darwin') {
    cmd = 'open';
    args = [url];
  } else if (process.platform === 'win32') {
    cmd = 'cmd';
    args = ['/c', 'start', '', url];
  } else {
    cmd = 'xdg-open';
    args = [url];
  }
  const child = spawn(cmd, args, { stdio: 'ignore', detached: true });
  child.on('error', (err) => {
    console.error(`Warning: could not open browser (${err.message}). Open the URL manually.`);
  });
  child.unref();
}

function writeSessionFile(session) {
  fs.mkdirSync(SESSIONS_DIR, { recursive: true, mode: 0o700 });
  try {
    fs.chmodSync(SESSIONS_DIR, 0o700);
  } catch {
    // Ignore if already owned with compatible perms
  }
  const sessionPath = path.join(SESSIONS_DIR, `${session.id}.json`);
  const tmpPath = `${sessionPath}.${crypto.randomBytes(4).toString('hex')}.tmp`;
  fs.writeFileSync(tmpPath, JSON.stringify(session, null, 2) + '\n', { encoding: 'utf8', mode: 0o600 });
  fs.renameSync(tmpPath, sessionPath);
  return sessionPath;
}

function openNativeAppOrFallback(url, onFallback) {
  const child = spawn('open', ['-a', APP_BUNDLE_PATH], { stdio: ['ignore', 'ignore', 'pipe'] });
  let errOut = '';
  child.stderr.on('data', (d) => {
    errOut += d.toString('utf8');
  });
  child.on('error', (err) => {
    console.error(`Warning: could not launch Pick Design.app (${err.message}); falling back to browser.`);
    onFallback();
    openBrowser(url);
  });
  child.on('exit', (code) => {
    if (code !== 0) {
      const detail = errOut.trim() ? `: ${errOut.trim()}` : '';
      console.error(`Warning: Pick Design.app failed to start (exit ${code}${detail}); falling back to browser.`);
      onFallback();
      openBrowser(url);
    }
  });
}

function main() {
  let opts;
  try {
    opts = parseArgs(process.argv.slice(2));
  } catch (err) {
    console.error(`Error: ${err.message}`);
    printUsage();
    process.exit(1);
  }

  if (!fs.existsSync(HTML_PATH)) {
    console.error(`Error: missing UI file at ${HTML_PATH}`);
    process.exit(1);
  }

  let loaded;
  try {
    loaded = loadAndValidateDeck(opts.deckPath);
  } catch (err) {
    console.error(`Error: ${err.message}`);
    process.exit(1);
  }

  const { deck, deckAbsPath, answersPath, imageMap } = loaded;
  const htmlContent = fs.readFileSync(HTML_PATH, 'utf8');
  const token = crypto.randomBytes(24).toString('hex');
  let sessionFilePath = null;

  function removeSessionFile() {
    if (!sessionFilePath) return;
    const p = sessionFilePath;
    sessionFilePath = null;
    try {
      fs.unlinkSync(p);
    } catch {
      // Already removed
    }
  }

  process.on('exit', removeSessionFile);

  const questionMap = new Map(deck.questions.map((q) => [q.id, q]));
  let answersById;
  let resumedCount = 0;

  if (opts.fresh) {
    answersById = new Map(deck.questions.map((q) => [q.id, { id: q.id, pick: null, note: '' }]));
  } else {
    const res = loadSavedAnswers(answersPath, deck);
    answersById = res.answersById;
    resumedCount = res.resumedCount;
  }

  let submitted = false;

  const clientDeck = {
    title: deck.title,
    from: deck.from,
    questions: deck.questions.map((q) => ({
      id: q.id,
      title: q.title,
      context: q.context,
      options: q.options.map((o) => ({
        id: o.id,
        label: o.label,
        cost: o.cost,
        recommended: o.recommended,
        link: o.link,
        imageUrl: `/img/${encodeURIComponent(o.imageKey)}?token=${token}`,
        width: o.width,
        height: o.height,
      })),
    })),
  };

  function applyAnswerUpdate(payload) {
    if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
      throw Object.assign(new Error('Answer must be an object.'), { statusCode: 400 });
    }
    const q = questionMap.get(payload.id);
    if (!q) {
      throw Object.assign(new Error(`Unknown question id "${payload.id}".`), { statusCode: 400 });
    }
    let pick = null;
    if (payload.pick !== null && payload.pick !== undefined && payload.pick !== '') {
      if (typeof payload.pick !== 'string' || !q.options.some((o) => o.id === payload.pick)) {
        throw Object.assign(
          new Error(`Invalid option "${payload.pick}" for question "${q.id}".`),
          { statusCode: 400 }
        );
      }
      pick = payload.pick;
    }
    const note = typeof payload.note === 'string' ? payload.note.slice(0, 20000) : '';
    const updated = { id: q.id, pick, note };
    answersById.set(q.id, updated);
    return updated;
  }

  const server = http.createServer(async (req, res) => {
    let urlObj;
    try {
      urlObj = new URL(req.url ?? '/', 'http://127.0.0.1');
    } catch {
      sendJson(res, 400, { error: 'Bad request' });
      return;
    }

    const headerToken = Array.isArray(req.headers['x-review-token'])
      ? req.headers['x-review-token'][0]
      : req.headers['x-review-token'];
    const candidateToken = urlObj.searchParams.get('token') ?? headerToken ?? '';

    if (!timingSafeMatch(candidateToken, token)) {
      sendJson(res, 403, { error: 'Forbidden: missing or invalid token' });
      return;
    }

    const pathname = urlObj.pathname;
    const method = req.method ?? 'GET';

    if (method === 'GET' && pathname === '/') {
      res.writeHead(200, {
        'Content-Type': 'text/html; charset=utf-8',
        'Cache-Control': 'no-store',
        'X-Content-Type-Options': 'nosniff',
        'Referrer-Policy': 'no-referrer',
        'Content-Security-Policy':
          "default-src 'none'; img-src 'self'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; connect-src 'self'; base-uri 'none'; form-action 'none'",
      });
      res.end(htmlContent);
      return;
    }

    if (method === 'GET' && pathname.startsWith('/img/')) {
      const rawKey = pathname.slice('/img/'.length);
      let key;
      try {
        key = decodeURIComponent(rawKey);
      } catch {
        sendJson(res, 400, { error: 'Bad image key' });
        return;
      }
      if (!imageMap.has(key)) {
        sendJson(res, 404, { error: 'Image not found' });
        return;
      }
      const img = imageMap.get(key);
      try {
        const data = fs.readFileSync(img.absPath);
        res.writeHead(200, {
          'Content-Type': img.mimeType,
          'Content-Length': data.length,
          'Cache-Control': 'private, max-age=3600',
          'X-Content-Type-Options': 'nosniff',
          'Referrer-Policy': 'no-referrer',
        });
        res.end(data);
      } catch (err) {
        console.error(`Failed to read image ${img.absPath}: ${err.message}`);
        sendJson(res, 500, { error: 'Failed to read image' });
      }
      return;
    }

    if (method === 'GET' && pathname === '/api/state') {
      const answers = deck.questions.map((q) => answersById.get(q.id));
      sendJson(res, 200, {
        deck: clientDeck,
        answers,
        answersFile: path.basename(answersPath),
        submitted,
      });
      return;
    }

    if (method === 'POST' && pathname === '/api/answer') {
      if (submitted) {
        sendJson(res, 409, { error: 'Review already submitted.' });
        return;
      }
      try {
        const body = await readJsonBody(req);
        const updated = applyAnswerUpdate(body);
        writeJsonAtomic(answersPath, buildAnswersDocument(deck, answersById, null));
        sendJson(res, 200, { ok: true, answer: updated });
      } catch (err) {
        sendJson(res, err.statusCode ?? 400, { error: err.message });
      }
      return;
    }

    if (method === 'POST' && pathname === '/api/submit') {
      if (submitted) {
        sendJson(res, 409, { error: 'Review already submitted.' });
        return;
      }
      try {
        const body = await readJsonBody(req);
        if (body && Array.isArray(body.answers)) {
          for (const item of body.answers) {
            applyAnswerUpdate(item);
          }
        }
        submitted = true;
        const submittedAt = new Date().toISOString().replace(/\.\d{3}Z$/, 'Z');
        const finalDoc = buildAnswersDocument(deck, answersById, submittedAt);
        writeJsonAtomic(answersPath, finalDoc);

        const responsePayload = JSON.stringify({ ok: true, result: finalDoc });
        res.writeHead(200, {
          'Content-Type': 'application/json; charset=utf-8',
          'Cache-Control': 'no-store',
          'X-Content-Type-Options': 'nosniff',
          'Connection': 'close',
        });
        res.end(responsePayload, () => {
          removeSessionFile();
          server.close(() => {
            process.stdout.write(JSON.stringify(finalDoc, null, 2) + '\n', () => {
              process.exit(0);
            });
          });
          setTimeout(() => {
            server.closeAllConnections?.();
          }, 150).unref();
        });
      } catch (err) {
        submitted = false;
        sendJson(res, err.statusCode ?? 400, { error: err.message });
      }
      return;
    }

    sendJson(res, 404, { error: 'Not found' });
  });

  server.on('error', (err) => {
    console.error(`Server error: ${err.message}`);
    process.exit(1);
  });

  server.listen(opts.port, '127.0.0.1', () => {
    const addr = server.address();
    const actualPort = typeof addr === 'object' && addr ? addr.port : opts.port;
    const url = `http://127.0.0.1:${actualPort}/?token=${token}`;

    console.error(`Pick Design review ready: ${deck.title} (${deck.questions.length} questions)`);
    if (resumedCount > 0) {
      console.error(`Resumed ${resumedCount}/${deck.questions.length} saved answers from ${answersPath}`);
    } else if (opts.fresh) {
      console.error(`Fresh session (--fresh); answers will save to ${answersPath}`);
    } else {
      console.error(`Answers save to ${answersPath}`);
    }
    console.error(`URL: ${url}`);

    if (!opts.noOpen) {
      const canUseApp =
        !opts.forceBrowser &&
        process.platform === 'darwin' &&
        APP_BUNDLE_PATH !== null;

      if (canUseApp) {
        try {
          sessionFilePath = writeSessionFile({
            id: `${process.pid}-${actualPort}`,
            pid: process.pid,
            port: actualPort,
            url,
            title: deck.title,
            deckPath: deckAbsPath,
            startedAt: new Date().toISOString(),
          });
          openNativeAppOrFallback(url, removeSessionFile);
        } catch (err) {
          console.error(`Warning: could not register app session (${err.message}); falling back to browser.`);
          removeSessionFile();
          openBrowser(url);
        }
      } else {
        openBrowser(url);
      }
    }
  });

  for (const sig of ['SIGINT', 'SIGTERM', 'SIGHUP']) {
    process.on(sig, () => {
      removeSessionFile();
      console.error(`\nReceived ${sig}, closing server (saved progress kept in ${answersPath}).`);
      server.close(() => process.exit(sig === 'SIGINT' ? 130 : 143));
      server.closeAllConnections?.();
    });
  }
}

main();

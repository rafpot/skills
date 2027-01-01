#!/usr/bin/env node
import { freshAnswer, reviewOrder, routes, validateReview } from './model.mjs';
import { frameSnapshot, linkRound, sameFrames } from './rounds.mjs';
import { pngInfo, pngResponse } from './apng.mjs';
import { appSupport, ensureApp } from './app/install.mjs';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const HTML_PATH = path.join(__dirname, 'review.html');
const SESSIONS_DIR = process.env.PICK_DESIGN_SESSIONS_DIR || path.join(appSupport, 'sessions');

const MIME_TYPES = {
  '.png': 'image/png',
  '.apng': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.svg': 'image/svg+xml',
  '.avif': 'image/avif',
};

const MAX_BODY_BYTES = 8 * 1024 * 1024;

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

function digest(bytes) {
  return crypto.createHash('sha256').update(bytes).digest('hex');
}

function loadAndValidateDeck(deckPathArg, source = false) {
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
  const files = new Map();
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
    if (q.section !== undefined && typeof q.section !== 'string') {
      throw new Error(`${qCtx} ("${q.id}"): "section" must be a string.`);
    }
    if (!Array.isArray(q.options) || !q.options.length) {
      throw new Error(qCtx + ' needs at least one drawn frame.');
    }
    if (
      q.previousFeedback !== undefined &&
      (!Array.isArray(q.previousFeedback) || !q.previousFeedback.every((s) => typeof s === 'string'))
    ) {
      throw new Error(qCtx + ' previousFeedback must be an array of strings.');
    }
    if (q.changed !== undefined && typeof q.changed !== 'boolean')
      throw new Error('Invalid changed flag on ' + q.id);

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
      function image(frame, where) {
        if (!frame || typeof frame.image !== 'string' || !frame.image.trim()) {
          throw new Error(`${where} ("${opt.id}") must have a non-empty string "image".`);
        }

        const resolvedImg = path.isAbsolute(frame.image)
          ? path.resolve(frame.image)
          : path.resolve(deckDir, frame.image);

        let stat;
        try {
          stat = fs.statSync(resolvedImg);
        } catch {
          throw new Error(
            `Image file not found for ${q.id}/${opt.id}: "${frame.image}" (resolved to ${resolvedImg})`
          );
        }
        if (!stat.isFile()) {
          throw new Error(`Image path is not a file for ${q.id}/${opt.id}: ${resolvedImg}`);
        }

        const ext = path.extname(resolvedImg).toLowerCase();
        const mimeType = MIME_TYPES[ext] ?? 'application/octet-stream';
        const imageKey = `img_${imageCounter++}${ext || ''}`;
        if (!files.has(resolvedImg)) {
          const bytes = fs.readFileSync(resolvedImg);
          const dims = mimeType === 'image/png' ? pngInfo(bytes) : null;
          files.set(resolvedImg, { absPath: resolvedImg, mimeType, hash: digest(bytes), dims, mtimeMs: stat.mtimeMs });
        }
        const file = files.get(resolvedImg);
        const { hash, dims } = file;
        imageMap.set(imageKey, file);

        const scale = frame.scale ?? 1;
        if (!Number.isFinite(scale) || scale <= 0)
          throw new Error(where + ' needs a positive numeric scale.');
        return {
          imageKey,
          frameId: scale + ':' + hash,
          scale,
          width: dims ? dims.width / scale : null,
          height: dims ? dims.height / scale : null,
        };
      }
      for (const key of ['artboardId', 'rationale']) {
        if (opt[key] !== undefined && typeof opt[key] !== 'string') throw new Error(oCtx + ' invalid ' + key);
      }
      const link = validateLink(opt.link, `${qCtx}.options[${oi}] ("${opt.id}")`);

      return {
        id: opt.id,
        label: opt.label,
        cost: opt.cost ?? '',
        recommended: Boolean(opt.recommended),
        link,
        ...image(opt, oCtx),
        artboardId: opt.artboardId,
        rationale: opt.rationale ?? '',
        previous: source || opt.previous === undefined ? null : image(opt.previous, oCtx + '.previous'),
      };
    });

    return {
      id: q.id,
      title: q.title,
      context: q.context ?? '',
      options,
      section: q.section?.trim() ?? '',
      branches: q.branches,
      changed: !!q.changed || (raw.previousRound === undefined && options.some((o) => o.previous)),
      previousFeedback: q.previousFeedback ?? [],
    };
  });
  const baseName = path.basename(deckAbsPath).replace(/\.json$/i, '');
  const answersPath = path.join(deckDir, `${baseName}.answers.json`);

  const loaded = {
    deckAbsPath,
    answersPath,
    deck: {
      title: raw.title,
      from: raw.from ?? '',
      questions,
    },
    imageMap,
  };
  if (!source && raw.previousRound !== undefined) {
    if (typeof raw.previousRound !== 'string' || !raw.previousRound.trim())
      throw new Error('previousRound must be the previous deck filename.');
    try {
      const previous = loadAndValidateDeck(path.resolve(deckDir, raw.previousRound), true);
      loaded.seeds = linkRound(loaded, previous);
    } catch (err) {
      throw new Error('Cannot link previousRound: ' + err.message);
    }
  }
  // Legacy section headings copy question fields, including the linked decision.
  return { ...loaded, graph: routes(questions) };
}

function loadSavedAnswers(answersPath, deck, graph) {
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
    throw new Error('Cannot safely resume saved answers. Use a new deck name or --fresh. ' + err.message);
  }

  if (parsed?.frames && !sameFrames(parsed.frames, deck.questions))
    throw new Error('Frames changed since this review was saved. Use a new deck name or --fresh.');

  if (parsed?.review) {
    try {
      const saved = validateReview(parsed, graph);
      return {
        answersById: new Map(saved.answers.map((a) => [a.id, a])),
        resumedCount: saved.answers.filter((a) => a.seen).length,
        review: saved.review,
      };
    } catch (err) {
      throw new Error('Cannot safely resume this deck. Use a new deck name or --fresh. ' + err.message);
    }
  }
  const questionMap = graph.byId;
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

function buildAnswersDocument({ deck, history }, answersById, submittedAt, review) {
  return {
    deck: deck.title,
    submittedAt: submittedAt?.replace(/\.\d{3}Z$/, 'Z') ?? null,
    answers: deck.questions.map((q) => answersById.get(q.id)),
    review,
    frames: frameSnapshot(deck.questions),
    history,
  };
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

function openNativeAppOrFallback(bundle, url, onFallback) {
  const child = spawn('open', ['-a', bundle], { stdio: ['ignore', 'ignore', 'pipe'] });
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
      console.error(
        `Warning: Pick Design.app failed to start (exit ${code}${detail}); falling back to browser.`
      );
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

  const { deck, graph, deckAbsPath, answersPath, imageMap } = loaded;
  const htmlContent = fs
    .readFileSync(HTML_PATH, 'utf8')
    .replace(/<!-- include (review.css|model.mjs|playback.mjs|viewer.mjs) -->/g, (_, file) =>
      fs.readFileSync(path.join(__dirname, file), 'utf8')
    );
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

  const questionMap = graph.byId;
  let review;
  let answersById;
  let resumedCount = 0;

  // The current round owns its progress, including deliberate undo and untouched
  // pending answers. Seed once, never merge the previous submission over a save.
  if (loaded.seeds && (opts.fresh || !fs.existsSync(answersPath))) {
    answersById = loaded.seeds;
    const fullFlow = [...answersById.values()].every((a) => a.carried);
    review = { currentId: reviewOrder(graph, answersById, fullFlow)[0], feedback: [], fullFlow };
  } else if (opts.fresh) {
    answersById = new Map(deck.questions.map((q) => [q.id, { id: q.id, pick: null, note: '' }]));
  } else {
    let res;
    try {
      res = loadSavedAnswers(answersPath, deck, graph);
    } catch (err) {
      console.error('Error: ' + err.message);
      process.exit(1);
    }
    review = res.review;
    answersById = res.answersById;
    resumedCount = res.resumedCount;
  }

  let submitted = false;

  function publicFrame({ imageKey, ...frame }) {
    const imageUrl = '/img/' + encodeURIComponent(imageKey) + '?token=' + token;
    const animationUrl = imageMap.get(imageKey).dims?.animation ? imageUrl + '&play=1' : undefined;
    return { ...frame, imageUrl, animationUrl };
  }
  const clientDeck = {
    ...deck,
    questions: deck.questions.map((q) => ({
      ...q,
      options: q.options.map((o) => ({ ...publicFrame(o), previous: o.previous && publicFrame(o.previous) })),
    })),
  };

  // Each launch uses a fresh port. Keep device layout
  // settings outside the deck and the agent's model preferences.
  const configRoot =
    process.platform === 'darwin'
      ? appSupport
      : path.join(
          process.env.APPDATA || process.env.XDG_CONFIG_HOME || path.join(os.homedir(), '.config'),
          'PickDesign'
        );
  const layoutPath = path.join(process.env.PICK_DESIGN_SETTINGS_DIR || configRoot, 'layout.json');
  function loadLayout() {
    try {
      return JSON.parse(fs.readFileSync(layoutPath, 'utf8'));
    } catch {
      return {};
    }
  }
  function saveSnapshot(body, final) {
    const saved = validateReview(body, graph, final);
    const next = new Map(saved.answers.map((a) => [a.id, a]));
    const doc = buildAnswersDocument(loaded, next, final ? new Date().toISOString() : null, saved.review);
    writeJsonAtomic(answersPath, doc);
    answersById = next;
    review = saved.review;
    return doc;
  }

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
        throw Object.assign(new Error(`Invalid option "${payload.pick}" for question "${q.id}".`), {
          statusCode: 400,
        });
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
        let data = fs.readFileSync(img.absPath);
        if (digest(data) !== img.hash) return sendJson(res, 409, { error: 'Image changed during review.' });
        const motion = img.dims?.animation && urlObj.searchParams.has('play');
        if (img.dims?.animation) data = pngResponse(data, img.dims, motion);
        res.writeHead(200, {
          'Content-Type': motion ? 'application/octet-stream' : img.mimeType,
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
      // Native clients consume the same legacy branch order and answer upgrades.
      const native = urlObj.searchParams.has('native');
      const byId = new Map(clientDeck.questions.map(q => [q.id, q]));
      const questions = native ? graph.order.map(id => ({
        ...byId.get(id), section: graph.byId.get(id).section,
      })) : clientDeck.questions;
      const answers = questions.map(q => native && !review
        ? freshAnswer(q, answersById.get(q.id)) : answersById.get(q.id));
      sendJson(res, 200, {
        deck: { ...clientDeck, questions },
        review,
        layout: loadLayout(),
        answers,
        answersFile: path.basename(answersPath),
        submitted,
      });
      return;
    }

    if (method === 'POST' && (pathname === '/api/progress' || pathname === '/api/layout')) {
      try {
        const body = await readJsonBody(req);
        if (submitted) return sendJson(res, 409, { error: 'Review already submitted.' });
        if (pathname === '/api/layout') {
          const { sidebar, layout, sync, autoplay, looping } = body;
          if (
            typeof sidebar !== 'boolean' ||
            typeof sync !== 'boolean' ||
            (autoplay !== undefined && typeof autoplay !== 'boolean') ||
            (looping !== undefined && typeof looping !== 'boolean') ||
            !['auto', 'focus', 'split', 'grid'].includes(layout)
          )
            throw new Error('Invalid layout.');
          fs.mkdirSync(path.dirname(layoutPath), { recursive: true, mode: 0o700 });
          writeJsonAtomic(layoutPath, { sidebar, layout, sync, autoplay, looping });
        } else {
          saveSnapshot(body, false);
        }
        sendJson(res, 200, { ok: true });
      } catch (err) {
        sendJson(res, err.statusCode ?? 400, { error: err.message });
      }
      return;
    }

    if (method === 'POST' && pathname === '/api/answer') {
      if (submitted) {
        sendJson(res, 409, { error: 'Review already submitted.' });
        return;
      }
      try {
        const body = await readJsonBody(req);
        if (submitted || review) return sendJson(res, 409, { error: 'Use the current review page.' });
        const updated = applyAnswerUpdate(body);
        writeJsonAtomic(answersPath, buildAnswersDocument(loaded, answersById, null));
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
        if (submitted) return sendJson(res, 409, { error: 'Review already submitted.' });
        let finalDoc;
        if (body?.review || review) {
          finalDoc = saveSnapshot(body, true);
        } else {
          if (Array.isArray(body?.answers)) for (const item of body.answers) applyAnswerUpdate(item);
          finalDoc = buildAnswersDocument(loaded, answersById, new Date().toISOString());
          writeJsonAtomic(answersPath, finalDoc);
        }
        submitted = true;

        const responsePayload = JSON.stringify({ ok: true, result: finalDoc });
        res.writeHead(200, {
          'Content-Type': 'application/json; charset=utf-8',
          'Cache-Control': 'no-store',
          'X-Content-Type-Options': 'nosniff',
          Connection: 'close',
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
    // Finish any first-run download before advertising a responsive server.
    // Other formats keep the browser's vector and animation support.
    const native = !opts.noOpen && !opts.forceBrowser && process.platform === 'darwin' &&
      [...imageMap.values()].every(img => ['image/png', 'image/jpeg'].includes(img.mimeType));
    const app = native ? ensureApp() : null;
    if (app?.reason) console.error(`Using the browser for this review. ${app.reason}`);
    const addr = server.address();
    const actualPort = typeof addr === 'object' && addr ? addr.port : opts.port;
    const url = `http://127.0.0.1:${actualPort}/?token=${token}`;

    console.error(`Pick Design review ready: ${deck.title} (${deck.questions.length} screens)`);
    if (resumedCount > 0) {
      console.error(`Resumed ${resumedCount}/${deck.questions.length} saved answers from ${answersPath}`);
    } else if (opts.fresh) {
      console.error(`Fresh session (--fresh); answers will save to ${answersPath}`);
    } else {
      console.error(`Answers save to ${answersPath}`);
    }
    console.error(`URL: ${url}`);

    if (!opts.noOpen) {
      if (app?.bundle) {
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
          openNativeAppOrFallback(app.bundle, url, removeSessionFile);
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

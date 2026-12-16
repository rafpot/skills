// One local session per invocation. Only prefs.mjs owns the preference file and its lock.
import { createServer } from 'node:http';
import { readFileSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { isDeepStrictEqual } from 'node:util';
import { catalog, sameModel, sameTarget, targetProblem } from './options.mjs';

const token = () => randomBytes(24).toString('hex');
const assets = new Map([
  ['/', ['setup.html', 'text/html']],
  ['/setup.css', ['setup.css', 'text/css']],
  ['/app.mjs', ['app.mjs', 'text/javascript']],
  ['/choices.mjs', ['choices.mjs', 'text/javascript']],
  ['/options.mjs', ['options.mjs', 'text/javascript']],
]);

function launch(url) {
  const [cmd, ...args] = process.platform === 'darwin' ? ['open', url]
    : process.platform === 'win32' ? ['rundll32.exe', 'url.dll,FileProtocolHandler', url] : ['xdg-open', url];
  const opener = spawn(cmd, args, { stdio: 'ignore', detached: true });
  const warn = () => console.error('Open the local link above in your browser.');
  opener.on('error', warn);
  opener.on('exit', code => { if (code) warn(); });
  opener.unref();
}

async function body(req) {
  if (req.headers['content-type'] !== 'application/json') throw new Error('Expected JSON.');
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    if ((size += chunk.length) > 65536) throw new Error('Settings are too large.');
    chunks.push(chunk);
  }
  return JSON.parse(Buffer.concat(chunks).toString());
}

function validate(changes, keys, models, saved) {
  if (!changes || typeof changes !== 'object' || Array.isArray(changes)) throw new Error('Invalid settings.');
  const custom = [];
  for (const [key, value] of Object.entries(changes)) {
    if (!keys.includes(key)) throw new Error('Setting outside this session.');
    if (key === 'queueMode' || typeof value === 'number') continue; // prefs.mjs validates counts and key shapes
    const list = [value].flat();
    for (const [i, t] of list.entries()) {
      if (t && list.slice(0, i).some(other => sameTarget(other, t))) throw new Error('Remove duplicate entries.');
      if (t && [saved[key]].flat().some(old => isDeepStrictEqual(old, t))) continue;
      const problem = targetProblem(t, models);
      if (problem) throw new Error(problem);
      if (!models.some(m => sameModel(m, t))) custom.push(t);
    }
  }
  return custom;
}

export async function openEditor(args, allKeys, read) {
  let noOpen = false, input;
  const keys = [];
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (arg === '--no-open') noOpen = true;
    else if (arg === '--catalog' && args[i + 1]) {
      const source = args[++i];
      input = JSON.parse(readFileSync(source === '-' ? 0 : source, 'utf8'));
    } else if (allKeys.includes(arg) && !keys.includes(arg)) keys.push(arg);
    else throw new Error('Unexpected or repeated editor argument: ' + arg);
  }
  if (!keys.length) keys.push(...allKeys);
  const models = catalog(input);
  let machine;
  if (keys.includes('queueMode')) {
    // A standalone editor can still change the mode without Build Tickets installed.
    const policy = await import('../build-tickets/queue-policy.mjs').catch(() => null);
    machine = policy?.machineProfile();
  }
  const secret = token();
  let origin, finished = false, session = read(keys), revision, timer, closing, connection;
  function finish(result) {
    finished = true;
    clearTimeout(closing);
    clearTimeout(timer);
    connection?.end(JSON.stringify(result));
    console.log(JSON.stringify(result));
    server.close();
    server.closeIdleConnections?.();
  }
  function extend() {
    clearTimeout(timer);
    timer = setTimeout(() => finish({ status: 'expired' }), 2 * 60 * 60 * 1000);
  }
  const server = createServer(async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Content-Security-Policy', "default-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'");
    const send = (status, data) => {
      res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify(data));
    };
    try {
      if ('http://' + req.headers.host !== origin || (req.headers.origin && req.headers.origin !== origin))
        return send(403, { error: 'Local session only.' });
      if (req.url === '/favicon.ico') return res.writeHead(204).end();
      if (req.method === 'GET' && assets.has(req.url)) {
        const [name, type] = assets.get(req.url);
        const bytes = readFileSync(new URL(name, import.meta.url));
        res.writeHead(200, { 'Content-Type': type + '; charset=utf-8' });
        return res.end(bytes);
      }
      if (req.headers['x-rafpot-session'] !== secret) return send(403, { error: 'Reopen the original preferences link.' });
      if (finished) return send(410, { error: 'Session closed.' });
      extend();
      if (req.method === 'GET' && req.url === '/settings') {
        // Reloading discards the draft and gets a new baseline. An older tab cannot submit against it.
        clearTimeout(closing);
        session = read(keys);
        revision = token();
        connection?.end('{"status":"replaced"}');
        const { values, invalid } = session;
        return send(200, { keys, values, invalid, models, machine, live: input !== undefined, revision });
      }
      if (req.method !== 'POST' || !['/save', '/cancel', '/watch'].includes(req.url)) return send(404, { error: 'No such action.' });
      const payload = await body(req);
      if (finished || !revision || payload.revision !== revision) return send(409, { error: 'Session changed. Reload to continue.' });
      let result = { status: 'cancelled' };
      if (req.url === '/watch') {
        // The browser cancels this request on tab close, even when unload handlers never run.
        clearTimeout(closing);
        connection?.end('{"status":"replaced"}');
        connection = res;
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.write(' ');
        const heartbeat = setInterval(() => res.write(' '), 25000);
        res.once('close', () => {
          clearInterval(heartbeat);
          if (connection !== res) return;
          connection = null;
          // Allow a reload to attach with a fresh revision.
          if (!finished && revision === payload.revision) closing = setTimeout(() => finish(result), 4000);
        });
        return;
      }
      if (req.url === '/save') {
        const { changes } = payload;
        const custom = validate(changes, keys, models, session.values);
        const saved = Object.keys(changes);
        if (saved.length) session.commit(changes);
        result = { status: 'saved', saved, custom };
      }
      send(200, result);
      finish(result);
    } catch (err) {
      send(err.exitCode === 2 ? 409 : 400, { error: err.message });
    }
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  origin = 'http://127.0.0.1:' + server.address().port;
  const url = origin + '/#' + secret;
  console.error('Rafpot Preferences • ' + url);
  extend();
  if (!noOpen) launch(url);
}

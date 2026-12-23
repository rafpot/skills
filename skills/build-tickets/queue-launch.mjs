// A macOS session can end all its descendants, even in separate process groups.
// Hand off one fork through the user's login session, then remove the launcher.
// Only the launcher arguments go in the private, temporary service definition.
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createServer, createConnection } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const helper = fileURLToPath(import.meta.url);
const ctl = args => execFileSync('/bin/launchctl', args, { stdio: 'ignore', timeout: 5000 });
const domain = 'gui/' + process.getuid();

function remove(label) {
  try { ctl(['bootout', domain + '/' + label]); } catch {}
}

// launchctl submit throttles the entire process tree, even after the launcher
// exits. Give the runner normal app priority. The queue still limits concurrency.
function bootstrap(dir, label, socket) {
  const plist = join(dir, 'launcher.plist');
  writeFileSync(plist, JSON.stringify({
    Label: label, RunAtLoad: true, ProcessType: 'Interactive',
    ProgramArguments: [process.execPath, helper, 'launch', socket, label],
  }), { mode: 0o600 });
  execFileSync('/usr/bin/plutil', ['-convert', 'xml1', plist], { stdio: 'ignore', timeout: 2000 });
  ctl(['bootstrap', domain, plist]);
}

export async function handoff(data) {
  const dir = mkdtempSync(join(tmpdir(), 'rq-')); // private to this user
  const socket = join(dir, 'request');
  const label = 'local.rafpot.check.' + data.id;
  const server = createServer();
  let submitted = false, sent = false, peer, timer;
  try {
    await new Promise((resolve, reject) => {
      timer = setTimeout(() => reject(new Error('check launcher timed out')), 10_000);
      server.once('error', reject);
      server.on('connection', client => {
        if (sent) return client.destroy();
        sent = true;
        peer = client;
        server.close();
        let response = '';
        peer.on('error', reject);
        peer.on('data', part => { response += part; });
        peer.on('end', () => response === data.id ? resolve() : reject(new Error('no acknowledgement')));
        peer.end(JSON.stringify({ data, cwd: process.cwd(), env: process.env }));
      });
      server.listen(socket, () => {
        try {
          bootstrap(dir, label, socket);
          submitted = true;
        } catch (err) { reject(err); }
      });
    });
    return true;
  } catch (err) {
    // Once a request was sent, another fork could duplicate a real command.
    if (sent) throw new Error('Check ' + data.id + ' may have started. Inspect jobs --run ' + data.run, { cause: err });
    console.error('[queue] Login session unavailable. Keep this terminal open until wait finishes.');
    return false;
  } finally {
    clearTimeout(timer);
    peer?.destroy();
    server.close();
    if (submitted) remove(label);
    rmSync(dir, { recursive: true, force: true });
  }
}

if (process.argv[1] === helper && process.argv[2] === 'launch') {
  const [, , , socket, label] = process.argv;
  if (!/^local\.rafpot\.check\.[a-f0-9]{24}$/.test(label)) throw new Error('Invalid launcher label');
  const client = createConnection({ path: socket, allowHalfOpen: true });
  client.setTimeout(10_000, () => client.destroy());
  // The submitter normally removes us. Also clean up if it disappears
  // before acknowledging the handoff.
  client.on('error', () => client.destroy());
  client.once('close', () => remove(label));
  client.setEncoding('utf8');
  let payload = '';
  client.on('data', part => { payload += part; });
  client.on('end', async () => {
    try {
      const { data, cwd, env } = JSON.parse(payload);
      if (label !== 'local.rafpot.check.' + data.id) throw new Error('Unexpected check ID');
      process.chdir(cwd);
      process.env = env;
      const { startRunner } = await import('./queue-jobs.mjs');
      await startRunner({ ...data, launch: 'macos-interactive' });
      client.end(data.id);
    } catch {
      client.end('failed');
    }
  });
}

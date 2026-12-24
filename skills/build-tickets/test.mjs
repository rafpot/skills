#!/usr/bin/env node
// Tests for the local queue and verification batches. Zero dependencies: node test.mjs
import assert from 'node:assert/strict';
import { createServer } from 'node:net';
import { once } from 'node:events';
import { nextHeavy, canPair, nextLight, classify } from './queue-policy.mjs';
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import { statSync, existsSync, mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const script = join(dirname(fileURLToPath(import.meta.url)), 'queue.mjs');
const baseEnv = (dir, extra = {}) => ({
  ...process.env,
  RAFPOT_QUEUE_DIR: dir,
  RAFPOT_PREFS_DIR: dir,
  RAFPOT_QUEUE_POLL_MS: '30',
  RAFPOT_QUEUE_NO_CAFFEINATE: '1',
  RAFPOT_QUEUE_LOAD: '1.0',
  RAFPOT_QUEUE_MEM_PRESSURE: 'normal',
  ...extra,
});

function runSync(dir, args, extraEnv = {}, cwd = dir) {
  try {
    const stdout = execFileSync(process.execPath, [script, ...args], {
      env: baseEnv(dir, extraEnv), cwd,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    return { code: 0, stdout, stderr: '' };
  } catch (e) {
    return { code: e.status, stdout: e.stdout?.toString() ?? '', stderr: e.stderr?.toString() ?? '' };
  }
}

function runAsync(dir, args, extraEnv = {}, cwd = dir) {
  return new Promise((resolve) => {
    const p = spawn(process.execPath, [script, ...args], {
      env: baseEnv(dir, extraEnv),
      stdio: ['ignore', 'pipe', 'pipe'],
      cwd, timeout: 8000,
    });
    let stdout = '';
    let stderr = '';
    p.stdout.on('data', (d) => { stdout += d; });
    p.stderr.on('data', (d) => { stderr += d; });
    p.on('exit', (code) => resolve({ code, stdout, stderr }));
  });
}

// Helper command that records start/end timestamps to a shared log file and sleeps `ms`.
const timedJob = (logFile, tag, ms) => [
  process.execPath, '-e',
  `const fs=require('fs'); const s=Date.now(); setTimeout(()=>{ const e=Date.now(); fs.appendFileSync(${JSON.stringify(logFile)}, JSON.stringify({tag:${JSON.stringify(tag)},s,e})+'\\n'); }, ${ms});`,
];

const parseEvents = (logFile) =>
  readFileSync(logFile, 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l));

const fresh = () => mkdtempSync(join(tmpdir(), 'rafpot-queue-test-'));
const strong = { RAFPOT_QUEUE_CPUS: '18', RAFPOT_QUEUE_MEM_GB: '128', RAFPOT_QUEUE_CPU_SPARE: '0.8' };
let passed = 0;
async function test(name, fn) {
  const dir = fresh();
  try {
    await fn(dir);
    passed++;
    console.log('ok  ', name);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}


// These stand-ins live in the consuming package. CI does not install a linter.
function lintFixture(dir) {
  function dependency(name, source) {
    const path = join(dir, 'node_modules', name);
    mkdirSync(path, { recursive: true });
    writeFileSync(join(path, 'index.js'), source);
  }
  dependency('typescript-eslint', `
    exports.configs = { disableTypeChecked: {
      languageOptions: { parserOptions: { projectService: false, project: false } },
      rules: { 'typed-only': 'off' },
    } };
  `);
  dependency('eslint', `
    const assert = require('node:assert/strict');
    exports.ESLint = class {
      static configType = 'flat';
      constructor(options) { this.options = options; }
      calculateConfigForFile(file) {
        if (file === 'ignored.ts') return undefined;
        if (file === 'plain.js') return {};
        if (file === 'custom.ts') return { languageOptions: { parserOptions: { project: true } } };
        return this.options.overrideConfig?.[0] ?? { languageOptions: { parserOptions: { projectService: true } } };
      }
      lintFiles(files) {
        const opts = this.options;
        assert.deepEqual(opts.overrideConfig, [require('typescript-eslint').configs.disableTypeChecked]);
        assert.equal(opts.fix, false);
        assert.equal(opts.cache, false);
        assert.equal(opts.globInputPaths, false);
        if (files.includes('plugin.ts')) throw Error('Plugin requires type information');
        return files.map(file => ({ file, errorCount: Number(file === 'error.ts') }));
      }
      loadFormatter() { return { format: results => results.map(r => r.file).join('|') }; }
    };
  `);
  for (const file of ['[id] view.ts', 'plain.js', 'error.ts', 'ignored.ts', 'custom.ts', 'plugin.ts'])
    writeFileSync(join(dir, file), '');
}

const lint = (dir, action, ...files) => spawnSync(process.execPath,
  [join(dirname(script), 'lint.mjs'), action, '--', ...files],
  { cwd: dir, env: { ...process.env, ESLINT_USE_FLAT_CONFIG: 'true' }, encoding: 'utf8' });

await test('lint planning keeps deep lint mandatory and quick lint checks literal project files', dir => {
  lintFixture(dir);
  const files = ['[id] view.ts', 'plain.js'];
  const plan = lint(dir, 'plan', ...files);
  assert.deepEqual(JSON.parse(plan.stdout), { mode: 'two-stage', deep: 'required' });
  const result = lint(dir, 'quick', ...files);
  assert.equal(result.status, 0, result.stderr);
  assert.ok(result.stdout.includes(files.join('|')));
  assert.match(result.stdout, /Full project lint still required/);
  const failure = lint(dir, 'quick', 'error.ts');
  assert.equal(failure.status, 1);
  assert.match(failure.stdout, /error\.ts/);
});

await test('unsupported lint falls back to normal and never silently passes or launches a full scan', dir => {
  writeFileSync(join(dir, 'error.ts'), '');
  const mode = (...files) => JSON.parse(lint(dir, 'plan', ...files).stdout).mode;
  assert.equal(mode('error.ts'), 'normal');
  lintFixture(dir);
  for (const files of [['plain.js'], ['custom.ts'], ['error.ts', 'ignored.ts'], ['.'], ['*.ts']]) {
    assert.equal(mode(...files), 'normal');
    assert.equal(lint(dir, 'quick', ...files).status, 2);
  }
  assert.equal(lint(dir, 'quick').status, 2);
  const plugin = lint(dir, 'quick', 'plugin.ts');
  assert.equal(plugin.status, 2);
  assert.match(plugin.stderr, /Run normal project lint/);
});

await test('project rotation works with one slot and a blocked job can be passed only once', () => {
  const job = (project, workspace) => ({ lane: 'heavy', project, workspace, isolated: true, policy: 2 });
  const a = job('A','1'), b = job('B','2'), c = job('C','3');
  assert.equal(nextHeavy([a,b,c], [], ['A']).job,b);
  assert.equal(nextHeavy([a,b,c], [], ['A','B']).job,c);
  const block = job('A','1');
  const turn = nextHeavy([block,b,c],[a]);
  assert.equal(turn.job, b);
  assert.equal(turn.skipped, block);
  turn.skipped.nextTurn = true;
  assert.equal(nextHeavy([block,c],[a]).job,block);
  assert.equal(nextHeavy([a,b,c],[job('D','1'), job('E','2')]).job,c);

});

await test('reserve quick work, bound overtaking and learn durations without upgrading heavy commands', () => {
  const plain = { lane:'light' }, fast = { lane:'light', quick:true };
  assert.equal(nextLight([plain,fast],[],[],true).job,fast);
  assert.equal(nextLight([{...plain,passes:3},fast],[],[],true).job.quick,undefined);
  assert.equal(nextLight([plain,fast],[],[],false).job,plain);
  assert.equal(nextLight([{...plain,passes:3},fast],[plain],[],true).job,fast);
  assert.equal(nextLight([plain,{...fast,policy:2}],[],[],true).job,plain);
  assert.equal(classify('light',true,[91_000,92_000,1,2,3,31_000]).lane,'light');
  assert.equal(classify('light',true,[31_000]).quick,false);
  assert.equal(classify('light',true,[91_000,100_000]).lane,'heavy');
  assert.deepEqual(classify('light',true,[91_000,100_000,10,10,10]), {lane:'light',quick:true});
  assert.deepEqual(classify('heavy',true,[1,1,1]),{lane:'heavy',quick:false});
});

function fixture(dir) {
  const root = workspace(dir,'src');
  const git = (...args) => execFileSync('git',args,{cwd:root,stdio:'pipe'});
  const file = join(root,'code');
  writeFileSync(file,'initial');
  git('add','code');
  git('-c','user.name=Builder','-c','user.email=builder@example.org','commit','-qm','start');
  const env = baseEnv(dir, strong);
  const call = (...args) => execFileSync(process.execPath,[script,...args],{cwd:root,env,encoding:'utf8',timeout:8000}).trim();
  const submit = (code,lane='heavy') => call('submit',lane,'--ticket','14','--kind','unit','--run','r',
    '--label','private note','--',process.execPath,'-e',code);
  const state = () => JSON.parse(readFileSync(join(dir,'state.json')));
  const job = id => JSON.parse(readFileSync(join(dir,'jobs',id+'.json')));
  const wait = id => runSync(dir,['wait',id],strong,root);
  return {root, file, env, call, submit, state, job, wait};
}

async function until(test) {
  for (let i=0;i<200;i++) {
    if (test()) return;
    await new Promise(resolve => setTimeout(resolve,25));
  }
  assert.fail('condition did not become true');
}

await test('detached checks survive client exit and reconnect by ID, without replay or credential storage', async d => {
  const {file,env,call,submit,job,wait} = fixture(d);
  writeFileSync(file,'uncommitted test');
  const onceLog = join(d,'executions');
  const id = submit('require("fs").appendFileSync('+JSON.stringify(onceLog)+',"x");setTimeout(()=>console.log("proof"),600)','quick');
  assert.match(id,/^[0-9a-f]{24}$/);
  const client = spawn(process.execPath,[script,'wait',id],{env});
  const ended = once(client,'close');
  client.kill('SIGTERM');
  await ended;
  assert.match(wait(id).stdout,/proof/);
  assert.equal(wait(id).code,0);
  assert.equal(readFileSync(onceLog,'utf8'),'x');
  assert.equal(job(id).status,'passed');
  assert.equal(job(id).ticket,'14');
  assert.equal(JSON.parse(call('jobs','--run','r'))[0].id,id);
  assert.ok(!readFileSync(join(d,'history.jsonl'),'utf8').match(/private note|proof|appendFileSync/));
  assert.ok(!JSON.stringify(job(id)).includes('appendFileSync'));
  assert.equal(statSync(join(d,'jobs',id+'.log')).mode & 0o077,0);
  writeFileSync(file, 'another edit after completion');
  assert.equal(wait(id).code, 125);
  assert.equal(job(id).status, 'passed', 'original result stays available for that revision');
  const failed = submit('process.exit(23)');
  assert.equal(wait(failed).code,23);
  assert.equal(job(failed).status,'failed');
  assert.notEqual(runSync(d,['wait','../other']).code,0);
});

if (process.platform === 'darwin' && spawnSync('/bin/launchctl', ['print', 'gui/' + process.getuid()],
    {stdio:'ignore'}).status === 0) {
  await test('Mac checks keep normal priority after the temporary launcher exits', async d => {
    const {submit, job, wait} = fixture(d);
    const id = submit('setTimeout(() => {}, 1200)', 'quick');
    const service = 'gui/' + process.getuid() + '/local.rafpot.check.' + id;
    await until(() => job(id).childPid);
    const {pid, childPid, launch} = job(id);
    assert.equal(launch, 'macos-interactive');
    assert.notEqual(spawnSync('/bin/launchctl', ['print', service], {stdio:'ignore'}).status, 0);
    for (const processId of [pid, childPid]) {
      const priority = Number(execFileSync('/bin/ps', ['-o', 'pri=', '-p', String(processId)]));
      assert.ok(priority > 20, 'background priority ' + priority);
    }
    assert.equal(wait(id).code, 0);
    assert.equal(parseEvents(join(d, 'history.jsonl'))[0].launch, launch);
  });
}

await test('a check waiting when the submitting session ends survives and runs once', async d => {
  if (process.platform === 'win32') return;
  const { root, env, call, job, wait } = fixture(d);
  const file = join(d, 'state.json');
  const block = { id: 'busy', pid: process.pid, lane: 'heavy', startedAt: Date.now() };
  writeFileSync(file, JSON.stringify({active: [block], waiting: []}));
  const onceLog = join(d, 'completed');
  const command = 'require("fs").appendFileSync(' + JSON.stringify(onceLog) + ', process.env.PROBE)';
  const client = spawn(process.execPath, ['-e', `
    const {execFileSync} = require("node:child_process");
    const script = process.argv[1];
    const id = execFileSync(process.execPath, [script, "submit", "heavy", "--run", "r",
      "--ticket", "14", "--kind", "unit", "--", process.execPath, "-e", process.argv[2]], {encoding:"utf8"}).trim();
    execFileSync(process.execPath, [script, "wait", id]);
  `, script, command], { cwd: root, env: {...env, PROBE:'once'}, detached:true, timeout:8000 });
  const closed = once(client,'close');
  let id;
  try {
    await until(() => {
      id = JSON.parse(readFileSync(file)).waiting[0]?.id;
      return id && job(id).status === 'waiting';
    });
    await new Promise(resolve => setTimeout(resolve, 120));
  } finally { process.kill(-client.pid, 'SIGKILL'); await closed; }
  const state = JSON.parse(call('status'));
  assert.equal(state.waiting[0]?.id, id);
  writeFileSync(file, JSON.stringify({ ...state, active: [] }));
  assert.equal(wait(id).code, 0);
  assert.equal(readFileSync(onceLog, 'utf8'), 'once');
  assert.equal(job(id).status, 'passed');
});

await test('cancel only queued work and refuse stale edits before execution or after a test begins', async d => {
  const {file,call,submit,job,wait} = fixture(d);
  writeFileSync(file,'test A');
  const first = submit('setTimeout(()=>{},1500)');
  await until(()=>job(first).childPid);
  const stale = submit('console.log("do not launch")');
  const cancel = submit('process.exit(99)');
  call('cancel',cancel);
  assert.equal(wait(cancel).code,125);
  assert.equal(job(cancel).status,'cancelled');
  writeFileSync(file,'test B');
  assert.equal(wait(first).code,125);
  assert.equal(job(first).status,'stale');
  const r = wait(stale);
  assert.doesNotMatch(r.stdout,/do not launch/);
  assert.equal(job(stale).status,'stale');
});

await test('final checks validate the full set and clean checkout before launching, then collect every result', d => {
  const { root, env, file, call, job } = fixture(d);
  const run = rows => spawnSync(process.execPath, [script,'final','--run','r','--ticket','#14'],
    { cwd: root, env, encoding: 'utf8', input: JSON.stringify(rows), timeout: 20000 });
  const first = ['heavy','--kind','server','--',process.execPath,'-e','console.log("red");process.exit(23)'];
  const last = ['light','--kind','types','--',process.execPath,'-e','console.log("green")','--','--test'];
  const jobs = () => JSON.parse(call('jobs','--run','r'));
  assert.equal(run([first, ['heavy','--kind','empty','--']]).status,1);
  assert.equal(run([first,first]).status,1);
  assert.equal(run([first, ['heavy','--run','other','--kind','x','--','echo']]).status,1);
  const pending = join(root,'untracked');
  writeFileSync(pending,'work');
  assert.match(run([first]).stderr,/Commit changes/);
  rmSync(pending);
  writeFileSync(file,'dirty');
  assert.match(run([first]).stderr,/Commit changes/);
  execFileSync('git',['add','code'],{cwd:root});
  assert.match(run([first]).stderr,/Commit changes/);
  assert.equal(jobs().length,0);
  execFileSync('git',['restore','--staged','--worktree','code'],{cwd:root});
  const result = run([first,last]);
  assert.equal(result.status,23,result.stderr);
  assert.match(result.stdout,/red[\s\S]*green/);
  const ids = [...result.stderr.matchAll(/submitted \S+ ([0-9a-f]{24})/g)].map(m=>m[1]);
  assert.equal(ids.length,2);
  assert.deepEqual(ids.map(id => job(id).status),['failed','passed']);
  assert.equal(job(ids[0]).fingerprint,job(ids[1]).fingerprint);
  for (const item of jobs()) {
    assert.equal(item.committed,true);
    assert.deepEqual(item.finalKinds,['server','types']);
    assert.doesNotMatch(JSON.stringify(item),/console\.log/);
  }
  const again = runSync(d,['wait',...ids],strong,root);
  assert.equal(again.code,23);
  assert.match(again.stdout,/green/);
});

await test('final runs quick and marked prerequisites first and keeps the whole plan on failures', d => {
  const {root,env,call} = fixture(d);
  const run = (quick,format) => spawnSync(process.execPath,[script,'final','--run','r','--ticket','14'],{
    cwd: root,env,encoding:'utf8',timeout:20000,input:JSON.stringify([
      ['heavy','--kind','suite','--',process.execPath,'-e','console.log("suite ran")'],
      ['light','--first','--kind','format','--',process.execPath,'-e','process.exit('+format+')'],
      ['quick','--kind','lint-fast-focused','--',process.execPath,'-e','process.exit('+quick+')']
    ])
  });
  const jobs = () => JSON.parse(call('jobs','--run','r'));
  assert.equal(run(23,0).status,23);
  assert.equal(run(0,24).status,24);
  assert.equal(jobs().length,4);
  for (const item of jobs()) {
    assert.notEqual(item.kind,'suite');
    assert.deepEqual(item.finalKinds,['suite','format','lint-fast-focused']);
  }
  const passed = run(0,0);
  assert.equal(passed.status,0,passed.stderr);
  assert.match(passed.stdout,/suite ran/);
  const last = jobs().slice(-3);
  assert.equal(last[2].kind,'suite');
  assert.ok(last[2].enqueuedAt >= Math.max(last[0].endedAt,last[1].endedAt));
});

await test('a new submission retires only superseded waiters in its run, ticket and checkout', async d => {
  const {root, env, call, state, job, wait, submit} = fixture(d);
  const git = (...args) => execFileSync('git', args, {cwd: root, stdio: 'pipe'});
  const sibling = join(d, 'sibling');
  git('worktree', 'add', '--detach', sibling, 'HEAD');
  const hold = join(d, 'hold');
  writeFileSync(hold, '');
  const running = submit(`
    const stop = Date.now() + 20000;
    const timer = setInterval(() => {
      if (Date.now() > stop || !require("fs").existsSync(${JSON.stringify(hold)})) {
        clearInterval(timer);
        console.log("finished");
      }
    }, 30);
  `);
  const queue = (kind, ticket = '14', run = 'r', cwd = root) => execFileSync(process.execPath,
    [script, 'submit', 'heavy', '--ticket', ticket, '--run', run, '--kind', kind, '--', process.execPath, '-v'],
    {cwd, env, encoding: 'utf8', timeout: 8000}).trim();
  const ids = [];
  try {
    await until(() => job(running).childPid);
    assert.equal(runSync(d,['quiet'],strong,sibling).code,0);
    const old = queue('suite'), oldOther = queue('browser');
    ids.push(old, oldOther);
    const otherTicket = queue('suite', '15'), otherRun = queue('suite', '14', 'other');
    const otherTree = queue('suite', '14', 'r', sibling);
    ids.push(otherTicket, otherRun, otherTree);
    const busy = runSync(d,['quiet'],strong,root);
    assert.equal(busy.code,1);
    for (const id of [running,old,otherTicket,otherRun]) assert.ok(busy.stderr.includes(id));
    assert.ok(!busy.stderr.includes(otherTree));
    assert.equal(runSync(d,['quiet'],strong,sibling).code,1);
    git('-c', 'user.name=Builder', '-c', 'user.email=builder@example.org', 'commit', '--allow-empty', '-qm', 'review');
    const first = queue('suite'), second = queue('suite');
    ids.push(first, second);
    for (const id of [old, oldOther]) {
      assert.equal(job(id).status, 'stale');
      assert.equal(job(id).startedAt, undefined);
      assert.equal(wait(id).code, 125);
      assert.match(job(id).detail, /superseded/i);
    }

    // A delayed launcher for the old commit must not displace the new jobs.
    const {head, fingerprint} = job(old);
    const delayed = execFileSync(process.execPath, ['--input-type=module', '-e', `
      import {newId, startRunner} from ${JSON.stringify(new URL('./queue-jobs.mjs', import.meta.url).href)};
      const id = newId();
      await startRunner({id, run:'r', ticket:'14', kind:'suite', lane:'heavy',
        origin:${JSON.stringify({head, fingerprint})}, shellCmd:null, cmdArgs:[process.execPath,'-v']});
      console.log(id);
    `], {cwd:root, env, encoding:'utf8', timeout:8000}).trim();
    ids.push(delayed);
    assert.equal(job(delayed).status, 'stale');
    assert.deepEqual(state().waiting.map(j => j.id), [otherTicket, otherRun, otherTree, first, second]);
    assert.equal(state().active[0].id, running);
    assert.equal(job(running).status, 'running');
  } finally {
    rmSync(hold, {force:true});
    await until(() => [running, ...ids].every(id => job(id).endedAt));
  }
  assert.match(wait(running).stdout, /finished/);
  assert.equal(runSync(d,['quiet'],strong,root).code,0);
  assert.equal(job(running).status, 'stale');
  assert.equal(parseEvents(join(d,'history.jsonl')).length, 6);
});

await test('an interrupted runner does not release a live subprocess, then reports interruption', async d => {
  const {submit,job,call,wait} = fixture(d);
  const id = submit('setTimeout(()=>{},1300)');
  await until(()=>job(id).childPid);
  process.kill(job(id).pid,'SIGKILL');
  await new Promise(resolve=>setTimeout(resolve,80));
  assert.equal(JSON.parse(call('status')).active[0].id,id);
  assert.equal(wait(id).code,125);
  assert.equal(job(id).status,'interrupted');
  assert.deepEqual(JSON.parse(call('status')).active,[]);
});

await test('reap reservations from a previous boot even after PID reuse', d => {
  const { submit, job, call, wait } = fixture(d);
  const id = submit('process.exit(0)');
  assert.equal(wait(id).code, 0);
  const stale = { ...job(id), boot: 'old-boot', status: 'running', pid: process.pid, childPid: process.pid };
  delete stale.endedAt;
  if (!job(id).boot) return;
  writeFileSync(join(d, 'jobs', id + '.json'), JSON.stringify(stale));
  writeFileSync(join(d, 'state.json'), JSON.stringify({active: [stale], waiting: []}));
  assert.deepEqual(JSON.parse(call('status')).active, []);
  assert.equal(job(id).status, 'interrupted');
});

await test('lost waiters are recorded, verified logs expire, open checks are retained', async d => {
  const {submit,job,wait,call} = fixture(d);
  const first = submit('setTimeout(()=>{},900)');
  await until(()=>job(first).childPid);
  const lost = submit('process.exit(12)');
  process.kill(job(lost).pid,'SIGKILL');
  assert.equal(wait(lost).code,125);
  assert.equal(job(lost).status,'interrupted');
  assert.equal(wait(first).code,0);
  writeFileSync(join(d,'jobs',first+'.json'),JSON.stringify({...job(first),verifiedAt:Date.now()-86401_000}));
  call('status');
  assert.ok(!existsSync(join(d,'jobs',first+'.log')));
  assert.equal(job(lost).status,'interrupted');
});

await test('auto-sizes profiles for weak, mid, and strong laptops', async (d) => {
  const weak = JSON.parse(runSync(d, ['status'], { RAFPOT_QUEUE_CPUS: '8', RAFPOT_QUEUE_MEM_GB: '16' }).stdout).profile;
  assert.equal(weak.tier, 'weak');
  assert.equal(weak.heavySlots, 1);
  assert.equal(weak.lightSlots, 1);
  assert.equal(weak.lightDuringHeavy, 0);

  const mid = JSON.parse(runSync(d, ['status'], { RAFPOT_QUEUE_CPUS: '12', RAFPOT_QUEUE_MEM_GB: '24' }).stdout).profile;
  assert.equal(mid.tier, 'mid');
  assert.equal(mid.heavySlots, 1);
  assert.equal(mid.lightSlots, 2);
  assert.equal(mid.lightDuringHeavy, 1);

  const strong = JSON.parse(runSync(d, ['status'], { RAFPOT_QUEUE_CPUS: '16', RAFPOT_QUEUE_MEM_GB: '64' }).stdout).profile;
  assert.equal(strong.tier, 'strong');
  assert.equal(strong.heavySlots, 2);
  assert.equal(strong.lightSlots, 3);
  assert.equal(strong.lightDuringHeavy, 1);
  for (const profile of [
    { RAFPOT_QUEUE_CPUS: '15', RAFPOT_QUEUE_MEM_GB: 'unknown' },
    { RAFPOT_QUEUE_CPUS: 'unknown', RAFPOT_QUEUE_MEM_GB: '64' },
  ]) assert.equal(JSON.parse(runSync(d, ['status'], profile).stdout).profile.heavySlots, 1);
});

const prefs = join(dirname(script), '..', 'rafpot-preferences', 'prefs.mjs');
const setMode = (dir, mode) => execFileSync(process.execPath, [prefs, 'set', 'queueMode', JSON.stringify(mode)], { env: baseEnv(dir) });
function workspace(dir, name) {
  const root = join(dir, name);
  execFileSync('git', ['init', '-q', root]);
  return root;
}

await test('one integration jump, then a builder turn, including other projects and a cancelled reservation', () => {
  const make = (workspace, project, priority = false) => ({ workspace, project, lane: 'heavy', isolated: true, priority });
  const running = make('first', 'a');
  const one = make('one', 'a'), two = make('two', 'b'), three = make('three', 'b');
  const batch = make('batch', 'a', true), other = make('other', 'b', true);
  one.label = 'batch-test';
  assert.equal(nextHeavy([one, two, three], running).job, two);
  assert.equal(nextHeavy([one, two]).job, one);
  assert.equal(nextHeavy([one], running).job, one);
  const jump = nextHeavy([one, batch, two, other], running);
  assert.equal(jump.job, other);
  assert.equal(jump.skipped, one);
  jump.skipped.nextTurn = true;
  assert.equal(nextHeavy([one, batch, two], running).job, one);
  assert.equal(nextHeavy([batch, two], running).job, batch);
  const old = { lane: 'heavy' };
  assert.equal(nextHeavy([old, other], running).job, old);
  assert.equal(nextHeavy([two, old, other], running).job, two);
  assert.ok(!canPair(old, other) && !canPair(other, old));
  assert.ok(!canPair(running, { ...other, workspace: running.workspace }));
  assert.ok(!canPair(running, { isolated: true }));
});

await test('a steady stream of priority requests cannot keep jumping waiting builders', () => {
  const builders = Array.from({ length: 20 }, (_, i) => ({ lane: 'heavy', id: i }));
  const line = [...builders];
  const enqueue = () => line.push({ lane: 'heavy', priority: true });
  enqueue();
  for (const builder of builders) {
    const { job, skipped } = nextHeavy(line);
    assert.ok(job.priority);
    assert.equal(skipped, builder);
    skipped.nextTurn = true;
    line.splice(line.indexOf(job), 1);
    enqueue();
    assert.equal(nextHeavy(line).job, builder);
    line.shift();
  }
});

await test('strong profile admits a second isolated checkout plus one light job, tracking both overlaps', async d => {
  const a = workspace(d, 'first'), b = workspace(d, 'second');
  const log = join(d, 'times');
  const heavy = ['heavy', '--isolated', '--run', 'trial'];
  const results = await Promise.all([
    runAsync(d, [...heavy, '--', ...timedJob(log, 'first', 550)], strong, a),
    runAsync(d, [...heavy, '--priority', '--', ...timedJob(log, 'second', 550)], strong, b),
    runAsync(d, ['light', '--', ...timedJob(log, 'light', 550)], strong),
  ]);
  assert.deepEqual(results.map(r => r.code), [0, 0, 0]);
  const events = parseEvents(log);
  assert.ok(Math.max(...events.map(e => e.s)) < Math.min(...events.map(e => e.e)));
  const stats = JSON.parse(runSync(d, ['stats', '--run', 'trial']).stdout);
  assert.deepEqual([stats.overlapped, stats.integration.jobs, stats.builder.jobs], [2, 1, 1]);
  assert.equal(runSync(d, ['light', '--isolated', '--', 'echo']).code, 0);
  assert.equal(runSync(d, ['light', '--priority', '--', 'echo']).code, 1);
});

await test('one spare short check gets through under stale load, memory pressure always blocks', async d => {
  const file = join(d, 'state.json');
  const heavy = { lane: 'heavy', id: 'h', pid: process.pid, startedAt: Date.now() - 6000 };
  writeFileSync(file, JSON.stringify({ active: [heavy, {...heavy,lane:'light',id:'l'}], waiting: [] }));
  const env = { ...strong, RAFPOT_QUEUE_CPU_SPARE: '0.30', RAFPOT_QUEUE_LOAD: '17' };
  const r = await runAsync(d, ['quick','--run','probe','--kind','lint','--',process.execPath,'-v'],env);
  assert.equal(r.code, 0);
  const stats = JSON.parse(runSync(d, ['stats','--run','probe']).stdout);
  assert.equal(stats.quick.withinMinute, 1);
  assert.equal(stats.extraLight, 1);
  writeFileSync(file, JSON.stringify({ active: [], waiting: [] }));
  const p = spawn(process.execPath,[script,'heavy','--','never-run'],{
    cwd:d, env:baseEnv(d,{...strong,RAFPOT_QUEUE_MEM_PRESSURE:'warning',RAFPOT_QUEUE_LOAD_BYPASS_MS:'0'})
  });
  const closed = once(p,'close');
  try {
    await until(() => JSON.parse(readFileSync(file)).waiting[0]?.reason === 'memory pressure warning');
  } finally { p.kill('SIGTERM'); await closed; }
});

await test('learn only from successful matching project checks and keep a third slot experimental', async d => {
  const {job,submit,wait,call} = fixture(d);
  const id = submit('process.exit(0)','quick');
  assert.equal(wait(id).code,0);
  const history = join(d,'history.jsonl');
  const slow = {...parseEvents(history)[0], runMs:100_000};
  const samples = [slow,{...slow,project:'elsewhere'},{...slow,kind:'other'},{...slow,exitCode:1}];
  writeFileSync(history,samples.map(s=>JSON.stringify(s)+'\n').join(''));
  const next = submit('','quick');
  assert.equal(wait(next).code,0);
  assert.equal(job(next).lane,'light');
  assert.equal(job(next).quick,false);
  writeFileSync(history,JSON.stringify(slow)+'\n'+JSON.stringify(slow)+'\n');
  const third = submit('','quick');
  assert.equal(wait(third).code,0);
  assert.equal(job(third).lane,'heavy');
  assert.equal(job(third).isolated,false);
  assert.equal(JSON.parse(call('stats','--run','r')).reclassified,1);
  const paired = call('submit','quick','--isolated','--kind','unit','--ticket','14','--run','r','--',process.execPath,'-v');
  assert.equal(wait(paired).code,0);
  assert.equal(job(paired).lane,'heavy');
  assert.equal(job(paired).isolated,true);
  assert.equal(canPair(job(paired),job(paired)),false);
  assert.equal(canPair(job(paired),{ workspace: 'another', isolated: true }),true);
  for (const [cpus,slots] of [['8',1],['12',1],['18',3]]) {
    const r = runSync(d,['status'],{...strong,RAFPOT_QUEUE_CPUS:cpus,RAFPOT_QUEUE_TRIAL_SLOTS:'3'});
    assert.equal(JSON.parse(r.stdout).profile.heavySlots,slots);
  }
});

await test('throttled Mac timings stay visible in stats without demoting future quick checks', async d => {
  const {call, submit, job, wait} = fixture(d);
  const first = submit('', 'quick');
  assert.equal(wait(first).code, 0);
  const history = join(d, 'history.jsonl');
  const old = {...parseEvents(history)[0], runMs: 120_000, launch: 'macos-session'};
  if (process.platform === 'darwin') {
    // Old runners recorded the launch mode on the receipt alone.
    writeFileSync(join(d, 'jobs', first + '.json'), JSON.stringify({...job(first), launch: old.launch}));
    delete old.launch;
  }
  writeFileSync(history, (JSON.stringify(old) + '\n').repeat(2));
  const next = submit('', 'quick');
  assert.equal(wait(next).code, 0);
  assert.equal(job(next).quick, true);
  assert.equal(JSON.parse(call('stats', '--run', 'r')).slowLight, 2);
  const normal = {...old, launch:'direct'};
  writeFileSync(history, (JSON.stringify(normal) + '\n').repeat(2));
  const slow = submit('', 'quick');
  assert.equal(wait(slow).code, 0);
  assert.equal(job(slow).lane, 'heavy');
});

await test('slow feature lint cannot promote focused lint in the same project', async d => {
  const {call, wait, job} = fixture(d);
  const lint = kind => {
    const id = call('submit', 'quick', '--run', 'r', '--ticket', '14', '--kind', kind, '--', process.execPath, '-v');
    assert.equal(wait(id).code, 0);
    return job(id);
  };
  const history = join(d, 'history.jsonl');
  lint('lint-feature');
  const sample = JSON.stringify({...parseEvents(history)[0], runMs: 100_000}) + '\n';
  writeFileSync(history, sample.repeat(2));
  assert.equal(lint('lint-focused').quick, true);
  assert.equal(lint('lint-feature').lane, 'heavy');
});

await test('no second admission on weak or mid machines, under pressure, without readings, or in the same checkout', async d => {
  const a = workspace(d, 'first'), b = workspace(d, 'second');
  const log = join(d, 'times');
  for (const extra of [
    { RAFPOT_QUEUE_CPUS: '8' }, { RAFPOT_QUEUE_MEM_GB: '32' }, { RAFPOT_QUEUE_CPU_SPARE: '0.49' },
    { RAFPOT_QUEUE_CPU_SPARE: 'unknown' },
    { RAFPOT_QUEUE_LOAD: '99' }, { RAFPOT_QUEUE_LOAD: 'unknown' }, {},
  ]) {
    const env = { ...strong, RAFPOT_QUEUE_LOAD_BYPASS_MS: '0', ...extra };
    const check = cwd => runAsync(d, ['heavy', '--isolated', '--', ...timedJob(log, 'check', 120)], env, cwd);
    const results = await Promise.all([check(a), check(Object.keys(extra).length ? b : a)]);
    assert.deepEqual(results.map(r => r.code), [0, 0]);
    const [first, second] = parseEvents(log).slice(-2);
    assert.ok(first.e <= second.s, JSON.stringify(extra));
  }
  writeFileSync(join(d, 'preferences.json'), '{');
  const result = await runAsync(d, ['status'], strong);
  assert.match(result.stderr, /Limiting heavy/);
  assert.equal(JSON.parse(result.stdout).profile.heavySlots, 1);
});

await test('two helpers needing the same fixed port stay serial when either lacks isolation', async d => {
  const listener = createServer().listen(0, '127.0.0.1');
  await once(listener, 'listening');
  const { port } = listener.address();
  await new Promise(resolve => listener.close(resolve));
  const command = [process.execPath, '-e', `const server = require('node:net').createServer();
    server.listen(${port}, '127.0.0.1', () => setTimeout(() => server.close(), 240));`];
  const result = await Promise.all([
    runAsync(d, ['heavy', '--', ...command], strong, workspace(d, 'first')),
    runAsync(d, ['heavy', '--isolated', '--', ...command], strong, workspace(d, 'second')),
  ]);
  assert.deepEqual(result.map(r => r.code), [0, 0]);
  assert.ok(parseEvents(join(d, 'history.jsonl')).every(job => !job.overlapped));
});

await test('waiting jobs observe live settings and cancellation releases the slot', async d => {
  const active = { id: 'existing', lane: 'heavy', pid: process.pid, workspace: 'separate', isolated: true };
  const state = join(d, 'state.json');
  writeFileSync(state, JSON.stringify({ active: [active], waiting: [] }));
  const cwd = workspace(d, 'another');
  const args = [script, 'heavy', '--isolated', '--', process.execPath, '-e', 'setTimeout(() => {}, 6000)'];
  const waitFor = async (field, pid = child.pid) => {
    for (let i = 0; i < 150; i++) {
      const entries = JSON.parse(readFileSync(state))[field];
      if (entries.some(job => job.pid === pid)) return;
      await new Promise(resolve => setTimeout(resolve, 20));
    }
    assert.fail('missing ' + field);
  };
  setMode(d, 'conservative');
  const child = spawn(process.execPath, args, { cwd, env: baseEnv(d, strong), timeout: 6000 });
  const exit = once(child, 'close');
  try {
    await waitFor('waiting');
    await new Promise(resolve => setTimeout(resolve, 125));
    assert.equal(JSON.parse(readFileSync(state)).active.length, 1);
    setMode(d, 'auto');
    await waitFor('active');
    setMode(d, 'conservative');
    assert.equal(JSON.parse(readFileSync(state)).active.length, 2);
  } finally {
    child.kill('SIGTERM');
    await exit;
  }
  assert.deepEqual(JSON.parse(readFileSync(state)).active.map(j => j.id), ['existing']);
  assert.deepEqual(JSON.parse(readFileSync(state)).waiting, []);
  const waiting = spawn(process.execPath, [script, 'heavy', '--run', 'cancelled', '--', 'never-run'],
    { cwd, env: baseEnv(d, strong), timeout: 6000 });
  const stopped = once(waiting, 'close');
  try {
    await waitFor('waiting', waiting.pid);
  } finally {
    waiting.kill('SIGTERM');
    await stopped;
  }
  assert.deepEqual(JSON.parse(readFileSync(state)).waiting, []);
  assert.equal(JSON.parse(runSync(d, ['stats', '--run', 'cancelled']).stdout).jobs, 0);
});

await test('unmarked heavy jobs stay exclusive even on a strong machine', async (d) => {
  const log = join(d, 'events.jsonl');
  const env = { RAFPOT_QUEUE_CPUS: '16', RAFPOT_QUEUE_MEM_GB: '64' };
  const [a, b] = await Promise.all([
    runAsync(d, ['heavy', '--label', 'h1', '--', ...timedJob(log, 'h1', 250)], env),
    runAsync(d, ['heavy', '--label', 'h2', '--', ...timedJob(log, 'h2', 250)], env),
  ]);
  assert.equal(a.code, 0);
  assert.equal(b.code, 0);
  const events = parseEvents(log).sort((x, y) => x.s - y.s);
  assert.equal(events.length, 2);
  assert.ok(events[1].s >= events[0].e - 10, `heavy jobs overlapped: ${JSON.stringify(events)}`);
});

await test('light lane runs in parallel on a strong laptop and serializes on a weak laptop', async (d) => {
  const strongLog = join(d, 'strong.jsonl');
  const strongEnv = { RAFPOT_QUEUE_CPUS: '16', RAFPOT_QUEUE_MEM_GB: '64' };
  const [s1, s2] = await Promise.all([
    runAsync(d, ['light', '--', ...timedJob(strongLog, 'l1', 350)], strongEnv),
    runAsync(d, ['light', '--', ...timedJob(strongLog, 'l2', 350)], strongEnv),
  ]);
  assert.equal(s1.code, 0);
  assert.equal(s2.code, 0);
  const sEvents = parseEvents(strongLog).sort((x, y) => x.s - y.s);
  assert.ok(sEvents[1].s < sEvents[0].e - 50, `expected strong light jobs to overlap: ${JSON.stringify(sEvents)}`);

  const weakLog = join(d, 'weak.jsonl');
  const weakEnv = { RAFPOT_QUEUE_CPUS: '8', RAFPOT_QUEUE_MEM_GB: '16' };
  const [w1, w2] = await Promise.all([
    runAsync(d, ['light', '--', ...timedJob(weakLog, 'w1', 250)], weakEnv),
    runAsync(d, ['light', '--', ...timedJob(weakLog, 'w2', 250)], weakEnv),
  ]);
  assert.equal(w1.code, 0);
  assert.equal(w2.code, 0);
  const wEvents = parseEvents(weakLog).sort((x, y) => x.s - y.s);
  assert.ok(wEvents[1].s >= wEvents[0].e - 10, `expected weak light jobs to serialize: ${JSON.stringify(wEvents)}`);
});

await test('weak laptop blocks light jobs while heavy runs; waiting heavy is not starved by later light jobs', async (d) => {
  const log = join(d, 'order.jsonl');
  const weakEnv = { RAFPOT_QUEUE_CPUS: '8', RAFPOT_QUEUE_MEM_GB: '16' };
  const p1 = runAsync(d, ['heavy', '--label', 'first-heavy', '--', ...timedJob(log, 'h1', 350)], weakEnv);
  await new Promise((r) => setTimeout(r, 80));
  const p2 = runAsync(d, ['heavy', '--label', 'second-heavy', '--', ...timedJob(log, 'h2', 200)], weakEnv);
  await new Promise((r) => setTimeout(r, 80));
  const p3 = runAsync(d, ['light', '--label', 'late-light', '--', ...timedJob(log, 'l1', 100)], weakEnv);
  const res = await Promise.all([p1, p2, p3]);
  assert.deepEqual(res.map((r) => r.code), [0, 0, 0]);
  const events = parseEvents(log);
  assert.deepEqual(events.map((e) => e.tag), ['h1', 'h2', 'l1'], `unexpected order: ${JSON.stringify(events)}`);
});

await test('the first heavy can join two lights in either order, subject to the same measured headroom', async d => {
  const file = join(d, 'state.json');
  const occupied = [1, 2].map(n => ({
    id: 'light-' + n, pid: process.pid, lane: 'light', startedAt: Date.now() - 9000,
  }));
  for (const [scenario, config, reason] of [
    ['plenty of headroom', {}, null],
    ['busy', { RAFPOT_QUEUE_CPU_SPARE: '0.49' }, /spare CPU/],
    ['unknown', { RAFPOT_QUEUE_CPU_SPARE: 'missing' }, /spare CPU/],
    ['memory', { RAFPOT_QUEUE_MEM_PRESSURE: 'warning' }, /memory pressure/],
    ['mid', { RAFPOT_QUEUE_CPUS: '12' }, /light checks/],
    ['cooldown', {}, /spare CPU/],
    ['conservative', {}, /light checks/],
  ]) {
    if (scenario === 'conservative') setMode(d, scenario);
    const coolUntil = scenario === 'cooldown' ? Date.now() + 60_000 : 0;
    writeFileSync(file, JSON.stringify({ active: occupied, waiting: [], coolUntil }));
    const p = spawn(process.execPath, [script, 'heavy', '--', process.execPath, '-v'], {
      cwd: d, env: baseEnv(d, { ...strong, ...config }), timeout: 4000,
    });
    const closed = once(p, 'close');
    try {
      if (!reason) assert.equal((await closed)[0], 0, scenario);
      else await until(() => reason.test(JSON.parse(readFileSync(file)).waiting[0]?.reason));
    } finally { p.kill('SIGTERM'); await closed; }
    assert.deepEqual(JSON.parse(readFileSync(file)).active, occupied);
  }
});

await test('one heavy can share with two light checks on a healthy strong machine, never three', async d => {
  const file = join(d, 'state.json'), log = join(d, 'light-times');
  const heavy = { id: 'busy', lane: 'heavy', pid: process.pid, startedAt: Date.now() - 6000 };
  writeFileSync(file, JSON.stringify({ active: [heavy], waiting: [{ ...heavy, id: 'exclusive' }] }));
  const jobs = ['a', 'b', 'c'].map(tag => runAsync(d, [
    'light', '--run', 'sharing', '--', ...timedJob(log, tag, 350),
  ], strong));
  assert.deepEqual((await Promise.all(jobs)).map(r => r.code), [0, 0, 0]);
  const [a, b, c] = parseEvents(log).sort((x, y) => x.s - y.s);
  assert.ok(b.s < a.e, 'two light jobs should overlap while a heavy runs');
  assert.ok(c.s >= Math.min(a.e, b.e), 'never three light jobs alongside a heavy');
  const stats = JSON.parse(runSync(d, ['stats', '--run', 'sharing']).stdout);
  assert.ok(stats.extraLight >= 1);
  assert.equal(stats.overlapped, 0, 'light sharing is separate from heavy pairs');
});

await test('a spare light slot respects mode, headroom, the heavy turn and the machine limit', async d => {
  const file = join(d, 'state.json'), log = join(d, 'light-times');
  const first = { id: 'one', lane: 'heavy', pid: process.pid, isolated: true, workspace: 'a', startedAt: Date.now() - 6000 };
  const second = { ...first, id: 'two', workspace: 'b' };
  for (const [name, extra, active, waiting] of [
    ['mid', { RAFPOT_QUEUE_CPUS: '12' }],
    ['busy CPU', { RAFPOT_QUEUE_CPU_SPARE: '0.49' }],
    ['unknown headroom', { RAFPOT_QUEUE_CPU_SPARE: 'missing' }],
    ['unknown load', { RAFPOT_QUEUE_LOAD: 'missing' }],
    ['two heavy checks', {}, [first, second]],
    ['pairable heavy waiting', {}, [first], [second]],
    ['conservative', {}],
  ]) {
    if (name === 'conservative') setMode(d, 'conservative');
    writeFileSync(file, JSON.stringify({ active: active ?? [first], waiting: waiting ?? [] }));
    const jobs = ['a', 'b'].map(tag => runAsync(d, [
      'light', '--', ...timedJob(log, tag, 150),
    ], { ...strong, ...extra }));
    assert.deepEqual((await Promise.all(jobs)).map(r => r.code), [0, 0]);
    const [a, b] = parseEvents(log).slice(-2);
    assert.ok(a.e <= b.s, name);
  }
});

await test('a queued heavy leaves one light slot available on mid and strong machines', async (d) => {
  // Keep both heavy jobs in place until the light command proves it got through.
  for (const cpus of ['12', '18']) {
    const env = { RAFPOT_QUEUE_CPUS: cpus, RAFPOT_QUEUE_MEM_GB: '64' };
    const entry = { pid: process.pid, lane: 'heavy' };
    writeFileSync(join(d, 'state.json'), JSON.stringify({
      active: [{ ...entry, id: 'busy' }], waiting: [{ ...entry, id: 'next' }],
    }));
    const log = join(d, 'light-' + cpus);
    const results = await Promise.all(['a', 'b'].map(tag =>
      runAsync(d, ['light', '--', ...timedJob(log, tag, 180)], env)));
    assert.deepEqual(results.map(r => r.code), [0, 0]);
    const [first, second] = parseEvents(log);
    assert.ok(first.e <= second.s, 'only one light may run alongside a heavy');
    const state = JSON.parse(runSync(d, ['status'], env).stdout);
    assert.deepEqual(state.waiting.map(w => w.id), ['next']);
  }
});

await test('wait statistics use the full run across lanes, excluding concurrent runs and legacy jobs', async (d) => {
  const rows = Array.from({ length: 20 }, (_, i) => ({
    run: 'red', lane: i % 2 ? 'light' : 'heavy', waitMs: i * 5,
  }));
  rows.push(
    { run: 'diagnostics', lane: 'heavy', priority: true, overlapped: true, waitMs: 120, exitCode: 1 },
    { run: 'diagnostics', lane: 'heavy', priority: false, overlapped: true, waitMs: 180, exitCode: 0 },
    { run: 'diagnostics', lane: 'light', runMs: 90_000, waitMs: 0 },
    { run: 'diagnostics', lane: 'light', runMs: 90_001, waitMs: 0 },
  );
  rows.push({ run: 'blue', waitMs: 5000 }, { waitMs: 666 }, { run: 'red', waitMs: null });
  writeFileSync(join(d, 'history.jsonl'), rows.map(x => JSON.stringify(x)).join('\n') + '\nbroken\n');
  const stats = run => JSON.parse(runSync(d, ['stats', '--run', run]).stdout);
  const red = stats('red');
  assert.deepEqual([red.jobs, red.medianWaitMs, red.maxWaitMs, red.unclassifiedHeavy], [20, 47.5, 95, 10]);
  assert.equal(red.light.jobs, 10);
  const diag = stats('diagnostics');
  assert.deepEqual([diag.integration.maxWaitMs, diag.builder.maxWaitMs], [120, 180]);
  assert.deepEqual([diag.overlapped, diag.failedDuringOverlap, diag.slowLight], [2, 1, 1]);
  assert.equal(stats('empty').jobs, 0);
  assert.equal(stats('empty').medianWaitMs, null);
  assert.equal(runSync(d, ['stats']).code, 1);
  assert.equal(runSync(d, ['heavy', '--run', 'green', '--label', 'unit', '--sh', 'echo ok']).code, 0);
  const event = JSON.parse(runSync(d, ['status']).stdout).recent.at(-1);
  assert.equal(event.run, 'green');
  assert.deepEqual(stats('green').builder, { jobs: 1, medianWaitMs: event.waitMs, maxWaitMs: event.waitMs });
});

await test('a damaged queue file cannot silently release active reservations', d => {
  const file = join(d, 'state.json');
  for (const bad of ['{', '{"active":false,"waiting":[]}']) {
    writeFileSync(file, bad);
    const result = runSync(d, ['heavy', '--isolated', '--', 'never-run'], strong);
    assert.equal(result.code, 1);
    assert.match(result.stderr, /queue state/);
    assert.equal(readFileSync(file, 'utf8'), bad);
  }
});

await test('reaps dead PIDs left behind by crashed builders', async (d) => {
  writeFileSync(join(d, 'state.json'), JSON.stringify({
    active: [{ id: 'dead-1', pid: 999999, lane: 'heavy', label: 'crashed', startedAt: Date.now() - 5000 }],
    waiting: [{ id: 'dead-2', pid: 999998, lane: 'heavy', label: 'crashed-wait', enqueuedAt: Date.now() - 4000 }],
  }));
  const r = runSync(d, ['heavy', '--', process.execPath, '-e', 'console.log("recovered")']);
  assert.equal(r.code, 0);
  assert.match(r.stdout, /recovered/);
  const status = JSON.parse(runSync(d, ['status']).stdout);
  assert.deepEqual(status.active, []);
  assert.deepEqual(status.waiting, []);
});

await test('high CPU load waits, then bypasses after idle-queue timeout so a lone job never deadlocks', async (d) => {
  const start = Date.now();
  const r = runSync(
    d,
    ['light', '--label', 'under-load', '--', process.execPath, '-e', 'console.log("ran")'],
    { RAFPOT_QUEUE_CPUS: '8', RAFPOT_QUEUE_LOAD: '99.0', RAFPOT_QUEUE_LOAD_BYPASS_MS: '250' }
  );
  const elapsed = Date.now() - start;
  assert.equal(r.code, 0);
  assert.match(r.stdout, /ran/);
  assert.ok(elapsed >= 220, `expected load wait before bypass, got ${elapsed}ms`);
});

await test('propagates non-zero exit codes, supports --sh, and records history', async (d) => {
  const fail = runSync(d, ['light', '--label', 'failing-test', '--', process.execPath, '-e', 'process.exit(42)']);
  assert.equal(fail.code, 42);
  const sh = runSync(d, ['light', '--label', 'shell-pipe', '--sh', 'echo hello && echo world']);
  assert.equal(sh.code, 0);
  assert.match(sh.stdout, /hello[\r\n]+world/);
  const status = JSON.parse(runSync(d, ['status']).stdout);
  assert.equal(status.active.length, 0);
  assert.equal(status.recent.length, 2);
  assert.equal(status.recent[0].exitCode, 42);
  assert.ok(!readFileSync(join(d, 'history.jsonl'), 'utf8').match(/shell-pipe|echo hello|failing-test|process.exit/));
});

// Use disposable integration branches with real commits. These tests never
// depend on the maintainer's identity, signing settings, checkout or queue.
function integration(dir, { legacy = true, batchLint = false } = {}) {
  const git = (...args) => execFileSync('git', args, { cwd: dir, stdio: 'pipe' }).toString().trim();
  const commit = message => {
    git('-c', 'user.name=Builder', '-c', 'user.email=builder@example.org', 'commit',
      '--no-gpg-sign', '--allow-empty', '-m', message);
    return git('rev-parse', 'HEAD');
  };
  git('init', '-b', 'integration');
  commit('start');
  const batch = join(dirname(script), 'batch.mjs');
  const env = baseEnv(join(dir, '.git', 'test-queue'));
  const invoke = (...args) => JSON.parse(execFileSync(process.execPath, [batch, ...args], {
    cwd: dir, stdio: 'pipe', encoding: 'utf8', env,
  }));
  const { run, startSha, reportsDir } = invoke('start', ...(batchLint ? ['--batch-lint'] : []));
  // Existing batch and legacy review cases exercise records from before
  // committed receipts. New runs exercise the real ready gate below.
  if (legacy) {
    const path = join(dir,'.git','rafpot-build-tickets',run+'.json');
    const state = JSON.parse(readFileSync(path));
    delete state.ready;
    writeFileSync(path,JSON.stringify(state));
  }
  const call = (...args) => invoke(run, ...args);
  const add = (id, ...flags) => {
    commit(id);
    return call('add', id, ...flags);
  };
  let seq = 0;
  const report = (overrides = {}) => {
    const { base, pending } = overrides.scope === 'ticket'
      ? { base: git('merge-base', 'integration', 'HEAD'), pending: [] } : call('status');
    const path = join(reportsDir, 'review-' + (++seq) + '.json');
    writeFileSync(path, JSON.stringify({
      run, scope: 'batch', base, head: git('rev-parse', 'HEAD'), tickets: pending.map(t => t.id),
      reviewer: 'test-model high', round: 1, checked: ['shared table and caller'], summary: 'Single owner', holds: [],
      ...overrides
    }));
    return path;
  };
  const pass = sha => call('pass', sha);
  return { call, add, commit, git, pass, report, run, startSha };
}

await test('new runs check actual reviews and committed receipts before merge, at add and at batch pass', d => {
  const {git,call,commit,run} = integration(d,{legacy:false});
  const queue = join(d,'.git','test-queue');
  const submit = (ticket,kind,code='',flags=['--committed']) => {
    const job = runSync(queue,['submit','quick','--run',run,'--ticket',ticket,'--kind',kind,...flags,
      '--',process.execPath,'-e',code],strong,d);
    assert.equal(job.code,0,job.stderr);
    return job.stdout.trim();
  };
  const wait = (id,code=0) => assert.equal(runSync(queue,['wait',id],strong,d).code,code);
  const findings = 'docs/review/change-review-findings.md';
  const ready = (sha,checks='unit',...paths) => call('ready','#42',sha,'--checks',checks,'--reviews',findings,...paths);
  git('switch','-c','ticket');
  mkdirSync(join(d,'docs/review'),{recursive:true});
  writeFileSync(join(d,findings),'  ');
  git('add',findings);
  const empty = commit('empty review');
  git('switch','integration');
  assert.throws(()=>ready(empty),/empty committed review/);
  git('switch','ticket');
  writeFileSync(join(d,findings),'Reviewed');
  git('add',findings);
  const sha = commit('fix and report');
  wait(submit('42','unit','',[]));
  git('switch','integration');
  assert.throws(()=>ready(sha),/passing committed check/);
  assert.throws(()=>ready(sha,'unit','docs/review/missing-review-findings.md'),/missing or empty/);
  git('switch','ticket');
  wait(submit('42','unit'));
  wait(submit('42','unit','process.exit(2)'),2);
  git('switch','integration');
  assert.throws(()=>ready(sha),/passing committed check/);
  git('switch','ticket');
  wait(submit('42','unit'));
  git('switch','integration');
  assert.throws(()=>ready(sha,'unit,missing'),/missing/);
  assert.throws(()=>ready(sha,'none'),/missing final check unit/);
  assert.equal(ready(sha).ready['42'].sha,sha);
  git('-c','user.name=Builder','-c','user.email=builder@example.org','merge','--no-ff','-m','merge','ticket');
  assert.throws(()=>call('add','43'),/run ready/);
  const {checkSha} = call('add','#42','--shared');
  assert.throws(()=>call('pass',checkSha,'--checks','unit'),/passing committed check/);
  const pass = () => call('pass',checkSha,'--checks','suite,guards,types');
  const group = spawnSync(process.execPath,[script,'final','--run',run,'--ticket','batch'],{
    cwd: d, env: baseEnv(queue,strong), encoding:'utf8', timeout:20000,
    input:JSON.stringify(['guards','types'].map(kind=>['quick','--kind',kind,'--',process.execPath,'-v']))
  });
  assert.equal(group.status,0,group.stderr);
  assert.throws(()=>call('pass',checkSha,'--checks','guards'),/missing final check types/);
  const id = submit('batch','suite','setTimeout(()=>{},1500)');
  assert.throws(pass,/outstanding/);
  wait(id);
  writeFileSync(join(d,'scratch'),'changed since verification');
  assert.throws(pass,/passing committed check/);
  rmSync(join(d,'scratch'));
  assert.deepEqual(pass().lastVerified,['42']);
  assert.throws(()=>call('ready','43',sha,'--checks','none','--reviews',findings),/missing or empty/);
});

await test('batch lint requires its own heavy result on the pinned commit including repairs', d => {
  const {call,commit,run,git} = integration(d,{legacy:false,batchLint:true});
  const queue = join(d,'.git','test-queue');
  const lint = (ticket,code=0,lane='heavy') => {
    const result = runSync(queue,['submit',lane,'--committed','--run',run,'--ticket',ticket,
      '--kind','lint-deep','--',process.execPath,'-e','process.exit('+code+')'],strong,d);
    assert.equal(result.code,0,result.stderr);
    assert.equal(runSync(queue,['wait',result.stdout.trim()],strong,d).code,code);
  };
  assert.equal(call('status').batchLint,true);
  const report = 'docs/review/design-review-findings.md';
  mkdirSync(join(d,'docs/review'),{recursive:true});
  writeFileSync(join(d,report),'No findings');
  git('add',report);
  const sha = commit('review');
  call('ready','55',sha,'--checks','none','--reviews',report);
  call('add','55','--shared');
  const pass = tip => call('pass',tip,'--checks','lint-deep');
  assert.throws(()=>call('pass',sha,'--checks','guards'),/lint-deep/);
  lint('55');
  assert.throws(()=>pass(sha),/lint-deep/);
  lint('batch',0,'light');
  assert.throws(()=>pass(sha),/heavy/);
  lint('batch',1);
  assert.throws(()=>pass(sha),/lint-deep/);
  call('fail','55');
  const fixed = commit('repair');
  call('check');
  assert.throws(()=>pass(fixed),/lint-deep/);
  lint('batch');
  assert.deepEqual(pass(fixed).lastVerified,['55']);
});

await test('batch-only ticket accepts a fast-forward but cannot substitute an untested tip', d => {
  const {git,call,commit} = integration(d,{legacy:false});
  const report = 'docs/review/design-review-findings.md';
  mkdirSync(join(d,'docs/review'),{recursive:true});
  writeFileSync(join(d,report),'No issues');
  git('add',report);
  const sha = commit('implementation');
  call('ready','55',sha,'--checks','none','--reviews',report);
  commit('unexpected edit');
  assert.throws(()=>call('add','55'),/exact ready commit/);
  call('ready','55',git('rev-parse','HEAD'),'--checks','none','--reviews',report);
  assert.equal(call('add','55').pending[0].id,'55');
});

await test('a verified batch starts expiry for just its own checks and tickets', d => {
  const { run, add, call, pass } = integration(d);
  const queue = join(d, '.git', 'test-queue');
  add('42');
  const { checkSha } = call('check');
  const verify = ticket => {
    const result = runSync(queue, ['submit', 'quick', '--run', run, '--ticket', ticket, '--kind', 'syntax',
      '--', process.execPath, '-v'], strong, d);
    assert.equal(result.code, 0, result.stderr);
    const id = result.stdout.trim();
    assert.equal(runSync(queue, ['wait', id], strong, d).code, 0);
    return () => JSON.parse(readFileSync(join(queue, 'jobs', id + '.json')));
  };
  const ticket = verify('42'), batch = verify('batch'), pending = verify('43');
  assert.equal(ticket().verifiedAt, undefined);
  pass(checkSha);
  assert.ok(ticket().verifiedAt && batch().verifiedAt);
  assert.equal(pending().verifiedAt, undefined);
});

await test('five staggered merges trigger verification, and only a pass on the pinned tip releases them', d => {
  const { add, call, git, commit, pass } = integration(d);
  for (const id of ['1', '2', '3', '4']) {
    const state = add(id);
    assert.equal(state.next, 'collect');
    assert.equal(state.totals.verifiedTickets, 0);
  }
  assert.throws(() => call('pass', git('rev-parse', 'HEAD')), /missing verification/);
  const ready = add('5');
  assert.equal(ready.trigger, 'five');
  assert.equal(ready.next, 'verify');
  assert.equal(ready.pending.length, 5);
  assert.throws(() => call('add', '6'), /finish the current batch/);
  const revised = commit('integrated steer');
  assert.throws(() => call('pass', ready.checkSha), /stale/);
  assert.throws(() => call('pass', revised), /stale/);
  assert.equal(call('check').checkSha, revised);
  writeFileSync(join(d, 'change'), 'unverified');
  git('add', 'change');
  assert.throws(() => call('pass', revised), /differ from the checked commit/);
  git('restore', '--staged', 'change');
  rmSync(join(d, 'change'));
  const passed = pass(revised);
  assert.deepEqual(passed.lastVerified, ['1', '2', '3', '4', '5']);
  assert.deepEqual(passed.totals, { verifiedTickets: 5, batches: 1, visualOnly: 0, autoRepairedBatches: 0 });
  assert.deepEqual(call('status').pending, []);
  assert.throws(() => call('add', '3'), /already recorded/);
  assert.equal(git('status', '--porcelain'), '');
});

await test('ordinary dependents keep collecting, sensitive blockers and the final partial batch pin', d => {
  const { add, call, git, pass } = integration(d);
  assert.equal(add('ready', '--routine', 'old caller', '--unblocks').next, 'collect');
  assert.throws(() => call('add', 'invalid', '--mystery'), /unknown/);
  const ready = add('unlocks-protected', '--shared');
  assert.equal(ready.next, 'verify');
  assert.equal(ready.trigger, 'sensitive');
  assert.deepEqual(pass(ready.checkSha).lastVerified, ['ready', 'unlocks-protected']);
  add('last');
  const end = call('check', 'idle');
  assert.equal(end.next, 'verify');
  assert.equal(call('status').trigger, 'idle');
  const done = pass(end.checkSha);
  assert.equal(done.totals.batches, 2);
  assert.equal(done.trigger, null);
  assert.throws(() => call('check'), /no pending/);
  git('switch', '-c', 'unrelated');
  assert.throws(() => call('status'), /integration branch/);
});

await test('a pinned correction cannot be replaced with a sibling fix', d => {
  const { add, call, commit, git } = integration(d);
  const failed = add('one', '--shared').checkSha;
  call('fail', 'one');
  const fixed = commit('first correction');
  call('check');
  git('branch', '-m', 'corrected');
  git('switch', '-c', 'integration', failed);
  commit('unrelated correction');
  assert.throws(() => call('check'), /merge-base/);
  assert.equal(call('status').checkSha, fixed);
});

await test('repair a past ticket without closing it twice, even after the final batch', d => {
  const { add, call, commit, pass, startSha, run } = integration(d);
  pass(add('first', '--shared').checkSha);
  const second = add('second', '--shared').checkSha;
  assert.throws(() => call('fail', 'unknown'), /isolate/);
  assert.equal(call('fail', 'first').next, 'repair');
  assert.throws(() => call('check'), /fix/);
  assert.throws(() => call('pass', second), /stale/);
  const fixed = commit('repair first');
  assert.equal(call('check').checkSha, fixed);
  const verified = pass(fixed);
  assert.deepEqual(verified.lastVerified, ['second']);
  assert.equal(verified.startSha, startSha);
  assert.equal(verified.totals.verifiedTickets, 2);
  assert.equal(call('fail', 'first').next, 'repair');
  assert.throws(() => call('add', 'third'), /finish/);
  const final = commit('repair final check');
  call('check');
  assert.throws(() => call('pass', final, '--reuse'), /cannot reuse review/);
  const done = pass(final);
  assert.deepEqual(done.lastVerified, []);
  assert.equal(done.base, final);
  assert.equal(done.totals.verifiedTickets, 2);
  const { verified: batches } = JSON.parse(readFileSync(join(d, '.git', 'rafpot-build-tickets', run + '.json')));
  assert.deepEqual(batches.map(b => b.repairs), [[], ['first'], ['first']]);
  assert.deepEqual(batches.map(b => b.trigger), ['sensitive', 'sensitive', 'final']);
});

await test('record a diagnosed baseline fault without blaming an unrelated ticket', d => {
  const { add, call, commit, pass } = integration(d);
  add('a');
  assert.throws(() => call('fail', '--baseline'), /isolate/);
  call('check');
  assert.equal(call('fail', '--baseline').next, 'repair');
  commit('fix the failing fixture');
  assert.deepEqual(pass(call('check').checkSha).lastVerified, ['a']);
});

await test('repair attempts stay in the same batch and escalate after three without closing tickets', d => {
  const { add, call, commit, pass } = integration(d);
  add('a');
  const ready = add('b', '--shared');
  assert.throws(() => call('fail', 'unrelated'), /isolate/);
  assert.equal(call('fail', 'a').next, 'repair');
  assert.throws(() => call('pass', ready.checkSha), /stale/);
  commit('repair a');
  const passed = pass(call('check').checkSha);
  assert.equal(passed.totals.autoRepairedBatches, 1);
  assert.equal(passed.totals.verifiedTickets, 2);
  add('c', '--shared');
  for (let i = 1; i <= 3; i++) {
    const attempt = call('fail', 'c');
    assert.equal(attempt.next, 'repair');
    assert.equal(attempt.repairs.length, i);
    commit('try ' + i);
    call('check');
  }
  const held = call('fail', 'c');
  assert.equal(held.next, 'escalate');
  assert.equal(held.totals.verifiedTickets, 2);
  assert.throws(() => call('add', 'd'), /finish the current batch/);
  commit('investigated fix');
  const result = pass(call('check').checkSha);
  assert.equal(result.totals.autoRepairedBatches, 1);
  assert.equal(result.totals.verifiedTickets, 3);
});

await test('old callers supplying reports still get validation against the run, tickets and pinned range', d => {
  const { add, call, report, startSha, commit } = integration(d);
  const { checkSha } = add('one', '--shared');
  assert.ok(checkSha);
  assert.throws(() => call('pass', checkSha, '--reuse'), /cannot reuse review/);
  for (const change of [{ run: 'other' }, { scope: 'ticket' }, { tickets: ['two'] }, { tickets: [] },
    { base: checkSha }, { head: startSha }, { checked: [] }, { reviewer: '' }, { round: 4 },
    { summary: ' ' }, { holds: [{ ticket: 'two', reason: 'wrong ticket' }] }]) {
    assert.throws(() => call('pass', checkSha, report(change)), /batch: (review|stale review)/);
  }
  const old = report();
  commit('fix');
  const { checkSha: revised } = call('check');
  assert.throws(() => call('pass', revised, old), /stale review range/);
  assert.equal(call('status').pending.length, 1);
  assert.deepEqual(call('pass', revised, report()).lastVerified, ['one']);
});

await test('reuse a single pre-merge review only for the same work and baseline', d => {
  const { add, call, commit, git, startSha, report, pass } = integration(d);
  const ticket = { scope: 'ticket', tickets: ['a'], base: startSha };
  const head = commit('a');
  assert.throws(() => call('add', 'a', '--review', report({ ...ticket, head: startSha })), /review/);
  assert.throws(() => call('add', 'a', '--review', report({ ...ticket, holds: [{ ticket: 'a', reason: 'duplicate' }] })), /hold/);
  call('add', 'a', '--shared', '--review', report(ticket));
  const first = call('pass', head, '--reuse');
  assert.deepEqual(first.lastVerified, ['a']);
  assert.equal(first.startSha, startSha);
  assert.equal(first.base, head);
  git('switch', '-c', 'sibling', startSha);
  commit('b');
  const sibling = report({ scope: 'ticket', tickets: ['b'], base: startSha });
  git('switch', 'integration');
  git('-c', 'user.name=Builder', '-c', 'user.email=builder@example.org', 'merge', '--no-gpg-sign', 'sibling', '-m', 'merge');
  const next = call('add', 'b', '--review', sibling, '--shared').checkSha;
  assert.throws(() => call('pass', next, '--reuse'), /reuse/);
  pass(next);
  add('c');
  const base = git('rev-parse', 'HEAD');
  const last = commit('d');
  call('add', 'd', '--review', report({ scope: 'ticket', tickets: ['d'], base }), '--shared');
  assert.throws(() => call('pass', last, '--reuse'), /reuse/);
  assert.deepEqual(pass(last).lastVerified, ['c', 'd']);
});

await test('a merge commit can reuse the reviewed tree, but a later edit requires a new report', d => {
  const { call, commit, git, report, pass } = integration(d);
  for (const id of ['a', 'b']) {
    git('switch', '-c', id);
    writeFileSync(join(d, id), 'component');
    git('add', id);
    commit('feature');
    const path = report({ scope: 'ticket', tickets: [id] });
    git('switch', 'integration');
    git('-c', 'user.name=Builder', '-c', 'user.email=builder@example.org', 'merge', '--no-gpg-sign', '--no-ff', id, '-m', 'merge');
    const { checkSha } = call('add', id, '--review', path, '--shared');
    if (id === 'a') {
      assert.deepEqual(call('pass', checkSha, '--reuse').lastVerified, [id]);
    } else {
      writeFileSync(join(d, id), 'updated');
      git('add', id);
      const revised = commit('conflict resolution');
      call('check');
      assert.throws(() => call('pass', revised, '--reuse'), /reuse/);
      pass(revised);
    }
  }
});

await test('structural holds survive later batches, leave unrelated work free and need focused re-verification', d => {
  const { add, call, commit, report, pass, startSha } = integration(d);
  add('owner');
  const { checkSha } = add('independent', '--shared');
  const holds = [{ ticket: 'owner', reason: 'duplicate shared logic' }];
  const split = call('pass', checkSha, report({ holds }));
  assert.deepEqual(split.lastVerified, ['independent']);
  assert.equal(split.totals.verifiedTickets, 1);
  assert.equal(split.held[0].ticket, 'owner');
  assert.throws(() => call('add', 'owner', '--routine', 'skip'), /already recorded/);
  assert.throws(() => call('repair', 'owner'), /commit/);
  pass(add('more', '--shared').checkSha);
  assert.equal(call('status').held.length, 1);
  const fix = commit('share logic');
  assert.throws(() => call('repair', 'independent'), /held/);
  assert.equal(call('repair', 'owner').checkSha, fix);
  assert.throws(() => call('pass', fix, '--reuse'), /reuse/);
  assert.throws(() => call('pass', fix, report()), /round/);
  const done = call('pass', fix, report({ round: 2 }));
  assert.deepEqual(done.lastVerified, ['owner']);
  assert.equal(done.startSha, startSha);
  assert.equal(done.totals.verifiedTickets, 3);
  assert.deepEqual(done.held, []);
});

await test('legacy holds can be fixed without another review counter and cannot be cleared by an unrelated pass', d => {
  const { add, call, commit, report } = integration(d);
  const head = add('a', '--shared').checkSha;
  const holds = [{ ticket: 'a', reason: 'still duplicated' }];
  call('pass', head, report({ holds, round: 2 }));
  const fix = commit('try consolidation');
  call('repair', 'a');
  const blocked = call('pass', fix, report({ holds, round: 3 }));
  assert.deepEqual(blocked.repairs, []);
  assert.deepEqual(blocked.lastVerified, []);
  assert.equal(blocked.totals.verifiedTickets, 0);
  const other = add('other', '--shared');
  assert.equal(call('pass', other.checkSha).held.length, 1);
  assert.throws(() => call('repair', 'a'), /commit/);
  const repaired = commit('correct duplicate');
  call('repair', 'a');
  assert.deepEqual(call('pass', repaired).lastVerified, ['a']);
});

await test('a third-round ruling cannot release an unrelated hold or approve unverified code', d => {
  const { call, add, commit, report } = integration(d);
  add('first');
  const head = add('second', '--shared').checkSha;
  const holds = [
    { ticket: 'first', reason: 'questioned split', round: 3 },
    { ticket: 'second', reason: 'duplicate', round: 1 },
  ];
  assert.throws(() => call('pass', head, report({ round: 2, holds })), /round/);
  call('pass', head, report({ round: 3, holds }));
  const ruling = 'Advisor found separate pricing contracts in the spec, section 2';
  assert.throws(() => call('adjudicate', 'first', head, ' '), /ruling/);
  assert.throws(() => call('adjudicate', 'second', head, ruling), /third-round/);
  const repair = commit('fix second');
  assert.throws(() => call('adjudicate', 'first', head, ruling), /checked tip/);
  call('repair', 'second');
  const partial = call('pass', repair, report({ round: 2 }));
  assert.deepEqual(partial.lastVerified, ['second']);
  assert.deepEqual(call('adjudicate', 'first', repair, ruling).lastVerified, ['first']);
  const state = call('status');
  assert.equal(state.adjudications[0].ruling, ruling);
  assert.deepEqual(state.held, []);
  assert.equal(state.totals.verifiedTickets, 2);
});

await test('reloading a v1.9 batch keeps earlier completions and verifies pending work without a new report', d => {
  const { call, add, pass, run } = integration(d);
  const base = add('old', '--shared').checkSha;
  pass(base);
  const head = add('pending', '--shared').checkSha;
  const path = join(d, '.git', 'rafpot-build-tickets', run + '.json');
  const state = JSON.parse(readFileSync(path));
  delete state.startSha;
  delete state.held;
  delete state.verified[0].review;
  delete state.pending[0].routine;
  writeFileSync(path, JSON.stringify(state));
  assert.equal(call('status').historyPartial, true);
  const done = pass(head);
  assert.equal(done.startSha, base);
  assert.equal(done.totals.verifiedTickets, 2);
  assert.equal(done.reviews.batchReports, 0);
});

await test('resume v1.14 pending work with both forms of evidence and preserve its original reports', d => {
  const { call, report, commit, run, startSha } = integration(d);
  commit('one');
  const evidence = report({scope: 'ticket', tickets: ['one'], base: startSha});
  call('add', 'one', '--review', evidence);
  const head = commit('two');
  call('add', 'two', '--routine', 'old caller', '--visual', '--shared');
  const file = join(d, '.git', 'rafpot-build-tickets', run + '.json');
  const old = JSON.parse(readFileSync(file));
  delete old.trigger;
  writeFileSync(file, JSON.stringify(old));
  assert.equal(call('status').checkSha, head);
  assert.deepEqual(JSON.parse(readFileSync(file)), old);
  assert.deepEqual(call('pass', head).lastVerified, ['one', 'two']);
  assert.deepEqual(JSON.parse(readFileSync(file)).verified[0].tickets, old.pending);
});

console.log(`All ${passed} tests passed.`);

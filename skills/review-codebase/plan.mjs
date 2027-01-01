#!/usr/bin/env node
// Run from the project root. Only the private report directory is written.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { createReadStream, lstatSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { isAbsolute, join, relative, sep } from 'node:path';
import { coverage } from './coverage.mjs';

const json = value => JSON.stringify(value, null, 2) + '\n';
const read = path => JSON.parse(readFileSync(path, 'utf8'));
const text = value => typeof value === 'string' && value.trim().length > 0;
const list = value => Array.isArray(value) && value.length > 0;
const number = i => String(i + 1).padStart(2, '0');
function requireValue(ok, message) {
  if (!ok) throw new Error(message);
}

function paths(values) {
  requireValue(list(values), 'Supply at least one path.');
  return values.map(raw => {
    requireValue(text(raw), 'Paths must be strings.');
    const p = raw.replace(/\/$/, '');
    requireValue(p === '.' || p.split('/').every(s => s && !['.', '..', '.git'].includes(s)), 'Use project-relative paths: ' + raw);
    return p;
  });
}
const matches = (file, path) => path === '.' || file === path || file.startsWith(path + '/');

function walk(dir = '.') {
  return readdirSync(dir, { withFileTypes: true }).flatMap(entry => {
    if (['.git', '.hg', '.svn', 'node_modules'].includes(entry.name)) return [];
    const path = dir === '.' ? entry.name : dir + '/' + entry.name;
    return entry.isDirectory() ? walk(path) : [path];
  });
}

function inventory(roots) {
  const git = (...args) => execFileSync('git', args, {
    encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 128 * 1024 * 1024,
    env: { ...process.env, LC_ALL: 'C' },
  });
  let files, head;
  try {
    files = git('ls-files', '-z', '--cached', '--others', '--exclude-standard', '--', '.').split('\0').filter(Boolean);
    try { head = git('rev-parse', '--verify', 'HEAD').trim(); } catch { head = null; }
  } catch (e) {
    if (e.code !== 'ENOENT' && !e.stderr?.includes('not a git repository')) throw e;
    files = walk();
  }
  files = [...new Set(files)].filter(file => roots.some(r => matches(file, r))).sort();
  return { source: head === undefined ? 'directory' : 'git', head, roots, files };
}

// Hash the working files, including local edits and untracked files, without copying source.
async function digest(file) {
  let part = '';
  for (const name of file.split('/')) {
    part = part ? part + '/' + name : name;
    const info = lstatSync(part, { throwIfNoEntry: false });
    requireValue(part === file ? info?.isFile() : info?.isDirectory(),
      'Missing file, link or special entry. Resolve or explicitly exclude: ' + file);
  }
  const hash = createHash('sha256');
  for await (const chunk of createReadStream(file)) hash.update(chunk);
  return hash.digest('hex');
}

function role({ model, provider, level }) {
  requireValue([model, provider, level].every(text), 'Each model needs provider, model and level.');
  const name = model.replace(/^gpt-([\d.]+)-astra$/, 'Astra $1')
    .replace(/^claude-opus-(\d+)-(\d+)$/, 'Opus $1.$2').replace(/^gemini-4-neon$/, 'Neon');
  return { model: name, reasoning: level === 'xhigh' ? 'Extra High' : level[0].toUpperCase() + level.slice(1) };
}

function map({ mode, boundary, models, areas }) {
  const fix = mode === 'fix';
  const data = {
    coordinator: fix ? 'Scope the work, verify findings and fix the app' : 'Scope the work, verify findings and report issues',
    lead: role(models.reviewCodebaseLead), reviewers: models.reviewCodebaseReviewers.map(role),
    leadAction: 'Checks evidence and resolves disagreements',
    coordinatorAction: fix ? 'Prioritises fixes, tests them and requests rechecks' : 'Prioritises findings and reports gaps without editing code',
    boundary, areas: areas.map(({ name, brief }) => ({ name, brief })),
  };
  const template = readFileSync(new URL('./review-map.html', import.meta.url), 'utf8');
  return template.replace('__PLAN__', () => JSON.stringify(data).replaceAll('<', '\\u003c'));
}

async function prepare(spec) {
  const { boundary, models, mode, exclude = [] } = spec;
  requireValue(['fix', 'review only'].includes(mode), 'Choose fix or review only.');
  const temp = realpathSync(tmpdir());
  const location = relative(process.cwd(), temp);
  requireValue(location === '..' || location.startsWith('..' + sep) || isAbsolute(location),
    'Use a temporary directory outside the project.');
  requireValue(text(boundary) && list(spec.areas), 'Supply the scope boundary and at least one area.');
  const reviewers = models?.reviewCodebaseReviewers;
  requireValue(models?.reviewCodebaseLead && list(reviewers), 'Supply the resolved area lead and reviewer list.');
  requireValue(new Set(reviewers.map(t => JSON.stringify([t.provider, t.model, t.level]))).size === reviewers.length,
    'Duplicate reviewer target.');
  const { files, ...base } = inventory(paths(spec.roots ?? ['.']));
  const areas = spec.areas.map(({ name, brief, paths: input }, i) => {
    requireValue(text(name) && text(brief), 'Each area needs a name and a brief.');
    return { id: number(i), name, brief, paths: paths(input), files: [] };
  });
  const excluded = exclude.map(({ path, reason }) => {
    requireValue(text(reason), 'Explain why you excluded ' + path);
    return { path: paths([path])[0], reason, files: [] };
  });
  const unmatched = [...base.roots, ...areas.flatMap(a => a.paths), ...excluded.map(e => e.path)]
    .filter(p => !files.some(f => matches(f, p)));
  requireValue(!unmatched.length, 'No files match: ' + unmatched.join(', '));
  const errors = [];
  for (const file of files) {
    const skip = excluded.find(e => matches(file, e.path));
    if (skip) { skip.files.push(file); continue; }
    const owners = areas.filter(a => a.paths.some(p => matches(file, p)));
    if (owners.length !== 1) errors.push((owners.length ? 'Multiple areas: ' : 'Unassigned: ') + file);
    else owners[0].files.push(file);
  }
  requireValue(!errors.length, errors.join('\n'));
  for (const a of areas) requireValue(a.files.length, 'Empty area: ' + a.name);
  const plan = { ...base, directory: process.cwd(), mode, boundary, models, areas, excluded };
  const html = map(plan);
  const hashes = new Map();
  for (const a of areas) for (const file of a.files) hashes.set(file, await digest(file));
  plan.hashes = Object.fromEntries(hashes);
  const folder = mkdtempSync(join(temp, 'review-codebase-'));
  writeFileSync(join(folder, 'plan.json'), json(plan));
  writeFileSync(join(folder, 'map.html'), html);
  for (const a of areas) {
    mkdirSync(join(folder, a.id));
    writeFileSync(join(folder, a.id, 'files.json'), json(a.files.map((path, i) => ({ id: i + 1, path }))));
  }
  return { folder, mode, leads: areas.length, reviews: areas.length * reviewers.length,
    assigned: hashes.size, excluded: files.length - hashes.size };
}

async function check(folder) {
  const plan = read(join(folder, 'plan.json'));
  requireValue(process.cwd() === plan.directory, 'Run coverage in the original project directory.');
  const now = inventory(plan.roots);
  requireValue(now.source === plan.source, 'The project inventory source changed.');
  for (const area of plan.areas) {
    const ids = read(join(folder, area.id, 'files.json'));
    requireValue(Array.isArray(ids) && ids.length === area.files.length &&
      ids.every((row, i) => row.id === i + 1 && row.path === area.files[i]),
    'File numbering changed in area ' + area.id + '. Reconcile its reports before counting coverage.');
  }
  const stale = [];
  for (const file of Object.keys(plan.hashes)) {
    try { if (await digest(file) === plan.hashes[file]) continue; } catch { /* missing or unreadable */ }
    stale.push(file);
  }
  const added = now.files.filter(file => !Object.hasOwn(plan.hashes, file) && !plan.excluded.some(e => matches(file, e.path)));
  return coverage(folder, plan, stale, added);
}

try {
  const [cmd, ...args] = process.argv.slice(2);
  let result;
  if (cmd === 'inventory') result = inventory(paths(args.length ? args : ['.']));
  else if (cmd === 'prepare' && args.length === 1) result = await prepare(read(args[0]));
  else if (cmd === 'coverage' && args.length === 1) result = await check(args[0]);
  else throw new Error('Usage: node plan.mjs inventory [paths...] | prepare <spec.json> | coverage <folder>');
  process.stdout.write(json(result));
  if (result.complete === false) process.exitCode = 2;
} catch (e) {
  console.error('Review plan: ' + e.message);
  process.exitCode = 1;
}

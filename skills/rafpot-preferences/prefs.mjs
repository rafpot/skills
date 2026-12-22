#!/usr/bin/env node
// Reads and writes this package's preferences. Zero dependencies. Every skill goes through this
// script, so the file is never hand-edited by an agent.
//
//   node prefs.mjs edit [--catalog -] [keys…] open the local browser editor
//   node prefs.mjs path                      print the preferences file's location
//   node prefs.mjs show                      print the saved preferences (with any v1 import applied)
//   node prefs.mjs get <key> [<key> …]       print {"values": {…}, "missing": [...], "invalid": [...]}
//   node prefs.mjs set <key> '<json>'        validate and save one key
//
// Keys: buildTicketsOrchestrate, buildTicketsAdvisor, navigatorOrchestrate, navigatorSession,
//       build, design, researchOrchestrate, researchOrchestrateAuto (one model each);
//       review, research (a list of models); structuralReview (ordered, quota fallback only);
//       maxBuilders (a whole number from 1 to 10), maxSessions (1 to 5), queueMode (auto or conservative).
// A model is {"provider": "<driverKind>", "model": "<model id>", "level": "<reasoning level>"}.
//
// The file is ${XDG_CONFIG_HOME:-~/.config}/rafpot-skills/preferences.json (RAFPOT_PREFS_DIR overrides
// the folder, for tests). If it doesn't exist yet, values present in the older settings.json from
// 1.0–1.1 (builder, reviewers, maxBuilders) are imported: in memory when reading, and saved on the
// first write. settings.json itself is never written, so older installs keep working.
//
// 1.0–1.3 had one `orchestrate` model. Since 1.4 it's two keys, buildTicketsOrchestrate and
// navigatorOrchestrate; either one that's missing takes a saved `orchestrate` (in memory when reading,
// saved on the first write). `orchestrate` itself is left in the file for older versions.
//
// Writes take a lock, re-read the file, change only submitted keys, validate the edited settings, write
// a temp file in the same folder and rename it over the old one. A file that isn't valid JSON, or that
// has a newer version than this script knows, is never overwritten.
//
// Exit codes: 0 ok, 1 usage or invalid value, 2 the existing file can't be used (see the message).

import { realpathSync, readFileSync, writeFileSync, renameSync, mkdirSync, rmdirSync, statSync, existsSync } from 'node:fs';
import { isDeepStrictEqual } from 'node:util';
import { homedir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { countLimits } from './options.mjs';

const VERSION = 1;
const MODEL_KEYS = ['buildTicketsOrchestrate', 'buildTicketsAdvisor', 'navigatorOrchestrate', 'navigatorSession', 'build', 'design', 'researchOrchestrate', 'researchOrchestrateAuto'];
const FROM_ORCHESTRATE = ['buildTicketsOrchestrate', 'navigatorOrchestrate']; // carry over a 1.0–1.3 `orchestrate`
const LIST_KEYS = ['review', 'research', 'structuralReview'];
const NUMBER_KEYS = Object.keys(countLimits);
const LIMIT_KEYS = [...NUMBER_KEYS, 'queueMode'];
const KEYS = [...MODEL_KEYS, ...LIST_KEYS, ...LIMIT_KEYS];

const dir = process.env.RAFPOT_PREFS_DIR || join(process.env.XDG_CONFIG_HOME || join(homedir(), '.config'), 'rafpot-skills');
const file = join(dir, 'preferences.json');
const legacy = join(dir, 'settings.json');

const out = (obj) => process.stdout.write(JSON.stringify(obj, null, 2) + '\n');
function die(code, message) {
  throw Object.assign(new Error(message), { exitCode: code });
}

const isModel = (m) =>
  m && typeof m === 'object' && !Array.isArray(m) &&
  ['provider', 'model', 'level'].every((k) => typeof m[k] === 'string' && m[k].trim() !== '');
const isList = (l) => Array.isArray(l) && l.length > 0 && l.every(isModel);
const isCount = (key, n) => Number.isInteger(n) && n >= 1 && n <= countLimits[key];
function valid(key, value) {
  if (MODEL_KEYS.includes(key)) return isModel(value);
  if (key === 'structuralReview') {
    // A quota retry must advance to a distinct target. Preserve the user's order.
    return isList(value) && new Set(value.map(({ provider, model, level }) =>
      JSON.stringify([provider.trim(), model.trim(), level.trim()]))).size === value.length;
  }
  if (LIST_KEYS.includes(key)) return isList(value);
  if (NUMBER_KEYS.includes(key)) return isCount(key, value);
  if (key === 'queueMode') return value === 'auto' || value === 'conservative';
  return false;
}
// Where each key lives in the file.
function getKey(prefs, key) {
  if (key === 'queueMode' && prefs.queueMode === undefined) return 'auto';
  return LIMIT_KEYS.includes(key) ? prefs[key] : prefs.models?.[key];
}
function setKey(prefs, key, value) {
  if (LIMIT_KEYS.includes(key)) prefs[key] = value;
  else prefs.models = { ...(prefs.models || {}), [key]: value };
}

// Reads the saved file. Returns null when there is none; exits 2 when it exists but can't be used.
function readSaved() {
  let prefs;
  try { prefs = JSON.parse(readFileSync(file, 'utf8')); } catch (e) {
    if (e.code === 'ENOENT') return null;
    die(2, `${file} is not valid JSON (${e.message}). Fix or remove it; it was not changed.`);
  }
  if (!prefs || typeof prefs !== 'object' || Array.isArray(prefs)) die(2, `${file} doesn't hold a JSON object; it was not changed.`);
  if (typeof prefs.version === 'number' && prefs.version > VERSION) {
    die(2, `${file} has version ${prefs.version}, newer than this skill understands (${VERSION}). Update the skills; the file was not changed.`);
  }
  return prefs;
}

// What the older settings.json (1.0–1.1) contributes. Only values that are present and valid.
function importLegacy() {
  if (!existsSync(legacy)) return {};
  let old;
  try { old = JSON.parse(readFileSync(legacy, 'utf8')); } catch { return {}; }
  const prefs = {};
  if (isModel(old?.builder)) setKey(prefs, 'build', old.builder);
  if (isList(old?.reviewers)) setKey(prefs, 'review', old.reviewers);
  if (isCount('maxBuilders', old?.maxBuilders)) setKey(prefs, 'maxBuilders', old.maxBuilders);
  return prefs;
}

function current() {
  const prefs = readSaved() ?? { version: VERSION, ...importLegacy() };
  const old = prefs.models?.orchestrate;
  if (isModel(old)) for (const key of FROM_ORCHESTRATE) if (getKey(prefs, key) === undefined) setKey(prefs, key, old);
  return prefs;
}

// A lock folder beside the file, so two writers can't interleave. A lock older than 10 s is stale.
function withLock(fn) {
  const lock = file + '.lock';
  const deadline = Date.now() + 10_000;
  for (;;) {
    try { mkdirSync(lock); break; } catch (e) {
      if (e.code !== 'EEXIST') throw e;
      try { if (Date.now() - statSync(lock).mtimeMs > 10_000) { rmdirSync(lock); continue; } } catch { continue; }
      if (Date.now() > deadline) die(2, `couldn't lock ${file} (another write is in progress). Try again.`);
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 25);
    }
  }
  try { return fn(); } finally { try { rmdirSync(lock); } catch {} }
}

function snapshot(prefs, keys) {
  const result = { values: {}, missing: [], invalid: [] };
  for (const key of keys) {
    const value = getKey(prefs, key);
    if (value === undefined) result.missing.push(key);
    else if (!valid(key, value)) result.invalid.push(key);
    else result.values[key] = value;
  }
  return result;
}

function save(changes, baseline, keys = KEYS) {
  mkdirSync(dir, { recursive: true });
  withLock(() => {
    const prefs = current(); // re-read inside the lock
    prefs.version = VERSION;
    for (const [key, value] of Object.entries(changes)) {
      if (!valid(key, value)) die(1, `Invalid value for ${key}.`);
      if (baseline && !isDeepStrictEqual(getKey(prefs, key), getKey(baseline, key))) {
        die(2, `${key} changed in another session. Reload to review the latest settings.`);
      }
      setKey(prefs, key, value);
    }
    // A focused editor can only repair the fields it shows. Preserve all other values as read under the lock.
    for (const key of keys) {
      const value = getKey(prefs, key);
      if (value !== undefined && !valid(key, value)) die(2, `The saved ${key} is invalid. Open /rafpot-preferences to correct it.`);
    }
    const tmp = `${file}.${process.pid}.tmp`;
    writeFileSync(tmp, JSON.stringify(prefs, null, 2) + '\n', { mode: 0o600 });
    renameSync(tmp, file);
  });
}

// The queue consults the current setting at admission, including jobs already waiting.
// Never run CLI actions or write to disk when imported.
export function readQueueMode() {
  const mode = getKey(readSaved() ?? {}, 'queueMode');
  if (!valid('queueMode', mode)) throw new Error('Invalid queue mode');
  return mode;
}

async function main() {
  const [cmd, ...args] = process.argv.slice(2);
  if (cmd === 'path') {
    process.stdout.write(file + '\n');
  } else if (cmd === 'show') {
    out(current());
  } else if (cmd === 'get') {
    if (!args.length) die(1, 'get needs at least one key: ' + KEYS.join(', '));
    const unknown = args.filter((k) => !KEYS.includes(k));
    if (unknown.length) die(1, `unknown key(s) ${unknown.join(', ')}; use ${KEYS.join(', ')}`);
    const prefs = current();
    out(snapshot(prefs, args));
  } else if (cmd === 'edit') {
    const { openEditor } = await import('./setup.mjs');
    await openEditor(args, KEYS, keys => {
      const baseline = current();
      return { ...snapshot(baseline, keys), commit: changes => save(changes, baseline, keys) };
    });
  } else if (cmd === 'set') {
    const [key, raw] = args;
    if (!KEYS.includes(key) || raw === undefined) die(1, `usage: set <key> '<json>' with key one of ${KEYS.join(', ')}`);
    let value;
    try { value = JSON.parse(raw); } catch (e) { die(1, `the value isn't valid JSON: ${e.message}`); }
    if (!valid(key, value)) {
      const shape = MODEL_KEYS.includes(key) ? '{"provider","model","level"}'
        : key === 'structuralReview' ? 'an ordered non-empty list of distinct {"provider","model","level"} targets'
        : key === 'queueMode' ? '"auto" or "conservative"'
        : LIST_KEYS.includes(key) ? 'a non-empty list of {"provider","model","level"}' : `a whole number from 1 to ${countLimits[key]}`;
      die(1, `${key} must be ${shape}`);
    }
    save({ [key]: value });
    out({ saved: key, file });
  } else {
    die(1, 'usage: prefs.mjs edit [--catalog -] [--no-open] [keys…] | path | show | get <key>… | set <key> <json>');
  }
}

if (import.meta.main ?? (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url))) {
  await main().catch(err => {
    console.error('preferences: ' + err.message);
    process.exitCode = err.exitCode || 1;
  });
}

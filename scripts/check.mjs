#!/usr/bin/env node
// Repo checks, run in CI and before every release. Zero dependencies.
//
//   node scripts/check.mjs           check the working tree
//   node scripts/check.mjs --history also scan every commit reachable from HEAD for leaked strings
//
// Checks:
//   - every skills/<name>/ has a SKILL.md whose frontmatter name matches the folder and has a description
//   - every skill has agents/openai.yaml, and user-invoked skills are user-invoked in both harnesses
//   - .claude-plugin/plugin.json lists exactly the skill folders, has a semver version, and CHANGELOG.md has it
//   - .claude-plugin/marketplace.json parses and names the plugin
//   - no tracked text file contains a personal path, name or private project (see LEAKS)

import { readFileSync, readdirSync, existsSync, statSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkNativeRelease } from './package-pick-design.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const errors = [];
const fail = (msg) => errors.push(msg);

try { checkNativeRelease(); } catch (err) { fail(err.message); }

// Strings that must never be published. Case-insensitive. This file is exempt from its own scan.
const LEAKS = ['/Users/', 'rafal', 'grizhlie', 'antaramations', 'adiepascual', 'adie pascual', 'claudeAgent_pooled', 'gmail.com'];

function frontmatter(text) {
  const m = text.match(/^---\n([\s\S]*?)\n---/);
  if (!m) return null;
  const out = {};
  for (const line of m[1].split('\n')) {
    const kv = line.match(/^([A-Za-z0-9_-]+):\s*(.*)$/);
    if (kv) out[kv[1]] = kv[2].replace(/^["']|["']$/g, '').trim();
  }
  return out;
}

// ---- skills
const skillsDir = join(root, 'skills');
const skills = readdirSync(skillsDir).filter((n) => statSync(join(skillsDir, n)).isDirectory()).sort();
for (const name of skills) {
  const dir = join(skillsDir, name);
  const md = join(dir, 'SKILL.md');
  if (!existsSync(md)) { fail(`${name}: missing SKILL.md`); continue; }
  const fm = frontmatter(readFileSync(md, 'utf8'));
  if (!fm) { fail(`${name}: SKILL.md has no frontmatter`); continue; }
  if (fm.name !== name) fail(`${name}: frontmatter name "${fm.name}" doesn't match the folder`);
  if (!fm.description) fail(`${name}: frontmatter has no description`);
  const userInvoked = fm['disable-model-invocation'] === 'true';

  const yamlPath = join(dir, 'agents', 'openai.yaml');
  if (!existsSync(yamlPath)) { fail(`${name}: missing agents/openai.yaml`); continue; }
  const yaml = readFileSync(yamlPath, 'utf8');
  if (!/display_name:\s*\S/.test(yaml)) fail(`${name}: openai.yaml has no interface.display_name`);
  if (!/short_description:\s*\S/.test(yaml)) fail(`${name}: openai.yaml has no interface.short_description`);
  const implicitOff = /allow_implicit_invocation:\s*false/.test(yaml);
  if (userInvoked !== implicitOff) {
    fail(`${name}: disable-model-invocation is ${userInvoked} but openai.yaml allow_implicit_invocation: false is ${implicitOff ? 'set' : 'not set'}; keep them in step`);
  }
}

// ---- plugin manifests
let version = null;
try {
  const plugin = JSON.parse(readFileSync(join(root, '.claude-plugin', 'plugin.json'), 'utf8'));
  version = plugin.version;
  if (!/^\d+\.\d+\.\d+$/.test(version ?? '')) fail(`plugin.json: version "${version}" is not semver`);
  const listed = (plugin.skills ?? []).map((p) => p.replace(/^\.\/skills\//, '').replace(/\/$/, '')).sort();
  if (JSON.stringify(listed) !== JSON.stringify(skills)) {
    fail(`plugin.json: skills [${listed}] don't match the skill folders [${skills}]`);
  }
  const market = JSON.parse(readFileSync(join(root, '.claude-plugin', 'marketplace.json'), 'utf8'));
  if (!market.plugins?.some((p) => p.name === plugin.name)) fail(`marketplace.json doesn't list plugin "${plugin.name}"`);
  if (market.plugins?.some((p) => 'version' in p)) fail('marketplace.json must not carry a version; plugin.json is the only source');
} catch (e) {
  fail('plugin manifests: ' + e.message);
}
if (version) {
  const changelog = existsSync(join(root, 'CHANGELOG.md')) ? readFileSync(join(root, 'CHANGELOG.md'), 'utf8') : '';
  if (!new RegExp(`^## ${version.replace(/\./g, '\\.')}\\b`, 'm').test(changelog)) {
    fail(`CHANGELOG.md has no "## ${version}" heading for plugin.json's version`);
  }
}

// ---- leaks in tracked (or about-to-be-tracked) text files
const git = (...a) => execFileSync('git', ['-C', root, ...a], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
const files = git('ls-files', '--cached', '--others', '--exclude-standard').split('\n').filter(Boolean);
const self = 'scripts/check.mjs';
const isText = (buf) => !buf.subarray(0, 8000).includes(0);
function scan(label, text) {
  const lower = text.toLowerCase();
  for (const leak of LEAKS) {
    const i = lower.indexOf(leak.toLowerCase());
    if (i !== -1) {
      const line = text.slice(0, i).split('\n').length;
      fail(`${label}:${line}: contains "${leak}"`);
    }
  }
}
for (const f of files) {
  if (f === self || !existsSync(join(root, f))) continue;
  const buf = readFileSync(join(root, f));
  if (isText(buf)) scan(f, buf.toString('utf8'));
}

// ---- optional: every commit reachable from HEAD (author emails and file contents)
if (process.argv.includes('--history')) {
  const commits = git('rev-list', 'HEAD').split('\n').filter(Boolean);
  for (const c of commits) {
    scan(`commit ${c.slice(0, 7)} metadata`, git('show', '-s', '--format=%an <%ae>%n%cn <%ce>%n%B', c));
    const paths = git('ls-tree', '-r', '--name-only', c).split('\n').filter((p) => p && p !== self);
    for (const p of paths) {
      const buf = execFileSync('git', ['-C', root, 'show', `${c}:${p}`], { maxBuffer: 64 * 1024 * 1024 });
      if (isText(buf)) scan(`commit ${c.slice(0, 7)} ${p}`, buf.toString('utf8'));
    }
  }
}

if (errors.length) {
  console.error(`check failed (${errors.length}):\n` + errors.map((e) => '  - ' + e).join('\n'));
  process.exit(1);
}
console.log(`check passed: ${skills.length} skills, version ${version}, ${files.length} files scanned${process.argv.includes('--history') ? ', history scanned' : ''}.`);

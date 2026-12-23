#!/usr/bin/env node
// Run from the package that owns the lint command. The full check stays with
// that command, including any formatters, extra plugins and warning policy.
import { realpathSync, statSync } from 'node:fs';
import { createRequire } from 'node:module';
import { isAbsolute, join, relative, sep } from 'node:path';

const [action, ...args] = process.argv.slice(2);
const files = args[0] === '--' ? args.slice(1) : args;
const cwd = process.cwd();

function needsTypes(config) {
  const options = config.languageOptions?.parserOptions;
  return Boolean(options?.project || options?.projectService || options?.programs?.length);
}

async function prepare() {
  if (process.env.ESLINT_USE_FLAT_CONFIG === 'false') throw new Error('Legacy ESLint configuration');
  for (const file of files) {
    const path = relative(cwd, realpathSync(file));
    if (isAbsolute(path) || path.startsWith('..' + sep) || !statSync(file).isFile())
      throw new Error('Expected individual files inside the package');
  }

  const require = createRequire(join(cwd, 'package.json'));
  const { ESLint } = require('eslint');
  const preset = require('typescript-eslint').configs?.disableTypeChecked;
  if (ESLint?.configType !== 'flat' || preset?.languageOptions?.parserOptions?.projectService !== false)
    throw new Error('Need flat ESLint and the typescript-eslint disableTypeChecked preset');

  const options = { cwd, globInputPaths: false, fix: false, cache: false };
  const normal = new ESLint(options);
  const quick = new ESLint({ ...options, overrideConfig: [preset] });
  let typed = false;
  for (const file of files) {
    const original = await normal.calculateConfigForFile(file);
    const reduced = await quick.calculateConfigForFile(file);
    if (!original || !reduced || needsTypes(reduced))
      throw new Error('Ignored file, missing config or incompatible TypeScript settings: ' + file);
    if (needsTypes(original)) typed = true;
  }
  if (!typed) throw new Error('No type-aware lint detected for these files');
  return quick;
}

async function run() {
  if (!['plan', 'quick'].includes(action) || !files.length) {
    console.error('Usage: node lint.mjs plan|quick [--] <file> ...');
    process.exitCode = 2;
    return;
  }
  const quick = await prepare();
  if (action === 'plan') {
    console.log(JSON.stringify({ mode: 'two-stage', deep: 'required' }));
    return;
  }
  const results = await quick.lintFiles(files);
  if (!results.length) throw new Error('No files checked');
  const output = await (await quick.loadFormatter('stylish')).format(results);
  if (output) console.log(output);
  console.log('Quick lint only. Full project lint still required.');
  if (results.some(result => result.errorCount)) process.exitCode = 1;
}

try {
  await run();
} catch (error) {
  // Never silently start a potentially expensive fallback in a quick reservation.
  if (action === 'plan') {
    console.log(JSON.stringify({ mode: 'normal', reason: error.message }));
  } else {
    console.error('Quick lint unavailable. Run normal project lint in its assigned lane. ' + error.message);
    process.exitCode = 2;
  }
}

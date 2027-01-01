// The normal suite exercises the real launcher and HTTP session. Add --browser for Playwright.
import assert from 'node:assert/strict';
import { spawn, execFileSync } from 'node:child_process';
import { once } from 'node:events';
import { createRequire } from 'node:module';
import { mkdtempSync, rmSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { catalog, suggestions, recommendations } from './options.mjs';

const script = fileURLToPath(new URL('./prefs.mjs', import.meta.url));
const rows = [
  ['codex', 'gpt-6.3-astra', 'medium high xhigh', 'high'],
  ['claudeAgent', 'claude-opus-5-6', 'medium high', 'high'],
  ['claudeAgent', 'claude-opus-5-5', 'medium high', 'medium'],
  ['claudeAgent', 'claude-fable-5-2', 'low medium high', 'medium'],
  ['antigravity', 'gemini-4-neon', 'medium high', 'high'],
  ['codex', 'gpt-6.2-sol', 'low high xhigh', 'low'],
];
const opus = { provider: 'claudeAgent', model: 'claude-opus-5-5', level: 'high' };
const sol = { provider: 'codex', model: 'gpt-6.2-sol', level: 'xhigh' };
const custom = { provider: 'local', model: 'new/model', level: 'deep' };
const model = { id: 'gpt-6.2-sol', options: [{ id: 'reasoningEffort', values: ['low', 'high'], default: 'low' }] };
const p = { driverKind: 'codex', canRunChildTask: true, models: [model], providerInstanceId: 'private-instance' };
const models = catalog({ providers: [p, { ...p, driverKind: 'disabled', canRunChildTask: false }, p] });
assert.equal(models.length, 1);
assert.ok(!JSON.stringify(models).includes('private-instance'));
assert.deepEqual(recommendations(suggestions(['review', 'research'], models)), { research: [{ ...sol, level: 'high' }] });
assert.deepEqual(recommendations(suggestions(['review'], catalog(rows))), { review: [sol, opus] });
assert.throws(() => catalog([['codex', 'gpt', []]]));
console.log('ok   editor filters by provider, model and level and recommends two reviewers');

async function test(title, keys, fn) {
  const dir = mkdtempSync(join(tmpdir(), 'preferences-editor-'));
  const env = { ...process.env, RAFPOT_PREFS_DIR: dir };
  const file = join(dir, 'preferences.json');
  const prefs = (...args) => JSON.parse(execFileSync(process.execPath, [script, ...args], { env }));
  const proc = spawn(process.execPath, [script, 'edit', '--no-open', '--catalog', '-', ...keys], { env });
  try {
    const exit = once(proc, 'close');
    const ready = once(proc.stderr, 'data', { signal: AbortSignal.timeout(5000) });
    proc.stdin.end(JSON.stringify(rows));
    const [message] = await ready;
    const url = new URL(String(message).match(/http:\/\/127\.0\.0\.1:\d+\/#\w+/)?.[0]);
    let output = '';
    proc.stdout.on('data', data => { output += data; });
    const request = async (path, data, headers = {}) => {
      const response = await fetch(url.origin + path, {
        method: data ? 'POST' : 'GET',
        headers: { 'Content-Type': 'application/json', 'X-Rafpot-Session': url.hash.slice(1), ...headers },
        body: data && JSON.stringify(data),
      });
      return { status: response.status, ...await response.json() };
    };
    const expected = await fn({ url, prefs, request, file });
    const [code] = await Promise.race([exit, new Promise((_, reject) => setTimeout(() => reject(new Error('Session did not close')), 8000).unref())]);
    assert.equal(code, 0);
    assert.deepEqual(JSON.parse(output), expected);
    console.log('ok  ', title);
  } finally {
    if (proc.exitCode === null) proc.kill();
    rmSync(dir, { recursive: true, force: true });
  }
}

await test('local sessions reject foreign requests and stale tabs, cancel writes nothing', [], async ({ request, file, url }) => {
  assert.equal((await fetch(url.origin + '/settings')).status, 403);
  assert.equal((await request('/settings', null, { Origin: 'https://example.org' })).status, 403);
  const initial = await request('/settings');
  assert.equal(initial.keys.length, 15);
  assert.deepEqual(initial.values.reviewCodebaseLead, { provider: 'codex', model: 'gpt-6.3-astra', level: 'xhigh' });
  assert.deepEqual(initial.values.reviewCodebaseReviewers.map(m => m.model), ['claude-opus-5-6', 'gemini-4-neon']);
  assert.equal(Object.keys(recommendations(suggestions(initial.keys, initial.models))).length, initial.keys.length);
  assert.ok(!initial.keys.includes('structuralReview'));
  const watching = request('/watch', { revision: initial.revision });
  const { revision } = await request('/settings');
  assert.ok(['replaced', 409].includes((await watching).status));
  assert.equal((await request('/save', { revision: initial.revision, changes: { build: opus } })).status, 409);
  assert.equal((await request('/cancel', { revision })).status, 'cancelled');
  assert.ok(!existsSync(file));
  return { status: 'cancelled' };
});

await test('workload mode defaults without a migration and saves only a valid mode', ['queueMode'],
  async ({ file, prefs, request }) => {
    const previous = { version: 1, maxBuilders: 2, models: { build: opus } };
    writeFileSync(file, JSON.stringify(previous));
    const { values, machine, revision } = await request('/settings');
    assert.deepEqual(values, { queueMode: 'auto' });
    assert.ok(machine.cpuCount > 0 && machine.memGB > 0);
    assert.ok(['weak', 'mid', 'strong'].includes(machine.tier));
    for (const queueMode of [2, 'fast', null, opus, ['auto']]) {
      assert.equal((await request('/save', { revision, changes: { queueMode } })).status, 400);
    }
    assert.deepEqual(prefs('show'), previous);
    const result = await request('/save', { revision, changes: { queueMode: 'conservative' } });
    assert.deepEqual(prefs('show'), { ...previous, queueMode: 'conservative' });
    return result;
  });

await test('scoped save validates every change and preserves unrelated concurrent edits', ['build', 'maxBuilders', 'review'],
  async ({ file, prefs, request }) => {
    writeFileSync(file, JSON.stringify({ version: 1, keep: true, models: { design: opus, structuralReview: { stale: true } } }));
    const { revision, keys, values } = await request('/settings');
    assert.deepEqual(keys, ['build', 'maxBuilders', 'review']);
    assert.deepEqual(values, {});
    const save = changes => request('/save', { revision, changes });
    for (const changes of [{ structuralReview: [opus] }, { design: sol }, { build: opus, maxBuilders: 0 }, { build: { ...sol, level: 'unlisted' } },
      { review: [opus, opus] }, { review: [] }, { build: [opus] }, { build: null }]) {
      assert.equal((await save(changes)).status, 400);
    }
    assert.deepEqual(prefs('show').models, { design: opus, structuralReview: { stale: true } });
    prefs('set', 'maxSessions', '2');
    const changes = { build: custom, maxBuilders: 4, review: [sol, opus] };
    const response = await save(changes);
    assert.equal(response.status, 'saved');
    assert.deepEqual(prefs('show'), { version: 1, keep: true, maxSessions: 2, maxBuilders: 4,
      models: { design: opus, structuralReview: { stale: true }, build: custom, review: [sol, opus] } });
    return { status: 'saved', saved: Object.keys(changes), custom: [custom] };
  });

await test('repair only the missing and invalid keys needed by this run', ['design', 'maxBuilders'],
  async ({ file, prefs, request }) => {
    const saved = { version: 1, models: { review: [], build: sol }, maxBuilders: 0 };
    writeFileSync(file, JSON.stringify(saved));
    assert.deepEqual(prefs('get', 'build', 'design', 'maxBuilders'), {
      values: { build: sol }, missing: ['design'], invalid: ['maxBuilders'],
    });
    const { revision, keys, invalid, values } = await request('/settings');
    assert.deepEqual(keys, ['design', 'maxBuilders']);
    assert.deepEqual(invalid, ['maxBuilders']);
    assert.deepEqual(values, {});
    const changes = { design: opus, maxBuilders: 3 };
    const reply = await request('/save', { revision, changes });
    assert.equal(reply.status, 'saved', reply.error);
    assert.deepEqual(prefs('get', ...keys), { values: changes, missing: [], invalid: [] });
    assert.deepEqual(prefs('show'), { ...saved, models: { ...saved.models, design: opus }, maxBuilders: 3 });
    return { status: 'saved', saved: keys, custom: [] };
  });

await test('same-key conflicts abort the entire save, release the lock and allow reload', ['build', 'maxBuilders'],
  async ({ request, prefs, file }) => {
    const { revision } = await request('/settings');
    prefs('set', 'build', JSON.stringify(sol));
    const response = await request('/save', { revision, changes: { maxBuilders: 2, build: opus } });
    assert.equal(response.status, 409);
    assert.match(response.error, /another session/);
    assert.ok(!existsSync(file + '.lock'));
    assert.deepEqual(prefs('show'), { version: 1, models: { build: sol } });
    const latest = await request('/settings');
    assert.deepEqual(latest.values.build, sol);
    assert.equal((await request('/save', { revision: latest.revision, changes: { build: opus } })).status, 'saved');
    return { status: 'saved', saved: ['build'], custom: [] };
  });

await test('broken or newer settings cannot be overwritten by an open editor', ['build'], async ({ request, file }) => {
  const { revision } = await request('/settings');
  for (const text of ['{', '{"version":99}']) {
    writeFileSync(file, text);
    assert.equal((await request('/save', { revision, changes: { build: opus } })).status, 409);
    assert.equal(readFileSync(file, 'utf8'), text);
  }
  await request('/cancel', { revision });
  return { status: 'cancelled' };
});

if (process.argv.includes('--browser')) {
  const engine = process.env.BROWSER_ENGINE || 'chromium';
  const browser = await createRequire(import.meta.url)('playwright')[engine].launch();
  try {
    await test(engine + ' · live appearance, keyboard, add, remove, custom, undo, navigation and persistence', [],
      async ({ url, file, prefs }) => {
        const page = await browser.newPage({ colorScheme: 'light', viewport: { width: 1280, height: 800 } });
        page.setDefaultTimeout(5000);
        const errors = [];
        page.on('pageerror', err => errors.push(err.message));
        const find = selector => page.locator(selector);
        const button = a => find('[data-action="' + a + '"]');
        const click = a => button(a).click();
        const press = key => page.keyboard.press(key);
        const color = () => find('#shell').evaluate(e => getComputedStyle(e).backgroundColor);
        const effort = k => button('effort:' + k);
        await page.goto(url.href);
        await find('#role-build').waitFor();
        const light = await color();
        await page.emulateMedia({ colorScheme: 'dark', reducedMotion: 'reduce' });
        await page.waitForFunction(initial => getComputedStyle(document.querySelector('#shell')).backgroundColor !== initial, light);
        await button('model:build:0').focus();
        await press('Enter');
        await find('#search').fill('sol');
        await press('ArrowDown');
        await press('Enter');
        const field = effort('build:0');
        const options = page.getByRole('listbox');
        assert.equal(await field.innerText(), 'Low');
        await field.press('ArrowDown');
        await find('#picker').dispatchEvent('close');
        assert.equal(await options.getByRole('option', { selected: true }).innerText(), 'Low');
        await press('End');
        await press('Escape');
        assert.equal(await options.count(), 0);
        assert.equal(await field.innerText(), 'Low');
        await press('Enter');
        await press('ArrowDown');
        await press('Tab');
        assert.equal(await options.count(), 0);
        assert.equal(await field.innerText(), 'Low');
        await field.focus();
        await press('Space');
        await press('e');
        await press('Enter');
        assert.equal(await field.innerText(), 'Extra high');
        assert.ok(await field.evaluate(el => el === document.activeElement));
        await press('Control+Enter');
        assert.equal(await page.locator('#role-structuralReview').count(), 0);
        await click('remove:review:1');
        await click('model:review:1');
        await find('#search').fill('neon');
        await press('Enter');
        await click('next');
        assert.equal(await effort('reviewCodebaseLead:0').innerText(), 'Extra high');
        assert.match(await button('model:reviewCodebaseReviewers:0').innerText(), /Opus 5.6/);
        assert.match(await button('model:reviewCodebaseReviewers:1').innerText(), /Neon/);
        assert.match(await button('model:reviewCodebaseReviewers:2').innerText(), /Add reviewer/);
        await click('remove:reviewCodebaseReviewers:0');
        await click('next');
        await click('model:design:0');
        await find('#custom').click();
        await find('#manual input[name=provider]').press('ArrowDown');
        await options.getByRole('option', { name: 'codex' }).click();
        assert.equal(await find('#manual input[name=provider]').inputValue(), 'codex');
        await find('#manual input[name=level]').click();
        await press('Escape');
        assert.ok(await find('#manual').isVisible());
        for (const [k, v] of Object.entries(custom)) await find('#manual input[name=' + k + ']').fill(v);
        await press('Enter');
        await click('next');
        await click('next');
        assert.equal(await button('mode:auto').getAttribute('aria-pressed'), 'true');
        assert.match(await find('.hardware').innerText(), /logical CPUs/);
        await button('mode:conservative').press('Space');
        assert.match(await find('.capacity').innerText(), /one heavy check/);
        await click('count:maxBuilders:10');
        assert.equal(await button('count:maxSessions:6').count(), 0);
        await click('back');
        await click('preset');
        await click('undo');
        await click('edit:0');
        assert.equal(await effort('build:0').innerText(), 'Extra high');
        await click('next');
        assert.equal(await find('h1').innerText(), 'Review & save');
        assert.equal(existsSync(file), false);
        await click('next');
        await page.getByText('Preferences saved').waitFor();
        const saved = prefs('show');
        assert.equal(Object.keys(saved.models).length, 11);
        assert.deepEqual(saved.models.reviewCodebaseReviewers.map(t => t.model), ['gemini-4-neon']);
        assert.ok(!('reviewCodebaseLead' in saved.models));
        assert.equal(saved.maxBuilders, 10);
        assert.equal(saved.queueMode, 'conservative');
        assert.deepEqual(saved.models.build, sol);
        assert.deepEqual(saved.models.design, custom);
        assert.equal(saved.models.review[1].model, 'gemini-4-neon');
        assert.ok(!('structuralReview' in saved.models));
        assert.deepEqual(errors, []);
        return { status: 'saved', saved: Object.keys(saved.models).concat('maxBuilders', 'maxSessions', 'queueMode'), custom: [custom] };
      });

    await test(engine + ' · change only the queue mode on a narrow screen', ['queueMode'],
      async ({ url, prefs }) => {
        prefs('set', 'queueMode', '"conservative"');
        const page = await browser.newPage({ colorScheme: 'dark', viewport: { width: 320, height: 740 } });
        page.setDefaultTimeout(5000);
        await page.goto(url.href);
        await page.click('[data-action="suggest:queueMode"]');
        assert.equal(await page.locator('[data-action="mode:auto"]').getAttribute('aria-pressed'), 'true');
        assert.ok(await page.locator('#scroll').evaluate(el => el.scrollWidth <= el.clientWidth));
        await page.click('[data-action=next]');
        assert.match(await page.locator('.summary-value').innerText(), /Automatic/);
        assert.equal(await page.locator('.summary-value .notice').count(), 0);
        await page.click('[data-action="restore:queueMode"]');
        await page.getByRole('button', { name: 'Done' }).click();
        await page.getByText('Preferences confirmed').waitFor();
        assert.equal(prefs('show').queueMode, 'conservative');
        await page.close();
        return { status: 'saved', saved: [], custom: [] };
      });

    await test(engine + ' · mobile setup retains existing settings and exposes all reasoning controls', ['review', 'maxSessions'],
      async ({ url, prefs, file }) => {
        prefs('set', 'review', JSON.stringify([opus, sol]));
        const original = readFileSync(file, 'utf8');
        const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
        page.setDefaultTimeout(5000);
        await page.goto(url.href);
        await page.waitForSelector('#role-review');
        assert.match(await page.locator('.model').first().innerText(), /Opus/);
        for (const width of [320, 390, 600, 768, 1024]) {
          await page.setViewportSize({ width, height: 780 });
          assert.ok(await page.locator('.effort').evaluateAll(items => items.length === 2 && items.every(el => el.offsetWidth >= 100)));
          assert.ok(await page.evaluate(() => ['body', '#scroll', 'aside'].every(s => {
            const e = document.querySelector(s);
            return e.scrollWidth <= e.clientWidth;
          })));
        }
        await page.setViewportSize({ width: 390, height: 780 });
        await page.click('[data-action="effort:review:0"]');
        const options = page.getByRole('listbox');
        await page.evaluate(() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done))));
        assert.ok(await options.isVisible());
        const menu = await options.boundingBox();
        assert.ok(menu.x >= 0 && menu.x + menu.width <= 390 && menu.y >= 0 && menu.y + menu.height <= 780);
        await options.getByRole('option', { name: 'Medium' }).click();
        assert.equal(await page.locator('[data-action="effort:review:0"]').innerText(), 'Medium');
        await page.click('#jump');
        await page.click('.logo');
        assert.equal(await options.count(), 0);
        await page.click('#jump');
        await options.getByRole('option', { name: 'Workload limits' }).click();
        await page.click('[data-action="count:maxSessions:4"]');
        await page.click('[data-action="cancel"]');
        await page.getByText('Setup cancelled').waitFor();
        assert.equal(readFileSync(file, 'utf8'), original);
        return { status: 'cancelled' };
      });
    await test(engine + ' · a standalone design repair shows just the worker and waits for Save', ['design'],
      async ({ url, file, prefs }) => {
        const saved = { version: 1, maxBuilders: 4, models: { design: {}, review: [sol] } };
        writeFileSync(file, JSON.stringify(saved));
        const page = await browser.newPage();
        page.setDefaultTimeout(5000);
        await page.goto(url.href);
        await page.locator('#role-design .notice').waitFor();
        assert.equal(await page.locator('.role').count(), 1);
        await page.click('[data-action="next"]');
        assert.deepEqual(prefs('show'), saved);
        await page.getByRole('button', { name: 'Save preferences' }).click();
        await page.getByText('Preferences saved').waitFor();
        assert.deepEqual(prefs('show'), { ...saved, models: { ...saved.models, design: opus } });
        return { status: 'saved', saved: ['design'], custom: [] };
      });
    await test(engine + ' · reload and close leave drafts unsaved', ['maxBuilders'], async ({ url, file }) => {
      const page = await browser.newPage();
      await page.goto(url.href);
      const counts = page.locator('[data-action^="count:maxBuilders:"]');
      for (const width of [320, 390, 580, 581, 768, 1280]) {
        await page.setViewportSize({ width, height: 780 });
        assert.ok(await counts.evaluateAll(items => items.length === 10 && items.every(el => el.offsetWidth >= 32)), 'cramped at ' + width);
        assert.ok(await page.locator('#scroll').evaluate(el => el.scrollWidth <= el.clientWidth));
      }
      await page.click('[data-action="count:maxBuilders:4"]');
      await page.reload();
      await page.waitForSelector('[data-action="count:maxBuilders:5"][aria-pressed=true]');
      await page.close({ runBeforeUnload: true });
      assert.ok(!existsSync(file));
      return { status: 'cancelled' };
    });
  } finally {
    await browser.close();
  }
}

// Optional interaction tests. Keep the viewer and the default CI suite dependency-free.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';
import { revisionFixture } from './test-rounds.mjs';
import { checkMotion } from './test-animation.mjs';

async function testRevisions(browser, startServer, example) {
  const file = revisionFixture(example);
  fs.writeFileSync(path.join(example, 'layout.json'), JSON.stringify({ layout: 'auto', sidebar: true, sync: true }));
  let session = await startServer(file, ['--fresh']);
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', (err) => errors.push(err.message));
  page.setDefaultTimeout(5000);
  const press = (key) => page.keyboard.press(key);
  const click = (name) => page.locator('[data-do="' + name + '"]:visible').click();
  const title = async (value) => {
    await page.waitForSelector('#canvas:not([aria-busy]) .frame img');
    assert.equal(await page.locator('#heading h1').textContent(), value);
  };
  const saved = () => page.waitForFunction(() => document.getElementById('save').textContent === 'Saved');
  async function readNotes() {
    await press('c');
    await page.waitForSelector('#notes .note');
    await page.locator('#notes').evaluate((el) => Promise.all(el.getAnimations().map((a) => a.finished)));
    return page.locator('#notes').innerText();
  }
  try {
    await page.goto(session.url);
    await title('Address');
    assert.deepEqual(await page.locator('.step:visible strong').allTextContents(), ['Address', 'Delivery']);
    assert.match(await page.locator('#heading').innerText(), /Changed since approval/);
    const notes = await readNotes();
    assert.match(notes, /Spacing/);
    assert.match(notes, /To Layout/);
    assert.match(notes, /Whole journey/);
    await click('priorPin:0');
    await page.waitForSelector('#canvas:not([aria-busy]) .pin.earlier');
    assert.ok(await page.locator('[data-do="version:before"][aria-pressed="true"]').isVisible());
    await press('Escape');
    await press('ArrowRight');
    await title('Delivery');
    await click('prev');
    await title('Address');
    await click('next');
    await title('Delivery');
    await press('ArrowRight');
    await page.waitForSelector('#summary .report');
    assert.match(await page.locator('#summary').innerText(), /4 approved earlier/);
    assert.equal(await page.locator('#ack').count(), 0);
    await press('Escape');
    await press('u');
    assert.equal(await page.locator('.step:visible').count(), 6);
    await press('ArrowLeft');
    await title('Layout');
    assert.match(await page.locator('.step[aria-current]').innerText(), /Approved earlier · Grid/);
    await click('select:1');
    await click('go:0');
    await title('Welcome');
    assert.ok(await page.getByRole('button', { name: 'Undo approval' }).isVisible());
    await press('a');
    await saved();
    session.child.kill();
    await session.exitPromise;
    session = await startServer(file);
    await page.goto(session.url);
    await title('Welcome');
    assert.match(await page.locator('.step[aria-current]').innerText(), /Approval removed/);
    assert.ok(await page.locator('[data-do="fullFlow"][aria-pressed="true"]').isVisible());
    await click('go:5');
    assert.match(await readNotes(), /Pin · List/);
    assert.equal(await page.locator('[data-do^="priorPin:"]').count(), 0, 'A losing pin was moved to the winner');
    await press('Escape');
    await click('focusReview');
    await title('Welcome');
    assert.deepEqual(await page.locator('.step:visible strong').allTextContents(), ['Welcome', 'Address', 'Layout', 'Delivery']);
    await press('r');
    assert.ok(await page.locator('input[name=outcome]').first().isDisabled(), 'The winner was silently restored');
    assert.deepEqual(errors, []);
  } finally {
    await page.close();
    session.child.kill();
  }
}

async function testPreviewAlignment(browser, startServer, example) {
  const file = path.join(example, 'alignment.json');
  const options = [
    { id: 'A', label: 'Rows', image: 'shots/q1-a.png', cost: 'Short caption.' },
    { id: 'B', label: 'Cards', image: 'shots/q1-b.png', cost: 'Each item now has its own area. '.repeat(6) },
    { id: 'C', label: 'Sidebar', image: 'shots/q1-c.png' },
  ];
  const updated = { ...options[0], previous: { image: 'shots/q2-a.png' }, link: 'https://example.org/' };
  const questions = [
    { id: 'items', title: 'Items', options },
    { id: 'mixed', title: 'Updated items', options: [updated, options[1]] },
  ];
  fs.writeFileSync(file, JSON.stringify({ title: 'Alignment', questions }));
  fs.writeFileSync(path.join(example, 'layout.json'), JSON.stringify({ layout: 'focus', sidebar: true, sync: true }));
  const session = await startServer(file, ['--fresh']);
  const page = await browser.newPage();
  page.setDefaultTimeout(5000);
  const bounds = (label) => page.locator('#canvas:not([aria-busy]) img[alt="' + label + '"]').boundingBox();
  try {
    await page.goto(session.url + '#q=1');
    await page.waitForSelector('#canvas:not([aria-busy]) .frame img');
    await page.keyboard.press('a');
    for (const [width, height] of [[1920, 1320], [1100, 730], [390, 760], [310, 760]]) {
      await page.setViewportSize({ width, height });
      await page.keyboard.press('1');
      const first = await bounds('Rows');
      assert.ok(first?.height > 0);
      assert.doesNotMatch(await page.locator('.detail').innerText(), /Each item/);
      await page.locator('[data-do="preview:1"]').click();
      assert.deepEqual(await bounds('Cards'), first, 'A wrapped caption moved or resized the design');
      assert.match(await page.locator('.detail').innerText(), /Each item/);
      await page.keyboard.press(']');
      assert.deepEqual(await bounds('Sidebar'), first, 'An option without a caption moved the design');
      await page.keyboard.press('1');
      assert.deepEqual(await bounds('Rows'), first, 'Returning to the first option moved the design');
    }
    await page.keyboard.press('ArrowRight');
    const revised = await bounds('Rows');
    assert.ok(await page.locator('.versions').isVisible());
    assert.ok(await page.locator('#actions a').isVisible());
    await page.keyboard.press('2');
    assert.deepEqual(await bounds('Cards'), revised, 'Optional controls moved the design');
    assert.equal(await page.getByRole('group', { name: 'Design version' }).count(), 0);
    assert.equal(await page.getByRole('link', { name: 'Open in Paper' }).count(), 0);
  } finally {
    await page.close();
    session.child.kill();
  }
}

async function testSelection(browser, startServer, example) {
  // Exercise three alternatives that all revise the same original, plus a single screen.
  const deck = JSON.parse(fs.readFileSync(path.join(example, 'flow.json'), 'utf8'));
  const question = deck.questions[2];
  question.options.push({ id: 'C', label: 'Sidebar', image: 'shots/q1-c.png' });
  for (const o of question.options) o.previous = { image: 'shots/q1-a.png' };
  deck.questions = [question, deck.questions[3]];
  const file = path.join(example, 'selection.json');
  fs.writeFileSync(file, JSON.stringify(deck));
  fs.writeFileSync(path.join(example, 'layout.json'), JSON.stringify({ layout: 'auto', sidebar: true, sync: true }));
  const session = await startServer(file, ['--fresh']);
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  page.setDefaultTimeout(5000);
  const errors = [];
  page.on('pageerror', (err) => errors.push(err.message));
  const press = (key) => page.keyboard.press(key);
  const click = (action) => page.locator('[data-do="' + action + '"]:visible').click();
  const step = page.locator('.step').first();
  const images = async (...labels) => {
    await page.waitForSelector('#canvas:not([aria-busy]) .frame img');
    assert.deepEqual(await page.locator('.frame img').evaluateAll((imgs) => imgs.map((i) => i.alt)), labels);
  };
  async function saved(pick, decision) {
    await page.waitForFunction(() => document.getElementById('save').textContent === 'Saved');
    const a = JSON.parse(fs.readFileSync(path.join(example, 'selection.answers.json'), 'utf8')).answers[0];
    assert.deepEqual([a.pick, a.decision], [pick, decision]);
    return a;
  }
  try {
    await page.goto(session.url);
    const all = ['Expanded cards', 'Edit drawer', 'Sidebar'];
    await images(...all);
    assert.match(await page.locator('#heading').innerText(), /3 alternatives/);
    await click('select:0');
    await saved('A', 'approved');
    await page.reload();
    await images(...all);
    assert.match(await step.textContent(), /Selected · Expanded cards/);
    await click('preview:1');
    await images('Edit drawer');
    await click('preview:2');
    await images('Sidebar');
    await click('version:before');
    await images('Sidebar (previous)');
    assert.equal(await page.locator('[data-do^="select:"]').count(), 0);
    await click('version:both');
    await images('Sidebar (previous)', 'Sidebar');
    assert.deepEqual(await page.locator('.caption').allTextContents(), ['Original', 'Updated · Sidebar']);
    await click('version:current');
    await images('Sidebar');
    await saved('A', 'approved');
    await press('1');
    await click('select:0');
    await saved(null, 'pending');
    await page.reload();
    await images(...all);
    assert.match(await step.textContent(), /No selection/);
    await press('r');
    assert.ok(await page.locator('input[name=outcome]').first().isDisabled());
    await press('Escape');
    await page.locator('.frame img').nth(1).click();
    await images('Edit drawer');
    await saved(null, 'pending');
    await press('a');
    await saved('B', 'approved');
    await press('3');
    await images('Sidebar');
    assert.match(await step.textContent(), /Selected · Edit drawer/);
    await press('a');
    await saved('C', 'approved');
    await press('a');
    await saved(null, 'pending');
    await click('showAll');
    await images(...all);
    await click('select:1');
    await press('n');
    await page.locator('#message').fill('Keep the icon');
    await page.locator('#request').check();
    await press('Control+Enter');
    await click('approve');
    await saved('B', 'approve-with-changes');
    await click('select:1');
    assert.equal((await saved(null, 'pending')).feedback[0].text, 'Keep the icon');
    await press('ArrowRight');
    await images('Contact form');
    await click('approve');
    await click('approve');
    assert.match(await page.locator('.step').last().innerText(), /Viewed/);
    await press('ArrowLeft');
    await images(...all);
    await page.setViewportSize({ width: 390, height: 740 });
    await page.waitForSelector('#canvas[data-mode=focus] .frame');
    await press('2');
    await images('Edit drawer');
    await click('select:1');
    await saved('B', 'pending');
    assert.equal(await page.locator('#main').evaluate((el) => el.scrollWidth > el.clientWidth), false);
    assert.deepEqual(errors, []);
  } finally {
    await page.close();
    session.child.kill();
  }
}

async function testNavigation(browser, startServer, example) {
  const session = await startServer(path.join(example, 'legacy.json'), ['--fresh']);
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  page.setDefaultTimeout(5000);
  let release;
  const blocked = new Promise((resolve) => (release = resolve));
  try {
    // Hide thumbnails at first so the destination really is uncached.
    await page.route('**/api/state', async (route) => {
      const response = await route.fetch();
      const data = await response.json();
      data.layout = { sidebar: false, layout: 'split' };
      await route.fulfill({ response, json: data });
    });
    await page.goto(session.url + '#q=1');
    const visible = (label) => page.locator('#canvas img[alt="' + label + '"]:visible');
    await visible('Page tree').evaluate((img) => img.decode());
    const held = page.waitForRequest('**/img/**');
    await page.route('**/img/**', async (route) => {
      await blocked;
      await route.continue();
    });
    await page.keyboard.press('ArrowRight');
    await held;
    assert.ok(await visible('Page tree').isVisible(), 'A slow image must not blank the current design');
    await page.keyboard.press('ArrowLeft');
    release();
    await page.keyboard.press('t');
    await page.waitForFunction(() => {
      const thumbs = [...document.querySelectorAll('.step img')];
      return thumbs.length && thumbs.every((img) => img.complete && img.naturalWidth);
    });
    const thumbs = await page.locator('.step img').elementHandles();
    const steps = page.locator('.step');
    assert.ok(await visible('Page tree').isVisible(), 'A late response must not undo Back');
    assert.match(await steps.nth(1).innerText(), /Unseen/);
    assert.deepEqual(await page.locator('.screen-section').allTextContents(), ['Site settings']);
    const expectScreen = async (number, ...labels) => {
      for (const label of labels) await visible(label).waitFor();
      assert.equal(await page.locator('.count').innerText(), number + ' / 5');
      assert.equal(await steps.nth(number - 1).getAttribute('aria-current'), 'step');
      const title = await steps.nth(number - 1).locator('strong').innerText();
      assert.equal(await page.locator('h1').innerText(), title);
    };
    await expectScreen(1, 'Page tree');
    assert.ok(await page.locator('[data-do=prev]').isDisabled());
    await page.keyboard.press('b');
    assert.equal(await page.locator('dialog[open], [data-do=branches], [data-do=fork]').count(), 0);
    await page.keyboard.press('n');
    assert.deepEqual(await page.locator('#scope option').allTextContents(), [
      'This screen',
      'To Address on hover',
      'Entire flow',
    ]);
    await page.keyboard.press('Escape');
    await page.locator('[data-do=next]').click();
    await expectScreen(2, 'Address tooltip');
    await page.keyboard.press('ArrowRight');
    await expectScreen(3, 'Expanded cards', 'Edit drawer');
    await page.keyboard.press('Enter');
    await expectScreen(4, 'Contact form');
    await page.locator('[data-do=next]').click();
    await expectScreen(5, 'New redirect');
    assert.equal(await page.locator('[data-do=next]').innerText(), 'Summary');
    await page.keyboard.press('ArrowRight');
    await page.waitForSelector('#summary .entry');
    assert.equal(await page.locator('.entry').count(), 5);
    await page.keyboard.press('Escape');
    await page.keyboard.press('ArrowLeft');
    await expectScreen(4, 'Contact form');
    await page.locator('[data-do=prev]').click();
    await expectScreen(3, 'Expanded cards', 'Edit drawer');
    await steps.nth(1).click();
    await expectScreen(2, 'Address tooltip');
    await page.keyboard.press('ArrowLeft');
    await expectScreen(1, 'Page tree');
    await page.keyboard.press('g');
    await page.locator('#query').fill('Site settings');
    assert.equal(await page.locator('#results button').count(), 3);
    await page.keyboard.press('Enter');
    await expectScreen(2, 'Address tooltip');
    for (const thumb of thumbs) {
      assert.ok(await thumb.evaluate((img) => img.isConnected && img.complete), 'Thumbnail replaced');
    }
  } finally {
    release();
    await page.close();
    session.child.kill();
  }
}

async function testFeedback(browser, startServer, example) {
  const session = await startServer(path.join(example, 'flow.json'), ['--fresh']);
  const page = await browser.newPage({
    viewport: { width: 1440, height: 900 },
    colorScheme: 'dark',
    reducedMotion: 'no-preference',
  });
  page.setDefaultTimeout(5000);
  const errors = [];
  page.on('pageerror', (err) => errors.push(err.message));
  const press = async (...keys) => {
    for (const key of keys) await page.keyboard.press(key);
  };
  const panel = page.locator('#notes');
  const message = page.locator('#message');
  const request = page.locator('#request');
  const pins = page.locator('#canvas .pin');
  try {
    await page.goto(session.url + '#q=1');
    await page.waitForSelector('.frame img');
    await page.locator('[data-do=notes]').click();
    assert.ok(await message.evaluate((el) => el === document.activeElement));
    assert.equal(await request.isChecked(), false);
    const hint = panel.locator('#feedback-hint');
    await hint.waitFor({ state: 'visible' });
    await panel.evaluate((el) => Promise.all(el.getAnimations().map((a) => a.finished)));
    assert.match(await hint.textContent(), /acts on every note, even if you approve/);
    await message.fill('A general note');
    await press('Control+Enter');
    await press('p', 'd', 'd', 'Enter');
    await message.fill('Move this');
    await press('Tab', 'Space');
    assert.ok(await request.isChecked());
    await press('Control+Enter', 'p', 'a', 'a', 'Enter');
    await message.fill('Keep this');
    await press('Control+Enter');
    await panel.waitFor({ state: 'hidden' });
    assert.deepEqual(await pins.allTextContents(), ['1', '2']);
    const footerHeight = await page.locator('#actions').evaluate((el) => el.offsetHeight);
    await panel.evaluate((el) => {
      el.addEventListener('transitionstart', (e) => {
        if (e.target === el && e.propertyName === 'width') el.dataset.moving = 'true';
      });
    });
    await pins.first().click();
    await page.waitForSelector('#notes[data-moving] .note.selected');
    await panel.evaluate((el) => Promise.all(el.getAnimations().map((a) => a.finished)));
    assert.equal(await page.locator('#actions').evaluate((el) => el.offsetHeight), footerHeight);
    assert.equal(await message.count(), 0, 'Reading a pin should not start an edit');
    assert.equal(await panel.locator('.selected p').innerText(), 'Move this');
    await panel.locator('.selected [data-do^="edit:"]').click();
    assert.ok(await request.isChecked());
    await request.uncheck();
    await message.fill('A revised note');
    await press('Control+Enter');
    assert.deepEqual(await pins.allTextContents(), ['1', '2']);
    assert.equal(await panel.locator('.selected p').innerText(), 'A revised note');
    assert.equal(await panel.locator('.selected strong').innerText(), 'Note');
    await panel.locator('.locate').last().click();
    assert.equal(await page.locator('.pin.selected').innerText(), '2');
    await press('Escape');
    await panel.waitFor({ state: 'hidden' });
    await page.emulateMedia({ reducedMotion: 'reduce', colorScheme: 'light' });
    await page.setViewportSize({ width: 720, height: 520 });
    await pins.first().focus();
    await press('Enter');
    assert.equal(await panel.evaluate((el) => el.getAnimations().length), 0);
    await press('Enter');
    assert.equal(await message.inputValue(), 'A revised note');
    await request.check();
    await press('Control+Enter', 'Escape', 'r');
    assert.equal(await page.locator('input[value=approve-with-changes]').count(), 1);
    assert.match(await page.locator('#summary').innerText(), /acts on every note and pin/);
    await page.locator('.report-header button').filter({ hasText: 'Unseen' }).click();
    assert.equal(await page.locator('h1').innerText(), 'Address on hover');
    await page.locator('.count').click();
    await press('ArrowDown', 'ArrowDown', 'ArrowDown', 'ArrowUp', 'ArrowUp', 'Enter');
    assert.equal(await page.locator('h1').innerText(), 'Organize pages');
    await page.waitForFunction(() => document.getElementById('save').textContent === 'Saved');
    await page.reload();
    await page.waitForSelector('.pin.request');
    await press('c');
    assert.deepEqual(await panel.locator('.note p').allTextContents(), [
      'A general note',
      'A revised note',
      'Keep this',
    ]);
    await press('n');
    await page.locator('#scope').selectOption({ label: 'Entire flow' });
    await message.fill('A flow note');
    await press('Control+Enter');
    const remove = (text) =>
      panel.locator('.note').filter({ hasText: text }).getByRole('button', { name: 'Remove' });
    await remove('A revised note').click();
    assert.equal(await page.locator('dialog[open]').count(), 0);
    assert.deepEqual(await pins.allTextContents(), ['1']);
    assert.equal(await pins.first().getAttribute('title'), 'Keep this');
    await remove('A flow note').press('Enter');
    await remove('A general note').click();
    assert.deepEqual(await panel.locator('.note p').allTextContents(), ['Keep this']);
    await page.waitForFunction(() => document.getElementById('save').textContent === 'Saved');
    await page.reload();
    await page.waitForSelector('.pin');
    await press('c');
    assert.deepEqual(await panel.locator('.note p').allTextContents(), ['Keep this']);
    await press('Escape', 'a', 'n');
    await message.fill('I need to see how this is edited');
    await press('Control+Enter', 'ArrowRight', 'ArrowRight', '2', 'a', 'r');
    const summary = page.locator('#summary');
    assert.match(await summary.innerText(), /I need to see how this is edited/);
    assert.match(await summary.innerText(), /acts on every note and pin/);
    await summary.locator('input[value=approved]').check();
    await summary.locator('#ack').check();
    await summary.locator('#send').click();
    await page.waitForSelector('text=Review sent');
    const submitted = JSON.parse((await session.exitPromise).stdout);
    assert.equal(submitted.review.outcome, 'approved');
    assert.equal(submitted.answers[0].decision, 'approved');
    assert.deepEqual(submitted.answers[0].feedback.map((f) => [f.kind, f.scope, f.text]), [
      ['comment', 'point', 'Keep this'],
      ['comment', 'screen', 'I need to see how this is edited'],
    ]);
    assert.deepEqual(errors, []);
  } finally {
    await page.close();
    session.child.kill();
  }
}

export async function testViewer(startServer, example) {
  const playwright = createRequire(import.meta.url)('playwright');
  for (const engine of ['chromium', 'webkit']) {
    const browser = await playwright[engine].launch({headless:true});
    try {
      await checkMotion(browser, startServer, example);
      console.log('Animated comparisons and keyboard submission passed in ' + engine);
      await testRevisions(browser, startServer, example);
      console.log('Linked rounds and restart passed in ' + engine);
      await testNavigation(browser, startServer, example);
      console.log('Navigation and image continuity passed in ' + engine);
      await testFeedback(browser, startServer, example);
      console.log('Feedback, pin navigation and panel motion passed in ' + engine);
      await testPreviewAlignment(browser, startServer, example);
      console.log('Preview alignment passed in ' + engine);
      await testSelection(browser, startServer, example);
      console.log('Previews, version controls and reversible selections passed in ' + engine);
      for (const name of ['flow', 'deck']) {
        const session = await startServer(path.join(example, name + '.json'), ['--fresh']);
        try {
          const page = await browser.newPage({
            viewport: name === 'flow' ? { width: 1440, height: 900 } : { width: 720, height: 520 },
          });
          const errors = [];
          page.on('pageerror', (err) => errors.push(err.message));
          page.setDefaultTimeout(5000);
          const press = async (...keys) => {
            for (const key of keys) await page.keyboard.press(key);
          };
          const type = (text) => page.keyboard.type(text);
          async function tabTo(selector) {
            for (let i = 0; i < 20; i++) {
              if (await page.evaluate((s) => document.activeElement.matches(s), selector)) return;
              await press('Tab');
            }
            assert.fail('Could not reach ' + selector + ' with Tab');
          }
          const checkTitle = async (title) => assert.match(await page.locator('h1').innerText(), title);
          await page.goto(session.url);
          await page.waitForSelector('.frame img');
          if (name === 'flow') {
            await checkTitle(/Business details/);
            const surface = () =>
              page.locator('header').evaluate((el) => getComputedStyle(el).borderBottomColor);
            const light = await surface();
            await page.emulateMedia({ colorScheme: 'dark' });
            assert.notEqual(await surface(), light);
            await press('z', 'd', 'd');
            await page.waitForSelector('#canvas:not([aria-busy]) .frame');
            assert.equal(await page.locator('.frame').count(), 2);
            await press('Shift+ArrowDown', 'Shift+ArrowRight');
            await page.waitForFunction(() => {
              const [left, right] = document.querySelectorAll('.viewport');
              return (
                left.scrollTop > 0 &&
                left.scrollTop === right.scrollTop &&
                left.scrollLeft === right.scrollLeft
              );
            });
            await press('0', 'Space', 'ArrowLeft', 'Escape');
            await checkTitle(/Edit navigation/);
            assert.doesNotMatch(await page.locator('#options').innerText(), /Recommended/);
            await press('m');
            assert.match(await page.locator('#options').innerText(), /Recommended/);
            await press('m', ']');
            assert.equal(await page.locator('.choicebar [aria-pressed=true]').count(), 0);
            await press('2', 'a', 'l', 'r');
            assert.ok(await page.locator('input[name=outcome]').first().isDisabled());
            await press('Escape', 'l', 'p', 'd', 'w', 'Enter');
            await type('Check spacing');
            await press('Control+Enter');
            await page.locator('.pin:visible').waitFor();
            await press('n', 'Shift+Tab', 'e', 'd', 'Tab');
            await type('Are links clear?');
            await page.waitForFunction(() => document.getElementById('save').textContent === 'Saved');
            await page.reload();
            assert.equal(await page.locator('#message').inputValue(), 'Are links clear?');
            await press('Escape', 'ArrowLeft');
            await checkTitle(/Address on hover/);
            await press('ArrowLeft');
            await checkTitle(/Organize pages/);
            await press('x');
            await type('Move logo');
            await press('Control+Enter', 'a', 'g');
            await type('Business');
            await press('Enter');
            await checkTitle(/Business/);
            await press('r', 'n');
            await type('Overall feedback');
            await press('Control+Enter');
            assert.match(await page.locator('#summary').innerText(), /Overall feedback/);
            await tabTo('input[name=outcome]');
            await press('Space');
            assert.ok(await page.locator('#send').isDisabled());
            await press('Tab', 'Space');
            assert.ok(await page.locator('#send').isEnabled());
          } else {
            await press('2', 'a', 'ArrowRight', 'x');
            await type('Neither');
            await press('Escape', 'ArrowRight', '4', 'a', 'v', 't', 'l', 'r');
            assert.equal(await page.locator('.entry').count(), 4);
            await tabTo('input[value=revise]');
            await press('Space');
          }
          await press('Control+Enter');
          await page.waitForSelector('text=Review sent');
          const { code, stdout } = await session.exitPromise;
          assert.equal(code, 0);
          assert.deepEqual(errors, []);
          const { review, answers } = JSON.parse(stdout);
          if (name === 'flow') {
            assert.equal(review.outcome, 'approve-with-changes');
            assert.equal(review.feedback[0].scope, 'flow');
            assert.equal(answers[0].feedback[0].kind, 'request');
            assert.equal(answers[2].feedback[0].scope, 'point');
            assert.equal(answers[2].feedback[0].optionId, 'B');
            assert.equal(answers[2].feedback[1].scope, 'option');
            assert.equal(answers[2].feedback[1].text, 'Are links clear?');
          } else {
            assert.equal(review.outcome, 'revise');
            assert.equal(answers[0].pick, 'B');
            assert.equal(answers[1].decision, 'rejected');
          }
          console.log('Keyboard walkthrough passed in ' + engine + ' · ' + name);
          await page.close();
        } finally {
          session.child.kill();
        }
      }
    } finally {
      await browser.close();
    }
  }
}

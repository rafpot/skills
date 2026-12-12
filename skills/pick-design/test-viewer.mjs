// Optional interaction tests. Keep the viewer and the default CI suite dependency-free.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import path from 'node:path';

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
    assert.deepEqual(errors, []);
  } finally {
    await page.close();
    session.child.kill();
  }
}

export async function testViewer(startServer, example) {
  const playwright = createRequire(import.meta.url)('playwright');
  for (const engine of ['chromium', 'webkit']) {
    const browser = await playwright[engine].launch();
    try {
      await testNavigation(browser, startServer, example);
      console.log('Navigation and image continuity passed in ' + engine);
      await testFeedback(browser, startServer, example);
      console.log('Feedback, pin navigation and panel motion passed in ' + engine);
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
            await press('2', 'l', 'r');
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
            await press('2', 'ArrowRight', 'x');
            await type('Neither');
            await press('Escape', 'ArrowRight', '4', 'v', 't', 'l', 'r');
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

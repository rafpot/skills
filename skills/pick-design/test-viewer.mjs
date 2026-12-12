// Optional interaction tests. Keep the viewer and the default CI suite dependency-free.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import path from 'node:path';

export async function testViewer(startServer, example) {
  const playwright = createRequire(import.meta.url)('playwright');
  for (const engine of ['chromium', 'webkit']) {
    const browser = await playwright[engine].launch();
    try {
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
            assert.ok(await page.locator('.pin').isVisible());
            await press('n', 'Shift+Tab', 'e', 'd', 'Tab');
            await type('Are links clear?');
            await page.waitForFunction(() => document.getElementById('save').textContent === 'Saved');
            await page.reload();
            assert.equal(await page.locator('#message').inputValue(), 'Are links clear?');
            await press('Escape', 'ArrowLeft', 'b', 'Enter');
            await checkTitle(/Address on hover/);
            await press('ArrowRight');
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

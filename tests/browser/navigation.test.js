/* Navigation and accessibility: Back button, the Channels menu, keyboard use, reduced motion, error states. */
'use strict';
const { test, assert, isolate, watchErrors } = require('./harness');

async function open(browser, base, opts = {}, stubs = {}) {
  const ctx = await browser.newContext(opts);
  await isolate(ctx);
  for (const [glob, reply] of Object.entries(stubs)) await ctx.route(glob, r => r.fulfill(reply));
  const page = await ctx.newPage();
  const errors = watchErrors(page);
  await page.goto(base);
  return { ctx, page, errors };
}

test('nav: the browser Back button returns to the room and stays on the site', async ({ browser, base }) => {
  const { ctx, page, errors } = await open(browser, base);
  await page.click('.hotspot[data-view="forum"]');
  await page.waitForSelector('#view-forum.active');
  assert.ok(page.url().endsWith('#forum'));
  await page.evaluate(() => document.querySelector('.tab[data-view="shop"]').click());
  await page.waitForSelector('#view-shop.active');
  await page.goBack();
  await page.waitForSelector('#terminal', { state: 'hidden' });
  assert.ok(page.url().startsWith(base), 'Back left the site');
  assert.ok(!new URL(page.url()).hash, 'hash should be cleared in the room');
  await page.goForward();
  await page.waitForSelector('#view-shop.active');
  // The on-screen Room button goes back the same way. (Pause: the Forward navigation settles asynchronously.)
  await page.waitForTimeout(300);
  await page.click('#backBtn');
  await page.waitForSelector('#terminal', { state: 'hidden' });
  assert.deepStrictEqual(errors, [], errors.join(' | '));
  await ctx.close();
});

test('nav: every section is reachable from the Channels menu and the All sections button', async ({ browser, base }) => {
  const { ctx, page, errors } = await open(browser, base, { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  await page.click('#allSectionsBtn');
  await page.waitForSelector('#channelMenu.open');
  const tabs = await page.$$eval('#channelMenu .tab', t => t.map(x => x.dataset.view));
  for (const v of ['dashboard', 'log', 'prompt', 'reference', 'conversation', 'music', 'writing', 'photo', 'youtube', 'forum', 'shop', 'support', 'stats', 'glossary', 'genealogy', 'import']) assert.ok(tabs.includes(v), `${v} missing from the menu`);
  await page.click('#channelMenu .tab[data-view="shop"]');
  await page.waitForSelector('#view-shop.active');
  assert.ok(!(await page.isVisible('#channelMenu')), 'menu should close after choosing');
  assert.strictEqual(await page.getAttribute('#channelMenu .tab[data-view="shop"]', 'aria-current'), 'page');
  await page.click('#menuBtn');
  assert.strictEqual(await page.getAttribute('#menuBtn', 'aria-expanded'), 'true');
  await page.keyboard.press('Escape');
  assert.ok(!(await page.isVisible('#channelMenu')));
  assert.deepStrictEqual(errors, [], errors.join(' | '));
  await ctx.close();
});

test('a11y: the room works from the keyboard with visible focus', async ({ browser, base }) => {
  const { ctx, page, errors } = await open(browser, base);
  let found = null;
  for (let i = 0; i < 40 && !found; i++) {
    await page.keyboard.press('Tab');
    found = await page.evaluate(() => document.activeElement.matches('.hotspot[data-view="log"]') ? document.activeElement.getAttribute('aria-label') : null);
  }
  assert.ok(found, 'could not Tab to the lab notebook');
  const outline = await page.evaluate(() => { const s = getComputedStyle(document.activeElement); return s.outlineStyle !== 'none' || s.boxShadow !== 'none'; });
  assert.ok(outline, 'focused object has no visible focus indicator');
  await page.keyboard.press('Enter');
  await page.waitForSelector('#view-collection.active');
  await page.keyboard.press('Escape');
  await page.waitForSelector('#terminal', { state: 'hidden' });
  assert.ok(await page.evaluate(() => document.activeElement.matches('.hotspot[data-view="log"]')), 'focus did not return to the object');
  // Buttons inside the screen show focus too.
  await page.click('.hotspot[data-view="dashboard"]');
  await page.focus('#backBtn');
  await page.keyboard.press('Shift+Tab'); await page.keyboard.press('Tab');
  assert.notStrictEqual(await page.evaluate(() => getComputedStyle(document.activeElement).outlineStyle), 'none');
  // The hidden terminal still runs commands (its form gained a submit button).
  await page.keyboard.press('Escape');
  await page.keyboard.press('`');
  await page.waitForSelector('#termDialog[open]');
  await page.fill('#termIn', 'whoami');
  await page.keyboard.press('Enter');
  await page.waitForFunction(() => /whoami/.test(document.querySelector('#termOut').textContent));
  assert.deepStrictEqual(errors, [], errors.join(' | '));
  await ctx.close();
});

test('a11y: reduced motion turns off zoom and animation', async ({ browser, base }) => {
  const { ctx, page, errors } = await open(browser, base, { reducedMotion: 'reduce' });
  await page.click('.hotspot[data-view="dashboard"]');
  await page.waitForSelector('#view-dashboard.active');
  const r = await page.evaluate(() => ({ zoom: getComputedStyle(document.querySelector('#scene')).getPropertyValue('--zoom').trim(), anim: getComputedStyle(document.querySelector('.tv')).animationName }));
  assert.strictEqual(r.zoom, '1');
  assert.strictEqual(r.anim, 'none');
  assert.deepStrictEqual(errors, [], errors.join(' | '));
  await ctx.close();
});

test('states: sections say so when their data cannot load', async ({ browser, base }) => {
  const fail = { status: 500, body: 'down' };
  const { ctx, page } = await open(browser, base, {}, { '**/data/forum.json': fail, '**/data/shop.json': fail, '**/data/photo.json': fail });
  await page.goto(`${base}#forum`); await page.reload();
  await page.waitForFunction(() => /could not load/.test(document.querySelector('#forumBody').textContent));
  await page.goto(`${base}#shop`); await page.reload();
  await page.waitForFunction(() => /could not load/.test(document.querySelector('#shopEmpty').textContent) && !document.querySelector('#shopEmpty').hidden);
  await page.goto(`${base}#photo`); await page.reload();
  await page.waitForFunction(() => /could not load/.test(document.querySelector('#photoGear').textContent));
  await ctx.close();
});

/* The room loads, every object opens its section, and nothing overflows on a phone. */
'use strict';
const { test, assert, isolate, watchErrors } = require('./harness');

for (const [label, opts] of [['desktop', { viewport: { width: 1280, height: 800 } }], ['phone', { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true }]]) {
  test(`room: every object opens its section (${label})`, async ({ browser, base }) => {
    const ctx = await browser.newContext(opts);
    await isolate(ctx);
    const page = await ctx.newPage();
    const errors = watchErrors(page);
    await page.goto(base);
    const spots = await page.$$eval('.hotspot[data-view]', els => els.map(e => ({ view: e.dataset.view, label: e.getAttribute('aria-label') })));
    assert.ok(spots.length >= 18, `expected the room's objects, found ${spots.length}`);
    for (const [i, s] of spots.entries()) {
      await page.evaluate(n => document.querySelectorAll('.hotspot[data-view]')[n].click(), i);
      const want = ['log', 'prompt', 'reference', 'conversation', 'music', 'writing'].includes(s.view) ? 'collection' : s.view;
      await page.waitForSelector(`#view-${want}.active`, { timeout: 3000 });
      assert.ok(await page.isVisible('#terminal'), `${s.label}: the screen did not open`);
      await page.keyboard.press('Escape');
      await page.waitForSelector('#terminal', { state: 'hidden', timeout: 3000 });
    }
    assert.deepStrictEqual(errors, [], 'page errors: ' + errors.join(' | '));
    await ctx.close();
  });

  test(`layout: no sideways scrolling inside sections (${label})`, async ({ browser, base }) => {
    const ctx = await browser.newContext(opts);
    await isolate(ctx);
    const page = await ctx.newPage();
    const errors = watchErrors(page);
    const views = ['dashboard', 'log', 'conversation', 'music', 'stats', 'glossary', 'genealogy', 'photo', 'shop', 'forum', 'youtube', 'support', 'import'];
    const wide = [];
    for (const v of views) {
      await page.goto(`${base}#${v}`);
      await page.reload();
      await page.waitForTimeout(250);
      const over = await page.evaluate(() => { const s = document.querySelector('#screen'); return s ? s.scrollWidth - s.clientWidth : 0; });
      if (over > 2) wide.push(`${v}: ${over}px`);
      const docOver = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      if (docOver > 2) wide.push(`${v} (page): ${docOver}px`);
    }
    assert.deepStrictEqual(wide, [], 'overflow: ' + wide.join(', '));
    assert.deepStrictEqual(errors, [], 'page errors: ' + errors.join(' | '));
    await ctx.close();
  });
}

test('direct links open the right section', async ({ browser, base }) => {
  const ctx = await browser.newContext();
  await isolate(ctx);
  const page = await ctx.newPage();
  const errors = watchErrors(page);
  for (const [hash, view] of [['dashboard', 'dashboard'], ['log', 'collection'], ['forum', 'forum'], ['shop', 'shop'], ['photo', 'photo'], ['youtube', 'youtube'], ['glossary', 'glossary'], ['import', 'import']]) {
    await page.goto(`${base}#${hash}`);
    await page.reload();
    await page.waitForSelector(`#view-${view}.active`, { timeout: 3000 });
  }
  assert.deepStrictEqual(errors, [], 'page errors: ' + errors.join(' | '));
  await ctx.close();
});

test('performance: map outlines load only when the Field Log map is shown', async ({ browser, base }) => {
  const ctx = await browser.newContext();
  await isolate(ctx);
  const page = await ctx.newPage();
  const errors = watchErrors(page);
  const loaded = [];
  page.on('request', r => loaded.push(r.url()));
  await page.goto(base);
  await page.waitForTimeout(500);
  assert.ok(!loaded.some(u => u.endsWith('/js/usmap.js')), 'usmap.js loaded on the front page');
  assert.strictEqual(loaded.filter(u => u.endsWith('/data/links.json')).length, 1, 'links.json should be fetched once');
  await page.goto(`${base}#stats`); await page.reload();
  await page.waitForSelector('#flMap', { state: 'attached' });
  await page.evaluate(() => document.querySelector('#flMap').scrollIntoView());
  await page.waitForFunction(() => document.querySelectorAll('#flMap .fl-states path').length > 40, null, { timeout: 8000 });
  assert.deepStrictEqual(errors, [], errors.join(' | '));
  await ctx.close();
});

test('seo: metadata, robots, sitemap and the 404 page', async ({ browser, base }) => {
  const ctx = await browser.newContext();
  await isolate(ctx);
  const page = await ctx.newPage();
  const errors = watchErrors(page);
  await page.goto(base);
  for (const sel of ['meta[name="description"]', 'link[rel="canonical"]', 'meta[property="og:image"]', 'meta[property="og:title"]', 'meta[name="twitter:card"]']) assert.ok(await page.$(sel), `${sel} missing`);
  const canonical = await page.getAttribute('link[rel="canonical"]', 'href');
  assert.strictEqual(await page.getAttribute('meta[property="og:url"]', 'content'), canonical);
  const robots = await (await page.request.get(`${base}robots.txt`)).text();
  assert.match(robots, /Sitemap: .*sitemap\.xml/);
  const sitemap = await (await page.request.get(`${base}sitemap.xml`)).text();
  assert.ok(sitemap.includes(`<loc>${canonical}</loc>`));
  const res = await page.goto(`${base}the_users_room/no/such/page`);
  assert.strictEqual(res.status(), 404);
  assert.match(await page.textContent('h1'), /No signal/);
  assert.ok(await page.evaluate(() => getComputedStyle(document.body).backgroundColor !== 'rgba(0, 0, 0, 0)'), '404 page has no styles');
  assert.deepStrictEqual(errors, [], errors.join(' | '));
  await ctx.close();
});

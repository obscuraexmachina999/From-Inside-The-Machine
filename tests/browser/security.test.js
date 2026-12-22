/* The Content Security Policy is in place, nothing on the page breaks it, and every embed is sandboxed. */
'use strict';
const { test, assert, isolate, watchErrors } = require('./harness');

test('security: CSP present and no violations while using embeds and previews', async ({ browser, base }) => {
  const ctx = await browser.newContext();
  await isolate(ctx);
  // The TV gets its own programming: the owner's live programming may be empty at any time.
  const tv = { version: 1, channels: [{ id: 'test', name: 'Test', enabled: true, rotation: 'manual', onAir: 'p1', programs: [{ id: 'p1', url: 'https://www.youtube.com/watch?v=AAAAAAAAAAA', title: 'Test program' }] }] };
  await ctx.route(u => u.hostname !== 'api.github.com' && u.pathname.endsWith('/data/tv.json'), r => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(tv) }));
  const page = await ctx.newPage();
  const errors = watchErrors(page);
  const violations = [];
  await page.exposeFunction('__cspViolation', v => violations.push(v));
  await page.addInitScript(() => document.addEventListener('securitypolicyviolation', e => window.__cspViolation(`${e.violatedDirective} ${e.blockedURI}`)));
  await page.goto(base);
  const csp = await page.getAttribute('meta[http-equiv="Content-Security-Policy"]', 'content');
  assert.match(csp, /script-src 'self'/);
  assert.match(csp, /object-src 'none'/);
  // YouTube embed
  await page.goto(`${base}#youtube`); await page.reload();
  await page.waitForSelector('#tubePlay', { timeout: 5000 });
  await page.click('#tubePlay');
  await page.waitForSelector('#tubeScreen iframe');
  assert.match(await page.getAttribute('#tubeScreen iframe', 'sandbox'), /allow-scripts/);
  assert.match(await page.getAttribute('#tubeScreen iframe', 'src'), /^https:\/\/www\.youtube-nocookie\.com\/embed\//);
  // Ko-fi and Substack embeds
  await page.goto(`${base}#support`); await page.reload();
  await page.waitForSelector('#subscribeEmbed iframe');
  await page.click('[data-support="donate"]');
  await page.waitForSelector('#donateEmbed iframe');
  for (const sel of ['#subscribeEmbed iframe', '#donateEmbed iframe']) assert.ok(await page.getAttribute(sel, 'sandbox'), `${sel} is not sandboxed`);
  // Cookbook embed: same origin as the site, so it must not get allow-same-origin
  await page.goto(`${base}#photo`); await page.reload();
  await page.click('[data-photo="recipes"]');
  await page.waitForSelector('#photoRecipes iframe');
  assert.doesNotMatch(await page.getAttribute('#photoRecipes iframe', 'sandbox'), /allow-same-origin/);
  // A link preview picture from another site, which then fails to load and is removed
  await page.goto(`${base}#reference`); await page.reload();
  await page.evaluate(() => {
    const l = JSON.parse(localStorage.getItem('fitm.journal.v1') || '{"version":1,"entries":[]}');
    l.entries.push({ id: 'pv', type: 'reference', title: 'With preview', date: '2026-12-01', body: '', url: 'https://example.com/a', preview: { image: 'https://example.com/broken.jpg', title: 't', site: 's', for: 'https://example.com/a' }, tags: [] });
    localStorage.setItem('fitm.journal.v1', JSON.stringify(l));
  });
  await page.reload();
  await page.waitForTimeout(500);
  assert.strictEqual(await page.$('.card[data-open="pv"] img'), null, 'broken preview image was not removed');
  assert.deepStrictEqual(violations, [], 'CSP violations: ' + violations.join(', '));
  assert.deepStrictEqual(errors, [], errors.join(' | '));
  await ctx.close();
});

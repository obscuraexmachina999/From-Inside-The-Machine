/* Regression tests for the independent review's two findings:
 * 1. a stale local copy must not overwrite a newer live version that changed BEFORE the review began
 *    (the commit-time check only covers changes made after it began);
 * 2. the review must show every piece of content in full, with no length cut-off.
 * The browser sees an older copy of the site (as GitHub Pages lags, or a tab left open), while the fake GitHub
 * API already holds the newer version. */
'use strict';
const fs = require('fs');
const path = require('path');
const { test, assert, isolate, watchErrors, mockGitHub } = require('./harness');

const ROOT = path.resolve(__dirname, '../..');
const TOKEN = 'github_pat_TEST' + 'a'.repeat(30);
const T0 = '2026-12-01T00:00:00.000Z', T_LOCAL = '2026-12-10T00:00:00.000Z', T_LIVE = '2026-12-15T00:00:00.000Z';
const entry = (id, title, body, extra = {}) => ({ id, type: 'log', title, date: '2026-12-01', body, tags: [], createdAt: T0, updatedAt: T0, ...extra });
const repoFile = f => fs.readFileSync(path.join(ROOT, 'data', f), 'utf8');
function repoFiles() {
  const files = {};
  for (const f of fs.readdirSync(path.join(ROOT, 'data'))) files[`data/${f}`] = repoFile(f);
  return files;
}

/** Owner page whose browser has `entries` and `storage`, and which is served `pagesJournal` as the site's copy. */
async function ownerPage(browser, base, gh, { entries, pagesJournal, storage = {} }) {
  const ctx = await browser.newContext();
  await isolate(ctx);
  await ctx.route('https://api.github.com/**', gh.handler);
  await ctx.route('**/data/journal.json', r => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(pagesJournal) }));
  await ctx.addInitScript(([tok, list, items]) => {
    if (sessionStorage.getItem('test.init')) return;
    sessionStorage.setItem('test.init', '1');
    localStorage.setItem('fitm.owner.on', '1');
    sessionStorage.setItem('fitm.owner.token', tok);
    localStorage.setItem('fitm.journal.v1', JSON.stringify({ version: 1, entries: list }));
    for (const [k, v] of Object.entries(items)) localStorage.setItem(k, v);
  }, [TOKEN, entries, storage]);
  const page = await ctx.newPage();
  const dialogs = [];
  page.on('dialog', d => { dialogs.push(d.message()); d.accept(); });
  const errors = watchErrors(page);
  await page.goto(`${base}#import`);
  await page.waitForSelector('#ownerPanel:not([hidden])');
  return { ctx, page, errors, dialogs };
}
async function openReview(page) {
  await page.click('#ownerPublishBtn');
  await page.waitForSelector('#publishReview[open]');
}
async function publishNow(page) {
  await page.click('#prGo');
  await page.waitForFunction(() => /Published|Nothing was published|Could not/.test(document.querySelector('#ownerStatus').textContent));
  return page.textContent('#ownerStatus');
}
const row = (page, title) => page.locator('#prBody .pr-list > li', { hasText: title });
/** Open a collapsed full-text block and return its text once it has been filled in. */
async function readBlock(details) {
  await details.locator('summary').click();
  const pre = await details.locator('pre').elementHandle();
  await pre.evaluateHandle(el => new Promise(res => { const ok = () => el.textContent && res(); ok(); new MutationObserver(ok).observe(el, { childList: true, characterData: true, subtree: true }); }));
  return pre.textContent();
}

/* ---------- journal ---------- */
const A0 = entry('ea', 'Entry A', 'original A'), B0 = entry('eb', 'Entry B', 'original B');
const F0 = entry('ef', 'Entry F', 'original F'), G0 = entry('eg', 'Entry G', 'original G');
const oldSite = { version: 1, entries: [A0, B0, F0, G0] };
// On GitHub, before the owner opened the review: A and B were edited elsewhere, F and G were taken off.
const liveSite = { version: 1, entries: [{ ...A0, body: 'newer A from another device', updatedAt: T_LIVE }, { ...B0, body: 'newer B from another device', updatedAt: T_LIVE }] };
const pub = (e, extra = {}) => ({ ...e, origin: 'published', pubUpdatedAt: T0, visibility: 'public', ...extra });
const browserEntries = [
  pub(A0, { body: 'stale local edit of A', updatedAt: T_LOCAL }),   // edited here, from the old live version
  pub(B0),                                                            // untouched copy of the old live version
  pub(F0),                                                            // untouched; taken off the live site since
  pub(G0, { body: 'local edit of G', updatedAt: T_LOCAL }),           // edited here; taken off the live site since
  entry('ed', 'Entry D', 'brand new here', { visibility: 'public', createdAt: T_LOCAL, updatedAt: T_LOCAL }),
];
function journalGh() {
  const files = repoFiles();
  files['data/journal.json'] = JSON.stringify(liveSite, null, 2) + '\n';
  return mockGitHub(files);
}
const published = gh => JSON.parse(gh.lastCommit.files['data/journal.json']).entries;

test('stale: journal copies older than the live site never overwrite it unless the owner chooses to', async ({ browser, base }) => {
  const gh = journalGh();
  const { ctx, page, errors, dialogs } = await ownerPage(browser, base, gh, { entries: browserEntries, pagesJournal: oldSite });
  await openReview(page);
  const titles = await page.$$eval('#prBody .pr-list > li .pr-pick strong', s => s.map(x => x.textContent));
  assert.ok(!titles.includes('Entry B'), 'an untouched stale copy was offered: it would revert the newer live entry');
  assert.ok(!titles.includes('Entry F'), 'an entry taken off the live site was offered back');
  assert.ok(titles.includes('Entry D'), 'the genuinely new entry is missing');
  assert.strictEqual(await row(page, 'Entry D').locator('input[data-pr-entry]').isChecked(), true);
  for (const t of ['Entry A', 'Entry G']) {
    assert.strictEqual(await row(page, t).locator('input[data-pr-entry]').isChecked(), false, `${t} conflicts and must start unticked`);
    assert.strictEqual(await row(page, t).locator('.pr-warn').count(), 1, `${t} has no conflict warning`);
  }
  assert.match(await row(page, 'Entry A').locator('.pr-warn').textContent(), /newer version/);
  assert.match(await row(page, 'Entry G').locator('.pr-warn').textContent(), /taken off the live site/);
  // The owner can read the live version they would be replacing.
  const live = row(page, 'Entry A').locator('details.pr-raw', { hasText: 'live site now' });
  assert.match(await readBlock(live), /newer A from another device/);
  // Publishing with the defaults keeps every newer live version.
  assert.match(await publishNow(page), /Published/);
  const out = published(gh);
  assert.deepStrictEqual(out.map(e => e.id), ['ea', 'eb', 'ed']);
  assert.strictEqual(out[0].body, 'newer A from another device', 'the stale local edit replaced the newer live entry');
  assert.strictEqual(out[1].body, 'newer B from another device', 'the untouched stale copy replaced the newer live entry');
  assert.deepStrictEqual(dialogs, [], 'no overwrite was chosen, so no overwrite warning should appear');
  assert.deepStrictEqual(errors, [], errors.join(' | '));
  await ctx.close();
});

test('stale: choosing to replace a newer live entry asks first, then does it', async ({ browser, base }) => {
  const gh = journalGh();
  const { ctx, page, errors, dialogs } = await ownerPage(browser, base, gh, { entries: browserEntries, pagesJournal: oldSite });
  await openReview(page);
  await row(page, 'Entry A').locator('input[data-pr-entry]').check();
  assert.match(await publishNow(page), /Published/);
  assert.strictEqual(dialogs.length, 1, 'replacing a newer live entry must be confirmed');
  assert.match(dialogs[0], /newer on the live site/);
  const out = published(gh);
  assert.strictEqual(out.find(e => e.id === 'ea').body, 'stale local edit of A');
  assert.strictEqual(out.find(e => e.id === 'eb').body, 'newer B from another device');
  assert.deepStrictEqual(errors, [], errors.join(' | '));
  await ctx.close();
});

/* ---------- other files (glossary as the example) ---------- */
const glossary0 = JSON.parse(repoFile('glossary.json'));
const [g0, g1, g2, g3] = glossary0.glossary;
function glossaryCase() {
  const live = { ...glossary0, glossary: glossary0.glossary.filter(t => t.id !== g1.id).map(t =>
    t.id === g0.id ? { ...t, definition: 'Live edit 0' } : t.id === g3.id ? { ...t, definition: 'Live edit 3' } : t) };
  const files = repoFiles();
  files['data/glossary.json'] = JSON.stringify(live, null, 2) + '\n';
  const mine = glossary0.glossary.map(t => ({ ...t, origin: 'published' }));
  mine[2] = { ...g2, definition: 'Local edit 2', origin: 'local' };
  mine[3] = { ...g3, definition: 'Local edit 3', origin: 'local' };
  const storage = {
    'fitm.extras.v1': JSON.stringify({ datasets: [], glossary: mine, lineage: [], deleted: [] }),
    'fitm.owner.base': JSON.stringify({ 'data/glossary.json': repoFile('glossary.json') }),   // last published from this browser
  };
  return { gh: mockGitHub(files), storage };
}
const glossaryOut = gh => new Map(JSON.parse(gh.lastCommit.files['data/glossary.json']).glossary.map(t => [t.id, t]));

test('stale: other pages merge item by item; live-only changes stay, conflicts keep the live version', async ({ browser, base }) => {
  const { gh, storage } = glossaryCase();
  // The datasets and genealogy in this browser are empty, which differs from the live site; untick those rows.
  const { ctx, page, errors, dialogs } = await ownerPage(browser, base, gh, { entries: [], pagesJournal: { version: 1, entries: [] }, storage });
  await openReview(page);
  const g = row(page, 'glossary.json');
  assert.match(await g.locator('.pr-warn').textContent(), new RegExp(`${g3.term}`), 'the item changed in both places is not flagged');
  assert.strictEqual(await g.locator('input[data-pr-over]').isChecked(), false);
  assert.match(await g.locator('p.muted').first().textContent(), new RegExp(`${g0.term}.*${g1.term}|${g1.term}.*${g0.term}`), 'live-only changes are not listed as kept');
  for (const other of await page.$$('#prBody input[data-pr-file]')) {
    const name = await other.evaluate(el => el.closest('li').querySelector('strong').textContent);
    if (name !== 'glossary.json' && await other.isChecked()) await other.uncheck();
  }
  assert.match(await publishNow(page), /Published/);
  const out = glossaryOut(gh);
  assert.strictEqual(out.get(g0.id).definition, 'Live edit 0', 'a live-only edit was reverted by the stale copy');
  assert.ok(!out.has(g1.id), 'a term deleted on the live site was brought back');
  assert.strictEqual(out.get(g2.id).definition, 'Local edit 2', 'the local-only edit was lost');
  assert.strictEqual(out.get(g3.id).definition, 'Live edit 3', 'the conflicting live edit was overwritten without being chosen');
  assert.deepStrictEqual(dialogs, []);
  const savedBase = await page.evaluate(() => JSON.parse(localStorage.getItem('fitm.owner.base'))['data/glossary.json']);
  assert.strictEqual(savedBase, gh.lastCommit.files['data/glossary.json'], 'the base was not moved to what was published');
  assert.deepStrictEqual(errors, [], errors.join(' | '));
  await ctx.close();
});

test('stale: replacing conflicting items on other pages is a separate, confirmed choice', async ({ browser, base }) => {
  const { gh, storage } = glossaryCase();
  const { ctx, page, errors, dialogs } = await ownerPage(browser, base, gh, { entries: [], pagesJournal: { version: 1, entries: [] }, storage });
  await openReview(page);
  await row(page, 'glossary.json').locator('input[data-pr-over]').check();
  for (const other of await page.$$('#prBody input[data-pr-file]')) {
    const name = await other.evaluate(el => el.closest('li').querySelector('strong').textContent);
    if (name !== 'glossary.json' && await other.isChecked()) await other.uncheck();
  }
  assert.match(await publishNow(page), /Published/);
  assert.strictEqual(dialogs.length, 1);
  const out = glossaryOut(gh);
  assert.strictEqual(out.get(g3.id).definition, 'Local edit 3');
  assert.strictEqual(out.get(g0.id).definition, 'Live edit 0', 'replacing conflicts must not revert live-only edits');
  assert.deepStrictEqual(errors, [], errors.join(' | '));
  await ctx.close();
});

test('stale: without a record of the last published version, differences are conflicts, not silent overwrites', async ({ browser, base }) => {
  const { gh, storage } = glossaryCase();
  delete storage['fitm.owner.base'];
  const { ctx, page, errors } = await ownerPage(browser, base, gh, { entries: [], pagesJournal: { version: 1, entries: [] }, storage });
  await openReview(page);
  const warn = await row(page, 'glossary.json').locator('.pr-warn').textContent();
  assert.match(warn, /no record/);
  for (const t of [g0, g1, g2, g3]) assert.ok(warn.includes(t.term), `${t.term} should be listed as undecidable`);
  assert.deepStrictEqual(errors, [], errors.join(' | '));
  await ctx.close();
});

/* ---------- complete inspection ---------- */
test('review: every entry, field, file and photo can be read in full before publishing', async ({ browser, base }) => {
  const long = 'Long body line.\n'.repeat(4000) + 'END-OF-BODY-MARKER';
  const big = entry('ebig', 'Very long entry', long, {
    visibility: 'public', createdAt: T_LOCAL, updatedAt: T_LOCAL, outcome: 'OUTCOME-MARKER',
    messages: [{ role: 'user', text: 'MESSAGE-MARKER ' + 'x'.repeat(6000) }],
  });
  const shop = JSON.parse(repoFile('shop.json'));
  const jpeg = fs.readFileSync(path.join(ROOT, 'tests/fixtures/photo-as-text.log')).toString('base64');
  const storage = { 'fitm.shop.v1': JSON.stringify({ products: [...shop.products, { id: 'newthing', name: 'New thing', kind: 'physical', condition: 'new', price: 5, shipping: 1, description: 'D'.repeat(3900) + 'DESC-END', images: [`data:image/jpeg;base64,${jpeg}`] }], updatedAt: '2999-01-01T00:00:00.000Z' }), 'fitm.owner.base': JSON.stringify({ 'data/shop.json': repoFile('shop.json') }) };
  const gh = mockGitHub(repoFiles());
  const { ctx, page, errors } = await ownerPage(browser, base, gh, { entries: [big], pagesJournal: { version: 1, entries: [] }, storage });
  await openReview(page);
  const r = row(page, 'Very long entry');
  await r.locator('details > summary', { hasText: 'exactly what will be public' }).click();
  const shown = await r.locator('pre.pr-text').first().textContent();
  assert.ok(shown.length >= long.length, `the body was cut: ${shown.length} of ${long.length} characters shown`);
  assert.ok(shown.includes('END-OF-BODY-MARKER') && shown.includes('OUTCOME-MARKER'));
  const raw = r.locator('details.pr-raw', { hasText: 'Every field' });
  const fields = JSON.parse(await readBlock(raw));
  assert.strictEqual(fields.body, long);
  assert.strictEqual(fields.messages[0].text.length, 'MESSAGE-MARKER '.length + 6000, 'transcript messages are not shown in full');
  const s = row(page, 'shop.json');
  const whole = s.locator('details.pr-raw', { hasText: 'whole file' });
  const file = JSON.parse(await readBlock(whole));
  assert.ok(file.products.some(p => p.description.endsWith('DESC-END')), 'the shop file is not shown in full');
  // What is shown is exactly what is sent.
  for (const el of await page.$$('#prBody input[data-pr-file]')) {
    const name = await el.evaluate(x => x.closest('li').querySelector('strong').textContent);
    if (name !== 'shop.json' && await el.isChecked()) await el.uncheck();
  }
  assert.strictEqual(await page.locator('#prBody .pr-photos img').count(), 1, 'the new photo is not shown');
  assert.ok(await page.locator('#prBody .pr-photos img').evaluate(img => img.complete && img.naturalWidth > 0), 'the photo preview does not display');
  assert.match(await publishNow(page), /Published/);
  assert.strictEqual(gh.lastCommit.files['data/shop.json'], JSON.stringify(file, null, 2) + '\n', 'the published shop file differs from the one shown');
  assert.strictEqual(JSON.parse(gh.lastCommit.files['data/journal.json']).entries.find(e => e.id === 'ebig').body, long, 'the long entry was not published whole');
  assert.deepStrictEqual(errors, [], errors.join(' | '));
  await ctx.close();
});

test('stale: edge cases (no timestamps on the live entry, a file not on the live site yet)', async ({ browser, base }) => {
  const files = repoFiles();
  delete files['data/stats.json'];   // first publish of a page: there is nothing live to protect
  const gh = mockGitHub(files);
  const { ctx, page, errors } = await ownerPage(browser, base, gh, { entries: [], pagesJournal: { version: 1, entries: [] } });
  const offered = await page.evaluate(() => {
    const { journalChanges } = window.Owner._test;
    const live = { id: 'x', type: 'log', title: 'X', date: '2026-12-01', body: 'changed on the live site, no timestamps', tags: [] };
    const mine = { ...live, body: 'old copy', origin: 'published', pubUpdatedAt: '2026-12-01T00:00:00.000Z', updatedAt: '2026-12-01T00:00:00.000Z', visibility: 'public' };
    return journalChanges([mine], [live], new Set());
  });
  assert.deepStrictEqual(offered, [], 'an untouched copy was offered over a live entry without timestamps');
  await openReview(page);
  const s = row(page, 'stats.json');
  assert.strictEqual(await s.locator('.pr-warn').count(), 0, 'a file not on the live site yet was treated as a conflict');
  assert.strictEqual(await s.locator('input[data-pr-file]').isChecked(), true);
  const shown = JSON.parse(await readBlock(s.locator('details.pr-raw', { hasText: 'whole file' })));
  assert.ok(shown.datasets.length > 0, 'the new file would be published empty');
  assert.deepStrictEqual(errors, [], errors.join(' | '));
  await ctx.close();
});

/* Returning visitors: the published journal is merged on every visit without touching local work. */
'use strict';
const { test, assert, isolate, watchErrors } = require('./harness');

const e = (id, body, upd) => ({ id, type: 'log', title: `Entry ${id}`, date: '2026-12-01', body, tags: [], createdAt: '2026-12-01T00:00:00.000Z', updatedAt: upd || '2026-12-01T00:00:00.000Z' });

async function visitor(browser, base) {
  const ctx = await browser.newContext();
  await isolate(ctx);
  let published = { version: 1, entries: [] };
  await ctx.route('**/data/journal.json', r => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(published) }));
  const page = await ctx.newPage();
  page.on('dialog', d => d.accept());
  const errors = watchErrors(page);
  const visit = async data => { published = data; await page.goto(`${base}#log`); await page.reload(); await page.waitForTimeout(400); };
  const stored = () => page.evaluate(() => JSON.parse(localStorage.getItem('fitm.journal.v1') || '{"entries":[]}').entries);
  return { ctx, page, errors, visit, stored };
}

test('sync: returning visitors get edits and removals from the live site', async ({ browser, base }) => {
  const v = await visitor(browser, base);
  await v.visit({ version: 1, entries: [e('a', 'one'), e('b', 'two'), e('c', 'three')] });
  assert.deepStrictEqual((await v.stored()).map(x => x.id).sort(), ['a', 'b', 'c']);
  await v.visit({ version: 1, entries: [e('a', 'one, corrected', '2026-12-05T00:00:00.000Z'), e('c', 'three'), e('d', 'four')] });
  const s = await v.stored();
  assert.deepStrictEqual(s.map(x => x.id).sort(), ['a', 'c', 'd'], 'removed entry b should be gone, new entry d added');
  assert.strictEqual(s.find(x => x.id === 'a').body, 'one, corrected', 'edited entry was not updated');
  assert.deepStrictEqual(v.errors, [], v.errors.join(' | '));
  await v.ctx.close();
});

test('sync: local entries and local edits survive, deleted published entries stay deleted', async ({ browser, base }) => {
  const v = await visitor(browser, base);
  await v.visit({ version: 1, entries: [e('a', 'one'), e('b', 'two')] });
  // The visitor writes their own entry, edits published entry a, and deletes published entry b.
  await v.page.evaluate(() => {
    const l = JSON.parse(localStorage.getItem('fitm.journal.v1'));
    l.entries.push({ id: 'mine', type: 'log', title: 'My own note', date: '2026-12-03', body: 'local only', tags: [], visibility: 'private', createdAt: '2026-12-03T00:00:00.000Z', updatedAt: '2026-12-03T00:00:00.000Z' });
    const a = l.entries.find(x => x.id === 'a'); a.body = 'my edit'; a.updatedAt = '2026-12-04T00:00:00.000Z';
    localStorage.setItem('fitm.journal.v1', JSON.stringify(l));
  });
  await v.page.reload();
  await v.page.evaluate(() => { document.querySelector('[data-open="b"]').click(); });
  await v.page.click('#viewerEdit');
  await v.page.click('#deleteEntryBtn');
  await v.visit({ version: 1, entries: [e('a', 'site edit', '2026-12-06T00:00:00.000Z'), e('b', 'two')] });
  const s = await v.stored();
  assert.deepStrictEqual(s.map(x => x.id).sort(), ['a', 'mine'], 'deleted entry came back, or local entry lost');
  assert.strictEqual(s.find(x => x.id === 'a').body, 'my edit', 'local edit was overwritten');
  assert.strictEqual(s.find(x => x.id === 'mine').body, 'local only');
  // The site removes a: the visitor's edited copy is kept as a draft.
  await v.visit({ version: 1, entries: [] });
  const s2 = await v.stored();
  assert.deepStrictEqual(s2.map(x => x.id).sort(), ['a', 'mine']);
  assert.strictEqual(s2.find(x => x.id === 'a').visibility, 'draft');
  assert.deepStrictEqual(v.errors, [], v.errors.join(' | '));
  await v.ctx.close();
});

test('sync: browsers from before sync tracking are brought up to date', async ({ browser, base }) => {
  const v = await visitor(browser, base);
  // Saved by the old version: no origin field, an out-of-date copy of a published entry.
  await v.page.goto(base);
  await v.page.evaluate(old => localStorage.setItem('fitm.journal.v1', JSON.stringify({ version: 1, entries: old })), [e('a', 'old text'), e('b', 'same')]);
  await v.visit({ version: 1, entries: [e('a', 'new text', '2026-12-09T00:00:00.000Z'), e('b', 'same')] });
  const s = await v.stored();
  assert.strictEqual(s.find(x => x.id === 'a').body, 'new text');
  assert.ok(s.every(x => x.origin === 'published'), 'legacy copies were not linked to the published file');
  assert.deepStrictEqual(v.errors, [], v.errors.join(' | '));
  await v.ctx.close();
});

test('sync: a journal from a newer page version is left alone', async ({ browser, base }) => {
  const v = await visitor(browser, base);
  await v.visit({ version: 1, entries: [e('a', 'one')] });
  await v.visit({ version: 2, entries: [] });
  assert.deepStrictEqual((await v.stored()).map(x => x.id), ['a']);
  await v.ctx.close();
});

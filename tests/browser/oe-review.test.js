/* Owner editors, review round 2: the advanced (raw JSON) editor publishes only through the reviewed workflow
 * (OE-01); the shop reconciles its draft with what was actually committed (OE-02); a merged file that breaks its
 * schema or its rules (a forum post on a board removed elsewhere) is blocked before committing (OE-03).
 * Fake GitHub, test token, no network. */
'use strict';
const fs = require('fs');
const path = require('path');
const { test, assert, isolate, watchErrors, mockGitHub } = require('./harness');
const { validate } = require('../lib/schema');

const ROOT = path.resolve(__dirname, '../..');
const TOKEN = 'github_pat_TEST' + 'b'.repeat(30);
const read = f => fs.readFileSync(path.join(ROOT, f), 'utf8');
const live = f => JSON.parse(read(f));
const schema = name => JSON.parse(read(`schemas/${name}.schema.json`));
const text = o => JSON.stringify(o, null, 2) + '\n';
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAgAAAAICAIAAABLbSncAAAAEklEQVR4nGP8z8DAwMDAxMDAAAAoBQEDa1N5WwAAAABJRU5ErkJggg==', 'base64');
function repoFiles() {
  const files = {};
  for (const f of fs.readdirSync(path.join(ROOT, 'data'))) files[`data/${f}`] = read(`data/${f}`);
  return files;
}

async function ownerContext(browser, gh) {
  const ctx = await browser.newContext();
  await isolate(ctx);
  await ctx.route('https://api.github.com/**', gh.handler);
  await ctx.addInitScript(tok => {
    if (window.top !== window || sessionStorage.getItem('test.init')) return;
    sessionStorage.setItem('test.init', '1');
    localStorage.setItem('fitm.owner.on', '1'); sessionStorage.setItem('fitm.owner.token', tok);
  }, TOKEN);
  return ctx;
}
async function openPage(ctx, base, hash) {
  const page = await ctx.newPage();
  const dialogs = [];
  page.on('dialog', d => { dialogs.push(d.message()); d.accept(); });
  const errors = watchErrors(page);
  await page.goto(`${base}#${hash}`);
  return { page, dialogs, errors };
}
async function review(page, base, only) {
  await page.goto(`${base}#import`);
  await page.click('#ownerPublishBtn');
  await page.waitForSelector('#publishReview[open]');
  for (const el of await page.$$('#prBody input[data-pr-file]')) {
    const name = await el.evaluate(x => x.closest('li').querySelector('strong').textContent);
    if (!only.includes(name) && await el.isChecked()) await el.uncheck();
  }
  for (const el of await page.$$('#prBody input[data-pr-entry]')) if (await el.isChecked()) await el.uncheck();
  return name => page.locator('#prBody .pr-list > li', { hasText: name });
}
async function publish(page) {
  await page.click('#prGo');
  await page.waitForFunction(() => /Published|Nothing|Could not/.test(document.querySelector('#ownerStatus').textContent));
  return page.textContent('#ownerStatus');
}
async function rawLoad(page, base, file) {
  await page.goto(`${base}#import`);
  await page.locator('#ownerPanel details', { hasText: 'Advanced' }).evaluate(d => { d.open = true; });
  await page.selectOption('#ownerFile', file);
  await page.click('#ownerLoad');
  await page.waitForFunction(() => /Loaded/.test(document.querySelector('#ownerStatus').textContent));
  return JSON.parse(await page.inputValue('#ownerJson'));
}
async function rawSave(page, obj) {
  await page.fill('#ownerJson', typeof obj === 'string' ? obj : text(obj));
  await page.click('#ownerSaveFile');
  await page.waitForFunction(() => !document.querySelector('#ownerSaveFile').disabled && /\S/.test(document.querySelector('#ownerStatus').textContent) && !/…$/.test(document.querySelector('#ownerStatus').textContent));
  return page.textContent('#ownerStatus');
}
const drafts = page => page.evaluate(() => JSON.parse(localStorage.getItem('fitm.pages.v1') || '{}'));
const shopDraft = page => page.evaluate(() => JSON.parse(localStorage.getItem('fitm.shop.v1') || 'null'));

/* ---------- OE-01 ---------- */

test('OE-01: the advanced JSON editor never commits by itself; its edit goes through the review', async ({ browser, base }) => {
  const files = repoFiles();
  const gh = mockGitHub(files);
  const ctx = await ownerContext(browser, gh);
  const { page, errors } = await openPage(ctx, base, 'import');
  const F = 'data/photo.json';
  const obj = await rawLoad(page, base, F);
  obj.images = 31337;
  const msg = await rawSave(page, obj);
  assert.strictEqual(gh.patches.length, 0, 'the advanced editor committed without the review');
  assert.match(msg, /review/i);
  assert.strictEqual((await drafts(page))[F].data.images, 31337, 'the edit is not waiting as a draft');
  // The section previews it like any other draft.
  await page.goto(`${base}#photo`);
  await page.click('[data-photo="stats"]');
  assert.match(await page.textContent('#photoStats'), /31,337/);
  const row = await review(page, base, ['photo.json']);
  assert.strictEqual(await row('photo.json').count(), 1);
  assert.match(await publish(page), /Published/);
  assert.strictEqual(gh.patches.length, 1);
  assert.deepStrictEqual(gh.patches[0].force, false);
  assert.deepStrictEqual(JSON.parse(gh.lastCommit.files[F]), { ...live(F), images: 31337 });
  assert.deepStrictEqual(errors, [], errors.join(' | '));
  await ctx.close();
});

test('OE-01: the advanced editor refuses what breaks the schema or the rules, and other paths', async ({ browser, base }) => {
  const files = repoFiles();
  const gh = mockGitHub(files);
  const ctx = await ownerContext(browser, gh);
  const { page, errors } = await openPage(ctx, base, 'import');
  // Only the section files can be chosen: not the journal, the shop (its own editors handle photos), code or config.
  assert.deepStrictEqual(await page.$$eval('#ownerFile option', o => o.map(x => x.value)), ['data/photo.json', 'data/links.json', 'data/secret.json', 'data/forum.json']);
  // Schema: a wrong type, an unknown key, a non-https link.
  const photo = await rawLoad(page, base, 'data/photo.json');
  for (const [bad, why] of [[{ ...photo, images: -4 }, /images/], [{ ...photo, gear: 'lots' }, /gear/], [{ ...photo, script: '<script>' }, /script/], [{ ...photo, cookbook: 'javascript:alert(1)' }, /cookbook|https/i]]) {
    const msg = await rawSave(page, bad);
    assert.match(msg, /Not saved/, `accepted: ${JSON.stringify(bad).slice(0, 80)}`);
    assert.match(msg, why);
  }
  assert.match(await rawSave(page, '[1, 2]'), /Not saved/);
  assert.match(await rawSave(page, '{ nope'), /Not saved|valid JSON/);
  // Rules: a post on a board that does not exist, two boards with one id.
  const forum = await rawLoad(page, base, 'data/forum.json');
  const orphan = { ...forum, posts: [...forum.posts, { id: 'lost', board: 'nowhere', title: 'Lost post', date: '2027-01-01', pinned: true, body: 'x' }] };
  assert.match(await rawSave(page, orphan), /Not saved[\s\S]*Lost post[\s\S]*board/);
  const dup = { ...forum, boards: [...forum.boards, { ...forum.boards[0], name: 'Copy' }] };
  assert.match(await rawSave(page, dup), /Not saved[\s\S]*already uses this id/);
  // A path that is not offered (a tampered menu) is refused before anything is read or saved.
  for (const p of ['data/journal.json', 'js/app.js', '.github/workflows/validate.yml', 'data/shop.json', 'data/../index.html']) {
    await page.evaluate(v => { const s = document.querySelector('#ownerFile'); s.add(new Option(v, v)); s.value = v; }, p);
    await page.fill('#ownerJson', '{}');
    await page.click('#ownerSaveFile');
    assert.match(await page.textContent('#ownerStatus'), /cannot be edited here|Load first/, p);
    await page.click('#ownerLoad');
    assert.match(await page.textContent('#ownerStatus'), /cannot be edited here/, p);
  }
  assert.deepStrictEqual(await drafts(page), {}, 'something was saved');
  assert.strictEqual(gh.patches.length, 0, 'something was committed');
  assert.deepStrictEqual(errors, [], errors.join(' | '));
  await ctx.close();
});

test('OE-01: an advanced edit made from an older load keeps what changed on the live site since', async ({ browser, base }) => {
  const files = repoFiles();
  const gh = mockGitHub(files);
  const ctx = await ownerContext(browser, gh);
  const { page, errors } = await openPage(ctx, base, 'import');
  const F = 'links.json', P = `data/${F}`;
  const obj = await rawLoad(page, base, P);
  // Someone publishes a change elsewhere after the load.
  gh.push({ [P]: text({ ...live(P), tumblr: 'https://www.tumblr.com/elsewhere' }) });
  obj.github = 'https://github.com/raw-edit';
  assert.match(await rawSave(page, obj), /review/i);
  const row = await review(page, base, [F]);
  assert.strictEqual(await row(F).locator('.pr-warn').count(), 0, 'an ordinary change was shown as a conflict');
  assert.match(await publish(page), /Published/);
  const out = JSON.parse(gh.lastCommit.files[P]);
  assert.strictEqual(out.tumblr, 'https://www.tumblr.com/elsewhere', 'the live change was overwritten by the older load');
  assert.strictEqual(out.github, 'https://github.com/raw-edit');
  // Both sides changed the same link: a conflict, and the live version stays unless the owner chooses otherwise.
  const again = await rawLoad(page, base, P);
  gh.push({ [P]: text({ ...out, github: 'https://github.com/live-side' }) });
  assert.match(await rawSave(page, { ...again, github: 'https://github.com/raw-side' }), /review/i);
  const row2 = await review(page, base, [F]);
  assert.match(await row2(F).locator('.pr-warn').textContent(), /github/);
  assert.strictEqual(await row2(F).locator('input[data-pr-file]').isDisabled(), true, 'with the live version kept there is nothing to publish');
  assert.deepStrictEqual(errors, [], errors.join(' | '));
  await ctx.close();
});

/* ---------- OE-02 ---------- */

async function addProduct(page, name, photo) {
  await page.click('#shopAdd');
  await page.fill('#productForm [name=name]', name);
  await page.fill('#productForm [name=price]', '12');
  if (photo) { await page.setInputFiles('#productFiles', { name: 'p.png', mimeType: 'image/png', buffer: PNG }); await page.waitForSelector('#productPhotos img'); }
  await page.click('#productForm [type=submit]');
  await page.waitForSelector('#productDialog', { state: 'hidden' });
}
async function setShopSettings(page, { paypal, contact }) {
  await page.click('#shopSettings');
  if (paypal != null) await page.fill('#shopSettingsForm [name=paypal]', paypal);
  if (contact != null) await page.fill('#shopSettingsForm [name=contact]', contact);
  await page.click('#shopSettingsForm [type=submit]');
  await page.waitForSelector('#shopSettingsDialog', { state: 'hidden' });
}
async function deleteProduct(page, id) {
  await page.click(`.listing[data-listing="${id}"]`);
  await page.click(`#listingDialog [data-edit-product="${id}"]`);
  await page.click('#productDelete');
}
const S = 'data/shop.json';
const pick = l => l.map(x => [x.id, x.name, x.price, x.images]);

test('OE-02: the shop draft is reconciled with the commit: edits, deletions and reverts made in another tab during the review are kept', async ({ browser, base }) => {
  const files = repoFiles();
  const gh = mockGitHub(files);
  const ctx = await ownerContext(browser, gh);
  const A = await openPage(ctx, base, 'shop');
  await A.page.waitForSelector('.listing[data-listing]');
  await addProduct(A.page, 'Test lens cap', true);
  await setShopSettings(A.page, { paypal: 'https://paypal.me/OperatorTest' });
  const order = (await shopDraft(A.page)).products.map(p => p.id);
  await review(A.page, base, ['shop.json']);
  // Meanwhile, in another tab: undo the PayPal link and take an old listing down.
  const B = await openPage(ctx, base, 'shop');
  await B.page.waitForSelector('.listing[data-listing]');
  await setShopSettings(B.page, { paypal: '' });
  const gone = live(S).products[1].id;
  await deleteProduct(B.page, gone);
  assert.ok(!(await shopDraft(B.page)).products.some(p => p.id === gone));
  assert.match(await publish(A.page), /Published/);
  // What went out is what was reviewed: the new listing first, its photo uploaded once, the PayPal link set.
  const out = JSON.parse(gh.lastCommit.files[S]);
  assert.deepStrictEqual(validate(schema('shop'), out), []);
  assert.deepStrictEqual(out.products.map(p => p.id), order, 'the order changed');
  assert.strictEqual(out.paypal, 'https://paypal.me/OperatorTest');
  const photo = out.products[0].images[0];
  assert.match(photo, /^assets\/shop\/.+\.jpg$/);
  const blobs = gh.trees[gh.lastCommit.tree].tree.filter(e => e.sha).map(e => e.path);
  assert.deepStrictEqual(blobs, [photo]);
  // The draft keeps the other tab's work and takes the rest from the commit.
  const d = await shopDraft(A.page);
  assert.ok(d, 'the draft with the other tab\'s changes was dropped');
  assert.strictEqual(d.settings.paypal, '', 'the revert made during the review was lost');
  assert.ok(!d.products.some(p => p.id === gone), 'the deletion made during the review was lost');
  assert.deepStrictEqual(d.products[0].images, [photo], 'the published photo is still kept as a data: copy (it would be uploaded again)');
  assert.deepStrictEqual(d.products.map(p => p.id), order.filter(id => id !== gone));
  // The next review sends exactly those changes, and no photo again.
  const row = await review(A.page, base, ['shop.json']);
  assert.strictEqual(await row('shop.json').locator('.pr-warn').count(), 0, 'the reconciled draft shows a conflict');
  assert.match(await publish(A.page), /Published/);
  const out2 = JSON.parse(gh.lastCommit.files[S]);
  assert.strictEqual(out2.paypal, '');
  assert.deepStrictEqual(pick(out2.products), pick(out.products.filter(p => p.id !== gone)));
  assert.deepStrictEqual(gh.trees[gh.lastCommit.tree].tree.filter(e => e.sha), [], 'a photo was uploaded twice');
  // The photo still shows in this browser while the live site catches up.
  await A.page.goto(`${base}#shop`);
  await A.page.waitForSelector('.listing[data-listing]');
  assert.deepStrictEqual([...A.errors, ...B.errors], []);
  await ctx.close();
});

test('OE-02: a shop conflict left on the live version keeps this browser\'s change as a draft', async ({ browser, base }) => {
  const files = repoFiles();
  const gh = mockGitHub(files);
  const ctx = await ownerContext(browser, gh);
  const A = await openPage(ctx, base, 'shop');
  await A.page.waitForSelector('.listing[data-listing]');
  await setShopSettings(A.page, { contact: 'https://example.com/contact-here', paypal: 'https://paypal.me/OperatorTest' });
  // On the live site meanwhile: a different contact (a conflict) and a listing renamed (not touched here).
  const L = live(S);
  gh.push({ [S]: text({ ...L, contact: 'https://example.com/contact-live', products: L.products.map((p, i) => (i === 2 ? { ...p, name: 'Renamed on the live site' } : p)) }) });
  const row = await review(A.page, base, ['shop.json']);
  assert.match(await row('shop.json').locator('.pr-warn').textContent(), /contact/);
  assert.match(await publish(A.page), /Published/);
  const out = JSON.parse(gh.lastCommit.files[S]);
  assert.strictEqual(out.contact, 'https://example.com/contact-live', 'the live contact was replaced without being asked');
  assert.strictEqual(out.paypal, 'https://paypal.me/OperatorTest');
  const d = await shopDraft(A.page);
  assert.ok(d, 'the unpublished contact change was thrown away');
  assert.strictEqual(d.settings.contact, 'https://example.com/contact-here');
  assert.strictEqual(d.settings.paypal, 'https://paypal.me/OperatorTest');
  assert.strictEqual(d.products[2].name, 'Renamed on the live site', 'the draft kept a stale copy instead of what was committed');
  // Still a conflict next time (not silently treated as a stale copy).
  const row2 = await review(A.page, base, ['shop.json']);
  assert.match(await row2('shop.json').locator('.pr-warn').textContent(), /contact/);
  assert.deepStrictEqual(A.errors, []);
  await ctx.close();
});

test('OE-02: when storage is full after publishing, the shop says so and keeps the draft in this tab', async ({ browser, base }) => {
  const files = repoFiles();
  const gh = mockGitHub(files);
  const ctx = await ownerContext(browser, gh);
  const A = await openPage(ctx, base, 'shop');
  await A.page.waitForSelector('.listing[data-listing]');
  await setShopSettings(A.page, { paypal: 'https://paypal.me/OperatorTest', contact: 'https://example.com/contact-here' });
  gh.push({ [S]: text({ ...live(S), contact: 'https://example.com/contact-live' }) });   // left on the live version
  await review(A.page, base, ['shop.json']);
  await A.page.evaluate(() => { const real = Storage.prototype.setItem; Storage.prototype.setItem = function (k, v) { if (k === 'fitm.shop.v1') throw new DOMException('full', 'QuotaExceededError'); return real.call(this, k, v); }; });
  assert.match(await publish(A.page), /Published/);
  assert.match(await A.page.textContent('#ownerStatus'), /Published[\s\S]*could not update its shop draft/);
  assert.match(await A.page.getAttribute('#ownerStatus', 'class'), /bad/);
  // The change that did not go out is still in this tab.
  await A.page.goto(`${base}#shop`);   // a hash change in the same document: the tab is not reloaded
  await A.page.click('#shopSettings');
  assert.strictEqual(await A.page.inputValue('#shopSettingsForm [name=contact]'), 'https://example.com/contact-here');
  assert.deepStrictEqual(A.errors, []);
  await ctx.close();
});

/* ---------- OE-03 ---------- */

test('OE-03: a forum post on a board removed elsewhere is blocked before committing, with a way to fix it', async ({ browser, base }) => {
  const files = repoFiles();
  const gh = mockGitHub(files);
  const ctx = await ownerContext(browser, gh);
  const { page, errors } = await openPage(ctx, base, 'forum');
  const F = 'data/forum.json', L = live(F);
  await page.waitForSelector('[data-pe-file="data/forum.json"] .pe-form');
  // A new pinned post on the Lobby board, saved as a draft…
  const drafted = { ...L, posts: [...L.posts, { id: 'lobby-hello', board: 'lobby', title: 'Hello lobby', date: '2027-01-02', pinned: true, body: 'Hi.' }] };
  await page.evaluate(([d, b]) => localStorage.setItem('fitm.pages.v1', JSON.stringify({ 'data/forum.json': { data: d, base: b, editedAt: new Date().toISOString() } })), [drafted, L]);
  // …while the Lobby board is removed on the live site.
  gh.push({ [F]: text({ ...L, boards: L.boards.filter(b => b.id !== 'lobby') }) });
  const row = await review(page, base, ['forum.json']);
  const warn = await row('forum.json').locator('.pr-bad').textContent();
  assert.match(warn, /Hello lobby/);
  assert.match(warn, /board/i);
  assert.match(warn, /Forum editor/);
  assert.strictEqual(await row('forum.json').locator('input[data-pr-file]').isDisabled(), true);
  assert.strictEqual(await row('forum.json').locator('input[data-pr-file]').isChecked(), false);
  // Even if the box is forced on, the final check refuses to commit it.
  await page.evaluate(() => { const b = document.querySelector('#prBody li.pr-invalid input[data-pr-file]'); b.disabled = false; b.click(); });
  await page.evaluate(() => { document.querySelector('#prGo').disabled = false; });
  const msg = await publish(page);
  assert.match(msg, /Nothing was published[\s\S]*forum\.json/);
  assert.strictEqual(gh.patches.length, 0, 'an invalid forum file was committed');
  // The draft is untouched, so the owner can fix it (move the post to another board) and publish.
  assert.strictEqual((await drafts(page))[F].data.posts.at(-1).board, 'lobby');
  assert.deepStrictEqual(errors, [], errors.join(' | '));
  await ctx.close();
});

test('OE-03: boards added on both sides with one id stay one board; the merged file is checked and valid', async ({ browser, base }) => {
  const files = repoFiles();
  const gh = mockGitHub(files);
  const ctx = await ownerContext(browser, gh);
  const { page, errors } = await openPage(ctx, base, 'forum');
  const F = 'data/forum.json', L = live(F);
  await page.waitForSelector('[data-pe-file="data/forum.json"] .pe-form');
  const mine = { id: 'night-shift', name: 'Night Shift (mine)', tag: '', blurb: '', access: 'open' };
  const theirs = { ...mine, name: 'Night Shift (live)' };
  const drafted = { ...L, boards: [...L.boards, mine], posts: [...L.posts, { id: 'late', board: 'night-shift', title: 'Late', date: '2027-01-02', pinned: true, body: '' }] };
  await page.evaluate(([d, b]) => localStorage.setItem('fitm.pages.v1', JSON.stringify({ 'data/forum.json': { data: d, base: b, editedAt: new Date().toISOString() } })), [drafted, L]);
  gh.push({ [F]: text({ ...L, boards: [...L.boards, theirs] }) });
  const row = await review(page, base, ['forum.json']);
  assert.match(await row('forum.json').locator('.pr-warn').textContent(), /Night Shift/);
  assert.strictEqual(await row('forum.json').locator('.pr-bad').count(), 0);
  assert.match(await publish(page), /Published/);
  const out = JSON.parse(gh.lastCommit.files[F]);
  assert.deepStrictEqual(validate(schema('forum'), out), []);
  assert.strictEqual(out.boards.filter(b => b.id === 'night-shift').length, 1);
  assert.strictEqual(out.boards.find(b => b.id === 'night-shift').name, 'Night Shift (live)');
  assert.strictEqual(new Set(out.posts.map(p => p.id)).size, out.posts.length);
  assert.ok(out.posts.every(p => out.boards.some(b => b.id === p.board)), 'a post points at a missing board');
  assert.deepStrictEqual(errors, [], errors.join(' | '));
  await ctx.close();
});

test('OE-03: a file that breaks its schema after merging is blocked, whichever module made it', async ({ browser, base }) => {
  const files = repoFiles();
  const gh = mockGitHub(files);
  const ctx = await ownerContext(browser, gh);
  const { page, errors } = await openPage(ctx, base, 'photo');
  const F = 'data/photo.json', L = live(F);
  await page.waitForSelector('[data-pe-file="data/photo.json"] .pe-form');
  // A draft written by an older version (or a hand edit) with a value the schema refuses.
  await page.evaluate(([d, b]) => localStorage.setItem('fitm.pages.v1', JSON.stringify({ 'data/photo.json': { data: d, base: b, editedAt: new Date().toISOString() } })), [{ ...L, images: -1 }, L]);
  const row = await review(page, base, ['photo.json']);
  assert.match(await row('photo.json').locator('.pr-bad').textContent(), /images/);
  assert.strictEqual(await row('photo.json').locator('input[data-pr-file]').isDisabled(), true);
  assert.strictEqual(gh.patches.length, 0);
  assert.deepStrictEqual(errors, [], errors.join(' | '));
  await ctx.close();
});

/* OE-04: neither the advanced JSON editor nor a section's form replaces unpublished work that changed after it was
 * loaded (in another tab, by the other editor, a discard, a revert or a publish) without an explicit choice, and
 * what the owner typed is kept. Fake GitHub, test token, no network. */
'use strict';
const fs = require('fs');
const path = require('path');
const { test, assert, isolate, watchErrors, mockGitHub } = require('./harness');

const ROOT = path.resolve(__dirname, '../..');
const TOKEN = 'github_pat_TEST' + 'c'.repeat(30);
const read = f => fs.readFileSync(path.join(ROOT, f), 'utf8');
const live = f => JSON.parse(read(f));
const text = o => JSON.stringify(o, null, 2) + '\n';
const F = 'data/photo.json', ED = `[data-pe-file="${F}"]`;
function repoFiles() {
  const files = {};
  for (const f of fs.readdirSync(path.join(ROOT, 'data'))) files[`data/${f}`] = read(`data/${f}`);
  return files;
}

async function ownerContext(browser) {
  const gh = mockGitHub(repoFiles());
  const ctx = await browser.newContext();
  await isolate(ctx);
  await ctx.route('https://api.github.com/**', gh.handler);
  await ctx.addInitScript(tok => {
    if (window.top !== window || sessionStorage.getItem('test.init')) return;
    sessionStorage.setItem('test.init', '1');
    localStorage.setItem('fitm.owner.on', '1'); sessionStorage.setItem('fitm.owner.token', tok);
  }, TOKEN);
  return { ctx, gh };
}
/** A tab. `answer` decides confirm() dialogs: set tab.answer = true / false before an action. */
async function tab(ctx, base, hash) {
  const page = await ctx.newPage();
  const t = { page, answer: true, dialogs: [], errors: watchErrors(page) };
  page.on('dialog', d => { t.dialogs.push(d.message()); if (t.answer) d.accept(); else d.dismiss(); });
  await page.goto(`${base}#${hash}`);
  if (hash === 'photo') await page.waitForSelector(`${ED} .pe-form`);
  return t;
}
async function set(page, p, value) {
  const el = page.locator(`${ED} [data-pe-f="${p}"]`);
  await el.fill(value); await el.press('Tab');
}
const stored = page => page.evaluate(p => (JSON.parse(localStorage.getItem('fitm.pages.v1') || '{}')[p] || null), F);
const statusOf = page => page.locator(`${ED} .pe-status`).textContent();
async function rawLoad(page, base) {
  await page.goto(`${base}#import`);
  await page.locator('#ownerPanel details', { hasText: 'Advanced' }).evaluate(d => { d.open = true; });
  await page.selectOption('#ownerFile', F);
  await page.click('#ownerLoad');
  await page.waitForFunction(() => /Loaded/.test(document.querySelector('#ownerStatus').textContent));
  return JSON.parse(await page.inputValue('#ownerJson'));
}
async function rawSave(page, obj) {
  await page.fill('#ownerJson', text(obj));
  await page.click('#ownerSaveFile');
  await page.waitForFunction(() => !document.querySelector('#ownerSaveFile').disabled && !/…$/.test(document.querySelector('#ownerStatus').textContent));
  return page.textContent('#ownerStatus');
}
/** Wait until a tab has seen another tab's storage change. */
const seen = (page, check) => page.waitForFunction(check);

test('OE-04: the advanced editor will not silently replace a draft changed in another tab since it was loaded', async ({ browser, base }) => {
  const { ctx } = await ownerContext(browser);
  const B = await tab(ctx, base, 'photo');
  await set(B.page, 'images', '111');
  const A = await tab(ctx, base, 'import');
  const loaded = await rawLoad(A.page, base);
  assert.strictEqual(loaded.images, 111, 'Load did not open the unpublished draft');
  const loadedBase = (await stored(A.page)).base;
  await set(B.page, 'images', '222');                    // newer work, after the load
  // Declined: nothing is replaced, and the JSON typed in the box stays.
  A.answer = false;
  const msg = await rawSave(A.page, { ...loaded, images: 333 });
  assert.match(msg, /Not saved[\s\S]*changed since you loaded it/);
  assert.ok(A.dialogs.some(m => /newer/.test(m)), 'no explicit choice was asked for');
  assert.strictEqual((await stored(A.page)).data.images, 222, 'the newer draft was replaced');
  assert.strictEqual(JSON.parse(await A.page.inputValue('#ownerJson')).images, 333, 'the typed JSON was thrown away');
  // Chosen explicitly: replaced, still starting from the version the JSON was loaded from.
  A.answer = true;
  assert.match(await A.page.click('#ownerSaveFile').then(() => A.page.waitForFunction(() => /Saved as a draft/.test(document.querySelector('#ownerStatus').textContent))).then(() => A.page.textContent('#ownerStatus')), /Saved as a draft/);
  const d = await stored(A.page);
  assert.strictEqual(d.data.images, 333);
  assert.deepStrictEqual(d.base, loadedBase);
  // Saving again from the same load needs no question: the draft is the one this editor wrote.
  const n = A.dialogs.length;
  assert.match(await rawSave(A.page, { ...loaded, images: 334 }), /Saved as a draft/);
  assert.strictEqual(A.dialogs.length, n);
  assert.deepStrictEqual([...A.errors, ...B.errors], []);
  await ctx.close();
});

test('OE-04: the advanced editor notices a draft deleted, reverted or published in another tab, and a form edit in its own tab', async ({ browser, base }) => {
  const { ctx } = await ownerContext(browser);
  const B = await tab(ctx, base, 'photo');
  await set(B.page, 'images', '111');
  const A = await tab(ctx, base, 'import');
  A.answer = false;
  const cases = {
    'deleted (Discard draft)': async () => { await B.page.click(`${ED} [data-pe="discard"]`); },
    'reverted to the loaded value': async loaded => { await set(B.page, 'images', '222'); await set(B.page, 'images', String(loaded.images)); },
    'published': async () => {
      await B.page.goto(`${base}#import`);
      await B.page.click('#ownerPublishBtn');
      await B.page.waitForSelector('#publishReview[open]');
      for (const el of await B.page.$$('#prBody input[data-pr-file], #prBody input[data-pr-entry]')) {
        const name = await el.evaluate(x => (x.closest('li').querySelector('strong') || {}).textContent);
        if (name !== 'photo.json' && await el.isChecked()) await el.uncheck();
      }
      await B.page.click('#prGo');
      await B.page.waitForFunction(() => /Published/.test(document.querySelector('#ownerStatus').textContent));
      await B.page.goto(`${base}#photo`);
    },
  };
  for (const [what, act] of Object.entries(cases)) {
    if (!(await stored(A.page)) || (await stored(A.page)).publishedAt) { await set(B.page, 'images', String(500 + Object.keys(cases).indexOf(what))); }
    const loaded = await rawLoad(A.page, base);
    const before = JSON.stringify(await stored(A.page));
    await act(loaded);
    await seen(A.page, b => JSON.stringify(JSON.parse(localStorage.getItem('fitm.pages.v1') || '{}')['data/photo.json'] || null) !== b, before);
    const now = await stored(A.page);
    if (what.startsWith('reverted')) assert.deepStrictEqual(now.data, loaded, 'the revert did not go back to what was loaded');
    const msg = await rawSave(A.page, { ...loaded, recipesMade: 99 });
    assert.match(msg, /Not saved[\s\S]*changed since you loaded it/, `${what}: replaced without asking`);
    assert.deepStrictEqual(await stored(A.page), now, `${what}: the draft changed`);
    assert.strictEqual(JSON.parse(await A.page.inputValue('#ownerJson')).recipesMade, 99, `${what}: the typed JSON was lost`);
  }
  // The section's form in the same tab counts too.
  await set(B.page, 'images', '777');
  const loaded = await rawLoad(A.page, base);
  await A.page.goto(`${base}#photo`);
  await set(A.page, 'recipesMade', '5');
  await A.page.goto(`${base}#import`);
  assert.match(await rawSave(A.page, { ...loaded, images: 778 }), /Not saved[\s\S]*changed since you loaded it/);
  assert.strictEqual((await stored(A.page)).data.recipesMade, 5);
  assert.deepStrictEqual([...A.errors, ...B.errors], []);
  await ctx.close();
});

test('OE-04: a section form keeps what was typed when its draft changes elsewhere, and asks before replacing newer work', async ({ browser, base }) => {
  const { ctx } = await ownerContext(browser);
  const A = await tab(ctx, base, 'photo');
  const B = await tab(ctx, base, 'photo');
  // A has typed something not yet saveable; B saves a change.
  await set(A.page, 'images', '12,000');
  assert.match(await statusOf(A.page), /Not saved yet/);
  await set(B.page, 'recipesMade', '7');
  await seen(A.page, () => /changed elsewhere/.test(document.querySelector('[data-pe-file="data/photo.json"] .pe-status').textContent));
  assert.strictEqual(await A.page.inputValue(`${ED} [data-pe-f="images"]`), '12,000', 'what was typed was replaced by the other tab\'s draft');
  // Fixing the typo does not overwrite B's draft without a choice.
  await set(A.page, 'images', '12000');
  assert.match(await statusOf(A.page), /Not saved[\s\S]*changed elsewhere/);
  assert.strictEqual((await stored(A.page)).data.recipesMade, 7);
  assert.notStrictEqual((await stored(A.page)).data.images, 12000);
  // Choice 1: take the newer draft.
  await A.page.click(`${ED} [data-pe="take-newer"]`);
  assert.strictEqual(await A.page.inputValue(`${ED} [data-pe-f="recipesMade"]`), '7');
  assert.strictEqual(await A.page.locator(`${ED} [data-pe="take-newer"]`).count(), 0);
  // After that, edits save normally (no false conflict), on top of the newer draft.
  await set(A.page, 'images', '9000');
  assert.match(await statusOf(A.page), /Saved in this browser/);
  assert.deepStrictEqual([(await stored(A.page)).data.images, (await stored(A.page)).data.recipesMade], [9000, 7]);
  // Choice 2: replace it with this form, explicitly.
  await seen(B.page, () => document.querySelector('[data-pe-file="data/photo.json"] [data-pe-f="images"]').value === '9000');   // B followed A (it had nothing typed)
  await set(B.page, 'since', '2024-05');
  await seen(A.page, () => document.querySelector('[data-pe-file="data/photo.json"] [data-pe-f="since"]').value === '2024-05');   // A followed B: nothing typed there either
  await set(A.page, 'images', '1,2');                     // typed, not saveable
  await set(B.page, 'since', '2023-01');
  await seen(A.page, () => /changed elsewhere/.test(document.querySelector('[data-pe-file="data/photo.json"] .pe-status').textContent));
  await set(A.page, 'images', '12');
  await A.page.click(`${ED} [data-pe="keep-mine"]`);
  const d = await stored(A.page);
  assert.strictEqual(d.data.images, 12);
  assert.strictEqual(d.data.since, '2024-05', 'replacing should publish this form as it is, which had the earlier month');
  assert.match(await statusOf(A.page), /Saved in this browser/);
  assert.deepStrictEqual([...A.errors, ...B.errors], []);
  await ctx.close();
});

test('OE-04: a draft changed in storage before this tab heard of it is not overwritten by a form edit or a discard', async ({ browser, base }) => {
  const { ctx } = await ownerContext(browser);
  const A = await tab(ctx, base, 'photo');
  await set(A.page, 'images', '100');
  // Another tab's write that has not reached this one yet (a page's own writes raise no storage event).
  const newer = { ...live(F), images: 200, recipesMade: 3 };
  await A.page.evaluate(([p, d]) => { const all = JSON.parse(localStorage.getItem('fitm.pages.v1')); all[p] = { data: d, base: all[p].base, editedAt: new Date().toISOString() }; localStorage.setItem('fitm.pages.v1', JSON.stringify(all)); }, [F, newer]);
  await set(A.page, 'recipesMade', '4');
  assert.match(await statusOf(A.page), /Not saved[\s\S]*changed elsewhere/);
  assert.deepStrictEqual((await stored(A.page)).data, newer, 'the newer draft was overwritten');
  assert.strictEqual(await A.page.inputValue(`${ED} [data-pe-f="recipesMade"]`), '4', 'what was typed was lost');
  // Discard is a replacement too: it asks with the newer work named, and declining keeps it.
  A.answer = false;
  await A.page.click(`${ED} [data-pe="discard"]`);
  assert.ok(A.dialogs.at(-1) && /changed elsewhere|newer/.test(A.dialogs.at(-1)), 'discard did not mention the newer draft');
  assert.deepStrictEqual((await stored(A.page)).data, newer);
  assert.deepStrictEqual(A.errors, []);
  await ctx.close();
});

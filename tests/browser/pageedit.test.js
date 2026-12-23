/* Owner editors for Photography, Support and social links, the Forum, the hidden transmission and the shop's
 * settings: drafts, previews, field checks, and publishing through the reviewed workflow (fake GitHub, no network). */
'use strict';
const fs = require('fs');
const path = require('path');
const { test, assert, isolate, watchErrors, mockGitHub } = require('./harness');
const { validate } = require('../lib/schema');

const ROOT = path.resolve(__dirname, '../..');
const TOKEN = 'github_pat_TEST' + 'a'.repeat(30);
const read = f => fs.readFileSync(path.join(ROOT, f), 'utf8');
const schema = name => JSON.parse(read(`schemas/${name}.schema.json`));
function repoFiles() {
  const files = {};
  for (const f of fs.readdirSync(path.join(ROOT, 'data'))) files[`data/${f}`] = read(`data/${f}`);
  return files;
}
const live = f => JSON.parse(read(f));
const ED = f => `[data-pe-file="${f}"]`;

async function ownerPage(browser, base, { hash = 'photo', owner = true, gh = null, storage = {}, files = null } = {}) {
  const ctx = await browser.newContext();
  await isolate(ctx);
  if (gh) await ctx.route('https://api.github.com/**', gh.handler);
  if (files) for (const [f, body] of Object.entries(files)) await ctx.route(u => u.hostname !== 'api.github.com' && u.pathname.endsWith(`/${f}`), r => r.fulfill({ status: 200, contentType: 'application/json', body }));
  await ctx.addInitScript(([own, tok, items]) => {
    if (window.top !== window) return;   // not inside embedded frames (the sandboxed cookbook has no storage)
    if (sessionStorage.getItem('test.init')) return;
    sessionStorage.setItem('test.init', '1');
    if (own) { localStorage.setItem('fitm.owner.on', '1'); sessionStorage.setItem('fitm.owner.token', tok); }
    for (const [k, v] of Object.entries(items)) localStorage.setItem(k, v);
  }, [owner, TOKEN, storage]);
  const page = await ctx.newPage();
  const dialogs = [];
  page.on('dialog', d => { dialogs.push(d.message()); d.accept(); });
  const errors = watchErrors(page);
  await page.goto(`${base}#${hash}`);
  if (owner && hash !== 'import') await page.waitForSelector(`#view-${hash} .page-edit .pe-form`, { timeout: 10000 });
  return { ctx, page, errors, dialogs };
}
async function set(page, file, p, value) {
  const el = page.locator(`${ED(file)} [data-pe-f="${p}"]`);
  await el.evaluate(x => { const d = x.closest('details'); if (d) d.open = true; });
  const kind = await el.evaluate(x => (x.tagName === 'SELECT' ? 'select' : x.type));
  if (kind === 'select') await el.selectOption(value);
  else if (kind === 'checkbox') { if (value) await el.check(); else await el.uncheck(); }
  else { await el.fill(value); await el.press('Tab'); }
}
const btn = (page, file, kind, list, i) => page.locator(`${ED(file)} [data-pe="${kind}"]${list ? `[data-pe-list="${list}"]` : ''}${i != null ? `[data-i="${i}"]` : ''}`);
async function press(page, file, kind, list, i) {
  const b = btn(page, file, kind, list, i);
  await b.evaluate(x => { const d = x.closest('details'); if (d) d.open = true; });
  await b.click();
}
const err = (page, file, p) => page.locator(`${ED(file)} [data-pe-err="${p}"]`).textContent();
const statusOf = (page, file) => page.locator(`${ED(file)} .pe-status`).textContent();
const drafts = page => page.evaluate(() => JSON.parse(localStorage.getItem('fitm.pages.v1') || '{}'));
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
const changedFiles = (gh, files) => Object.keys(gh.lastCommit.files).filter(f => gh.lastCommit.files[f] !== files[f]);

test('pages: visitors get no editors, and nothing changes for them', async ({ browser, base }) => {
  const { ctx, page, errors } = await ownerPage(browser, base, { owner: false });
  for (const v of ['photo', 'support', 'forum']) {
    await page.goto(`${base}#${v}`);
    assert.strictEqual(await page.locator(`#view-${v} .page-edit`).evaluate(e => e.innerHTML.trim()), '', `an editor was built for visitors in ${v}`);
    assert.strictEqual(await page.locator(`#view-${v} .page-edit`).isVisible(), false);
  }
  // The social icons still point at the operator's pages (now taken from links.json).
  const links = live('data/links.json');
  assert.deepStrictEqual(await page.$$eval('.socials.big a.social', a => a.map(x => x.href)), [links.github, links.substackPage, links.tumblr, links.youtube]);
  assert.strictEqual(await page.evaluate(() => localStorage.getItem('fitm.pages.v1')), null);
  assert.deepStrictEqual(errors, [], errors.join(' | '));
  await ctx.close();
});

test('pages: photography gear is edited in its own tab, previewed, checked, and published through the review', async ({ browser, base }) => {
  const files = repoFiles();
  const gh = mockGitHub(files);
  const { ctx, page, errors, dialogs } = await ownerPage(browser, base, { gh });
  const F = 'data/photo.json';
  assert.deepStrictEqual(await drafts(page), {}, 'opening the editor made a draft');
  // Add a camera: the empty required body is reported and nothing is saved until it is filled in.
  await press(page, F, 'add', 'gear');
  const n = live(F).gear.length;
  assert.strictEqual(await err(page, F, `gear.${n}.body`), 'Required');
  assert.match(await statusOf(page, F), /Not saved yet/);
  assert.deepStrictEqual(await drafts(page), {});
  await set(page, F, `gear.${n}.brand`, 'Fujifilm');
  await set(page, F, `gear.${n}.body`, 'X-H2');
  await set(page, F, `gear.${n}.note`, 'Next body.');
  assert.match(await statusOf(page, F), /Saved in this browser as a draft/);
  // The old current camera is sold now.
  await set(page, F, `gear.${n - 1}.status`, 'sold');
  // Preview: the Gear tab shows the draft.
  assert.match(await page.textContent('#photoGear'), /X-H2/);
  assert.strictEqual(await page.locator('#photoGear .gear-item.current').count(), 1);
  assert.match(await page.textContent(`${ED(F)} .tube-preview`), /PREVIEW/);
  // Stats: a bad number is refused and the preview keeps the last good one.
  await set(page, F, 'images', '20,000');
  assert.match(await err(page, F, 'images'), /whole number/);
  await set(page, F, 'images', '20000');
  await page.click('[data-photo="stats"]');
  assert.match(await page.textContent('#photoStats'), /20,000\+/);
  await set(page, F, 'since', '2025-13');
  assert.match(await err(page, F, 'since'), /month/);
  await set(page, F, 'since', '2025-03');
  // Move the new camera up one place, then look at the live version and back.
  await press(page, F, 'up', 'gear', n);
  assert.strictEqual((await drafts(page))[F].data.gear[n - 1].body, 'X-H2');
  await page.click('[data-photo="gear"]');
  await press(page, F, 'toggle-live');
  assert.ok(!/X-H2/.test(await page.textContent('#photoGear')), 'the live version still shows the draft');
  await press(page, F, 'toggle-live');
  assert.match(await page.textContent('#photoGear'), /X-H2/);
  // Publish: only photo.json, valid, everything else in it unchanged.
  const row = await review(page, base, ['photo.json']);
  assert.strictEqual(await row('photo.json').locator('.pr-warn').count(), 0, 'a draft from the live version shows a conflict');
  assert.match(await publish(page), /Published/);
  const out = JSON.parse(gh.lastCommit.files[F]);
  assert.deepStrictEqual(validate(schema('photo'), out), []);
  assert.deepStrictEqual(changedFiles(gh, files), [F]);
  const want = live(F);
  want.images = 20000;
  want.gear[n - 1].status = 'sold';
  want.gear.splice(n - 1, 0, { brand: 'Fujifilm', body: 'X-H2', status: 'current', note: 'Next body.' });
  assert.deepStrictEqual(out, want, 'the published file is not exactly the live file plus these edits');
  assert.deepStrictEqual(dialogs, []);
  assert.deepStrictEqual(errors, [], errors.join(' | '));
  await ctx.close();
});

test('pages: film recipes with their settings, and removing items, change only what was edited', async ({ browser, base }) => {
  const { ctx, page, errors, dialogs } = await ownerPage(browser, base);
  const F = 'data/photo.json';
  await set(page, F, 'cookbook', '');      // without a cookbook link the recipe cards show
  await press(page, F, 'add', 'recipes');
  await set(page, F, 'recipes.0.name', 'Kodachrome-ish');
  await set(page, F, 'recipes.0.base', 'Classic Chrome');
  await press(page, F, 'add-pair', 'recipes.0.settings');
  await set(page, F, 'recipes.0.settings.0.k', 'Grain');
  await set(page, F, 'recipes.0.settings.0.v', 'Weak, small');
  await press(page, F, 'add-pair', 'recipes.0.settings');
  await set(page, F, 'recipes.0.settings.1.v', 'value without a name');
  assert.match(await err(page, F, 'recipes.0.settings.1'), /name/);
  await set(page, F, 'recipes.0.settings.1.k', 'Grain');
  assert.match(await err(page, F, 'recipes.0.settings'), /same name/);
  await set(page, F, 'recipes.0.settings.1.k', 'WB');
  assert.match(await statusOf(page, F), /Saved/);
  await page.click('[data-photo="recipes"]');
  assert.match(await page.textContent('#photoRecipes .recipe-card'), /Kodachrome-ish[\s\S]*Grain[\s\S]*Weak, small/);
  const d = (await drafts(page))[F].data;
  assert.deepStrictEqual(d.recipes, [{ name: 'Kodachrome-ish', base: 'Classic Chrome', settings: { Grain: 'Weak, small', WB: 'value without a name' }, note: '' }]);
  assert.deepStrictEqual(validate(schema('photo'), d), []);
  // Remove the first camera (asks first); the about text the editor does not show is kept.
  await press(page, F, 'remove', 'gear', 0);
  assert.match(dialogs[0], /Remove "Canon EOS Rebel T7"/);
  const d2 = (await drafts(page))[F].data;
  assert.strictEqual(d2.gear.length, live(F).gear.length - 1);
  assert.strictEqual(d2.about, live(F).about);
  // Discard: back to the live version, no draft.
  await press(page, F, 'discard');
  assert.deepStrictEqual(await drafts(page), {});
  assert.strictEqual(await page.locator(`${ED(F)} [data-pe-f="gear.0.body"]`).inputValue(), 'EOS Rebel T7');
  assert.deepStrictEqual(errors, [], errors.join(' | '));
  await ctx.close();
});

test('pages: support and social links are checked, previewed on the page, and published', async ({ browser, base }) => {
  const files = repoFiles();
  const gh = mockGitHub(files);
  const { ctx, page, errors } = await ownerPage(browser, base, { hash: 'support', gh });
  const F = 'data/links.json';
  await set(page, F, 'kofi', 'https://evil.example/kofi');
  assert.match(await err(page, F, 'kofi'), /ko-fi\.com\/NAME/);
  await set(page, F, 'cashapp', 'javascript:alert(1)');
  assert.match(await err(page, F, 'cashapp'), /https:\/\/ link|cash\.app/);
  assert.deepStrictEqual(await drafts(page), {}, 'an invalid link was saved');
  await set(page, F, 'kofi', live(F).kofi);
  await set(page, F, 'cashapp', 'https://cash.app/$NEWTAG');
  await set(page, F, 'github', 'https://github.com/someone-else');
  await page.click('[data-support="donate"]');
  assert.strictEqual(await page.getAttribute('#cashLink', 'href'), 'https://cash.app/$NEWTAG');
  assert.deepStrictEqual(await page.$$eval('a.social-gh', a => a.map(x => x.href)), ['https://github.com/someone-else', 'https://github.com/someone-else'], 'the social icons do not follow the links');
  assert.strictEqual(await page.getAttribute('.socials.big a.social-gh', 'aria-label'), 'GitHub: someone-else');
  // On Air fallback videos: only YouTube video links.
  const nv = live(F).youtubeVideos.length;
  await press(page, F, 'add', 'youtubeVideos');
  await set(page, F, `youtubeVideos.${nv}.url`, 'https://vimeo.com/123456');
  assert.match(await err(page, F, `youtubeVideos.${nv}.url`), /YouTube video/);
  await set(page, F, `youtubeVideos.${nv}.url`, 'https://youtu.be/AAAAAAAAAAA');
  await set(page, F, `youtubeVideos.${nv}.title`, 'Fallback');
  await review(page, base, ['links.json']);
  assert.match(await publish(page), /Published/);
  const out = JSON.parse(gh.lastCommit.files[F]);
  assert.deepStrictEqual(validate(schema('links'), out), []);
  assert.deepStrictEqual(changedFiles(gh, files), [F]);
  const want = live(F);
  Object.assign(want, { cashapp: 'https://cash.app/$NEWTAG', github: 'https://github.com/someone-else' });
  want.youtubeVideos.push({ url: 'https://youtu.be/AAAAAAAAAAA', title: 'Fallback' });
  assert.deepStrictEqual(out, want, 'the old videos must stay as they were (plain links)');
  assert.deepStrictEqual(errors, [], errors.join(' | '));
  await ctx.close();
});

test('pages: forum boards, posts and events, with ids and board references checked', async ({ browser, base }) => {
  const files = repoFiles();
  const gh = mockGitHub(files);
  const { ctx, page, errors } = await ownerPage(browser, base, { hash: 'forum', gh });
  const F = 'data/forum.json', L = live(F), nb = L.boards.length, np = L.posts.length;
  await press(page, F, 'add', 'boards');
  await set(page, F, `boards.${nb}.name`, 'Night Shift');                // the id follows the name
  assert.strictEqual(await page.locator(`${ED(F)} [data-pe-f="boards.${nb}.id"]`).inputValue(), 'night-shift');
  await set(page, F, `boards.${nb}.tag`, 'Photography');
  await set(page, F, `boards.${nb}.id`, L.boards[0].id);
  assert.match(await err(page, F, `boards.${nb}.id`), /already uses/);
  await set(page, F, `boards.${nb}.id`, 'Dark Room!');
  assert.match(await err(page, F, `boards.${nb}.id`), /Lowercase/);
  await set(page, F, `boards.${nb}.id`, 'night-shift');
  await press(page, F, 'add', 'posts');
  await set(page, F, `posts.${np}.title`, 'Welcome to the darkroom');
  await set(page, F, `posts.${np}.board`, 'night-shift');
  await set(page, F, `posts.${np}.body`, 'Post your **best** frames.');
  assert.match(await statusOf(page, F), /Saved/, JSON.stringify(await page.$$eval(`${ED(F)} [data-pe-err]`, e => e.filter(x => x.textContent).map(x => [x.dataset.peErr, x.textContent]))));
  // Preview in the forum itself.
  assert.match(await page.textContent('#forumBody'), /Night Shift/);
  await page.click('.board-card[data-board="night-shift"]');
  assert.match(await page.innerHTML('#forumBody'), /<strong>best<\/strong>/);
  // A board that posts still point at cannot be renamed out from under them.
  await set(page, F, `boards.${nb}.id`, 'night-shift-2');
  assert.match(await err(page, F, `posts.${np}.board`), /does not exist|options/);
  await set(page, F, `boards.${nb}.id`, 'night-shift');
  await set(page, F, `posts.${np}.board`, 'night-shift');
  // An event.
  await press(page, F, 'add', 'events');
  const ne = L.events.length;
  await set(page, F, `events.${ne}.title`, 'Photo walk');
  assert.strictEqual(await err(page, F, `events.${ne}.date`), 'Required');
  await set(page, F, `events.${ne}.date`, '2027-02-14');
  await review(page, base, ['forum.json']);
  assert.match(await publish(page), /Published/);
  const out = JSON.parse(gh.lastCommit.files[F]);
  assert.deepStrictEqual(validate(schema('forum'), out), []);
  assert.deepStrictEqual(changedFiles(gh, files), [F]);
  assert.deepStrictEqual(out.boards.slice(0, nb), L.boards, 'the existing boards changed');
  assert.deepStrictEqual(out.posts.slice(0, np), L.posts, 'the existing posts (policies included) changed');
  assert.deepStrictEqual(out.engine, L.engine, 'the engine settings changed');
  assert.deepStrictEqual(out.events, [{ date: '2027-02-14', title: 'Photo walk', where: '', note: '' }]);
  assert.strictEqual(out.posts[np].board, 'night-shift');
  assert.deepStrictEqual(errors, [], errors.join(' | '));
  await ctx.close();
});

test('pages: the hidden transmission and the shop settings are editable too', async ({ browser, base }) => {
  const files = repoFiles();
  const gh = mockGitHub(files);
  const { ctx, page, errors } = await ownerPage(browser, base, { hash: 'import', gh });
  const F = 'data/secret.json';
  await page.waitForSelector(`#ownerPanel ${ED(F)} .pe-form`);
  await set(page, F, 'signature', '— the operator, again');
  // Shop settings: a bad PayPal link is refused; a good one shows on the listings at once.
  await page.goto(`${base}#shop`);
  await page.click('#shopSettings');
  await page.fill('#shopSettingsForm [name=paypal]', 'https://paypa1.me/x');
  await page.click('#shopSettingsForm [type=submit]');
  assert.match(await page.textContent('#shopSettingsError'), /paypal\.me\/NAME/);
  assert.strictEqual(await page.isVisible('#shopSettingsDialog'), true);
  await page.fill('#shopSettingsForm [name=paypal]', 'https://paypal.me/OperatorTest');
  await page.click('#shopSettingsForm [type=submit]');
  await page.waitForSelector('#shopSettingsDialog', { state: 'hidden' });
  await page.click('.listing[data-listing]');
  assert.match(await page.innerHTML('#listingDialog'), /paypal\.me\/OperatorTest\//);
  await page.click('#listingClose');
  await review(page, base, ['secret.json', 'shop.json']);
  assert.match(await publish(page), /Published/);
  assert.deepStrictEqual(changedFiles(gh, files).sort(), ['data/secret.json', 'data/shop.json']);
  const secret = JSON.parse(gh.lastCommit.files[F]), shop = JSON.parse(gh.lastCommit.files['data/shop.json']);
  assert.deepStrictEqual(secret, { ...live(F), signature: '— the operator, again' });
  assert.deepStrictEqual(validate(schema('secret'), secret), []);
  assert.strictEqual(shop.paypal, 'https://paypal.me/OperatorTest');
  assert.strictEqual(shop.contact, live('data/shop.json').contact);
  const pick = l => l.map(x => [x.id, x.name, x.price, x.shipping == null ? null : x.shipping, x.description, x.images, !!x.soldOut]);
  assert.deepStrictEqual(pick(shop.products), pick(live('data/shop.json').products), 'the products changed (the shop writes them in its normalised form)');
  assert.deepStrictEqual(validate(schema('shop'), shop), []);
  assert.deepStrictEqual(errors, [], errors.join(' | '));
  await ctx.close();
});

test('pages: live changes made elsewhere are kept, and edits made in another tab during the review are not lost', async ({ browser, base }) => {
  // The site serves the photo file this browser starts from; GitHub meanwhile has a newer one.
  const F = 'data/photo.json';
  const files = repoFiles();
  const newer = live(F); newer.images = 99999; newer.gear[0].note = 'Changed elsewhere.';
  files[F] = JSON.stringify(newer, null, 2) + '\n';
  const gh = mockGitHub(files);
  const { ctx, page, errors } = await ownerPage(browser, base, { gh });
  await set(page, F, 'recipesMade', '14');                  // this browser's change
  await set(page, F, 'cookbook', '');                       // and another one
  await review(page, base, ['photo.json']);
  const tab = await ctx.newPage();
  const errors2 = watchErrors(tab);
  await tab.goto(`${base}#photo`);
  await tab.waitForSelector(`${ED(F)} .pe-form`);
  await set(tab, F, 'cookbook', live(F).cookbook);          // reverted in another tab during the review
  assert.match(await publish(page), /Published/);
  const out = JSON.parse(gh.lastCommit.files[F]);
  assert.strictEqual(out.images, 99999, 'a live change made elsewhere was overwritten');
  assert.strictEqual(out.gear[0].note, 'Changed elsewhere.');
  assert.strictEqual(out.recipesMade, 14);
  assert.strictEqual(out.cookbook, '', 'the commit should be what was reviewed');
  const d = (await drafts(page))[F];
  assert.ok(d && !d.publishedAt, 'the draft with the revert made during the review was dropped');
  assert.strictEqual(d.data.cookbook, live(F).cookbook, 'the revert made during the review was lost');
  assert.strictEqual(d.data.images, 99999, 'the draft did not pick up the live change');
  // The next review sends the revert, with no conflict.
  const row = await review(page, base, ['photo.json']);
  assert.strictEqual(await row('photo.json').locator('.pr-warn').count(), 0);
  assert.match(await publish(page), /Published/);
  assert.strictEqual(JSON.parse(gh.lastCommit.files[F]).cookbook, live(F).cookbook);
  assert.ok((await drafts(page))[F].publishedAt, 'a fully published draft should wait for the live site, then go');
  assert.deepStrictEqual([...errors, ...errors2], []);
  await ctx.close();
});

test('pages: when browser storage is full nothing claims to be saved and what was typed stays', async ({ browser, base }) => {
  const { ctx, page, errors } = await ownerPage(browser, base);
  const F = 'data/photo.json';
  await page.evaluate(() => { const real = Storage.prototype.setItem; Storage.prototype.setItem = function (k, v) { if (k === 'fitm.pages.v1') throw new DOMException('full', 'QuotaExceededError'); return real.call(this, k, v); }; });
  await set(page, F, 'images', '12345');
  assert.match(await statusOf(page, F), /NOT saved: browser storage is full/);
  assert.strictEqual(await page.locator(`${ED(F)} [data-pe-f="images"]`).inputValue(), '12345', 'what was typed was thrown away');
  assert.deepStrictEqual(await drafts(page), {});
  assert.strictEqual(await page.locator(`${ED(F)} .tube-preview`).count(), 0, 'a preview of an unsaved change is shown');
  await page.click('[data-photo="stats"]');
  assert.ok(!/12,345/.test(await page.textContent('#photoStats')), 'the section shows a change that was not saved');
  assert.deepStrictEqual(errors, [], errors.join(' | '));
  await ctx.close();
});

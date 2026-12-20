/* Owner mode against a fake GitHub: token handling, the review screen, per-entry selection and conflict protection. */
'use strict';
const fs = require('fs');
const path = require('path');
const { test, assert, isolate, watchErrors, mockGitHub } = require('./harness');

const ROOT = path.resolve(__dirname, '../..');
const TOKEN = 'github_pat_TEST' + 'a'.repeat(30);
const A = { id: 'ea', type: 'log', title: 'Entry A', date: '2026-12-01', body: 'original A', tags: [], createdAt: '2026-12-01T00:00:00.000Z', updatedAt: '2026-12-01T00:00:00.000Z' };
const B = { id: 'eb', type: 'log', title: 'Entry B', date: '2026-12-02', body: 'original B', tags: [], createdAt: '2026-12-02T00:00:00.000Z', updatedAt: '2026-12-02T00:00:00.000Z' };
const journal = JSON.stringify({ version: 1, entries: [A, B] }, null, 2) + '\n';

function remoteFiles() {
  const files = {};
  for (const f of fs.readdirSync(path.join(ROOT, 'data'))) files[`data/${f}`] = fs.readFileSync(path.join(ROOT, 'data', f), 'utf8');
  files['data/journal.json'] = journal;
  return files;
}
const local = [
  { ...A, body: 'edited A', updatedAt: '2026-12-10T00:00:00.000Z', origin: 'published', pubUpdatedAt: A.updatedAt, visibility: 'public' },
  { ...B, updatedAt: '2026-12-10T00:00:00.000Z', origin: 'published', pubUpdatedAt: B.updatedAt, visibility: 'private' },
  { id: 'ec', type: 'log', title: 'Entry C private', date: '2026-12-11', body: 'secret notes', tags: [], visibility: 'private', createdAt: '2026-12-11T00:00:00.000Z', updatedAt: '2026-12-11T00:00:00.000Z' },
  { id: 'ed', type: 'log', title: 'Entry D public', date: '2026-12-12', body: 'share me', tags: [], visibility: 'public', createdAt: '2026-12-12T00:00:00.000Z', updatedAt: '2026-12-12T00:00:00.000Z' },
];

async function setup(browser, base, gh, { token = true, storage = {} } = {}) {
  const ctx = await browser.newContext();
  await isolate(ctx);
  await ctx.route('https://api.github.com/**', gh.handler);
  await ctx.route('**/data/journal.json', r => r.fulfill({ status: 200, contentType: 'application/json', body: journal }));
  await ctx.addInitScript(([items, tok, entries]) => {
    if (sessionStorage.getItem('test.init')) return;
    sessionStorage.setItem('test.init', '1');
    localStorage.setItem('fitm.owner.on', '1');
    localStorage.setItem('fitm.journal.v1', JSON.stringify({ version: 1, entries }));
    if (tok) sessionStorage.setItem('fitm.owner.token', tok);
    for (const [k, v] of Object.entries(items)) localStorage.setItem(k, v);
  }, [storage, token ? TOKEN : '', local]);
  const page = await ctx.newPage();
  page.on('dialog', d => d.accept());
  const errors = watchErrors(page);
  await page.goto(`${base}#import`);
  await page.waitForSelector('#ownerPanel:not([hidden])');
  return { ctx, page, errors };
}
const journalIn = files => JSON.parse(files['data/journal.json']).entries;

test('owner: tokens live in the tab session, classic tokens are refused, old saved tokens are moved', async ({ browser, base }) => {
  const gh = mockGitHub(remoteFiles());
  const { ctx, page, errors } = await setup(browser, base, gh, { token: false, storage: { 'fitm.owner.token': TOKEN } });
  assert.strictEqual(await page.evaluate(() => localStorage.getItem('fitm.owner.token')), null, 'old token left in localStorage');
  assert.strictEqual(await page.evaluate(() => sessionStorage.getItem('fitm.owner.token')), TOKEN);
  await page.click('#ownerTokenBox summary');
  await page.click('#ownerForget');
  await page.fill('#ownerToken', 'ghp_' + 'x'.repeat(36));
  await page.click('#ownerSave');
  assert.match(await page.textContent('#ownerStatus'), /classic token/);
  assert.strictEqual(await page.evaluate(() => sessionStorage.getItem('fitm.owner.token')), null);
  await page.fill('#ownerToken', TOKEN);
  await page.click('#ownerSave');
  await page.waitForFunction(() => /Token works/.test(document.querySelector('#ownerStatus').textContent));
  assert.strictEqual(await page.evaluate(() => localStorage.getItem('fitm.owner.token')), null, 'token was written to localStorage without "Remember"');
  await page.check('#ownerRemember');
  await page.fill('#ownerToken', TOKEN);
  await page.click('#ownerSave');
  assert.strictEqual(await page.evaluate(() => localStorage.getItem('fitm.owner.token')), TOKEN, '"Remember" did not keep the token');
  assert.deepStrictEqual(errors, [], errors.join(' | '));
  await ctx.close();
});

test('owner: review lists exactly what changes, private entries never go out, unticked items stay off', async ({ browser, base }) => {
  const gh = mockGitHub(remoteFiles());
  const { ctx, page, errors } = await setup(browser, base, gh);
  await page.click('#ownerPublishBtn');
  await page.waitForSelector('#publishReview[open]');
  const items = await page.$$eval('#prBody .pr-list li', lis => lis.map(li => li.querySelector('.pr-pick') && li.querySelector('.pr-pick').textContent.replace(/\s+/g, ' ').trim()).filter(Boolean));
  const journalItems = items.filter(t => /Entry/.test(t));
  assert.ok(journalItems.some(t => /New on the site.*Entry D public/.test(t)), 'D should be added: ' + journalItems);
  assert.ok(journalItems.some(t => /Changed.*Entry A/.test(t)), 'A should be changed');
  assert.ok(journalItems.some(t => /Taken off the site.*Entry B.*marked private/.test(t)), 'B should be removed');
  assert.ok(!journalItems.some(t => /Entry C/.test(t)), 'private entry C must not be offered');
  const other = items.filter(t => !/Entry/.test(t));
  assert.deepStrictEqual(other, [], 'unchanged pages were offered for publishing: ' + other.join(', '));
  // Untick the change to A, publish the rest.
  await page.uncheck('#prBody li.pr-change input');
  await page.click('#prGo');
  await page.waitForFunction(() => /Published/.test(document.querySelector('#ownerStatus').textContent));
  const out = journalIn(gh.lastCommit.files);
  assert.deepStrictEqual(out.map(e => e.id), ['ea', 'ed']);
  assert.strictEqual(out[0].body, 'original A', 'unticked change was published');
  assert.ok(!JSON.stringify(out).includes('secret notes'), 'private text was published');
  assert.ok(out.every(e => !('visibility' in e) && !('origin' in e) && !('pubUpdatedAt' in e)), 'local bookkeeping leaked into the published file');
  assert.strictEqual(gh.patches[0].force, false, 'ref update must not be forced');
  assert.deepStrictEqual(errors, [], errors.join(' | '));
  await ctx.close();
});

test('owner: a newer version of the same file on GitHub stops the publish', async ({ browser, base }) => {
  const gh = mockGitHub(remoteFiles());
  const { ctx, page, errors } = await setup(browser, base, gh);
  await page.click('#ownerPublishBtn');
  await page.waitForSelector('#publishReview[open]');
  gh.push({ 'data/journal.json': JSON.stringify({ version: 1, entries: [A, B, { ...A, id: 'ez', title: 'Published elsewhere' }] }) });
  await page.click('#prGo');
  await page.waitForFunction(() => /Nothing was published/.test(document.querySelector('#ownerStatus').textContent));
  assert.strictEqual(gh.patches.length, 0, 'the branch was updated despite the conflict');
  assert.ok(JSON.parse(gh.commits[gh.head]['data/journal.json']).entries.some(e => e.id === 'ez'), 'the newer remote entry was lost');
  assert.deepStrictEqual(errors, [], errors.join(' | '));
  await ctx.close();
});

test('owner: unrelated changes on GitHub are kept, and a lost race is reported', async ({ browser, base }) => {
  const gh = mockGitHub(remoteFiles());
  const { ctx, page, errors } = await setup(browser, base, gh);
  await page.click('#ownerPublishBtn');
  await page.waitForSelector('#publishReview[open]');
  gh.push({ 'data/forum.json': '{"boards":[],"posts":[]}\n' });
  const otherHead = gh.head;
  await page.click('#prGo');
  await page.waitForFunction(() => /Published/.test(document.querySelector('#ownerStatus').textContent));
  assert.deepStrictEqual(gh.lastCommit.parents, [otherHead], 'did not build on the newer commit');
  assert.strictEqual(gh.lastCommit.files['data/forum.json'], '{"boards":[],"posts":[]}\n', 'the other change was overwritten');
  // Now GitHub refuses the ref update (someone pushed in the last instant).
  await page.evaluate(() => { const l = JSON.parse(localStorage.getItem('fitm.journal.v1')); l.entries.push({ id: 'ee', type: 'log', title: 'Entry E', date: '2026-12-13', body: 'x', tags: [], visibility: 'public' }); localStorage.setItem('fitm.journal.v1', JSON.stringify(l)); });
  await page.reload();
  await page.waitForSelector('#ownerPanel:not([hidden])');
  gh.failPatch = 1;
  await page.click('#ownerPublishBtn');
  await page.waitForSelector('#publishReview[open]');
  await page.click('#prGo');
  await page.waitForFunction(() => /Nothing was published/.test(document.querySelector('#ownerStatus').textContent));
  assert.deepStrictEqual(errors, [], errors.join(' | '));
  await ctx.close();
});

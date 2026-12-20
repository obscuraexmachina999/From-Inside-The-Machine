/* Import and export: supported formats, refusal of binary and malformed files, duplicates, and backup round trips. */
'use strict';
const fs = require('fs');
const path = require('path');
const { test, assert, isolate, watchErrors } = require('./harness');
const FIX = path.join(__dirname, '..', 'fixtures');

async function open(browser, base) {
  const ctx = await browser.newContext({ acceptDownloads: true });
  await isolate(ctx);
  await ctx.route('**/data/journal.json', r => r.fulfill({ status: 200, contentType: 'application/json', body: '{"version":1,"entries":[]}' }));
  const page = await ctx.newPage();
  page.on('dialog', d => d.accept());
  const errors = watchErrors(page);
  await page.goto(`${base}#import`);
  await page.reload();
  await page.waitForSelector('#view-import.active');
  const entries = () => page.evaluate(() => JSON.parse(localStorage.getItem('fitm.journal.v1') || '{"entries":[]}').entries);
  const importFile = async name => {
    const before = await page.$$eval('#importLog li.ok, #importLog li.err', l => l.length);
    await page.setInputFiles('#fileInput', path.isAbsolute(name) ? name : path.join(FIX, name));
    await page.waitForFunction(n => document.querySelectorAll('#importLog li.ok, #importLog li.err').length > n, before);
    return page.$eval('#importLog li', li => ({ text: li.textContent, ok: li.classList.contains('ok') }));
  };
  return { ctx, page, errors, entries, importFile };
}

test('import: every supported format, private by default, duplicates skipped', async ({ browser, base }) => {
  const t = await open(browser, base);
  let r = await t.importFile('chatgpt-export.json');
  assert.ok(r.ok && /2 added/.test(r.text), r.text);
  r = await t.importFile('claude-export.json');
  assert.ok(r.ok && /1 added/.test(r.text), r.text);
  r = await t.importFile('notes-frontmatter.md');
  assert.ok(r.ok && /1 added/.test(r.text), r.text);
  r = await t.importFile('entries.csv');
  assert.ok(r.ok && /2 added/.test(r.text), r.text);
  r = await t.importFile('utf16.txt');
  assert.ok(r.ok && /1 added/.test(r.text), r.text);
  const all = await t.entries();
  assert.strictEqual(all.length, 7);
  assert.ok(all.every(e => e.visibility === 'private'), 'imported entries must be private');
  const cg = all.find(e => e.title === 'ChatGPT branch test');
  assert.deepStrictEqual(cg.messages.map(m => m.text), ['What is a prompt?', 'A prompt is the input you give a model.', 'Thanks'], 'ChatGPT import should follow the active branch');
  assert.strictEqual(cg.model, 'gpt-4o');
  const cl = all.find(e => e.title === 'Claude export test');
  assert.deepStrictEqual(cl.messages.map(m => m.role), ['user', 'assistant']);
  assert.strictEqual(cl.messages[1].text, 'Here is the summary.');
  const md = all.find(e => e.title === 'Front matter note');
  assert.deepStrictEqual([md.type, md.date, md.model, md.rating, md.tags], ['log', '2026-10-05', 'Claude', 5, ['markdown', 'test']]);
  const csv = all.find(e => e.title === 'CSV log, with comma');
  assert.strictEqual(csv.body, 'Line one\nLine two');
  // Same files again: nothing new.
  for (const f of ['chatgpt-export.json', 'claude-export.json', 'notes-frontmatter.md', 'entries.csv']) {
    r = await t.importFile(f);
    assert.ok(/0 added/.test(r.text), `${f} imported twice: ${r.text}`);
  }
  assert.strictEqual((await t.entries()).length, 7);
  assert.deepStrictEqual(t.errors, [], t.errors.join(' | '));
  await t.ctx.close();
});

test('import: binary, encoded, malformed and empty files are refused with a reason', async ({ browser, base }) => {
  const t = await open(browser, base);
  const cases = {
    'photo-as-text.log': /\.log can't be imported/,
    'photo-renamed.txt': /JPEG image with a \.txt name/,
    'photo-base64.txt': /encoded JPEG image/,
    'photo-data-uri.md': /encoded file \(image\/jpeg\)/,
    'binary-nul.txt': /binary file/,
    'latin1.txt': /not UTF-8/,
    'empty.txt': /empty/,
    'malformed.json': /malformed/,
    'unclosed-quote.csv': /unclosed quote/,
  };
  for (const [f, re] of Object.entries(cases)) {
    const r = await t.importFile(f);
    assert.ok(!r.ok, `${f} was accepted: ${r.text}`);
    assert.match(r.text, re, `${f}: ${r.text}`);
  }
  assert.strictEqual((await t.entries()).length, 0, 'a refused file still added entries');
  // Pasting an encoded image is refused too.
  await t.page.fill('#pasteBody', fs.readFileSync(path.join(FIX, 'photo-base64.txt'), 'utf8'));
  await t.page.selectOption('#pasteType', 'log');
  await t.page.click('#pasteImportBtn');
  assert.match(await t.page.$eval('#importLog li', li => li.textContent), /encoded JPEG/);
  assert.strictEqual((await t.entries()).length, 0);
  assert.deepStrictEqual(t.errors, [], t.errors.join(' | '));
  await t.ctx.close();
});

test('import: a full backup exports and restores without loss', async ({ browser, base }) => {
  const t = await open(browser, base);
  await t.importFile('chatgpt-export.json');
  await t.importFile('notes-frontmatter.md');
  const before = await t.entries();
  const [dl] = await Promise.all([t.page.waitForEvent('download'), t.page.click('#exportJsonBtn')]);
  const file = path.join(require('os').tmpdir(), `backup-${Date.now()}.json`);
  await dl.saveAs(file);
  const backup = JSON.parse(fs.readFileSync(file, 'utf8'));
  assert.ok(Array.isArray(backup.entries) && backup.glossary && backup.lineage && backup.datasets, 'backup is missing a section');
  await t.page.click('#clearAllBtn');
  assert.strictEqual((await t.entries()).length, 0);
  assert.match((await t.importFile(file)).text, /added/);
  const after = await t.entries();
  const strip = l => l.map(({ id, title, body, visibility, messages, date }) => ({ id, title, body, visibility, messages, date })).sort((a, b) => a.id.localeCompare(b.id));
  assert.deepStrictEqual(strip(after), strip(before), 'restored entries differ from the originals');
  // Markdown and CSV exports re-import as entries too.
  const [csvDl] = await Promise.all([t.page.waitForEvent('download'), t.page.click('#exportCsvBtn')]);
  const csvFile = path.join(require('os').tmpdir(), `backup-${Date.now()}.csv`);
  await csvDl.saveAs(csvFile);
  await t.page.click('#clearAllBtn');
  const csvResult = await t.importFile(csvFile);
  assert.ok(csvResult.ok, csvResult.text);
  assert.strictEqual((await t.entries()).length, before.length, 'CSV export did not re-import every entry');
  fs.unlinkSync(file); fs.unlinkSync(csvFile);
  assert.deepStrictEqual(t.errors, [], t.errors.join(' | '));
  await t.ctx.close();
});

test('import: a file too big for browser storage is refused before it is read', async ({ browser, base }) => {
  const t = await open(browser, base);
  const big = path.join(require('os').tmpdir(), `big-${Date.now()}.txt`);
  fs.writeFileSync(big, 'a'.repeat(6 * 1024 * 1024));
  await t.page.setInputFiles('#fileInput', big);
  await t.page.waitForFunction(() => document.querySelector('#importLog li.err'));
  assert.match(await t.page.$eval('#importLog li', li => li.textContent), /limit is 5 MB/);
  fs.unlinkSync(big);
  await t.ctx.close();
});

test('import: when browser storage is full nothing is half-imported and the page says so', async ({ browser, base }) => {
  const t = await open(browser, base);
  await t.page.evaluate(() => {
    const real = Storage.prototype.setItem;
    Storage.prototype.setItem = function (k, v) { if (k === 'fitm.journal.v1') throw new DOMException('full', 'QuotaExceededError'); return real.call(this, k, v); };
  });
  const r = await t.importFile('entries.csv');
  assert.ok(!r.ok, 'import reported success although nothing could be saved');
  assert.match(r.text, /no room left/);
  assert.strictEqual(await t.page.evaluate(() => document.querySelectorAll('#cards .card').length), 0);
  assert.ok(await t.page.evaluate(() => document.body.classList.contains('unsaved')), 'no storage-full warning shown');
  await t.ctx.close();
});

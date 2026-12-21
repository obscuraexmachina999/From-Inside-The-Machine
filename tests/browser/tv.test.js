/* The programmable television (On Air): visitor channel switching, rotation, URL safety, and owner programming
 * with preview, private archive and publishing through the reviewed GitHub workflow (fake GitHub, no network). */
'use strict';
const fs = require('fs');
const path = require('path');
const { test, assert, isolate, watchErrors, mockGitHub } = require('./harness');
const { validate } = require('../lib/schema');

const ROOT = path.resolve(__dirname, '../..');
const TOKEN = 'github_pat_TEST' + 'a'.repeat(30);
const W = id => `https://www.youtube.com/watch?v=${id}`;
const ID = { a: 'AAAAAAAAAAA', b: 'BBBBBBBBBBB', c: 'CCCCCCCCCCC', d: 'DDDDDDDDDDD', e: 'EEEEEEEEEEE' };
const program = (id, title, description = '') => ({ id: `p-${id.toLowerCase().slice(0, 6)}`, url: W(id), title, description });
const TV = {
  version: 1, updatedAt: '2026-12-20T00:00:00.000Z',
  channels: [
    { id: 'news', name: 'News', enabled: true, rotation: 'manual', onAir: 0, programs: [program(ID.a, 'Morning report', 'What happened overnight.')] },
    { id: 'hidden', name: 'Hidden', enabled: false, rotation: 'manual', onAir: 0, programs: [program(ID.e, 'Not for visitors')] },
    { id: 'empty', name: 'Empty', enabled: true, rotation: 'manual', onAir: 0, programs: [] },
    { id: 'shorts', name: 'Shorts', enabled: true, rotation: 'manual', onAir: 1, programs: [program(ID.b, 'Short one', 'First.'), program(ID.c, 'Short two', 'Second <b>bold</b>?')] },
  ],
};
const schema = JSON.parse(fs.readFileSync(path.join(ROOT, 'schemas/tv.schema.json'), 'utf8'));
function repoFiles() {
  const files = {};
  for (const f of fs.readdirSync(path.join(ROOT, 'data'))) files[`data/${f}`] = fs.readFileSync(path.join(ROOT, 'data', f), 'utf8');
  return files;
}

async function tvPage(browser, base, { tv = TV, owner = false, storage = {}, gh = null, status = 200 } = {}) {
  const ctx = await browser.newContext();
  await isolate(ctx);
  if (gh) await ctx.route('https://api.github.com/**', gh.handler);
  await ctx.route(u => u.hostname !== 'api.github.com' && u.pathname.endsWith('/data/tv.json'), r => r.fulfill({ status, contentType: 'application/json', body: status === 200 ? JSON.stringify(tv) : 'not found' }));
  await ctx.addInitScript(([own, tok, items]) => {
    if (sessionStorage.getItem('test.init')) return;
    sessionStorage.setItem('test.init', '1');
    localStorage.setItem('fitm.tube.shuffle', 'off');   // start on channel 1, in order
    if (own) { localStorage.setItem('fitm.owner.on', '1'); sessionStorage.setItem('fitm.owner.token', tok); }
    for (const [k, v] of Object.entries(items)) localStorage.setItem(k, v);
  }, [owner, TOKEN, storage]);
  const page = await ctx.newPage();
  const dialogs = [];
  page.on('dialog', d => { dialogs.push(d.message()); d.accept(); });
  const errors = watchErrors(page);
  await page.goto(`${base}#youtube`);
  await page.waitForSelector('#tubePlay', { timeout: 10000 });
  return { ctx, page, errors, dialogs };
}
const text = (page, sel) => page.textContent(sel).then(t => t.replace(/\s+/g, ' ').trim());
async function waitScreen(page) { await page.waitForSelector('#tubePlay'); }

test('tv: visitors switch channels and see the channel, title and description', async ({ browser, base }) => {
  const { ctx, page, errors } = await tvPage(browser, base);
  // Disabled and empty channels are not on the dial.
  const labels = await page.$$eval('#tubePresets [data-preset]', b => b.map(x => x.getAttribute('aria-label')));
  assert.deepStrictEqual(labels, ['Channel 1: News', 'Channel 2: Shorts']);
  assert.strictEqual(await text(page, '#tubeHandle'), 'CH 01 · News');
  assert.strictEqual(await text(page, '#tubeProgTitle'), 'Morning report');
  assert.strictEqual(await text(page, '#tubeProgDesc'), 'What happened overnight.');
  assert.strictEqual(await page.getAttribute('#tubeWatch', 'href'), W(ID.a));
  assert.strictEqual(await page.getAttribute('[data-preset="0"]', 'aria-pressed'), 'true');
  // Channel up: the manual channel shows the program the owner put on air (the second one).
  await page.click('#tubeUp');
  await waitScreen(page);
  assert.strictEqual(await text(page, '#tubeHandle'), 'CH 02 · Shorts');
  assert.strictEqual(await text(page, '#tubeProgTitle'), 'Short two');
  assert.strictEqual(await text(page, '#tubeProgDesc'), 'Second <b>bold</b>?', 'descriptions are text, never HTML');
  assert.match(await text(page, '#tubeProgMeta'), /program 2 of 2/);
  assert.strictEqual(await page.$('#tubeProgDesc b'), null);
  // Up again wraps round; down goes back; presets jump straight there.
  await page.click('#tubeUp'); await waitScreen(page);
  assert.strictEqual(await text(page, '#tubeHandle'), 'CH 01 · News');
  await page.click('#tubeDown'); await waitScreen(page);
  assert.strictEqual(await text(page, '#tubeHandle'), 'CH 02 · Shorts');
  await page.click('[data-preset="0"]'); await waitScreen(page);
  assert.strictEqual(await text(page, '#tubeProgTitle'), 'Morning report');
  // Play: privacy-enhanced embed built from the id, sandboxed, continuing to the other channels.
  await page.click('#tubePlay');
  const src = await page.getAttribute('#tubeScreen iframe', 'src');
  const u = new URL(src);
  assert.strictEqual(u.origin + u.pathname, `https://www.youtube-nocookie.com/embed/${ID.a}`);
  assert.deepStrictEqual(u.searchParams.get('playlist').split(','), [ID.c, ID.a], 'should continue with what is on the other channel');
  assert.match(await page.getAttribute('#tubeScreen iframe', 'sandbox'), /allow-scripts/);
  // Read-only: no programming controls for visitors.
  assert.strictEqual(await page.$eval('#tvEditor', el => el.innerHTML.trim()), '');
  assert.strictEqual(await page.isVisible('.tv-owner'), false);
  assert.strictEqual(await page.isVisible('#tubePreviewNote'), false);
  assert.deepStrictEqual(errors, [], errors.join(' | '));
  await ctx.close();
});

test('tv: keyboard and phone: channel buttons are reachable and the set fits the screen', async ({ browser, base }) => {
  const ctx = await browser.newContext({ viewport: { width: 375, height: 740 }, isMobile: true, hasTouch: true });
  await isolate(ctx);
  await ctx.route('**/data/tv.json', r => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(TV) }));
  await ctx.addInitScript(() => localStorage.setItem('fitm.tube.shuffle', 'off'));
  const page = await ctx.newPage();
  const errors = watchErrors(page);
  await page.goto(`${base}#youtube`);
  await page.waitForSelector('#tubePlay');
  const overflow = await page.$eval('#view-youtube', v => v.scrollWidth - v.clientWidth);
  assert.ok(overflow <= 1, `the set scrolls sideways on a phone: ${overflow}px`);
  const size = await page.$eval('#tubeUp', b => { const r = b.getBoundingClientRect(); return [r.width, r.height]; });
  assert.ok(size[0] >= 24 && size[1] >= 24, `channel button too small to tap: ${size}`);
  await page.focus('#tubeUp');
  await page.keyboard.press('Enter');
  await page.waitForSelector('#tubePlay');
  assert.strictEqual(await text(page, '#tubeHandle'), 'CH 02 · Shorts');
  assert.strictEqual(await page.getAttribute('.tube-info', 'aria-live'), 'polite', 'program changes are not announced');
  assert.deepStrictEqual(errors, [], errors.join(' | '));
  await ctx.close();
});

test('tv: weekly channels change every Monday (UTC) and are the same for every visitor', async ({ browser, base }) => {
  const { ctx, page, errors } = await tvPage(browser, base);
  const r = await page.evaluate(() => {
    const { programIndex } = window.Tube._test;
    const weekly = { rotation: 'weekly', onAir: 0, programs: [{}, {}, {}] };
    const manual = { rotation: 'manual', onAir: 2, programs: [{}, {}, {}] };
    const at = s => new Date(s);
    return {
      sundayNight: programIndex(weekly, at('2027-01-03T23:59:59.999Z')),
      monday: programIndex(weekly, at('2027-01-04T00:00:00.000Z')),
      sunday: programIndex(weekly, at('2027-01-10T23:59:59.000Z')),
      nextMonday: programIndex(weekly, at('2027-01-11T00:00:00.000Z')),
      shifted: programIndex({ ...weekly, onAir: 1 }, at('2027-01-04T00:00:00.000Z')),
      manualA: programIndex(manual, at('2027-01-04T00:00:00.000Z')),
      manualB: programIndex(manual, at('2031-06-01T00:00:00.000Z')),
      empty: programIndex({ rotation: 'weekly', onAir: 0, programs: [] }),
    };
  });
  assert.strictEqual(r.monday, r.sunday, 'the program changed in the middle of the week');
  assert.strictEqual(r.nextMonday, (r.monday + 1) % 3, 'the program did not move on at Monday 00:00 UTC');
  assert.strictEqual(r.sundayNight, (r.monday + 2) % 3);
  assert.strictEqual(r.shifted, (r.monday + 1) % 3, '"Next program now" must also move a weekly channel on');
  assert.strictEqual(r.manualA, 2); assert.strictEqual(r.manualB, 2, 'a manual channel must not rotate by itself');
  assert.strictEqual(r.empty, -1);
  assert.deepStrictEqual(errors, [], errors.join(' | '));
  await ctx.close();
});

test('tv: unsafe or non-YouTube links never reach the screen', async ({ browser, base }) => {
  const evil = {
    version: 1, channels: [
      { id: 'mix', name: '<img src=x onerror=alert(1)>', enabled: true, rotation: 'manual', onAir: 0, programs: [
        { id: 'p1', url: 'javascript:alert(1)', title: 'js' },
        { id: 'p2', url: 'https://evil.example/watch?v=AAAAAAAAAAA', title: 'other host' },
        { id: 'p3', url: 'http://www.youtube.com/watch?v=AAAAAAAAAAA', title: 'plain http' },
        { id: 'p4', url: 'https://www.youtube.com.evil.example/watch?v=AAAAAAAAAAA', title: 'lookalike' },
        { id: 'p5', url: 'https://user:pw@www.youtube.com/watch?v=AAAAAAAAAAA', title: 'credentials' },
        { id: 'p6', url: 'https://www.youtube.com/watch?v=AAAAAAAAAAA"><script>', title: 'injection' },
        { id: 'p7', url: 'https://youtu.be/DDDDDDDDDDD', title: 'Fine <script>x</script>' },
      ] },
    ],
  };
  const { ctx, page, errors } = await tvPage(browser, base, { tv: evil });
  assert.strictEqual(await text(page, '#tubeProgMeta'), 'On air now · program 1 of 1', 'unsafe programs were kept');
  assert.strictEqual(await text(page, '#tubeProgTitle'), 'Fine <script>x</script>');
  assert.match(await text(page, '#tubeHandle'), /<img src=x/, 'the channel name should be shown as text');
  assert.strictEqual(await page.$('#view-youtube script, #view-youtube img[src="x"]'), null, 'markup from the data was rendered');
  const imgs = await page.$$eval('#view-youtube img', i => i.map(x => x.getAttribute('src')));
  assert.ok(imgs.every(s => s.startsWith('https://i.ytimg.com/vi/DDDDDDDDDDD/')), `unexpected image: ${imgs}`);
  await page.click('#tubePlay');
  assert.ok((await page.getAttribute('#tubeScreen iframe', 'src')).startsWith(`https://www.youtube-nocookie.com/embed/${ID.d}?`));
  const ids = await page.evaluate(() => ['https://www.youtube.com/watch?v=AAAAAAAAAAA', 'https://youtu.be/AAAAAAAAAAA', 'https://m.youtube.com/watch?v=AAAAAAAAAAA', 'https://www.youtube.com/shorts/AAAAAAAAAAA', 'https://www.youtube.com/live/AAAAAAAAAAA',
    'https://www.youtube.com/watch?v=AAAAAAAAAA', 'https://www.youtube.com:8443/watch?v=AAAAAAAAAAA', 'data:text/html,x', 'https://vimeo.com/123456789', 'youtube.com/watch?v=AAAAAAAAAAA']
    .map(window.Tube._test.videoId));
  assert.deepStrictEqual(ids, ['AAAAAAAAAAA', 'AAAAAAAAAAA', 'AAAAAAAAAAA', 'AAAAAAAAAAA', 'AAAAAAAAAAA', '', '', '', '', '']);
  assert.deepStrictEqual(errors, [], errors.join(' | '));
  await ctx.close();
});

test('tv: without data/tv.json the set falls back to the featured videos in links.json', async ({ browser, base }) => {
  const { ctx, page, errors } = await tvPage(browser, base, { status: 404 });
  assert.strictEqual(await text(page, '#tubeHandle'), 'CH 01 · On Air');
  const links = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/links.json'), 'utf8'));
  assert.match(await text(page, '#tubeProgMeta'), new RegExp(`of ${links.youtubeVideos.length}$`));
  assert.deepStrictEqual(errors.filter(e => !/404/.test(e)), [], errors.join(' | '));
  await ctx.close();
});

test('tv: owner programs channels as a draft, previews it, and visitors never see the draft', async ({ browser, base }) => {
  const { ctx, page, errors, dialogs } = await tvPage(browser, base, { owner: true });
  await page.waitForSelector('#tvEditor .tv-channel');
  assert.strictEqual(await page.$$eval('#tvEditor .tv-channel', l => l.length), 4, 'the editor lists every channel, off ones included');
  // Rename channel 1.
  await page.fill('#tvName0', 'Headlines');
  await page.press('#tvName0', 'Tab');
  await page.waitForSelector('#tubePreviewNote:not([hidden])');
  assert.strictEqual(await text(page, '#tubeHandle'), 'CH 01 · Headlines');
  // Add a program to Shorts: a bad link is refused with a reason; a good one is saved.
  const shorts = page.locator('#tvEditor .tv-channel[data-ch="3"]');
  await shorts.locator('[data-tv="add"]').click();
  await page.waitForSelector('#tvProgramDialog[open]');
  await page.fill('#tvProgramForm [name=url]', 'https://evil.example/watch?v=DDDDDDDDDDD');
  await page.click('#tvProgramForm [type=submit]');
  assert.match(await text(page, '#tvProgramError'), /not a YouTube video link/);
  assert.strictEqual(await page.isVisible('#tvProgramDialog'), true, 'the dialog closed on a bad link');
  await page.fill('#tvProgramForm [name=url]', 'https://youtu.be/DDDDDDDDDDD');
  await page.fill('#tvProgramForm [name=title]', 'Short three');
  await page.fill('#tvProgramForm [name=description]', 'Third.');
  await page.click('#tvProgramForm [type=submit]');
  await page.waitForSelector('#tvProgramDialog', { state: 'hidden' });
  assert.strictEqual(await shorts.locator('.tv-programs li').count(), 3);
  // Put it on air, then turn the News channel off and move Shorts up: the preview follows.
  await shorts.locator('.tv-programs li').nth(2).locator('[data-tv="air"]').click();
  await page.uncheck('[data-tv-enabled="0"]');
  await page.locator('#tvEditor .tv-channel[data-ch="3"] [data-tv="up"]').click();
  const preview = await page.$$eval('#tubePresets [data-preset]', b => b.map(x => x.getAttribute('aria-label')));
  assert.deepStrictEqual(preview, ['Channel 1: Shorts'], 'the preview should show exactly what visitors would see');
  await page.click('[data-preset="0"]'); await waitScreen(page);
  assert.strictEqual(await text(page, '#tubeProgTitle'), 'Short three');
  // Show the live programming instead of the draft, and back.
  await page.click('[data-tv="toggle-live"]');
  assert.strictEqual(await page.isVisible('#tubePreviewNote'), false);
  assert.strictEqual(await text(page, '#tubeHandle'), 'CH 01 · News');
  await page.click('[data-tv="toggle-live"]');
  assert.strictEqual(await page.isVisible('#tubePreviewNote'), true);
  // A visitor (owner mode off) on the same browser sees the live programming, not the draft.
  await page.evaluate(() => localStorage.removeItem('fitm.owner.on'));
  await page.reload(); await page.waitForSelector('#tubePlay');
  assert.strictEqual(await text(page, '#tubeHandle'), 'CH 01 · News');
  assert.strictEqual(await page.isVisible('#tubePreviewNote'), false);
  assert.strictEqual(await page.$eval('#tvEditor', el => el.innerHTML.trim()), '');
  assert.deepStrictEqual(dialogs, []);
  assert.deepStrictEqual(errors, [], errors.join(' | '));
  await ctx.close();
});

test('tv: replaced and removed programs go to the private archive and can be put back', async ({ browser, base }) => {
  const { ctx, page, errors, dialogs } = await tvPage(browser, base, { owner: true });
  await page.waitForSelector('#tvEditor .tv-channel');
  const shorts = page.locator('#tvEditor .tv-channel[data-ch="3"]');
  // Replace "Short one" with another video.
  await shorts.locator('.tv-programs li').nth(0).locator('[data-tv="edit"]').click();
  await page.waitForSelector('#tvProgramDialog[open]');
  assert.strictEqual(await page.inputValue('#tvProgramForm [name=url]'), W(ID.b));
  await page.fill('#tvProgramForm [name=url]', W(ID.d));
  await page.fill('#tvProgramForm [name=title]', 'Replacement');
  await page.click('#tvProgramForm [type=submit]');
  await page.waitForSelector('#tvProgramDialog', { state: 'hidden' });
  // Remove "Short two" (asks first).
  await shorts.locator('.tv-programs li', { hasText: 'Short two' }).locator('[data-tv="remove"]').click();
  assert.match(dialogs[0], /private archive.*stays on YouTube/);
  const archived = await page.evaluate(() => JSON.parse(localStorage.getItem('fitm.tv.archive')).map(a => [a.title, a.url, a.channel]));
  assert.deepStrictEqual(archived, [['Short two', W(ID.c), 'Shorts'], ['Short one', W(ID.b), 'Shorts']]);
  assert.match(await text(page, '.tv-archive summary'), /Private archive \(2\)/);
  // Put "Short one" back on the News channel.
  await page.click('.tv-archive summary');
  const item = page.locator('.tv-archive li', { hasText: 'Short one' });
  await item.locator('select').selectOption('0');
  await item.locator('[data-tv="reuse"]').click();
  const news = await page.locator('#tvEditor .tv-channel[data-ch="0"] .tv-programs li').allTextContents();
  assert.ok(news.some(t => /Short one/.test(t)), 'the archived program was not put back');
  // The archive travels in the JSON backup and merges back without duplicates.
  const backup = await page.evaluate(() => window.Tube.exportBackup());
  assert.strictEqual(backup.tvArchive.length, 2);
  const added = await page.evaluate(b => { localStorage.removeItem('fitm.tv.archive'); const n = window.Tube.importBackup(b.tvArchive); return [n, window.Tube.importBackup(b.tvArchive)]; }, backup);
  assert.deepStrictEqual(added, [2, 0]);
  assert.deepStrictEqual(errors, [], errors.join(' | '));
  await ctx.close();
});

test('tv: programming is published through the reviewed workflow; the archive never is', async ({ browser, base }) => {
  const files = repoFiles();
  files['data/tv.json'] = JSON.stringify(TV, null, 2) + '\n';
  const gh = mockGitHub(files);
  const { ctx, page, errors, dialogs } = await tvPage(browser, base, { owner: true, gh, storage: { 'fitm.tv.archive': JSON.stringify([{ url: W(ID.e), title: 'PRIVATE-ARCHIVE-MARKER', description: '', channel: 'x', archivedAt: '2026-12-01' }]) } });
  await page.waitForSelector('#tvEditor .tv-channel');
  await page.fill('#tvName0', 'Headlines'); await page.press('#tvName0', 'Tab');
  await page.locator('#tvEditor .tv-channel[data-ch="3"] [data-tv="next"]').click();
  await page.goto(`${base}#import`);
  await page.click('#ownerPublishBtn');
  await page.waitForSelector('#publishReview[open]');
  const row = page.locator('#prBody .pr-list > li', { hasText: 'tv.json' });
  assert.strictEqual(await row.count(), 1, 'tv.json is not in the review');
  assert.strictEqual(await row.locator('.pr-warn').count(), 0, 'a draft from the live version must not show as a conflict');
  assert.strictEqual(await row.locator('input[data-pr-file]').isChecked(), true);
  for (const el of await page.$$('#prBody input[data-pr-file]')) {
    const name = await el.evaluate(x => x.closest('li').querySelector('strong').textContent);
    if (name !== 'tv.json' && await el.isChecked()) await el.uncheck();
  }
  for (const el of await page.$$('#prBody input[data-pr-entry]')) if (await el.isChecked()) await el.uncheck();
  await page.click('#prGo');
  await page.waitForFunction(() => /Published|Nothing|Could not/.test(document.querySelector('#ownerStatus').textContent));
  assert.match(await text(page, '#ownerStatus'), /Published/);
  const sent = gh.lastCommit.files['data/tv.json'];
  assert.ok(sent, 'tv.json was not committed');
  assert.ok(!/PRIVATE-ARCHIVE-MARKER|archivedAt|tvArchive/.test(JSON.stringify(gh.lastCommit.files)), 'the private archive was published');
  const out = JSON.parse(sent);
  assert.deepStrictEqual(validate(schema, out), [], 'published programming does not match its schema');
  assert.strictEqual(out.channels[0].name, 'Headlines');
  assert.strictEqual(out.channels[3].onAir, 0, '"Next program now" did not move the manual channel on (1 → 0 of 2)');
  assert.deepStrictEqual(out.channels.map(c => c.id), ['news', 'hidden', 'empty', 'shorts'], 'channel order or ids changed');
  const changed = Object.keys(gh.lastCommit.files).filter(f => gh.lastCommit.files[f] !== files[f]);
  assert.deepStrictEqual(changed, ['data/tv.json'], 'publishing programming changed other files (or source code)');
  assert.strictEqual(gh.patches[0].force, false);
  assert.deepStrictEqual(dialogs, []);
  assert.deepStrictEqual(errors, [], errors.join(' | '));
  await ctx.close();
});

test('tv: a live change made after the draft started is kept, not silently overwritten', async ({ browser, base }) => {
  // The draft starts from TV (what the site served). Meanwhile the live file gained edits from elsewhere.
  const live = JSON.parse(JSON.stringify(TV));
  live.channels[0].name = 'News (live)';        // changed live AND in the draft: a conflict
  live.channels[2].name = 'Empty (live)';       // changed live only: the draft's stale copy must not undo it
  const files = repoFiles();
  files['data/tv.json'] = JSON.stringify(live, null, 2) + '\n';
  const gh = mockGitHub(files);
  const { ctx, page, errors, dialogs } = await tvPage(browser, base, { owner: true, gh });
  await page.waitForSelector('#tvEditor .tv-channel');
  await page.fill('#tvName0', 'Headlines'); await page.press('#tvName0', 'Tab');
  await page.fill('#tvName3', 'Clips'); await page.press('#tvName3', 'Tab');
  await page.goto(`${base}#import`);
  await page.click('#ownerPublishBtn');
  await page.waitForSelector('#publishReview[open]');
  const row = page.locator('#prBody .pr-list > li', { hasText: 'tv.json' });
  assert.match(await row.locator('.pr-warn').textContent(), /channels: Headlines/, 'the channel changed in both places is not flagged');
  assert.ok(!/Empty|Clips/.test(await row.locator('.pr-warn').textContent()), 'only the channel changed in both places is a conflict');
  for (const el of await page.$$('#prBody input[data-pr-file]')) {
    const name = await el.evaluate(x => x.closest('li').querySelector('strong').textContent);
    if (name !== 'tv.json' && await el.isChecked()) await el.uncheck();
  }
  for (const el of await page.$$('#prBody input[data-pr-entry]')) if (await el.isChecked()) await el.uncheck();
  await page.click('#prGo');
  await page.waitForFunction(() => /Published|Nothing|Could not/.test(document.querySelector('#ownerStatus').textContent));
  const out = JSON.parse(gh.lastCommit.files['data/tv.json']);
  assert.deepStrictEqual(out.channels.map(c => c.name), ['News (live)', 'Hidden', 'Empty (live)', 'Clips']);
  assert.deepStrictEqual(validate(schema, out), []);
  // The draft is kept (it still holds the unpublished rename), and a second publish flags the same conflict again.
  assert.ok(await page.evaluate(() => !!localStorage.getItem('fitm.tv.v1')), 'the draft with the declined change was thrown away');
  await page.click('#ownerPublishBtn');
  await page.waitForSelector('#publishReview[open]');
  assert.match(await page.locator('#prBody .pr-list > li', { hasText: 'tv.json' }).locator('.pr-warn').textContent(), /channels: Headlines/, 'the conflict did not survive the first publish');
  assert.deepStrictEqual(dialogs, []);
  assert.deepStrictEqual(errors, [], errors.join(' | '));
  await ctx.close();
});

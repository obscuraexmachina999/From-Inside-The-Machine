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
    { id: 'news', name: 'News', enabled: true, rotation: 'manual', onAir: 'p-aaaaaa', programs: [program(ID.a, 'Morning report', 'What happened overnight.')] },
    { id: 'hidden', name: 'Hidden', enabled: false, rotation: 'manual', onAir: 'p-eeeeee', programs: [program(ID.e, 'Not for visitors')] },
    { id: 'empty', name: 'Empty', enabled: true, rotation: 'manual', onAir: '', programs: [] },
    { id: 'shorts', name: 'Shorts', enabled: true, rotation: 'manual', onAir: 'p-cccccc', programs: [program(ID.b, 'Short one', 'First.'), program(ID.c, 'Short two', 'Second <b>bold</b>?')] },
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
  assert.strictEqual(await page.locator('#tubeProgDesc b').count(), 0);
  // Up again wraps round; down goes back; presets jump straight there.
  await page.click('#tubeUp'); await waitScreen(page);
  assert.strictEqual(await text(page, '#tubeHandle'), 'CH 01 · News');
  await page.click('#tubeDown'); await waitScreen(page);
  assert.strictEqual(await text(page, '#tubeHandle'), 'CH 02 · Shorts');
  await page.click('[data-preset="0"]'); await waitScreen(page);
  assert.strictEqual(await text(page, '#tubeProgTitle'), 'Morning report');
  // Play: privacy-enhanced embed built from the id, sandboxed, and only this channel's on-air program (looped).
  await page.click('#tubePlay');
  const src = await page.getAttribute('#tubeScreen iframe', 'src');
  const u = new URL(src);
  assert.strictEqual(u.origin + u.pathname, `https://www.youtube-nocookie.com/embed/${ID.a}`);
  assert.strictEqual(u.searchParams.get('playlist'), ID.a, 'playback must not continue into other programs or channels');
  assert.ok(![ID.b, ID.c, ID.e].some(x => src.includes(x)), `another channel's video is in the player: ${src}`);
  assert.match(await page.getAttribute('#tubeScreen iframe', 'sandbox'), /allow-scripts/);
  assert.strictEqual(await text(page, '#tubeProgTitle'), 'Morning report', 'the captions do not match the video playing');
  // The other channel plays its own program only.
  await page.click('#tubeUp'); await waitScreen(page);
  await page.click('#tubePlay');
  const src2 = new URL(await page.getAttribute('#tubeScreen iframe', 'src'));
  assert.strictEqual(src2.pathname, `/embed/${ID.c}`);
  assert.strictEqual(src2.searchParams.get('playlist'), ID.c);
  assert.strictEqual(await text(page, '#tubeProgTitle'), 'Short two');
  await page.click('[data-preset="0"]'); await waitScreen(page);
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
    const { programIndex, mondayOf } = window.Tube._test;
    const progs = [{ id: 'a' }, { id: 'b' }, { id: 'c' }];
    const weekly = { rotation: 'weekly', onAir: 'b', since: '2027-01-04', programs: progs };
    const manual = { rotation: 'manual', onAir: 'c', programs: progs };
    const at = s => new Date(s);
    return {
      sundayBefore: programIndex(weekly, at('2027-01-03T23:59:59.999Z')),
      monday: programIndex(weekly, at('2027-01-04T00:00:00.000Z')),
      sunday: programIndex(weekly, at('2027-01-10T23:59:59.000Z')),
      nextMonday: programIndex(weekly, at('2027-01-11T00:00:00.000Z')),
      weekAfter: programIndex(weekly, at('2027-01-18T00:00:00.000Z')),
      manualA: programIndex(manual, at('2027-01-04T00:00:00.000Z')),
      manualB: programIndex(manual, at('2031-06-01T00:00:00.000Z')),
      missing: programIndex({ rotation: 'manual', onAir: 'gone', programs: progs }),
      empty: programIndex({ rotation: 'weekly', onAir: '', programs: [] }),
      monday1: mondayOf(at('2027-01-10T23:59:59.000Z')), monday2: mondayOf(at('2027-01-11T00:00:00.000Z')),
    };
  });
  assert.strictEqual(r.monday, 1, 'a weekly channel must show its named program in the week of since');
  assert.strictEqual(r.sunday, 1, 'the program changed in the middle of the week');
  assert.strictEqual(r.nextMonday, 2, 'the program did not move on at Monday 00:00 UTC');
  assert.strictEqual(r.weekAfter, 0, 'the rotation does not wrap round');
  assert.strictEqual(r.sundayBefore, 0);
  assert.strictEqual(r.manualA, 2); assert.strictEqual(r.manualB, 2, 'an on-demand channel must not rotate by itself');
  assert.strictEqual(r.missing, 0);
  assert.deepStrictEqual([r.monday1, r.monday2], ['2027-01-04', '2027-01-11']);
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
  assert.strictEqual(await page.locator('#view-youtube script, #view-youtube img[src="x"]').count(), 0, 'markup from the data was rendered');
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
  assert.strictEqual(await text(page, '#tubeHandle'), 'CH 02 · Shorts', 'the set should stay on the same channel');
  assert.strictEqual(await text(page, '#tubeProgTitle'), 'Short two', 'the live programming is not shown');
  await page.click('[data-tv="toggle-live"]');
  assert.strictEqual(await page.isVisible('#tubePreviewNote'), true);
  assert.strictEqual(await text(page, '#tubeProgTitle'), 'Short three');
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
  assert.strictEqual(out.channels[3].onAir, 'p-bbbbbb', '"Next program now" did not move the on-demand channel on (Short two → Short one)');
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

/* ---------- Review round 2 ---------- */

async function reviewTv(page, base) {
  await page.goto(`${base}#import`);
  await page.click('#ownerPublishBtn');
  await page.waitForSelector('#publishReview[open]');
  for (const el of await page.$$('#prBody input[data-pr-file]')) {
    const name = await el.evaluate(x => x.closest('li').querySelector('strong').textContent);
    if (name !== 'tv.json' && await el.isChecked()) await el.uncheck();
  }
  for (const el of await page.$$('#prBody input[data-pr-entry]')) if (await el.isChecked()) await el.uncheck();
  return page.locator('#prBody .pr-list > li', { hasText: 'tv.json' });
}
async function publishReviewed(page) {
  await page.click('#prGo');
  await page.waitForFunction(() => /Published|Nothing|Could not/.test(document.querySelector('#ownerStatus').textContent));
  return text(page, '#ownerStatus');
}
async function rename(page, i, name) { await page.fill(`#tvName${i}`, name); await page.press(`#tvName${i}`, 'Tab'); }
const draftOf = page => page.evaluate(() => JSON.parse(localStorage.getItem('fitm.tv.v1') || 'null'));
const onAirTitle = (page, ch) => page.locator(`#tvEditor .tv-channel[data-ch="${ch}"] .tv-programs li.on-air strong`).textContent();

test('tv: the player and its captions always show the same program; editing the program on air resets the player', async ({ browser, base }) => {
  const { ctx, page, errors } = await tvPage(browser, base, { owner: true });
  await page.waitForSelector('#tvEditor .tv-channel');
  await page.click('[data-preset="1"]'); await waitScreen(page);
  await page.click('#tubePlay');
  assert.match(await page.getAttribute('#tubeScreen iframe', 'src'), new RegExp(`/embed/${ID.c}\\?`));
  // The owner puts another program on air on this channel: the old video must not keep playing under the new captions.
  await page.locator('#tvEditor .tv-channel[data-ch="3"] .tv-programs li').nth(0).locator('[data-tv="air"]').click();
  assert.strictEqual(await text(page, '#tubeProgTitle'), 'Short one');
  assert.strictEqual(await page.locator('#tubeScreen iframe').count(), 0, 'the old video kept playing under the new program\'s title');
  await page.click('#tubePlay');
  assert.match(await page.getAttribute('#tubeScreen iframe', 'src'), new RegExp(`/embed/${ID.b}\\?.*playlist=${ID.b}$`));
  // An unrelated edit (renaming another channel) leaves the player alone.
  await rename(page, 0, 'Headlines');
  assert.ok(await page.$('#tubeScreen iframe'), 'an unrelated edit stopped the video');
  // Reordering channels keeps the set on the same channel.
  await page.locator('#tvEditor .tv-channel[data-ch="3"] [data-tv="up"]').click();
  await page.locator('#tvEditor .tv-channel[data-ch="2"] [data-tv="up"]').click();
  assert.match(await text(page, '#tubeHandle'), /Shorts$/, 'reordering channels changed the channel on the set');
  assert.strictEqual(await text(page, '#tubeProgTitle'), 'Short one');
  assert.deepStrictEqual(errors, [], errors.join(' | '));
  await ctx.close();
});

test('tv: the program on air stays put when other programs are added, removed or put back (on demand)', async ({ browser, base }) => {
  const { ctx, page, errors } = await tvPage(browser, base, { owner: true });
  await page.waitForSelector('#tvEditor .tv-channel');
  const shorts = page.locator('#tvEditor .tv-channel[data-ch="3"]');
  assert.strictEqual(await onAirTitle(page, 3), 'Short two');
  // Remove the program before it: the same program stays on air (a position would have shifted to the wrong one).
  await shorts.locator('.tv-programs li', { hasText: 'Short one' }).locator('[data-tv="remove"]').click();
  assert.strictEqual(await onAirTitle(page, 3), 'Short two', 'removing another program changed what is on air');
  // Add one, and put the archived one back: still the same.
  await shorts.locator('[data-tv="add"]').click();
  await page.fill('#tvProgramForm [name=url]', W(ID.d)); await page.fill('#tvProgramForm [name=title]', 'Short three');
  await page.click('#tvProgramForm [type=submit]');
  await page.waitForSelector('#tvProgramDialog', { state: 'hidden' });
  await page.click('.tv-archive summary');
  await page.locator('.tv-archive li', { hasText: 'Short one' }).locator('select').selectOption('3');
  await page.locator('.tv-archive li', { hasText: 'Short one' }).locator('[data-tv="reuse"]').click();
  assert.strictEqual(await onAirTitle(page, 3), 'Short two');
  assert.strictEqual((await draftOf(page)).channels[3].onAir, 'p-cccccc');
  // Removing the program on air is a deliberate change: the next one comes on.
  await shorts.locator('.tv-programs li', { hasText: 'Short two' }).locator('[data-tv="remove"]').click();
  assert.strictEqual(await onAirTitle(page, 3), 'Short three');
  assert.strictEqual(await text(page, '#tubeProgTitle'), 'Morning report', 'the set should still be on channel 1');
  assert.deepStrictEqual(errors, [], errors.join(' | '));
  await ctx.close();
});

test('tv: the program on air stays put when other programs are added, removed or reordered (weekly)', async ({ browser, base }) => {
  // A weekly channel anchored three weeks ago on program A: this week it shows D (A, B, C, D, E → +3).
  const tv = JSON.parse(JSON.stringify(TV));
  const WEEK = 7 * 864e5, MONDAY0 = 4 * 864e5;
  const monday = new Date(MONDAY0 + (Math.floor((Date.now() - MONDAY0) / WEEK) - 3) * WEEK).toISOString().slice(0, 10);
  tv.channels[3] = { id: 'shorts', name: 'Shorts', enabled: true, rotation: 'weekly', onAir: 'p-aaaaaa', since: monday, programs: [program(ID.a, 'A'), program(ID.b, 'B'), program(ID.c, 'C'), program(ID.d, 'D'), program(ID.e, 'E')] };
  const { ctx: ctx2, page: p, errors: errors2 } = await tvPage(browser, base, { owner: true, tv });
  await p.waitForSelector('#tvEditor .tv-channel');
  assert.strictEqual(await onAirTitle(p, 3), 'D');
  const shorts = p.locator('#tvEditor .tv-channel[data-ch="3"]');
  await shorts.locator('.tv-programs li').filter({ has: p.locator('strong', { hasText: /^A$/ }) }).locator('[data-tv="remove"]').click();
  assert.strictEqual(await onAirTitle(p, 3), 'D', 'removing another program changed this week\'s program');
  await shorts.locator('[data-tv="add"]').click();
  await p.fill('#tvProgramForm [name=url]', 'https://youtu.be/FFFFFFFFFFF'); await p.fill('#tvProgramForm [name=title]', 'F');
  await p.click('#tvProgramForm [type=submit]');
  await p.waitForSelector('#tvProgramDialog', { state: 'hidden' });
  assert.strictEqual(await onAirTitle(p, 3), 'D', 'adding a program changed this week\'s program');
  // Next Monday it moves on to the program after D, in the channel's order.
  const later = await p.evaluate(() => {
    const d = JSON.parse(localStorage.getItem('fitm.tv.v1')).channels[3];
    const { programIndex, mondayOf } = window.Tube._test;
    const next = new Date(Date.parse(`${mondayOf()}T00:00:00Z`) + 7 * 864e5);
    return { now: d.programs[programIndex(d)].title, next: d.programs[programIndex(d, next)].title, since: d.since, monday: mondayOf() };
  });
  assert.deepStrictEqual([later.now, later.next], ['D', 'E']);
  assert.strictEqual(later.since, later.monday, 'the re-anchored channel should count from this week');
  // Reordering the list (pure function, as the three-way merge or a hand edit can do) keeps this week's program too.
  const reordered = await p.evaluate(() => {
    const { keepOnAir, showing, programIndex } = window.Tube._test;
    const ch = JSON.parse(localStorage.getItem('fitm.tv.v1')).channels[3];
    const was = showing([ch]);
    ch.programs.reverse();
    keepOnAir(was, [ch]);
    return ch.programs[programIndex(ch)].title;
  });
  assert.strictEqual(reordered, 'D');
  // Switching the rotation keeps the program too.
  await p.selectOption('[data-tv-rotation="3"]', 'manual');
  assert.strictEqual(await onAirTitle(p, 3), 'D');
  // A new (weekly) channel starts its first program this week, anchored, so the published file passes the checks.
  await p.click('[data-tv="add-channel"]');
  await p.locator('#tvEditor .tv-channel[data-ch="4"] [data-tv="add"]').click();
  await p.fill('#tvProgramForm [name=url]', 'https://youtu.be/GGGGGGGGGGG'); await p.fill('#tvProgramForm [name=title]', 'First');
  await p.click('#tvProgramForm [type=submit]');
  await p.waitForSelector('#tvProgramDialog', { state: 'hidden' });
  const fresh = await p.evaluate(() => { const c = JSON.parse(localStorage.getItem('fitm.tv.v1')).channels[4]; return [c.rotation, c.onAir === c.programs[0].id, c.since === window.Tube._test.mondayOf()]; });
  assert.deepStrictEqual(fresh, ['weekly', true, true], 'a new weekly channel was not anchored to this week');
  assert.strictEqual(await onAirTitle(p, 4), 'First');
  assert.deepStrictEqual(errors2, [], errors2.join(' | '));
  await ctx2.close();
});

test('tv: after a merged publish the TV takes what was actually committed, and keeps only unpublished work as a draft', async ({ browser, base }) => {
  const live = JSON.parse(JSON.stringify(TV));
  live.channels[1].enabled = true;                  // live only: Hidden was switched on elsewhere
  const files = repoFiles();
  files['data/tv.json'] = JSON.stringify(live, null, 2) + '\n';
  const gh = mockGitHub(files);
  const { ctx, page, errors } = await tvPage(browser, base, { owner: true, gh });
  await page.waitForSelector('#tvEditor .tv-channel');
  await rename(page, 3, 'Clips');
  const row = await reviewTv(page, base);
  assert.strictEqual(await row.locator('.pr-warn').count(), 0);
  assert.match(await publishReviewed(page), /Published/);
  const out = JSON.parse(gh.lastCommit.files['data/tv.json']);
  assert.deepStrictEqual(out.channels.map(c => [c.name, c.enabled]), [['News', true], ['Hidden', true], ['Empty', true], ['Clips', true]]);
  // The TV's own state is the committed file, merge included, not the unmerged draft (which still had Hidden off).
  const d = await draftOf(page);
  assert.deepStrictEqual(d.channels, out.channels, 'the TV kept the unmerged draft instead of what was published');
  assert.ok(d.publishedAt, 'a fully published draft should wait for the live file and then go');
  await page.goto(`${base}#youtube`); await page.waitForSelector('#tubePlay');
  const labels = await page.$$eval('#tubePresets [data-preset]', b => b.map(x => x.getAttribute('aria-label')));
  assert.deepStrictEqual(labels, ['Channel 1: News', 'Channel 2: Hidden', 'Channel 3: Clips']);
  await page.click('[data-tv="toggle-live"]');
  assert.deepStrictEqual(await page.$$eval('#tubePresets [data-preset]', b => b.map(x => x.getAttribute('aria-label'))), labels, 'the live view does not match the commit');
  assert.deepStrictEqual(errors, [], errors.join(' | '));
  await ctx.close();
});

test('tv: an older publishing record kept by owner mode cannot override the record of the current draft', async ({ browser, base }) => {
  const files = repoFiles();
  files['data/tv.json'] = JSON.stringify(TV, null, 2) + '\n';
  const gh = mockGitHub(files);
  // Owner mode remembers a much older tv.json (published from this browser long ago).
  const ancient = JSON.parse(JSON.stringify(TV));
  ancient.channels[3].name = 'Ancient shorts'; ancient.channels[0].name = 'Old news';
  const { ctx, page, errors } = await tvPage(browser, base, { owner: true, gh, storage: { 'fitm.owner.base': JSON.stringify({ 'data/tv.json': JSON.stringify(ancient, null, 2) + '\n' }) } });
  await page.waitForSelector('#tvEditor .tv-channel');
  await rename(page, 3, 'Clips');                    // the draft starts from the current live file
  const row = await reviewTv(page, base);
  assert.strictEqual(await row.locator('.pr-warn').count(), 0, 'the old record was used: a change made from the current version is shown as a conflict');
  assert.strictEqual(await row.locator('input[data-pr-file]').isChecked(), true);
  assert.match(await publishReviewed(page), /Published/);
  assert.deepStrictEqual(JSON.parse(gh.lastCommit.files['data/tv.json']).channels.map(c => c.name), ['News', 'Hidden', 'Empty', 'Clips']);
  assert.deepStrictEqual(errors, [], errors.join(' | '));
  await ctx.close();
});

test('tv: edits made in another tab while the review is open are kept for the next publish', async ({ browser, base }) => {
  const files = repoFiles();
  files['data/tv.json'] = JSON.stringify(TV, null, 2) + '\n';
  const gh = mockGitHub(files);
  const { ctx, page, errors } = await tvPage(browser, base, { owner: true, gh });
  await page.waitForSelector('#tvEditor .tv-channel');
  await rename(page, 0, 'Headlines');
  await reviewTv(page, base);                        // the review holds Headlines only
  // A second tab of the same browser edits the draft meanwhile.
  const tab = await ctx.newPage();
  const errors2 = watchErrors(tab);
  await tab.goto(`${base}#youtube`);
  await tab.waitForSelector('#tvEditor .tv-channel');
  assert.strictEqual(await tab.inputValue('#tvName0'), 'Headlines');
  await rename(tab, 3, 'Clips');
  assert.match(await publishReviewed(page), /Published/);
  assert.deepStrictEqual(JSON.parse(gh.lastCommit.files['data/tv.json']).channels.map(c => c.name), ['Headlines', 'Hidden', 'Empty', 'Shorts'], 'the commit should be exactly what was reviewed');
  const d = await draftOf(page);
  assert.deepStrictEqual(d.channels.map(c => c.name), ['Headlines', 'Hidden', 'Empty', 'Clips'], 'the edit made during the review was lost');
  assert.ok(!d.publishedAt, 'the draft was marked as published although it holds an unpublished edit');
  // The next review offers it, without a conflict, and publishes it.
  const row = await reviewTv(page, base);
  assert.strictEqual(await row.locator('.pr-warn').count(), 0);
  assert.match(await publishReviewed(page), /Published/);
  assert.deepStrictEqual(JSON.parse(gh.lastCommit.files['data/tv.json']).channels.map(c => c.name), ['Headlines', 'Hidden', 'Empty', 'Clips']);
  assert.deepStrictEqual([...errors, ...errors2], []);
  await ctx.close();
});

test('tv: two owner browsers editing at once: separate changes merge, a shared one is flagged, nothing is lost', async ({ browser, base }) => {
  const files = repoFiles();
  files['data/tv.json'] = JSON.stringify(TV, null, 2) + '\n';
  const gh = mockGitHub(files);                      // one GitHub for both browsers
  const A = await tvPage(browser, base, { owner: true, gh });
  const B = await tvPage(browser, base, { owner: true, gh });
  await A.page.waitForSelector('#tvEditor .tv-channel'); await B.page.waitForSelector('#tvEditor .tv-channel');
  await rename(A.page, 0, 'A news');
  await rename(B.page, 0, 'B news');                 // both rename channel 1
  await rename(B.page, 3, 'B shorts');               // only B renames channel 4
  await reviewTv(A.page, base);
  assert.match(await publishReviewed(A.page), /Published/);
  const row = await reviewTv(B.page, base);
  assert.match(await row.locator('.pr-warn').textContent(), /channels: B news/, 'the channel both browsers changed is not flagged');
  assert.match(await publishReviewed(B.page), /Published/);
  const out = JSON.parse(gh.lastCommit.files['data/tv.json']);
  assert.deepStrictEqual(out.channels.map(c => c.name), ['A news', 'Hidden', 'Empty', 'B shorts'], 'A\'s change was overwritten or B\'s was lost');
  // B keeps its declined rename as a draft; its live view shows the commit, A's rename included.
  assert.deepStrictEqual((await draftOf(B.page)).channels.map(c => c.name), ['B news', 'Hidden', 'Empty', 'B shorts']);
  await B.page.goto(`${base}#youtube`); await B.page.waitForSelector('#tubePlay');
  await B.page.click('[data-tv="toggle-live"]');
  await B.page.click('[data-preset="0"]'); await waitScreen(B.page);
  assert.strictEqual(await text(B.page, '#tubeHandle'), 'CH 01 · A news');
  assert.deepStrictEqual([...A.errors, ...B.errors], []);
  await A.ctx.close(); await B.ctx.close();
});

test('tv: when browser storage is full nothing claims to be saved, and nothing typed or archived is lost', async ({ browser, base }) => {
  const { ctx, page, errors, dialogs } = await tvPage(browser, base, { owner: true });
  await page.waitForSelector('#tvEditor .tv-channel');
  const fill = key => page.evaluate(k => {
    const real = Storage.prototype.setItem;
    window.__realSet = window.__realSet || real;
    Storage.prototype.setItem = function (name, v) { if (name === k) throw new DOMException('full', 'QuotaExceededError'); return window.__realSet.call(this, name, v); };
  }, key);
  const unfill = () => page.evaluate(() => { Storage.prototype.setItem = window.__realSet; });
  const toast = () => text(page, '#toast');
  // A rename that cannot be stored is undone on screen and reported; no draft appears.
  await fill('fitm.tv.v1');
  await rename(page, 0, 'Headlines');
  assert.match(await toast(), /NOT saved/);
  assert.strictEqual(await page.inputValue('#tvName0'), 'News', 'the editor shows a change that was not saved');
  assert.strictEqual(await text(page, '#tubeHandle'), 'CH 01 · News');
  assert.strictEqual(await page.isVisible('#tubePreviewNote'), false);
  assert.strictEqual(await draftOf(page), null);
  // A new program that cannot be stored: the dialog stays open with everything typed in it.
  const shorts = page.locator('#tvEditor .tv-channel[data-ch="3"]');
  await shorts.locator('[data-tv="add"]').click();
  await page.fill('#tvProgramForm [name=url]', W(ID.d)); await page.fill('#tvProgramForm [name=title]', 'Typed title'); await page.fill('#tvProgramForm [name=description]', 'Typed words');
  await page.click('#tvProgramForm [type=submit]');
  assert.match(await text(page, '#tvProgramError'), /Not saved: browser storage is full/);
  assert.strictEqual(await page.isVisible('#tvProgramDialog'), true);
  assert.deepStrictEqual([await page.inputValue('#tvProgramForm [name=title]'), await page.inputValue('#tvProgramForm [name=description]')], ['Typed title', 'Typed words']);
  assert.ok(!/Saved in this browser/.test(await toast()), 'a toast claimed the program was saved');
  assert.strictEqual(await shorts.locator('.tv-programs li').count(), 2);
  // Space is freed: pressing Save again works.
  await unfill();
  await page.click('#tvProgramForm [type=submit]');
  await page.waitForSelector('#tvProgramDialog', { state: 'hidden' });
  assert.match(await toast(), /Saved in this browser/);
  assert.strictEqual((await draftOf(page)).channels[3].programs.length, 3);
  // The archive cannot be written: a program is not removed or replaced, because it would be lost.
  await fill('fitm.tv.archive');
  await shorts.locator('.tv-programs li', { hasText: 'Short one' }).locator('[data-tv="remove"]').click();
  assert.strictEqual(dialogs.length, 1);
  assert.match(await toast(), /archive could not keep that program/);
  assert.strictEqual(await shorts.locator('.tv-programs li', { hasText: 'Short one' }).count(), 1, 'a program was removed without an archived copy');
  await shorts.locator('.tv-programs li', { hasText: 'Short two' }).locator('[data-tv="edit"]').click();
  await page.fill('#tvProgramForm [name=url]', W(ID.e));
  await page.click('#tvProgramForm [type=submit]');
  assert.match(await text(page, '#tvProgramError'), /could not be archived/);
  await page.click('#tvProgramCancel');
  assert.strictEqual((await draftOf(page)).channels[3].programs.find(x => x.title === 'Short two').url, W(ID.c), 'a program was replaced without an archived copy');
  // Restoring an archive from a backup that cannot be stored reports it and counts nothing.
  const n = await page.evaluate(() => window.Tube.importBackup([{ url: 'https://youtu.be/FFFFFFFFFFF', title: 'From backup' }]));
  assert.strictEqual(n, 0);
  assert.match(await toast(), /NOT restored/);
  await unfill();
  assert.deepStrictEqual(errors, [], errors.join(' | '));
  await ctx.close();
});

/* ---------- Review round 3: the draft changes after it was submitted for review ---------- */

async function reviewWithSecondTab(browser, base, before, during) {
  const files = repoFiles();
  files['data/tv.json'] = JSON.stringify(TV, null, 2) + '\n';
  const gh = mockGitHub(files);
  const { ctx, page, errors } = await tvPage(browser, base, { owner: true, gh });
  await page.waitForSelector('#tvEditor .tv-channel');
  await before(page);
  await reviewTv(page, base);                        // what is submitted for review is fixed here
  const tab = await ctx.newPage();
  const errors2 = watchErrors(tab);
  await tab.goto(`${base}#youtube`);
  await tab.waitForSelector('#tvEditor .tv-channel');
  await during(tab);
  assert.match(await publishReviewed(page), /Published/);
  return { ctx, page, gh, errors: () => [...errors, ...errors2] };
}

test('tv: a change reverted in another tab during the review is not lost', async ({ browser, base }) => {
  const { ctx, page, gh, errors } = await reviewWithSecondTab(browser, base,
    p => rename(p, 0, 'Headlines'),                  // submitted: Headlines
    t => rename(t, 0, 'News'));                      // meanwhile, back to the live name
  assert.deepStrictEqual(JSON.parse(gh.lastCommit.files['data/tv.json']).channels.map(c => c.name), ['Headlines', 'Hidden', 'Empty', 'Shorts'], 'the commit should be what was reviewed');
  const d = await draftOf(page);
  assert.strictEqual(d.channels[0].name, 'News', 'the revert made during the review was lost');
  assert.ok(!d.publishedAt, 'the draft was marked as published although it holds an unpublished revert');
  const row = await reviewTv(page, base);
  assert.strictEqual(await row.locator('.pr-warn').count(), 0, 'the revert is not a conflict: the live name came from this browser');
  assert.match(await publishReviewed(page), /Published/);
  assert.strictEqual(JSON.parse(gh.lastCommit.files['data/tv.json']).channels[0].name, 'News');
  assert.deepStrictEqual(errors(), []);
  await ctx.close();
});

test('tv: channels reordered in another tab during the review keep their new order', async ({ browser, base }) => {
  const { ctx, page, gh, errors } = await reviewWithSecondTab(browser, base,
    p => rename(p, 3, 'Clips'),
    t => t.locator('#tvEditor .tv-channel[data-ch="3"] [data-tv="up"]').click());   // Clips moves above Empty
  assert.deepStrictEqual(JSON.parse(gh.lastCommit.files['data/tv.json']).channels.map(c => c.id), ['news', 'hidden', 'empty', 'shorts'], 'the commit should be what was reviewed');
  const d = await draftOf(page);
  assert.deepStrictEqual(d.channels.map(c => c.id), ['news', 'hidden', 'shorts', 'empty'], 'the order changed during the review was discarded');
  assert.ok(!d.publishedAt);
  const row = await reviewTv(page, base);
  assert.strictEqual(await row.locator('.pr-warn').count(), 0);
  assert.match(await publishReviewed(page), /Published/);
  assert.deepStrictEqual(JSON.parse(gh.lastCommit.files['data/tv.json']).channels.map(c => [c.id, c.name]), [['news', 'News'], ['hidden', 'Hidden'], ['shorts', 'Clips'], ['empty', 'Empty']]);
  assert.deepStrictEqual(errors(), []);
  await ctx.close();
});

/* The house: the Exit leads to the hallway; each door says where it leads (under construction for now); the hidden
 * fuse box reveals a riddle game and a thank-you note; the Stats page counts this visitor's finds; keys, routing, focus
 * and loading stay with the active room. */
'use strict';
const { test, assert, isolate, watchErrors } = require('./harness');

async function open(browser, base, opts = {}, path = '') {
  const ctx = await browser.newContext(opts);
  await isolate(ctx);
  const page = await ctx.newPage();
  const errors = watchErrors(page);
  await page.goto(base + path);
  return { ctx, page, errors };
}
const shown = (page, sel) => page.locator(sel).isVisible();

test('hallway: the exit leads out to the hallway and every way back returns to the room', async ({ browser, base }) => {
  const { ctx, page, errors } = await open(browser, base, { viewport: { width: 1280, height: 800 } });
  const exit = page.locator('.hotspot[data-house-door="hallway"]');
  assert.strictEqual((await page.textContent('.exit-sign')).trim(), 'EXIT');
  const box = await exit.boundingBox();
  assert.strictEqual(await page.evaluate(({ x, y }) => document.elementFromPoint(x, y).closest(".hotspot").dataset.houseDoor, { x: box.x + box.width / 2, y: box.y + box.height / 2 }), "hallway", 'the exit sits under another object');
  for (const how of ['button', 'escape', 'history']) {
    await exit.click();
    await page.waitForSelector('#outside:not([hidden])');
    assert.ok(page.url().endsWith('#hallway'));
    assert.ok(await page.evaluate(() => document.getElementById('room').inert), 'the room behind can still be used');
    assert.strictEqual(await page.evaluate(() => document.activeElement.id), 'hallTitle');
    if (how === 'button') await page.click('#hallBack');
    else if (how === 'escape') await page.keyboard.press('Escape');
    else await page.goBack();
    await page.waitForSelector('#outside', { state: 'hidden' });
    assert.ok(!new URL(page.url()).hash && page.url().startsWith(base), `${how}: did not return to the room`);
    assert.ok(await page.evaluate(() => document.activeElement.matches('.hotspot[data-house-door="hallway"]')), `${how}: focus did not return to the exit`);
    assert.ok(await page.locator('#terminal').isHidden(), `${how}: a section opened`);
  }
  await page.click('.hotspot[data-view="dashboard"]');
  await page.waitForSelector('#view-dashboard.active');
  assert.deepStrictEqual(errors, [], errors.join(' | '));
  await ctx.close();
});

test('hallway: each door leads somewhere of its own, under construction for now', async ({ browser, base }) => {
  const { ctx, page, errors } = await open(browser, base, { viewport: { width: 1280, height: 800 } }, '#hallway');
  await page.waitForSelector('#outside:not([hidden])');
  const doors = await page.$$eval('#hall .hotspot[data-door]', els => els.map(e => e.dataset.door));
  assert.deepStrictEqual(doors, ['door-3', 'side-door', 'far-door', 'door-5', 'door-4']);
  const names = [];
  for (const d of doors.filter(d => d !== 'side-door')) {
    await page.click(`#hall .hotspot[data-door="${d}"]`);
    await page.waitForSelector('#doorNotice:not([hidden])');
    assert.match(await page.textContent('#doorTitle'), /Under construction/);
    names.push((await page.textContent('#doorName')).trim());
    await page.keyboard.press('Escape'); // closes the notice, not the hallway
    await page.waitForSelector('#doorNotice', { state: 'hidden' });
    assert.ok(await shown(page, '#outside'));
    assert.ok(await page.evaluate(d => document.activeElement.dataset.door === d, d), 'focus did not return to the door');
  }
  assert.strictEqual(new Set(names).size, doors.length - 1, `doors share a destination: ${names}`);
  assert.ok(names[0].includes('Radio Room'));
  assert.deepStrictEqual(errors, [], errors.join(' | '));
  await ctx.close();
});

test('hallway: lights out at the fuse box, follow the red glow, solve the riddles, read the thank-you note', async ({ browser, base }) => {
  const { ctx, page, errors } = await open(browser, base, { viewport: { width: 1280, height: 800 } }, '#hallway');
  await page.waitForSelector('#outside:not([hidden])');
  const glow = page.locator('.hotspot[data-hall="glow"]');
  assert.ok(await glow.isHidden(), 'the glow is visible with the lights on');
  await page.click('.hotspot[data-hall="fuse"]');
  assert.strictEqual(await page.getAttribute('#hall', 'data-lamp'), 'off');
  await glow.click();
  await page.waitForSelector('#riddleChoices .btn');
  const data = await page.evaluate(() => fetch('data/hallway.json').then(r => r.json()));
  for (let i = 0; i < data.riddles.length; i++) {
    const q = data.riddles[i];
    assert.strictEqual(await page.textContent('#riddleStep'), `Riddle ${i + 1} of ${data.riddles.length}`);
    assert.strictEqual(await page.textContent('#riddleQ'), q.question);
    const wrong = q.answer === 0 ? 1 : 0;
    await page.locator('#riddleChoices .btn').nth(wrong).click();
    assert.match(await page.textContent('#riddleSay'), /Not quite/);
    assert.ok(await page.locator('#riddleThanks').isHidden(), 'a wrong answer showed the note');
    await page.locator('#riddleChoices .btn').nth(q.answer).click();
  }
  await page.waitForSelector('#riddleThanks:not([hidden])');
  assert.strictEqual(await page.textContent('#riddleTitle'), 'A thank-you note');
  assert.ok((await page.textContent('#riddleNote')).includes('Thank you'));
  assert.strictEqual(await page.textContent('#riddleSig'), `— ${data.thanks.signature}`);
  // the find is counted on the Stats page, in this browser only
  await page.keyboard.press('Escape'); await page.keyboard.press('Escape');
  await page.waitForSelector('#outside', { state: 'hidden' });
  await page.click('.hotspot[data-view="stats"]');
  await page.waitForSelector('#view-stats.active');
  assert.strictEqual(await page.textContent('#hiddenSpaces .hs-progress'), 'You have found 1 of 4.');
  const items = await page.$$eval('#hiddenSpaces li', l => l.map(x => x.textContent));
  assert.ok(items.some(t => t.startsWith('✓ The note under the door')), items.join(' | '));
  assert.ok(items.filter(t => t.startsWith('?')).length === 3, 'unfound spaces must not be named');
  assert.match(await page.textContent('#hiddenSpaces'), /not counted yet/);
  assert.deepStrictEqual(errors, [], errors.join(' | '));
  await ctx.close();
});

test('hallway: before anything is found, the Stats page names nothing hidden', async ({ browser, base }) => {
  const { ctx, page, errors } = await open(browser, base, { viewport: { width: 1280, height: 800 } }, '#stats');
  await page.waitForSelector('#view-stats.active');
  assert.strictEqual(await page.textContent('#hiddenSpaces .hs-progress'), 'You have found 0 of 4.');
  const text = await page.textContent('#hiddenSpaces ul');
  for (const name of ['Channel 00', 'red-string', 'note under']) assert.ok(!text.includes(name), `spoils ${name}`);
  assert.deepStrictEqual(errors, [], errors.join(' | '));
  await ctx.close();
});

test('hallway: it fits a phone, pans sideways, and the riddle card fits the screen', async ({ browser, base }) => {
  const { ctx, page, errors } = await open(browser, base, { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  await page.evaluate(() => { const r = document.getElementById('room'); r.scrollLeft = r.scrollWidth; });
  await page.tap('.hotspot[data-house-door="hallway"]');
  await page.waitForSelector('#outside:not([hidden])');
  assert.strictEqual(await page.evaluate(() => document.documentElement.scrollWidth), 390);
  await page.evaluate(() => { const h = document.getElementById('hall'); h.scrollLeft = h.scrollWidth; });
  await page.tap('.hotspot[data-hall="fuse"]');
  await page.evaluate(() => { const h = document.getElementById('hall'); h.scrollLeft = (h.scrollWidth - h.clientWidth) / 2; });
  await page.tap('.hotspot[data-hall="glow"]');
  await page.waitForSelector('#riddleChoices .btn');
  const r = await page.evaluate(() => { const b = document.getElementById('riddle').getBoundingClientRect(); return { l: b.left, r: b.right, t: b.top, b: b.bottom }; });
  assert.ok(r.l >= 0 && r.r <= 390 && r.t >= 0 && r.b <= 844, JSON.stringify(r));
  await page.tap('#riddleClose');
  await page.tap('#hallBack');
  await page.waitForSelector('#outside', { state: 'hidden' });
  assert.deepStrictEqual(errors, [], errors.join(' | '));
  await ctx.close();
});

test('house: in the hallway, the room\'s keyboard shortcuts stay with the room behind it', async ({ browser, base }) => {
  const { ctx, page, errors } = await open(browser, base, { viewport: { width: 1280, height: 800 } });
  await page.click('.hotspot[data-house-door="hallway"]');
  await page.waitForSelector('#outside:not([hidden])');
  const labelsBefore = await page.getAttribute('#room', 'class');
  for (const key of ['/', 'l', 'L', '`']) {
    await page.keyboard.press(key);
    await page.waitForTimeout(120);
    assert.ok(await page.locator('#terminal').isHidden(), `${key} opened the room's TV behind the hallway`);
    assert.ok(!(await page.evaluate(() => !!document.querySelector('dialog[open]'))), `${key} opened a dialog behind the hallway`);
    assert.ok(page.url().endsWith('#hallway'), `${key} changed the address: ${page.url()}`);
    assert.ok(await page.evaluate(() => document.getElementById('outside').contains(document.activeElement)), `${key} moved focus out of the hallway`);
  }
  assert.strictEqual(await page.getAttribute('#room', 'class'), labelsBefore, 'L toggled the room\'s labels');
  assert.ok(await page.evaluate(() => window.House.owns('hallway') && !window.House.owns('room')));
  // back home, the room's shortcuts work again
  await page.keyboard.press('Escape');
  await page.waitForSelector('#outside', { state: 'hidden' });
  await page.keyboard.press('/');
  await page.waitForSelector('#view-dashboard.active');
  assert.strictEqual(await page.evaluate(() => document.activeElement.id), 'globalSearch');
  assert.deepStrictEqual(errors, [], errors.join(' | '));
  await ctx.close();
});

test('house: routing and focus between the hallway and the TV\'s sections, both ways and back again', async ({ browser, base }) => {
  const { ctx, page, errors } = await open(browser, base, { viewport: { width: 1280, height: 800 } });
  const state = () => page.evaluate(() => ({
    hall: !document.getElementById('outside').hidden,
    tv: !document.getElementById('terminal').hidden,
    roomInert: document.getElementById('room').inert,
    hash: location.hash,
    focusIn: document.getElementById('outside').contains(document.activeElement) ? 'hallway'
      : document.getElementById('terminal').contains(document.activeElement) ? 'tv'
      : document.getElementById('room').contains(document.activeElement) ? 'room' : document.activeElement.tagName,
  }));
  // hallway -> a section by its address: the hallway closes, the TV opens with focus on it, the room stays behind
  await page.click('.hotspot[data-house-door="hallway"]');
  await page.waitForSelector('#outside:not([hidden])');
  await page.evaluate(() => { location.hash = '#dashboard'; });
  await page.waitForSelector('#view-dashboard.active');
  assert.deepStrictEqual(await state(), { hall: false, tv: true, roomInert: true, hash: '#dashboard', focusIn: 'tv' });
  // Back returns to the hallway: the TV closes, nothing of it is left behind
  await page.goBack();
  await page.waitForSelector('#outside:not([hidden])');
  assert.deepStrictEqual(await state(), { hall: true, tv: false, roomInert: true, hash: '#hallway', focusIn: 'hallway' });
  // Forward to the section again
  await page.goForward();
  await page.waitForSelector('#terminal:not([hidden]) #view-dashboard.active');
  assert.deepStrictEqual(await state(), { hall: false, tv: true, roomInert: true, hash: '#dashboard', focusIn: 'tv' });
  // a section -> the hallway by its address: the TV closes first
  await page.evaluate(() => { location.hash = '#hallway'; });
  await page.waitForSelector('#outside:not([hidden])');
  assert.deepStrictEqual(await state(), { hall: true, tv: false, roomInert: true, hash: '#hallway', focusIn: 'hallway' });
  // Esc from a hallway opened by address goes home, not back into the section
  await page.keyboard.press('Escape');
  await page.waitForSelector('#outside', { state: 'hidden' });
  assert.deepStrictEqual(await state(), { hall: false, tv: false, roomInert: false, hash: '', focusIn: 'room' });
  assert.ok(await page.evaluate(() => document.activeElement.matches('[data-house-door="hallway"]')));
  // the room's sections still open and close normally afterwards
  await page.click('.hotspot[data-view="stats"]');
  await page.waitForSelector('#view-stats.active');
  await page.keyboard.press('Escape');
  await page.waitForSelector('#terminal', { state: 'hidden' });
  assert.ok(!(await state()).hash);
  assert.deepStrictEqual(errors, [], errors.join(' | '));
  await ctx.close();
});

test('house: the hallway photo is not loaded with the room, only on the way in', async ({ browser, base }) => {
  const { ctx, page, errors } = await open(browser, base, { viewport: { width: 1280, height: 800 } });
  const asked = [];
  page.on('request', r => asked.push(new URL(r.url()).pathname));
  await page.reload();
  await page.waitForLoadState('networkidle');
  assert.ok(!asked.some(p => p.endsWith('/assets/hallway.jpg')), 'the room loaded the hallway photo');
  assert.ok(asked.some(p => p.endsWith('/assets/room.jpg')) || await page.evaluate(() => document.querySelector('#scene .scene-img').complete));
  await page.click('.hotspot[data-house-door="hallway"]');
  await page.waitForFunction(() => { const i = document.querySelector('#hall .scene-img'); return i.complete && i.naturalWidth === 1600; });
  assert.ok(asked.some(p => p.endsWith('/assets/hallway.jpg')));
  assert.deepStrictEqual(errors, [], errors.join(' | '));
  await ctx.close();
});

test('house: a room must register with an id, an address and an element', async ({ browser, base }) => {
  const { ctx, page, errors } = await open(browser, base, { viewport: { width: 1280, height: 800 } });
  const err = await page.evaluate(() => { try { window.House.register({ id: 'nowhere' }); return ''; } catch (e) { return e.message; } });
  assert.match(err, /required/);
  assert.ok(await page.evaluate(() => !window.House.isRoomAddress('nowhere') && window.House.isRoomAddress('hallway')));
  assert.deepStrictEqual(errors, [], errors.join(' | '));
  await ctx.close();
});

test('house: malformed or encoded #addresses never break the page', async ({ browser, base }) => {
  const { ctx, page, errors } = await open(browser, base, { viewport: { width: 1280, height: 800 } }, '#%E0%A4%A');
  await page.waitForTimeout(200);
  assert.strictEqual(await page.evaluate(() => window.House.current), 'room');
  assert.ok(await page.locator('#outside').isHidden());
  // from inside the hallway, a malformed address leads home instead of throwing
  await page.click('.hotspot[data-house-door="hallway"]');
  await page.waitForSelector('#outside:not([hidden])');
  for (const bad of ['#%zz', '#%', '#%E0%A4%A']) {
    await page.evaluate(h => { location.hash = h; }, bad);
    await page.waitForTimeout(100);
    assert.strictEqual(await page.evaluate(() => window.House.current), 'room', bad);
    assert.ok(await page.locator('#outside').isHidden(), bad);
    assert.ok(!(await page.evaluate(() => document.getElementById('room').inert)), `${bad}: the room was left inert`);
    await page.click('.hotspot[data-house-door="hallway"]');
    await page.waitForSelector('#outside:not([hidden])');
  }
  // a correctly encoded address still finds its room
  await page.evaluate(() => { location.hash = ''; });
  await page.waitForSelector('#outside', { state: 'hidden' });
  await page.evaluate(() => { location.hash = '#%68allway'; });
  await page.waitForSelector('#outside:not([hidden])');
  // the room's own sections still open after all of it
  await page.keyboard.press('Escape');
  await page.click('.hotspot[data-view="dashboard"]');
  await page.waitForSelector('#view-dashboard.active');
  assert.deepStrictEqual(errors, [], errors.join(' | '));
  await ctx.close();
});

test('house: from the hallway, focus lands on the TV for every section, Stats included', async ({ browser, base }) => {
  const { ctx, page, errors } = await open(browser, base, { viewport: { width: 1280, height: 800 } });
  const views = await page.$$eval('#channelMenu .tab[data-view]', t => t.map(x => x.dataset.view));
  assert.ok(views.includes('stats') && views.length > 10, views.join());
  const focusInTv = () => page.evaluate(() => document.getElementById('terminal').contains(document.activeElement));
  for (const v of views) {
    await page.click('.hotspot[data-house-door="hallway"]');
    await page.waitForSelector('#outside:not([hidden])');
    await page.evaluate(v => { location.hash = '#' + v; }, v);
    await page.waitForSelector(`#terminal:not([hidden])`);
    await page.waitForTimeout(50);
    assert.ok(await focusInTv(), `${v}: focus is on ${await page.evaluate(() => document.activeElement.id || document.activeElement.tagName)}`);
    await page.keyboard.press('Escape'); // keyboard still works from where focus landed
    await page.waitForSelector('#terminal', { state: 'hidden' });
  }
  // by Back and Forward too: hallway -> Stats -> Back (hallway) -> Forward (Stats)
  await page.click('.hotspot[data-house-door="hallway"]');
  await page.waitForSelector('#outside:not([hidden])');
  await page.evaluate(() => { location.hash = '#stats'; });
  await page.waitForSelector('#view-stats.active');
  await page.goBack();
  await page.waitForSelector('#outside:not([hidden])');
  assert.strictEqual(await page.evaluate(() => document.activeElement.id), 'hallTitle');
  await page.goForward();
  await page.waitForSelector('#terminal:not([hidden]) #view-stats.active');
  await page.waitForTimeout(50);
  assert.ok(await focusInTv(), 'Forward to Stats lost focus');
  assert.deepStrictEqual(errors, [], errors.join(' | '));
  await ctx.close();
});

test('house: the hallway leads back into The User\'s Room, from the scene, the HUD, and from deeper rooms', async ({ browser, base }) => {
  const { ctx, page, errors } = await open(browser, base, { viewport: { width: 1280, height: 800 } });
  const atHome = async how => {
    await page.waitForSelector('#outside', { state: 'hidden' });
    assert.strictEqual(await page.evaluate(() => window.House.current), 'room', how);
    assert.ok(!new URL(page.url()).hash, `${how}: ${page.url()}`);
    assert.ok(!(await page.evaluate(() => document.getElementById('room').inert)), `${how}: room left inert`);
    assert.ok(await page.evaluate(() => document.activeElement.matches('[data-house-door="hallway"]')), `${how}: focus not on the exit`);
  };
  // the spot behind you in the scene is visible and on top
  await page.click('.hotspot[data-house-door="hallway"]');
  await page.waitForSelector('#outside:not([hidden])');
  const spot = page.locator('#hall .hotspot[data-house-home]');
  const box = await spot.boundingBox();
  assert.ok(await page.evaluate(({ x, y }) => !!document.elementFromPoint(x, y).closest('[data-house-home]'), { x: box.x + box.width / 2, y: box.y + box.height / 2 }), 'the way home is covered');
  await spot.click();
  await atHome('scene');
  await page.goForward(); // reversible: Forward walks back out
  await page.waitForSelector('#outside:not([hidden])');
  await page.click('#hallHome');
  await atHome('HUD');
  // from a room two doors deep (a stand-in room registered for the test), home retraces both doors at once
  await page.evaluate(() => {
    const s = document.createElement('section'); s.id = 'testRoom'; s.className = 'outside';
    s.innerHTML = '<h2 tabindex="-1" data-house-title>Test room</h2><button type="button" data-house-home id="testHome">Home</button>';
    document.body.appendChild(s);
    window.House.register({ id: 'test-room', hash: 'test-room', el: s });
  });
  await page.click('.hotspot[data-house-door="hallway"]');
  await page.waitForSelector('#outside:not([hidden])');
  await page.evaluate(() => window.House.go('test-room'));
  assert.ok(page.url().endsWith('#test-room'));
  assert.strictEqual(await page.evaluate(() => document.activeElement.textContent), 'Test room');
  await page.click('#testHome');
  await atHome('two rooms deep');
  await page.goForward();
  await page.waitForSelector('#outside:not([hidden])');
  assert.ok(page.url().endsWith('#hallway'), 'Forward should walk back out room by room');
  // opened by its address, the way home leaves no history behind
  await page.goto(base + '#hallway');
  await page.waitForSelector('#outside:not([hidden])');
  await page.click('#hallHome');
  await page.waitForSelector('#outside', { state: 'hidden' });
  assert.strictEqual(await page.evaluate(() => window.House.current), 'room');
  assert.ok(!new URL(page.url()).hash);
  assert.deepStrictEqual(errors, [], errors.join(' | '));
  await ctx.close();
});

test('house: on a phone the way out of the room is always in view, and coming back returns to it', async ({ browser, base }) => {
  for (const viewport of [{ width: 390, height: 844 }, { width: 844, height: 390 }]) {
    const { ctx, page, errors } = await open(browser, base, { viewport, isMobile: true, hasTouch: true });
    const exit = page.locator('#hudExit');
    for (const scroll of ['start', 'end']) { // wherever the room is panned to
      await page.evaluate(s => { const r = document.getElementById('room'); r.scrollLeft = s === 'end' ? r.scrollWidth : 0; }, scroll);
      assert.ok(await exit.isVisible(), `${viewport.width}x${viewport.height} ${scroll}: no way out in view`);
      const b = await exit.boundingBox();
      assert.ok(b.x >= 0 && b.y >= 0 && b.x + b.width <= viewport.width && b.y + b.height <= viewport.height, JSON.stringify(b));
      assert.ok(b.height >= 24, 'too small to tap');
      assert.ok(await page.evaluate(({ x, y }) => document.elementFromPoint(x, y).closest('#hudExit') !== null, { x: b.x + b.width / 2, y: b.y + b.height / 2 }), 'covered');
    }
    await exit.tap();
    await page.waitForSelector('#outside:not([hidden])');
    assert.ok(page.url().endsWith('#hallway'));
    await page.tap('#hallHome');
    await page.waitForSelector('#outside', { state: 'hidden' });
    assert.strictEqual(await page.evaluate(() => document.activeElement.id), 'hudExit', 'focus should return to the button used');
    assert.deepStrictEqual(errors, [], errors.join(' | '));
    await ctx.close();
  }
  // on a wide desktop the whole room fits, the wall's EXIT sign is the way out, and the HUD stays as it was
  const { ctx, page } = await open(browser, base, { viewport: { width: 1600, height: 900 } });
  assert.ok(await page.locator('#hudExit').isHidden());
  assert.ok(await page.locator('.hotspot[data-house-door="hallway"]').isVisible());
  await ctx.close();
});

/* Outside the room: the Exit leads to the hallway; each door says where it leads (under construction for now);
 * the hidden fuse box reveals a riddle game and a thank-you note; the Stats page counts this visitor's finds. */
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
  const exit = page.locator('.hotspot[data-action="exit"]');
  assert.strictEqual((await page.textContent('.exit-sign')).trim(), 'EXIT');
  const box = await exit.boundingBox();
  assert.strictEqual(await page.evaluate(({ x, y }) => document.elementFromPoint(x, y).closest('.hotspot').dataset.action, { x: box.x + box.width / 2, y: box.y + box.height / 2 }), 'exit', 'the exit sits under another object');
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
    assert.ok(await page.evaluate(() => document.activeElement.matches('.hotspot[data-action="exit"]')), `${how}: focus did not return to the exit`);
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
  for (const d of doors) {
    await page.click(`#hall .hotspot[data-door="${d}"]`);
    await page.waitForSelector('#doorNotice:not([hidden])');
    assert.match(await page.textContent('#doorTitle'), /Under construction/);
    names.push((await page.textContent('#doorName')).trim());
    await page.keyboard.press('Escape'); // closes the notice, not the hallway
    await page.waitForSelector('#doorNotice', { state: 'hidden' });
    assert.ok(await shown(page, '#outside'));
    assert.ok(await page.evaluate(d => document.activeElement.dataset.door === d, d), 'focus did not return to the door');
  }
  assert.strictEqual(new Set(names).size, doors.length, `doors share a destination: ${names}`);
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
  assert.strictEqual(await page.textContent('#hiddenSpaces .hs-progress'), 'You have found 1 of 3.');
  const items = await page.$$eval('#hiddenSpaces li', l => l.map(x => x.textContent));
  assert.ok(items.some(t => t.startsWith('✓ The note under the door')), items.join(' | '));
  assert.ok(items.filter(t => t.startsWith('?')).length === 2, 'unfound spaces must not be named');
  assert.match(await page.textContent('#hiddenSpaces'), /not counted yet/);
  assert.deepStrictEqual(errors, [], errors.join(' | '));
  await ctx.close();
});

test('hallway: before anything is found, the Stats page names nothing hidden', async ({ browser, base }) => {
  const { ctx, page, errors } = await open(browser, base, { viewport: { width: 1280, height: 800 } }, '#stats');
  await page.waitForSelector('#view-stats.active');
  assert.strictEqual(await page.textContent('#hiddenSpaces .hs-progress'), 'You have found 0 of 3.');
  const text = await page.textContent('#hiddenSpaces ul');
  for (const name of ['Channel 00', 'red-string', 'note under']) assert.ok(!text.includes(name), `spoils ${name}`);
  assert.deepStrictEqual(errors, [], errors.join(' | '));
  await ctx.close();
});

test('hallway: it fits a phone, pans sideways, and the riddle card fits the screen', async ({ browser, base }) => {
  const { ctx, page, errors } = await open(browser, base, { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  await page.evaluate(() => { const r = document.getElementById('room'); r.scrollLeft = r.scrollWidth; });
  await page.tap('.hotspot[data-action="exit"]');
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

/* Tiny browser test harness on Playwright. Specs call test(name, async ({ page, base, ... }) => {}). */
'use strict';
const assert = require('assert');
const tests = [];
function test(name, fn) { tests.push({ name, fn }); }

/* Pages never reach the internet in tests: every outside request is answered here. */
async function isolate(ctx, stubs = {}) {
  await ctx.route(/^https?:\/\/(?!127\.0\.0\.1)/, route => {
    const url = route.request().url();
    for (const [pattern, reply] of Object.entries(stubs)) if (url.includes(pattern)) return route.fulfill(typeof reply === 'function' ? reply(route.request()) : reply);
    return route.fulfill({ status: 204, body: '' });
  });
}

/* Collect script errors so every test can assert there were none. */
function watchErrors(page) {
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errors.push(m.text()); });
  return errors;
}

module.exports = { test, tests, assert, isolate, watchErrors };

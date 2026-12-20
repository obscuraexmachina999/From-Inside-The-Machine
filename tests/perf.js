#!/usr/bin/env node
/* Front-page load measurement on desktop: unthrottled, and throttled to about 500 kbit/s with 400 ms latency.
 * Outside requests are blocked, so the numbers cover this site's own files. Usage: node tests/perf.js */
'use strict';
const { chromium } = require('playwright');
const { start } = require('./serve');

(async () => {
  const server = await start(0);
  const base = `http://127.0.0.1:${server.address().port}/`;
  const browser = await chromium.launch();
  const out = {};
  for (const [name, throttle] of [['fast', null], ['slow', { latency: 400, downloadThroughput: 500 * 1024 / 8, uploadThroughput: 500 * 1024 / 8 }]]) {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    await ctx.route(/^https?:\/\/(?!127\.0\.0\.1)/, r => r.abort());
    const page = await ctx.newPage();
    const cdp = await ctx.newCDPSession(page);
    await cdp.send('Network.enable');
    if (throttle) await cdp.send('Network.emulateNetworkConditions', { offline: false, ...throttle });
    let bytes = 0, requests = 0;
    cdp.on('Network.loadingFinished', e => { bytes += e.encodedDataLength; requests++; });
    const t0 = Date.now();
    await page.goto(base, { waitUntil: 'load', timeout: 120000 });
    const load = Date.now() - t0;
    await page.waitForTimeout(1500);
    const fcp = await page.evaluate(() => { const e = performance.getEntriesByName('first-contentful-paint')[0]; return e ? Math.round(e.startTime) : null; });
    out[name] = { loadMs: load, firstPaintMs: fcp, bytesAfterLoad: bytes, requestsAfterLoad: requests };
    await ctx.close();
  }
  console.log(JSON.stringify(out, null, 2));
  await browser.close();
  server.close();
})();

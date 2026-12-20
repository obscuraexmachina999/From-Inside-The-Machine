#!/usr/bin/env node
/* Runs every tests/browser/*.test.js against a local server. Usage: node tests/browser/run.js [filter] */
'use strict';
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');
const { start } = require('../serve');
const harness = require('./harness');

(async () => {
  const filter = process.argv[2] || '';
  fs.readdirSync(__dirname).filter(f => f.endsWith('.test.js')).sort().forEach(f => require(path.join(__dirname, f)));
  const server = await start(0);
  const base = `http://127.0.0.1:${server.address().port}/`;
  const browser = await chromium.launch();
  let pass = 0, fail = 0;
  for (const t of harness.tests.filter(x => x.name.includes(filter))) {
    const started = Date.now();
    try {
      await t.fn({ browser, base, ...harness });
      pass++; console.log(`ok    ${t.name} (${Date.now() - started} ms)`);
    } catch (e) {
      fail++; console.log(`FAIL  ${t.name}\n      ${String(e && e.stack || e).split("\n").slice(0, 8).join('\n      ')}`);
    }
  }
  await browser.close();
  server.close();
  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})();

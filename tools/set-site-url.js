#!/usr/bin/env node
/* Point every domain-dependent address at a new site URL, for the custom-domain move.
 * Usage: node tools/set-site-url.js https://example.com/        (dry run: shows what would change)
 *        node tools/set-site-url.js https://example.com/ --write
 * Changes: canonical and Open Graph addresses in index.html, absolute paths in 404.html, robots.txt and
 * sitemap.xml. It does not create a CNAME file or touch DNS: see docs/DOMAIN-MIGRATION.md. */
'use strict';
const fs = require('fs');
const path = require('path');
const ROOT = path.resolve(__dirname, '..');

const next = process.argv[2];
const write = process.argv.includes('--write');
if (!next || !/^https:\/\/[a-z0-9.-]+(:\d+)?\/([\w.-]+\/)*$/i.test(next)) {
  console.error('Give the new address with https:// and a trailing slash, e.g. https://example.com/');
  process.exit(2);
}
const index = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
const current = (index.match(/<link rel="canonical" href="([^"]+)">/) || [])[1];
if (!current) { console.error('No canonical link in index.html'); process.exit(1); }
const oldPath = new URL(current).pathname, newPath = new URL(next).pathname;

const files = {
  'index.html': t => t.split(current).join(next),
  'sitemap.xml': t => t.split(current).join(next),
  'robots.txt': t => t.split(current).join(next).split(`Disallow: ${oldPath}`).join(`Disallow: ${newPath}`),
  '404.html': t => t.split(`"${oldPath}`).join(`"${newPath}`),
};
let changed = 0;
for (const [file, fn] of Object.entries(files)) {
  const p = path.join(ROOT, file), before = fs.readFileSync(p, 'utf8'), after = fn(before);
  if (before === after) continue;
  changed++;
  console.log(`${write ? 'updated' : 'would update'} ${file}`);
  if (write) fs.writeFileSync(p, after);
}
console.log(changed ? (write ? `Done: ${current} → ${next}` : 'Dry run. Add --write to apply.') : 'Nothing to change.');

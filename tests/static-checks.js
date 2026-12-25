#!/usr/bin/env node
/* Static checks: JavaScript syntax, JSON validity, data schemas, privacy rules, duplicate HTML IDs,
 * broken internal references and missing assets. No dependencies; run with `node tests/static-checks.js`. */
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { validate } = require('./lib/schema');

const ROOT = path.resolve(__dirname, '..');
const rel = p => path.relative(ROOT, p);
const read = p => fs.readFileSync(path.join(ROOT, p), 'utf8');
const exists = p => fs.existsSync(path.join(ROOT, p));
let failures = 0, passes = 0;
function check(name, problems) {
  if (problems.length) { failures++; console.log(`FAIL  ${name}`); problems.slice(0, 25).forEach(p => console.log(`      - ${p}`)); if (problems.length > 25) console.log(`      … and ${problems.length - 25} more`); }
  else { passes++; console.log(`ok    ${name}`); }
}

const jsFiles = fs.readdirSync(path.join(ROOT, 'js')).filter(f => f.endsWith('.js')).map(f => `js/${f}`);
jsFiles.push(...fs.readdirSync(path.join(ROOT,'js/rooms')).filter(f=>f.endsWith('.js')).map(f=>'js/rooms/'+f));
const htmlFiles = fs.readdirSync(ROOT).filter(f => f.endsWith('.html'));
const dataFiles = fs.readdirSync(path.join(ROOT, 'data')).filter(f => f.endsWith('.json')).map(f => `data/${f}`);

/* 1. JavaScript syntax */
check('JavaScript files parse', jsFiles.flatMap(f => {
  try { new vm.Script(read(f), { filename: f }); return []; } catch (e) { return [`${f}: ${e.message}`]; }
}));

/* 2. JSON validity */
const jsonFiles = [...dataFiles, ...fs.readdirSync(path.join(ROOT, 'schemas')).map(f => `schemas/${f}`), 'package.json'].filter(exists);
const parsed = {};
check('JSON files parse', jsonFiles.flatMap(f => {
  try { parsed[f] = JSON.parse(read(f)); return []; } catch (e) { return [`${f}: ${e.message}`]; }
}));

/* 3. Schemas */
check('Every data file has a schema', dataFiles.filter(f => !exists(`schemas/${path.basename(f, '.json')}.schema.json`)));
check('Published data matches its schema', dataFiles.flatMap(f => {
  const s = `schemas/${path.basename(f, '.json')}.schema.json`;
  if (!parsed[f] || !parsed[s]) return [];
  return validate(parsed[s], parsed[f]).map(e => `${f} ${e}`);
}));
const tv = parsed['data/tv.json'];
check('TV programming points at programs that exist', !tv ? [] : (() => {
  const out = [], chIds = new Set();
  for (const c of tv.channels || []) {
    if (chIds.has(c.id)) out.push(`channel id ${c.id} is used twice`);
    chIds.add(c.id);
    const ids = (c.programs || []).map(p => p.id);
    if (new Set(ids).size !== ids.length) out.push(`${c.id}: a program id is used twice`);
    if (ids.length ? !ids.includes(c.onAir) : c.onAir !== '') out.push(`${c.id}: onAir "${c.onAir}" is not one of its programs`);
    if (c.rotation === 'weekly' && ids.length && !c.since) out.push(`${c.id}: weekly channel without a since date`);
    if (c.since && new Date(`${c.since}T00:00:00Z`).getUTCDay() !== 1) out.push(`${c.id}: since ${c.since} is not a Monday`);
  }
  return out;
})());

/* 4. Privacy rules for published data */
const privacy = [];
const fl = parsed['data/fieldlog.json'];
if (fl && Array.isArray(fl.places)) fl.places.forEach((p, i) => {
  if (Math.round(p.lat * 10) / 10 !== p.lat || Math.round(p.lon * 10) / 10 !== p.lon) privacy.push(`fieldlog places[${i}] is not rounded to 0.1 degree`);
});
const jr = parsed['data/journal.json'];
if (jr && Array.isArray(jr.entries)) {
  jr.entries.forEach((e, i) => { if (e.visibility && e.visibility !== 'public') privacy.push(`journal entries[${i}] is marked ${e.visibility}`); });
  const ids = jr.entries.map(e => e.id), dup = ids.filter((id, i) => ids.indexOf(id) !== i);
  if (dup.length) privacy.push(`journal has duplicate ids: ${[...new Set(dup)].join(', ')}`);
}
const SECRET_PATTERNS = [
  [/github_pat_[A-Za-z0-9_]{20,}/, 'GitHub token'], [/\bghp_[A-Za-z0-9]{30,}/, 'GitHub token'], [/\bsk_live_[A-Za-z0-9]{10,}/, 'Stripe secret key'],
  [/\brk_live_[A-Za-z0-9]{10,}/, 'Stripe restricted key'], [/AKIA[0-9A-Z]{16}/, 'AWS key'], [/-----BEGIN [A-Z ]*PRIVATE KEY/, 'private key'],
  [/app\.notion\.com|notion\.so\/[0-9a-f]{32}/i, 'private Notion link'], [/chatgpt\.com\/c\//, 'private ChatGPT conversation link'],
];
const scanFiles = [...dataFiles, ...jsFiles, ...htmlFiles];
scanFiles.forEach(f => { const t = read(f); SECRET_PATTERNS.forEach(([re, what]) => { if (re.test(t)) privacy.push(`${f} contains what looks like a ${what}`); }); });
check('No credentials, private links or unrounded places in published files', privacy);

/* 5. HTML: duplicate IDs, assets, internal references */
const html = read('index.html');
const htmlIds = [...html.matchAll(/\sid="([^"]+)"/g)].map(m => m[1]);
check('index.html has no duplicate IDs', htmlIds.filter((id, i) => htmlIds.indexOf(id) !== i).map(id => `#${id}`));

const jsText = jsFiles.map(f => read(f)).join('\n');
const templateIds = new Set([...jsText.matchAll(/\bid="([A-Za-z][\w-]*)"/g)].map(m => m[1]));
const assignedIds = new Set([...jsText.matchAll(/\.id\s*=\s*['"]([\w-]+)['"]/g)].map(m => m[1]));
check('IDs created by scripts do not clash with index.html', [...templateIds].filter(id => htmlIds.includes(id)).map(id => `#${id} is in index.html and in a script template`));

const known = new Set([...htmlIds, ...templateIds, ...assignedIds]);
const refs = new Set();
for (const m of jsText.matchAll(/\$\(\s*'#([A-Za-z][\w-]*)[^']*'\s*\)|getElementById\(\s*'([\w-]+)'\s*\)|querySelector\(\s*'#([A-Za-z][\w-]*)[^']*'\s*\)/g)) refs.add(m[1] || m[2] || m[3]);
check('Every element a script looks up by ID exists', [...refs].filter(id => !known.has(id)).map(id => `#${id}`));

const assetRefs = [];
for (const f of htmlFiles) {
  const t = read(f);
  for (const m of t.matchAll(/\s(?:src|href|data-src)="([^"?#]+)[^"]*"/g)) if (!/^[a-z][a-z0-9+.-]*:/i.test(m[1])) assetRefs.push([f, m[1]]);
}
const css = read('css/styles.css');
for (const m of css.matchAll(/url\(["']?([^"')]+)["']?\)/g)) if (!/^(data:|https?:|#)/.test(m[1])) assetRefs.push(['css/styles.css', path.join('css', m[1]).replace(/\\/g, '/')]);
// Absolute paths (used by 404.html, which can be served at any depth) start with the site's path on its host.
const sitePath = new URL((html.match(/<link rel="canonical" href="([^"]+)">/) || [, 'https://x/'])[1]).pathname;
const local = p => (p.startsWith(sitePath) ? p.slice(sitePath.length) : p) || 'index.html';
check('Every local file referenced by HTML and CSS exists', assetRefs.filter(([, p]) => !exists(path.normalize(local(p)))).map(([f, p]) => `${f} → ${p}`));

const views = new Set([...html.matchAll(/id="view-([\w-]+)"/g)].map(m => m[1]).concat(['dashboard', 'log', 'prompt', 'reference', 'conversation', 'music', 'writing', 'all']));
const hashLinks = [...html.matchAll(/href="#([\w-]*)"/g), ...jsText.matchAll(/href="#([\w-]+)"/g), ...jsText.matchAll(/href = '#([\w-]+)'/g)].map(m => m[1]).filter(Boolean);
check('Every #link points to a section or element', [...new Set(hashLinks)].filter(h => !views.has(h) && !known.has(h) && !html.includes('data-house-door="'+h+'"')).map(h => `#${h}`));

/* 6. Every data-view on the page is a known section */
const dataViews = [...html.matchAll(/data-view="([\w-]+)"/g)].map(m => m[1]);
check('Every data-view is a real section', [...new Set(dataViews)].filter(v => !views.has(v) && v !== 'collection'));

console.log(`\n${passes} passed, ${failures} failed`);
process.exit(failures ? 1 : 0);

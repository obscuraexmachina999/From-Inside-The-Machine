# Pre-production remediation report

| | |
| --- | --- |
| Scope | The whole site as of `main` 66acbc0 (merge of PR #28) |
| Branch | `claude/remediation-preprod` (not merged; awaiting independent review) |
| Date | 2026-12-20 (round 3: edge cases from the review of `499ee69`) |
| Rules followed | Feature freeze; no new dependencies at runtime; no content deleted; no DNS, domain or paid services; no real payments; no credentials printed or sent; nothing merged into `main` |

## Summary

The audit found no leaked credentials and no exploitable script injection. The serious problems
were about control of what gets published:

- anything imported could be published;
- a publish could overwrite newer work;
- returning visitors never received edits or removals;
- the importer accepted binary files. The directive's example was a JPEG saved as `.log`.

All of these are fixed and covered by tests.

What remains comes in two kinds:

- **Platform limits of GitHub Pages:** no response headers, and a shared `github.io` origin.
- **Owner decisions:** licence, payment set-up, forum back end, storage, domain.

## Round 2: independent review findings

The independent review gave conditional approval with two findings. Both are fixed, and each has
regression tests. The new tests were also run against the code as it was reviewed: all of them
fail there and pass now.

| # | Finding | Sev. | Status | Change |
| --- | --- | --- | --- | --- |
| R1 | **Stale local copies could overwrite newer live edits made *before* the review began.** The conflict check from D3 only covered changes made after the review opened | High | RESOLVED | **Journal:** each entry's recorded base (`pubUpdatedAt`) is compared with the live entry. An untouched older copy is no longer offered, and an entry removed from the live site is not brought back. An edited copy of a newer live entry is shown as a conflict: unticked, with a warning and the live version to read. **Other pages** (stats, glossary, genealogy, Field Log, shop, conspiracy wall): a three-way comparison per item between this browser's base (the version it last published or matched, kept in `fitm.owner.base`), the live file and the local copy. Changes made only here go out; changes made only on the live site stay; items changed on both sides keep the live version unless the owner ticks "Replace". Replacing anything newer always asks for confirmation. With no recorded base, every difference counts as a conflict |
| R2 | **The review cut entry text at 4,000 characters** (and file item lists at 200) | Medium | RESOLVED | The whole body is shown. Every field of every entry (including chat transcripts) can be opened as exact JSON; every changed file can be opened whole, exactly as it will be published, next to the live version. New shop photos are shown as pictures. A test checks that what is shown is byte-for-byte what is sent |

Tests: `tests/browser/stale.test.js` (7 tests):

- stale journal copies, edited and untouched;
- entries removed from the live site;
- confirmed overwrites;
- item-by-item merging of other pages;
- conflicts with no base;
- entries with no timestamps, and files not on the live site yet;
- complete inspection of a 64,000-character entry, a 6,000-character transcript message, the
  whole shop file and a photo.

## Round 3: edge cases from the review of `499ee69`

The review confirmed R1 and R2, and found two edge cases. Both are fixed, with regression tests
that fail on `499ee69` and pass now.

| # | Finding | Sev. | Status | Change |
| --- | --- | --- | --- | --- |
| R3 | **A partial publish let the next publish overwrite newer live content.** After a publish that left a conflicting item on its live version, the base moved to the published file while this browser kept its stale copy, so the next review mistook that copy for a deliberate local change. Found while fixing it: items kept on the live version because only the live site changed had the same flaw | High | RESOLVED | After publishing, the base advances only for items whose local copy matches what was published (`rebase()`). Declined conflicts and live-only changes keep their old base, so every later review classifies them exactly as the first one did. Unresolved conflicts stay flagged, unticked and protected across any number of publishes. Journal conflicts already persisted (their recorded version is not moved until they are published); this is now tested |
| R4 | **Journal deletion records kept only the entry id**, so a live entry changed after it was deleted here was removed without warning | High | RESOLVED | A deletion now records the live version the deleted copy came from (`{ id, base, tracked }` in `fitm.owner.deleted`). If the live entry changed since then, its removal is an unticked conflict with a warning and the live version to read, and removing it asks for confirmation. Records saved before this change (bare ids) have no version: they are treated as conflicts too. Declined deletions stay recorded, with their versions |

Tests, also in `tests/browser/stale.test.js`:

- a declined conflict and stale copies stay protected on the second and third publish;
- the base logic over three consecutive publishes;
- the second journal publish keeps its conflicts;
- a remotely changed deletion is unticked, and so is a legacy record with no version;
- a ticked deletion asks for confirmation, then removes;
- the editor records the deleted entry's version.

**Production-readiness:** see [the final section](#production-readiness). In short, the site is
ready for continued public use at its current address once this branch is reviewed and merged.
It is **not** ready for commerce at volume, open community posting, or a custom-domain launch
until the owner items below are settled. A clean build and a working page load are not counted as
evidence of readiness.

## Programmable television: review of `7930aad`

A separate feature branch (`claude/programmable-tv`, version 0.10.0), reviewed on its own. The
review held it with five findings. All are fixed, and each has regression tests in
`tests/browser/tv.test.js`. Each fix was also checked by undoing it: the matching test fails
without it.

| # | Finding | Status | Change |
| --- | --- | --- | --- |
| T1 | **Playback crossed channels.** The player queued the rest of the channel and the other channels' programs, so the video could stop matching the captions | RESOLVED | The player loads only the channel's on-air program, looped (`playlist` = that one id). Weekly channels play only this week's program, on-demand channels only the owner's choice. When the program on air changes while a video plays (an owner edit, or a different channel), the player is reset so the captions always describe what is playing. "Shuffle" now only picks the starting channel, and is labelled that way |
| T2 | **Program selection followed list positions.** `onAir` was an index, and weekly rotation was `(index + week) mod n`, so adding, removing or reordering other programs changed what was on air | RESOLVED | `onAir` is a program id, and weekly channels carry `since` (the Monday the on-air program is shown). Every edit re-anchors the channels it did not deliberately change, so each keeps the program it was showing. Removing the program on air brings on the one after it. The set itself follows the channel by id, not by position. The schema and static checks enforce the new fields; the old numeric form is read once and converted |
| T3 | **Publishing reconciliation.** After a merged publish the TV took the unmerged draft as live; an older owner-mode record could override the draft's own; edits made during the review could be lost | RESOLVED | `owner.js` passes the module the JSON actually committed and the item-level record from `rebase()`. The TV takes the commit as live and keeps, channel by channel, only its own unpublished work (conflicts left on the live version, edits made during the review); untouched channels pick up live changes. The draft's record of the live version takes precedence over the one owner mode kept. The draft is re-read from storage before reconciling, and tabs follow each other's edits through the `storage` event |
| T4 | **Draft persistence.** A failed `localStorage` write still showed the change and a "Saved" message | RESOLVED | A change that cannot be stored is undone on screen and reported. The program dialog stays open with the text typed in it. A program is never removed or replaced unless its archived copy was stored first. Restoring an archive from a backup that cannot be stored reports it and counts nothing |
| T6 | **Review of `4661e39`: reconciliation ignored the reviewed copy.** It compared the draft only with the old base, so a channel reverted to that base in another tab during the review was replaced by the published version, and a channel order changed during the review was discarded | RESOLVED | `reconcile()` also receives the exact channels submitted for review. A channel that differs from them now (edited, reverted or removed during the review) is kept as it is now, and if the channel order differs from the submitted order, the current order is kept. Two regression tests; both fail on `4661e39` and pass now |
| T5 | **Privacy documentation** | RESOLVED | README, SECURITY, PUBLISHING, DATA-SCHEMA and BACKUP-AND-RECOVERY now state: the archive is browser-local and is in the owner's JSON backup; switched-off channels are hidden from the TV but stay in the public `data/tv.json`; published videos remain in Git history |

New tests (8): captions always match the player; on-air stability in on-demand and in weekly
mode (add, remove, put back, reorder, rotation switch, next Monday); a merged publish taking the
committed file; an older owner-mode record against the draft's own; an edit made in another tab
during the review; two owner browsers publishing against one repository; full browser storage.
The earlier visitor test that expected cross-channel playback now checks the opposite.

## Owner editors: review of `1e82cbd`

A separate feature branch (`claude/owner-editors`, version 0.11.0), reviewed on its own. The
review held it with three findings. All are fixed in 0.11.1. The regression tests in
`tests/browser/oe-review.test.js` were written first and run against `1e82cbd`: 7 of the 9
failed, one for each problem; the other 2 already passed and stay as guards. Each fix was then
checked by undoing it: the matching test fails without it (12 reverts, all caught).

| # | Finding | Status | Change |
| --- | --- | --- | --- |
| OE-01 | **The advanced (raw JSON) editor published straight away**, without the review, schema or rule checks, or the three-way merge, and offered `shop.json` | RESOLVED | It no longer commits. **Load** reads the unpublished draft if there is one, otherwise the live file. **Check and save as a draft** parses the JSON, checks it against the file's schema, the section editor's rules and for duplicate ids, refuses top-level keys that are neither in the schema nor already in the file, and saves it as that section's draft, recording the version it started from. It goes out only through ⇪ Publish: the review (the owner's explicit confirmation), the three-way merge with stale-base and conflict detection, the checks again, and a commit with `force: false`. Only `photo`, `links`, `secret` and `forum` can be chosen; any other path (journal, shop, code, workflows, `..`) is refused before anything is read or saved. The shop is edited only with its own tools |
| OE-02 | **The shop assumed its draft was committed unchanged** | RESOLVED | `js/shop.js` now reconciles like the TV and the section editors: owner mode passes it the JSON actually committed and the item-level record. It re-reads the draft (another tab may have changed it during the review), maps the photos it just uploaded to their new paths, and merges with `PageEdit.reconcile`: what changed in another tab during the review stays (edits, deletions, reverts, order); what went live, or was never changed here, comes from the commit; a conflict left on the live version stays in the draft and is still a conflict at the next review. A published photo is not kept as a `data:` copy, so it is never uploaded twice; this tab shows it from memory until the live site serves it. Tabs follow each other's shop edits through the `storage` event. If the draft cannot be stored after publishing, the status line says so and stays (a toast could be replaced by the "Published" one); the section editors report the same way now |
| OE-03 | **Forum integrity after merging was not checked** | RESOLVED | Owner mode checks every file as it would be committed, after the merge and with the owner's choices: schema (`js/schemacheck.js`, the checker the tests use, now shared), duplicate ids in lists, and the section editor's rules (a post must point at a board that exists, ids unique). A file that fails is shown in the review with the problems, where they are, and where to fix them, and cannot be ticked. A last check runs on the exact files just before the commit; if any fails, nothing is published |
| OE-04 | **Review of `71813a7`: a newer unpublished draft could be silently replaced.** The advanced editor saved over the draft whatever had happened to it since Load; a section form saved over, or on a storage event replaced what was typed with, a draft changed elsewhere | RESOLVED (0.11.2) | Both editors record the exact stored draft (data, base, timestamps, published mark) when they load it and after each of their own saves. Before writing, they compare it with the stored draft now. If it differs (edited, discarded, reverted or published, in another tab, in the other editor or by a publish in the same tab), nothing is replaced without an explicit choice: the advanced editor asks, and if declined says so and keeps the typed JSON; a form keeps what was typed, says the draft changed elsewhere, and offers **Use the newer draft** or **Replace it with this form**. Discard names the newer work before throwing it away. A form with nothing unsaved follows other tabs as before. Regression tests in `tests/browser/oe04.test.js` (4), written first: all 4 failed on `71813a7`; 9 reverts of the fix, each caught |

New tests (9): the advanced editor never commits by itself and its edit is reviewed; schema,
rule, JSON and path refusals; a load older than a live change; the shop draft after the other
tab edited, deleted and reverted during the review, with the photo uploaded once and the order
kept; a shop conflict left on the live version; full storage after publishing; a forum post on a
board removed on the live site (blocked in the review, and blocked again with the box forced on);
boards added on both sides under one id; a schema failure from a draft written elsewhere.

Limitations that remain:
- The checks run in the owner's browser. GitHub does not enforce them; the Validate workflow
  checks the data against the schemas after each push, as a backstop that reports but does not
  undo.
- Schemas are read from the live site (the deployed `main`), not from the commit under review.
  Owner mode cannot change schemas, so the two only differ for the minute after a deploy.
- Below the top level, the advanced editor accepts any key the schema allows; several schemas
  allow extra keys inside items. Such keys are published as data, never run.
- A photo the shop has just published is shown from this tab's memory. If the page is reloaded
  before the live site serves it (about a minute), the listing shows a broken image until then.
- Tab-to-tab reconciliation covers tabs of the same browser. Two different browsers are kept
  apart by the three-way merge and the commit's conflict check, not by reconciliation.

## Findings

Severity: **Critical / High / Medium / Low / Info.**
Status: **RESOLVED**, **PARTIALLY RESOLVED**, **UNRESOLVED**, **REQUIRES OWNER APPROVAL**,
**NOT APPLICABLE**.

### 01 Security

| # | Finding | Sev. | Status | Change |
| --- | --- | --- | --- | --- |
| S1 | Credential scan of all 77 commits and every file (GitHub, Stripe secret, AWS, private keys) | Info | RESOLVED | None found. The scan is now part of the static checks on every push |
| S2 | No Content Security Policy | High | RESOLVED | CSP meta tag on `index.html` and `404.html`; verified that inline script, inline handlers and unknown frames are blocked |
| S3 | An inline `onerror` handler on images | Medium | RESOLVED | Replaced by one delegated listener |
| S4 | Owner token kept in localStorage indefinitely; classic all-repo tokens accepted | High | RESOLVED | sessionStorage by default with an opt-in "remember"; only fine-grained `github_pat_` tokens; old stored tokens moved to the session |
| S5 | Third-party iframes without sandbox; cookbook frame had same-origin rights on the shared `github.io` origin | Medium | RESOLVED | Sandboxes on every embed; cookbook without `allow-same-origin`. **The owner should confirm the cookbook still works fully** (it did in the browser test) |
| S6 | HTML built from data | Info | RESOLVED | Audit: every value passes `esc()`; Markdown is escaped first; links limited to http/https/mailto. Tested |
| S7 | No `frame-ancestors`, `X-Content-Type-Options`, HSTS (headers cannot be set on GitHub Pages) | Medium | REQUIRES OWNER APPROVAL | Needs a CDN in front; see [DOMAIN-MIGRATION.md §6](DOMAIN-MIGRATION.md#6-response-headers) |
| S8 | Site shares the `obscuraexmachina999.github.io` origin with the cookbook repo | Low | PARTIALLY RESOLVED | Sandbox limits it; a custom domain removes it |
| S9 | Commit author email in git history (author metadata, not file content) | Low | REQUIRES OWNER APPROVAL | Rewriting history is destructive and was not done. `SECURITY.md` advises GitHub's "Keep my email private" for future commits |
| S10 | Image metadata | Info | RESOLVED | No GPS in any image. The room photo's timestamp was removed when it was re-encoded. Shop photos carry only trivial editor blocks |
| S11 | No security policy document | Low | RESOLVED | `SECURITY.md` |
| S12 | Link previews send the previewed URL to microlink.io | Low | UNRESOLVED (by design) | Only on request; documented in SECURITY.md and MAINTENANCE.md |

### 02 Data integrity and publication controls

| # | Finding | Sev. | Status | Change |
| --- | --- | --- | --- | --- |
| D1 | Every entry was publishable; imported chat logs could go public by accident | Critical | RESOLVED | Private / draft / public classes; imports arrive private; only public entries are sent; the journal schema rejects any other class in the published file |
| D2 | No review before publishing | High | RESOLVED | Review dialog lists every entry and file change, each with a checkbox |
| D3 | A publish could silently overwrite a newer commit (stale base) | High | RESOLVED | Per-file conflict check against the version read; `force:false`; lost races reported. Tested with a fake GitHub API. Extended in round 2 to changes made before the review began (R1) |
| D4 | Returning visitors never received edits or removals (published data loaded only into an empty journal) | High | RESOLVED | Published data is merged on every visit. Untouched entries follow the site, local edits are kept, and deletions stay deleted |
| D5 | Save failures (storage full) were silent; partial imports possible | High | RESOLVED | Saves report failure, imports roll back, an "unsaved" banner shows |
| D6 | No schemas for data files | Medium | RESOLVED | `schemas/` for all 11 files, validated on every push |
| D7 | A journal written by a newer page version could be misread | Low | RESOLVED | Version check; left alone with a message |
| D8 | Field Log location precision | Info | RESOLVED | All 69 places confirmed rounded to 0.1°; enforced by the privacy check |
| D9 | Stale local copies vs newer live edits made before review (review finding) | High | RESOLVED | See R1 |
| D10 | Review preview truncated at 4,000 characters (review finding) | Medium | RESOLVED | See R2 |

### 03 Import and export

| # | Finding | Sev. | Status | Change |
| --- | --- | --- | --- | --- |
| I1 | **A JPEG saved as `.log` was accepted as text** (directive's known defect) | High | RESOLVED | File signatures (magic bytes) checked before decoding; also caught when renamed `.txt` |
| I2 | Base64 and data-URI image blobs, NUL bytes, control characters, bad encodings accepted | Medium | RESOLVED | `checkText`: strict UTF-8, UTF-16 with BOM, refusals with reasons |
| I3 | No size limit | Medium | RESOLVED | 5 MB limit before reading |
| I4 | Malformed JSON/CSV gave vague errors | Low | RESOLVED | Line numbers for JSON, unclosed quotes for CSV |
| I5 | URL import read any size | Low | RESOLVED | Size checked; content goes through the same checks |
| I6 | Shop drafts and the local conspiracy wall are not in the JSON backup | Medium | UNRESOLVED | Documented in README and BACKUP-AND-RECOVERY. Adding them changes the backup format; left for a reviewed follow-up |
| I7 | Backup → restore round trip | Info | RESOLVED | Tested lossless, visibility preserved |

### 04 Sync and persistence

| # | Finding | Sev. | Status | Change |
| --- | --- | --- | --- | --- |
| P1 | See D3, D4, D5 | | RESOLVED | |
| P2 | localStorage only (~5 MB, can be evicted by Safari) | Medium | REQUIRES OWNER APPROVAL | IndexedDB evaluated, not migrated (the directive asks for approval first). Consequences documented in BACKUP-AND-RECOVERY |
| P3 | Storage does not follow a domain change | Medium | PARTIALLY RESOLVED | Migration plan via backup in DOMAIN-MIGRATION §5 |

### 05 Consolidation

| # | Finding | Sev. | Status | Change |
| --- | --- | --- | --- | --- |
| C1 | `links.json` fetched three times per visit | Low | RESOLVED | `SiteData.fetchJson` shares one request |
| C2 | `esc()` duplicated in 8 modules; repeated load-and-fail pattern | Low | UNRESOLVED | Identical one-liners, tested. A shared helper is a refactor beyond this remediation. Documented in ARCHITECTURE |
| C3 | `shots/room-labels.png` (2 MB) is unused | Low | REQUIRES OWNER APPROVAL | Not deleted (deleting content needs authorisation) |

### 06 UX and accessibility

| # | Finding | Sev. | Status | Change |
| --- | --- | --- | --- | --- |
| U1 | Browser Back left the site instead of returning to the room | High | RESOLVED | History entries per section; popstate handled |
| U2 | Some sections reachable only from the room picture (photo, YouTube, forum, shop) | Medium | RESOLVED | Channels menu with all 16 sections, and an "All sections" button |
| U3 | Focus not moved into sections; no visible focus style | Medium | RESOLVED | Focus management and a global focus outline |
| U4 | Animations ignored reduced-motion | Medium | RESOLVED | Zoom, smooth scroll and the static animation respect it |
| U5 | Sections went blank when data failed to load | Medium | RESOLVED | "Could not load" messages |
| U6 | HTML validation errors (button types, landmarks, labels) | Low | RESOLVED | html-validate passes |
| U7 | Colour contrast | Info | RESOLVED | Lowest measured 8.42:1 |
| U8 | Touch targets | Info | RESOLVED | Only inline text links under 24 px (exempt in WCAG 2.2) |
| U9 | No message without JavaScript | Low | RESOLVED | `<noscript>` text |
| U10 | No screen-reader audit with a real screen reader | Low | UNRESOLVED | Automated checks only; recommend a manual pass with VoiceOver/NVDA |

### 07 Performance

| # | Finding | Sev. | Status | Change |
| --- | --- | --- | --- | --- |
| F1 | Map outlines (136 kB) loaded on every page | Medium | RESOLVED | Loaded when the Field Log map is first drawn |
| F2 | Room photo 362 kB | Low | RESOLVED | Re-encoded at quality 86, progressive: 267 kB. PSNR 35.5 dB, no visible difference at 2× zoom |
| F3 | No image dimensions (layout shift) | Low | RESOLVED | `width`/`height` on the room image |

### 08 SEO

| # | Finding | Sev. | Status | Change |
| --- | --- | --- | --- | --- |
| E1 | No description, Open Graph, canonical | Low | RESOLVED | Added |
| E2 | No robots.txt or sitemap | Low | RESOLVED | Added. **robots.txt is not access control**: it asks crawlers to skip `tests/` and `schemas/`, nothing more; everything in the repository is public |
| E3 | No 404 page | Low | RESOLVED | `404.html` |
| E4 | Single-page app: sections are hash routes, so search engines see one page | Info | UNRESOLVED (by design) | Separate pages would be a feature change |

### 09 Forum, community and storefront

Details in [COMMUNITY-AND-STORE.md](COMMUNITY-AND-STORE.md).

| # | Finding | Sev. | Status | Change |
| --- | --- | --- | --- | --- |
| M1 | Forum has no posting, so no moderation exists | Info | NOT APPLICABLE today | Requirements written for when posting is turned on |
| M2 | Posting back end, moderation, reporting, escalation | High before launch | REQUIRES OWNER APPROVAL | |
| M3 | Crisis numbers in the Panic Room not verified against the source organisations | Medium | REQUIRES OWNER APPROVAL | A person must check them (no outside access during this work) |
| M4 | Items without shipping prices charged the item only without saying so | Medium | RESOLVED | Button label, matching the Shipping Policy. Real shipping prices: owner |
| M5 | Payment-link allowlists | Info | RESOLVED | Enforced in code and schema; tested, including a hostile listing |
| M6 | Only Cash App configured; no Stripe, PayPal empty; no buyer protection; sales tax | Medium | REQUIRES OWNER APPROVAL | |
| M7 | Shop policies (terms, privacy, shipping, returns, digital, payments, takedowns) | Info | RESOLVED (already published) | Reviewed; consistent with common small-shop practice; not reviewed by a lawyer |

### 10 Tests and CI

| # | Finding | Sev. | Status | Change |
| --- | --- | --- | --- | --- |
| T1 | No tests | High | RESOLVED | 11 static checks, html-validate, 39 browser tests |
| T2 | No CI | Medium | RESOLVED | `.github/workflows/validate.yml`; passing on this branch |
| T3 | Tests must not need production credentials or make payments | | RESOLVED | All outside requests blocked; fake GitHub API with a fake token |
| T4 | Only Chromium is tested | Low | UNRESOLVED | Firefox/WebKit runs are a cheap follow-up |

### 11 Documentation

| # | Finding | Sev. | Status | Change |
| --- | --- | --- | --- | --- |
| O1 | Missing architecture, data, publishing, backup, maintenance, migration docs | Medium | RESOLVED | `docs/`, `CHANGELOG.md`, `CONTRIBUTING.md`, README links |
| O2 | No licence for the site's code and writing | Low | REQUIRES OWNER APPROVAL | Without one, all rights are reserved by default. Common choice: MIT for code and CC BY-NC 4.0 (or all rights reserved) for writing and photos |
| O3 | Source and rights of `assets/room.jpg` unknown | Medium | REQUIRES OWNER APPROVAL | The owner must confirm |
| O4 | Font and map licences | Info | RESOLVED | OFL 1.1 and ISC, documented |

### 12 Custom domain preparation

| # | Finding | Sev. | Status | Change |
| --- | --- | --- | --- | --- |
| X1 | Hard-coded site addresses | Low | RESOLVED | `tools/set-site-url.js` rewrites them (dry run by default) |
| X2 | DNS, CNAME, HTTPS, verification, storage move, rollback | | RESOLVED (prepared) | [DOMAIN-MIGRATION.md](DOMAIN-MIGRATION.md). Nothing activated |
| X3 | Domain name | | REQUIRES OWNER APPROVAL | |

## Changes by commit

On `claude/remediation-preprod`, in order:

1. `8a5c487` Tests: static checks, data schemas and a browser smoke suite
2. `e9908ba` Publishing safety: private/draft/public entries, review before publish, conflict checks, visitor sync
3. `4b24edb` Security: Content Security Policy, sandboxed embeds, no inline handlers, SECURITY.md
4. `36c2695` Imports: check file type, signature, encoding and size before parsing
5. `ecec678` Navigation and accessibility: Back button, Channels menu, focus, reduced motion, error states
6. `266a8ae` Performance: load map outlines on demand, one links.json request, smaller room photo
7. `c4e4783` Discoverability: description, Open Graph, canonical, robots.txt, sitemap, 404 page
8. `d37073c` CI: GitHub Actions validation on every push and pull request
9. `031d372` Store: say when a payment covers the item only; storefront tests
10. `13a0306` Docs: architecture, data schemas, publishing, backups, maintenance, domain move, community and store review, remediation report
11. `34a4073` Publishing: stale local copies cannot overwrite newer live edits; the review shows everything in full (round 2, R1 and R2)
12. `499ee69` Docs: round 2 in this report, the changelog and the publishing guide
13. Publishing: unresolved conflicts survive later publishes; deletions keep the live version they removed (round 3, R3 and R4)
14. Docs: round 3 in this report, the changelog and the publishing guide

## Files

**Added:**

- Root: `SECURITY.md`, `CHANGELOG.md`, `CONTRIBUTING.md`, `404.html`, `robots.txt`, `sitemap.xml`,
  `package.json`, `package-lock.json`, `.htmlvalidate.json`
- `.github/workflows/validate.yml`
- `schemas/*.schema.json` (11 files)
- `tests/static-checks.js`, `tests/lib/schema.js`, `tests/serve.js`, `tests/perf.js`
- `tests/browser/`: harness, runner and 8 test files
- `tests/fixtures/` (14 files)
- `tools/set-site-url.js`
- `docs/`: 8 files

**Changed:**

- `index.html`, `css/styles.css`
- `js/app.js`, `js/owner.js`, `js/importers.js`, `js/extras.js`, `js/fieldlog.js`, `js/forum.js`,
  `js/shop.js`, `js/photo.js`, `js/support.js`, `js/tube.js`, `js/secret.js`
- `assets/room.jpg`, `README.md`, `.gitignore`

**Deleted:** nothing.

## Test results

On this branch, run locally and in a clean `npm ci` copy:

| Suite | Result |
| --- | --- |
| Static checks | 11 / 11 pass |
| html-validate (`index.html`, `404.html`) | pass |
| Browser (Chromium, Playwright 1.63) | 39 / 39 pass |
| GitHub Actions "Validate" | pass on every pushed commit through `499ee69` (round 2). A file cannot record the CI result of the commit that contains it, so the result for the round-3 commits is given with the review hand-off |

## Before and after

The front page was measured with `tests/perf.js`, Chromium, cold cache.

| | Before (66acbc0) | After |
| --- | --- | --- |
| Front-page bytes | 1,054,165 | 855,400 (−19 %) |
| Slow connection (~500 kbit/s, 400 ms): first paint | 4.9 s | 4.0 s |
| Slow connection: full load | 17.2 s | 14.9 s |
| Slow connection: DOMContentLoaded | 11.8 s | 14.9 s |
| Console errors | 0 | 0 |
| Tests | none | 11 static + 39 browser |
| Inline event handlers | 1 (image `onerror`) | 0 |

DOMContentLoaded got later on the slow profile, and that is a real regression:

- On a slow link it now arrives at the same moment as the full load.
- It was measured the same with and without a fetch-priority hint on the room photo, so that hint
  was not shipped.
- Visible paint and full load both improved.
- It is listed under remaining issues.

## Remaining issues

- **First publish from an existing browser (R1).** A browser that has never published since this
  change has no recorded base. Every difference on the other pages then shows as a conflict,
  including genuinely new local items, until the owner chooses "Replace" once or the browser's
  copy matches the live file. This is deliberate: without a base there is no safe way to tell
  which side is newer.
- **Journal conflicts are settled by choosing.** A conflicting entry stays flagged until the
  owner replaces the live version or edits the local copy to match. There is no automatic merge
  inside a single entry.
- **Old deletion records (R4).** Deletions made before round 3 carry no version, so they show as
  conflicts until the owner ticks them (after reading the live entry) or restores the entry.

1. Response headers (S7) need a CDN or a different host.
2. Shop drafts and the local conspiracy wall are missing from backups (I6).
3. localStorage limits (P2).
4. Duplicated helpers (C2).
5. DOMContentLoaded on slow links (see above).
6. No manual screen-reader pass (U10).
7. Chromium-only tests (T4).
8. Hash routes, so search engines see a single page (E4).

## Owner decisions

1. Approve or change the token **"remember on this device"** option (S4).
2. Confirm the **cookbook** works fully inside its stricter sandbox (S5).
3. **Git history email** (S9): leave it, or rewrite history. Rewriting is destructive and not
   recommended.
4. **Licence** for code and writing (O2); **rights to the room photo** (O3).
5. Delete the unused `shots/room-labels.png`? (C3)
6. **Storage**: stay on localStorage, or approve an IndexedDB migration (P2).
7. **Store**:
   - shipping prices per listing (M4);
   - Stripe Payment Links or PayPal (M6);
   - sales tax;
   - legal review of the policies.
8. **Forum**: choose a posting back end. Moderation, reporting and the escalation plan must come
   before it goes live (M2).
9. **Check the crisis numbers** against the organisations' own sites (M3).
10. **Domain** name and purchase (X3); a CDN for headers (S7).
11. **Merge** this branch into `main`, after the independent review.

## Next steps

1. Independent review of this branch (MeredithGPT).
2. The owner settles decisions 1, 2, 9 and 11, then merges. This deploys the site.
3. After the merge, check the live site: the room, one section, the console, and owner mode with
   `?owner`.
4. Follow-ups, each on its own reviewed branch:
   - shop drafts and the conspiracy wall in backups;
   - Firefox and WebKit test runs;
   - a manual screen-reader pass.
5. Before commerce at volume: store decisions (7).
6. Before community posting: forum decisions (8).
7. Before a custom domain: decisions 10, then [DOMAIN-MIGRATION.md](DOMAIN-MIGRATION.md).

## Production readiness

| Use | Ready? | Why |
| --- | --- | --- |
| Public journal and showcase at the current address | **Yes, after review and merge** | Publication controls, imports, CSP, sync and backups are fixed and tested |
| Selling items | **Limited** | Works for occasional sales by Cash App with published policies. Shipping prices, card payments, tax and buyer protection are owner decisions |
| Community posting | **No** | Not built; moderation and escalation must exist first |
| Custom-domain launch | **Not yet** | Prepared, not done; needs owner decisions on the domain and headers |

This assessment comes from the findings above. That the site builds and loads was not taken as
evidence of readiness.

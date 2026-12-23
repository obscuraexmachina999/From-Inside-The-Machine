# Changelog

Semantic versioning; see [docs/MAINTENANCE.md](docs/MAINTENANCE.md#versioning). The site stays
`0.x` until the owner declares it production-ready.

## 0.11.2: owner editors, stale draft protection (same branch, not on main, awaiting review)

### Owner mode
- OE-04: the advanced JSON editor and the section forms record the exact draft they loaded and
  compare it before every write. A draft edited, discarded, reverted or published elsewhere since
  is not replaced without an explicit choice, and what was typed is kept. Forms offer "Use the
  newer draft" or "Replace it with this form"; Discard warns about newer work.
- Tests: `tests/browser/oe04.test.js` (4).

## 0.11.1: owner editors, review fixes (same branch, not on main, awaiting review)

### Owner mode
- OE-01: the advanced (raw JSON) editor no longer publishes straight away. It checks the file
  (schema, rules, duplicate ids, no new top-level keys) and saves it as that section's draft,
  which goes out through the review with the usual merge and conflict protection. It opens only
  the photo, links, secret and forum files.
- OE-02: the shop reconciles its draft with what was actually committed, keeping edits,
  deletions and reverts made in another tab during the review and conflicts left on the live
  version. Published photos are not uploaded twice. Storage failures after publishing stay in
  the status line (also for the section editors).
- OE-03: every file is checked against its schema and rules after the three-way merge, in the
  review and again just before the commit; a file that fails (such as a forum post on a board
  removed elsewhere) is not published.
- `js/schemacheck.js`: the schema checker, now shared by the site and the tests.
- Tests: `tests/browser/oe-review.test.js` (9).

## 0.11.0: owner editors for every section (branch `claude/owner-editors`, not on main, awaiting review)

### Owner mode
- Photography (gear, Stats numbers, film recipes with their settings, cookbook link), Support and
  social links (Substack, Ko-fi, Cash App, social icons, YouTube channel, On Air fallback videos),
  the Forum (boards, pinned posts, events) and the hidden thank-you transmission get form editors.
  Fields are checked as you type; valid changes are saved as a draft, previewed in the section,
  and published through the review. The raw JSON editor stays as an advanced option.
- The Bazaar gets **Shop settings** (PayPal and contact links).
- The social icons now follow `links.json` (unchanged links, so visitors see no difference).
- Shop drafts record the live file they started from, so a first shop change in a browser is not
  treated as a conflict.
- Tests: `tests/browser/pageedit.test.js` (8 tests). The CSP test now uses its own TV programming
  instead of the live one.

## 0.10.2: programmable television, final review fix (same branch, not on main)

### On Air
- After publishing, the draft is compared with the exact copy that was reviewed, so a channel
  reverted or reordered in another tab during the review keeps that change for the next publish.
- 2 regression tests.

## 0.10.1: programmable television review fixes (same branch, not on main)

### On Air
- Each channel plays only its own on-air program, looped; playback never crosses into another
  program or channel, and the player resets when the program on air changes, so the captions
  always match the video. "Shuffle" became "Random channel on arrival".
- The program on air is kept by id (`onAir`), and weekly channels count from `since`, the Monday
  it went on air. Adding, removing or reordering other programs no longer changes it.
- Publishing: the TV takes the JSON actually committed (after the merge) as live, keeps only its
  own unpublished work as a draft, uses the draft's record of the live version over an older one,
  and keeps edits made in another tab during the review.
- Browser storage failures: a change that cannot be saved is undone and reported, typed text is
  kept, and nothing is removed or replaced without an archived copy.
- Privacy notes: the archive is browser-local and in the owner's backup; switched-off channels
  stay in the public data; published videos stay in Git history.
- 8 more regression tests; a static check that `onAir` and `since` are consistent.

## 0.10.0: programmable television (branch `claude/programmable-tv`, not on main, awaiting review)

### On Air
- The YouTube section is now a channel-based TV, programmed in `data/tv.json`
  (`schemas/tv.schema.json`). Visitors switch channels (CH ▲/▼ and presets) and see the channel
  name, program title and description. Programming is read-only for them.
- Weekly rotation (every Monday 00:00 UTC, the same for everyone) or on-demand per channel.
- Owner mode: add, rename, reorder, enable or disable channels; add, edit or replace, remove and
  put programs on air. Edits are a draft previewed on the set, published through the existing
  review as JSON data only. Replaced and removed programs go to a private archive in this
  browser (in the JSON backup, never published) for reuse. Videos are never deleted from YouTube.
- Only YouTube video links are accepted; the player is rebuilt from the video id on
  youtube-nocookie.com and stays sandboxed. Falls back to the featured videos in `links.json`.
- The receiver's link row now wraps instead of overflowing on narrow screens.
- Regression tests in `tests/browser/tv.test.js`.

## 0.9.2: review edge cases (same branch, not yet on main)

### Publishing
- Unresolved conflicts stay protected across later publishes. After a publish, this browser's
  record of the live version moves on only for items it actually holds as published, so stale
  copies are never mistaken for deliberate edits.
- Deleting a journal entry records the live version it came from. Removing a live entry that
  changed since then is an unticked conflict and asks for confirmation. Older deletion records
  without a version are treated the same way.
- Regression tests for both, in `tests/browser/stale.test.js`.

## 0.9.1: independent review fixes (same branch, not yet on main)

### Publishing
- Stale local copies can no longer overwrite newer live edits made before the review began.
  Journal entries are checked against the live version they came from. Other pages are merged
  item by item against the version this browser last published. Conflicts start unticked, and
  replacing a newer live version asks for confirmation.
- The review shows everything in full: whole entry text (the 4,000-character cut is gone), every
  field as exact JSON, each whole file as it will be published next to the live one, and new shop
  photos as pictures.
- Regression tests in `tests/browser/stale.test.js`.

## 0.9.0: pre-production remediation (branch `claude/remediation-preprod`, not yet on main)

No new features. Full findings are in [docs/REMEDIATION-REPORT.md](docs/REMEDIATION-REPORT.md).

### Security
- Content Security Policy on every page; no inline scripts or event handlers left.
- Embeds sandboxed; the cookbook frame no longer gets same-origin rights.
- Owner token kept for the tab only by default, fine-grained tokens only, sent only to
  `api.github.com`. Old remembered tokens are moved to the tab session.
- `SECURITY.md` with reporting, controls, limitations and a leak procedure.

### Publishing and data
- Private / draft / public classes for journal entries. Imports arrive private; only public
  entries are ever published, and the published schema enforces it.
- A review dialog lists every change before a publish; one commit per publish; conflict check
  instead of overwriting newer commits.
- Visitors now follow edits and removals of published entries, while keeping their own edits.
- Saves that fail (storage full) are reported and rolled back instead of silently lost.

### Imports
- Files are checked for type, signature (magic bytes), encoding and size before parsing. An image
  renamed `.log` or `.txt`, base64 or data-URI blobs, binary and badly encoded files are refused
  with a clear message. JSON and CSV syntax errors say where.

### Navigation and accessibility
- Browser Back returns to the room; a Back button and a Channels menu on the TV.
- Focus moves into each section and back; visible focus everywhere; reduced motion respected;
  "could not load" messages instead of blank sections.

### Performance
- Map outlines load only when the Field Log map is opened; one shared `links.json` request; the
  room photo re-encoded (362 kB → 267 kB). Front page 1.05 MB → 0.86 MB.

### Discoverability
- Description, Open Graph tags, canonical link, `robots.txt`, `sitemap.xml`, a 404 page.

### Store
- Pay buttons for items without a shipping price say the amount is the item only.

### Tests, CI and docs
- Static checks, JSON Schemas for every data file, html-validate, and a Playwright browser suite
  (no network, fake GitHub API, no payments). GitHub Actions runs them on every push.
- Documentation in `docs/`, this changelog, `CONTRIBUTING.md`, `tools/set-site-url.js`.

## Before 0.9.0

Built feature by feature on `main` (pull requests #1 to #28): the room, journal, imports, stats,
glossary, genealogy, Field Log, photography, music, YouTube, support, owner mode, the Bazaar, the
forum and the hidden channels.

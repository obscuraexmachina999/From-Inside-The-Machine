# Architecture

A static site. Plain HTML, CSS and JavaScript, no build step, no framework, no server code.
GitHub Pages serves the repository root as it is.

## Page structure

- `index.html` is the whole app. It holds the room, the TV, every section's markup, the
  dialogs and the script tags. `404.html` is the "No signal" page.
- The room is `assets/room.jpg` (1179×771). The clickable objects (`.hotspot`) are positioned in
  percent of that image, so they stay on their objects at every size.
- `show(view)` in `js/app.js` switches sections. The list of sections is `CHANNELS`, and two hidden
  sections (`static`, `conspiracy`) are in `HIDDEN_VIEWS`. The address bar follows the section
  (`#log`, `#shop` …), so direct links, the browser's Back button and reloads all work.

## Scripts

Loaded in this order at the end of `index.html`. Each file is an IIFE that publishes one global.

| File | Global | Job |
| --- | --- | --- |
| `js/charts.js` | `Charts` | SVG chart drawing for the Stats section |
| `js/importers.js` | `Importers`, `SiteData` | File checks (type, signature, encoding, size), parsers for chat exports, CSV, Markdown, text; `SiteData.fetchJson` shares one request per data file |
| `js/preview.js` | `LinkPreview` | Link previews (YouTube direct, others through microlink.io) |
| `js/fieldlog.js` | `FieldLog` | Field Log; loads `js/usmap.js` only when its map is first drawn |
| `js/extras.js` | `Extras` | Stats datasets, glossary, genealogy |
| `js/photo.js`, `js/support.js` | | Photography, Support sections |
| `js/tube.js` | `Tube` | On Air television: channels, weekly rotation, video link checks, the owner's programming editor, draft and private archive |
| `js/shop.js` | `Shop` | The Bazaar storefront; owner product editor and shop settings |
| `js/schemacheck.js` | `SchemaCheck` | JSON Schema checker for the files in `schemas/`, used by owner mode before committing and by the tests |
| `js/pageedit.js` | `PageEdit` | Owner editors for Photography, Support and social links, the Forum and the hidden transmission: forms built from field lists that mirror the schemas, drafts, previews and reconciliation after publishing |
| `js/forum.js` | | Forum boards and pinned posts (read-only) |
| `js/secret.js` | | Hidden terminal game and the conspiracy wall |
| `js/quickfill.js` | | Quick journal entry |
| `js/owner.js` | `Owner` | Owner mode: publish to GitHub |
| `js/app.js` | | Journal, routing, search, import/export, everything else |

`js/usmap.js` (about 136 kB of state outlines) is not in a script tag. `FieldLog` injects it on demand.

## Data flow

```
data/*.json (published, read-only for visitors)
        │  fetch on every visit
        ▼
  merge into the browser's own copy  ◄──── imports, edits
        │
        ▼
  localStorage (this browser only) ──► JSON backup download
        │
        ▼ (owner mode only)
  GitHub git data API: one commit per publish ──► GitHub Pages rebuilds the site
```

- Visitors only read. Nothing a visitor does leaves their browser, apart from the link-preview
  and URL-import requests they start themselves.
- Published journal entries carry `origin: 'published'` and `pubUpdatedAt`. On each visit, entries
  the visitor never edited follow the published copy. Entries they edited are kept, and published
  entries they deleted stay deleted (`fitm.journal.hidden`). See [PUBLISHING.md](PUBLISHING.md).

## Browser storage keys

All under `localStorage` unless noted.

| Key | Holds | In the JSON backup |
| --- | --- | --- |
| `fitm.journal.v1` | Journal entries | yes |
| `fitm.extras.v1` | Stats datasets, glossary, genealogy | yes |
| `fitm.fieldlog.v1` | Field Log | yes |
| `fitm.journal.hidden` | Ids of published entries deleted here | no |
| `fitm.shop.v1` | Owner's unpublished shop drafts (products, shop settings, and the live file the draft started from) | **no** |
| `fitm.pages.v1` | Owner's unpublished drafts from the section editors (photo, links, forum, hidden transmission), each with the live file it started from | **no** (publish them) |
| `fitm.conspiracy.v1` | Owner's local conspiracy wall | **no** |
| `fitm.tv.v1` | Owner's unpublished TV programming draft, with the live version it started from | **no** (publish it) |
| `fitm.tv.archive` | Owner's private archive of replaced or removed programs (never published) | yes (`tvArchive`) |
| `fitm.term.v1`, `fitm.redstring` | Terminal game progress | no (game state) |
| `fitm.forum.panicAck` | Panic Room notice accepted | no |
| `fitm.lamp`, `fitm.fx`, `fitm.cx.seat`, `fitm.tube.shuffle` | Display preferences | no |
| `fitm.owner.on`, `fitm.owner.remember` | Owner mode state | no |
| `fitm.owner.deleted` | Entries deleted here, waiting to be taken off the live site, each with the live version it came from | no |
| `fitm.owner.base` | The version of each published page this browser last published or matched, for the stale-copy check | no |
| `fitm.owner.token` | Owner token (**sessionStorage**; in localStorage only if "remember" is ticked) | never |

## Security model

See [../SECURITY.md](../SECURITY.md). In short: a Content Security Policy meta tag, no inline
scripts or handlers, every value escaped before it enters HTML, sandboxed embeds, and a
fine-grained token that only ever goes to `api.github.com`.

## Known duplication

Each module carries its own copy of the 1-line HTML `esc()` helper (8 copies), and several
modules repeat the same "fetch a data file, show 'could not load' on failure" pattern. These are
small, identical and tested; merging them into a shared helper was left for later to keep this
remediation free of large refactors.

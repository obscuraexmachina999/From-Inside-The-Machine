# Data files and schemas

Every file in `data/` has a JSON Schema in `schemas/` (draft 2020-12 style, version 1). The
static checks (`npm run test:static`) validate each file against its schema and fail the build
when one does not match. The validator is `tests/lib/schema.js`, a small built-in one, so the
check needs no extra package.

| Data file | Schema | Read by | Published by owner mode |
| --- | --- | --- | --- |
| `data/journal.json` | `journal.schema.json` | `js/app.js` | yes |
| `data/stats.json` | `stats.schema.json` | `js/extras.js` | yes |
| `data/glossary.json` | `glossary.schema.json` | `js/extras.js` | yes |
| `data/genealogy.json` | `genealogy.schema.json` | `js/extras.js` | yes |
| `data/fieldlog.json` | `fieldlog.schema.json` | `js/fieldlog.js` | yes |
| `data/shop.json` | `shop.schema.json` | `js/shop.js` | yes |
| `data/conspiracy.json` | `conspiracy.schema.json` | `js/secret.js` | yes |
| `data/tv.json` | `tv.schema.json` | `js/tube.js` | yes |
| `data/links.json` | `links.schema.json` | shop, support, YouTube | yes (section editor) |
| `data/photo.json` | `photo.schema.json` | `js/photo.js` | yes (section editor) |
| `data/forum.json` | `forum.schema.json` | `js/forum.js` | yes (section editor) |
| `data/secret.json` | `secret.schema.json` | `js/secret.js` | yes (section editor) |

## Rules the schemas enforce

- **Journal:** no unknown fields; `visibility` may only be `"public"` (or absent) in the published
  file, so a private or draft entry can never be shipped by hand by mistake; rating 0–5.
- **Field Log:** places have no fields other than number, rounded coordinates and counts. The
  privacy check additionally confirms every coordinate is rounded to 0.1°.
- **Shop:** payment and buy links must match an allowlist (`cash.app`, `paypal.me`,
  `buy.stripe.com`, known marketplaces); images must be `assets/shop/*.jpg`.
- **Links:** every link is `https://`.
- **TV:** at most 24 channels of 24 programs; channel ids are lowercase slugs; rotation is
  `weekly` or `manual`; `onAir` is the id of a program on that channel (`''` when it has none), and
  a weekly channel's `since` is the Monday (UTC) of the week it shows that program (the static
  checks confirm both); `enabled: false` hides a channel from the TV but not from this public
  file; every program URL must be exactly `https://www.youtube.com/watch?v=` plus an
  11-character video id, so no other host, scheme or embed form can be published. No unknown
  fields, so the private archive can never ride along.

## Privacy checks on all data

`tests/static-checks.js` also scans every data file for: GitHub, Stripe secret and AWS key
patterns, private key blocks, Notion workspace links and `chatgpt.com/c/` conversation links,
plus duplicate journal ids.

## Changing a format

1. Change the code that reads the file so it accepts both the old and new shape.
2. Update the schema and, if the change is not backward compatible, raise the version number in
   the file and in the code (for the journal: `SUPPORTED_JOURNAL_VERSION` in `js/app.js`; a newer
   version than the code knows is refused with a message instead of being misread).
3. Run `npm test`.
4. Note it in `CHANGELOG.md`.

## Backup file format

`journal-YYYY-MM-DD.json`:

```json
{ "version": 1, "exportedAt": "…", "entries": [ … ],
  "datasets": [ … ], "glossary": [ … ], "lineage": [ … ], "fieldlog": { … } }
```

Entries keep their `visibility` in a backup, so restoring does not change what is public.

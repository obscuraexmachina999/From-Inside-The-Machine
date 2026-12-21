# Maintenance

## Checks

```
npm ci                 # once: installs html-validate and Playwright (dev only, not shipped)
npm test               # everything below
npm run test:static    # syntax, JSON, schemas, privacy scan, ids, assets, links
npm run test:html      # html-validate on index.html and 404.html
npm run test:browser   # Playwright suite in Chromium against a local server
npm run perf           # front-page weight and slow-connection load times
npm run serve          # local server on http://127.0.0.1:8765
```

The browser tests block every outside address and use a fake GitHub API, so they need no
network and no real token, and they make no payments.

`.github/workflows/validate.yml` runs the same checks on every push and pull request.

## Deployment

1. Work on a branch.
2. `npm test` passes locally, and the Validate workflow passes on the branch.
3. Open a pull request into `main`. Read the diff.
4. Merge only with the owner's approval. GitHub Pages deploys `main` automatically.
5. Open the live site afterwards and check the room, one section and the browser console.

Rollback: revert the merge commit on `main` (`git revert -m 1 <merge>`), which redeploys the
previous state. Do not force-push `main`.

## Versioning

Semantic versioning in `package.json` and `CHANGELOG.md`:

- **major**: a data file format change older code cannot read, or a removed section;
- **minor**: a new section or feature;
- **patch**: fixes, content, docs.

The site is `0.x` until the owner declares it production-ready. Data files carry their own
`version` (currently 1), handled separately, see [DATA-SCHEMA.md](DATA-SCHEMA.md).

## Outside services

| Service | Used for | When | Data sent |
| --- | --- | --- | --- |
| GitHub Pages | Hosting | Always | Normal page requests |
| GitHub API (`api.github.com`) | Owner publishing | Owner mode only | Token, published files |
| microlink.io | Link previews | When someone asks for a preview | The link being previewed |
| YouTube (`youtube-nocookie.com`, `i.ytimg.com`) | Videos, thumbnails | On Air TV (only YouTube video links are accepted), previews | Video ids |
| Substack, Ko-fi | Embeds on Support | Support section | Normal embed requests |
| Cash App, PayPal, Stripe | Payment links | When a buyer clicks | Nothing until the buyer leaves the site |

No analytics, no cookies set by the site, no ads.

## Licences

| Part | Licence | Notes |
| --- | --- | --- |
| Fonts (Bitcount Grid, VT323) | SIL Open Font License 1.1 | See `fonts/README.md` |
| US state outlines (`js/usmap.js`) | ISC (us-atlas) | Derived from US Census data |
| `assets/room.jpg` | **Unknown** | Owner to confirm the source and rights |
| Shop photos | Owner's own | |
| Site code and writing | **No licence file yet** | Owner decision, see the remediation report |

## Housekeeping

- `shots/room-labels.png` (2 MB) is not used by the site. Delete it only with the owner's OK.
- Keep `node_modules/` and `test-results/` out of git (already in `.gitignore`).

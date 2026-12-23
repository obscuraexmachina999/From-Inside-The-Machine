# Security

A Millennial AI User's Room is a static website: HTML, CSS and JavaScript served by GitHub Pages, with
published data in `data/*.json`. There is no server, database or user account system. Visitors' own
entries live only in their own browser (localStorage).

## Reporting a problem

Please do not open a public issue for a security problem. Use GitHub's private vulnerability reporting
on this repository (Security → Report a vulnerability), or the contact address on the site's Bazaar
page. Expect a reply within 7 days. Only the latest version on the `main` branch is supported.

## What there is to protect

| Asset | Where it lives | Main risk |
|---|---|---|
| Owner's GitHub token | The owner's browser only (sessionStorage; localStorage only if "Remember on this device" is ticked) | Theft gives write access to this repository |
| Private and draft journal entries | The owner's browser (localStorage) | Accidental publication |
| Published data | `data/*.json` in this repository, public | Defacement through a stolen token; private details published by mistake |
| Visitors' own entries | Each visitor's browser | Script injection on the page could read them |
| Owner's TV draft and private archive | The owner's browser (localStorage); the archive is also in the owner's JSON backup file | The backup file is shared by mistake; browser data is cleared without a backup |

## Controls in place

**Owner mode**
- Owner mode (`?owner`) only shows the editing controls. All write access comes from a fine-grained
  GitHub token. Without one, the controls can do nothing.
- Only fine-grained tokens (`github_pat_…`) are accepted. Classic `ghp_` tokens are refused because they
  reach every repository on the account. Required token settings:
  - Repository access: Only select repositories → `the_users_room`
  - Permissions: Contents → Read and write. Metadata (read-only) is added automatically. Nothing else.
  - Expiry: 90 days or less
- Storage: the token is kept in `sessionStorage` by default, so it is forgotten when the tab closes. It
  persists in `localStorage` only if the owner ticks "Remember on this device". Tokens saved by earlier
  versions are moved out of `localStorage` on the next visit.
- The token is sent only to `https://api.github.com`, in the `Authorization` header.
- Publishing:
  - Every publish goes through a review screen that lists each entry and file that will change.
  - The commit is refused if any of the files being written changed on GitHub after the review was built.
  - The branch update is never forced.
- Commits made from owner mode are attributed to the token owner's GitHub account. The email address on
  that account shows up in the public commit history, as it does for any GitHub commit. To keep it
  private, turn on "Keep my email addresses private" in GitHub's email settings.

**Page hardening**
- Content Security Policy (meta tag in `index.html` and `404.html`):
  - Scripts load only from this site. No inline scripts or inline event handlers are used.
  - Frames are limited to YouTube (privacy-enhanced domain), Substack, Ko-fi and the operator's cookbook.
  - Plugins (`object-src`) are blocked, and `base-uri` and `form-action` are restricted to this site.
  - `connect-src` allows any `https:` host. The Import tab's "Fetch from URL" feature needs this. Fetches
    are made without cookies (`credentials: 'omit'`).
- All dynamic HTML is built from escaped values:
  - `esc()` escapes every value placed in markup.
  - `markdown()` escapes all input before adding its small set of tags.
  - Links are checked by `safeUrl()`, which allows only http, https and mailto.
  - The section editors (`js/pageedit.js`) check every field against rules that mirror the schemas
    before a draft is saved: https links only, Ko-fi, Cash App and YouTube links of the right form,
    slug ids, known boards. Section modules still normalise what they load, so a hand-edited file
    is held to the same rules. The social icons take only https links from `links.json`, and keep
    the built-in ones otherwise.
  - Owner mode checks every file against its schema and the editors' rules after merging and again
    just before committing, and publishes nothing if one fails. The advanced JSON editor can only
    open the four section files, never commits by itself, and refuses new top-level keys.
  - TV programs accept only YouTube video links (`https` on youtube.com, m.youtube.com, youtu.be or
    youtube-nocookie.com, no credentials or odd ports, an 11-character id). The id is extracted
    and the player URL is rebuilt from it on `youtube-nocookie.com`; the original link is never
    embedded. `tv.schema.json` allows only the canonical watch URL in the published file.
  - Payment and store links are matched against strict allowlists: Stripe Payment Links; Ko-fi, Gumroad,
    Payhip and itch.io store pages; Cash App and PayPal.me handles.
- Every external link opens with `rel="noopener noreferrer"`.
- Every embedded frame is sandboxed:
  - YouTube: scripts, its own origin, presentation and pop-ups.
  - Substack and Ko-fi: scripts, their own origin, forms and pop-ups.
  - The cookbook is served from the same `github.io` origin as this site, so it is sandboxed *without*
    `allow-same-origin` and cannot read this site's storage.
- Exported CSV cells that start with `= + - @` are prefixed so spreadsheets do not run them as formulas.

**Data hygiene** (checked by `npm run test:static` on every push):
- Every data file must match its schema in `schemas/`.
- Place coordinates must be rounded to 0.1° (about 10 km).
- No GitHub, Stripe secret or AWS keys, private keys, private Notion links or private ChatGPT conversation
  links may appear in published files.
- `data/journal.json` may only contain public entries.

## Known limitations

- **No HTTP security headers.** GitHub Pages cannot set custom headers, so `frame-ancestors`
  (clickjacking protection), `Strict-Transport-Security` preload and `Permissions-Policy` are unavailable;
  a meta-tag CSP cannot set `frame-ancestors`. Putting a CDN such as Cloudflare in front of a custom domain
  would allow real headers: see `docs/DOMAIN-MIGRATION.md`.
- **Shared origin on github.io.** Until the custom domain is live, every project page under
  `obscuraexmachina999.github.io` shares one browser origin and can read the others' storage. Do not
  publish untrusted pages under that account. This is a further reason the token defaults to
  `sessionStorage`.
- **localStorage is readable by any script on the page.** The CSP is the main defence. A remembered token
  is only as safe as the device it is stored on.
- **Link previews and Quick fill send the link to microlink.io.** This is a third-party service. Only links
  the owner saves are sent.
- **TV programming is public data.** A channel switched off is only hidden from the TV: it and its
  programs remain in `data/tv.json` in the public repository. Videos taken off the TV remain in
  earlier commits of the Git history. The private archive is never published, but it is included
  in the owner's JSON backup file.
- **The forum has no posting yet.** It shows operator posts only. Moderation needs are described in
  `docs/COMMUNITY-AND-STORE.md`.

## If the token leaks

1. Revoke it at github.com → Settings → Developer settings → Fine-grained tokens.
2. Check the repository's recent commits for anything you did not publish, and revert it.
3. Make a new token with the settings above.

Never paste a token into an issue, a chat or a file in this repository.

## Third-party services

| Service | Used for | What it receives |
|---|---|---|
| api.github.com | Owner publishing | The token and the files being published (owner only) |
| microlink.io | Link previews and Quick fill (owner's browser) | The link being saved |
| i.ytimg.com | YouTube thumbnails | The visitor's IP address, when a thumbnail loads |
| youtube-nocookie.com | On Air player, only after the visitor presses play | Standard YouTube embed data |
| substack.com, ko-fi.com | Subscribe and donate embeds on the Support page | Standard embed data |
| Stripe, Cash App, PayPal, Ko-fi, Gumroad, Payhip, itch.io | Checkout, in a new tab | Only what the buyer enters there |

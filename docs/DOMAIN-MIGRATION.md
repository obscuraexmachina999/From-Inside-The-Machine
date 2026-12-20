# Moving to a custom domain (preparation only)

Nothing in this document has been done. No domain has been bought, no DNS changed and no
`CNAME` file committed. Each step below needs the owner's decision.

## 1. Choose and buy the domain (owner)

Any registrar works. Turn on the registrar's WHOIS privacy so the owner's name and address are
not public. Turn on auto-renew.

## 2. DNS

For an apex domain (`example.com`), add these records at the registrar
(GitHub's published Pages addresses; check them against GitHub's documentation on the day):

```
A     @    185.199.108.153
A     @    185.199.109.153
A     @    185.199.110.153
A     @    185.199.111.153
AAAA  @    2606:50c0:8000::153
AAAA  @    2606:50c0:8001::153
AAAA  @    2606:50c0:8002::153
AAAA  @    2606:50c0:8003::153
CNAME www  obscuraexmachina999.github.io.
```

Before adding the domain in the repository settings, **verify it** for the GitHub account
(Settings → Pages → Add a verified domain). This stops anyone else's repository from claiming the
domain while it points at GitHub.

## 3. Repository changes (one branch, reviewed)

1. Run the address tool in dry-run mode, read its output, then run it with `--write`:
   ```
   node tools/set-site-url.js https://example.com/
   node tools/set-site-url.js https://example.com/ --write
   ```
   It updates the canonical and Open Graph addresses, `404.html` paths, `robots.txt` and
   `sitemap.xml`. Serving from the root also means the `/the_users_room/` prefix in `404.html`
   becomes `/`.
2. Add a `CNAME` file at the repository root containing just the domain:
   ```
   example.com
   ```
   (or set the custom domain under Settings → Pages, which creates the same file).
3. `npm test`, push, review, merge with the owner's approval.

Addresses that stay as they are: `js/owner.js` (the repository name for the GitHub API),
GitHub profile links, and the cookbook address in `data/photo.json`.

## 4. HTTPS

After DNS has spread (minutes to a day), tick **Enforce HTTPS** under Settings → Pages. GitHub
issues the certificate itself. Until the certificate exists the site may show a warning; wait
rather than turning HTTPS off.

## 5. Things that change with the address

- **Browser storage does not move.** localStorage belongs to one address. On the new domain,
  every visitor (and the owner) starts with an empty local journal. Published content still
  loads, because it comes from `data/`. For the owner's unpublished work:
  1. On the old address: **Download JSON backup**, and publish or note any shop drafts and local
     conspiracy wall edits (they are not in the backup).
  2. On the new address: import the backup, then turn owner mode on again with `?owner` and enter
     the token again.
- **The cookbook embed** comes from `obscuraexmachina999.github.io`. It stays allowed in the
  Content Security Policy `frame-src`. After the move it is a different origin from the site,
  which is fine (it is sandboxed already).
- **Search engines:** GitHub redirects the old `github.io` address to the custom domain, so links
  keep working. Submit the new sitemap in Google Search Console if wanted.
- **Payment links and Stripe:** if a Stripe account lists the site address, update it there.

## 6. Response headers

GitHub Pages cannot set custom headers. The CSP is a meta tag, which covers most of it but not
`frame-ancestors` (clickjacking), `X-Content-Type-Options` or HSTS preload. If those are wanted,
put a CDN in front (for example Cloudflare's free plan) and set them there. That is a new service
and an owner decision.

## Rollback

Delete the `CNAME` file (or clear the custom domain in Settings → Pages) and run
`node tools/set-site-url.js https://obscuraexmachina999.github.io/the_users_room/ --write`. The
site returns to the github.io address. DNS records can then be removed at leisure.

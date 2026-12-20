# Contributing

This is a personal site run by one operator. Outside changes are welcome as issues; pull requests
are reviewed but may not be merged.

## Ground rules

- No frameworks, build steps or new runtime dependencies. Plain HTML, CSS and JavaScript.
- No inline scripts, inline event handlers or `javascript:` links (the Content Security Policy
  blocks them).
- Escape every value before it goes into HTML (`esc()`), and only allow `http(s)` and `mailto`
  links from data.
- Never commit tokens, keys, personal addresses, exact locations or private conversation links.
  The static checks scan for the common ones, but they are a safety net, not a licence.
- Keep the look: the room, the TV, the fonts and the colours are the site's identity.

## Workflow

1. Branch from `main`.
2. `npm ci` once, then `npm test` before every push.
3. Add or update a test for any change in behaviour (`tests/browser/*.test.js` or
   `tests/static-checks.js`) and a schema for any new data file (`schemas/`).
4. One logical change per commit, with a message that says what changed and why.
5. Update `CHANGELOG.md` and the docs in `docs/` when behaviour or a data format changes.
6. Open a pull request. Merging into `main` deploys the live site and needs the owner's approval.

## Security issues

Do not open a public issue. See [SECURITY.md](SECURITY.md).

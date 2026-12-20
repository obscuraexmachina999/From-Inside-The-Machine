# Publishing

Publishing means writing files under `data/` (and `assets/shop/`) in the GitHub repository. GitHub
Pages then rebuilds the live site, usually within a minute or two.

## Visibility

Every journal entry is one of:

| Class | Meaning | Who sees it |
| --- | --- | --- |
| **Private** | Never leaves this browser | Only this browser |
| **Draft** | Being worked on, not ready | Only this browser |
| **Public** | Goes to the site on the next publish | Everyone |

- Anything imported from outside (chat exports, CSV, notes, URL and paste imports) arrives
  **private**. New entries written by hand default to **draft** in owner mode.
- Only **public** entries are ever sent. The published file's schema rejects any other class.
- Entries already on the site that have no class are treated as public, so nothing disappears.
- Badges on cards and the editor's Visibility menu are shown in owner mode only.

## Owner mode

1. Create a **fine-grained** personal access token on GitHub limited to this one repository, with
   **Contents: read and write** and nothing else. Set an expiry. Classic tokens (`ghp_…`) are refused.
2. Open the site once with `?owner` at the end of the address (for example
   `…/the_users_room/?owner`). This turns owner mode on for that browser and shows the Owner mode
   panel at the top of **Import / Export**. Paste the token under **GitHub token**. It is kept for
   this browser tab only (sessionStorage) unless "Remember on this device" is ticked. It is sent
   only to `api.github.com`.
3. Make changes, then press **Publish**.

## What Publish does

1. Reads the current repository head and the current published files.
2. Works out what would change: entries added, changed or removed, and other files (stats,
   glossary, genealogy, Field Log, shop, conspiracy wall).
3. Shows a **review dialog** listing each change with a checkbox. Nothing is sent until you
   confirm, and you can untick anything.
4. Writes everything in **one commit**, then moves the branch with `force: false`.

## Conflicts

If the repository changed after step 1 (another device published, or a file was edited on
GitHub), Publish compares each file it is about to write with the version it read. If any of them
changed, it stops with a conflict message and writes nothing. Load the published data again,
check it, and publish again. It never overwrites someone else's commit.

## What visitors receive

Visitors fetch the published files on every visit:

- entries they never touched follow the published copy, including edits and removals;
- entries they edited themselves are kept as theirs;
- published entries they deleted stay deleted on that browser.

## Publishing without owner mode

Commit files to `data/` directly (GitHub web editor or git). Run `npm test` first: the schema and
privacy checks catch the usual mistakes. The CI workflow runs the same checks on every push.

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
   glossary, genealogy, Field Log, shop, conspiracy wall, TV programming).
3. Shows a **review dialog** listing each change with a checkbox. Nothing is sent until you
   confirm, and you can untick anything.
4. Writes everything in **one commit**, then moves the branch with `force: false`.

## Conflicts

Two checks keep an older copy in this browser from replacing newer work on the live site.

**Before the review: is this browser's copy older than the live site?**

- *Journal:* every entry copied from the live site remembers which live version it came from.
  - If the live entry has changed since then and this browser never edited it, it is not offered
    at all. If this browser did edit it, it is offered as a **conflict**: unticked, with a
    warning, and with the live version available to read.
  - Entries taken off the live site are not brought back, unless this browser edited them (then
    they are a conflict too).
  - Deleting an entry records the live version it came from. If the live entry changed after
    that, removing it is a conflict: it stays on the site unless you tick it, after reading the
    live version. Deletions recorded before versions were kept are treated the same way.
- *Other pages:* this browser remembers the version of each file it last published or matched.
  Each item (a dataset, a term, a product, a day …) is compared three ways:
  - changed only here: your version goes out;
  - changed only on the live site: the live version stays;
  - changed in both places: the live version stays unless you tick **Replace the live version**.
  - A browser with no record yet treats every difference as a conflict. The exception is TV
    programming: its draft remembers the live version it started from and uses that as the record
    until this browser has published `data/tv.json` once. Channels are the items compared.
  - After a publish, the record moves on only for items this browser holds exactly as published.
    Anything left on the live version (a conflict you didn't replace, or a live change this
    browser hasn't picked up) keeps its old record, so it is flagged the same way every time.
- Unresolved conflicts never disappear because you published something else. They stay unticked
  until you replace the live version or bring your copy in line.
- Publishing anything that replaces or removes a newer live version asks for confirmation first.

**During the review: did the live site change since the review opened?** Publish compares each
file it is about to write with the version it read. If any of them changed, it stops and writes
nothing. Press Publish again to review against the newer version. It never overwrites someone
else's commit.

## TV programming

Programming edited in owner mode is a draft in this browser. Publish sends it as `data/tv.json`
through the same review: one commit, only JSON data, no change to the site's code. The private
archive is never part of it.

- **Record of the live version.** The draft remembers the live programming it started from, and
  that is what the review compares channels against. An older record kept by owner mode for
  `tv.json` never overrides it.
- **After publishing**, the TV takes what was actually committed, merge included, as the live
  programming. Channel by channel, the draft then keeps only this browser's own unpublished
  work: a change the review kept the live version over (so the conflict is shown again next
  time), or an edit made in another tab while the review was open. Edits during the review are
  found by comparing the draft with the exact copy that was reviewed, so a channel changed back
  to its old version and a new channel order are kept too. Channels it never changed pick up the
  live version. If nothing is left, the draft stays as a preview until the live file
  catches up, then goes.
- **Two owner browsers** editing at once: changes to different channels both go live; a channel
  changed in both is a conflict for whoever publishes second, and the first one's version stays
  unless they tick "Replace". Tabs of the same browser share one draft and see each other's edits.
- Publishing does not remove anything from Git history: see the privacy notes in the
  [README](../README.md#on-air-television).

## Section editors (Photography, links, Forum, hidden transmission) and shop settings

These work like the TV programming. A draft remembers the live file it started from; the review
compares against that record (an older one kept by owner mode does not override it); after a
publish the editor takes what was committed and keeps, key by key and item by item, only this
browser's unpublished work, including anything changed in another tab while the review was
open. A fully published draft stays as a preview for a few minutes while the live site catches
up, then goes. Shop drafts now record the live `shop.json` they started from too, so adding an
item or changing the shop settings in a fresh browser is an ordinary change, not a conflict.
The shop reconciles its draft with the commit the same way, and maps the photos it just
uploaded to their published paths, so a photo is never uploaded twice.

## Checks before committing

Every file is checked as it would be committed, after the three-way merge and with the owner's
choices: against its schema in `schemas/` (with `js/schemacheck.js`, the same checker the tests
use), for duplicate ids in its lists, and against the section editor's rules where there is one
(a forum post must point at a board that exists). A file that fails is shown in the review with
what is wrong, where, and where to fix it, and cannot be ticked. This catches merges that do not
hold together, such as a new post on a board that was removed on the live site at the same time.
The check runs again on the exact files just before the commit; if any fails, nothing is
published. If a module cannot update its draft after publishing (storage full), the status line
says so and stays.

## Advanced editor (raw JSON)

For what the section forms do not cover, in the Owner mode panel. It never commits by itself.
**Load** shows your unpublished draft of the file if there is one, otherwise the live file.
**Check and save as a draft** checks the JSON (schema, rules, duplicate ids, no new top-level
keys) and saves it as that section's draft, starting from the version you loaded. Press
⇪ Publish to review and send it, with the same merge, conflict protection and checks as any
other change. Only Photography, the links, the hidden transmission and the forum can be chosen;
the shop has its own tools, and the journal, code and configuration cannot be edited here.

Neither editor replaces newer unpublished work without asking. Each records the exact stored
draft when it loads it and after its own saves, and compares before writing. If the draft was
edited, discarded, reverted or published since (in another tab, in the other editor, or by a
publish), the advanced editor asks before replacing it and, if you decline, keeps your JSON in
the box; a section form keeps what you typed and offers **Use the newer draft** or **Replace it
with this form**. Discard says so too before throwing newer work away.

## Inspecting everything

Nothing in the review is shortened. Each entry shows its whole text, and **Every field, exactly as
published** shows the complete JSON, chat transcripts included. Each changed page can be opened
as **The whole file, exactly as published**, next to **The file on the live site now**. New shop
photos are shown as pictures. What the review shows is exactly what is sent.

## What visitors receive

Visitors fetch the published files on every visit:

- entries they never touched follow the published copy, including edits and removals;
- entries they edited themselves are kept as theirs;
- published entries they deleted stay deleted on that browser.

## Publishing without owner mode

Commit files to `data/` directly (GitHub web editor or git). Run `npm test` first: the schema and
privacy checks catch the usual mistakes. The CI workflow runs the same checks on every push.

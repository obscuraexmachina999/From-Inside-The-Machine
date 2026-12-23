# A Millennial AI User's Room

*(Repository: the_users_room · Live site: https://obscuraexmachina999.github.io/the_users_room/)*

Website design for my prompt engineering journey.

A self-contained journal site for documenting prompt engineering progress, building a prompt
library, collecting reference material, and importing AI chat history. Plain HTML, CSS and
JavaScript: no build step, no server, no accounts.

## The room

The home screen is a late-night radio room (`assets/room.jpg`). Every section is an object
in it; click one and the room zooms in while the section opens on an old green-phosphor TV.
Press <kbd>L</kbd> to show all labels and <kbd>Esc</kbd> (or the TV's ROOM button) to go back.

| Object | Section | What it's for |
| --- | --- | --- |
| Green-screen computer | **Dashboard** | Counts, recent activity, tags, models used, activity heatmap and streak |
| Open notebook by the keyboard | **Progress Log** | Sessions and experiments: model, rating, lesson learned |
| Microphone | **Prompt Library** | Reusable prompts and templates, with one-click copy |
| Manuscript stack | **Creative Writing** | The Singularity Farm, journal entries and other writing, in project tabs |
| Coffee mug / newspaper | **Support** | Donate on Ko-fi, or subscribe on Substack (links in `data/links.json`) |
| Camera | **Photography** | Gear timeline, shooting stats, and the JPEG Alchemist Cookbook of film recipes (`data/photo.json`) |
| Headphones | **Music** | Bands, albums, tracks and live shows, with your rating and review |
| Cassette and book shelves | **References** | Articles, docs, papers, videos and notes |
| Reel-to-reel tape recorder | **Conversations** | Chat transcripts from Claude, ChatGPT, or pasted |
| Radio stack with the red meter | **Stats** | Your own datasets as charts, plus live stats from the journal |
| Open book on the bed | **Glossary** | Prompt engineering terms, A–Z, cross-linked |
| Map wall with red string | **Genealogy** | Family tree of prompting techniques, 2019 to today |
| Window with the satellite dish | **Import / Export** | Bring data in, back it up |
| Keyboard | Search | Searches everything (or press <kbd>/</kbd>) |
| Desk lamp | Lights | Dims or brightens the room |

On the TV, the **CHANNEL** knob steps through the sections and the **PICTURE** knob cycles
the scanline and glow effects (full, light, off).

## On Air television

The YouTube section is a channel-based TV, programmed in `data/tv.json`.

- **Visitors** switch channels with **CH ▲ / CH ▼** or the numbered presets, and see the channel
  name, the program's title and description, and a "Watch on YouTube" link. A video loads only
  when pressed, from `youtube-nocookie.com`. Each channel plays **only its own on-air program**,
  looped: it never moves on to another program or channel by itself, so the captions always
  describe the video playing. Programming is read-only for visitors. "Random channel on arrival"
  only chooses which channel the set starts on.
- **Rotation:** an *on demand* channel keeps the program the owner put on air until the owner
  changes it. A *weekly* channel shows its on-air program in the week it was put on air and moves
  one program on every Monday 00:00 UTC, the same for every visitor. The program on air is kept
  by its id, so adding, removing or reordering *other* programs never changes it.
- **Owner mode** adds a programming editor under the set: add, rename, reorder, switch on or off
  and set the rotation of channels; add, edit or replace, remove and put programs on air; "Next
  program now". Changes are a **draft** in this browser, shown on the set as a preview (with a
  switch to see the live programming), until published with ⇪ Publish and the usual review.
- Programs that are replaced or removed go to a **private archive** and can be put back on any
  channel. Nothing is ever deleted from YouTube. What "private" means, and what is public:
  - The archive lives **only in this browser** (`localStorage`). It is never published, but it is
    written into the owner's **JSON backup** file, so treat that file as private too. Clearing the
    browser's site data without a backup loses it.
  - A channel that is **switched off** is hidden from the TV, but it stays in `data/tv.json`,
    which is public in the repository. So do its programs.
  - Everything ever published stays in the **Git history**: a video taken off the TV (or a whole
    `tv.json`) can still be found in earlier commits. Only publish videos you are happy to have
    listed publicly.
- If browser storage is full, an edit that cannot be saved is undone and reported, the program
  dialog keeps what you typed, and a program is never removed or replaced unless its archived
  copy could be stored.
- Only YouTube video links are accepted (see [SECURITY.md](SECURITY.md)). If `data/tv.json` is
  missing, the set shows the featured videos in `data/links.json` as one channel.

## Stats

Each dataset is a small table: the first column holds labels, every other column is a
number series. Any dataset can be drawn as a bar, horizontal bar, stacked bar, line, area,
pie, donut, scatter, radar, histogram or heatmap chart, or shown as a table. Add data by:

- typing or pasting rows (spreadsheet copy-paste works) in **+ New dataset**,
- the quick-add row under each chart,
- importing CSV, TSV or JSON,
- **through Claude**: ask Claude in a coding session to add your numbers to
  `data/stats.json`. Published datasets refresh every time the page loads.

## Glossary and genealogy

`data/glossary.json` (43 terms) and `data/genealogy.json` (37 techniques) ship with the site
and load automatically. Years in the genealogy are when each paper first appeared on arXiv,
or roughly when a practice spread; links search arXiv by paper title. Edit, add or delete
anything on the page; your changes win over the published files.

## Importing data

- **Files** (drag onto the page or browse): Claude and ChatGPT `conversations.json` data
  exports, this site's JSON backups, CSV, Markdown and plain text. Markdown files can carry
  front matter (`title`, `date`, `tags`, `type`, `model`, `rating`, `url`).
- **URL**: fetch JSON/CSV/Markdown from any link that allows cross-origin requests
  (raw GitHub files and Gists work), or save any web page as a reference link.
- **Paste**: transcripts, prompts, excerpts, or JSON/CSV text.

Re-importing the same data skips duplicates.

## Where data is stored

Entries are saved in your browser's `localStorage`, so they stay on that device and browser.
Use **Download JSON backup** regularly (it includes stats, glossary, genealogy and the Field Log).
Shop drafts and the local conspiracy wall are not in the backup yet; publish them to keep them.
See [docs/BACKUP-AND-RECOVERY.md](docs/BACKUP-AND-RECOVERY.md).

## Publishing

Entries are **private**, **draft** or **public**. Imports arrive private, and only public entries
are ever published. The owner publishes from the site itself in owner mode (a fine-grained
GitHub token, a review of every change, one commit per publish, no overwriting newer commits).
Visitors load the published files on every visit. See [docs/PUBLISHING.md](docs/PUBLISHING.md).

### What owner mode can edit

Every section's content can be changed from the site itself, without touching code or JSON:

| Section | Where to edit it |
| --- | --- |
| Progress Log, Prompt Library, References, Conversations, Music, Creative Writing | The entry editor (+ New entry, or Edit on an entry) |
| Stats, Glossary, Genealogy, Field Log | Their own add and edit controls |
| On Air | The programming editor under the TV |
| Bazaar | + Add an item, Edit on a listing, and **Shop settings** (PayPal and contact links) |
| Photography | The editor under the section: gear, the Stats numbers, film recipes, the cookbook link |
| Support | The editor under the section: Substack, Ko-fi, Cash App, the social icons, the YouTube channel and On Air's fallback videos |
| Forum | The editor under the section: boards, pinned posts (policies and notices included) and events |
| The hidden thank-you transmission | Import / Export, in the Owner mode panel |
| Conspiracy wall | Inside the hidden room |

The Dashboard is worked out from the journal, so it has nothing of its own to edit.

The section editors check every field as you type (links must be https and, where it matters,
of the right kind: a Ko-fi page, a Cash App link, a YouTube video; ids must be unique, and posts
must point at a board that exists). A change is saved as a **draft** in this browser as soon as
it is valid, and the section shows it as a preview, with a switch to see the live version. Press
⇪ Publish to review and send it. If the browser's storage is full, the editor says the change was
not saved and keeps what you typed. For anything the forms don't cover there is an advanced raw
JSON editor in the Owner mode panel: it checks the file and saves it as a draft, which goes out
through the same review. Neither editor replaces a draft that changed elsewhere (another tab, the
other editor, a publish) without asking; what you typed is kept. Every file is checked against its schema and rules after merging and
again just before the commit; a file that fails is not published.

Fonts are in `fonts/` (open licensed, see `fonts/README.md`).

## Running it

- **Locally:** run `python3 -m http.server` in this folder and open <http://localhost:8000>.
  Opening `index.html` directly also works, but published data can't load from `file://`.
  `npm run serve` starts a local server on port 8765.
- **Tests:** `npm ci`, then `npm test` (static checks, HTML validation, browser tests). The same
  checks run on GitHub Actions for every push.
- **Online:** GitHub Pages deploys `main` (Settings → Pages → deploy from a branch, root folder).

## Documentation

| | |
| --- | --- |
| [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) | How the pieces fit, storage keys |
| [docs/DATA-SCHEMA.md](docs/DATA-SCHEMA.md) | Data files and their schemas |
| [docs/PUBLISHING.md](docs/PUBLISHING.md) | Visibility, owner mode, conflicts |
| [docs/BACKUP-AND-RECOVERY.md](docs/BACKUP-AND-RECOVERY.md) | Backups, restores, rollback |
| [docs/MAINTENANCE.md](docs/MAINTENANCE.md) | Checks, deployment, versions, outside services, licences |
| [docs/DOMAIN-MIGRATION.md](docs/DOMAIN-MIGRATION.md) | Moving to a custom domain (not done) |
| [docs/COMMUNITY-AND-STORE.md](docs/COMMUNITY-AND-STORE.md) | Forum, Panic Room and Bazaar review |
| [docs/REMEDIATION-REPORT.md](docs/REMEDIATION-REPORT.md) | Pre-production audit and remediation |
| [SECURITY.md](SECURITY.md) · [CONTRIBUTING.md](CONTRIBUTING.md) · [CHANGELOG.md](CHANGELOG.md) | |

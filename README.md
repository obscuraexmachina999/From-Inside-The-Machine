# From-Inside-The-Machine
Website design for my prompt engineering journey.

A self-contained journal site for documenting prompt engineering progress, building a prompt
library, collecting reference material, and importing AI chat history. Plain HTML, CSS and
JavaScript: no build step, no server, no accounts.

## Sections

| Tab | What it's for |
| --- | --- |
| **Dashboard** | Counts, recent activity, tag cloud, models used, 26-week activity heatmap and streak |
| **Progress Log** | Sessions and experiments: what you tried, which model, a rating, and the lesson learned |
| **Prompt Library** | Reusable prompts and templates, with one-click copy |
| **References** | Articles, docs, papers, videos and notes, with links |
| **Conversations** | Chat transcripts imported from Claude, ChatGPT, or pasted by hand |
| **Import / Export** | Bring data in from outside, and back it up |

Every entry supports Markdown, tags, a model/tool name, a 1–5 rating and a date.
Press <kbd>/</kbd> anywhere to search everything; click a tag to filter by it.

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
Use **Download JSON backup** regularly. To publish your journal with the site, commit the
backup as `data/journal.json`: a visitor with an empty journal loads it automatically, and
**Load published data** merges it in on demand. The included `data/journal.json` holds three
example entries; replace it with your own.

## Running it

- **Locally:** run `python3 -m http.server` in this folder and open <http://localhost:8000>.
  Opening `index.html` directly also works, but published data can't load from `file://`.
- **Online:** enable GitHub Pages (Settings → Pages → deploy from a branch, root folder).

# Backup and recovery

## Where things live

| Data | Lives in | Safe copy |
| --- | --- | --- |
| Published site content | GitHub repository (`data/`, `assets/`) | Git history: every publish is a commit |
| Your unpublished journal, stats, glossary, genealogy, Field Log, private TV archive | This browser's `localStorage` | **Download JSON backup** (it holds the private TV archive, so keep the file private) |
| Unpublished shop drafts and shop settings, local conspiracy wall, TV programming draft, section editor drafts (photography, links, forum, hidden transmission) | This browser's `localStorage` | **None yet**: publish them, or they are lost with the browser data |
| Owner token | sessionStorage (this tab) | None needed: make a new token on GitHub |

Browser storage is lost when site data is cleared, in private windows when they close, and it
can be cleared by the browser itself under storage pressure (Safari can remove it after weeks
without a visit). It is also separate for every address: a new domain starts empty (see
[DOMAIN-MIGRATION.md](DOMAIN-MIGRATION.md)).

## Routine

- Download a JSON backup after any session where you added things you have not published.
- Keep backups somewhere other than the same device.
- The page shows an "unsaved" banner when the browser refused to store a change (storage full).
  Download a backup right away when you see it.

## Restore

1. Import / Export → drop the backup file (or browse).
2. Entries are merged: duplicates are skipped, and each entry keeps the visibility it was saved
   with.
3. Check the Dashboard counts.

A full backup → restore round trip is covered by the browser tests (`import: a full backup
exports and restores without loss`).

## Restoring the published site

Every publish is one commit, so any earlier state can be brought back with git:

```
git log -- data/journal.json          # find the commit
git checkout <commit> -- data/journal.json
git commit -m "Restore journal from <commit>"
```

Do this on a branch and review it before it reaches `main`. Never rewrite history that is
already pushed.

## If the token leaks

Revoke it on GitHub (Settings → Developer settings → Fine-grained tokens), then check the
repository's recent commits. See [../SECURITY.md](../SECURITY.md).

## Moving to IndexedDB (not done)

localStorage holds about 5 MB per address and is synchronous. IndexedDB would hold far more and
survive better, but switching changes where existing data is read from, so every existing
visitor and the owner's own browser would need a one-time migration. That is an owner decision;
until then, backups are the safety net.

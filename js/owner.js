/* Owner mode: publish this browser's data to the live site through the GitHub API.
 * Turn it on by opening the site with ?owner in the address. Visitors never see these controls, and
 * without a token they can do nothing: the token is the only thing that grants write access.
 *
 * The token is a fine-grained GitHub token (Contents: read and write, on this repository only).
 * It is kept in sessionStorage, so it is forgotten when the tab closes, unless the owner ticks
 * "Remember on this device". It is sent only to api.github.com.
 *
 * Publishing is review-first: the owner sees every entry and file that will change, can untick any of
 * them, and the commit is refused if a file changed on GitHub since the review was built. */
(function () {
  'use strict';
  const $ = s => document.querySelector(s);
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  const REPO = 'obscuraexmachina999/the_users_room', BRANCH = 'main', API = 'https://api.github.com';
  const K_ON = 'fitm.owner.on', K_TOKEN = 'fitm.owner.token', K_REMEMBER = 'fitm.owner.remember', K_DEL = 'fitm.owner.deleted';
  let ctx = null;

  /* ---------- token storage ---------- */
  const isOn = () => localStorage.getItem(K_ON) === '1';
  const remembered = () => localStorage.getItem(K_REMEMBER) === '1';
  const token = () => sessionStorage.getItem(K_TOKEN) || (remembered() ? localStorage.getItem(K_TOKEN) : '') || '';
  function storeToken(t, remember) {
    sessionStorage.setItem(K_TOKEN, t);
    if (remember) { localStorage.setItem(K_TOKEN, t); localStorage.setItem(K_REMEMBER, '1'); }
    else { localStorage.removeItem(K_TOKEN); localStorage.removeItem(K_REMEMBER); }
  }
  function forgetToken() { sessionStorage.removeItem(K_TOKEN); localStorage.removeItem(K_TOKEN); localStorage.removeItem(K_REMEMBER); }
  /* Tokens saved by earlier versions sat in localStorage for good. Move them to this tab's session. */
  function migrateLegacyToken() {
    const old = localStorage.getItem(K_TOKEN);
    if (old && !remembered()) { sessionStorage.setItem(K_TOKEN, old); localStorage.removeItem(K_TOKEN); }
  }
  /* Fine-grained tokens can be limited to one repository; classic tokens (ghp_) reach every repository the account can. */
  const TOKEN_RE = /^github_pat_[A-Za-z0-9_]{20,255}$/;

  /* Entries deleted in this browser, to take off the live site at the next publish. Each record keeps the version
   * the deleted copy came from, so a live entry changed since then is not removed without the owner choosing to:
   * { id, base, tracked }. base is the live version the copy was taken from (tracked) or the copy's own last edit.
   * Records saved before versions were kept are bare ids; their base is unknown. */
  const delRecord = x => (typeof x === 'string' ? { id: x, base: '', tracked: false } : x && typeof x === 'object' && x.id ? { id: String(x.id), base: String(x.base || ''), tracked: !!x.tracked } : null);
  const deleted = () => { try { const d = JSON.parse(localStorage.getItem(K_DEL) || '[]'); return Array.isArray(d) ? d.map(delRecord).filter(Boolean) : []; } catch (e) { return []; } };
  function noteDeleted(id, entry) {
    if (!isOn() || !id) return;
    const tracked = !!(entry && entry.origin === 'published' && entry.pubUpdatedAt);
    const rec = { id, base: entry ? String(tracked ? entry.pubUpdatedAt : entry.updatedAt || '') : '', tracked };
    localStorage.setItem(K_DEL, JSON.stringify([...deleted().filter(x => x.id !== id), rec]));
  }

  /* ---------- GitHub API ---------- */
  class Conflict extends Error {}
  async function gh(path, opts = {}) {
    const { allow404, ...init } = opts;
    const res = await fetch(API + path, {
      ...init,
      cache: 'no-store',
      headers: { Accept: 'application/vnd.github+json', Authorization: `Bearer ${token()}`, 'X-GitHub-Api-Version': '2022-11-28', ...(init.body ? { 'Content-Type': 'application/json' } : {}) },
    });
    if (!res.ok) {
      if (res.status === 404 && allow404) return null;
      if (res.status === 422 && /\/git\/refs\//.test(path)) throw new Conflict('the live site changed while you were publishing');
      const msg = res.status === 401 ? 'the token was refused (expired or mistyped)' : res.status === 403 || res.status === 404 ? 'the token cannot write to this repository' : `GitHub said ${res.status}`;
      throw new Error(msg);
    }
    return res.status === 204 ? null : res.json();
  }
  function decode(b64) { const bin = atob(b64.replace(/\s/g, '')); return new TextDecoder().decode(Uint8Array.from(bin, c => c.charCodeAt(0))); }
  const headSha = async () => (await gh(`/repos/${REPO}/git/ref/heads/${BRANCH}`)).object.sha;
  /** A file's text at a commit, or null if it does not exist there. */
  async function remoteText(path, ref) {
    const f = await gh(`/repos/${REPO}/contents/${path}?ref=${ref}`, { allow404: true });
    return f && typeof f.content === 'string' ? decode(f.content) : null;
  }
  function parseOrNull(t) { try { return t == null ? null : JSON.parse(t); } catch (e) { return null; } }
  const text = o => JSON.stringify(o, null, 2) + '\n';

  /** Compare by meaning: key order, empty fields and timestamps the page adds on load don't count. */
  function canon(v) {
    if (Array.isArray(v)) return v.map(canon);
    if (v && typeof v === 'object') {
      const o = {};
      for (const k of Object.keys(v).sort()) {
        if (k === 'updatedAt' || k === 'state') continue;
        const x = v[k];
        if (x === '' || x === null || x === undefined || x === false || (Array.isArray(x) && !x.length)) continue;
        o[k] = canon(x);
      }
      return o;
    }
    return v;
  }
  const same = (a, b) => JSON.stringify(canon(a)) === JSON.stringify(canon(b));

  /* ---------- what would be published ---------- */
  /** A journal entry as it is published: local bookkeeping removed, and visibility left out because everything published is public. */
  function forPublish(e) { const { origin, pubUpdatedAt, visibility, ...rest } = e; return rest; }

  const stamp = x => (x && (x.updatedAt || x.createdAt)) || '';

  /** Journal changes, one per entry, each of which the owner can untick.
   *  An entry copied from the live site remembers which live version it came from (pubUpdatedAt). If the live
   *  entry has changed or gone since then, this browser's copy is stale: an untouched copy is not offered at all,
   *  and an edited one is offered as a conflict, unticked, so it can only replace the newer live version on purpose. */
  function journalChanges(local, remoteEntries, gone) {
    const remoteById = new Map(remoteEntries.filter(e => e && e.id).map(e => [e.id, e]));
    const out = [];
    for (const e of local) {
      const r = remoteById.get(e.id);
      const tracked = e.origin === 'published' && !!e.pubUpdatedAt;
      const edited = !tracked || e.updatedAt !== e.pubUpdatedAt;
      const liveNewer = tracked
        ? (r ? !!stamp(r) && stamp(r) !== e.pubUpdatedAt : true)
        : !!(r && stamp(r) && e.updatedAt && stamp(r) > e.updatedAt);
      const vis = e.visibility || (r ? 'public' : 'draft');   // unclassified entries already on the site stay public
      if (vis === 'public') {
        const p = forPublish(e);
        if (!r) {
          if (!tracked) out.push({ kind: 'add', id: e.id, entry: p });
          else if (edited) out.push({ kind: 'add', id: e.id, entry: p, conflict: 'removed', base: e.pubUpdatedAt });
          // An untouched copy of an entry taken off the live site is not brought back.
        } else if (!same(r, p)) {
          if (!edited) continue;   // an untouched copy has nothing of its own to publish: the live version stays
          out.push({ kind: 'change', id: e.id, entry: p, before: r, ...(liveNewer ? { conflict: 'newer', base: tracked ? e.pubUpdatedAt : e.updatedAt } : {}) });
        }
      } else if (r) out.push({ kind: 'remove', id: e.id, before: r, why: vis, ...(liveNewer ? { conflict: 'newer', base: tracked ? e.pubUpdatedAt : e.updatedAt } : {}) });
    }
    for (const rec of [...gone].map(delRecord).filter(Boolean)) {
      const r = remoteById.get(rec.id);
      if (!r || local.some(e => e.id === rec.id)) continue;
      // Changed on the live site since the deleted copy was taken? Without a recorded version there is no way to tell.
      const changed = !rec.base ? 'unknown' : (stamp(r) && (rec.tracked ? stamp(r) !== rec.base : stamp(r) > rec.base)) ? 'newer' : '';
      out.push({ kind: 'remove', id: rec.id, before: r, why: 'deleted', ...(changed ? { conflict: changed, base: rec.base } : {}) });
    }
    return out;
  }
  function applyJournal(remoteEntries, changes) {
    const pick = new Map(changes.filter(c => c.on).map(c => [c.id, c]));
    const kept = remoteEntries.filter(e => e && e.id).flatMap(e => {
      const c = pick.get(e.id);
      if (!c) return [e];
      return c.kind === 'remove' ? [] : [c.entry];
    });
    return { version: 1, entries: [...kept, ...changes.filter(c => c.on && c.kind === 'add').map(c => c.entry)] };
  }

  /** Every other data file, built from this browser. `after` runs once that file is published. */
  function otherFiles() {
    const files = {}, images = {}, after = {}, bases = {};
    const ex = window.Extras.exportData();
    files['data/stats.json'] = { datasets: ex.datasets };
    files['data/glossary.json'] = { glossary: ex.glossary };
    files['data/genealogy.json'] = { lineage: ex.lineage };
    if (window.Shop) {
      const shop = window.Shop.exportForPublish();
      if (shop) { files['data/shop.json'] = shop.json; Object.assign(images, shop.images); after['data/shop.json'] = shop.done; if (shop.base) bases['data/shop.json'] = shop.base; }
    }
    if (window.Tube) {
      const tv = window.Tube.exportForPublish();
      if (tv) { files['data/tv.json'] = tv.json; after['data/tv.json'] = tv.done; if (tv.base) bases['data/tv.json'] = tv.base; }
    }
    if (window.PageEdit) {
      // Photography, links, forum and the hidden transmission: drafts from their section editors (js/pageedit.js).
      for (const x of window.PageEdit.exportForPublish()) { files[x.path] = x.json; Object.assign(images, x.images || {}); after[x.path] = x.done; if (x.base) bases[x.path] = x.base; }
    }
    if (window.Secret) {
      const wall = window.Secret.exportForPublish();
      if (wall) { files['data/conspiracy.json'] = wall.json; after['data/conspiracy.json'] = wall.done; }
    }
    const fl = window.FieldLog.exportData().fieldlog;
    files['data/fieldlog.json'] = { about: 'Field Log published data. Packages delivered, steps, driving minutes per day; places are numbered and rounded to 0.1 degrees (about 10 km).', ...fl };
    return { files, images, after, bases };
  }

  /** Item-level summary of a file change: which named items are new, changed or gone. */
  function itemDiff(before, after) {
    const key = x => x && (x.id || x.term || x.name || x.date || x.title);
    const label = x => x && (x.title || x.term || x.name || x.date || x.id);
    const lists = o => Object.entries(o || {}).filter(([, v]) => Array.isArray(v) && v.length && v.every(x => x && typeof x === 'object' && !Array.isArray(x)));
    const out = [];
    for (const [k, list] of lists(after)) {
      const prev = new Map(((before && Array.isArray(before[k]) && before[k]) || []).map(x => [key(x), x]));
      const now = new Set(list.map(key));
      list.forEach(x => { const p = prev.get(key(x)); if (!p) out.push(`+ ${label(x)}`); else if (!same(p, x)) out.push(`~ ${label(x)}`); });
      prev.forEach((x, id) => { if (!now.has(id)) out.push(`− ${label(x)}`); });
    }
    return out.length ? out : ['settings changed'];
  }

  /* ---------- stale copies of the other files ----------
     For each file, this browser keeps the live version it last published or matched (its base). At review, every
     item is compared three ways: changed only here → yours goes out; changed only on the live site → the live
     version stays; changed in both → a conflict, where the live version stays unless the owner chooses to replace
     it. Without a base, any difference counts as a conflict, because there is no way to tell which side is newer. */
  const K_BASE = 'fitm.owner.base';
  const bases = () => { try { const b = JSON.parse(localStorage.getItem(K_BASE) || '{}'); return b && typeof b === 'object' && !Array.isArray(b) ? b : {}; } catch (e) { return {}; } };
  function setBase(path, txt) {
    if (txt == null) return;
    const b = bases(); b[path] = txt;
    try { localStorage.setItem(K_BASE, JSON.stringify(b)); } catch (e) { /* storage full: the next review treats differences as conflicts */ }
  }
  const eq = (a, b) => same({ v: a }, { v: b });
  const partKey = x => x && typeof x === 'object' && !Array.isArray(x) ? (x.id || x.date || x.term || x.name || x.title || x.signal || '') : '';
  const partLabel = x => (x && (x.title || x.term || x.name || x.date || x.signal || x.id)) || '';
  function keyedList(vals) {
    const present = vals.filter(v => v !== undefined);
    return present.length && present.every(v => Array.isArray(v) && v.every(x => partKey(x)) && new Set(v.map(partKey)).size === v.length);
  }

  /** Three-way comparison of base, live and local. `keep` leaves the live version of conflicts, `over` replaces them. */
  function threeWay(base, remote, local) {
    const hasBase = !!base;
    const keep = {}, over = {}, conflicts = [], stale = [];
    const decide = (b, r, l, label) => {
      if (eq(l, r)) return [l, l];
      if (hasBase && eq(l, b)) { stale.push(label); return [r, r]; }
      if (hasBase && eq(r, b)) return [l, l];
      conflicts.push(label); return [r, l];
    };
    const keys = [...new Set([...Object.keys(local || {}), ...Object.keys(remote || {}), ...Object.keys(base || {})])];
    for (const k of keys) {
      if (k === 'updatedAt') continue;
      const [b, r, l] = [base, remote, local].map(o => (o ? o[k] : undefined));
      if (keyedList([b, r, l])) {
        const map = v => new Map((v || []).map(x => [partKey(x), x]));
        const mb = map(b), mr = map(r), ml = map(l);
        const ids = [...new Set([...ml.keys(), ...mr.keys()])];
        keep[k] = []; over[k] = [];
        for (const id of ids) {
          const [a, c] = decide(mb.get(id), mr.get(id), ml.get(id), `${k}: ${partLabel(ml.get(id) || mr.get(id) || mb.get(id))}`);
          if (a !== undefined) keep[k].push(a);
          if (c !== undefined) over[k].push(c);
        }
      } else {
        const [a, c] = decide(b, r, l, k);
        if (a !== undefined) keep[k] = a;
        if (c !== undefined) over[k] = c;
      }
    }
    const lu = local && local.updatedAt, ru = remote && remote.updatedAt;
    if (lu || ru) { over.updatedAt = lu || ru; keep.updatedAt = conflicts.length && ru ? ru : (lu || ru); }
    return { keep, over, conflicts, stale };
  }

  /** The base to keep after publishing. An item moves on to the published version only where this browser's copy
   *  matches it. Where the live version was kept over a different local copy (a declined conflict, or a live-only
   *  change this browser hasn't picked up yet), the old base stays, so the next review classifies it the same way
   *  instead of mistaking the stale copy for a deliberate local change. */
  function rebase(base, published, local) {
    const out = {};
    const keys = [...new Set([...Object.keys(published || {}), ...Object.keys(base || {})])];
    for (const k of keys) {
      if (k === 'updatedAt') continue;
      const [b, p, l] = [base, published, local].map(o => (o ? o[k] : undefined));
      if (keyedList([b, p, l])) {
        const map = v => new Map((v || []).map(x => [partKey(x), x]));
        const mb = map(b), mp = map(p), ml = map(l);
        out[k] = [...new Set([...mp.keys(), ...mb.keys()])].map(id => (eq(mp.get(id), ml.get(id)) ? mp.get(id) : mb.get(id))).filter(v => v !== undefined);
      } else {
        const v = eq(p, l) ? p : b;
        if (v !== undefined) out[k] = v;
      }
    }
    if (published && published.updatedAt) out.updatedAt = published.updatedAt;
    return out;
  }

  /* ---------- checks before committing ----------
     Every file is checked as it will be committed (after the three-way merge, with the owner's choices): against
     its schema in schemas/, against the section editor's rules where it has one (a forum post must point at a
     board that exists, ids are unique), and for duplicate ids in its lists. A file that fails is not published. */
  const schemaCache = {};
  async function schemaFor(path) {
    const m = /^data\/([a-z]+)\.json$/.exec(path);
    if (!m) return null;
    if (!schemaCache[path]) schemaCache[path] = fetch(`schemas/${m[1]}.schema.json`, { cache: 'no-cache' }).then(r => { if (!r.ok) throw new Error(`HTTP ${r.status}`); return r.json(); });
    try { return await schemaCache[path]; } catch (e) { delete schemaCache[path]; throw e; }
  }
  /** Readable problems with this file as it would be committed; empty when it can go out. */
  async function problemsOf(path, obj) {
    let schema;
    try { schema = await schemaFor(path); } catch (e) { return [`Its schema could not be loaded (${e.message}), so it cannot be checked. Try again.`]; }
    if (!schema) return ['This file has no schema, so it cannot be published from here.'];
    const out = window.SchemaCheck.validate(schema, obj).map(m => m.replace(/^\$\.?/, '').replace(/^: /, '').replace(/^([^:]*)\[(\d+)\]/, (x, k, i) => `${k} #${+i + 1}`));
    for (const [k, v] of Object.entries(obj && typeof obj === 'object' ? obj : {})) {
      if (!Array.isArray(v)) continue;
      const seen = new Set();
      for (const x of v) if (x && typeof x === 'object' && typeof x.id === 'string') { if (seen.has(x.id)) out.push(`${k}: two items use the id "${x.id}"`); seen.add(x.id); }
    }
    if (window.PageEdit && window.PageEdit.covers(path)) out.push(...(window.PageEdit.check(path, obj) || []));
    if (path === 'data/darkroom.json' && window.Darkroom) out.push(...window.Darkroom.checkRecords(obj));
    return [...new Set(out)];
  }
  const listProblems = list => `${list.slice(0, 6).map(esc).join('; ')}${list.length > 6 ? `; and ${list.length - 6} more` : ''}`;
  function fixHint(path) {
    if (window.PageEdit && window.PageEdit.covers(path)) return `Fix it in the ${esc(window.PageEdit.titleOf(path))} editor, then press Publish again.`;
    if (path === 'data/shop.json') return 'Fix it with the Bazaar\'s owner tools, then press Publish again.';
    return 'Fix it where it is edited, then press Publish again.';
  }

  /* ---------- commit ---------- */
  /** One commit for all files, so the site redeploys once. Refuses to overwrite anything that changed on GitHub since `base`. */
  async function commit(files, message, images, base) {
    let parent = base.sha;
    const head = await headSha();
    if (head !== base.sha) {
      for (const path of Object.keys(files)) {
        if (await remoteText(path, head) !== base.texts[path]) throw new Conflict(`${path.replace('data/', '')} changed on the live site after you started`);
      }
      parent = head;   // someone else changed other files: build on top of their work
    }
    const parentCommit = await gh(`/repos/${REPO}/git/commits/${parent}`);
    const entries = Object.entries(files).map(([path, content]) => ({ path, mode: '100644', type: 'blob', content }));
    for (const [path, b64] of Object.entries(images || {})) {
      const blob = await gh(`/repos/${REPO}/git/blobs`, { method: 'POST', body: JSON.stringify({ content: b64, encoding: 'base64' }) });
      entries.push({ path, mode: '100644', type: 'blob', sha: blob.sha });
    }
    const tree = await gh(`/repos/${REPO}/git/trees`, { method: 'POST', body: JSON.stringify({ base_tree: parentCommit.tree.sha, tree: entries }) });
    const c = await gh(`/repos/${REPO}/git/commits`, { method: 'POST', body: JSON.stringify({ message, tree: tree.sha, parents: [parent] }) });
    // force: false makes GitHub refuse the update if anything landed on main in the meantime.
    await gh(`/repos/${REPO}/git/refs/heads/${BRANCH}`, { method: 'PATCH', body: JSON.stringify({ sha: c.sha, force: false }) });
    return c.sha;
  }

  /* ---------- UI ---------- */
  function status(msg, ok) { const s = $('#ownerStatus'); s.textContent = msg; s.className = ok === false ? 'owner-status bad' : 'owner-status'; }
  const busy = on => document.querySelectorAll('#ownerPanel button, #ownerPublish, #prGo').forEach(b => { b.disabled = on; });
  let review = null;

  /** The readable part of an entry, in full. Every field is also shown as raw JSON (see `fullText`). */
  function entryPreview(e) {
    const bits = [e.date, e.type, e.model, e.url, (e.tags || []).join(', ')].filter(Boolean).map(esc).join(' · ');
    const body = [e.body, e.outcome && `Outcome: ${e.outcome}`].filter(Boolean).join('\n\n');
    return `<div class="pr-meta">${bits}</div><pre class="pr-text pr-full">${esc(body)}</pre>`;
  }
  /** A collapsed block whose text is filled in only when opened, so long transcripts don't slow the dialog. */
  const lazyBlock = (summary, ref) => `<details class="pr-raw"><summary>${summary}</summary><pre class="pr-text pr-full" data-pr-show="${ref}"></pre></details>`;
  function fullText(ref) {
    const [what, i, side] = ref.split(':');
    if (what === 'entry') { const c = review.journal[+i]; return text(side === 'live' ? c.before : c.entry); }
    const f = review.files[+i];
    return side === 'live' ? (review.texts[f.path] || '(not on the live site yet)') : text(chosen(f));
  }
  const chosen = f => (f.overwrite ? f.over : f.keep);
  const badOf = f => (f.overwrite ? f.problems.over : f.problems.keep);
  const canPublish = f => (!f.remoteObj || !same(f.remoteObj, chosen(f))) && !badOf(f).length;
  const KIND = { add: ['New on the site', 'pr-add'], change: ['Changed', 'pr-change'], remove: ['Taken off the site', 'pr-remove'] };
  const WHY = { private: 'marked private', draft: 'marked draft', deleted: 'deleted in this browser' };
  const when = s => (s ? esc(String(s).replace('T', ' ').slice(0, 16)) : 'an unknown time');
  function conflictNote(c) {
    if (c.kind === 'remove' && c.conflict === 'unknown') return `<p class="pr-warn" role="note">⚠ This deletion was recorded before this browser kept versions, so it cannot tell whether the live entry changed after you deleted it. It stays on the site unless you tick it. Read the live version below first.</p>`;
    if (c.kind === 'remove') return `<p class="pr-warn" role="note">⚠ The live entry was changed (updated ${when(stamp(c.before))}) after the copy you ${c.why === 'deleted' ? 'deleted' : `marked ${esc(c.why)}`} was taken (${when(c.base)}). It stays on the site unless you tick it, which takes the newer version off. Read it below first.</p>`;
    if (c.conflict === 'removed') return `<p class="pr-warn" role="note">⚠ This entry was taken off the live site after this browser's copy was made (${when(c.base)}). It stays off unless you tick it, which puts your version back.</p>`;
    return `<p class="pr-warn" role="note">⚠ The live site has a newer version of this entry (updated ${when(stamp(c.before))}) than the one this browser's copy started from (${when(c.base)}). It is unticked so the newer version is not lost. Tick it only to replace the live version with yours.</p>`;
  }

  function renderReview() {
    const { journal, files, images } = review;
    const parts = [];
    if (journal.length) {
      parts.push(`<h3>Journal entries (${journal.length})</h3><ul class="pr-list">${journal.map((c, i) => {
        const e = c.entry || c.before;
        return `<li class="${KIND[c.kind][1]}${c.conflict ? ' pr-conflict' : ''}"><label class="pr-pick"><input type="checkbox" data-pr-entry="${i}"${c.on ? ' checked' : ''}> <span class="pr-kind">${KIND[c.kind][0]}</span> <strong>${esc(e.title)}</strong>${c.why ? ` <span class="muted">(${esc(WHY[c.why] || c.why)})</span>` : ''}</label>
          ${c.conflict ? conflictNote(c) : ''}
          ${c.kind === 'remove' ? '' : `<details><summary>Show exactly what will be public</summary>${entryPreview(c.entry)}${lazyBlock('Every field, exactly as published', `entry:${i}`)}</details>`}
          ${c.before ? lazyBlock('The version on the live site now', `entry:${i}:live`) : ''}</li>`;
      }).join('')}</ul>`);
    }
    if (files.length) {
      parts.push(`<h3>Other pages (${files.length})</h3><ul class="pr-list">${files.map((f, i) => {
        const items = itemDiff(f.remoteObj, chosen(f));
        const bad = badOf(f);
        return `<li class="${f.conflicts.length ? 'pr-conflict' : ''}${bad.length ? ' pr-invalid' : ''}"><label class="pr-pick"><input type="checkbox" data-pr-file="${i}"${f.on ? ' checked' : ''}${f.publishable ? '' : ' disabled'}> <strong>${esc(f.path.replace('data/', ''))}</strong></label>
        ${bad.length ? `<div class="pr-bad" role="alert">⛔ Cannot be published as it stands: ${listProblems(bad)}.${f.conflicts.length || f.stale.length ? ' The live site changed too, and the merged file does not hold together.' : ''} ${fixHint(f.path)}</div>` : ''}
        ${f.conflicts.length ? `<p class="pr-warn" role="note">⚠ ${f.hasBase ? 'Changed both here and on the live site since this browser last published it' : 'This browser has no record of the live version it started from, so it cannot tell which side is newer'}: ${f.conflicts.map(esc).join('; ')}. The live version of ${f.conflicts.length === 1 ? 'this item' : 'these items'} is kept.</p>
          <label class="pr-pick pr-over"><input type="checkbox" data-pr-over="${i}"${f.overwrite ? ' checked' : ''}> Replace the live version of ${f.conflicts.length === 1 ? 'it' : `all ${f.conflicts.length}`} with this browser's</label>` : ''}
        ${f.stale.length ? `<p class="muted">Newer on the live site, kept as it is there: ${f.stale.map(esc).join('; ')}.</p>` : ''}
        <details><summary>${items.length} item${items.length === 1 ? '' : 's'}</summary><ul class="pr-items">${items.map(x => `<li>${esc(x)}</li>`).join('')}</ul></details>
        ${lazyBlock('The whole file, exactly as published', `file:${i}`)}
        ${lazyBlock('The file on the live site now', `file:${i}:live`)}</li>`;
      }).join('')}</ul>`);
    }
    const photos = Object.keys(images);
    if (photos.length) parts.push(`<h3>Photos (${photos.length})</h3><p class="muted">Sent only if referenced by selected archive or Bazaar records.</p><ul class="pr-photos">${photos.map(p => `<li><img src="data:image/jpeg;base64,${esc(images[p])}" alt=""><span>${esc(p.split('/').pop())}</span></li>`).join('')}</ul>`);
    $('#prBody').innerHTML = parts.join('');
    updateCount();
  }
  function updateCount() {
    const n = review.journal.filter(c => c.on).length + review.files.filter(f => f.on).length;
    $('#prGo').textContent = n ? `Publish ${n} change${n === 1 ? '' : 's'}` : 'Nothing selected';
    $('#prGo').disabled = !n;
  }

  async function publish() {
    if (!token()) { ctx.show('import'); const d = $('#ownerTokenBox'); if (d) d.open = true; status('Paste your GitHub token first.', false); return; }
    busy(true); status('Comparing with the live site…');
    try {
      const sha = await headSha();
      const texts = {};
      texts['data/journal.json'] = await remoteText('data/journal.json', sha);
      const remoteJournal = parseOrNull(texts['data/journal.json']) || { version: 1, entries: [] };
      const remoteEntries = Array.isArray(remoteJournal.entries) ? remoteJournal.entries : [];
      const journal = journalChanges(ctx.getEntries(), remoteEntries, deleted()).map(c => ({ ...c, on: !c.conflict }));
      const other = otherFiles();
      const files = [];
      const known = bases();
      for (const [path, obj] of Object.entries(other.files)) {
        texts[path] = await remoteText(path, sha);
        const cur = parseOrNull(texts[path]);
        if (cur && cur.about && obj.about) obj.about = cur.about;
        if (cur && same(cur, obj)) { setBase(path, texts[path]); continue; }   // already matches: remember it as this browser's base
        // A draft that keeps its own record of the live version it came from (TV, shop, section editors) is the authority for it:
        // an older record kept here must not override it. Other files use the record kept here.
        const base = other.bases[path] || parseOrNull(known[path]) || null;
        const t = cur ? threeWay(base, cur, obj) : { keep: obj, over: obj, conflicts: [], stale: [] };   // not on the live site yet: nothing to lose
        const f = { path, keep: t.keep, over: t.over, conflicts: t.conflicts, stale: t.stale, hasBase: !!base, base, local: obj, remoteObj: cur, overwrite: false };
        const pk = await problemsOf(path, t.keep);
        f.problems = { keep: pk, over: t.conflicts.length ? await problemsOf(path, t.over) : pk };
        f.publishable = canPublish(f);
        f.on = f.publishable && path !== 'data/darkroom.json'; // opt in to public exhibition content
        files.push(f);
      }
      if (!journal.length && !files.length) { status('Nothing to publish: the live site already matches this browser.'); return; }
      review = { sha, texts, remoteEntries, journal, files, images: other.images, after: other.after };
      renderReview();
      status('Review the changes, then press Publish.');
      $('#publishReview').showModal();
    } catch (e) { status(`Could not compare with the live site: ${e.message}.`, false); }
    finally { busy(false); }
  }

  async function confirmPublish() {
    if (!review) return;
    const r = review;
    const files = {};
    const pickedJournal = r.journal.filter(c => c.on);
    if (pickedJournal.length) files['data/journal.json'] = text(applyJournal(r.remoteEntries, r.journal));
    r.files.filter(f => f.on).forEach(f => { files[f.path] = text(chosen(f)); });
    const images = {};
    const darkroomRefs = new Set(files['data/darkroom.json'] ? JSON.parse(files['data/darkroom.json']).records.map(x => x.image) : []);
    for (const [path, content] of Object.entries(r.images)) {
      if ((path.startsWith('assets/shop/') && files['data/shop.json']) || (path.startsWith('assets/darkroom/') && darkroomRefs.has(path) && !!(window.Darkroom && window.Darkroom.photoUploads))) images[path] = content;
    }
    const names = Object.keys(files);
    if (!names.length) return;
    // The last check, on exactly what would be committed: nothing goes out if any file fails it.
    busy(true); status('Checking the files…');
    const failed = [];
    for (const n of names) { const p = await problemsOf(n, JSON.parse(files[n])); if (p.length) failed.push(`${n.replace('data/', '')}: ${p.slice(0, 3).join('; ')}`); }
    busy(false);
    if (failed.length) {
      review = null; $('#publishReview').close();
      status(`Nothing was published: ${failed.join(' | ')}. Your changes are still in this browser; fix them, then press Publish again.`, false);
      return;
    }
    const replacing = pickedJournal.filter(c => c.conflict).length + r.files.filter(f => f.on && f.overwrite).reduce((n, f) => n + f.conflicts.length, 0);
    if (replacing && !confirm(`${replacing} of the ticked items ${replacing === 1 ? 'is' : 'are'} newer on the live site than the copy in this browser. Publishing replaces or removes ${replacing === 1 ? 'it' : 'them'} using this browser's version. Continue?`)) return;
    const nImg = Object.keys(images).length;
    const summary = names.map(n => n.replace('data/', '')).join(', ') + (nImg ? ` + ${nImg} photo${nImg > 1 ? 's' : ''}` : '');
    busy(true); status('Publishing…');
    try {
      const sha = await commit(files, `Owner update: ${summary}`, images, { sha: r.sha, texts: r.texts });
      // Forget deletions that were published; keep the ones the owner unticked.
      const done = new Set(pickedJournal.filter(c => c.kind === 'remove').map(c => c.id));
      localStorage.setItem(K_DEL, JSON.stringify(deleted().filter(x => !done.has(x.id))));   // unticked deletions stay, with their versions
      if (ctx.markPublished) ctx.markPublished(pickedJournal.filter(c => c.kind !== 'remove').map(c => c.id));
      // The journal is checked per entry instead. Other files: see rebase().
      const nextBase = {};
      r.files.filter(f => f.on).forEach(f => { nextBase[f.path] = rebase(f.base, chosen(f), f.local); setBase(f.path, text(nextBase[f.path])); });
      // A file whose conflicts were left on the live version keeps this browser's draft, so nothing of it is lost.
      // A module that reconciles its own draft gets what was actually committed and the new record, whatever was kept.
      // A module reports what it could not keep (browser storage full) by returning it; that stays in the status line.
      const warnings = [];
      names.forEach(n => {
        const f = r.files.find(x => x.path === n), after = r.after[n];
        if (!after) return;
        let w;
        if (after.reconciles) w = after({ committed: JSON.parse(files[n]), base: nextBase[n] || null });
        else if (!(f && f.conflicts.length && !f.overwrite)) w = after();
        if (typeof w === 'string' && w) warnings.push(w);
      });
      review = null;
      $('#publishReview').close();
      status(`Published (${sha.slice(0, 7)}). The live site updates in about a minute.${warnings.length ? ` But: ${warnings.join(' ')}` : ''}`, warnings.length ? false : undefined);
      ctx.toast(warnings.length ? 'Published, with a warning: see Import / Export.' : 'Published. Live in about a minute.');
    } catch (e) {
      if (e instanceof Conflict) {
        review = null; $('#publishReview').close();
        status(`Nothing was published: ${e.message}. Your changes are still in this browser. Press Publish again to review against the newer live version.`, false);
      } else status(`Could not publish: ${e.message}.`, false);
    } finally { busy(false); }
  }

  async function check() {
    busy(true); status('Checking the token…');
    try {
      const r = await gh(`/repos/${REPO}`);
      const push = !!(r.permissions && r.permissions.push);
      status(push ? 'Token works: this browser can publish.' : 'The token can read but not write. Give it "Contents: Read and write".', push);
    } catch (e) { status(`Token check failed: ${e.message}.`, false); }
    finally { busy(false); }
  }

  /* ---------- advanced editor: a section file as raw JSON ----------
     For what the section forms do not cover. It never commits by itself: a checked edit becomes that section's
     draft, starting from the version it loaded (the draft, if there is one, else the live file), and goes out
     through the review above, with the same conflict protection and the same checks before committing. */
  const RAW_FILES = ['data/photo.json', 'data/links.json', 'data/secret.json', 'data/forum.json'];
  const rawAllowed = path => RAW_FILES.includes(path) && !!(window.PageEdit && window.PageEdit.covers(path));
  let loaded = null;   // { path, base, draft } of the file in the editor
  async function loadSetting() {
    const path = $('#ownerFile').value;
    if (!rawAllowed(path)) { loaded = null; status('That file cannot be edited here.', false); return; }
    busy(true);
    try {
      const d = window.PageEdit.draftOf(path), snap = window.PageEdit.recordOf(path);
      if (d) {
        loaded = { path, base: d.base, draft: true, snap };
        $('#ownerJson').value = text(d.data);
        status(`Loaded your unpublished draft of ${path.replace('data/', '')} (it is not on the live site yet).`);
      } else {
        const t = await remoteText(path, await headSha());
        loaded = { path, base: parseOrNull(t), draft: false, snap };
        $('#ownerJson').value = t || '{\n}\n';
        status(`Loaded ${path.replace('data/', '')} from the live site.`);
      }
    } catch (e) { status(`Could not load: ${e.message}.`, false); }
    finally { busy(false); }
  }
  async function saveSetting() {
    const path = $('#ownerFile').value;
    if (!rawAllowed(path)) { status('That file cannot be edited here.', false); return; }
    if (!loaded || loaded.path !== path) { status('Press Load first, so your edit starts from the current version.', false); return; }
    let obj;
    try { obj = JSON.parse($('#ownerJson').value); } catch (e) { status(`Not saved: that isn't valid JSON (${e.message}).`, false); return; }
    if (!obj || typeof obj !== 'object' || Array.isArray(obj)) { status('Not saved: the file must be one JSON object, like { … }.', false); return; }
    busy(true); status('Checking…');
    let problems;
    try {
      problems = await problemsOf(path, obj);
      // No new top-level settings: only keys the schema describes, or that the file already had.
      const schema = await schemaFor(path).catch(() => null), known = new Set([...Object.keys((schema && schema.properties) || {}), ...Object.keys(loaded.base || {})]);
      for (const k of Object.keys(obj)) if (!known.has(k)) problems.push(`unexpected property "${k}" (this file has no such setting)`);
    } finally { busy(false); }
    if (problems.length) { status(`Not saved: ${problems.slice(0, 6).join('; ')}${problems.length > 6 ? `; and ${problems.length - 6} more` : ''}.`, false); return; }
    // The draft must still be exactly the one loaded (or last saved) here: edited, discarded, reverted or published in
    // another tab or in the section's form since then, it holds work this box has not seen, replaced only by choice.
    if (window.PageEdit.recordOf(path) !== loaded.snap
      && !confirm(`The ${window.PageEdit.titleOf(path)} draft has changed since you loaded it here (edited, discarded, reverted or published, in another tab or in the section's form), so it holds newer work than this box. Replace that newer work with your JSON?\n\nCancel keeps both: the newer draft stays, and your JSON stays in the box.`)) {
      status(`Not saved: the ${window.PageEdit.titleOf(path)} draft changed since you loaded it. Your JSON is still in the box. Copy it if you need it, then press Load to see the newer draft; or save again and choose to replace it.`, false);
      return;
    }
    if (!window.PageEdit.adopt(path, obj, loaded.base)) { status('Not saved: browser storage is full. Your JSON is still in the box.', false); return; }
    loaded = { ...loaded, draft: true, snap: window.PageEdit.recordOf(path) };
    status(`Saved as a draft of ${window.PageEdit.titleOf(path)}. Nothing is published yet: press ⇪ Publish to review it and send it.`);
  }

  function refresh() {
    const on = isOn();
    $('#ownerPanel').hidden = !on;
    $('#ownerPublish').hidden = !on;
    document.body.classList.toggle('owner', on);
    if (!on) return;
    $('#ownerTokenState').textContent = !token() ? 'No token in this browser yet.'
      : remembered() ? 'A token is remembered on this device until you press Forget token.' : 'A token is held for this tab only. It is forgotten when you close the tab.';
  }

  function init(context) {
    ctx = context;
    migrateLegacyToken();
    const q = new URLSearchParams(location.search);
    if (q.has('owner')) {
      localStorage.setItem(K_ON, '1');
      history.replaceState(null, '', location.pathname + location.hash);
    }
    $('#ownerPublish').addEventListener('click', publish);
    $('#ownerPublishBtn').addEventListener('click', publish);
    $('#ownerCheck').addEventListener('click', check);
    $('#ownerSave').addEventListener('click', () => {
      const t = $('#ownerToken').value.trim();
      if (/^gh[pousr]_/.test(t)) { status('That is a classic token, which can reach every repository on the account. Make a fine-grained token (it starts with github_pat_) limited to the_users_room.', false); return; }
      if (!TOKEN_RE.test(t)) { status('That does not look like a fine-grained GitHub token (it should start with github_pat_).', false); return; }
      storeToken(t, $('#ownerRemember').checked); $('#ownerToken').value = ''; refresh(); check();
    });
    $('#ownerForget').addEventListener('click', () => { forgetToken(); refresh(); status('Token removed from this browser.'); });
    $('#ownerLeave').addEventListener('click', () => {
      if (!confirm('Leave owner mode on this browser? The token is removed too.')) return;
      localStorage.removeItem(K_ON); forgetToken(); localStorage.removeItem(K_DEL); refresh();
    });
    $('#ownerLoad').addEventListener('click', loadSetting);
    $('#ownerSaveFile').addEventListener('click', saveSetting);
    $('#prGo').addEventListener('click', confirmPublish);
    $('#prBody').addEventListener('change', ev => {
      const t = ev.target;
      if (!review) return;
      if (t.dataset.prEntry != null) review.journal[+t.dataset.prEntry].on = t.checked;
      if (t.dataset.prFile != null) review.files[+t.dataset.prFile].on = t.checked;
      if (t.dataset.prOver != null) {
        const f = review.files[+t.dataset.prOver];
        f.overwrite = t.checked;
        f.publishable = canPublish(f);
        f.on = f.publishable;
        renderReview();
        return;
      }
      updateCount();
    });
    // Fill a collapsed block with the complete text when it is opened ('toggle' does not bubble, so listen while capturing).
    $('#prBody').addEventListener('toggle', ev => {
      const pre = ev.target.open && ev.target.querySelector(':scope > [data-pr-show]');
      if (pre && review) pre.textContent = fullText(pre.dataset.prShow);
    }, true);
    $('#publishReview').addEventListener('close', () => { if (review) { review = null; status('Publishing cancelled. Nothing was sent.'); } });
    refresh();
  }

  window.Owner = { init, noteDeleted, isOn, _test: { journalChanges, applyJournal, canon, itemDiff, threeWay, rebase, TOKEN_RE } };
})();

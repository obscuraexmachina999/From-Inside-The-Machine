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

  const deleted = () => { try { const d = JSON.parse(localStorage.getItem(K_DEL) || '[]'); return Array.isArray(d) ? d : []; } catch (e) { return []; } };
  function noteDeleted(id) {
    if (!isOn() || !id) return;
    const d = deleted(); if (!d.includes(id)) { d.push(id); localStorage.setItem(K_DEL, JSON.stringify(d)); }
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

  /** Journal changes, one per entry, each of which the owner can untick. */
  function journalChanges(local, remoteEntries, gone) {
    const remoteById = new Map(remoteEntries.filter(e => e && e.id).map(e => [e.id, e]));
    const out = [];
    for (const e of local) {
      const r = remoteById.get(e.id);
      const vis = e.visibility || (r ? 'public' : 'draft');   // unclassified entries already on the site stay public
      if (vis === 'public') {
        const p = forPublish(e);
        if (!r) out.push({ kind: 'add', id: e.id, entry: p });
        else if (!same(r, p)) out.push({ kind: 'change', id: e.id, entry: p, before: r });
      } else if (r) out.push({ kind: 'remove', id: e.id, before: r, why: vis });
    }
    for (const id of gone) if (remoteById.has(id) && !local.some(e => e.id === id)) out.push({ kind: 'remove', id, before: remoteById.get(id), why: 'deleted' });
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
    const files = {}, images = {}, after = {};
    const ex = window.Extras.exportData();
    files['data/stats.json'] = { datasets: ex.datasets };
    files['data/glossary.json'] = { glossary: ex.glossary };
    files['data/genealogy.json'] = { lineage: ex.lineage };
    if (window.Shop) {
      const shop = window.Shop.exportForPublish();
      if (shop) { files['data/shop.json'] = shop.json; Object.assign(images, shop.images); after['data/shop.json'] = shop.done; }
    }
    if (window.Secret) {
      const wall = window.Secret.exportForPublish();
      if (wall) { files['data/conspiracy.json'] = wall.json; after['data/conspiracy.json'] = wall.done; }
    }
    const fl = window.FieldLog.exportData().fieldlog;
    files['data/fieldlog.json'] = { about: 'Field Log published data. Packages delivered, steps, driving minutes per day; places are numbered and rounded to 0.1 degrees (about 10 km).', ...fl };
    return { files, images, after };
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

  function entryPreview(e) {
    const bits = [e.date, e.type, e.model, e.url, (e.tags || []).join(', ')].filter(Boolean).map(esc).join(' · ');
    const body = [e.body, e.outcome && `Outcome: ${e.outcome}`].filter(Boolean).join('\n\n');
    return `<div class="pr-meta">${bits}</div><pre class="pr-text">${esc(body.slice(0, 4000))}${body.length > 4000 ? '\n…' : ''}</pre>`;
  }
  const KIND = { add: ['New on the site', 'pr-add'], change: ['Changed', 'pr-change'], remove: ['Taken off the site', 'pr-remove'] };
  const WHY = { private: 'marked private', draft: 'marked draft', deleted: 'deleted in this browser' };

  function renderReview() {
    const { journal, files, images } = review;
    const parts = [];
    if (journal.length) {
      parts.push(`<h3>Journal entries (${journal.length})</h3><ul class="pr-list">${journal.map((c, i) => {
        const e = c.entry || c.before;
        return `<li class="${KIND[c.kind][1]}"><label class="pr-pick"><input type="checkbox" data-pr-entry="${i}"${c.on ? ' checked' : ''}> <span class="pr-kind">${KIND[c.kind][0]}</span> <strong>${esc(e.title)}</strong>${c.why ? ` <span class="muted">(${esc(WHY[c.why] || c.why)})</span>` : ''}</label>
          ${c.kind === 'remove' ? '' : `<details><summary>Show exactly what will be public</summary>${entryPreview(c.entry)}</details>`}</li>`;
      }).join('')}</ul>`);
    }
    if (files.length) {
      parts.push(`<h3>Other pages (${files.length})</h3><ul class="pr-list">${files.map((f, i) => `<li><label class="pr-pick"><input type="checkbox" data-pr-file="${i}"${f.on ? ' checked' : ''}> <strong>${esc(f.path.replace('data/', ''))}</strong></label>
        <details><summary>${f.items.length} item${f.items.length === 1 ? '' : 's'}</summary><ul class="pr-items">${f.items.slice(0, 200).map(x => `<li>${esc(x)}</li>`).join('')}</ul></details></li>`).join('')}</ul>`);
    }
    const photos = Object.keys(images);
    if (photos.length) parts.push(`<h3>Photos (${photos.length})</h3><p class="muted">${photos.map(p => esc(p.split('/').pop())).join(', ')}: sent only if shop.json is ticked.</p>`);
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
      const journal = journalChanges(ctx.getEntries(), remoteEntries, new Set(deleted())).map(c => ({ ...c, on: true }));
      const other = otherFiles();
      const files = [];
      for (const [path, obj] of Object.entries(other.files)) {
        texts[path] = await remoteText(path, sha);
        const cur = parseOrNull(texts[path]);
        if (cur && cur.about && obj.about) obj.about = cur.about;
        if (!cur || !same(cur, obj)) files.push({ path, obj, items: itemDiff(cur, obj), on: true });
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
    r.files.filter(f => f.on).forEach(f => { files[f.path] = text(f.obj); });
    const images = files['data/shop.json'] ? r.images : {};
    const names = Object.keys(files);
    if (!names.length) return;
    const nImg = Object.keys(images).length;
    const summary = names.map(n => n.replace('data/', '')).join(', ') + (nImg ? ` + ${nImg} photo${nImg > 1 ? 's' : ''}` : '');
    busy(true); status('Publishing…');
    try {
      const sha = await commit(files, `Owner update: ${summary}`, images, { sha: r.sha, texts: r.texts });
      // Forget deletions that were published; keep the ones the owner unticked.
      const done = new Set(pickedJournal.filter(c => c.kind === 'remove').map(c => c.id));
      localStorage.setItem(K_DEL, JSON.stringify(deleted().filter(id => !done.has(id))));
      if (ctx.markPublished) ctx.markPublished(pickedJournal.filter(c => c.kind !== 'remove').map(c => c.id));
      names.forEach(n => { if (r.after[n]) r.after[n](); });
      review = null;
      $('#publishReview').close();
      status(`Published (${sha.slice(0, 7)}). The live site updates in about a minute.`);
      ctx.toast('Published. Live in about a minute.');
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

  /* ---------- page settings editor ---------- */
  let loaded = null;   // { path, sha, text } of the file in the editor, for the conflict check
  async function loadSetting() {
    const path = $('#ownerFile').value;
    busy(true);
    try {
      const sha = await headSha();
      const t = await remoteText(path, sha);
      loaded = { path, sha, text: t };
      $('#ownerJson').value = t || '{\n}\n';
      status(`Loaded ${path.replace('data/', '')} from the live site.`);
    } catch (e) { status(`Could not load: ${e.message}.`, false); }
    finally { busy(false); }
  }
  async function saveSetting() {
    const path = $('#ownerFile').value;
    if (!loaded || loaded.path !== path) { status('Press Load first, so your edit starts from the live version.', false); return; }
    let obj;
    try { obj = JSON.parse($('#ownerJson').value); } catch (e) { status(`That isn't valid JSON: ${e.message}`, false); return; }
    if (!obj || typeof obj !== 'object' || Array.isArray(obj)) { status('The file must be one JSON object, like { … }.', false); return; }
    if (!confirm(`Publish ${path.replace('data/', '')} to the live site? Everything in it is public.`)) return;
    busy(true); status('Publishing…');
    try {
      const sha = await commit({ [path]: text(obj) }, `Owner update: ${path.replace('data/', '')}`, {}, { sha: loaded.sha, texts: { [path]: loaded.text } });
      loaded = { path, sha, text: text(obj) };
      status(`Published (${sha.slice(0, 7)}). Live in about a minute.`);
    } catch (e) {
      status(e instanceof Conflict ? `Nothing was published: ${e.message}. Press Load to get the newer version, then make your edit again.` : `Could not publish: ${e.message}.`, false);
    } finally { busy(false); }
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
      updateCount();
    });
    $('#publishReview').addEventListener('close', () => { if (review) { review = null; status('Publishing cancelled. Nothing was sent.'); } });
    refresh();
  }

  window.Owner = { init, noteDeleted, isOn, _test: { journalChanges, applyJournal, canon, itemDiff, TOKEN_RE } };
})();

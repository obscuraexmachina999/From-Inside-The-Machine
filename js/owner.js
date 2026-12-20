/* Owner mode: publish this browser's data to the live site through the GitHub API.
 * Turn it on by opening the site with ?owner in the address. The token is a fine-grained
 * GitHub token (Contents: read and write, on this repository only), kept in this browser's
 * localStorage and sent only to api.github.com. Visitors never see these controls. */
(function () {
  'use strict';
  const $ = s => document.querySelector(s);
  const REPO = 'obscuraexmachina999/the_users_room', BRANCH = 'main', API = 'https://api.github.com';
  const K_ON = 'fitm.owner.on', K_TOKEN = 'fitm.owner.token', K_DEL = 'fitm.owner.deleted';
  let ctx = null;

  const isOn = () => localStorage.getItem(K_ON) === '1';
  const token = () => localStorage.getItem(K_TOKEN) || '';
  const deleted = () => { try { return JSON.parse(localStorage.getItem(K_DEL) || '[]'); } catch (e) { return []; } };
  function noteDeleted(id) {
    if (!isOn() || !id) return;
    const d = deleted(); if (!d.includes(id)) { d.push(id); localStorage.setItem(K_DEL, JSON.stringify(d)); }
  }

  async function gh(path, opts = {}) {
    const res = await fetch(API + path, {
      ...opts,
      headers: { Accept: 'application/vnd.github+json', Authorization: `Bearer ${token()}`, 'X-GitHub-Api-Version': '2022-11-28', ...(opts.body ? { 'Content-Type': 'application/json' } : {}) },
    });
    if (!res.ok) {
      const msg = res.status === 401 ? 'the token was refused (expired or mistyped)' : res.status === 403 || res.status === 404 ? 'the token cannot write to this repository' : `GitHub said ${res.status}`;
      throw new Error(msg);
    }
    return res.status === 204 ? null : res.json();
  }
  function decode(b64) { const bin = atob(b64.replace(/\s/g, '')); return new TextDecoder().decode(Uint8Array.from(bin, c => c.charCodeAt(0))); }
  async function remoteJson(path) {
    try { const f = await gh(`/repos/${REPO}/contents/${path}?ref=${BRANCH}`); return JSON.parse(decode(f.content)); }
    catch (e) { if (/write|404/.test(e.message)) return null; throw e; }
  }
  const strip = x => { const { origin, ...rest } = x; return rest; };
  const text = o => JSON.stringify(o, null, 2) + '\n';

  /* Build every data file from this browser, keeping anything already published that this browser never loaded. */
  let extra = { images: {}, after: [] };
  async function buildFiles() {
    const files = {};
    extra = { images: {}, after: [] };
    const remote = await remoteJson('data/journal.json');
    const local = ctx.getEntries().map(strip), ids = new Set(local.map(e => e.id)), gone = new Set(deleted());
    const kept = ((remote && remote.entries) || []).filter(e => e && e.id && !ids.has(e.id) && !gone.has(e.id));
    files['data/journal.json'] = { version: 1, entries: [...local, ...kept] };
    const ex = window.Extras.exportData();
    files['data/stats.json'] = { datasets: ex.datasets };
    files['data/glossary.json'] = { glossary: ex.glossary };
    files['data/genealogy.json'] = { lineage: ex.lineage };
    if (window.Shop) {
      const shop = window.Shop.exportForPublish();
      if (shop) { files['data/shop.json'] = shop.json; extra.images = shop.images; extra.after.push(shop.done); }
    }
    if (window.Secret) {
      const wall = window.Secret.exportForPublish();
      if (wall) { files['data/conspiracy.json'] = wall.json; extra.after.push(wall.done); }
    }
    const fl = window.FieldLog.exportData().fieldlog;
    files['data/fieldlog.json'] = { about: 'Field Log published data. Packages delivered, steps, driving minutes per day; places are numbered and rounded to 0.1 degrees (about 10 km).', ...fl };
    return files;
  }
  /* Compare by meaning: key order, empty fields and timestamps the page adds on load don't count. */
  function canon(v) {
    if (Array.isArray(v)) return v.map(canon);
    if (v && typeof v === 'object') {
      const o = {};
      for (const k of Object.keys(v).sort()) {
        if (k === 'updatedAt' || k === 'state') continue;
        const x = v[k];
        if (x === '' || x === null || x === false || (Array.isArray(x) && !x.length)) continue;
        o[k] = canon(x);
      }
      return o;
    }
    return v;
  }
  async function changedOnly(files) {
    const out = {};
    for (const [path, obj] of Object.entries(files)) {
      const cur = await remoteJson(path);
      if (cur && cur.about && obj.about) obj.about = cur.about;
      if (!cur || JSON.stringify(canon(cur)) !== JSON.stringify(canon(obj))) out[path] = text(obj);
    }
    return out;
  }
  /* One commit for all files, so the site redeploys once. */
  async function commit(files, message, images = {}) {
    const ref = await gh(`/repos/${REPO}/git/ref/heads/${BRANCH}`);
    const head = await gh(`/repos/${REPO}/git/commits/${ref.object.sha}`);
    const entries = Object.entries(files).map(([path, content]) => ({ path, mode: '100644', type: 'blob', content }));
    for (const [path, b64] of Object.entries(images)) {
      const blob = await gh(`/repos/${REPO}/git/blobs`, { method: 'POST', body: JSON.stringify({ content: b64, encoding: 'base64' }) });
      entries.push({ path, mode: '100644', type: 'blob', sha: blob.sha });
    }
    const tree = await gh(`/repos/${REPO}/git/trees`, { method: 'POST', body: JSON.stringify({ base_tree: head.tree.sha, tree: entries }) });
    const c = await gh(`/repos/${REPO}/git/commits`, { method: 'POST', body: JSON.stringify({ message, tree: tree.sha, parents: [head.sha] }) });
    await gh(`/repos/${REPO}/git/refs/heads/${BRANCH}`, { method: 'PATCH', body: JSON.stringify({ sha: c.sha }) });
    return c.sha;
  }

  function status(msg, ok) { const s = $('#ownerStatus'); s.textContent = msg; s.className = ok === false ? 'owner-status bad' : 'owner-status'; }
  const busy = on => document.querySelectorAll('#ownerPanel button, #ownerPublish').forEach(b => { b.disabled = on; });

  async function publish() {
    if (!token()) { ctx.show('import'); status('Paste your GitHub token first.', false); return; }
    busy(true); status('Comparing with the live site…');
    try {
      const files = await changedOnly(await buildFiles());
      const names = Object.keys(files);
      if (!names.length) { status('Nothing to publish: the live site already matches this browser.'); return; }
      const photos = Object.keys(extra.images).length;
      const summary = names.map(n => n.replace('data/', '')).join(', ') + (photos ? ` + ${photos} photo${photos > 1 ? 's' : ''}` : '');
      if (!confirm(`Publish to the live site?\n\nFiles that will change: ${summary}\n\nEverything on these pages becomes public.`)) { status('Cancelled.'); return; }
      status('Publishing…');
      const sha = await commit(files, `Owner update: ${summary}`, extra.images);
      localStorage.removeItem(K_DEL);
      extra.after.forEach(fn => fn());
      status(`Published (${sha.slice(0, 7)}). The live site updates in about a minute.`);
      ctx.toast('Published. Live in about a minute.');
    } catch (e) { status(`Could not publish: ${e.message}.`, false); }
    finally { busy(false); }
  }

  async function check() {
    busy(true); status('Checking the token…');
    try {
      const r = await gh(`/repos/${REPO}`);
      status(r.permissions && r.permissions.push ? 'Token works: this browser can publish.' : 'The token can read but not write. Give it "Contents: Read and write".', !!(r.permissions && r.permissions.push));
    } catch (e) { status(`Token check failed: ${e.message}.`, false); }
    finally { busy(false); }
  }

  async function loadSetting() {
    const path = $('#ownerFile').value;
    busy(true);
    try {
      const obj = await remoteJson(path);
      $('#ownerJson').value = obj ? text(obj) : '{\n}\n';
      status(`Loaded ${path.replace('data/', '')} from the live site.`);
    } catch (e) { status(`Could not load: ${e.message}.`, false); }
    finally { busy(false); }
  }
  async function saveSetting() {
    const path = $('#ownerFile').value;
    let obj;
    try { obj = JSON.parse($('#ownerJson').value); } catch (e) { status(`That isn't valid JSON: ${e.message}`, false); return; }
    if (!confirm(`Publish ${path.replace('data/', '')} to the live site?`)) return;
    busy(true); status('Publishing…');
    try { const sha = await commit({ [path]: text(obj) }, `Owner update: ${path.replace('data/', '')}`); status(`Published (${sha.slice(0, 7)}). Live in about a minute.`); }
    catch (e) { status(`Could not publish: ${e.message}.`, false); }
    finally { busy(false); }
  }

  function refresh() {
    const on = isOn();
    $('#ownerPanel').hidden = !on;
    $('#ownerPublish').hidden = !on;
    if (!on) return;
    $('#ownerTokenState').textContent = token() ? 'A token is saved in this browser.' : 'No token saved yet.';
  }

  function init(context) {
    ctx = context;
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
      if (!/^(github_pat_|ghp_)[A-Za-z0-9_]{20,}$/.test(t)) { status('That does not look like a GitHub token (it should start with github_pat_).', false); return; }
      localStorage.setItem(K_TOKEN, t); $('#ownerToken').value = ''; refresh(); check();
    });
    $('#ownerForget').addEventListener('click', () => { localStorage.removeItem(K_TOKEN); refresh(); status('Token removed from this browser.'); });
    $('#ownerLeave').addEventListener('click', () => {
      if (!confirm('Leave owner mode on this browser? The token is removed too.')) return;
      localStorage.removeItem(K_ON); localStorage.removeItem(K_TOKEN); localStorage.removeItem(K_DEL); refresh();
    });
    $('#ownerLoad').addEventListener('click', loadSetting);
    $('#ownerSaveFile').addEventListener('click', saveSetting);
    refresh();
  }

  window.Owner = { init, noteDeleted, isOn };
})();

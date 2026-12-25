/* Owner editors for the sections that have no editor of their own: Photography, Support and social links, the
 * Forum, and the hidden thank-you transmission. Each editor is a form built from a field list below; the field
 * rules mirror the file's schema in schemas/, so a draft that saves can be published.
 *
 * Edits are a draft in this browser (localStorage, never sent anywhere by themselves), saved as you go and shown
 * in the section as a preview. Publishing goes through the reviewed workflow in js/owner.js, like the TV
 * programming: the draft remembers the live file it started from (so the review can tell your changes from live
 * changes made elsewhere), and after a publish it keeps only this browser's unpublished work: anything the review
 * left on the live version, and anything edited in another tab while the review was open.
 * A change that cannot be stored is reported and never shown as saved; what you typed stays in the form. */
(function () {
  'use strict';
  const $ = s => document.querySelector(s);
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  const clone = v => (v === undefined ? undefined : JSON.parse(JSON.stringify(v)));
  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  const K = 'fitm.pages.v1';    // { [path]: { data, base, editedAt, publishedAt } }
  const SETTLE = 15 * 60e3;     // a fully published draft is shown for this long at most while the live site catches up

  /* ---------- field lists (rules mirror schemas/*.schema.json) ---------- */
  const HTTPS = /^https:\/\/[^\s"'<>]+$/;
  const SLUG = /^[a-z0-9-]{1,40}$/;
  const videoOk = v => !!(window.Tube && window.Tube.videoId && window.Tube.videoId(v));
  const FILES = [
    { path: 'data/photo.json', title: 'Photography', view: 'photo', module: () => window.Photo,
      intro: 'Gear, the numbers on the Stats tab, film recipes and the cookbook link. While a cookbook link is set, the Film Recipes tab shows the cookbook instead of the recipe cards.',
      fields: [
        { key: 'since', label: 'Shooting since (month)', type: 'month' },
        { key: 'images', label: 'Images taken', type: 'int', nullable: true },
        { key: 'recipesMade', label: 'Custom film recipes made', type: 'int', nullable: true },
        { key: 'cookbook', label: 'Cookbook link', type: 'url', hint: 'https only; empty to show the recipe cards' },
        { key: 'gear', label: 'Gear, oldest first', type: 'list', item: 'camera', max: 40, blank: () => ({ brand: '', body: '', status: 'current', note: '' }), title: g => [g.brand, g.body].filter(Boolean).join(' ') || 'New camera', fields: [
          { key: 'brand', label: 'Brand', type: 'text', max: 60 },
          { key: 'body', label: 'Body', type: 'text', max: 80, required: true },
          { key: 'status', label: 'Status', type: 'select', options: () => [['current', 'In the bag'], ['sold', 'Sold']] },
          { key: 'note', label: 'Note', type: 'text', max: 300 },
        ] },
        { key: 'recipes', label: 'Film recipes', type: 'list', item: 'recipe', max: 200, blank: () => ({ name: '', base: '', settings: {}, note: '' }), title: r => r.name || 'New recipe', fields: [
          { key: 'name', label: 'Name', type: 'text', max: 80, required: true },
          { key: 'base', label: 'Base film simulation', type: 'text', max: 80 },
          { key: 'settings', label: 'Settings', type: 'pairs', max: 80 },
          { key: 'note', label: 'Note', type: 'area', max: 1000 },
        ] },
      ] },
    { path: 'data/darkroom.json', title: 'Darkroom archive', view: 'darkroom', mount: '#darkroomEditor', module: () => window.Darkroom,
      intro: 'Only approved public work belongs here. Imported content stays private until the existing Publish review. Photo files are staged separately from metadata.',
      fields: [{ key: 'records', label: 'Archive records', type: 'list', item: 'record', max: 1000,
        blank: () => ({ id: crypto.randomUUID(), category: 'studies', collaborator: '', title: '', body: '', date: '', source: '', series: '', image: '' }),
        title: r => r.title || 'New record', fields: [
          { key:'id', label:'Record ID', type:'text', required:true, pattern:/^[a-z0-9-]{1,80}$/ },
          { key:'category', label:'Destination', type:'select', required:true, options:()=>[['gallery','Exhibitions'],['gear','Gear inventory'],['studies','Studies'],['learning','AI learning'],['recipes','Film simulations'],['field','Field notes'],['archive','Archives'],['experiments','Experiments']] },
          { key:'collaborator', label:'AI collaborator (optional)', type:'select', options:()=>[['meredith','Meredith'],['muse','Muse'],['midjourney','Midjourney']] },
          { key:'title', label:'Title / caption', type:'text', required:true, max:180 },
          { key:'body', label:'Notes / imported body', type:'area', max:40000, rows:7 },
          { key:'date', label:'Date (optional)', type:'date' },
          { key:'source', label:'Public source / attribution', type:'text', max:300 },
          { key:'series', label:'Collection / series', type:'text', max:100 }
        ] }],
      check: w => { const out={}; const seen=new Set(); (w.records||[]).forEach((r,i)=>{if(seen.has(r.id))out['records.'+i+'.id']='ID is already in use';seen.add(r.id);}); return out; }
    },
    { path: 'data/links.json', title: 'Support and social links', view: 'support', module: () => window.Support,
      intro: 'Substack, Ko-fi and Cash App on this page, the social icons (here and in the room), the YouTube channel link on On Air, and the videos On Air falls back to if its programming cannot load. The shop uses the Cash App link too.',
      fields: [
        { key: 'substack', label: 'Substack publication (subscribe box)', type: 'url', hint: 'https://NAME.substack.com' },
        { key: 'kofi', label: 'Ko-fi page', type: 'url', pattern: /^https:\/\/(www\.)?ko-fi\.com\/[A-Za-z0-9_]{2,40}\/?$/, patternMsg: 'A Ko-fi page looks like https://ko-fi.com/NAME' },
        { key: 'kofiGoal', label: 'Ko-fi goal', type: 'url', pattern: /^https:\/\/(www\.)?ko-fi\.com\/[A-Za-z0-9_]{2,40}\/goal(\?g=\d{1,9})?$/, patternMsg: 'A Ko-fi goal looks like https://ko-fi.com/NAME/goal?g=1' },
        { key: 'cashapp', label: 'Cash App', type: 'url', pattern: /^https:\/\/cash\.app\/\$[A-Za-z][A-Za-z0-9_]{0,19}\/?$/, patternMsg: 'A Cash App link looks like https://cash.app/$NAME' },
        { key: 'github', label: 'GitHub (social icon)', type: 'url' },
        { key: 'substackPage', label: 'Substack profile (social icon)', type: 'url' },
        { key: 'tumblr', label: 'Tumblr (social icon)', type: 'url' },
        { key: 'youtube', label: 'YouTube channel (social icon, On Air)', type: 'url', pattern: /^https:\/\/(www\.)?youtube\.com\/(@[\w.-]{2,60}|channel\/UC[\w-]{20,30}|c\/[\w.-]{2,60})\/?$/, patternMsg: 'A channel link looks like https://www.youtube.com/@NAME' },
        { key: 'youtubeVideos', label: 'On Air fallback videos', type: 'list', item: 'video', max: 12, blank: () => ({ url: '', title: '' }), title: v => v.title || v.url || 'New video',
          unpackItem: v => (typeof v === 'string' ? { url: v, title: '' } : v), packItem: v => (v.title ? { url: v.url, title: v.title } : v.url), fields: [
          { key: 'url', label: 'YouTube video link', type: 'url', required: true, check: v => (videoOk(v) ? '' : 'Not a YouTube video link') },
          { key: 'title', label: 'Title', type: 'text', max: 100 },
        ] },
      ] },
    { path: 'data/forum.json', title: 'Forum', view: 'forum', module: () => window.Forum,
      intro: 'Boards, pinned posts (announcements, policies, the Panic Room notice) and events. Post bodies use the same Markdown as journal entries.',
      fields: [
        { key: 'engine', type: 'group', fields: [{ key: 'note', label: 'Note shown where threads will go', type: 'area', max: 300 }] },
        { key: 'boards', label: 'Boards', type: 'list', item: 'board', max: 30, blank: () => ({ id: '', name: '', tag: '', blurb: '', access: 'open' }), title: b => b.name || 'New board', fields: [
          { key: 'name', label: 'Name', type: 'text', max: 60, required: true },
          { key: 'id', label: 'Id (lowercase, digits, dashes; posts refer to it)', type: 'text', required: true, pattern: SLUG, patternMsg: 'Lowercase letters, digits and dashes only', fromTitle: 'name' },
          { key: 'tag', label: 'Tag', type: 'text', max: 60 },
          { key: 'blurb', label: 'Blurb', type: 'area', max: 400 },
          { key: 'access', label: 'Who posts', type: 'select', options: () => [['open', 'Open board'], ['owner', 'Operator posts only'], ['gated', 'Behind a notice (first post is the notice)']] },
        ] },
        { key: 'posts', label: 'Pinned posts', type: 'list', item: 'post', max: 200, blank: () => ({ id: '', board: '', title: '', date: new Date().toISOString().slice(0, 10), pinned: true, body: '' }), title: p => p.title || 'New post', fields: [
          { key: 'title', label: 'Title', type: 'text', max: 140, required: true },
          { key: 'id', label: 'Id (lowercase, digits, dashes)', type: 'text', required: true, pattern: SLUG, patternMsg: 'Lowercase letters, digits and dashes only', fromTitle: 'title' },
          { key: 'board', label: 'Board', type: 'select', required: true, options: w => (w.boards || []).filter(b => b.id).map(b => [b.id, b.name || b.id]) },
          { key: 'date', label: 'Date', type: 'date' },
          { key: 'pinned', label: 'Pinned', type: 'bool' },
          { key: 'body', label: 'Body (Markdown)', type: 'area', max: 20000, rows: 8 },
        ] },
        { key: 'events', label: 'Events', type: 'list', item: 'event', max: 200, blank: () => ({ date: '', title: '', where: '', note: '' }), title: e => [e.date, e.title].filter(Boolean).join(' · ') || 'New event', fields: [
          { key: 'date', label: 'Date', type: 'date', required: true },
          { key: 'title', label: 'Title', type: 'text', max: 140, required: true },
          { key: 'where', label: 'Where', type: 'text', max: 140 },
          { key: 'note', label: 'Note (Markdown)', type: 'area', max: 2000 },
        ] },
      ],
      check: w => {
        const out = {}, ids = new Set((w.boards || []).map(b => b.id));
        const dup = (list, name) => { const seen = new Set(); (w[name] || []).forEach((x, i) => { if (x.id && seen.has(x.id)) out[`${name}.${i}.id`] = 'Another one already uses this id'; seen.add(x.id); }); };
        dup(w, 'boards'); dup(w, 'posts');
        (w.posts || []).forEach((p, i) => { if (p.board && !ids.has(p.board)) out[`posts.${i}.board`] = 'That board does not exist'; });
        return out;
      } },
    { path: 'data/secret.json', title: 'Hidden thank-you transmission', view: null,
      intro: 'The message found at the end of the hidden terminal game. It is public, only hard to find: never put anything private here.',
      fields: [
        { key: 'message', label: 'Message (Markdown)', type: 'area', max: 10000, rows: 10 },
        { key: 'signature', label: 'Signature', type: 'text', max: 200 },
      ] },
  ];
  const byPath = p => FILES.find(f => f.path === p);

  /* ---------- form model: the editable copy of a file ---------- */
  // Every object keeps its original keys (`_orig`), so fields the editor doesn't know about are published unchanged.
  function unpack(fields, obj) {
    const o = obj && typeof obj === 'object' ? obj : {};
    const w = { _orig: clone(o) };
    for (const f of fields) {
      const v = o[f.key];
      if (f.type === 'group') w[f.key] = unpack(f.fields, v);
      else if (f.type === 'list') w[f.key] = (Array.isArray(v) ? v : []).map(x => unpack(f.fields, f.unpackItem ? f.unpackItem(x) : x));
      else if (f.type === 'pairs') w[f.key] = v && typeof v === 'object' && !Array.isArray(v) ? Object.entries(v).map(([k, x]) => ({ k: String(k), v: String(x) })) : [];
      else if (f.type === 'int') w[f.key] = Number.isFinite(v) ? String(v) : '';
      else if (f.type === 'bool') w[f.key] = !!v;
      else w[f.key] = v == null ? '' : String(v);
    }
    return w;
  }
  function pack(fields, w, origOverride) {
    const out = clone(origOverride || w._orig) || {};
    for (const f of fields) {
      const v = w[f.key];
      if (f.type === 'group') out[f.key] = pack(f.fields, v);
      else if (f.type === 'list') out[f.key] = v.map(x => { const p = pack(f.fields, x); return f.packItem ? f.packItem(p) : p; });
      else if (f.type === 'pairs') out[f.key] = Object.fromEntries(v.filter(p => p.k.trim() || p.v.trim()).map(p => [p.k.trim(), p.v.trim()]));
      else if (f.type === 'int') out[f.key] = v.trim() === '' ? (f.nullable ? null : 0) : Number(v.trim());
      else if (f.type === 'bool') out[f.key] = !!v;
      else out[f.key] = f.type === 'area' ? v.replace(/\r\n/g, '\n') : v;   // kept as typed: untouched text must not count as a change
    }
    return out;
  }
  /** Field errors as { "gear.2.body": "message" }. */
  function validate(fields, w, prefix = '', out = {}) {
    for (const f of fields) {
      const p = prefix + f.key, v = w[f.key];
      if (f.type === 'group') { validate(f.fields, v, `${p}.`, out); continue; }
      if (f.type === 'list') {
        if (f.max && v.length > f.max) out[p] = `At most ${f.max}`;
        v.forEach((x, i) => validate(f.fields, x, `${p}.${i}.`, out));
        continue;
      }
      if (f.type === 'pairs') {
        v.forEach((x, i) => {
          if (!x.k.trim() && x.v.trim()) out[`${p}.${i}`] = 'Give the setting a name';
          else if (x.k.length > f.max || x.v.length > f.max) out[`${p}.${i}`] = `At most ${f.max} characters`;
        });
        const names = v.map(x => x.k.trim()).filter(Boolean);
        if (new Set(names).size !== names.length) out[p] = 'Two settings have the same name';
        continue;
      }
      if (f.type === 'bool' || f.type === 'select' && !f.required) { if (f.type === 'select' && v && !f.options(currentWork(f)).some(([k]) => k === v)) out[p] = 'Pick one of the options'; continue; }
      const s = String(v).trim();
      if (!s) { if (f.required) out[p] = 'Required'; continue; }
      if (f.type === 'select' && !f.options(currentWork(f)).some(([k]) => k === s)) out[p] = 'Pick one of the options';
      else if (f.type === 'int' && (!/^\d+$/.test(s) || Number(s) > 1e12)) out[p] = 'A whole number, 0 or more';
      else if (f.type === 'month' && !/^\d{4}-(0[1-9]|1[0-2])$/.test(s)) out[p] = 'A month, like 2025-03';
      else if (f.type === 'date' && !(/^\d{4}-\d{2}-\d{2}$/.test(s) && !isNaN(Date.parse(`${s}T00:00:00Z`)))) out[p] = 'A date, like 2027-01-31';
      else if (f.type !== 'area' && f.type !== 'text' && s !== String(v)) out[p] = 'Remove the spaces before or after it';
      else if (f.type === 'url' && !HTTPS.test(s)) out[p] = 'An https:// link';
      else if (f.pattern && !f.pattern.test(s)) out[p] = f.patternMsg || 'Not in the expected form';
      else if (f.max && s.length > f.max) out[p] = `At most ${f.max} characters (now ${s.length})`;
      else if (f.check && f.check(s)) out[p] = f.check(s);
    }
    return out;
  }
  let checking = null;   // the whole form being checked, for fields whose options depend on it (a post's board)
  const currentWork = () => checking || {};
  function errorsOf(file, w) {
    checking = w;
    try { return { ...validate(file.fields, w), ...(file.check ? file.check(w) : {}) }; } finally { checking = null; }
  }
  const getAt = (o, path) => path.split('.').reduce((x, k) => (x == null ? x : x[k]), o);
  function setAt(o, path, v) { const ks = path.split('.'), last = ks.pop(); ks.reduce((x, k) => x[k], o)[last] = v; }

  /* ---------- drafts ---------- */
  const readAll = () => { try { const d = JSON.parse(localStorage.getItem(K) || '{}'); return d && typeof d === 'object' && !Array.isArray(d) ? d : {}; } catch (e) { return {}; } };
  function writeAll(all) { try { localStorage.setItem(K, JSON.stringify(all)); return true; } catch (e) { return false; } }
  function putDraft(path, d) { const all = readAll(); if (d) all[path] = d; else delete all[path]; return writeAll(all); }
  /** The exact stored draft of a file, as text ("null" for none): what an editor saw when it loaded or last wrote it. */
  const recordOf = path => JSON.stringify(readAll()[path] || null);
  const CONFLICT = 'Not saved: this draft was changed elsewhere (another tab, the advanced editor, a discard or a publish) since this form loaded it. What you typed is still here. Choose: use the newer draft, or replace it with this form.';
  /** Write a form's draft only if the stored draft is still the one the form last saw (`st.snap`), unless `force`
   *  (the owner chose to replace newer work). Returns true, false (storage full) or 'conflict'. */
  function writeDraft(path, d, force) {
    const st = state[path];
    if (!force && st && recordOf(path) !== st.snap) return 'conflict';
    if (!putDraft(path, d)) return false;
    if (st) st.snap = recordOf(path);
    return true;
  }
  /** Show another editor's draft in this form, unless something typed here is not saved yet: then keep it and ask. */
  function follow(path) {
    const file = byPath(path), st = state[path];
    if (!st || !st.live || recordOf(path) === st.snap) return;
    if (st.dirty) { st.conflict = true; status(path, CONFLICT, false); renderHead(path); return; }
    const d = readAll()[path];
    st.work = unpack(file.fields, d && d.data ? d.data : st.live);
    st.snap = recordOf(path); st.conflict = false;
    render(path); previewFor(path);
  }

  const state = {};   // path → { live, liveFailed, work, showLive, status, ok }
  const owner = () => !!(window.Owner && window.Owner.isOn());
  let ctx = null;

  function previewFor(path) {
    const file = byPath(path), st = state[path], m = file.module && file.module();
    if (!m || !m.preview) return;
    const d = readAll()[path];
    m.preview(owner() && d && !st.showLive ? clone(d.data) : null);
  }

  /** The form changed: check it, and save it as the draft if it is valid. */
  function commitWork(path, force) {
    const file = byPath(path), st = state[path];
    const errs = errorsOf(file, st.work);
    showErrors(path, errs);
    if (Object.keys(errs).length) { st.dirty = true; status(path, st.conflict ? CONFLICT :  `Not saved yet: fix the ${Object.keys(errs).length === 1 ? 'highlighted field' : `${Object.keys(errs).length} highlighted fields`}. The last saved draft is unchanged.`, false); return false; }
    const data = pack(file.fields, st.work);
    const old = readAll()[path];
    const next = same(data, st.live) ? null : { data, base: old && old.base !== undefined ? old.base : clone(st.live), editedAt: new Date().toISOString() };
    const w = writeDraft(path, next, force);
    if (w === 'conflict') { st.dirty = true; st.conflict = true; status(path, CONFLICT, false); renderHead(path); return false; }
    if (!w) { st.dirty = true; status(path, 'NOT saved: browser storage is full. What you typed is still in the form. Free up space or download a JSON backup, then change any field to save again.', false); return false; }
    st.dirty = false; st.conflict = false;
    status(path, next ? 'Saved in this browser as a draft. The section shows it as a preview; press ⇪ Publish to send it to the live site.' : 'Matches the live site: there is no draft.', true);
    renderHead(path); previewFor(path);
    return true;
  }

  /* ---------- rendering ---------- */
  const fid = (path, p) => `pe-${FILES.indexOf(byPath(path))}-${p.replace(/\./g, '-')}`;
  function control(path, f, p, v, w) {
    const id = fid(path, p), err = `<span class="pe-err" data-pe-err="${esc(p)}" role="alert"></span>`;
    const lab = `<label for="${id}">${esc(f.label)}${f.required ? ' <span class="muted">(required)</span>' : ''}</label>`;
    const hint = f.hint ? `<span class="muted small">${esc(f.hint)}</span>` : '';
    if (f.type === 'bool') return `<div class="pe-field pe-bool"><label><input type="checkbox" id="${id}" data-pe-f="${esc(p)}"${v ? ' checked' : ''}> ${esc(f.label)}</label>${err}</div>`;
    if (f.type === 'select') {
      const opts = f.options(w);
      return `<div class="pe-field">${lab}<select id="${id}" data-pe-f="${esc(p)}">${!f.required || !opts.some(([k]) => k === v) ? `<option value=""${v ? '' : ' selected'}>${f.required ? 'Choose…' : '—'}</option>` : ''}${opts.map(([k, l]) => `<option value="${esc(k)}"${k === v ? ' selected' : ''}>${esc(l)}</option>`).join('')}</select>${err}</div>`;
    }
    if (f.type === 'area') return `<div class="pe-field">${lab}<textarea id="${id}" data-pe-f="${esc(p)}" rows="${f.rows || 3}">${esc(v)}</textarea>${hint}${err}</div>`;
    if (f.type === 'pairs') {
      return `<fieldset class="pe-field pe-pairs"><legend>${esc(f.label)}</legend>${v.map((x, i) => `<div class="row pe-pair">
          <label class="sr-only" for="${id}-${i}-k">Setting ${i + 1} name</label><input type="text" id="${id}-${i}-k" data-pe-f="${esc(`${p}.${i}.k`)}" value="${esc(x.k)}" placeholder="Setting">
          <label class="sr-only" for="${id}-${i}-v">Setting ${i + 1} value</label><input type="text" id="${id}-${i}-v" data-pe-f="${esc(`${p}.${i}.v`)}" value="${esc(x.v)}" placeholder="Value">
          <button class="btn small" type="button" data-pe="remove-pair" data-pe-list="${esc(p)}" data-i="${i}" aria-label="Remove setting ${i + 1}">✕</button>
          <span class="pe-err" data-pe-err="${esc(`${p}.${i}`)}" role="alert"></span></div>`).join('')}
        <button class="btn small" type="button" data-pe="add-pair" data-pe-list="${esc(p)}">+ Add setting</button>${err}</fieldset>`;
    }
    const type = { url: 'url', date: 'date' }[f.type] || 'text';   // whole numbers and months are text (number keypad, YYYY-MM hint), so a typo like 20,000 can be explained
    return `<div class="pe-field">${lab}<input type="${type}" id="${id}" data-pe-f="${esc(p)}" value="${esc(v)}"${f.max ? ` maxlength="${f.max + 50}"` : ''}${f.type === 'int' ? ' inputmode="numeric"' : ''}${f.type === 'month' ? ' placeholder="YYYY-MM"' : ''}>${hint}${err}</div>`;
  }
  function fieldsHtml(path, fields, w, prefix, root) {
    return fields.map(f => {
      const p = prefix + f.key, v = w[f.key];
      if (f.type === 'group') return fieldsHtml(path, f.fields, v, `${p}.`, root);
      if (f.type !== 'list') return control(path, f, p, v, root);
      return `<fieldset class="pe-list"><legend>${esc(f.label)} (${v.length})</legend><ol>${v.map((x, i) => `<li class="pe-item">
          <details${x._open ? ' open' : ''} data-pe-item="${esc(`${p}.${i}`)}"><summary>${esc(f.title(x))}</summary>
            ${fieldsHtml(path, f.fields, x, `${p}.${i}.`, root)}
            <div class="row">
              <button class="btn small" type="button" data-pe="up" data-pe-list="${esc(p)}" data-i="${i}"${i ? '' : ' disabled'} aria-label="Move ${esc(f.item)} ${i + 1} up">▲</button>
              <button class="btn small" type="button" data-pe="down" data-pe-list="${esc(p)}" data-i="${i}"${i < v.length - 1 ? '' : ' disabled'} aria-label="Move ${esc(f.item)} ${i + 1} down">▼</button>
              <button class="btn small" type="button" data-pe="remove" data-pe-list="${esc(p)}" data-i="${i}">Remove this ${esc(f.item)}</button>
            </div></details></li>`).join('')}</ol>
        <button class="btn small" type="button" data-pe="add" data-pe-list="${esc(p)}"${f.max && v.length >= f.max ? ' disabled' : ''}>+ Add ${esc(f.item)}</button>
        <span class="pe-err" data-pe-err="${esc(p)}" role="alert"></span></fieldset>`;
    }).join('');
  }
  const box = path => document.querySelector(`[data-pe-file="${path}"]`);
  function renderHead(path) {
    const b = box(path), st = state[path], d = readAll()[path];
    const head = b && b.querySelector('.pe-head');
    if (!head) return;
    head.innerHTML = `${d ? `<p class="tube-preview" role="note">${byPath(path).view ? (st.showLive ? 'Showing the live version in this section. Your draft is kept.' : 'PREVIEW: this section shows your draft, not published') : 'Draft saved in this browser, not published'}</p>` : ''}
      <div class="row">${d ? `${byPath(path).view ? `<button class="btn small" type="button" data-pe="toggle-live" aria-pressed="${st.showLive}">${st.showLive ? 'Show my draft in the section' : 'Show the live version in the section'}</button>` : ''}
        <button class="btn small" type="button" data-pe="discard">Discard draft</button>` : ''}</div>
      ${st.conflict ? `<div class="row pe-conflict" role="group" aria-label="The draft changed elsewhere"><button class="btn small" type="button" data-pe="take-newer">Use the newer draft (drop what is typed here)</button>
        <button class="btn small" type="button" data-pe="keep-mine">Replace it with this form</button></div>` : ''}`;
  }
  function render(path) {
    const b = box(path), file = byPath(path), st = state[path];
    if (!b) return;
    if (!owner()) { b.innerHTML = ''; return; }
    if (st.liveFailed) { b.innerHTML = `<h3>${esc(file.title)} (owner)</h3><p class="empty" role="status">The live ${esc(path.replace('data/', ''))} could not be loaded, so this editor is off: edits must start from the live version. Reload the page to try again.</p>`; return; }
    if (!st.work) { b.innerHTML = `<h3>${esc(file.title)} (owner)</h3><p class="muted">Loading the live version…</p>`; return; }
    b.innerHTML = `<h3>${esc(file.title)} (owner)</h3><p class="hint">${esc(file.intro)}</p><div class="pe-head"></div>
      <form class="pe-form" novalidate>${fieldsHtml(path, file.fields, st.work, '', st.work)}</form>
      <p class="pe-status${st.ok === false ? ' bad' : ''}" role="status">${esc(st.status || '')}</p>`;
    renderHead(path);
  }
  function status(path, msg, ok) {
    const st = state[path]; st.status = msg; st.ok = ok;
    const el = box(path) && box(path).querySelector('.pe-status');
    if (el) { el.textContent = msg; el.classList.toggle('bad', ok === false); }
  }
  function showErrors(path, errs) {
    const b = box(path);
    if (!b) return;
    b.querySelectorAll('[data-pe-err]').forEach(el => { el.textContent = errs[el.dataset.peErr] || ''; });
    b.querySelectorAll('[data-pe-f]').forEach(el => { const bad = !!errs[el.dataset.peF]; el.classList.toggle('pe-bad', bad); el.setAttribute('aria-invalid', String(bad)); });
    // Open the list items that hold an error, so it can be seen.
    Object.keys(errs).forEach(k => b.querySelectorAll('details[data-pe-item]').forEach(d => { if (k.startsWith(`${d.dataset.peItem}.`)) d.open = true; }));
  }
  function rememberOpen(path) {
    const b = box(path), st = state[path];
    if (b) b.querySelectorAll('details[data-pe-item]').forEach(d => { const x = getAt(st.work, d.dataset.peItem); if (x) Object.defineProperty(x, '_open', { value: d.open, enumerable: false, configurable: true, writable: true }); });
  }

  /* ---------- events ---------- */
  function onInput(ev) {
    const el = ev.target.closest('[data-pe-f]'), b = ev.target.closest('[data-pe-file]');
    if (!el || !b) return;
    const path = b.dataset.peFile, st = state[path], p = el.dataset.peF;
    setAt(st.work, p, el.type === 'checkbox' ? el.checked : el.value);
    // An empty id follows the name or title it belongs to.
    const field = fieldAt(byPath(path).fields, p);
    if (field && ev.type === 'change') {
      const parent = getAt(st.work, p.split('.').slice(0, -1).join('.'));
      const idField = parentFields(byPath(path).fields, p).find(f => f.fromTitle === field.key);
      if (idField && parent && !parent[idField.key]) { parent[idField.key] = slugOf(parent[field.key]); rememberOpen(path); render(path); }
    }
    if (ev.type === 'change') commitWork(path);
  }
  const slugOf = s => String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40);
  function parentFields(fields, p) {
    const ks = p.split('.'); ks.pop();
    let fs = fields;
    for (const k of ks) { if (/^\d+$/.test(k)) continue; const f = fs.find(x => x.key === k); if (!f) return []; fs = f.fields || []; }
    return fs;
  }
  const fieldAt = (fields, p) => parentFields(fields, p).find(f => f.key === p.split('.').pop());
  function listField(fields, p) { return parentFields(fields, `${p}.x`).length ? fieldAt(fields, p) : null; }

  function onClick(ev) {
    const btn = ev.target.closest('[data-pe]'), b = ev.target.closest('[data-pe-file]');
    if (!btn || !b) return;
    const path = b.dataset.peFile, st = state[path], file = byPath(path), i = +btn.dataset.i, lp = btn.dataset.peList;
    const list = lp ? getAt(st.work, lp) : null, lf = lp ? listField(file.fields, lp) : null;
    rememberOpen(path);
    switch (btn.dataset.pe) {
      case 'add': {
        const x = unpack(lf.fields, lf.blank());
        Object.defineProperty(x, '_open', { value: true, enumerable: false, configurable: true, writable: true });
        list.push(x); render(path);
        const first = box(path).querySelector(`[data-pe-f^="${lp}.${list.length - 1}."]`);
        if (first) first.focus();
        commitWork(path);
        return;
      }
      case 'remove':
        if (!confirm(`Remove "${lf.title(list[i])}"? It goes when you publish; until then Discard draft brings it back.`)) return;
        list.splice(i, 1); break;
      case 'up': case 'down': { const to = btn.dataset.pe === 'up' ? i - 1 : i + 1; if (to >= 0 && to < list.length) [list[i], list[to]] = [list[to], list[i]]; break; }
      case 'add-pair': list.push({ k: '', v: '' }); break;
      case 'remove-pair': list.splice(i, 1); break;
      case 'toggle-live': st.showLive = !st.showLive; renderHead(path); previewFor(path); return;
      case 'discard': {
        const newer = recordOf(path) !== st.snap;
        if (!confirm(newer ? 'This draft was changed elsewhere since this form loaded it, so it holds newer work than you see here. Throw that away too? The live version stays as it is.' : 'Throw away the draft for this section? The live version stays as it is.')) return;
        if (!writeDraft(path, null, true)) { status(path, 'Could not change browser storage, so the draft is still there.', false); return; }
        st.dirty = false; st.conflict = false;
        st.work = unpack(file.fields, st.live); st.showLive = false; render(path); previewFor(path);
        status(path, 'Draft discarded. The form shows the live version.', true);
        return;
      }
      case 'take-newer': {
        const d = readAll()[path];
        st.dirty = false; st.conflict = false;
        st.work = unpack(file.fields, d && d.data ? d.data : st.live); st.snap = recordOf(path);
        render(path); previewFor(path);
        status(path, d ? 'The form shows the newer draft. What was typed here was dropped.' : 'There is no draft any more: the form shows the live version.', true);
        return;
      }
      case 'keep-mine': commitWork(path, true); return;
      default: return;
    }
    render(path);
    commitWork(path);
  }

  /* ---------- loading ---------- */
  async function loadLive(file) {
    const st = state[file.path];
    try {
      const d = file.path === 'data/links.json' ? await window.SiteData.fetchJson(file.path) : await fetch(file.path, { cache: 'no-cache' }).then(r => { if (!r.ok) throw new Error(`HTTP ${r.status}`); return r.json(); });
      st.live = clone(d);
    } catch (e) { st.liveFailed = true; render(file.path); return; }
    const all = readAll(), d = all[file.path];
    // A draft that matches the live file is done; so is a fully published one once the live site has had time to catch up.
    if (d && (same(d.data, st.live) || (d.publishedAt && Date.now() - Date.parse(d.publishedAt) > SETTLE))) { delete all[file.path]; writeAll(all); }
    const kept = readAll()[file.path];
    st.work = unpack(file.fields, kept ? kept.data : st.live);
    st.snap = recordOf(file.path); st.dirty = false; st.conflict = false;
    render(file.path); previewFor(file.path);
  }

  /* ---------- checks for owner.js (the review, the advanced editor) ---------- */
  /** "Pinned posts › Hello lobby › Board" for the dot path "posts.14.board". */
  function labelOf(fields, w, p) {
    const out = [];
    let fs = fields, o = w;
    const ks = p.split('.');
    for (let i = 0; i < ks.length; i++) {
      const f = (fs || []).find(x => x.key === ks[i]);
      if (!f) { out.push(ks[i]); break; }
      if (f.label) out.push(f.label);
      if (f.type === 'list' && i + 1 < ks.length) {
        const item = o && o[f.key] && o[f.key][+ks[i + 1]];
        out.push(item ? `"${f.title ? f.title(item) : ks[i + 1]}"` : `#${+ks[i + 1] + 1}`);
        fs = f.fields; o = item; i++;
      } else if (f.type === 'group') { fs = f.fields; o = o && o[f.key]; }
      else break;
    }
    return out.join(' › ');
  }
  /** The editor's field and file rules applied to a whole file (a merged one, or one typed as JSON): a list of
   *  readable problems, empty when it passes. Paths these editors do not cover give null. */
  function check(path, obj) {
    const file = byPath(path);
    if (!file) return null;
    if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return ['The file must be one JSON object'];
    const w = unpack(file.fields, obj);
    const errs = errorsOf(file, w);
    return Object.entries(errs).map(([p, m]) => {
      const v = getAt(w, p);
      return `${labelOf(file.fields, w, p)}: ${m}${typeof v === 'string' && v && m === 'That board does not exist' ? ` ("${v}")` : ''}`;
    });
  }
  /** The advanced editor saves a whole file as this section's draft, starting from `base` (the live version it
   *  loaded). The caller has already checked it. Returns false if browser storage is full. */
  function adopt(path, obj, base) {
    const file = byPath(path), st = state[path];
    if (!file) return false;
    const next = same(obj, base) ? null : { data: clone(obj), base: clone(base), editedAt: new Date().toISOString() };
    if (!putDraft(path, next)) return false;
    // The section's form follows, unless something typed there is not saved: it keeps that and asks (see follow()).
    if (st && st.live) follow(path);
    return true;
  }
  const covers = path => !!byPath(path);
  /** The unpublished draft of a section file ({ data, base }), or null. */
  const draftOf = path => { const d = byPath(path) && readAll()[path]; return d && d.data && !d.publishedAt ? { data: clone(d.data), base: clone(d.base) } : null; };
  const titleOf = path => (byPath(path) ? byPath(path).title : path);

  /* ---------- publishing ---------- */
  /** Merge the draft with what was committed, key by key (and item by item in lists of things with ids). A value
   *  changed since it was submitted for review is kept as it is now; one that went live, or that this browser never
   *  changed, is taken from the commit; anything else (a conflict left on the live version) is kept. */
  function reconcile(base, committed, now, submitted) {
    const isObj = v => v && typeof v === 'object' && !Array.isArray(v);
    const keyed = (...vs) => vs.every(v => v === undefined || (Array.isArray(v) && v.every(x => isObj(x) && typeof x.id === 'string' && x.id) && new Set(v.map(x => x.id)).size === v.length));
    const pick = (b, c, n, s) => (!same(n, s) ? n : (same(n, c) || same(n, b) ? c : n));
    if (keyed(base, committed, now, submitted) && Array.isArray(now) && Array.isArray(committed)) {
      const m = v => new Map((v || []).map(x => [x.id, x]));
      const B = m(base), C = m(committed), N = m(now), S = m(submitted);
      const out = [];
      for (const [id, c] of C) {
        const n = N.get(id), s = S.get(id), b = B.get(id);
        if (!same(n, s)) { if (n) out.push(n); continue; }   // changed (or removed) during the review
        if (!n) { if (!b) out.push(c); continue; }           // new on the live site: take it
        out.push(pick(b, c, n, s));
      }
      for (const [id, n] of N) if (!C.has(id) && (!same(n, S.get(id)) || !(B.has(id) && same(n, B.get(id))))) out.push(n);
      if (!same([...N.keys()], [...S.keys()])) { const at = new Map([...N.keys()].map((k, i) => [k, i])); out.sort((x, y) => (at.has(x.id) ? at.get(x.id) : N.size) - (at.has(y.id) ? at.get(y.id) : N.size)); }
      return out;
    }
    if (isObj(now) && isObj(committed)) {
      const out = {};
      for (const k of new Set([...Object.keys(committed), ...Object.keys(now)])) {
        const v = reconcile(isObj(base) ? base[k] : undefined, committed[k], now[k], isObj(submitted) ? submitted[k] : undefined);
        if (v !== undefined) out[k] = v;
      }
      return out;
    }
    return pick(base, committed, now, submitted);
  }
  /** For Owner.publish: one entry per section with a draft. */
  function exportForPublish() {
    const all = readAll();
    return FILES.filter(f => all[f.path] && all[f.path].data && !all[f.path].publishedAt).map(f => {
      const d = all[f.path], submitted = clone(d.data), startedFrom = clone(d.base);
      const prepared = f.path === 'data/darkroom.json' ? window.Darkroom.preparePublish(submitted) : { json: submitted, images: {} };
      const done = ({ committed, base: next } = {}) => {
        const live = committed && typeof committed === 'object' ? committed : prepared.json;
        const st = state[f.path];
        if (st) st.live = clone(live);
        const now = readAll()[f.path];   // read again: another tab may have edited the draft while the review was open
        let after = null;
        if (now) {
          const normalize = v => f.path === 'data/darkroom.json' ? window.Darkroom.normalizePublished(v, live) : v;
          const data = reconcile(startedFrom, live, normalize(now.data), normalize(submitted));
          after = same(data, live) ? { data: clone(live), base: clone(live), editedAt: now.editedAt, publishedAt: new Date().toISOString() }
            : { data, base: next && typeof next === 'object' ? clone(next) : clone(live), editedAt: now.editedAt };
        }
        const saved = putDraft(f.path, after);
        if (st && saved) follow(f.path);   // what is typed in this tab's form and not saved yet is kept
        else if (st) { st.work = unpack(f.fields, after ? after.data : live); render(f.path); previewFor(f.path); }
        return saved ? '' : `This browser could not update its ${f.title} draft (storage is full): what is left of it is in the form in this tab only. Free up space, then change any field to save it.`;
      };
      done.reconciles = true;
      return { path: f.path, json: prepared.json, images: prepared.images, base: startedFrom && typeof startedFrom === 'object' ? startedFrom : null, done };
    });
  }

  function init(context) {
    ctx = context || null;
    // Editors go at the end of their section; the hidden transmission's goes in the owner panel (its room is hidden).
    for (const f of FILES) {
      state[f.path] = { live: null, liveFailed: false, work: null, showLive: false, status: '', ok: null, snap: 'null', dirty: false, conflict: false };
      const el = document.createElement('section');
      el.className = 'panel owner-only page-edit';
      el.dataset.peFile = f.path;
      el.setAttribute('aria-label', `${f.title}: owner editor`);
      if (f.mount) $(f.mount).appendChild(el);
      else if (f.view) $(`#view-${f.view}`).appendChild(el);
      else $('#ownerPanel').insertBefore(el, $('#ownerPanel .owner-details:last-of-type'));
      el.addEventListener('change', onInput);
      el.addEventListener('click', onClick);
      el.addEventListener('submit', ev => ev.preventDefault());
    }
    if (!owner()) return Promise.resolve();
    window.addEventListener('storage', ev => {
      if (ev.key !== K) return;
      for (const f of FILES) follow(f.path);
    });
    return Promise.all(FILES.map(loadLive));
  }
  window.PageEdit = { init, exportForPublish, check, adopt, covers, titleOf, draftOf, recordOf, reconcile, _test: { reconcile, FILES } };
})();

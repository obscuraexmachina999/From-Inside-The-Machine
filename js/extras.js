/*
 * Extras: Stats (datasets + charts), Glossary, and Genealogy (technique family tree).
 *
 * Stored in localStorage under its own key. Published files in data/ are merged in on
 * every page load, so data pushed to the repository (for example by Claude) shows up
 * automatically:
 *   data/stats.json      { "datasets": [...] }
 *   data/glossary.json   { "glossary": [...] }
 *   data/genealogy.json  { "lineage":  [...] }
 * A published item is refreshed from its file until you edit it here; after that your
 * copy wins. Deleting a published item hides it for good on this browser.
 */
(function () {
  'use strict';

  const KEY = 'fitm.extras.v1';
  const PUBLISHED = { datasets: 'data/stats.json', glossary: 'data/glossary.json', lineage: 'data/genealogy.json' };
  const FAMILIES = ['Foundations', 'Reasoning', 'Decomposition & planning', 'Agents & tools',
    'Self-improvement', 'Knowledge & retrieval', 'Automatic optimization', 'Learned & soft prompts'];
  const CHART_TYPES = window.Charts.TYPES.map(t => t[0]);

  let ctx = null;  // set by init(): { getEntries, toast, esc, safeUrl, markdown, download, logImport }
  let db = null;  // loaded below, once the helpers it uses are defined
  let editingDataset = null, editingTerm = null, editingNode = null;
  let selectedNode = null;

  /* ---------- storage ---------- */
  function load() {
    const empty = { datasets: [], glossary: [], lineage: [], deleted: [], prefs: { builtinCharts: {}, hiddenFamilies: [] } };
    try {
      const d = JSON.parse(localStorage.getItem(KEY) || 'null');
      if (!d) return empty;
      return {
        datasets: (d.datasets || []).map(normDataset).filter(Boolean),
        glossary: (d.glossary || []).map(normTerm).filter(Boolean),
        lineage: (d.lineage || []).map(normNode).filter(Boolean),
        deleted: Array.isArray(d.deleted) ? d.deleted : [],
        prefs: { ...empty.prefs, ...(d.prefs || {}) },
      };
    } catch (e) { console.error(e); return empty; }
  }
  function save() {
    try { localStorage.setItem(KEY, JSON.stringify(db)); }
    catch (e) { ctx && ctx.toast('Could not save: browser storage is full.'); }
  }

  const $ = s => document.querySelector(s);
  const $$ = s => Array.from(document.querySelectorAll(s));
  const slug = s => String(s || '').toLowerCase().normalize('NFKD').replace(/[^\w\s-]/g, '').trim().replace(/[\s_]+/g, '-').slice(0, 60) || 'item';
  const list = v => Array.isArray(v) ? v.map(String).map(s => s.trim()).filter(Boolean) : String(v || '').split(/[,;|]/).map(s => s.trim()).filter(Boolean);
  const now = () => new Date().toISOString();

  function uniqueId(base, pool) {
    let id = slug(base), n = 2;
    while (pool.some(x => x.id === id)) id = `${slug(base)}-${n++}`;
    return id;
  }

  /* ---------- normalisers ---------- */
  function cellValue(v) {
    if (typeof v === 'number') return v;
    const s = String(v ?? '').trim();
    const n = window.Charts.num(s);
    return n !== null && /^[-+$€£]?[\d,.\s]+%?$/.test(s) ? n : s;
  }

  function parseTable(text) {
    const t = String(text || '').replace(/^\uFEFF/, '').trim();
    if (!t) return { columns: [], rows: [] };
    const first = t.split(/\r?\n/)[0];
    let rows;
    if (first.includes('\t')) rows = t.split(/\r?\n/).filter(l => l.trim()).map(l => l.split('\t'));
    else rows = window.Importers.parseCsvRows(t);
    const columns = (rows.shift() || []).map(c => c.trim());
    return { columns, rows: rows.map(r => r.map((c, i) => i === 0 ? String(c).trim() : cellValue(c))) };
  }

  function toCsv(ds) {
    const cell = v => { const s = String(v ?? ''); return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
    return [ds.columns, ...ds.rows].map(r => r.map(cell).join(',')).join('\n');
  }

  function normDataset(d) {
    if (!d || typeof d !== 'object') return null;
    let columns = Array.isArray(d.columns) ? d.columns.map(String) : [];
    let rows = Array.isArray(d.rows) ? d.rows : [];
    if (typeof d.data === 'string') ({ columns, rows } = parseTable(d.data));
    if (rows.length && !Array.isArray(rows[0]) && typeof rows[0] === 'object') {
      // rows given as objects: [{ Week: 'W1', Hours: 3 }]
      if (!columns.length) columns = Object.keys(rows[0]);
      rows = rows.map(o => columns.map(c => o[c]));
    }
    rows = rows.filter(Array.isArray).map(r => r.map((c, i) => i === 0 ? String(c ?? '') : cellValue(c)));
    return {
      id: String(d.id || slug(d.title)),
      title: String(d.title || 'Untitled dataset'),
      description: String(d.description || ''),
      chart: CHART_TYPES.includes(d.chart) ? d.chart : 'bar',
      unit: String(d.unit || ''),
      columns, rows,
      origin: d.origin === 'published' ? 'published' : 'local',
      updatedAt: d.updatedAt || now(),
    };
  }

  function normTerm(t) {
    if (!t || !t.term) return null;
    return {
      id: String(t.id || slug(t.term)),
      term: String(t.term),
      definition: String(t.definition || ''),
      category: String(t.category || 'General'),
      aliases: list(t.aliases),
      related: list(t.related),
      example: String(t.example || ''),
      url: String(t.url || ''),
      origin: t.origin === 'published' ? 'published' : 'local',
    };
  }

  function normNode(n) {
    if (!n || !n.name) return null;
    const year = parseInt(n.year, 10);
    return {
      id: String(n.id || slug(n.name)),
      name: String(n.name),
      year: isFinite(year) ? year : new Date().getFullYear(),
      family: String(n.family || 'Foundations'),
      parents: list(n.parents),
      authors: String(n.authors || ''),
      paper: String(n.paper || ''),
      url: String(n.url || ''),
      summary: String(n.summary || ''),
      practice: !!n.practice,
      origin: n.origin === 'published' ? 'published' : 'local',
    };
  }

  const NORM = { datasets: normDataset, glossary: normTerm, lineage: normNode };
  db = load();

  /** Merge items of one kind. Published items only replace other published items. */
  function merge(kind, items, origin) {
    let added = 0, updated = 0;
    for (const raw of items || []) {
      const item = NORM[kind]({ ...raw, origin });
      if (!item) continue;
      if (origin === 'published' && db.deleted.includes(`${kind}:${item.id}`)) continue;
      const i = db[kind].findIndex(x => x.id === item.id);
      if (i < 0) { db[kind].push(item); added++; }
      else if (origin !== 'published' || db[kind][i].origin === 'published') {
        if (JSON.stringify(db[kind][i]) !== JSON.stringify(item)) { db[kind][i] = item; updated++; }
      }
    }
    return { added, updated };
  }

  /** Accepts any object with datasets / glossary / lineage arrays (aliases allowed). */
  function importData(obj, origin = 'local') {
    if (!obj || typeof obj !== 'object') return null;
    const pick = (...keys) => keys.map(k => obj[k]).find(Array.isArray);
    const parts = {
      datasets: pick('datasets', 'stats'),
      glossary: pick('glossary', 'terms'),
      lineage: pick('lineage', 'genealogy', 'techniques'),
    };
    const fl = window.FieldLog && obj.fieldlog ? window.FieldLog.importData(obj, origin) : null;
    if (!parts.datasets && !parts.glossary && !parts.lineage) return fl;
    const res = { added: fl ? fl.added : 0, updated: fl ? fl.updated : 0, kinds: fl ? [...fl.kinds] : [] };
    for (const k in parts) {
      if (!parts[k]) continue;
      const r = merge(k, parts[k], origin);
      res.added += r.added; res.updated += r.updated;
      res.kinds.push(`${k} +${r.added}${r.updated ? ` (${r.updated} updated)` : ''}`);
    }
    save();
    return res;
  }

  function exportData() {
    const strip = x => { const { origin, ...rest } = x; return rest; };
    return { datasets: db.datasets.map(strip), glossary: db.glossary.map(strip), lineage: db.lineage.map(strip), ...(window.FieldLog ? window.FieldLog.exportData() : {}) };
  }

  async function loadPublished() {
    if (location.protocol === 'file:') return;
    let changed = false;
    await Promise.all(Object.entries(PUBLISHED).map(async ([kind, url]) => {
      try {
        const res = await fetch(url, { cache: 'no-cache' });
        if (!res.ok) return;
        const data = await res.json();
        const r = merge(kind, data[kind] || data[{ datasets: 'stats', glossary: 'terms', lineage: 'genealogy' }[kind]] || (Array.isArray(data) ? data : []), 'published');
        if (r.added || r.updated) changed = true;
      } catch (e) { console.warn('Could not load', url, e); }
    }));
    if (changed) { save(); rerender(); }
  }

  function clearAll() {
    db = { datasets: [], glossary: [], lineage: [], deleted: [], prefs: db.prefs };
    save();
    if (window.FieldLog) window.FieldLog.clearAll();
  }

  let currentView = null;
  function rerender() { if (currentView) render(currentView); }

  function render(view) {
    currentView = view;
    if (view === 'stats') renderStats();
    else if (view === 'glossary') renderGlossary();
    else if (view === 'genealogy') renderGenealogy();
  }

  function counts() {
    return { stats: db.datasets.length, glossary: db.glossary.length, genealogy: db.lineage.length };
  }

  /* =====================================================================
   * STATS
   * ===================================================================== */
  function monthKey(d) { return d.slice(0, 7); }
  function lastMonths(n) {
    const out = [], d = new Date();
    d.setDate(1);
    for (let i = n - 1; i >= 0; i--) {
      const x = new Date(d.getFullYear(), d.getMonth() - i, 1);
      out.push(`${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}`);
    }
    return out;
  }

  function builtinDatasets() {
    const entries = ctx.getEntries();
    const out = [];
    const months = lastMonths(12);
    const types = [['log', 'Progress log'], ['prompt', 'Prompts'], ['reference', 'References'], ['conversation', 'Conversations']];
    if (entries.length) {
      out.push({
        id: 'b-month', title: 'Journal entries per month', description: 'Last 12 months, by entry type', chart: 'stacked',
        columns: ['Month', ...types.map(t => t[1])],
        rows: months.map(m => [m, ...types.map(([t]) => entries.filter(e => e.type === t && monthKey(e.date) === m).length)]),
      });
      const models = {};
      entries.forEach(e => { if (e.type !== 'music' && e.type !== 'writing' && e.model.trim()) models[e.model.trim()] = (models[e.model.trim()] || 0) + 1; });
      const mrows = Object.entries(models).sort((a, b) => b[1] - a[1]);
      if (mrows.length) out.push({ id: 'b-models', title: 'Entries by model or tool', chart: 'hbar', columns: ['Model', 'Entries'], rows: mrows.slice(0, 12) });
      const rated = entries.filter(e => e.rating);
      if (rated.length) {
        out.push({ id: 'b-ratings', title: 'Rating distribution', description: `${rated.length} rated entries`, chart: 'bar', columns: ['Rating', 'Entries'], rows: [1, 2, 3, 4, 5].map(r => [`${r} star${r > 1 ? 's' : ''}`, rated.filter(e => e.rating === r).length]) });
        const byMonth = {};
        rated.forEach(e => { const m = monthKey(e.date); (byMonth[m] = byMonth[m] || []).push(e.rating); });
        const am = Object.keys(byMonth).sort();
        if (am.length > 1) out.push({ id: 'b-avg', title: 'Average rating by month', chart: 'line', unit: '', columns: ['Month', 'Average rating'], rows: am.map(m => [m, +(byMonth[m].reduce((a, b) => a + b, 0) / byMonth[m].length).toFixed(2)]) });
      }
      const tags = {};
      entries.forEach(e => e.tags.forEach(t => { tags[t] = (tags[t] || 0) + 1; }));
      const trows = Object.entries(tags).sort((a, b) => b[1] - a[1]).slice(0, 12);
      if (trows.length) out.push({ id: 'b-tags', title: 'Top tags', chart: 'hbar', columns: ['Tag', 'Entries'], rows: trows });
    }
    if (db.glossary.length) {
      const cats = {};
      db.glossary.forEach(t => { cats[t.category] = (cats[t.category] || 0) + 1; });
      out.push({ id: 'b-gloss', title: 'Glossary terms by category', chart: 'hbar', columns: ['Category', 'Terms'], rows: Object.entries(cats).sort((a, b) => b[1] - a[1]) });
    }
    if (db.lineage.length) {
      const fams = familyOrder();
      const years = [...new Set(db.lineage.map(n => n.year))].sort();
      const span = [];
      for (let y = years[0]; y <= years[years.length - 1]; y++) span.push(y);
      out.push({
        id: 'b-lineage', title: 'Techniques introduced per year', description: 'From the genealogy, by family', chart: 'stacked',
        columns: ['Year', ...fams], rows: span.map(y => [String(y), ...fams.map(f => db.lineage.filter(n => n.year === y && n.family === f).length)]),
      });
    }
    return out.map(d => ({ ...d, chart: db.prefs.builtinCharts[d.id] || d.chart, builtin: true }));
  }

  function chartCard(ds) {
    const card = document.createElement('article');
    card.className = 'chart-card';
    card.dataset.id = ds.id;
    const header = document.createElement('header');
    const left = document.createElement('div');
    const h3 = document.createElement('h3');
    h3.textContent = ds.title;
    if (ds.builtin || ds.origin === 'published') {
      const b = document.createElement('span');
      b.className = 'badge';
      b.textContent = ds.builtin ? 'live' : 'published';
      b.title = ds.builtin ? 'Calculated from your journal' : 'From data/stats.json: refreshes on each load until you edit it';
      h3.appendChild(b);
    }
    left.appendChild(h3);
    if (ds.description) { const p = document.createElement('p'); p.className = 'desc'; p.textContent = ds.description; left.appendChild(p); }
    const controls = document.createElement('div');
    controls.className = 'controls';
    const sel = document.createElement('select');
    sel.setAttribute('aria-label', 'Chart type');
    window.Charts.TYPES.forEach(([v, l]) => { const o = document.createElement('option'); o.value = v; o.textContent = l; sel.appendChild(o); });
    sel.value = ds.chart;
    const tableBtn = btn('Table', 'small');
    const csvBtn = btn('CSV', 'small');
    csvBtn.title = 'Download this data as CSV';
    controls.append(sel, tableBtn, csvBtn);
    let editBtn;
    if (!ds.builtin) { editBtn = btn('Edit', 'small'); controls.appendChild(editBtn); }
    else { const copy = btn('Copy to my datasets', 'small'); controls.appendChild(copy); copy.addEventListener('click', () => duplicateBuiltin(ds)); }
    header.append(left, controls);
    const body = document.createElement('div');
    body.className = 'chart-body';
    card.append(header, body);

    let showTable = false;
    const draw = () => showTable ? window.Charts.table(body, ds) : window.Charts.render(body, ds, sel.value);
    card._draw = draw;
    sel.addEventListener('change', () => {
      if (ds.builtin) { db.prefs.builtinCharts[ds.id] = sel.value; }
      else { const d = db.datasets.find(x => x.id === ds.id); d.chart = sel.value; ds.chart = sel.value; }
      save();
      showTable = false; tableBtn.textContent = 'Table';
      draw();
    });
    tableBtn.addEventListener('click', () => { showTable = !showTable; tableBtn.textContent = showTable ? 'Chart' : 'Table'; draw(); });
    csvBtn.addEventListener('click', () => ctx.download(`${slug(ds.title)}.csv`, toCsv(ds), 'text/csv'));
    if (editBtn) editBtn.addEventListener('click', () => openDatasetEditor(ds.id));

    if (!ds.builtin && ds.columns.length) {
      const qa = document.createElement('form');
      qa.className = 'quick-add';
      const inputs = ds.columns.map((c, i) => {
        const inp = document.createElement('input');
        inp.placeholder = c || `Column ${i + 1}`;
        inp.setAttribute('aria-label', `New ${c}`);
        if (i > 0) inp.inputMode = 'decimal';
        qa.appendChild(inp);
        return inp;
      });
      const add = btn('Add row', 'small');
      add.type = 'submit';
      qa.appendChild(add);
      qa.addEventListener('submit', ev => {
        ev.preventDefault();
        if (!inputs[0].value.trim()) { inputs[0].focus(); return; }
        const d = db.datasets.find(x => x.id === ds.id);
        d.rows.push(inputs.map((inp, i) => i === 0 ? inp.value.trim() : cellValue(inp.value)));
        d.origin = 'local';
        d.updatedAt = now();
        save();
        ds.rows = d.rows;
        inputs.forEach(i => { i.value = ''; });
        inputs[0].focus();
        draw();
        ctx.toast('Row added');
      });
      card.appendChild(qa);
    }
    return card;
  }

  function btn(label, extra) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'btn' + (extra ? ' ' + extra : '');
    b.textContent = label;
    return b;
  }

  function renderStats() {
    const grid = $('#datasetGrid');
    grid.replaceChildren();
    if (!db.datasets.length) {
      const e = document.createElement('div');
      e.className = 'empty';
      e.textContent = 'No datasets yet. Create one, import a CSV, or have Claude add one to data/stats.json.';
      grid.appendChild(e);
    }
    const cards = [];
    db.datasets.forEach(ds => { const c = chartCard(ds); grid.appendChild(c); cards.push(c); });
    const show = $('#showBuiltin').checked;
    const bgrid = $('#builtinGrid');
    bgrid.replaceChildren();
    $('#builtinHead').style.display = show ? '' : 'none';
    bgrid.style.display = show ? '' : 'none';
    if (show) {
      const b = builtinDatasets();
      if (!b.length) { const e = document.createElement('div'); e.className = 'empty'; e.textContent = 'Journal stats appear once you add entries.'; bgrid.appendChild(e); }
      b.forEach(ds => { const c = chartCard(ds); bgrid.appendChild(c); cards.push(c); });
    }
    // draw after the cards are in the DOM so they can measure their width
    requestAnimationFrame(() => cards.forEach(c => c._draw()));
    if (window.FieldLog) window.FieldLog.render();
  }

  function duplicateBuiltin(ds) {
    const copy = normDataset({ ...ds, id: uniqueId(ds.title, db.datasets), title: `${ds.title} (snapshot ${new Date().toISOString().slice(0, 10)})`, origin: 'local' });
    db.datasets.push(copy);
    save();
    renderStats();
    ctx.toast('Copied to your datasets');
  }

  function openDatasetEditor(id) {
    const f = $('#datasetForm');
    f.reset();
    editingDataset = id || null;
    const ds = id ? db.datasets.find(x => x.id === id) : null;
    $('#datasetEditorTitle').textContent = ds ? 'Edit dataset' : 'New dataset';
    f.title.value = ds ? ds.title : '';
    f.description.value = ds ? ds.description : '';
    f.unit.value = ds ? ds.unit : '';
    f.chart.value = ds ? ds.chart : 'bar';
    f.data.value = ds ? toCsv(ds) : '';
    $('#deleteDatasetBtn').style.display = ds ? '' : 'none';
    $('#datasetEditor').showModal();
    previewDataset();
  }

  function previewDataset() {
    const f = $('#datasetForm');
    const { columns, rows } = parseTable(f.data.value);
    window.Charts.render($('#datasetPreview'), { columns, rows, unit: f.unit.value }, f.chart.value);
  }

  function saveDataset() {
    const f = $('#datasetForm');
    const { columns, rows } = parseTable(f.data.value);
    const fields = { title: f.title.value.trim(), description: f.description.value.trim(), unit: f.unit.value.trim(), chart: f.chart.value, columns, rows, origin: 'local', updatedAt: now() };
    if (editingDataset) {
      const i = db.datasets.findIndex(x => x.id === editingDataset);
      db.datasets[i] = normDataset({ ...db.datasets[i], ...fields });
    } else {
      db.datasets.push(normDataset({ ...fields, id: uniqueId(fields.title, db.datasets) }));
    }
    save();
    renderStats();
    ctx.toast('Dataset saved');
  }

  async function importDatasetFiles(files) {
    for (const file of files) {
      try {
        const text = await window.Importers.readText(file, { extensions: ['csv', 'tsv', 'json', 'txt'] });
        let r;
        if (/\.json$/i.test(file.name) || /^\s*[\[{]/.test(text)) {
          const data = JSON.parse(text);
          r = importData(Array.isArray(data) ? { datasets: data } : (data.columns ? { datasets: [data] } : data));
          if (!r) throw new Error('no "datasets" found in this JSON');
        } else {
          const { columns, rows } = parseTable(text);
          if (columns.length < 2 || !rows.length) throw new Error('needs a header row, a label column and at least one number column');
          const title = file.name.replace(/\.(csv|tsv|txt)$/i, '');
          const dateLike = rows.every(r => /^\d{4}([-/]\d{1,2})?([-/]\d{1,2})?$|^\d{4}-W\d{1,2}$/.test(String(r[0])));
          db.datasets.push(normDataset({ id: uniqueId(title, db.datasets), title, columns, rows, chart: dateLike ? 'line' : 'bar' }));
          save();
          r = { added: 1, updated: 0 };
        }
        ctx.logImport(`${file.name}: ${r.added} dataset(s) added${r.updated ? `, ${r.updated} updated` : ''}`);
        ctx.toast(`${file.name}: imported`);
      } catch (err) {
        ctx.logImport(`${file.name}: ${err.message}`, false);
        ctx.toast(`Could not import ${file.name}: ${err.message}`);
      }
    }
    renderStats();
  }

  /* =====================================================================
   * GLOSSARY
   * ===================================================================== */
  function findTerm(name) {
    const n = String(name).trim().toLowerCase();
    return db.glossary.find(t => t.term.toLowerCase() === n || t.aliases.some(a => a.toLowerCase() === n) || t.id === slug(name));
  }

  function renderGlossary() {
    const q = $('#glossSearch').value.trim().toLowerCase();
    const cat = $('#glossCategory').value;
    const cats = [...new Set(db.glossary.map(t => t.category))].sort();
    const csel = $('#glossCategory');
    csel.replaceChildren(new Option('All categories', ''), ...cats.map(c => new Option(c, c)));
    csel.value = cats.includes(cat) ? cat : '';
    $('#categoryList').replaceChildren(...cats.map(c => new Option(c)));

    let terms = db.glossary.slice().sort((a, b) => a.term.localeCompare(b.term, undefined, { sensitivity: 'base' }));
    if (csel.value) terms = terms.filter(t => t.category === csel.value);
    if (q) terms = terms.filter(t => [t.term, t.aliases.join(' '), t.definition, t.example].join(' ').toLowerCase().includes(q));

    const letterOf = t => { const c = t.term.trim()[0].toUpperCase(); return /[A-Z]/.test(c) ? c : '#'; };
    const groups = {};
    terms.forEach(t => (groups[letterOf(t)] = groups[letterOf(t)] || []).push(t));

    const az = $('#glossAZ');
    az.replaceChildren();
    ['#', ...'ABCDEFGHIJKLMNOPQRSTUVWXYZ'].forEach(L => {
      if (L === '#' && !groups['#']) return;
      const b = document.createElement('button');
      b.type = 'button'; b.textContent = L; b.disabled = !groups[L];
      b.addEventListener('click', () => { const h = document.getElementById(`gloss-${L === '#' ? 'num' : L}`); if (h) h.scrollIntoView({ behavior: 'smooth', block: 'start' }); });
      az.appendChild(b);
    });

    const body = $('#glossBody');
    body.replaceChildren();
    if (!terms.length) {
      const e = document.createElement('div');
      e.className = 'empty';
      e.textContent = db.glossary.length ? 'No terms match.' : 'No terms yet. Add one, or publish data/glossary.json.';
      body.appendChild(e);
      return;
    }
    Object.keys(groups).sort((a, b) => a === '#' ? -1 : b === '#' ? 1 : a.localeCompare(b)).forEach(L => {
      const h = document.createElement('h3');
      h.className = 'gloss-letter';
      h.id = `gloss-${L === '#' ? 'num' : L}`;
      h.textContent = L;
      const grid = document.createElement('div');
      grid.className = 'gloss-list';
      groups[L].forEach(t => grid.appendChild(termCard(t)));
      body.append(h, grid);
    });
  }

  function termCard(t) {
    const el = document.createElement('article');
    el.className = 'term';
    el.id = `term-${t.id}`;
    const edit = btn('Edit', 'small edit');
    edit.addEventListener('click', () => openTermEditor(t.id));
    const h = document.createElement('h3');
    const name = document.createElement('span'); name.textContent = t.term;
    const cat = document.createElement('span'); cat.className = 'cat'; cat.textContent = t.category;
    h.append(name, cat);
    el.append(edit, h);
    if (t.aliases.length) { const p = document.createElement('p'); p.className = 'aka'; p.textContent = 'Also: ' + t.aliases.join(', '); el.appendChild(p); }
    const def = document.createElement('div');
    def.innerHTML = ctx.markdown(t.definition); // markdown() escapes all input
    el.appendChild(def);
    if (t.example) { const ex = document.createElement('div'); ex.className = 'example'; ex.textContent = t.example; el.appendChild(ex); }
    const node = db.lineage.find(n => n.name.toLowerCase() === t.term.toLowerCase() || n.id === t.id);
    if (t.related.length || t.url || node) {
      const rel = document.createElement('div');
      rel.className = 'rel';
      if (t.related.length) {
        rel.append('Related: ');
        t.related.forEach(r => {
          const target = findTerm(r);
          if (target) {
            const a = document.createElement('a');
            a.href = '#glossary'; a.textContent = target.term;
            a.addEventListener('click', ev => { ev.preventDefault(); jumpToTerm(target.id); });
            rel.appendChild(a);
          } else { const s = document.createElement('span'); s.textContent = r + '  '; rel.appendChild(s); }
        });
      }
      if (node) {
        const a = document.createElement('a');
        a.href = '#genealogy'; a.textContent = 'See in genealogy →';
        a.addEventListener('click', ev => { ev.preventDefault(); selectedNode = node.id; ctx.show('genealogy'); });
        rel.appendChild(a);
      }
      const url = t.url && ctx.safeUrl(t.url);
      if (url) { const a = document.createElement('a'); a.href = url; a.target = '_blank'; a.rel = 'noopener noreferrer'; a.textContent = 'Source ↗'; rel.appendChild(a); }
      el.appendChild(rel);
    }
    return el;
  }

  function jumpToTerm(id) {
    let el = document.getElementById(`term-${id}`);
    if (!el) { $('#glossSearch').value = ''; $('#glossCategory').value = ''; renderGlossary(); el = document.getElementById(`term-${id}`); }
    if (!el) return;
    el.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'center' });
    el.classList.add('flash');
    setTimeout(() => el.classList.remove('flash'), 1600);
  }

  function openTermEditor(id) {
    const f = $('#termForm');
    f.reset();
    editingTerm = id || null;
    const t = id ? db.glossary.find(x => x.id === id) : null;
    $('#termEditorTitle').textContent = t ? 'Edit term' : 'New term';
    if (t) {
      f.term.value = t.term; f.category.value = t.category; f.aliases.value = t.aliases.join(', ');
      f.definition.value = t.definition; f.example.value = t.example; f.related.value = t.related.join(', '); f.url.value = t.url;
    }
    $('#deleteTermBtn').style.display = t ? '' : 'none';
    $('#termEditor').showModal();
  }

  function saveTerm() {
    const f = $('#termForm');
    const fields = { term: f.term.value.trim(), category: f.category.value.trim() || 'General', aliases: f.aliases.value, definition: f.definition.value.trim(), example: f.example.value, related: f.related.value, url: f.url.value.trim(), origin: 'local' };
    if (editingTerm) {
      const i = db.glossary.findIndex(x => x.id === editingTerm);
      db.glossary[i] = normTerm({ ...db.glossary[i], ...fields });
    } else {
      db.glossary.push(normTerm({ ...fields, id: uniqueId(fields.term, db.glossary) }));
    }
    save();
    renderGlossary();
    ctx.toast('Term saved');
  }

  /* =====================================================================
   * GENEALOGY
   * ===================================================================== */
  function familyOrder() {
    const extra = [...new Set(db.lineage.map(n => n.family))].filter(f => !FAMILIES.includes(f)).sort();
    return [...FAMILIES.filter(f => db.lineage.some(n => n.family === f)), ...extra];
  }
  /** Color follows the family, not its position on screen: fixed slot per known family. */
  function familySlot(f) {
    const i = FAMILIES.indexOf(f);
    if (i >= 0) return i;
    const extra = [...new Set(db.lineage.map(n => n.family))].filter(x => !FAMILIES.includes(x)).sort();
    const j = extra.indexOf(f);
    return j >= 0 && FAMILIES.length + j < 8 ? FAMILIES.length + j : -1; // past 8: neutral
  }
  const familyColor = f => { const s = familySlot(f); return s >= 0 ? `var(--series-${s + 1})` : 'var(--muted)'; };

  function relatives(id) {
    const up = new Set(), down = new Set();
    const byId = Object.fromEntries(db.lineage.map(n => [n.id, n]));
    const walkUp = i => (byId[i] ? byId[i].parents : []).forEach(p => { if (!up.has(p)) { up.add(p); walkUp(p); } });
    const walkDown = i => db.lineage.filter(n => n.parents.includes(i)).forEach(c => { if (!down.has(c.id)) { down.add(c.id); walkDown(c.id); } });
    walkUp(id); walkDown(id);
    return { up, down };
  }

  function renderGenealogy() {
    const hidden = new Set(db.prefs.hiddenFamilies || []);
    const fams = familyOrder();
    const legend = $('#lineageLegend');
    legend.replaceChildren();
    fams.forEach(f => {
      const li = document.createElement('li');
      if (hidden.has(f)) li.classList.add('off');
      li.tabIndex = 0;
      li.setAttribute('role', 'button');
      li.setAttribute('aria-pressed', String(!hidden.has(f)));
      const k = document.createElement('span'); k.className = 'viz-key'; k.style.background = familyColor(f);
      const s = document.createElement('span'); s.textContent = `${f} (${db.lineage.filter(n => n.family === f).length})`;
      li.append(k, s);
      const toggle = () => {
        const h = new Set(db.prefs.hiddenFamilies || []);
        h.has(f) ? h.delete(f) : h.add(f);
        db.prefs.hiddenFamilies = [...h];
        save();
        renderGenealogy();
      };
      li.addEventListener('click', toggle);
      li.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); toggle(); } });
      legend.appendChild(li);
    });
    $('#familyList').replaceChildren(...[...new Set([...FAMILIES, ...fams])].map(f => new Option(f)));

    const canvas = $('#lineageCanvas');
    canvas.replaceChildren();
    const nodes = db.lineage.filter(n => !hidden.has(n.family));
    if (!db.lineage.length) {
      const e = document.createElement('div'); e.className = 'empty'; e.style.margin = '1rem';
      e.textContent = 'No techniques yet. Add one, or publish data/genealogy.json.';
      canvas.appendChild(e);
      renderDetail();
      return;
    }
    if ($('#lineageMode').value === 'table') { lineageTable(canvas, nodes); renderDetail(); return; }

    const NW = 176, NH = 42, COLW = 196, GAP = 8, PADX = 24, TOP = 34, LANE_LABEL = 18, LANE_PAD = 10;
    const years = nodes.map(n => n.year);
    const minY = Math.min(...years), maxY = Math.max(...years);
    const pos = {};
    let y = TOP;
    const lanes = [];
    fams.filter(f => !hidden.has(f)).forEach(f => {
      const inLane = nodes.filter(n => n.family === f).sort((a, b) => a.year - b.year || a.name.localeCompare(b.name));
      if (!inLane.length) return;
      const stacks = {};
      inLane.forEach(n => { const i = (stacks[n.year] = (stacks[n.year] || 0) + 1) - 1; pos[n.id] = { x: PADX + (n.year - minY) * COLW, y: y + LANE_LABEL + LANE_PAD + i * (NH + GAP) }; });
      const depth = Math.max(...Object.values(stacks));
      const h = LANE_LABEL + LANE_PAD * 2 + depth * (NH + GAP) - GAP;
      lanes.push({ f, y, h });
      y += h + 6;
    });
    const width = PADX * 2 + (maxY - minY) * COLW + NW;
    const height = y + 4;
    const S = (tag, attrs, parent) => { const e = document.createElementNS('http://www.w3.org/2000/svg', tag); for (const k in attrs) e.setAttribute(k, attrs[k]); if (parent) parent.appendChild(e); return e; };
    const root = S('svg', { width, height, viewBox: `0 0 ${width} ${height}`, class: 'lineage-svg', role: 'img', 'aria-label': 'Family tree of prompt engineering techniques' });
    lanes.forEach((l, i) => {
      if (i % 2 === 0) S('rect', { x: 0, y: l.y, width, height: l.h, class: 'lane-bg' }, root);
      const t = S('text', { x: 8, y: l.y + 14, class: 'lane-name' }, root); t.textContent = l.f;
    });
    for (let yr = minY; yr <= maxY; yr++) {
      const x = PADX + (yr - minY) * COLW;
      S('line', { x1: x, x2: x, y1: TOP - 6, y2: height, class: 'yr-line' }, root);
      const t = S('text', { x: x + 2, y: 18, class: 'yr' }, root); t.textContent = yr;
    }
    const edgesG = S('g', {}, root), nodesG = S('g', {}, root);
    const edges = [];
    nodes.forEach(n => n.parents.forEach(pid => {
      const a = pos[pid], b = pos[n.id];
      if (!a || !b) return;
      let d;
      if (b.x > a.x) {
        const x1 = a.x + NW, y1 = a.y + NH / 2, x2 = b.x, y2 = b.y + NH / 2, mx = (x1 + x2) / 2;
        d = `M${x1},${y1} C${mx},${y1} ${mx},${y2} ${x2},${y2}`;
      } else { // same year: drop from the parent's side to the child's side
        const x1 = a.x + 12, y1 = a.y + (b.y > a.y ? NH : 0), x2 = b.x + 12, y2 = b.y + (b.y > a.y ? 0 : NH);
        d = `M${x1},${y1} C${x1 - 24},${(y1 + y2) / 2} ${x2 - 24},${(y1 + y2) / 2} ${x2},${y2}`;
      }
      edges.push({ from: pid, to: n.id, el: S('path', { d, class: 'edge' }, edgesG) });
    }));
    const nodeEls = {};
    nodes.forEach(n => {
      const p = pos[n.id];
      const g = S('g', { class: 'node', tabindex: 0, transform: `translate(${p.x},${p.y})`, role: 'button', 'aria-label': `${n.name}, ${n.year}, ${n.family}` }, nodesG);
      S('rect', { width: NW, height: NH, rx: 6, class: 'box' }, g);
      const bar = S('rect', { width: 4, height: NH - 8, x: 4, y: 4, rx: 2 }, g);
      bar.style.fill = familyColor(n.family);
      const t1 = S('text', { x: 14, y: 17, 'font-weight': 600 }, g);
      t1.textContent = n.name.length > 25 ? n.name.slice(0, 24) + '…' : n.name;
      const sub = `${n.year}${n.authors ? ' · ' + n.authors : ''}`;
      const t2 = S('text', { x: 14, y: 33, class: 'practice' }, g);
      t2.textContent = sub.length > 30 ? sub.slice(0, 29) + '…' : sub;
      const title = S('title', {}, g); title.textContent = n.name;
      g.addEventListener('click', () => select(n.id));
      g.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); select(n.id); } });
      nodeEls[n.id] = g;
    });
    canvas.appendChild(root);

    function select(id) {
      selectedNode = selectedNode === id ? null : id;
      highlight();
      renderDetail();
    }
    function highlight() {
      const id = selectedNode && nodeEls[selectedNode] ? selectedNode : null;
      const { up, down } = id ? relatives(id) : { up: new Set(), down: new Set() };
      const family = new Set([id, ...up, ...down]);
      Object.entries(nodeEls).forEach(([nid, el]) => {
        el.classList.toggle('sel', nid === id);
        el.classList.toggle('dim', !!id && !family.has(nid));
      });
      edges.forEach(e => {
        const on = id && family.has(e.from) && family.has(e.to) && ((up.has(e.from) || e.from === id) && (up.has(e.to) || e.to === id) || (down.has(e.to) && (down.has(e.from) || e.from === id)));
        e.el.classList.toggle('hot', !!on);
        e.el.classList.toggle('dim', !!id && !on);
      });
    }
    highlight();
    renderDetail();
    if (selectedNode && pos[selectedNode]) {
      const p = pos[selectedNode];
      canvas.scrollTo({ left: Math.max(0, p.x - canvas.clientWidth / 2 + NW / 2), top: Math.max(0, p.y - canvas.clientHeight / 2), behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
    }
  }

  function lineageTable(canvas, nodes) {
    const byId = Object.fromEntries(db.lineage.map(n => [n.id, n]));
    const wrap = document.createElement('div');
    wrap.className = 'viz-table-wrap';
    wrap.style.maxHeight = 'none';
    const table = document.createElement('table');
    table.className = 'viz-table';
    const hr = table.createTHead().insertRow();
    ['Year', 'Technique', 'Family', 'Builds on', 'Source'].forEach(h => { const th = document.createElement('th'); th.textContent = h; hr.appendChild(th); });
    const tb = table.createTBody();
    nodes.slice().sort((a, b) => a.year - b.year || a.name.localeCompare(b.name)).forEach(n => {
      const r = tb.insertRow();
      r.insertCell().textContent = n.year;
      const c = r.insertCell();
      const a = document.createElement('a'); a.href = '#genealogy'; a.textContent = n.name;
      a.addEventListener('click', ev => { ev.preventDefault(); selectedNode = n.id; renderDetail(); });
      c.appendChild(a);
      const fc = r.insertCell();
      const k = document.createElement('span'); k.className = 'viz-key box'; k.style.background = familyColor(n.family); k.style.marginRight = '.4rem';
      fc.append(k, n.family);
      r.insertCell().textContent = n.parents.map(p => byId[p] ? byId[p].name : p).join(', ');
      r.insertCell().textContent = [n.authors, n.paper].filter(Boolean).join(': ');
    });
    wrap.appendChild(table);
    canvas.appendChild(wrap);
  }

  function renderDetail() {
    const box = $('#lineageDetail');
    box.replaceChildren();
    const n = db.lineage.find(x => x.id === selectedNode);
    if (!n) { const p = document.createElement('p'); p.className = 'muted'; p.textContent = 'Select a technique to see its story, paper and lineage.'; box.appendChild(p); return; }
    const byId = Object.fromEntries(db.lineage.map(x => [x.id, x]));
    const h = document.createElement('h3'); h.textContent = n.name;
    const meta = document.createElement('div'); meta.className = 'meta';
    const k = document.createElement('span'); k.className = 'viz-key box'; k.style.background = familyColor(n.family);
    meta.append(k, `${n.family} · ${n.year}`);
    box.append(h, meta);
    if (n.authors || n.paper) {
      const p = document.createElement('p');
      const url = n.url && ctx.safeUrl(n.url);
      if (n.authors) p.append(n.authors + (n.paper ? ', ' : ''));
      if (n.paper) {
        if (url) { const a = document.createElement('a'); a.href = url; a.target = '_blank'; a.rel = 'noopener noreferrer'; a.textContent = `“${n.paper}” ↗`; p.appendChild(a); }
        else { const em = document.createElement('em'); em.textContent = `“${n.paper}”`; p.appendChild(em); }
      }
      box.appendChild(p);
    }
    if (n.summary) { const d = document.createElement('div'); d.innerHTML = ctx.markdown(n.summary); box.appendChild(d); }
    const linkList = (label, ids) => {
      if (!ids.length) return;
      const s = document.createElement('strong'); s.textContent = label;
      const ul = document.createElement('ul');
      ids.forEach(id => {
        const li = document.createElement('li');
        if (byId[id]) {
          const a = document.createElement('a'); a.className = 'jump'; a.href = '#genealogy'; a.textContent = `${byId[id].name} (${byId[id].year})`;
          a.addEventListener('click', ev => { ev.preventDefault(); selectedNode = id; renderGenealogy(); });
          li.appendChild(a);
        } else li.textContent = id;
        ul.appendChild(li);
      });
      box.append(s, ul);
    };
    linkList('Builds on', n.parents);
    linkList('Led to', db.lineage.filter(x => x.parents.includes(n.id)).map(x => x.id));
    const term = findTerm(n.name);
    const row = document.createElement('div'); row.className = 'row'; row.style.marginTop = '.8rem';
    const e = btn('Edit', 'small'); e.addEventListener('click', () => openNodeEditor(n.id));
    row.appendChild(e);
    if (term) { const g = btn('Glossary entry', 'small'); g.addEventListener('click', () => { ctx.show('glossary'); setTimeout(() => jumpToTerm(term.id), 50); }); row.appendChild(g); }
    box.appendChild(row);
  }

  function openNodeEditor(id) {
    const f = $('#nodeForm');
    f.reset();
    editingNode = id || null;
    const n = id ? db.lineage.find(x => x.id === id) : null;
    $('#nodeEditorTitle').textContent = n ? 'Edit technique' : 'Add technique';
    f.name.value = n ? n.name : '';
    f.year.value = n ? n.year : new Date().getFullYear();
    f.family.value = n ? n.family : '';
    f.authors.value = n ? n.authors : '';
    f.paper.value = n ? n.paper : '';
    f.url.value = n ? n.url : '';
    f.summary.value = n ? n.summary : '';
    const exclude = n ? new Set([n.id, ...relatives(n.id).down]) : new Set(); // no cycles
    const opts = db.lineage.filter(x => !exclude.has(x.id)).sort((a, b) => a.year - b.year || a.name.localeCompare(b.name));
    f.parents.replaceChildren(...opts.map(x => { const o = new Option(`${x.year} · ${x.name}`, x.id); o.selected = !!n && n.parents.includes(x.id); return o; }));
    $('#deleteNodeBtn').style.display = n ? '' : 'none';
    $('#nodeEditor').showModal();
  }

  function saveNode() {
    const f = $('#nodeForm');
    const fields = {
      name: f.name.value.trim(), year: f.year.value, family: f.family.value.trim(), authors: f.authors.value.trim(),
      paper: f.paper.value.trim(), url: f.url.value.trim(), summary: f.summary.value,
      parents: Array.from(f.parents.selectedOptions).map(o => o.value), origin: 'local',
    };
    if (editingNode) {
      const i = db.lineage.findIndex(x => x.id === editingNode);
      db.lineage[i] = normNode({ ...db.lineage[i], ...fields });
      selectedNode = editingNode;
    } else {
      const node = normNode({ ...fields, id: uniqueId(fields.name, db.lineage) });
      db.lineage.push(node);
      selectedNode = node.id;
    }
    save();
    renderGenealogy();
    ctx.toast('Technique saved');
  }

  /* ---------- delete helpers ---------- */
  function remove(kind, id) {
    db[kind] = db[kind].filter(x => x.id !== id);
    if (!db.deleted.includes(`${kind}:${id}`)) db.deleted.push(`${kind}:${id}`);
    if (kind === 'lineage') db.lineage.forEach(n => { n.parents = n.parents.filter(p => p !== id); });
    save();
  }

  /* ---------- wiring ---------- */
  function bind() {
    // stats
    const typeSel = $('#datasetChartType');
    window.Charts.TYPES.forEach(([v, l]) => typeSel.appendChild(new Option(l, v)));
    $('#newDatasetBtn').addEventListener('click', () => openDatasetEditor(null));
    $('#importDatasetBtn').addEventListener('click', () => $('#datasetFile').click());
    $('#datasetFile').addEventListener('change', ev => { importDatasetFiles(Array.from(ev.target.files)); ev.target.value = ''; });
    $('#showBuiltin').addEventListener('change', renderStats);
    $('#copySchemaBtn').addEventListener('click', async () => {
      try { await navigator.clipboard.writeText($('#datasetSchema').textContent); ctx.toast('Format copied'); } catch (_) { ctx.toast('Copy failed'); }
    });
    let t;
    const f = $('#datasetForm');
    ['data', 'chart', 'unit'].forEach(n => f[n].addEventListener('input', () => { clearTimeout(t); t = setTimeout(previewDataset, 200); }));
    f.addEventListener('submit', ev => { if (ev.submitter && ev.submitter.value === 'save') saveDataset(); });
    $('#deleteDatasetBtn').addEventListener('click', () => {
      if (!editingDataset || !confirm('Delete this dataset?')) return;
      remove('datasets', editingDataset);
      $('#datasetEditor').close();
      renderStats();
      ctx.toast('Dataset deleted');
    });

    // glossary
    $('#newTermBtn').addEventListener('click', () => openTermEditor(null));
    $('#glossSearch').addEventListener('input', renderGlossary);
    $('#glossCategory').addEventListener('change', renderGlossary);
    $('#termForm').addEventListener('submit', ev => { if (ev.submitter && ev.submitter.value === 'save') saveTerm(); });
    $('#deleteTermBtn').addEventListener('click', () => {
      if (!editingTerm || !confirm('Delete this term?')) return;
      remove('glossary', editingTerm);
      $('#termEditor').close();
      renderGlossary();
    });

    // genealogy
    $('#newNodeBtn').addEventListener('click', () => openNodeEditor(null));
    $('#lineageMode').addEventListener('change', renderGenealogy);
    $('#nodeForm').addEventListener('submit', ev => { if (ev.submitter && ev.submitter.value === 'save') saveNode(); });
    $('#deleteNodeBtn').addEventListener('click', () => {
      if (!editingNode || !confirm('Delete this technique? Links from its descendants are removed too.')) return;
      remove('lineage', editingNode);
      selectedNode = null;
      $('#nodeEditor').close();
      renderGenealogy();
    });

    let rt;
    window.addEventListener('resize', () => { clearTimeout(rt); rt = setTimeout(() => { if (currentView === 'stats' && $('#view-stats').classList.contains('active')) renderStats(); }, 200); });
  }

  function init(context) {
    ctx = context;
    bind();
    return Promise.all([loadPublished(), window.FieldLog ? window.FieldLog.init(context) : null]);
  }

  window.Extras = { init, render, importData, exportData, loadPublished, clearAll, counts, parseTable };
})();

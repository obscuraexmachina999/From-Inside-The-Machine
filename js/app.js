/* A Millennial AI User's Room — prompt engineering journal.
 * All data is stored in this browser's localStorage. Nothing is sent anywhere
 * except when you explicitly fetch a URL on the Import page. */
(function () {
  'use strict';

  const STORE_KEY = 'fitm.journal.v1';
  const PUBLISHED_URL = 'data/journal.json';
  const { parse, toDate, splitTags, TYPES } = window.Importers;
  const EXTRA_VIEWS = ['stats', 'glossary', 'genealogy'];

  /* Category tabs for music (genres) and writing (projects), in display order.
     Anything not listed lands under "Other". */
  const CATS = {
    conversation: {
      label: 'Category', noun: 'conversations', items: [{ id: 'chatbreaking', name: 'ChatBreaking' }],
      aliases: { 'chat-breaking': 'chatbreaking', jailbreak: 'chatbreaking', jailbreaking: 'chatbreaking', jailbreaks: 'chatbreaking' },
    },
    music: {
      label: 'Genre', noun: 'reviews', items: [
        { id: 'rap', name: 'Rap' }, { id: 'trap', name: 'Trap' }, { id: 'phonk', name: 'Phonk' },
        { id: 'uk-grime', name: 'UK Grime' }, { id: 'nu-metal', name: 'Nu Metal' },
        { id: 'grunge', name: 'Grunge' }, { id: 'trip-hop', name: 'Trip-Hop' },
      ],
      aliases: { 'new-metal': 'nu-metal', numetal: 'nu-metal', newmetal: 'nu-metal', grime: 'uk-grime', triphop: 'trip-hop', 'hip-hop': 'rap', hiphop: 'rap' },
    },
    writing: {
      label: 'Project', noun: 'pieces', items: [
        { id: 'singularity-farm', name: 'The Singularity Farm' }, { id: 'journal', name: 'Journal' },
      ],
      aliases: { 'the-singularity-farm': 'singularity-farm', singularityfarm: 'singularity-farm', thesingularityfarm: 'singularity-farm', ezine: 'singularity-farm' },
    },
  };
  function catId(type, g) {
    const C = CATS[type];
    const slug = String(g || '').trim().toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
    if (!C || !slug) return '';
    return C.aliases[slug] || C.aliases[slug.replace(/-/g, '')] || slug;
  }
  const catName = (type, id) => ((CATS[type] && CATS[type].items.find(g => g.id === id)) || {}).name || id.replace(/-/g, ' ').replace(/\b\w/g, c => c.toUpperCase());
  const isListed = (type, id) => !!(CATS[type] && CATS[type].items.some(g => g.id === id));

  const LABELS = {
    log: { one: 'Progress log entry', many: 'Progress Log', hint: 'Sessions, experiments and milestones: what you tried, with which model, and what you learned.' },
    prompt: { one: 'Prompt', many: 'Prompt Library', hint: 'Reusable prompts and templates. Open one to copy it to the clipboard.' },
    reference: { one: 'Reference', many: 'References', hint: 'Articles, docs, papers, videos and notes worth keeping.' },
    conversation: { one: 'Conversation', many: 'Conversations', hint: 'Chat transcripts imported from Claude, ChatGPT or pasted by hand.' },
    writing: { one: 'Writing', many: 'Creative Writing', hint: 'The Singularity Farm, journal entries, drafts and other writing. This page is public: keep real names, places and private details out.' },
    music: { one: 'Music review', many: 'Music', hint: 'Bands, albums, tracks and live shows: what you\'re listening to and what you think of it.' },
    all: { one: 'Entry', many: 'Search results', hint: '' },
  };

  /* ---------- State ---------- */
  let entries = load();
  let currentView = 'dashboard';
  const catSel = { music: '', writing: '' };   // '' = all, 'other' = not one of the listed categories
  let editingId = null;
  let viewingId = null;
  let viewBeforeSearch = 'dashboard';

  function load() {
    try {
      const raw = localStorage.getItem(STORE_KEY);
      const data = raw ? JSON.parse(raw) : null;
      return data && Array.isArray(data.entries) ? data.entries.map(normalise) : [];
    } catch (e) {
      console.error('Could not read saved data', e);
      return [];
    }
  }

  function save() {
    try {
      localStorage.setItem(STORE_KEY, JSON.stringify({ version: 1, savedAt: new Date().toISOString(), entries }));
    } catch (e) {
      toast('Could not save: browser storage is full. Export a backup and remove large entries.');
      console.error(e);
    }
  }

  const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
  const today = () => new Date().toISOString().slice(0, 10);

  function normalise(e) {
    const type = TYPES.includes(e.type) ? e.type : 'reference';
    return {
      id: e.id || uid(),
      type,
      title: String(e.title || 'Untitled').slice(0, 300),
      date: toDate(e.date) || toDate(e.createdAt) || today(),
      body: String(e.body || ''),
      outcome: String(e.outcome || ''),
      tags: splitTags(e.tags).map(t => t.toLowerCase()),
      model: String(e.model || ''),
      rating: Math.max(0, Math.min(5, parseInt(e.rating, 10) || 0)),
      url: String(e.url || ''),
      preview: (() => { const p = window.LinkPreview && window.LinkPreview.clean(e.preview, e.url); return p && p.for === String(e.url || '') ? p : undefined; })(),
      category: CATS[type] ? catId(type, e.category || e.genre || e.project) : '',
      source: String(e.source || ''),
      messages: Array.isArray(e.messages) ? e.messages.map(m => ({ role: String(m.role || ''), text: String(m.text || '') })) : undefined,
      createdAt: e.createdAt || new Date().toISOString(),
      updatedAt: e.updatedAt || e.createdAt || new Date().toISOString(),
    };
  }

  function fingerprint(e) {
    if (e.source) return 'src:' + e.source;
    return [e.type, e.title.trim().toLowerCase(), e.date, e.body.trim().slice(0, 200)].join('|');
  }

  /** Merge entries in, skipping duplicates. Returns {added, skipped}. */
  function addEntries(list) {
    const ids = new Set(entries.map(e => e.id));
    const prints = new Set(entries.map(fingerprint));
    let added = 0, skipped = 0;
    for (const raw of list) {
      const e = normalise(raw);
      const fp = fingerprint(e);
      if (ids.has(e.id) || prints.has(fp)) { skipped++; continue; }
      entries.push(e);
      ids.add(e.id); prints.add(fp);
      added++;
    }
    if (added) save();
    return { added, skipped };
  }

  /* ---------- Helpers ---------- */
  const $ = sel => document.querySelector(sel);
  const $$ = sel => Array.from(document.querySelectorAll(sel));

  function esc(s) {
    return String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }

  function safeUrl(url) {
    if (!url || !String(url).trim()) return '';
    try {
      const u = new URL(url, location.href);
      return ['http:', 'https:', 'mailto:'].includes(u.protocol) ? u.href : '';
    } catch (_) { return ''; }
  }

  /* Music and writing reuse the model box for artist / publication: only other entries count as AI use. */
  function isAiEntry(e) { return !!e && e.type !== 'music' && e.type !== 'writing'; }

  function stars(n) { return n ? '★'.repeat(n) + '☆'.repeat(5 - n) : ''; }

  let toastTimer;
  function toast(msg) {
    const t = $('#toast');
    t.textContent = msg;
    t.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => t.classList.remove('show'), 3200);
  }

  function download(filename, content, mime) {
    const blob = new Blob([content], { type: mime });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 0);
  }

  /* ---------- Minimal, safe Markdown ---------- */
  function inline(text) {
    let s = esc(text);
    const codes = [];
    s = s.replace(/`([^`]+)`/g, (_, c) => { codes.push(c); return `\u0000${codes.length - 1}\u0000`; });
    s = s.replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (m, label, url) => {
      const href = safeUrl(url.replace(/&amp;/g, '&'));
      return href ? `<a href="${esc(href)}" target="_blank" rel="noopener noreferrer">${label}</a>` : m;
    });
    s = s.replace(/(^|[\s(])(https?:\/\/[^\s<)]+)/g, (m, pre, url) => {
      const href = safeUrl(url.replace(/&amp;/g, '&'));
      return href ? `${pre}<a href="${esc(href)}" target="_blank" rel="noopener noreferrer">${url}</a>` : m;
    });
    s = s.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
    s = s.replace(/(^|[^*])\*([^*\s][^*]*)\*/g, '$1<em>$2</em>');
    s = s.replace(/\u0000(\d+)\u0000/g, (_, i) => `<code>${codes[i]}</code>`);
    return s;
  }

  function markdown(src) {
    const lines = String(src).replace(/\r\n?/g, '\n').split('\n');
    const out = [];
    let i = 0, para = [], list = null;
    const flushPara = () => { if (para.length) { out.push(`<p>${para.map(inline).join('<br>')}</p>`); para = []; } };
    const item = t => { const c = t.match(/^\[( |x|X)\]\s+(.*)$/); return c ? `<li class="check">${c[1] === ' ' ? '☐' : '☑'} ${inline(c[2])}</li>` : `<li>${inline(t)}</li>`; };
    const flushList = () => { if (list) { out.push(`<${list.tag}>${list.items.map(item).join('')}</${list.tag}>`); list = null; } };
    while (i < lines.length) {
      const line = lines[i];
      const fence = line.match(/^\s*```(.*)$/);
      if (fence) {
        flushPara(); flushList();
        const code = [];
        i++;
        while (i < lines.length && !/^\s*```\s*$/.test(lines[i])) code.push(lines[i++]);
        out.push(`<pre><code>${esc(code.join('\n'))}</code></pre>`);
        i++;
        continue;
      }
      // Pipe tables: | a | b |  with an optional |---|---| header separator
      if (/^\s*\|.*\|\s*$/.test(line)) {
        flushPara(); flushList();
        const rows = [];
        while (i < lines.length && /^\s*\|.*\|\s*$/.test(lines[i])) rows.push(lines[i++]);
        const isSep = r => /^\s*\|[\s:|-]+\|\s*$/.test(r);
        const cells = r => r.trim().replace(/^\||\|$/g, '').split(/(?<!\\)\|/).map(c => c.trim().replace(/\\\|/g, '|'));
        const head = rows.length > 1 && isSep(rows[1]) ? rows[0] : null;
        const body = rows.filter((r, k) => !isSep(r) && !(head && k === 0));
        out.push(`<div class="md-table"><table>${head ? `<thead><tr>${cells(head).map(c => `<th>${inline(c)}</th>`).join('')}</tr></thead>` : ''}<tbody>${body.map(r => `<tr>${cells(r).map(c => `<td>${inline(c)}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`);
        continue;
      }
      const h = line.match(/^(#{1,4})\s+(.*)$/);
      const ul = line.match(/^\s*[-*+]\s+(.*)$/);
      const ol = line.match(/^\s*\d+[.)]\s+(.*)$/);
      const bq = line.match(/^>\s?(.*)$/);
      if (h) { flushPara(); flushList(); const n = Math.min(h[1].length + 1, 5); out.push(`<h${n}>${inline(h[2])}</h${n}>`); }
      else if (ul || ol) {
        flushPara();
        const tag = ul ? 'ul' : 'ol';
        if (!list || list.tag !== tag) { flushList(); list = { tag, items: [] }; }
        list.items.push((ul || ol)[1]);
      }
      else if (bq) { flushPara(); flushList(); out.push(`<blockquote>${inline(bq[1])}</blockquote>`); }
      else if (!line.trim()) { flushPara(); flushList(); }
      else { flushList(); para.push(line); }
      i++;
    }
    flushPara(); flushList();
    return out.join('\n');
  }

  /* ---------- Navigation ---------- */
  /* ---------- The room ---------- */
  const CHANNELS = ['dashboard', 'log', 'prompt', 'reference', 'conversation', 'music', 'writing', 'stats', 'glossary', 'genealogy', 'photo', 'shop', 'forum', 'youtube', 'support', 'import'];
  const HIDDEN_VIEWS = ['static', 'conspiracy'];
  const CHANNEL_NAMES = { dashboard: 'DASHBOARD', log: 'PROGRESS LOG', prompt: 'PROMPTS', reference: 'REFERENCES', conversation: 'CONVERSATIONS', music: 'MUSIC', writing: 'WRITING', stats: 'STATS', glossary: 'GLOSSARY', genealogy: 'GENEALOGY', support: 'SUPPORT', photo: 'PHOTO', shop: 'BAZAAR', forum: 'FORUM', youtube: 'ON AIR', static: 'NO SIGNAL', conspiracy: '', import: 'IMPORT', all: 'SEARCH' };
  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  let osdTimer, lastHotspot = null;

  function osd(view) {
    const el = $('#osd');
    const ch = CHANNELS.indexOf(view);
    el.textContent = view === 'static' ? 'CH 00' : `${ch >= 0 ? 'CH ' + String(ch + 1).padStart(2, '0') + ' ' : ''}${CHANNEL_NAMES[view] || ''}`;
    el.classList.add('show');
    clearTimeout(osdTimer);
    osdTimer = setTimeout(() => el.classList.remove('show'), 1400);
  }

  /** Zoom the room toward an object, then switch the monitor on. */
  function openTerminal(view, fromEl) {
    const term = $('#terminal');
    const scene = $('#scene');
    const spot = fromEl || (lastHotspot && lastHotspot.dataset.view === view ? lastHotspot : document.querySelector(`.hotspot[data-view="${view}"]`));
    if (spot) {
      lastHotspot = spot;
      const l = parseFloat(spot.style.left) + parseFloat(spot.style.width) / 2;
      const t = parseFloat(spot.style.top) + parseFloat(spot.style.height) / 2;
      scene.style.transformOrigin = `${l}% ${t}%`;
    }
    scene.classList.add('zoomed');
    scene.style.setProperty('--zoom', reduceMotion ? 1 : 1.7);
    $('#room').setAttribute('aria-hidden', 'true');
    $('#room').inert = true;
    if (term.hidden) {
      term.hidden = false;
      // restart the power-on animations
      const tv = term.querySelector('.tv'), scr = $('#screen');
      [tv, scr].forEach(e => { e.style.animation = 'none'; void e.offsetWidth; e.style.animation = ''; });
    }
  }

  function closeTerminal() {
    const scene = $('#scene');
    $('#terminal').hidden = true;
    scene.classList.remove('zoomed');
    scene.style.setProperty('--zoom', 1);
    $('#room').removeAttribute('aria-hidden');
    $('#room').inert = false;
    if (lastHotspot) lastHotspot.focus({ preventScroll: true });
  }

  function updateMonitor() {
    const el = $('#monitorLive');
    if (!el) return;
    const n = t => String(entries.filter(e => e.type === t).length).padStart(3, '0');
    const x = window.Extras.counts();
    el.replaceChildren();
    const lines = [
      'ROOM-80 READY',
      `LOG ......${n('log')}`,
      `PROMPTS ..${n('prompt')}`,
      `REFS .....${n('reference')}`,
      `CHATS ....${n('conversation')}`,
      `MUSIC ....${n('music')}`,
      `WRITE ....${n('writing')}`,
      `TERMS ....${String(x.glossary).padStart(3, '0')}`,
      '> ',
    ];
    el.textContent = lines.join('\n');
    const cur = document.createElement('span');
    cur.className = 'blink';
    cur.textContent = '▮';
    el.appendChild(cur);
  }

  function show(view) {
    if (view === 'room') {
      currentView = 'room';
      closeTerminal();
      if (location.hash) history.replaceState(null, '', location.pathname + location.search);
      return;
    }
    const wasOpen = !$('#terminal').hidden;
    openTerminal(view);
    if (currentView !== view && (wasOpen || view !== 'all')) osd(view);
    if (currentView !== view) $('#screen').scrollTop = 0;
    currentView = view;
    $$('.tab').forEach(t => t.classList.toggle('active', t.dataset.view === view));
    $$('.view').forEach(v => v.classList.remove('active'));
    if (view === 'dashboard') { $('#view-dashboard').classList.add('active'); renderDashboard(); }
    else if (view === 'import') { $('#view-import').classList.add('active'); }
    else if (view === 'support') { $('#view-support').classList.add('active'); window.Support.render(); }
    else if (view === 'photo') { $('#view-photo').classList.add('active'); window.Photo.render(); }
    else if (view === 'shop') { $('#view-shop').classList.add('active'); window.Shop.render(); }
    else if (view === 'youtube') { $('#view-youtube').classList.add('active'); window.Tube.render(); }
    else if (view === 'forum') { $('#view-forum').classList.add('active'); window.Forum.render(); }
    else if (HIDDEN_VIEWS.includes(view)) { $('#view-' + view).classList.add('active'); window.Secret.render(view); }
    else if (EXTRA_VIEWS.includes(view)) { $('#view-' + view).classList.add('active'); window.Extras.render(view); }
    else { $('#view-collection').classList.add('active'); renderCollection(); }
    if (HIDDEN_VIEWS.includes(view)) { if (location.hash) history.replaceState(null, '', location.pathname + location.search); }
    else if (location.hash.slice(1) !== view) history.replaceState(null, '', '#' + view);
  }

  function updateTabCounts() {
    const extra = window.Extras.counts();
    $$('.tab').forEach(t => {
      const type = t.dataset.view;
      if (!TYPES.includes(type) && !(type in extra)) return;
      const n = type in extra ? extra[type] : entries.filter(e => e.type === type).length;
      let span = t.querySelector('.count');
      if (!span) { span = document.createElement('span'); span.className = 'count'; t.appendChild(span); }
      span.textContent = n ? n : '';
    });
    $$('.hotspot[data-view]').forEach(h => {
      const type = h.dataset.view;
      const n = type in extra ? extra[type] : TYPES.includes(type) ? entries.filter(e => e.type === type).length : 0;
      const c = h.querySelector('.hs-count');
      if (c) c.textContent = n ? n : '';
    });
    updateMonitor();
  }

  function refresh() {
    updateTabCounts();
    if (currentView === 'room') return;
    if (currentView === 'dashboard') renderDashboard();
    else if (EXTRA_VIEWS.includes(currentView)) window.Extras.render(currentView);
    else if (currentView !== 'import' && currentView !== 'support' && currentView !== 'photo' && currentView !== 'shop' && currentView !== 'forum' && currentView !== 'youtube' && !HIDDEN_VIEWS.includes(currentView)) renderCollection();
  }

  /* ---------- Dashboard ---------- */
  function renderDashboard() {
    const byType = t => entries.filter(e => e.type === t).length;
    const days = new Set(entries.map(e => e.date));
    const stats = [
      { n: byType('log'), label: 'Progress entries', view: 'log' },
      { n: byType('prompt'), label: 'Prompts', view: 'prompt' },
      { n: byType('reference'), label: 'References', view: 'reference' },
      { n: byType('conversation'), label: 'Conversations', view: 'conversation' },
      { n: byType('music'), label: 'Music reviews', view: 'music' },
      { n: byType('writing'), label: 'Writing pieces', view: 'writing' },
      { n: days.size, label: 'Active days' },
      { n: streak(days), label: 'Current streak (days)' },
    ];
    $('#stats').innerHTML = stats.map(s =>
      `<div class="stat" ${s.view ? `data-go="${s.view}"` : ''}><div class="num">${s.n}</div><div class="label">${s.label}</div></div>`).join('');

    const recent = [...entries].sort((a, b) => (b.updatedAt || '').localeCompare(a.updatedAt || '')).slice(0, 10);
    $('#recentList').innerHTML = recent.length
      ? recent.map(e => `<li data-open="${esc(e.id)}"><span class="date">${esc(e.date)}</span><span class="muted small">${esc(LABELS[e.type].one)}</span><span class="title">${esc(e.title)}</span></li>`).join('')
      : '<li class="muted">No entries yet. Start with <strong>Progress Log → + New</strong>, or import data on the Import / Export tab.</li>';

    const tagCounts = countBy(entries.flatMap(e => e.tags));
    const tags = Object.entries(tagCounts).sort((a, b) => b[1] - a[1]).slice(0, 40);
    $('#tagCloud').innerHTML = tags.length
      ? tags.map(([t, n]) => `<span class="tag" data-tag="${esc(t)}">${esc(t)} <span class="muted">${n}</span></span>`).join('')
      : '<span class="muted small">Tags you add will appear here.</span>';

    const models = Object.entries(countBy(entries.filter(isAiEntry).map(e => e.model.trim()).filter(Boolean))).sort((a, b) => b[1] - a[1]).slice(0, 8);
    const max = models.length ? models[0][1] : 1;
    $('#modelBars').innerHTML = models.length
      ? models.map(([m, n]) => `<div class="bar"><span class="name" title="${esc(m)}">${esc(m)}</span><span class="track"><span class="fill" style="width:${(n / max) * 100}%"></span></span><span class="n">${n}</span></div>`).join('')
      : '<span class="muted small">Record the model on each entry to see a breakdown.</span>';

    renderHeatmap();
  }

  function countBy(arr) {
    return arr.reduce((acc, k) => { acc[k] = (acc[k] || 0) + 1; return acc; }, {});
  }

  function streak(days) {
    let n = 0;
    const d = new Date();
    if (!days.has(d.toISOString().slice(0, 10))) d.setDate(d.getDate() - 1); // today not logged yet is OK
    while (days.has(d.toISOString().slice(0, 10))) { n++; d.setDate(d.getDate() - 1); }
    return n;
  }

  function renderHeatmap() {
    const counts = countBy(entries.map(e => e.date));
    const end = new Date();
    const start = new Date(end);
    start.setDate(start.getDate() - (26 * 7 - 1) - start.getDay()); // align to Sunday
    const cells = [];
    for (const d = new Date(start); d <= end; d.setDate(d.getDate() + 1)) {
      const key = d.toISOString().slice(0, 10);
      const n = counts[key] || 0;
      const lvl = n === 0 ? '' : n === 1 ? 'l1' : n <= 3 ? 'l2' : n <= 6 ? 'l3' : 'l4';
      cells.push(`<span class="cell ${lvl}" title="${key}: ${n} entr${n === 1 ? 'y' : 'ies'}"></span>`);
    }
    $('#heatmap').innerHTML = cells.join('');
  }

  /* ---------- Collections ---------- */
  function visibleEntries() {
    const q = $('#globalSearch').value.trim().toLowerCase();
    const tag = $('#tagFilter').value;
    let list = currentView === 'all' ? entries : entries.filter(e => e.type === currentView);
    if (tag) list = list.filter(e => e.tags.includes(tag));
    const sel = catSel[currentView];
    if (sel) list = sel === 'other' ? list.filter(e => !isListed(currentView, e.category)) : list.filter(e => e.category === sel);
    if (q) {
      const terms = q.split(/\s+/);
      list = list.filter(e => {
        const hay = [e.title, e.body, e.outcome, e.model, e.url, e.category && catName(e.type, e.category), e.tags.join(' ')].join(' ').toLowerCase();
        return terms.every(t => hay.includes(t));
      });
    }
    const sort = $('#sortOrder').value;
    const cmp = {
      'date-desc': (a, b) => b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt),
      'date-asc': (a, b) => a.date.localeCompare(b.date) || a.createdAt.localeCompare(b.createdAt),
      'rating-desc': (a, b) => b.rating - a.rating || b.date.localeCompare(a.date),
      'title-asc': (a, b) => a.title.localeCompare(b.title),
    }[sort];
    return [...list].sort(cmp);
  }

  function renderTagFilter() {
    const pool = currentView === 'all' ? entries : entries.filter(e => e.type === currentView);
    const tags = [...new Set(pool.flatMap(e => e.tags))].sort();
    const sel = $('#tagFilter');
    const cur = sel.value;
    sel.innerHTML = '<option value="">All tags</option>' + tags.map(t => `<option value="${esc(t)}">${esc(t)}</option>`).join('');
    sel.value = tags.includes(cur) ? cur : '';
  }

  function renderCollection() {
    const L = LABELS[currentView];
    $('#collectionTitle').textContent = L.many;
    $('#collectionHint').textContent = L.hint;
    $('#newEntryBtn').style.display = currentView === 'all' ? 'none' : '';
    renderTagFilter();
    renderCatTabs();
    const list = visibleEntries();
    if (!list.length) {
      const filtered = $('#globalSearch').value || $('#tagFilter').value;
      const inCat = catSel[currentView];
      $('#cards').innerHTML = `<div class="empty">${filtered ? 'Nothing matches your search or tag filter.'
        : inCat ? `No ${esc(inCat === 'other' ? 'other' : catName(currentView, inCat))} ${CATS[currentView].noun} yet. Click <strong>+ New</strong> to add one.`
        : `No ${esc(L.many.toLowerCase())} yet. Click <strong>+ New</strong> or import some.`}</div>`;
      return;
    }
    $('#cards').innerHTML = list.map(card).join('');
  }

  function renderCatTabs() {
    const bar = $('#genreTabs');
    const C = CATS[currentView];
    if (!C) { bar.hidden = true; return; }
    const pool = entries.filter(e => e.type === currentView);
    const count = id => id === '' ? pool.length
      : id === 'other' ? pool.filter(e => !isListed(currentView, e.category)).length
      : pool.filter(e => e.category === id).length;
    const tabs = [{ id: '', name: 'All' }, ...C.items];
    if (count('other')) tabs.push({ id: 'other', name: 'Other' });
    if (catSel[currentView] && !tabs.some(t => t.id === catSel[currentView])) catSel[currentView] = '';
    const cur = catSel[currentView];
    bar.setAttribute('aria-label', C.label === 'Genre' ? 'Music genres' : 'Writing projects');
    bar.innerHTML = tabs.map(t => {
      const n = count(t.id);
      return `<button type="button" class="genre-tab${t.id === cur ? ' active' : ''}" role="tab" aria-selected="${t.id === cur}" data-cat="${esc(t.id)}">${esc(t.name)}${n ? ` <span class="n">${n}</span>` : ''}</button>`;
    }).join('');
    bar.hidden = false;
  }

  function card(e) {
    const excerpt = (e.body || e.outcome || e.url).replace(/[#*`>]/g, '').slice(0, 400);
    return `<div class="card${e.preview ? ' has-thumb' : ''}" data-open="${esc(e.id)}" tabindex="0">
      ${previewHtml(e, false)}
      <h3>${esc(e.title)}</h3>
      <div class="meta">
        <span>${esc(e.date)}</span>
        ${currentView === 'all' ? `<span>${esc(LABELS[e.type].one)}</span>` : ''}
        ${e.model ? `<span>${e.type === 'music' ? '♪ ' : e.type === 'writing' ? '✎ ' : ''}${esc(e.model)}</span>` : ''}
        ${e.category ? `<span class="genre">${esc(catName(e.type, e.category))}</span>` : ''}
        ${e.rating ? `<span class="stars">${stars(e.rating)}</span>` : ''}
      </div>
      <div class="excerpt">${esc(excerpt)}</div>
      <div class="foot">
        <div class="tags">${e.tags.slice(0, 5).map(t => `<span class="tag" data-tag="${esc(t)}">${esc(t)}</span>`).join('')}</div>
        ${e.type === 'prompt' ? `<button class="btn small" data-copy="${esc(e.id)}">Copy</button>` : ''}
      </div>
    </div>`;
  }

  /* ---------- Viewer ---------- */
  function openViewer(id) {
    const e = entries.find(x => x.id === id);
    if (!e) return;
    viewingId = id;
    const url = safeUrl(e.url);
    const content = e.messages && e.messages.length
      ? e.messages.map(m => `<div class="msg ${m.role === 'assistant' ? 'assistant' : ''}"><div class="who">${esc(m.role)}</div><div class="md">${markdown(m.text)}</div></div>`).join('')
      : `<div class="md">${markdown(e.body)}</div>`;
    $('#viewerBody').innerHTML = `
      <h1>${esc(e.title)}</h1>
      <div class="meta">
        <span>${esc(LABELS[e.type].one)}</span><span>${esc(e.date)}</span>
        ${e.model ? `<span>${e.type === 'music' ? '♪ ' : e.type === 'writing' ? '✎ ' : ''}${esc(e.model)}</span>` : ''}
        ${e.category ? `<span class="genre">${esc(catName(e.type, e.category))}</span>` : ''}
        ${e.rating ? `<span class="stars">${stars(e.rating)}</span>` : ''}
      </div>
      ${e.preview ? previewHtml(e, true) : url ? `<p><a href="${esc(url)}" target="_blank" rel="noopener noreferrer">${esc(e.url)}</a></p>` : ''}
      ${content}
      ${e.outcome ? `<div class="outcome"><strong>Outcome / lesson:</strong>${markdown(e.outcome)}</div>` : ''}
      ${e.tags.length ? `<p class="tags">${e.tags.map(t => `<span class="tag" data-tag="${esc(t)}">${esc(t)}</span>`).join(' ')}</p>` : ''}`;
    $('#viewer').showModal();
  }

  async function copyEntry(id) {
    const e = entries.find(x => x.id === id);
    if (!e) return;
    try {
      await navigator.clipboard.writeText(e.body);
      toast('Copied to clipboard');
    } catch (_) {
      toast('Copy failed: your browser blocked clipboard access');
    }
  }

  /* ---------- Editor ---------- */
  function openEditor(id, preset = {}) {
    const form = $('#editorForm');
    form.reset();
    editingId = id || null;
    const e = id ? entries.find(x => x.id === id) : null;
    const data = e || { type: TYPES.includes(currentView) ? currentView : 'log', date: today(), category: catSel[currentView] && catSel[currentView] !== 'other' ? catSel[currentView] : '', ...preset };
    $('#editorTitle').textContent = e ? `Edit ${LABELS[e.type].one.toLowerCase()}` : `New ${LABELS[data.type].one.toLowerCase()}`;
    form.type.value = data.type;
    form.date.value = data.date || today();
    form.title.value = data.title || '';
    form.model.value = data.model || '';
    form.rating.value = String(data.rating || 0);
    form.url.value = data.url || '';
    fillCategorySelect(data.type);
    form.category.value = isListed(data.type, data.category) ? data.category : '';
    form.body.value = data.body || '';
    form.outcome.value = data.outcome || '';
    form.tags.value = (data.tags || []).join(', ');
    $('#deleteEntryBtn').style.display = e ? '' : 'none';
    $('#modelList').innerHTML = [...new Set(entries.filter(x => x.type === data.type || (isAiEntry(x) && isAiEntry(data))).map(x => x.model).filter(Boolean))].map(m => `<option value="${esc(m)}">`).join('');
    toggleEditorFields();
    if (window.QuickFill) { window.QuickFill.reset(); $('#quickfill').open = !e; }
    $('#editor').showModal();
    form.title.focus();
  }

  const EDITOR_TEXT = {
    default: { model: 'Model / tool', modelPh: 'e.g. Claude, GPT, Gemini', title: 'What did you work on?', body: 'The prompt, your notes, the transcript…', url: 'URL' },
    music: { model: 'Artist / band', modelPh: 'e.g. the band or artist', title: 'Album, track, show or band', body: 'Your review: what it sounds like, standout tracks, how it hits…', url: 'Listen link' },
    writing: { model: 'Issue / part', modelPh: 'e.g. Issue 3, Chapter 2 (optional)', title: 'Title of the piece', body: 'The piece itself, or your draft and notes…', url: 'Published link' },
  };
  function fillCategorySelect(type) {
    const C = CATS[type], sel = $('#editorForm').category;
    if (!C) return;
    const cur = sel.value;
    $('#catLabel').textContent = C.label;
    sel.innerHTML = `<option value="">Other / none</option>` + C.items.map(g => `<option value="${esc(g.id)}">${esc(g.name)}</option>`).join('');
    sel.value = C.items.some(g => g.id === cur) ? cur : '';
  }

  function toggleEditorFields() {
    const f = $('#editorForm');
    const type = f.type.value;
    const t = EDITOR_TEXT[type] || EDITOR_TEXT.default;
    $('#modelLabel').textContent = t.model;
    f.model.placeholder = t.modelPh;
    f.title.placeholder = t.title;
    f.body.placeholder = t.body;
    $('#urlLabel').textContent = t.url;
    fillCategorySelect(type);
    $$('#editorForm [data-for]').forEach(el => {
      el.style.display = el.dataset.for.split(' ').includes(type) ? '' : 'none';
    });
  }

  function saveEditor() {
    const f = $('#editorForm');
    const now = new Date().toISOString();
    const fields = {
      type: f.type.value, date: f.date.value, title: f.title.value.trim(), model: f.model.value.trim(),
      rating: parseInt(f.rating.value, 10), url: f.url.value.trim(), body: f.body.value,
      category: CATS[f.type.value] ? f.category.value : '',
      outcome: f.outcome.value, tags: splitTags(f.tags.value),
    };
    if (editingId) {
      const i = entries.findIndex(x => x.id === editingId);
      const prev = entries[i];
      // Keep structured messages only if the transcript text was left untouched.
      const messages = prev.body === fields.body ? prev.messages : undefined;
      entries[i] = normalise({ ...prev, ...fields, messages, updatedAt: now });
    } else {
      entries.push(normalise({ ...fields, createdAt: now, updatedAt: now }));
    }
    save();
    toast('Saved');
    refresh();
    const saved = entries.find(x => x.id === (editingId || entries[entries.length - 1].id));
    if (saved) loadPreview(saved.id);
  }

  /* Fetch a picture for an entry's link once, after saving. */
  async function loadPreview(id) {
    const e = entries.find(x => x.id === id);
    const url = e && safeUrl(e.url);
    if (!url || !/^https?:/.test(url) || (e.preview && e.preview.for === e.url) || !window.LinkPreview) return;
    try {
      const p = window.LinkPreview.clean(await window.LinkPreview.fetch(url), e.url);
      const cur = entries.find(x => x.id === id);
      if (!p || !cur || cur.url !== e.url) return;
      cur.preview = p;
      save();
      refresh();
    } catch (err) { console.warn('No preview for', url, err); }
  }
  function previewHtml(e, big) {
    const p = e.preview, url = safeUrl(e.url);
    if (!p || !url) return '';
    const img = `<img class="${big ? 'link-preview-img' : 'card-thumb'}" src="${esc(p.image)}" alt="" loading="lazy" referrerpolicy="no-referrer" onerror="this.remove()">`;
    if (!big) return img;
    return `<a class="link-preview" href="${esc(url)}" target="_blank" rel="noopener noreferrer">${img}<span class="lp-text">${p.title ? `<strong>${esc(p.title)}</strong>` : ''}<span class="muted">${esc(p.site || new URL(url).hostname)}</span></span></a>`;
  }

  /* ---------- Import ---------- */
  function logImport(msg, ok = true) {
    const ul = $('#importLog');
    const first = ul.querySelector('.muted');
    if (first) first.remove();
    const li = document.createElement('li');
    li.className = ok ? 'ok' : 'err';
    li.textContent = `${new Date().toLocaleTimeString()}  ${msg}`;
    ul.prepend(li);
  }

  function importText(text, opts) {
    // Stats datasets, glossary terms and genealogy techniques travel in JSON too.
    let extra = null;
    const kind = opts.format || window.Importers.detect(text, opts.name);
    if (kind === 'json') {
      let obj = null;
      try { obj = JSON.parse(text); } catch (_) { /* reported by parse() below */ }
      if (obj && !Array.isArray(obj)) {
        extra = window.Extras.importData(obj, opts.origin);
        if (extra && !Array.isArray(obj.entries)) { refresh(); return { added: extra.added, skipped: 0, updated: extra.updated }; }
      }
    }
    const parsed = parse(text, opts);
    const r = addEntries(parsed);
    if (extra) { r.added += extra.added; r.updated = extra.updated; }
    refresh();
    return r;
  }

  async function importFiles(files) {
    const defaultType = $('#textImportType').value;
    for (const file of files) {
      try {
        if (file.size > 50 * 1024 * 1024) throw new Error('file is larger than 50 MB');
        const text = await file.text();
        const r = importText(text, { name: file.name, defaultType });
        logImport(`${file.name}: ${r.added} added, ${r.skipped} duplicate${r.skipped === 1 ? '' : 's'} skipped`);
        toast(`${file.name}: ${r.added} added`);
      } catch (err) {
        logImport(`${file.name}: ${err.message}`, false);
        toast(`Could not import ${file.name}`);
      }
    }
  }

  async function importFromUrl() {
    const url = safeUrl($('#urlInput').value.trim());
    if (!url || url.startsWith('mailto:')) { toast('Enter a valid http(s) URL'); return; }
    const btn = $('#fetchUrlBtn');
    btn.disabled = true;
    try {
      const res = await fetch(url, { credentials: 'omit' });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const ctype = res.headers.get('content-type') || '';
      const text = await res.text();
      if (/text\/html/.test(ctype) && !/\.(json|csv|md|txt)(\?|$)/i.test(url)) {
        throw new Error('that URL returned a web page, not data. Use "Save as reference link" for web pages.');
      }
      const name = new URL(url).pathname.split('/').pop() || 'remote';
      const format = /json/.test(ctype) ? 'json' : /csv/.test(ctype) ? 'csv' : undefined;
      const parsed = parse(text, { name, defaultType: $('#textImportType').value, format });
      parsed.forEach(p => { if (!p.url && parsed.length === 1) p.url = url; });
      const r = addEntries(parsed);
      refresh();
      logImport(`${url}: ${r.added} added, ${r.skipped} skipped`);
      toast(`${r.added} added from URL`);
    } catch (err) {
      const msg = err instanceof TypeError
        ? 'the request was blocked (the site does not allow cross-origin access, or you are offline). Try a raw GitHub link, or "Save as reference link".'
        : err.message;
      logImport(`${url}: ${msg}`, false);
      toast('Fetch failed: see import log');
    } finally {
      btn.disabled = false;
    }
  }

  function bookmarkUrl() {
    const url = safeUrl($('#urlInput').value.trim());
    if (!url) { toast('Enter a valid URL'); return; }
    const host = new URL(url).hostname.replace(/^www\./, '');
    openEditor(null, { type: 'reference', url, title: host, tags: ['link'] });
  }

  function importPaste() {
    const body = $('#pasteBody').value;
    const title = $('#pasteTitle').value.trim();
    const type = $('#pasteType').value;
    if (!body.trim()) { toast('Nothing to import'); return; }
    try {
      let r;
      if (type === 'auto') {
        const kind = window.Importers.detect(body, '');
        if (kind === 'text') {
          openEditor(null, { type: 'reference', title, body });
          return;
        }
        r = importText(body, { defaultType: 'reference', format: kind });
      } else {
        r = addEntries([{ type, title: title || body.trim().split('\n')[0].slice(0, 80), body, date: today() }]);
        refresh();
      }
      logImport(`Pasted text: ${r.added} added, ${r.skipped} skipped`);
      toast(`${r.added} added`);
      $('#pasteBody').value = ''; $('#pasteTitle').value = '';
    } catch (err) {
      logImport(`Pasted text: ${err.message}`, false);
      toast('Could not import pasted text');
    }
  }

  async function loadPublished(silent) {
    try {
      const res = await fetch(PUBLISHED_URL, { cache: 'no-cache' });
      if (!res.ok) throw new Error(res.status === 404 ? 'no data/journal.json published yet' : `HTTP ${res.status}`);
      const r = importText(await res.text(), { name: 'journal.json', origin: 'published' });
      if (!silent || r.added) logImport(`Published data: ${r.added} added, ${r.skipped} already present`);
      if (!silent) toast(`${r.added} added from published data`);
    } catch (err) {
      if (!silent) { logImport(`Published data: ${err.message}`, false); toast('Could not load published data'); }
    }
  }

  /* ---------- Export ---------- */
  const stamp = () => today();

  function exportJson() {
    download(`journal-${stamp()}.json`, JSON.stringify({ version: 1, exportedAt: new Date().toISOString(), entries, ...window.Extras.exportData() }, null, 2), 'application/json');
  }

  function exportMarkdown() {
    const order = ['log', 'prompt', 'reference', 'conversation', 'music', 'writing'];
    const parts = ['# A Millennial AI User\'s Room — Journal export', '', `Exported ${new Date().toLocaleString()}`, ''];
    for (const type of order) {
      const list = entries.filter(e => e.type === type).sort((a, b) => a.date.localeCompare(b.date));
      if (!list.length) continue;
      parts.push(`## ${LABELS[type].many}`, '');
      for (const e of list) {
        parts.push(`### ${e.title}`, '');
        const meta = [`Date: ${e.date}`, e.model && `${e.type === 'music' ? 'Artist' : isAiEntry(e) ? 'Model' : 'Credit'}: ${e.model}`, e.rating && `Rating: ${e.rating}/5`, e.url && `URL: ${e.url}`, e.tags.length && `Tags: ${e.tags.join(', ')}`].filter(Boolean);
        parts.push(meta.map(m => `- ${m}`).join('\n'), '');
        if (e.body) parts.push(e.body, '');
        if (e.outcome) parts.push(`**Outcome / lesson:** ${e.outcome}`, '');
      }
    }
    const extra = window.Extras.exportData();
    if (extra.glossary.length) {
      parts.push('## Glossary', '');
      extra.glossary.slice().sort((a, b) => a.term.localeCompare(b.term)).forEach(t => {
        parts.push(`**${t.term}**${t.category ? ` _(${t.category})_` : ''}: ${t.definition}`, '');
      });
    }
    if (extra.lineage.length) {
      parts.push('## Prompt engineering genealogy', '');
      const byId = Object.fromEntries(extra.lineage.map(n => [n.id, n.name]));
      extra.lineage.slice().sort((a, b) => a.year - b.year).forEach(n => {
        parts.push(`- **${n.year} · ${n.name}** (${n.family})${n.paper ? `: ${n.authors ? n.authors + ', ' : ''}"${n.paper}"` : ''}${n.parents.length ? `. Builds on: ${n.parents.map(p => byId[p] || p).join(', ')}` : ''}`);
      });
      parts.push('');
    }
    if (extra.datasets.length) {
      parts.push('## Stats datasets', '');
      extra.datasets.forEach(d => {
        parts.push(`### ${d.title}`, '', `| ${d.columns.join(' | ')} |`, `| ${d.columns.map(() => '---').join(' | ')} |`, ...d.rows.map(r => `| ${r.join(' | ')} |`), '');
      });
    }
    download(`journal-${stamp()}.md`, parts.join('\n'), 'text/markdown');
  }

  function exportCsv() {
    const cols = ['type', 'title', 'date', 'model', 'category', 'rating', 'tags', 'url', 'body', 'outcome'];
    const cell = v => {
      let s = String(v ?? '');
      if (/^[=+\-@\t\r]/.test(s)) s = "'" + s; // avoid spreadsheet formula injection
      return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
    };
    const rows = [cols.join(',')].concat(entries.map(e => cols.map(c => cell(c === 'tags' ? e.tags.join('; ') : e[c])).join(',')));
    download(`journal-${stamp()}.csv`, '\uFEFF' + rows.join('\r\n'), 'text/csv');
  }

  /* ---------- Events ---------- */
  function bind() {
    $$('.tab').forEach(t => t.addEventListener('click', () => { $('#globalSearch').value = ''; show(t.dataset.view); }));

    document.addEventListener('click', ev => {
      const ct = ev.target.closest('[data-cat]');
      if (ct) { catSel[currentView] = ct.dataset.cat; renderCollection(); return; }
      const copy = ev.target.closest('[data-copy]');
      if (copy) { ev.stopPropagation(); copyEntry(copy.dataset.copy); return; }
      const tag = ev.target.closest('[data-tag]');
      if (tag) {
        ev.stopPropagation();
        if ($('#viewer').open) $('#viewer').close();
        $('#globalSearch').value = '';
        const t = tag.dataset.tag;
        if (!TYPES.includes(currentView) && currentView !== 'all') show('all');
        renderTagFilter();
        $('#tagFilter').value = t;
        renderCollection();
        return;
      }
      const open = ev.target.closest('[data-open]');
      if (open) { openViewer(open.dataset.open); return; }
      const go = ev.target.closest('[data-go]');
      if (go) show(go.dataset.go);
    });
    document.addEventListener('keydown', ev => {
      if (ev.key === 'Enter' && ev.target.matches('.card[data-open]')) openViewer(ev.target.dataset.open);
      const typing = ev.target.matches('input, textarea, select') || document.querySelector('dialog[open]');
      if (ev.key === '/' && !typing) {
        ev.preventDefault();
        if (currentView === 'room') show('dashboard');
        $('#globalSearch').focus();
      }
      if (ev.key === 'Escape' && currentView !== 'room' && !document.querySelector('dialog[open]')) {
        if (ev.target.matches('input, textarea, select')) ev.target.blur();
        else show('room');
      }
      if ((ev.key === 'l' || ev.key === 'L') && currentView === 'room' && !typing) toggleLabels();
    });

    // Room objects
    $$('.hotspot').forEach(h => h.addEventListener('click', () => {
      if (h.dataset.view) { lastHotspot = h; $('#globalSearch').value = ''; if (h.dataset.supportTab) window.Support.setTab(h.dataset.supportTab); if (h.dataset.view === 'forum') window.Forum.open(h.dataset.board || null); show(h.dataset.view); return; }
      if (h.dataset.action === 'search') { lastHotspot = h; show('dashboard'); setTimeout(() => $('#globalSearch').focus(), 60); }
      if (h.dataset.action === 'lamp') {
        const room = $('#room');
        const off = room.dataset.lamp !== 'off';
        room.dataset.lamp = off ? 'off' : 'on';
        localStorage.setItem('fitm.lamp', room.dataset.lamp);
      }
    }));
    function toggleLabels() {
      const on = $('#room').classList.toggle('labels');
      $('#labelsBtn').setAttribute('aria-pressed', String(on));
      $('#labelsBtn').textContent = on ? 'Hide labels (L)' : 'Show labels (L)';
    }
    $('#labelsBtn').addEventListener('click', toggleLabels);
    $('#backBtn').addEventListener('click', () => show('room'));
    $('#powerBtn').addEventListener('click', () => show('room'));

    // Knobs: channel steps through the sections; picture cycles the CRT effects.
    let chRot = 0, fxRot = 0;
    $('#knobChannel').addEventListener('click', ev => {
      const i = CHANNELS.indexOf(currentView);
      const dark = $('#room').dataset.lamp === 'off';
      const next = dark && currentView === window.Secret.afterView() ? 'static' : CHANNELS[(i + 1) % CHANNELS.length];
      chRot += 40;
      ev.currentTarget.style.setProperty('--rot', chRot + 'deg');
      $('#globalSearch').value = '';
      show(next);
    });
    const FX_NAMES = ['effects off', 'light effects', 'full CRT effects'];
    const setFx = (lvl, announce) => {
      document.body.dataset.fx = String(lvl);
      fxRot = (2 - lvl) * -60;
      $('#knobFx').style.setProperty('--rot', fxRot + 'deg');
      $('#knobFx').setAttribute('aria-label', `Picture effects: ${FX_NAMES[lvl]}. Click to change.`);
      localStorage.setItem('fitm.fx', String(lvl));
      if (announce) toast(`Picture: ${FX_NAMES[lvl]}`);
    };
    $('#knobFx').addEventListener('click', () => setFx((parseInt(document.body.dataset.fx, 10) + 2) % 3, true));
    const savedFx = parseInt(localStorage.getItem('fitm.fx'), 10);
    setFx(isFinite(savedFx) ? savedFx : 2, false);
    if (localStorage.getItem('fitm.lamp') === 'off') $('#room').dataset.lamp = 'off';

    $('#globalSearch').addEventListener('input', () => {
      const q = $('#globalSearch').value.trim();
      if (q && currentView !== 'all') { viewBeforeSearch = currentView; $('#tagFilter').value = ''; show('all'); }
      else if (!q && currentView === 'all' && !$('#tagFilter').value) show(viewBeforeSearch || 'dashboard');
      else renderCollection();
    });
    $('#tagFilter').addEventListener('change', renderCollection);
    $('#sortOrder').addEventListener('change', renderCollection);
    $('#newEntryBtn').addEventListener('click', () => openEditor(null));

    $('#editorForm').type.addEventListener('change', toggleEditorFields);
    $('#editorForm').addEventListener('submit', ev => {
      if (ev.submitter && ev.submitter.value === 'save') saveEditor();
    });
    $('#deleteEntryBtn').addEventListener('click', () => {
      if (!editingId || !confirm('Delete this entry? This cannot be undone (unless you have a backup).')) return;
      if (window.Owner) window.Owner.noteDeleted(editingId);
      entries = entries.filter(e => e.id !== editingId);
      save();
      $('#editor').close();
      toast('Deleted');
      refresh();
    });

    $('#viewerClose').addEventListener('click', () => $('#viewer').close());
    $('#viewerEdit').addEventListener('click', () => { $('#viewer').close(); openEditor(viewingId); });
    $('#viewerCopy').addEventListener('click', () => copyEntry(viewingId));
    $$('dialog').forEach(d => d.addEventListener('click', ev => { if (ev.target === d) d.close(); }));

    const dz = $('#dropzone');
    $('#fileInput').addEventListener('change', ev => { importFiles(Array.from(ev.target.files)); ev.target.value = ''; });
    ['dragenter', 'dragover'].forEach(n => dz.addEventListener(n, ev => { ev.preventDefault(); dz.classList.add('over'); }));
    ['dragleave', 'drop'].forEach(n => dz.addEventListener(n, () => dz.classList.remove('over')));
    dz.addEventListener('drop', ev => { ev.preventDefault(); importFiles(Array.from(ev.dataTransfer.files)); });
    // Dropping a file anywhere on the page imports it.
    window.addEventListener('dragover', ev => ev.preventDefault());
    window.addEventListener('drop', ev => {
      ev.preventDefault();
      if (!dz.contains(ev.target) && ev.dataTransfer.files.length) { show('import'); importFiles(Array.from(ev.dataTransfer.files)); }
    });

    $('#fetchUrlBtn').addEventListener('click', importFromUrl);
    $('#bookmarkUrlBtn').addEventListener('click', bookmarkUrl);
    $('#pasteImportBtn').addEventListener('click', importPaste);
    $('#exportJsonBtn').addEventListener('click', exportJson);
    $('#exportMdBtn').addEventListener('click', exportMarkdown);
    $('#exportCsvBtn').addEventListener('click', exportCsv);
    $('#loadPublishedBtn').addEventListener('click', () => loadPublished(false));
    $('#clearAllBtn').addEventListener('click', () => {
      if (!confirm(`Erase all ${entries.length} entries, plus your datasets, glossary and genealogy, from this browser? Download a backup first if you want to keep them. Published data will load again on the next visit.`)) return;
      entries = [];
      window.Extras.clearAll();
      save();
      refresh();
      toast('All local data erased');
    });

    window.addEventListener('hashchange', () => {
      const v = location.hash.slice(1);
      if (v && v !== currentView && (TYPES.includes(v) || EXTRA_VIEWS.includes(v) || ['dashboard', 'import', 'support', 'photo', 'shop', 'forum', 'youtube'].includes(v))) show(v);
      else if (!v && currentView !== 'room') show('room');
    });
    window.addEventListener('storage', ev => { if (ev.key === STORE_KEY) { entries = load(); refresh(); } });
  }

  /* ---------- Start ---------- */
  bind();
  window.Support.init();
  window.Photo.init();
  window.Owner.init({ getEntries: () => entries, toast, show });
  window.Shop.init({ toast, markdown });
  window.Forum.init({ markdown });
  window.QuickFill.init({ toast, change: toggleEditorFields });
  window.Tube.init();
  window.Secret.init({ show, toast, markdown, channels: CHANNELS, names: CHANNEL_NAMES });
  window.Extras.init({
    getEntries: () => entries, toast, safeUrl, markdown, download, logImport, show,
  }).then(updateTabCounts);
  updateTabCounts();
  const startView = location.hash.slice(1);
  currentView = 'room';
  updateMonitor();
  // On narrow screens the room pans sideways: start centred on the computer.
  requestAnimationFrame(() => {
    const room = $('#room'), scene = $('#scene');
    if (scene.offsetWidth > room.clientWidth) room.scrollLeft = scene.offsetWidth * 0.365 - room.clientWidth / 2;
  });
  if (TYPES.includes(startView) || EXTRA_VIEWS.includes(startView) || ['import', 'dashboard', 'support', 'photo', 'shop', 'forum', 'youtube'].includes(startView)) show(startView);
  // First visit with an empty journal: pull in published data if the site has any.
  if (!entries.length && location.protocol !== 'file:') loadPublished(true);
})();

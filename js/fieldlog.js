/* Field Log: daily delivery counts, scout stats (steps, driving time) and a USA map of numbered places.
 * Published data lives in data/fieldlog.json; edits made on the page stay in this browser (localStorage).
 * Places are numbered, never named, and stored rounded to 0.1° (about 10 km). */
(function () {
  'use strict';

  const KEY = 'fitm.fieldlog.v1';
  const PUBLISHED = 'data/fieldlog.json';
  // Map outlines (js/usmap.js, 137 KB) load the first time the map is drawn, not on every visit.
  const MAP = { width: 975, height: 610, states: [], borders: '' };
  let mapLoading = null;
  function ensureMap() {
    if (MAP.states.length) return Promise.resolve();
    if (window.USMAP) { Object.assign(MAP, window.USMAP); return Promise.resolve(); }
    mapLoading = mapLoading || new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = 'js/usmap.js';
      s.onload = () => { Object.assign(MAP, window.USMAP || {}); resolve(); };
      s.onerror = () => { mapLoading = null; reject(new Error('map outlines did not load')); };
      document.head.appendChild(s);
    });
    return mapLoading;
  }
  const SOURCES = { manual: 'Entered daily', screenshot: 'From screenshot', memory: 'From memory' };
  const MAX_ZOOM = 64;

  let ctx = null;
  let meta = {};
  let db = null;   // loaded below, once the helpers exist
  let range = '30';
  let addMode = false;
  let vb = { x: 0, y: 0, w: MAP.width, h: MAP.height };
  let popupFor = null;
  let editingDate = null;

  const $ = s => document.querySelector(s);
  const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  const today = () => new Date().toISOString().slice(0, 10);
  const isDate = d => /^\d{4}-\d{2}-\d{2}$/.test(d || '');
  const int = v => { const n = parseInt(String(v ?? '').replace(/[, ]/g, ''), 10); return Number.isFinite(n) && n >= 0 ? n : null; };
  const round1 = v => Math.round(v * 10) / 10;
  const fmt = n => n == null ? '—' : Math.round(n).toLocaleString('en-US');
  const hours = m => m == null ? '—' : (m / 60).toFixed(1) + ' h';
  db = load();

  /* ---------- storage ---------- */
  function normDay(d) {
    if (!d || !isDate(d.date)) return null;
    const day = {
      date: d.date,
      deliveries: int(d.deliveries ?? d.packages),
      steps: int(d.steps),
      driveMin: int(d.driveMin ?? (d.driveHours != null ? Math.round(parseFloat(d.driveHours) * 60) : null)),
      source: SOURCES[d.source] ? d.source : 'manual',
    };
    if (d.origin) day.origin = d.origin;
    return day.deliveries == null && day.steps == null && day.driveMin == null ? null : day;
  }
  function normPlace(p) {
    if (!p) return null;
    const lat = parseFloat(p.lat), lon = parseFloat(p.lon);
    if (!Number.isFinite(lat) || !Number.isFinite(lon) || lat < 15 || lat > 72 || lon < -180 || lon > -60) return null;
    const place = {
      id: String(p.id || `p${p.n}`),
      n: int(p.n) || 0,
      lat: round1(lat), lon: round1(lon),
      state: String(p.state || '').toUpperCase().slice(0, 2),
      visits: Math.max(1, int(p.visits) || 1),
      first: isDate(p.first) ? p.first : '',
      source: SOURCES[p.source] ? p.source : 'manual',
    };
    if (p.origin) place.origin = p.origin;
    return place;
  }
  function load() {
    const empty = { days: [], places: [], deleted: [] };
    try {
      const d = JSON.parse(localStorage.getItem(KEY) || 'null');
      if (!d) return empty;
      if (d.meta && typeof d.meta === 'object') takeMeta(d.meta, true);
      return {
        days: (d.days || []).map(normDay).filter(Boolean),
        places: (d.places || []).map(normPlace).filter(Boolean),
        deleted: Array.isArray(d.deleted) ? d.deleted : [],
      };
    } catch (e) { console.error(e); return empty; }
  }
  function save() {
    try { localStorage.setItem(KEY, JSON.stringify({ ...db, meta })); }
    catch (e) { ctx && ctx.toast('Could not save: browser storage is full.'); }
  }

  function merge(kind, items, origin) {
    const norm = kind === 'days' ? normDay : normPlace;
    const keyOf = kind === 'days' ? x => x.date : x => x.id;
    const tomb = kind === 'days' ? 'day:' : 'place:';
    let added = 0, updated = 0;
    for (const raw of items || []) {
      const item = norm({ ...raw, origin });
      if (!item) continue;
      if (origin === 'published' && db.deleted.includes(tomb + keyOf(item))) continue;
      if (kind === 'places' && !item.n) item.n = nextNumber();
      if (kind === 'places' && !item.state) item.state = stateAt(item.lon, item.lat);
      const i = db[kind].findIndex(x => keyOf(x) === keyOf(item));
      if (i < 0) { db[kind].push(item); added++; }
      else if (origin !== 'published' || db[kind][i].origin === 'published') {
        if (JSON.stringify(db[kind][i]) !== JSON.stringify(item)) { db[kind][i] = item; updated++; }
      }
    }
    return { added, updated };
  }

  /** Accepts { fieldlog: { days, places } } or { days, places }. */
  function importData(obj, origin = 'local') {
    if (!obj || typeof obj !== 'object') return null;
    const src = obj.fieldlog && typeof obj.fieldlog === 'object' ? obj.fieldlog : obj;
    const hasMeta = takeMeta(src);
    if (!Array.isArray(src.days) && !Array.isArray(src.places)) return hasMeta ? { added: 0, updated: 1, kinds: ['field log summary'] } : null;
    const a = merge('days', src.days, origin), b = merge('places', src.places, origin);
    save();
    return { added: a.added + b.added, updated: a.updated + b.updated, kinds: [`field log days +${a.added}, places +${b.added}`] };
  }
  /* Career baseline and scout summary. Published numbers load on every visit, unless this browser
   * has edited them more recently (editedAt). */
  function takeMeta(src, fromLocal) {
    let got = false;
    const newer = (cur, inc) => fromLocal || !cur || !cur.editedAt || (inc.editedAt && inc.editedAt >= cur.editedAt);
    const num = v => (v == null || v === '' || !Number.isFinite(+v) ? null : +v);
    if (src.career && typeof src.career === 'object' && newer(meta.career, src.career)) {
      const c = src.career;
      meta.career = { editedAt: String(c.editedAt || ''), years: String(c.years || '').slice(0, 12), packagesBefore: num(c.packagesBefore), asOf: isDate(c.asOf) ? c.asOf : '' };
      got = true;
    }
    if (src.scout && typeof src.scout === 'object' && newer(meta.scout, src.scout)) {
      const c = src.scout, pairs = a => (Array.isArray(a) ? a : []).filter(r => Array.isArray(r) && r.length >= 2).map(r => [String(r[0]).slice(0, 20), num(r[1]) || 0]);
      meta.scout = {
        editedAt: String(c.editedAt || ''), asOf: isDate(c.asOf) ? c.asOf : '', note: String(c.note || '').slice(0, 200),
        totalKm: num(c.totalKm), daysRecorded: num(c.daysRecorded), avgKmPerDay: num(c.avgKmPerDay),
        longestDayKm: num(c.longestDayKm), farthestKm: num(c.farthestKm), placesVisited: num(c.placesVisited), stays: num(c.stays),
        byMonth: pairs(c.byMonth), byMode: pairs(c.byMode), milestone: String(c.milestone || '').slice(0, 160),
      };
      got = true;
    }
    return got;
  }
  function exportData() {
    const strip = x => { const { origin, ...rest } = x; return rest; };
    return { fieldlog: { ...meta, days: [...db.days].sort((a, b) => a.date.localeCompare(b.date)).map(strip), places: [...db.places].sort((a, b) => a.n - b.n).map(strip) } };
  }
  async function loadPublished() {
    if (location.protocol === 'file:') return;
    try {
      const res = await fetch(PUBLISHED, { cache: 'no-cache' });
      if (!res.ok) return;
      const r = importData(await res.json(), 'published');
      if (r && (r.added || r.updated)) render();
    } catch (e) { console.warn('Could not load', PUBLISHED, e); }
  }
  function clearAll() { db = { days: [], places: [], deleted: [] }; meta = {}; save(); }

  /* ---------- projection: Albers USA, matching d3.geoAlbersUsa().scale(1300).translate([487.5, 305]) ---------- */
  const RAD = Math.PI / 180, K = 1300, T = [487.5, 305];
  function conic(p0, p1) {
    const sy0 = Math.sin(p0 * RAD), n = (sy0 + Math.sin(p1 * RAD)) / 2, c = 1 + sy0 * (2 * n - sy0), r0 = Math.sqrt(c) / n;
    return {
      f(l, p) { const r = Math.sqrt(c - 2 * n * Math.sin(p)) / n; return [r * Math.sin(l * n), r0 - r * Math.cos(l * n)]; },
      i(x, y) {
        const r0y = r0 - y;
        let l = Math.atan2(x, Math.abs(r0y)) * Math.sign(r0y);
        if (r0y * n < 0) l -= Math.PI * Math.sign(x) * Math.sign(r0y);
        return [l / n, Math.asin(Math.max(-1, Math.min(1, (c - (x * x + r0y * r0y) * n * n) / (2 * n))))];
      },
    };
  }
  function sub(par, rot, center, k, t) {
    const raw = conic(par[0], par[1]);
    const cp = raw.f(center[0] * RAD, center[1] * RAD);
    const wrap = l => { while (l > Math.PI) l -= 2 * Math.PI; while (l < -Math.PI) l += 2 * Math.PI; return l; };
    return {
      f(lon, lat) { const p = raw.f(wrap((lon + rot) * RAD), lat * RAD); return [t[0] + k * (p[0] - cp[0]), t[1] - k * (p[1] - cp[1])]; },
      i(x, y) { const g = raw.i((x - t[0]) / k + cp[0], -(y - t[1]) / k + cp[1]); return [wrap(g[0] - rot * RAD) / RAD, g[1] / RAD]; },
    };
  }
  const L48 = sub([29.5, 45.5], 96, [-0.6, 38.7], K, T);
  const AK = sub([55, 65], 154, [-2, 58.5], 0.35 * K, [T[0] - 0.307 * K, T[1] + 0.201 * K]);
  const HI = sub([8, 18], 157, [-3, 19.9], K, [T[0] - 0.205 * K, T[1] + 0.212 * K]);
  function project(lon, lat) { return (lat >= 51 && lon <= -129 ? AK : lat <= 23.5 && lon <= -154 ? HI : L48).f(lon, lat); }
  function invert(x, y) {
    const xx = (x - T[0]) / K, yy = (y - T[1]) / K;
    const p = yy >= 0.120 && yy < 0.234 && xx >= -0.425 && xx < -0.214 ? AK : yy >= 0.166 && yy < 0.234 && xx >= -0.214 && xx < -0.115 ? HI : L48;
    return p.i(x, y);
  }

  let statePaths = null;
  function stateAt(lon, lat) {
    if (!statePaths) return '';
    const [x, y] = project(lon, lat);
    const svg = statePaths[0] && statePaths[0].ownerSVGElement;
    if (!svg || !svg.createSVGPoint) return '';
    const pt = svg.createSVGPoint(); pt.x = x; pt.y = y;
    const hit = statePaths.find(p => p.isPointInFill && p.isPointInFill(pt));
    if (hit) return hit.dataset.abbr;
    // Rounding can drop a coastal or island point just offshore: take the smallest state box within reach.
    let best = null, bestArea = Infinity;
    statePaths.forEach(p => {
      const b = p.getBBox(), pad = 6;
      if (x >= b.x - pad && x <= b.x + b.width + pad && y >= b.y - pad && y <= b.y + b.height + pad && b.width * b.height < bestArea) { best = p; bestArea = b.width * b.height; }
    });
    return best ? best.dataset.abbr : '';
  }
  function nextNumber() { return db.places.reduce((m, p) => Math.max(m, p.n), 0) + 1; }

  /* ---------- rendering ---------- */
  function daysInRange() {
    const sorted = [...db.days].sort((a, b) => a.date.localeCompare(b.date));
    if (range === 'all' || !sorted.length) return sorted;
    const from = new Date(Date.now() - (parseInt(range, 10) - 1) * 864e5).toISOString().slice(0, 10);
    return sorted.filter(d => d.date >= from);
  }
  function weekStart(d) {
    const dt = new Date(d + 'T00:00:00Z');
    dt.setUTCDate(dt.getUTCDate() - ((dt.getUTCDay() + 6) % 7));
    return dt.toISOString().slice(0, 10);
  }
  /* Up to ~3 months: one bar per day. Longer: weekly totals (steps: daily average for the week). */
  function series(days, field, avg) {
    const vals = days.filter(d => d[field] != null);
    if (vals.length <= 92) return { label: 'Date', rows: vals.map(d => [d.date, d[field]]) };
    const wk = new Map();
    vals.forEach(d => { const k = weekStart(d.date); const w = wk.get(k) || { sum: 0, n: 0 }; w.sum += d[field]; w.n++; wk.set(k, w); });
    return { label: 'Week of', rows: [...wk].map(([k, w]) => [k, avg ? Math.round(w.sum / w.n) : w.sum]) };
  }

  function render() {
    const root = $('#fieldLog');
    if (!root || !$('#view-stats').classList.contains('active')) return;
    const days = daysInRange();
    const sum = f => days.reduce((s, d) => s + (d[f] || 0), 0);
    const cnt = f => days.filter(d => d[f] != null).length;
    const avg = f => cnt(f) ? sum(f) / cnt(f) : null;
    const states = new Set(db.places.map(p => p.state).filter(Boolean));
    const tiles = [
      [fmt(sum('deliveries')), 'Packages delivered'], [fmt(avg('deliveries')), 'Avg packages / day'],
      [fmt(sum('steps')), 'Steps'], [fmt(avg('steps')), 'Avg steps / day'],
      [hours(sum('driveMin')), 'Driving time'], [hours(avg('driveMin')), 'Avg driving / day'],
      [String(days.length), 'Days logged'], [`${db.places.length}`, `Map areas · ${states.size} state${states.size === 1 ? '' : 's'}`],
    ];
    renderCareer();
    $('#flTiles').innerHTML = tiles.map(([n, l]) => `<div class="stat"><div class="num">${esc(n)}</div><div class="label">${esc(l)}</div></div>`).join('');

    const charts = [
      ['Packages delivered', 'deliveries', 'bar', '', false],
      ['Steps', 'steps', 'bar', '', true],
      ['Driving time', 'driveMin', 'area', 'h', false],
    ];
    const grid = $('#flCharts');
    grid.replaceChildren();
    const draws = [];
    charts.forEach(([title, field, type, unit, isAvg]) => {
      const s = series(days, field, isAvg);
      const weekly = s.label === 'Week of';
      const card = document.createElement('article');
      card.className = 'chart-card';
      card.innerHTML = `<header><div><h3></h3><p class="desc"></p></div></header><div class="chart-body"></div>`;
      card.querySelector('h3').textContent = title;
      card.querySelector('.desc').textContent = weekly ? (isAvg ? 'Daily average per week' : 'Weekly totals') : 'Per day';
      const rows = field === 'driveMin' ? s.rows.map(([k, v]) => [k, Math.round(v / 6) / 10]) : s.rows;
      const ds = { columns: [s.label, title], rows, unit };
      const body = card.querySelector('.chart-body');
      grid.appendChild(card);
      draws.push(() => rows.length ? window.Charts.render(body, ds, type) : (body.innerHTML = '<div class="empty">No numbers yet for this range.</div>'));
    });
    requestAnimationFrame(() => draws.forEach(d => d()));

    renderScout(draws);
    renderDays();
    renderMap();
  }

  const KM_MI = 0.621371;
  const tile = (n, l) => `<div class="stat"><div class="num">${esc(n)}</div><div class="label">${esc(l)}</div></div>`;
  const pairText = rows => (rows || []).map(r => `${r[0]}, ${r[1]}`).join('\n');
  const parsePairs = t => String(t || '').split(/\n+/).map(l => l.split(/[,\t]/).map(x => x.trim())).filter(r => r[0] && r[1] && Number.isFinite(+r[1].replace(/[, ]/g, ''))).map(r => [r[0], +r[1].replace(/[, ]/g, '')]);
  function openSummary() {
    const f = $('#sumForm'), c = meta.career || {}, s = meta.scout || {};
    const v = x => (x == null ? '' : x);
    f.packagesBefore.value = v(c.packagesBefore); f.careerAsOf.value = c.asOf || today(); f.years.value = c.years || '';
    ['totalKm', 'daysRecorded', 'avgKmPerDay', 'longestDayKm', 'farthestKm', 'placesVisited', 'stays'].forEach(k => { f[k].value = v(s[k]); });
    f.scoutAsOf.value = s.asOf || today(); f.milestone.value = s.milestone || ''; f.note.value = s.note || '';
    f.byMonth.value = pairText(s.byMonth); f.byMode.value = pairText(s.byMode);
    $('#sumEditor').showModal();
  }
  function saveSummary() {
    const f = $('#sumForm'), now = new Date().toISOString();
    const n = x => { const t = String(x).replace(/[, ]/g, ''); return t === '' ? null : t; };
    takeMeta({
      career: { editedAt: now, packagesBefore: n(f.packagesBefore.value), asOf: f.careerAsOf.value, years: f.years.value.trim() },
      scout: { editedAt: now, asOf: f.scoutAsOf.value, totalKm: n(f.totalKm.value), daysRecorded: n(f.daysRecorded.value), avgKmPerDay: n(f.avgKmPerDay.value),
        longestDayKm: n(f.longestDayKm.value), farthestKm: n(f.farthestKm.value), placesVisited: n(f.placesVisited.value), stays: n(f.stays.value),
        milestone: f.milestone.value.trim(), note: f.note.value.trim(), byMonth: parsePairs(f.byMonth.value), byMode: parsePairs(f.byMode.value) },
    }, true);
    save();
    $('#sumEditor').close();
    ctx && ctx.toast('Summary saved in this browser. Publish to put it on the live site.');
    render();
  }

  function renderCareer() {
    const box = $('#flCareer'), c = meta.career;
    if (!box) return;
    if (!c || c.packagesBefore == null) { box.hidden = true; return; }
    const after = db.days.filter(d => !c.asOf || d.date > c.asOf).reduce((s, d) => s + (d.deliveries || 0), 0);
    box.hidden = false;
    box.innerHTML = tile(`${fmt(c.packagesBefore + after)}+`, 'Lifetime packages delivered') + (c.years ? tile(c.years, 'Years on the route') : '');
  }
  function renderScout(draws) {
    const box = $('#flScout'), s = meta.scout;
    if (!box) return;
    if (!s) { box.hidden = true; return; }
    box.hidden = false;
    const dist = km => (km == null ? '—' : `${fmt(Math.round(km))} km · ${fmt(Math.round(km * KM_MI))} mi`);
    $('#flScoutTiles').innerHTML = [
      tile(dist(s.totalKm), 'Distance tracked'), tile(fmt(s.daysRecorded), 'Days recorded'),
      tile(dist(s.avgKmPerDay), 'Avg per day'), tile(dist(s.longestDayKm), 'Longest day'),
      tile(dist(s.farthestKm), 'Farthest from home'), tile(fmt(s.placesVisited), 'Places visited'),
      tile(fmt(s.stays), 'Stops'),
    ].join('');
    $('#flScoutNote').textContent = [s.milestone, s.note, s.asOf ? `As of ${s.asOf}.` : ''].filter(Boolean).join(' ');
    const grid = $('#flScoutCharts');
    grid.replaceChildren();
    [['Distance by month', 'Month', s.byMonth, 'bar'], ['Distance by mode', 'Mode', s.byMode, 'hbar']].forEach(([title, col, rows, type]) => {
      if (!rows.length) return;
      const card = document.createElement('article');
      card.className = 'chart-card';
      card.innerHTML = '<header><div><h3></h3><p class="desc">Kilometres</p></div></header><div class="chart-body"></div>';
      card.querySelector('h3').textContent = title;
      grid.appendChild(card);
      const body = card.querySelector('.chart-body');
      draws.push(() => window.Charts.render(body, { columns: [col, 'km'], rows, unit: ' km' }, type));
    });
  }

  function renderDays() {
    const sorted = [...db.days].sort((a, b) => b.date.localeCompare(a.date));
    $('#flDaysCount').textContent = `${sorted.length}`;
    const tbody = $('#flDays tbody');
    tbody.innerHTML = sorted.length ? sorted.map(d => `<tr>
      <td>${esc(d.date)}${d.source === 'memory' ? ' <span class="muted" title="Filled in from memory">~</span>' : d.source === 'screenshot' ? ' <span class="muted" title="From a screenshot">▣</span>' : ''}</td>
      <td class="num">${fmt(d.deliveries)}</td><td class="num">${fmt(d.steps)}</td><td class="num">${hours(d.driveMin)}</td>
      <td><button class="btn small" type="button" data-fl-edit="${esc(d.date)}">Edit</button></td></tr>`).join('')
      : '<tr><td colspan="5" class="muted">No days logged yet. Click “+ Log a day”.</td></tr>';
  }

  /* ---------- map ---------- */
  function buildMap() {
    const svg = $('#flMap');
    if (svg.dataset.built) return;
    const NS = 'http://www.w3.org/2000/svg';
    const gStates = document.createElementNS(NS, 'g');
    gStates.setAttribute('class', 'fl-states');
    MAP.states.forEach(s => {
      const p = document.createElementNS(NS, 'path');
      p.setAttribute('d', s.d);
      p.dataset.abbr = s.abbr;
      const t = document.createElementNS(NS, 'title');
      t.textContent = s.name;
      p.appendChild(t);
      gStates.appendChild(p);
    });
    const borders = document.createElementNS(NS, 'path');
    borders.setAttribute('class', 'fl-borders');
    borders.setAttribute('d', MAP.borders);
    const gMarks = document.createElementNS(NS, 'g');
    gMarks.setAttribute('class', 'fl-marks');
    svg.append(gStates, borders, gMarks);
    statePaths = Array.from(gStates.children);
    svg.dataset.built = '1';
    bindMap(svg);
  }

  function pxPerUnit() { const svg = $('#flMap'); return (svg.clientWidth || 800) / vb.w; }

  function clampVb() {
    const minW = MAP.width / MAX_ZOOM;
    vb.w = Math.max(minW, Math.min(MAP.width, vb.w));
    vb.h = vb.w * MAP.height / MAP.width;
    vb.x = Math.max(-vb.w * 0.25, Math.min(MAP.width - vb.w * 0.75, vb.x));
    vb.y = Math.max(-vb.h * 0.25, Math.min(MAP.height - vb.h * 0.75, vb.y));
  }

  function renderMap() {
    if (!MAP.states.length) { ensureMap().then(renderMap, e => console.warn(e.message)); return; }
    buildMap();
    const svg = $('#flMap');
    // places imported while the map wasn't drawn yet get their state now
    let fixed = false;
    db.places.forEach(p => { if (!p.state) { p.state = stateAt(p.lon, p.lat); fixed = fixed || !!p.state; } });
    if (fixed) save();
    clampVb();
    svg.setAttribute('viewBox', `${vb.x} ${vb.y} ${vb.w} ${vb.h}`);
    svg.classList.toggle('adding', addMode);
    $('#flAddPlace').classList.toggle('primary', addMode);
    $('#flAddPlace').textContent = addMode ? 'Tap the map… (cancel)' : '+ Add place';
    $('#flZoomLevel').textContent = `${(MAP.width / vb.w).toFixed(vb.w < MAP.width / 9.5 ? 0 : 1)}×`;

    // state glow: more places, brighter state
    const per = {};
    db.places.forEach(p => { if (p.state) per[p.state] = (per[p.state] || 0) + 1; });
    const max = Math.max(1, ...Object.values(per));
    statePaths.forEach(p => {
      const n = per[p.dataset.abbr] || 0;
      const lvl = n ? Math.min(4, 1 + Math.floor((n / max) * 3.999)) : 0;
      p.setAttribute('class', `s${lvl}`);
      p.firstChild.textContent = `${MAP.states.find(s => s.abbr === p.dataset.abbr).name}: ${n} place${n === 1 ? '' : 's'}`;
    });

    // clusters in screen space so markers keep a constant size while zooming
    const ppu = pxPerUnit(), u = 1 / ppu;
    const pts = db.places.map(p => { const [x, y] = project(p.lon, p.lat); return { p, x, y }; });
    const R = 34;
    const used = new Set(), clusters = [];
    [...pts].sort((a, b) => b.p.visits - a.p.visits).forEach(a => {
      if (used.has(a)) return;
      const members = pts.filter(b => !used.has(b) && Math.hypot((a.x - b.x) * ppu, (a.y - b.y) * ppu) <= R);
      members.forEach(m => used.add(m));
      const x = members.reduce((s, m) => s + m.x, 0) / members.length, y = members.reduce((s, m) => s + m.y, 0) / members.length;
      clusters.push({ x, y, members });
    });
    const g = svg.querySelector('.fl-marks');
    g.innerHTML = clusters.map((c, i) => {
      if (c.members.length === 1) {
        const p = c.members[0].p, r = 9 * u;
        return `<g class="fl-pin${popupFor === p.id ? ' on' : ''}" data-pin="${esc(p.id)}" transform="translate(${c.x} ${c.y})">
          <circle r="${r * 2.2}" class="hit"></circle><circle r="${r}" stroke-width="${1.5 * u}"></circle><text y="${-r - 4 * u}" font-size="${12 * u}" stroke-width="${3 * u}">#${p.n}</text></g>`;
      }
      const r = (13 + 4 * Math.log2(c.members.length)) * u;
      return `<g class="fl-cluster" data-cluster="${i}" transform="translate(${c.x} ${c.y})">
        <circle r="${r * 1.35}" class="halo"></circle><circle r="${r}" stroke-width="${1.5 * u}"></circle><text dy="0.35em" font-size="${13 * u}">${c.members.length}</text></g>`;
    }).join('');
    g._clusters = clusters;
    $('#flMapEmpty').hidden = db.places.length > 0;
    renderPopup();
  }

  function zoomTo(cx, cy, w) {
    vb.w = w; clampVb();
    vb.x = cx - vb.w / 2; vb.y = cy - vb.h / 2;
    renderMap();
  }
  function zoomBy(f, cx = vb.x + vb.w / 2, cy = vb.y + vb.h / 2) {
    const nw = Math.max(MAP.width / MAX_ZOOM, Math.min(MAP.width, vb.w / f));
    const k = nw / vb.w;
    vb.x = cx - (cx - vb.x) * k; vb.y = cy - (cy - vb.y) * k; vb.w = nw;
    renderMap();
  }
  function openCluster(c) {
    const xs = c.members.map(m => m.x), ys = c.members.map(m => m.y);
    const bw = Math.max(...xs) - Math.min(...xs), bh = Math.max(...ys) - Math.min(...ys);
    const cx = (Math.max(...xs) + Math.min(...xs)) / 2, cy = (Math.max(...ys) + Math.min(...ys)) / 2;
    const fit = Math.max(bw * 1.6, bh * 1.6 * MAP.width / MAP.height, MAP.width / MAX_ZOOM);
    zoomTo(cx, cy, Math.min(fit, vb.w / 2.5));
  }

  function renderPopup() {
    const pop = $('#flPopup');
    const p = db.places.find(x => x.id === popupFor);
    if (!p) { pop.hidden = true; return; }
    const svg = $('#flMap');
    const [x, y] = project(p.lon, p.lat);
    const ppu = pxPerUnit();
    pop.innerHTML = `<strong>#${p.n}</strong> <span class="muted">${esc(p.state || '—')}</span>
      <div>${p.visits} visit${p.visits === 1 ? '' : 's'}${p.first ? ` · since ${esc(p.first)}` : ''}</div>
      <div class="row"><button class="btn small" type="button" data-fl-visit="1">+1 visit</button>
      <button class="btn small" type="button" data-fl-visit="-1">−1</button>
      <button class="btn small danger" type="button" data-fl-del-place>Delete</button></div>`;
    const px = (x - vb.x) * ppu, py = (y - vb.y) * ppu;
    if (px < 0 || py < 0 || px > svg.clientWidth || py > svg.clientHeight) { pop.hidden = true; return; }
    pop.hidden = false;
    const sr = svg.getBoundingClientRect(), wr = svg.parentElement.getBoundingClientRect();
    const ox = sr.left - wr.left, oy = sr.top - wr.top;
    const w = pop.offsetWidth, h = pop.offsetHeight;
    pop.classList.toggle('below', py - h - 18 < 0);
    pop.style.left = `${Math.max(w / 2 + 4, Math.min(svg.clientWidth - w / 2 - 4, px)) + ox}px`;
    pop.style.top = `${py + oy}px`;
  }

  function addPlaceAt(mx, my) {
    const [lon, lat] = invert(mx, my);
    if (!Number.isFinite(lon) || !Number.isFinite(lat)) return;
    const rl = round1(lat), ro = round1(lon);
    const state = stateAt(ro, rl) || stateAt(lon, lat);
    if (!state) { ctx.toast('Tap inside the USA to add a place.'); return; }
    const existing = db.places.find(p => p.lat === rl && p.lon === ro);
    if (existing) {
      existing.visits++; delete existing.origin; popupFor = existing.id;
      ctx.toast(`#${existing.n} is already there: added a visit`);
    } else {
      const n = nextNumber();
      const p = normPlace({ id: `p${n}-${Date.now().toString(36)}`, n, lat: rl, lon: ro, state, visits: 1, first: today(), source: 'manual' });
      db.places.push(p); popupFor = p.id;
      ctx.toast(`Added place #${n} (${state})`);
    }
    addMode = false;
    save(); render();
  }

  function bindMap(svg) {
    const toMap = (cx, cy) => { const r = svg.getBoundingClientRect(); return [vb.x + (cx - r.left) / r.width * vb.w, vb.y + (cy - r.top) / r.height * vb.h]; };
    const ptrs = new Map();
    let drag = null, pinch = null, moved = false;
    svg.addEventListener('pointerdown', e => {
      svg.setPointerCapture(e.pointerId);
      ptrs.set(e.pointerId, { x: e.clientX, y: e.clientY });
      moved = false;
      if (ptrs.size === 1) drag = { x: e.clientX, y: e.clientY, vx: vb.x, vy: vb.y };
      if (ptrs.size === 2) {
        const [a, b] = [...ptrs.values()];
        pinch = { d: Math.hypot(a.x - b.x, a.y - b.y), w: vb.w, c: toMap((a.x + b.x) / 2, (a.y + b.y) / 2) };
        drag = null;
      }
    });
    svg.addEventListener('pointermove', e => {
      if (!ptrs.has(e.pointerId)) return;
      ptrs.set(e.pointerId, { x: e.clientX, y: e.clientY });
      const r = svg.getBoundingClientRect();
      if (pinch && ptrs.size === 2) {
        const [a, b] = [...ptrs.values()];
        const d = Math.hypot(a.x - b.x, a.y - b.y);
        const nw = Math.max(MAP.width / MAX_ZOOM, Math.min(MAP.width, pinch.w * pinch.d / Math.max(d, 1)));
        const mid = [(a.x + b.x) / 2, (a.y + b.y) / 2];
        vb.w = nw; vb.h = nw * MAP.height / MAP.width;
        vb.x = pinch.c[0] - (mid[0] - r.left) / r.width * vb.w;
        vb.y = pinch.c[1] - (mid[1] - r.top) / r.height * vb.h;
        moved = true; renderMap();
      } else if (drag) {
        const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
        if (Math.abs(dx) + Math.abs(dy) > 4) moved = true;
        if (moved) { vb.x = drag.vx - dx / r.width * vb.w; vb.y = drag.vy - dy / r.height * vb.h; renderMap(); }
      }
    });
    const end = e => {
      const wasTap = ptrs.size === 1 && !moved && !pinch;
      ptrs.delete(e.pointerId);
      if (ptrs.size < 2) pinch = null;
      if (!ptrs.size) drag = null;
      if (!wasTap || e.type === 'pointercancel') return;
      const t = document.elementFromPoint(e.clientX, e.clientY);
      const pin = t && t.closest('[data-pin]'), cl = t && t.closest('[data-cluster]');
      if (pin) { popupFor = popupFor === pin.dataset.pin ? null : pin.dataset.pin; renderMap(); return; }
      if (cl) { popupFor = null; openCluster(svg.querySelector('.fl-marks')._clusters[+cl.dataset.cluster]); return; }
      if (addMode) { const [mx, my] = toMap(e.clientX, e.clientY); addPlaceAt(mx, my); return; }
      if (popupFor) { popupFor = null; renderMap(); }
    };
    svg.addEventListener('pointerup', end);
    svg.addEventListener('pointercancel', end);
    svg.addEventListener('wheel', e => {
      e.preventDefault();
      const [cx, cy] = toMap(e.clientX, e.clientY);
      zoomBy(e.deltaY < 0 ? 1.35 : 1 / 1.35, cx, cy);
    }, { passive: false });
    svg.addEventListener('dblclick', e => { const [cx, cy] = toMap(e.clientX, e.clientY); zoomBy(2, cx, cy); });
  }

  /* ---------- day editor ---------- */
  function openDay(date) {
    const f = $('#dayForm');
    f.reset();
    const d = date ? db.days.find(x => x.date === date) : null;
    editingDate = d ? d.date : null;
    $('#dayTitle').textContent = d ? `Edit ${d.date}` : 'Log a day';
    f.date.value = d ? d.date : today();
    f.deliveries.value = d && d.deliveries != null ? d.deliveries : '';
    f.steps.value = d && d.steps != null ? d.steps : '';
    f.driveH.value = d && d.driveMin != null ? Math.floor(d.driveMin / 60) : '';
    f.driveM.value = d && d.driveMin != null ? d.driveMin % 60 : '';
    f.source.value = d ? d.source : 'manual';
    $('#dayDelete').style.display = d ? '' : 'none';
    $('#dayEditor').showModal();
    (d ? f.deliveries : f.deliveries).focus();
  }
  function saveDay() {
    const f = $('#dayForm');
    if (!isDate(f.date.value)) { ctx.toast('Pick a date'); return false; }
    const h = int(f.driveH.value), m = int(f.driveM.value);
    const day = normDay({
      date: f.date.value, deliveries: f.deliveries.value, steps: f.steps.value,
      driveMin: h == null && m == null ? null : (h || 0) * 60 + (m || 0), source: f.source.value,
    });
    if (!day) { ctx.toast('Enter at least one number'); return false; }
    if (editingDate && editingDate !== day.date) db.days = db.days.filter(x => x.date !== editingDate);
    const prev = db.days.find(x => x.date === day.date);
    if (prev && !editingDate) {   // merge into an existing day rather than wiping fields left blank
      ['deliveries', 'steps', 'driveMin'].forEach(k => { if (day[k] == null) day[k] = prev[k]; });
    }
    db.days = db.days.filter(x => x.date !== day.date);
    db.days.push(day);
    db.deleted = db.deleted.filter(x => x !== 'day:' + day.date);
    save(); render();
    ctx.toast(`Saved ${day.date}`);
    return true;
  }

  /* Paste lines like: 2026-12-18, 184, 21450, 7:45   (date, packages, steps, driving h:mm or hours) */
  function pasteDays() {
    const text = $('#dayPasteText').value;
    const source = $('#dayPasteSource').value;
    let ok = 0, bad = 0;
    text.split(/\r?\n/).map(l => l.trim()).filter(Boolean).forEach(line => {
      const c = line.split(/\s*[,\t;]\s*|\s{2,}/);
      if (!isDate(c[0])) { if (!/^date/i.test(c[0])) bad++; return; }
      let drive = null;
      if (c[3]) drive = /:/.test(c[3]) ? (int(c[3].split(':')[0]) || 0) * 60 + (int(c[3].split(':')[1]) || 0) : Math.round(parseFloat(c[3]) * 60);
      const day = normDay({ date: c[0], deliveries: c[1], steps: c[2], driveMin: Number.isFinite(drive) ? drive : null, source });
      if (!day) { bad++; return; }
      const prev = db.days.find(x => x.date === day.date);
      if (prev) ['deliveries', 'steps', 'driveMin'].forEach(k => { if (day[k] == null) day[k] = prev[k]; });
      db.days = db.days.filter(x => x.date !== day.date);
      db.days.push(day); ok++;
    });
    save(); render();
    ctx.toast(`${ok} day${ok === 1 ? '' : 's'} saved${bad ? `, ${bad} line${bad === 1 ? '' : 's'} skipped` : ''}`);
    return ok > 0;
  }

  function bind() {
    $('#flRange').addEventListener('change', e => { range = e.target.value; render(); });
    $('#flLogDay').addEventListener('click', () => openDay(null));
    $('#flSummary').addEventListener('click', openSummary);
    $('#sumForm').addEventListener('submit', e => { e.preventDefault(); saveSummary(); });
    $('#sumCancel').addEventListener('click', () => $('#sumEditor').close());
    $('#flPaste').addEventListener('click', () => { $('#dayPasteText').value = ''; $('#dayPaste').showModal(); });
    $('#flExport').addEventListener('click', () => ctx.download(`fieldlog-${today()}.json`, JSON.stringify(exportData(), null, 2), 'application/json'));
    $('#flDays').addEventListener('click', e => { const b = e.target.closest('[data-fl-edit]'); if (b) openDay(b.dataset.flEdit); });
    $('#dayForm').addEventListener('submit', e => { e.preventDefault(); if (saveDay()) $('#dayEditor').close(); });
    $('#dayCancel').addEventListener('click', () => $('#dayEditor').close());
    $('#dayDelete').addEventListener('click', () => {
      if (!editingDate || !confirm(`Delete ${editingDate}?`)) return;
      db.days = db.days.filter(x => x.date !== editingDate);
      db.deleted.push('day:' + editingDate);
      save(); $('#dayEditor').close(); render();
    });
    $('#dayPasteForm').addEventListener('submit', e => { e.preventDefault(); if (pasteDays()) $('#dayPaste').close(); });
    $('#dayPasteCancel').addEventListener('click', () => $('#dayPaste').close());
    $('#flAddPlace').addEventListener('click', () => { addMode = !addMode; popupFor = null; renderMap(); });
    $('#flZoomIn').addEventListener('click', () => zoomBy(2));
    $('#flZoomOut').addEventListener('click', () => zoomBy(0.5));
    $('#flZoomReset').addEventListener('click', () => { vb = { x: 0, y: 0, w: MAP.width, h: MAP.height }; popupFor = null; renderMap(); });
    $('#flPopup').addEventListener('click', e => {
      const p = db.places.find(x => x.id === popupFor);
      if (!p) return;
      const v = e.target.closest('[data-fl-visit]');
      if (v) { p.visits = Math.max(1, p.visits + parseInt(v.dataset.flVisit, 10)); delete p.origin; save(); render(); return; }
      if (e.target.closest('[data-fl-del-place]') && confirm(`Delete place #${p.n}?`)) {
        db.places = db.places.filter(x => x.id !== p.id);
        db.deleted.push('place:' + p.id);
        popupFor = null; save(); render();
      }
    });
    let rt;
    window.addEventListener('resize', () => { clearTimeout(rt); rt = setTimeout(render, 200); });
  }

  function init(context) {
    ctx = context;
    bind();
    return loadPublished();
  }

  window.FieldLog = { init, render, importData, exportData, clearAll, project, invert, stateAt };
})();

/* Photography: gear timeline, shooting stats and custom film-simulation recipes, from data/photo.json. */
(function () {
  'use strict';
  const $ = s => document.querySelector(s);
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  const fmt = n => (Number.isFinite(n) ? n.toLocaleString('en-US') : '—');
  let data = { cookbook: '', since: '', images: null, recipesMade: null, gear: [], recipes: [] };
  let tab = 'gear';
  let failed = false;

  let live = null, draft = null;   // the published file, and the owner's draft shown as a preview (js/pageedit.js)
  function use(d) {
    data = {
      cookbook: (() => { try { const u = new URL(String(d.cookbook || '')); return u.protocol === 'https:' ? u.href : ''; } catch (e) { return ''; } })(),
      since: /^\d{4}-\d{2}$/.test(d.since) ? d.since : '',
      images: Number.isFinite(+d.images) && d.images !== null && d.images !== '' ? +d.images : null,
      recipesMade: Number.isFinite(+d.recipesMade) && d.recipesMade !== null && d.recipesMade !== '' ? +d.recipesMade : null,
      gear: (Array.isArray(d.gear) ? d.gear : []).filter(g => g && g.body).map(g => ({ brand: String(g.brand || ''), body: String(g.body), status: g.status === 'current' ? 'current' : 'sold', note: String(g.note || '') })),
      recipes: (Array.isArray(d.recipes) ? d.recipes : []).filter(r => r && r.name).map(r => ({ name: String(r.name), base: String(r.base || ''), note: String(r.note || ''), settings: r.settings && typeof r.settings === 'object' ? Object.entries(r.settings).map(([k, v]) => [String(k), String(v)]) : [] })),
    };
  }
  function apply() {
    if (draft || live) use(draft || live);
    if ($('#view-photo').classList.contains('active')) render();
  }
  async function load() {
    if (location.protocol === 'file:') return;
    try {
      const res = await fetch('data/photo.json', { cache: 'no-cache' });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      live = await res.json();
      failed = false;
    } catch (e) { failed = true; console.warn('Could not load data/photo.json', e); }
    apply();
  }
  /** Owner mode: show a draft (or null for the live version). */
  function preview(d) { draft = d && typeof d === 'object' ? d : null; apply(); }

  function months() {
    if (!data.since) return null;
    const [y, m] = data.since.split('-').map(Number), now = new Date();
    return Math.max(1, (now.getFullYear() - y) * 12 + now.getMonth() + 1 - m);
  }
  const sinceLabel = () => data.since ? new Date(data.since + '-15').toLocaleDateString('en-US', { month: 'long', year: 'numeric' }) : '—';

  function renderGear() {
    const box = $('#photoGear');
    if (!data.gear.length) { box.innerHTML = failed ? '<p class="empty" role="status">This section could not load. Check your connection, then reload the page.</p>' : '<p class="empty">No gear listed yet.</p>'; return; }
    box.innerHTML = `<ol class="gear-line">${data.gear.map((g, i) => `
      <li class="gear-item ${g.status}">
        <span class="gear-n">${i + 1}</span>
        <div><div class="gear-body"><span class="gear-brand">${esc(g.brand)}</span> ${esc(g.body)}</div>
        <div class="gear-meta">${g.status === 'current' ? '<span class="badge">In the bag</span>' : 'Sold'}${g.note ? ' · ' + esc(g.note) : ''}</div></div>
      </li>`).join('')}</ol>`;
  }
  function renderStats() {
    const brands = new Set(data.gear.map(g => g.brand).filter(Boolean));
    const tile = (n, l) => `<div class="stat"><div class="num">${esc(n)}</div><div class="label">${esc(l)}</div></div>`;
    const mo = months();
    $('#photoStats').innerHTML = [
      tile(data.images != null ? `${fmt(data.images)}+` : '—', 'Images taken'),
      tile(sinceLabel(), 'Shooting since'),
      tile(mo != null ? `${mo}` : '—', 'Months behind the lens'),
      tile(mo && data.images ? `~${fmt(Math.round(data.images / (mo * 30.4)))}` : '—', 'Frames per day, average'),
      tile(String(brands.size), 'Camera brands'),
      tile(String(data.gear.length), 'Camera bodies'),
      tile(fmt(Math.max(data.recipesMade || 0, data.recipes.length)), 'Custom film recipes'),
    ].join('');
  }
  function renderRecipes() {
    const box = $('#photoRecipes'), made = Math.max(data.recipesMade || 0, data.recipes.length);
    const cards = data.recipes.map(r => `
      <article class="recipe-card">
        <h4>${esc(r.name)}</h4>
        ${r.base ? `<p class="recipe-base">Base: ${esc(r.base)}</p>` : ''}
        ${r.settings.length ? `<dl>${r.settings.map(([k, v]) => `<dt>${esc(k)}</dt><dd>${esc(v)}</dd>`).join('')}</dl>` : ''}
        ${r.note ? `<p class="muted">${esc(r.note)}</p>` : ''}
      </article>`).join('');
    const pending = made - data.recipes.length;
    if (data.cookbook) {
      if (box.dataset.src === data.cookbook) return;   // keep the loaded cookbook
      box.innerHTML = `<p class="muted">${made} custom film simulations for Fujifilm X-Trans, from The JPEG Alchemist Cookbook.</p>
        <div class="embed-frame cookbook-frame"></div>
        <p><a class="btn primary" target="_blank" rel="noopener noreferrer">Open the cookbook ↗</a></p>`;
      box.querySelector('a').href = data.cookbook;
      const f = document.createElement('iframe');
      f.src = data.cookbook; f.title = 'The JPEG Alchemist Cookbook'; f.loading = 'lazy';
      f.setAttribute('referrerpolicy', 'strict-origin-when-cross-origin');
      // The cookbook lives on the same github.io origin as this site. Without allow-same-origin it runs as an
      // opaque origin, so it cannot read this site's storage (where owner mode keeps its token).
      f.setAttribute('sandbox', 'allow-scripts allow-popups allow-popups-to-escape-sandbox allow-forms allow-downloads');
      box.querySelector('.cookbook-frame').appendChild(f);
      box.dataset.src = data.cookbook;
      return;
    }
    delete box.dataset.src;   // the cookbook is gone (a preview without it): load it afresh if it comes back
    box.innerHTML = (cards ? `<div class="recipe-grid">${cards}</div>` : '') +
      (pending > 0 ? `<p class="empty">${pending} of ${made} custom film simulations, built for Fujifilm X-Trans sensors, are still to be written up here.</p>` : '');
  }

  function setTab(t) { if (['gear', 'stats', 'recipes'].includes(t)) tab = t; render(); }
  function render() {
    document.querySelectorAll('[data-photo]').forEach(b => { const on = b.dataset.photo === tab; b.classList.toggle('active', on); b.setAttribute('aria-selected', on); });
    $('#photoGear').hidden = tab !== 'gear'; $('#photoStats').hidden = tab !== 'stats'; $('#photoRecipes').hidden = tab !== 'recipes';
    if (tab === 'gear') renderGear(); else if (tab === 'stats') renderStats(); else renderRecipes();
  }
  function init() {
    document.querySelectorAll('[data-photo]').forEach(b => b.addEventListener('click', () => setTab(b.dataset.photo)));
    window.Photo.ready = load();
    return window.Photo.ready;
  }
  window.Photo = { init, render, setTab, preview, snapshot: () => JSON.parse(JSON.stringify((window.Owner?.isOn() && draft) || live || {})) };
})();

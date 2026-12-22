/* Forum: boards, pinned operator posts (announcements, policies, events) and the Panic Room notice, from data/forum.json. */
(function () {
  'use strict';
  const $ = s => document.querySelector(s);
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  const ACK = 'fitm.forum.panicAck';
  let md = s => `<p>${esc(s)}</p>`;
  let data = { engine: {}, boards: [], posts: [], events: [] };
  let board = null;
  let failed = false;

  const isDate = v => /^\d{4}-\d{2}-\d{2}$/.test(v);
  const dateLabel = v => (isDate(v) ? new Date(v + 'T12:00:00').toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }) : '');
  const slug = v => String(v || '').toLowerCase().replace(/[^a-z0-9-]/g, '').slice(0, 40);

  let live = null, draft = null;   // the published file, and the owner's draft shown as a preview (js/pageedit.js)
  function use(d) {
    data = {
      engine: d.engine && typeof d.engine === 'object' ? d.engine : {},
      boards: (Array.isArray(d.boards) ? d.boards : []).filter(b => b && b.id && b.name).map(b => ({
        id: slug(b.id), name: String(b.name).slice(0, 60), tag: String(b.tag || '').slice(0, 60), blurb: String(b.blurb || '').slice(0, 400),
        access: ['owner', 'gated'].includes(b.access) ? b.access : 'open',
      })),
      posts: (Array.isArray(d.posts) ? d.posts : []).filter(p => p && p.title && p.board).map(p => ({
        id: slug(p.id || p.title), board: slug(p.board), title: String(p.title).slice(0, 140), body: String(p.body || '').slice(0, 20000),
        date: isDate(p.date) ? p.date : '', pinned: !!p.pinned,
      })),
      events: (Array.isArray(d.events) ? d.events : []).filter(e => e && e.title && isDate(e.date)).map(e => ({
        date: e.date, title: String(e.title).slice(0, 140), where: String(e.where || '').slice(0, 140), note: String(e.note || '').slice(0, 2000),
      })).sort((a, b) => a.date.localeCompare(b.date)),
    };
  }
  function apply() {
    if (draft || live) use(draft || live);
    if ($('#view-forum').classList.contains('active')) render();
  }
  async function load() {
    if (location.protocol === 'file:') return;
    try {
      const res = await fetch('data/forum.json', { cache: 'no-cache' });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      live = await res.json();
      failed = false;
    } catch (e) { failed = true; console.warn('Could not load data/forum.json', e); }
    apply();
  }
  /** Owner mode: show a draft (or null for the live version). */
  function preview(d) { draft = d && typeof d === 'object' ? d : null; apply(); }

  const postsFor = id => data.posts.filter(p => p.board === id).sort((a, b) => (b.pinned - a.pinned) || b.date.localeCompare(a.date));
  const acked = () => localStorage.getItem(ACK) === '1';

  function crisisStrip() {
    return `<div class="crisis-strip" role="note"><strong>In danger or overdosing? Call 911.</strong>
      <span>Crisis line: call or text <a href="tel:988">988</a></span>
      <span>SAMHSA: <a href="tel:18006624357">1-800-662-4357</a></span>
      <span>Never Use Alone: <a href="tel:18004843731">1-800-484-3731</a></span></div>`;
  }

  function renderBoards() {
    const upcoming = data.events.filter(e => e.date >= new Date().toISOString().slice(0, 10));
    $('#forumBody').innerHTML = `<div class="board-grid">${data.boards.map(b => {
      const n = postsFor(b.id).length + (b.id === 'events' ? upcoming.length : 0);
      const badge = b.access === 'owner' ? '<span class="badge">Operator posts</span>' : b.access === 'gated' ? '<span class="badge warn">Read the notice first</span>' : '';
      return `<button type="button" class="board-card${b.access === 'gated' ? ' gated' : ''}" data-board="${esc(b.id)}">
        <span class="board-tag">${esc(b.tag)}</span>
        <span class="board-name">${esc(b.name)}</span>
        <span class="board-blurb">${esc(b.blurb)}</span>
        <span class="board-meta">${badge}<span>${n ? `${n} pinned` : 'No posts yet'}</span></span>
      </button>`;
    }).join('')}</div>`;
  }

  function threadsPanel(b) {
    if (b.access === 'owner') return `<p class="muted forum-replies">Replies open when threads go live.</p>`;
    return `<div class="panel threads-soon"><h3>Threads</h3><p class="muted">${esc(data.engine.note || 'Threads open soon.')}</p></div>`;
  }

  function renderBoard(b) {
    const gated = b.access === 'gated';
    const head = `<div class="row board-head"><button class="btn small" type="button" id="forumBack">◀ All boards</button><span class="board-tag">${esc(b.tag)}</span></div>
      <h3 class="board-title">${esc(b.name)}</h3><p class="hint">${esc(b.blurb)}</p>`;
    if (gated && !acked()) {
      const notice = postsFor(b.id)[0];
      $('#forumBody').innerHTML = `${head}${crisisStrip()}
        <div class="panel gate">${notice ? `<h3>${esc(notice.title)}</h3><div class="md">${md(notice.body)}</div>` : ''}
          <label class="gate-check"><input type="checkbox" id="gateOk"> I understand this is peer support, not professional help or a crisis service.</label>
          <button class="btn primary" type="button" id="gateEnter" disabled>Enter the Panic Room</button></div>`;
      return;
    }
    const posts = postsFor(b.id);
    const events = b.id === 'events' ? data.events : null;
    $('#forumBody').innerHTML = `${head}${gated ? crisisStrip() : ''}
      ${events ? `<div class="panel"><h3>Upcoming</h3>${events.length ? `<ul class="event-list">${events.map(e => `<li><span class="event-date">${esc(dateLabel(e.date))}</span><div><strong>${esc(e.title)}</strong>${e.where ? ` · ${esc(e.where)}` : ''}${e.note ? `<div class="md">${md(e.note)}</div>` : ''}</div></li>`).join('')}</ul>` : '<p class="empty">Nothing on the calendar yet.</p>'}</div>` : ''}
      ${posts.length ? `<div class="forum-posts">${posts.map((p, i) => `<details class="forum-post"${i === 0 || !p.pinned ? ' open' : ''}>
        <summary>${p.pinned ? '<span class="pin">PINNED</span>' : ''}<span class="post-title">${esc(p.title)}</span><span class="post-date">${esc(dateLabel(p.date))}</span></summary>
        <div class="md">${md(p.body)}</div></details>`).join('')}</div>` : ''}
      ${threadsPanel(b)}`;
  }

  function render() {
    if (failed && !data.boards.length) { $('#forumBody').innerHTML = '<p class="empty" role="status">The forum could not load. Check your connection, then reload the page.</p>'; return; }
    const b = board && data.boards.find(x => x.id === board);
    if (b) renderBoard(b); else renderBoards();
  }
  function open(id) { board = id ? slug(id) : null; render(); const s = $('#screen'); if (s) s.scrollTop = 0; }

  function init(opts) {
    if (opts && opts.markdown) md = opts.markdown;
    $('#forumBody').addEventListener('click', ev => {
      const card = ev.target.closest('.board-card');
      if (card) { open(card.dataset.board); return; }
      if (ev.target.closest('#forumBack')) { open(null); return; }
      if (ev.target.closest('#gateEnter')) { localStorage.setItem(ACK, '1'); render(); }
    });
    $('#forumBody').addEventListener('change', ev => {
      if (ev.target.id === 'gateOk') $('#gateEnter').disabled = !ev.target.checked;
    });
    load();
  }

  document.addEventListener('click', ev => {
    const a = ev.target.closest('[data-fineprint]');
    if (a) { board = 'fine-print'; if (location.hash === '#forum') { ev.preventDefault(); render(); } }
  });
  window.Forum = { init, render, open, preview };
})();

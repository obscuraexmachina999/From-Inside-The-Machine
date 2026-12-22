/* On Air: a programmable television.
 * Programming lives in data/tv.json: channels in order, each with a name, on/off, a rotation and its programs
 * (YouTube videos with a title and description). Visitors switch channels and read what is on; nothing they do
 * changes the programming. Videos load only when pressed, from youtube-nocookie.com, built from the video id alone.
 *
 * Each channel plays only its own on-air program (looped); playback never crosses into another channel.
 * Rotation: `onAir` names a program by id. "manual" (on demand) channels stay on it until the owner changes it.
 * "weekly" channels show it in the week of `since` (a Monday, UTC) and move one program on every Monday 00:00 UTC
 * after that, the same for every visitor. Edits re-anchor a channel so that adding, removing or reordering other
 * programs never changes what is on air.
 *
 * Owner mode: programming is edited as a draft in this browser and shown on the set as a preview. Publishing goes
 * through the reviewed GitHub workflow (js/owner.js) as data/tv.json. Programs that are replaced or removed go to a
 * private archive in this browser (never published; included in the owner's JSON backup) for reuse.
 * Every write to browser storage is checked: a change that could not be saved is undone on screen and reported.
 * If data/tv.json cannot be loaded, the set falls back to the featured videos in data/links.json. */
(function () {
  'use strict';
  const $ = s => document.querySelector(s);
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  const K_DRAFT = 'fitm.tv.v1', K_ARCHIVE = 'fitm.tv.archive', K_SHUFFLE = 'fitm.tube.shuffle';
  const LIMITS = { channels: 24, programs: 24, name: 40, title: 100, description: 500, archive: 500 };
  const ROTATIONS = { weekly: 'Weekly (changes every Monday, UTC)', manual: 'On demand (stays until you change it)' };

  let ctx = null;
  let channelUrl_ = '', handle = '';
  let published = { channels: [], updatedAt: '' };
  let local = null;              // owner's draft: { channels, base, baseUpdatedAt, editedAt, publishedAt }; base = the live programming it started from
  let showLive = false;          // owner: show the published programming instead of the draft
  let current = 0, currentId = '';   // the channel on the set: its id is what is kept, the index follows it
  let playing = '';              // what the player holds: channel, program and link, so the captions always match it
  let tuned = false, loaded = false;
  let shuffle = localStorage.getItem(K_SHUFFLE) !== 'off';
  let dialogState = null;        // { mode: 'add' | 'edit', ch, prog }

  const owner = () => !!(window.Owner && window.Owner.isOn());

  /* ---------- validation ---------- */
  function channelUrl(v) {
    try {
      const u = new URL(String(v || '').trim());
      if (u.protocol !== 'https:' || !/(^|\.)youtube\.com$/.test(u.hostname)) return '';
      const m = u.pathname.match(/^\/(@[\w.-]{2,60}|channel\/UC[\w-]{20,30}|c\/[\w.-]{2,60})\/?$/);
      return m ? `https://www.youtube.com/${m[1]}` : '';
    } catch (e) { return ''; }
  }
  /** The 11-character id of a YouTube video link (watch, youtu.be, shorts, live, embed), or ''. Nothing else is accepted. */
  function videoId(v) {
    try {
      const u = new URL(String(v || '').trim());
      if (u.protocol !== 'https:' || u.username || u.password || (u.port && u.port !== '443')) return '';
      let id = '';
      if (u.hostname === 'youtu.be') id = u.pathname.slice(1);
      else if (/^(www\.|m\.)?youtube\.com$/.test(u.hostname) || u.hostname === 'www.youtube-nocookie.com') id = u.searchParams.get('v') || (u.pathname.match(/^\/(?:shorts|live|embed)\/([\w-]+)\/?$/) || [])[1] || '';
      return /^[\w-]{11}$/.test(id) ? id : '';
    } catch (e) { return ''; }
  }
  const watchUrl = id => `https://www.youtube.com/watch?v=${id}`;
  const clean = (s, n) => String(s == null ? '' : s).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '').trim().slice(0, n);
  const newId = p => `${p}${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
  const validDay = s => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && !isNaN(Date.parse(`${s}T00:00:00Z`));
  const clone = v => JSON.parse(JSON.stringify(v));
  const sameChannels = (a, b) => JSON.stringify(normChannels(a)) === JSON.stringify(normChannels(b));
  const slugId = s => String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40);

  function normProgram(p) {
    if (!p || typeof p !== 'object') return null;
    const id = videoId(p.url);
    if (!id) return null;
    return { id: slugId(p.id) || newId('p'), url: watchUrl(id), title: clean(p.title, LIMITS.title) || 'Untitled program', description: clean(p.description, LIMITS.description) };
  }
  function normChannel(c) {
    if (!c || typeof c !== 'object') return null;
    const seen = new Set();
    const programs = (Array.isArray(c.programs) ? c.programs : []).map(normProgram).filter(p => p && !seen.has(p.id) && seen.add(p.id)).slice(0, LIMITS.programs);
    // onAir names a program by id (an older numeric position is read once and turned into the id).
    let air = typeof c.onAir === 'string' ? slugId(c.onAir) : (Number.isInteger(c.onAir) && programs[c.onAir] ? programs[c.onAir].id : '');
    if (!programs.some(p => p.id === air)) air = programs.length ? programs[0].id : '';
    const rotation = c.rotation === 'weekly' ? 'weekly' : 'manual';
    const since = rotation === 'weekly' && validDay(c.since) ? c.since : '';
    return { id: slugId(c.id) || newId('ch'), name: clean(c.name, LIMITS.name) || 'Untitled channel', enabled: c.enabled !== false, rotation, onAir: air, ...(since ? { since } : {}), programs };
  }
  function normChannels(list) {
    const seen = new Set();
    return (Array.isArray(list) ? list : []).map(normChannel).filter(c => c && !seen.has(c.id) && seen.add(c.id)).slice(0, LIMITS.channels);
  }

  /* ---------- rotation ---------- */
  const WEEK = 7 * 864e5, MONDAY0 = 4 * 864e5;   // 1970-01-05 was a Monday
  const weekNumber = (date = new Date()) => Math.floor((date.getTime() - MONDAY0) / WEEK);
  const mondayOf = (date = new Date()) => new Date(MONDAY0 + weekNumber(date) * WEEK).toISOString().slice(0, 10);
  /** Which program is on air on a channel at a given time: the named program, moved on once per week since `since` on weekly channels. */
  function programIndex(ch, date = new Date()) {
    const n = ch.programs.length;
    if (!n) return -1;
    const at = Math.max(0, ch.programs.findIndex(p => p.id === ch.onAir));
    if (ch.rotation !== 'weekly') return at;
    const k = weekNumber(date) - (ch.since ? weekNumber(new Date(`${ch.since}T00:00:00Z`)) : 0);
    return (((at + k) % n) + n) % n;
  }
  const onAir = (ch, date) => ch.programs[programIndex(ch, date)] || null;
  /** Put a program on air now. A weekly channel shows it this week and moves on from it next Monday. */
  function setOnAir(ch, pid, date = new Date()) {
    ch.onAir = pid || '';
    if (ch.rotation === 'weekly' && pid) ch.since = mondayOf(date); else delete ch.since;
  }
  const showing = (chans, date) => new Map(chans.map(c => [c.id, (onAir(c, date) || {}).id || '']));
  /** After an edit, every channel not explicitly changed keeps the program it was showing, however its list moved. */
  function keepOnAir(was, chans, explicit, date = new Date()) {
    for (const ch of chans) {
      if (explicit && explicit.has(ch.id)) continue;
      const pid = was.get(ch.id);
      if (pid && ch.programs.some(p => p.id === pid) && (onAir(ch, date) || {}).id !== pid) setOnAir(ch, pid, date);
    }
    return chans;
  }

  /* ---------- what the set shows ---------- */
  const previewing = () => owner() && !!local && !showLive;
  const programming = () => (previewing() ? local.channels : published.channels);
  const visible = () => programming().filter(c => c.enabled && c.programs.length);

  /* ---------- storage (owner only) ---------- */
  function loadDraft() {
    try {
      const d = JSON.parse(localStorage.getItem(K_DRAFT) || 'null');
      return d && Array.isArray(d.channels) ? { channels: normChannels(d.channels), base: Array.isArray(d.base) ? normChannels(d.base) : null, baseUpdatedAt: String(d.baseUpdatedAt || ''), editedAt: String(d.editedAt || ''), publishedAt: String(d.publishedAt || '') } : null;
    } catch (e) { return null; }
  }
  function writeDraft(d) {
    try { localStorage.setItem(K_DRAFT, JSON.stringify(d)); return true; } catch (e) { return false; }
  }
  function saveDraft() {
    local.editedAt = new Date().toISOString();
    if (writeDraft(local)) return true;
    if (ctx) ctx.toast('Browser storage is full: that programming change was NOT saved and has been undone. Free up space or download a JSON backup, then try again.');
    return false;
  }
  function draft() {
    if (!local) local = { channels: clone(published.channels), base: clone(published.channels), baseUpdatedAt: published.updatedAt, editedAt: '', publishedAt: '' };
    return local;
  }
  const editing = () => (local || published).channels;   // read-only view for the editor; draft() starts a draft only when something changes
  function archive() {
    try { const a = JSON.parse(localStorage.getItem(K_ARCHIVE) || '[]'); return Array.isArray(a) ? a.filter(x => x && videoId(x.url)) : []; } catch (e) { return []; }
  }
  /** Keep a program that is leaving a channel, so it can be reused. One record per video and text. False if it could not be stored. */
  function toArchive(p, ch) {
    if (!p) return;
    const rec = { url: p.url, title: p.title, description: p.description, channel: ch ? ch.name : '', archivedAt: new Date().toISOString() };
    const list = archive().filter(x => !(x.url === rec.url && x.title === rec.title && x.description === rec.description));
    list.unshift(rec);
    try { localStorage.setItem(K_ARCHIVE, JSON.stringify(list.slice(0, LIMITS.archive))); return true; }
    catch (e) { if (ctx) ctx.toast('Browser storage is full: the archive could not keep that program, so it was left where it is.'); return false; }
  }

  /* ---------- loading ---------- */
  async function load() {
    local = loadDraft();
    if (location.protocol !== 'file:') {
      let links = null;
      try { links = await window.SiteData.fetchJson('data/links.json'); } catch (e) { /* no channel link */ }
      if (links) { channelUrl_ = channelUrl(links.youtube); handle = (channelUrl_.match(/@[\w.-]+/) || [''])[0]; }
      try {
        const res = await fetch('data/tv.json', { cache: 'no-cache' });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const d = await res.json();
        published = { channels: normChannels(d.channels), updatedAt: String(d.updatedAt || '') };
      } catch (e) {
        // Fallback: the featured videos in links.json, as one channel.
        const vids = links && Array.isArray(links.youtubeVideos) ? links.youtubeVideos : [];
        published = { channels: normChannels([{ id: 'on-air', name: 'On Air', rotation: 'manual', programs: vids.map((x, i) => (typeof x === 'string' ? { id: `v${i}`, url: x } : { id: `v${i}`, ...x })) }]), updatedAt: '' };
      }
    }
    // A draft that was published, and not edited since, is done once the live file has caught up; so is one that matches the live programming.
    if (local && ((local.publishedAt && local.editedAt <= local.publishedAt && published.updatedAt >= local.publishedAt) || sameChannels(local.channels, published.channels))) { local = null; localStorage.removeItem(K_DRAFT); }
    const vis = visible();
    if (shuffle && vis.length) currentId = vis[Math.floor(Math.random() * vis.length)].id;   // a different station each visit
    loaded = true;
    if ($('#view-youtube').classList.contains('active')) render();
  }

  /* ---------- the set ---------- */
  function screen() {
    const box = $('#tubeScreen');
    const vis = visible();
    const ch = vis[current];
    const p = ch && onAir(ch);
    playing = '';
    if (!p) {
      box.innerHTML = `<div class="tube-offair"><span>OFF AIR</span><small>No broadcast scheduled on this set. Catch every upload on the channel.</small></div>`;
      return;
    }
    const id = videoId(p.url);
    box.innerHTML = `<button type="button" class="tube-thumb" id="tubePlay" aria-label="Play ${esc(p.title)} on channel ${current + 1}, ${esc(ch.name)}">
      <img src="https://i.ytimg.com/vi/${id}/hqdefault.jpg" alt="" loading="lazy"><span class="tube-play" aria-hidden="true">▶</span>
      <span class="tube-title">${esc(p.title)}</span></button>`;
  }
  const playKey = (ch, p) => (ch && p ? `${ch.id}\n${p.id}\n${p.url}` : '');
  /** Play the channel's on-air program, and only that: it loops, and never moves on to another program or channel. */
  function play() {
    const ch = visible()[current];
    const p = ch && onAir(ch);
    if (!p) return;
    const id = videoId(p.url);
    if (!id) return;
    const f = document.createElement('iframe');
    f.src = `https://www.youtube-nocookie.com/embed/${id}?autoplay=1&rel=0&loop=1&playlist=${id}`;
    f.title = `${p.title} (YouTube)`; f.allow = 'autoplay; encrypted-media; picture-in-picture; fullscreen';
    f.setAttribute('allowfullscreen', ''); f.referrerPolicy = 'strict-origin-when-cross-origin';
    f.setAttribute('sandbox', 'allow-scripts allow-same-origin allow-presentation allow-popups allow-popups-to-escape-sandbox');
    $('#tubeScreen').innerHTML = ''; $('#tubeScreen').appendChild(f);
    playing = playKey(ch, p);
  }
  function info() {
    const vis = visible(), ch = vis[current];
    const p = ch && onAir(ch);
    $('#tubeHandle').textContent = ch ? `CH ${String(current + 1).padStart(2, '0')} · ${ch.name}` : (handle || 'The channel');
    $('#tubeProgTitle').textContent = p ? p.title : 'Nothing on air';
    $('#tubeProgDesc').textContent = p ? p.description : '';
    $('#tubeProgDesc').hidden = !(p && p.description);
    $('#tubeProgMeta').textContent = p ? `${ch.rotation === 'weekly' ? 'Weekly rotation' : 'On air now'} · program ${programIndex(ch) + 1} of ${ch.programs.length}` : '';
    const watch = $('#tubeWatch');
    watch.hidden = !p;
    if (p) watch.href = p.url;
    $('#tubePreviewNote').hidden = !previewing();
  }
  function presets() {
    const vis = visible();
    $('#tubePresets').innerHTML = vis.map((c, i) => `<button type="button" class="tube-preset${i === current ? ' on' : ''}" data-preset="${i}" aria-pressed="${i === current}" aria-label="Channel ${i + 1}: ${esc(c.name)}" title="${esc(c.name)}">${String(i + 1).padStart(2, '0')}</button>`).join('');
    $('#tubeUp').disabled = $('#tubeDown').disabled = vis.length < 2;
    const sh = $('#tubeShuffle');
    sh.hidden = vis.length < 2;
    sh.textContent = `⤮ Random channel on arrival: ${shuffle ? 'ON' : 'OFF'}`; sh.setAttribute('aria-pressed', String(shuffle)); sh.classList.toggle('on', shuffle);
    $('#tubeDial').style.setProperty('--pos', vis.length > 1 ? `${8 + (current / (vis.length - 1)) * 84}%` : '50%');
  }
  function tune(i) {
    const n = visible().length;
    if (!n) return;
    current = ((i % n) + n) % n;
    currentId = visible()[current].id;
    presets(); info();
    $('#tubeScreen').innerHTML = '<div class="tube-static">TUNING…</div>';
    setTimeout(screen, matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 450);
  }

  function render() {
    const vis = visible();
    current = Math.max(0, vis.findIndex(c => c.id === currentId));   // stay on the same channel when the list changes
    currentId = vis[current] ? vis[current].id : '';
    const go = $('#tubeChannel'), sub = $('#tubeSub');
    go.hidden = sub.hidden = !channelUrl_;
    if (channelUrl_) { go.href = channelUrl_; sub.href = `${channelUrl_}?sub_confirmation=1`; }
    presets(); info();
    if (!tuned && loaded) {
      tuned = true;
      $('#tubeScreen').innerHTML = '<div class="tube-static">TUNING…</div>';
      $('#tubeDial').classList.add('sweep');
      setTimeout(() => { $('#tubeDial').classList.remove('sweep'); screen(); }, matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 1100);
    } else if (!$('#tubeScreen iframe') || playing !== playKey(vis[current], vis[current] && onAir(vis[current]))) screen();   // the player never runs on under captions for another program
    renderEditor();
  }

  /* ---------- owner: programming editor ---------- */
  function renderEditor() {
    const box = $('#tvEditor');
    if (!box) return;
    if (!owner()) { box.innerHTML = ''; return; }
    const chans = editing();
    const arch = archive();
    const chOptions = chans.map((c, i) => `<option value="${i}">CH ${String(i + 1).padStart(2, '0')} · ${esc(c.name)}</option>`).join('');
    box.innerHTML = `
      <p class="hint">${local ? '<strong>Draft:</strong> these changes are saved in this browser only. The set above shows them as a preview. Press ⇪ Publish to review and send them to the live site.' : 'This is the live programming. Any change starts a draft in this browser; nothing goes live until you publish it.'}</p>
      <div class="row">
        <button class="btn" type="button" data-tv="add-channel"${chans.length >= LIMITS.channels ? ' disabled' : ''}>+ Add channel</button>
        ${local ? `<button class="btn" type="button" data-tv="toggle-live" aria-pressed="${showLive}">${showLive ? 'Show my draft on the set' : 'Show the live programming on the set'}</button>
        <button class="btn" type="button" data-tv="discard">Discard draft</button>` : ''}
      </div>
      <ol class="tv-channels">${chans.map((c, i) => {
        const air = programIndex(c);
        return `<li class="tv-channel${c.enabled ? '' : ' off'}" data-ch="${i}">
          <div class="tv-ch-head">
            <span class="tv-ch-num">CH ${String(i + 1).padStart(2, '0')}</span>
            <label class="sr-only" for="tvName${i}">Channel ${i + 1} name</label>
            <input type="text" id="tvName${i}" data-tv-name="${i}" value="${esc(c.name)}" maxlength="${LIMITS.name}">
            <label class="tv-inline"><input type="checkbox" data-tv-enabled="${i}"${c.enabled ? ' checked' : ''}> On</label>
            <label class="tv-inline">Rotation <select data-tv-rotation="${i}">${Object.entries(ROTATIONS).map(([k, v]) => `<option value="${k}"${c.rotation === k ? ' selected' : ''}>${v}</option>`).join('')}</select></label>
            <span class="tv-ch-move">
              <button class="btn small" type="button" data-tv="up" data-i="${i}" aria-label="Move channel ${i + 1} up"${i ? '' : ' disabled'}>▲</button>
              <button class="btn small" type="button" data-tv="down" data-i="${i}" aria-label="Move channel ${i + 1} down"${i < chans.length - 1 ? '' : ' disabled'}>▼</button>
            </span>
          </div>
          <ol class="tv-programs">${c.programs.map((p, j) => `<li class="${j === air ? 'on-air' : ''}">
              <img src="https://i.ytimg.com/vi/${videoId(p.url)}/default.jpg" alt="" loading="lazy">
              <span class="tv-prog-text"><strong>${esc(p.title)}</strong>${j === air ? ' <span class="badge">ON AIR</span>' : ''}<br><span class="muted small">${esc(p.description || 'No description')}</span></span>
              <span class="row">
                <button class="btn small" type="button" data-tv="air" data-i="${i}" data-j="${j}"${j === air ? ' disabled' : ''}>Put on air</button>
                <button class="btn small" type="button" data-tv="edit" data-i="${i}" data-j="${j}">Edit or replace</button>
                <button class="btn small" type="button" data-tv="remove" data-i="${i}" data-j="${j}">Remove</button>
              </span></li>`).join('') || '<li class="muted">No programs yet: this channel is off air.</li>'}</ol>
          <div class="row">
            <button class="btn small" type="button" data-tv="add" data-i="${i}"${c.programs.length >= LIMITS.programs ? ' disabled' : ''}>+ Add program</button>
            <button class="btn small" type="button" data-tv="next" data-i="${i}"${c.programs.length > 1 ? '' : ' disabled'}>Next program now</button>
          </div></li>`;
      }).join('')}</ol>
      <details class="tv-archive"><summary>Private archive (${arch.length})</summary>
        <p class="muted small">Programs that were replaced or removed. Kept in this browser only and in your JSON backup; never published. The videos themselves stay on YouTube.</p>
        <ul>${arch.map((a, k) => `<li><strong>${esc(a.title)}</strong> <span class="muted small">from ${esc(a.channel || 'a channel')}, ${esc(String(a.archivedAt).slice(0, 10))}</span>
          ${chans.length ? `<span class="row"><label class="sr-only" for="tvReuse${k}">Channel for ${esc(a.title)}</label><select id="tvReuse${k}" data-tv-reuse-to="${k}">${chOptions}</select>
          <button class="btn small" type="button" data-tv="reuse" data-k="${k}">Put back</button></span>` : ''}</li>`).join('') || '<li class="muted">Nothing archived yet.</li>'}</ul>
      </details>`;
  }

  /** Apply an edit to the draft and save it. fn may return the ids of channels whose on-air program it set on purpose;
   *  every other channel keeps what it was showing. If the draft cannot be stored, the edit is undone and false returned. */
  function change(fn) {
    const before = local ? clone(local) : null;
    const d = draft();
    const was = showing(d.channels);
    keepOnAir(was, d.channels, fn(d) || null);
    for (const ch of d.channels) {   // a channel that just got its first program, or lost the one it named, starts on a program this week
      const named = ch.programs.some(p => p.id === ch.onAir);
      if (ch.programs.length && (!named || (ch.rotation === 'weekly' && !ch.since))) setOnAir(ch, named ? ch.onAir : ch.programs[0].id);
    }
    if (!saveDraft()) { local = before; render(); return false; }
    render();
    return true;
  }
  const only = ch => new Set([ch.id]);

  function openProgram(mode, i, j) {
    const ch = editing()[i];
    const p = mode === 'edit' ? ch.programs[j] : null;
    dialogState = { mode, ch: i, prog: j };
    const f = $('#tvProgramForm');
    f.reset();
    f.url.value = p ? p.url : ''; f.title.value = p ? p.title : ''; f.description.value = p ? p.description : '';
    $('#tvProgramTitle').textContent = p ? `Edit or replace: CH ${String(i + 1).padStart(2, '0')} · ${ch.name}` : `Add a program to CH ${String(i + 1).padStart(2, '0')} · ${ch.name}`;
    $('#tvProgramError').textContent = '';
    $('#tvProgramDialog').showModal();
  }
  function saveProgram() {
    const f = $('#tvProgramForm');
    const id = videoId(f.url.value);
    if (!id) { $('#tvProgramError').textContent = 'That is not a YouTube video link. Paste a link like https://www.youtube.com/watch?v=… or https://youtu.be/…'; f.url.focus(); return; }
    const p = { url: watchUrl(id), title: clean(f.title.value, LIMITS.title) || 'Untitled program', description: clean(f.description.value, LIMITS.description) };
    const { mode, ch: i, prog: j } = dialogState;
    const fail = msg => { $('#tvProgramError').textContent = msg; };   // the dialog stays open with everything typed in it
    if (mode === 'edit') {
      const ch = editing()[i], old = ch && ch.programs[j];
      if (!old) { fail('That program is no longer there (the programming changed in another tab). Cancel and try again.'); return; }
      const changed = old.url !== p.url || old.title !== p.title || old.description !== p.description;
      if (changed && !toArchive(old, ch)) { fail('Not saved: browser storage is full, so the earlier version could not be archived. Free up space or download a JSON backup, then press Save again.'); return; }   // the earlier assignment stays reusable
    }
    const ok = change(d => {
      const ch = d.channels[i];
      if (mode === 'edit') ch.programs[j] = { ...ch.programs[j], ...p };
      else ch.programs.push({ id: newId('p'), ...p });
    });
    if (!ok) { fail('Not saved: browser storage is full. Your text is still here. Free up space or download a JSON backup, then press Save again.'); return; }
    $('#tvProgramDialog').close();
    if (ctx) ctx.toast('Saved in this browser. Press ⇪ Publish to put it on the air.');
  }

  function onEditorClick(ev) {
    const b = ev.target.closest('[data-tv]');
    if (!b) return;
    const i = +b.dataset.i, j = +b.dataset.j;
    switch (b.dataset.tv) {
      case 'add-channel':
        change(d => { if (d.channels.length < LIMITS.channels) d.channels.push({ id: newId('ch'), name: `Channel ${d.channels.length + 1}`, enabled: true, rotation: 'weekly', onAir: '', programs: [] }); });
        break;
      case 'up': case 'down': {
        const to = b.dataset.tv === 'up' ? i - 1 : i + 1;
        change(d => { const c = d.channels; if (to >= 0 && to < c.length) [c[i], c[to]] = [c[to], c[i]]; });
        break;
      }
      case 'add': openProgram('add', i); break;
      case 'edit': openProgram('edit', i, j); break;
      case 'remove': {
        const ch0 = editing()[i], p = ch0.programs[j];
        if (!confirm(`Take "${p.title}" off this channel? It goes to your private archive, and the video stays on YouTube.`)) return;
        if (!toArchive(p, ch0)) return;   // archived first: a program is never removed without a copy to put back
        change(d => {
          const ch = d.channels[i], wasOn = programIndex(ch) === j;
          ch.programs.splice(j, 1);
          if (!wasOn) return null;                                   // something else was on air: it stays on air
          const n = ch.programs.length;
          setOnAir(ch, n ? ch.programs[Math.min(j, n - 1)].id : '');  // the on-air program left: the one after it comes on
          return only(ch);
        });
        break;
      }
      case 'air': change(d => { const ch = d.channels[i]; setOnAir(ch, ch.programs[j].id); return only(ch); }); break;
      case 'next': change(d => { const ch = d.channels[i], n = ch.programs.length; if (n) setOnAir(ch, ch.programs[(programIndex(ch) + 1) % n].id); return only(ch); }); break;
      case 'reuse': {
        const a = archive()[+b.dataset.k];
        const to = +($(`[data-tv-reuse-to="${b.dataset.k}"]`) || {}).value;
        if (!a || !editing()[to]) return;
        if (editing()[to].programs.length >= LIMITS.programs) { if (ctx) ctx.toast('That channel is full.'); return; }
        change(d => { d.channels[to].programs.push({ id: newId('p'), url: watchUrl(videoId(a.url)), title: a.title, description: a.description }); });
        break;
      }
      case 'toggle-live': showLive = !showLive; render(); break;
      case 'discard':
        if (!confirm('Throw away the draft programming in this browser? The live programming stays as it is. Archived programs are kept.')) return;
        local = null; localStorage.removeItem(K_DRAFT); showLive = false; render();
        break;
    }
  }
  function onEditorChange(ev) {
    const t = ev.target;
    if (t.dataset.tvName != null) change(d => { d.channels[+t.dataset.tvName].name = clean(t.value, LIMITS.name) || 'Untitled channel'; });
    else if (t.dataset.tvEnabled != null) change(d => { d.channels[+t.dataset.tvEnabled].enabled = t.checked; });
    else if (t.dataset.tvRotation != null) change(d => {
      const ch = d.channels[+t.dataset.tvRotation];
      const now = (onAir(ch) || {}).id;   // switching the rotation keeps the same program on air
      ch.rotation = t.value === 'weekly' ? 'weekly' : 'manual';
      setOnAir(ch, now || '');
      return only(ch);
    });
  }

  /* ---------- publishing and backups ---------- */
  /** The draft after a publish, channel by channel: what went live is taken from the commit, and so is every channel
   *  this draft never changed (picking up live changes made elsewhere). A channel this browser changed and that did
   *  not go live as it is here (a conflict left on the live version) is kept. `submitted` is the exact draft sent for
   *  review: a channel that differs from it now, or a channel order that differs from it, was changed during the
   *  review (in another tab) and is kept as it is now, even where it matches the old base (a revert). */
  function reconcile(base, committed, draftChannels, submitted) {
    const key = c => JSON.stringify(c);
    const b = new Map((base || []).map(c => [c.id, c])), c = new Map(committed.map(x => [x.id, x]));
    const mineList = normChannels(draftChannels), d = new Map(mineList.map(x => [x.id, x]));
    const sub = submitted ? new Map(submitted.map(x => [x.id, x])) : null;
    const changedSince = id => !!sub && (sub.has(id) !== d.has(id) || (d.has(id) && key(d.get(id)) !== key(sub.get(id))));
    const out = [];
    for (const [id, live] of c) {
      const mine = d.get(id), was = b.get(id);
      if (changedSince(id)) { if (mine) out.push(mine); continue; }                    // edited, reverted or removed during the review: as it is now
      if (!mine) { if (!was) out.push(live); }                                         // new on the live site: take it; deleted here (and kept live): stays deleted here
      else out.push(key(mine) === key(live) || (was && key(mine) === key(was)) ? live : mine);
    }
    for (const [id, mine] of d) if (!c.has(id) && (changedSince(id) || !(b.has(id) && key(mine) === key(b.get(id))))) out.push(mine);   // here only, and not just a stale copy of something removed live
    // Channels reordered during the review: keep the order as it is now (channels only on the live site go last).
    if (sub && key(mineList.map(x => x.id)) !== key(submitted.map(x => x.id))) {
      const at = new Map(mineList.map((x, i) => [x.id, i]));
      const pos = x => (at.has(x.id) ? at.get(x.id) : mineList.length);
      out.sort((x, y) => pos(x) - pos(y));
    }
    return out;
  }

  /** For Owner.publish: data/tv.json from the draft, or null when there is no draft. The archive is never included.
   *  `done` receives what was actually committed (after the three-way merge) and the record of the live version to
   *  compare against next time, and reconciles the draft with them. */
  function exportForPublish() {
    if (!local) return null;
    const updatedAt = new Date().toISOString();
    const json = { version: 1, about: 'Programming for the On Air television: channels in order, each with its YouTube programs.', updatedAt, channels: normChannels(local.channels) };
    // The live version this draft started from: the publish review compares item by item against it (see owner.js).
    const base = local.base && published.updatedAt ? { version: 1, about: json.about, updatedAt: local.baseUpdatedAt, channels: local.base } : null;
    const startedFrom = local.base ? normChannels(local.base) : null;   // the record this review compared against
    const done = ({ committed, base: next } = {}) => {
      const live = committed && Array.isArray(committed.channels) ? committed : json;
      published = { channels: normChannels(live.channels), updatedAt: String(live.updatedAt || updatedAt) };
      // Read the draft again: another tab may have edited it while the review was open.
      const now = loadDraft() || local;
      if (!now) { local = null; render(); return; }
      const channels = reconcile(startedFrom, published.channels, now.channels, json.channels);   // json.channels: exactly what was reviewed
      if (sameChannels(channels, published.channels)) {
        // All of it is live: keep it as the preview until the live file catches up.
        local = { channels: clone(published.channels), base: clone(published.channels), baseUpdatedAt: published.updatedAt, editedAt: published.updatedAt, publishedAt: published.updatedAt };
      } else {
        // What is left is this browser's own unpublished work: a change the review kept the live version over, or an edit made during the review.
        local = { ...now, channels, base: next && Array.isArray(next.channels) ? normChannels(next.channels) : clone(published.channels), baseUpdatedAt: published.updatedAt };
      }
      if (!writeDraft(local) && ctx) ctx.toast('Published, but this browser could not update its programming draft (storage is full).');
      render();
    };
    done.reconciles = true;
    return { json, base, done };
  }
  const exportBackup = () => ({ tvArchive: archive() });
  /** Merge an archive from a JSON backup. Returns how many programs were added. */
  function importBackup(list) {
    if (!Array.isArray(list)) return 0;
    const have = archive(), key = x => `${x.url}\n${x.title}\n${x.description}`, seen = new Set(have.map(key));
    let added = 0;
    for (const x of list) {
      const id = x && videoId(x.url);
      if (!id) continue;
      const rec = { url: watchUrl(id), title: clean(x.title, LIMITS.title) || 'Untitled program', description: clean(x.description, LIMITS.description), channel: clean(x.channel, LIMITS.name), archivedAt: clean(x.archivedAt, 40) };
      if (seen.has(key(rec))) continue;
      seen.add(key(rec)); have.push(rec); added++;
    }
    if (!added) return 0;
    try { localStorage.setItem(K_ARCHIVE, JSON.stringify(have.slice(0, LIMITS.archive))); }
    catch (e) { if (ctx) ctx.toast('Browser storage is full: the TV archive in that backup was NOT restored.'); return 0; }
    renderEditor();
    return added;
  }

  function init(context) {
    ctx = context || null;
    $('#view-youtube').addEventListener('click', ev => {
      if (ev.target.closest('#tubePlay')) { play(); return; }
      if (ev.target.closest('#tubeShuffle')) { shuffle = !shuffle; try { localStorage.setItem(K_SHUFFLE, shuffle ? 'on' : 'off'); } catch (e) { /* a display preference */ } presets(); return; }
      if (ev.target.closest('#tubeUp')) { tune(current + 1); return; }
      if (ev.target.closest('#tubeDown')) { tune(current - 1); return; }
      const pr = ev.target.closest('[data-preset]');
      if (pr) { tune(+pr.dataset.preset); return; }
      if (ev.target.closest('#tvEditor')) onEditorClick(ev);
    });
    $('#tvEditor').addEventListener('change', onEditorChange);
    $('#tvProgramForm').addEventListener('submit', ev => { ev.preventDefault(); saveProgram(); });
    $('#tvProgramCancel').addEventListener('click', () => $('#tvProgramDialog').close());
    // Another tab of this browser changed the draft or the archive: show it, so neither tab overwrites the other with an old copy.
    window.addEventListener('storage', ev => {
      if (ev.key === K_DRAFT) { local = loadDraft(); render(); } else if (ev.key === K_ARCHIVE) renderEditor();
    });
    return load();
  }
  window.Tube = { init, render, exportForPublish, exportBackup, importBackup, videoId, _test: { videoId, programIndex, weekNumber, mondayOf, normChannels, keepOnAir, showing, setOnAir, reconcile } };
})();

/* On Air: the receiver tunes in to the operator's YouTube channel.
 * data/links.json: "youtube": channel URL, "youtubeVideos": [video URLs] (featured, first = main).
 * Videos load only when pressed, from youtube-nocookie.com, so nothing from YouTube runs until a visitor asks for it. */
(function () {
  'use strict';
  const $ = s => document.querySelector(s);
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  let channel = '', handle = '', videos = [], current = 0, tuned = false;
  let shuffle = localStorage.getItem('fitm.tube.shuffle') !== 'off';

  function channelUrl(v) {
    try {
      const u = new URL(String(v || '').trim());
      if (u.protocol !== 'https:' || !/(^|\.)youtube\.com$/.test(u.hostname)) return '';
      const m = u.pathname.match(/^\/(@[\w.-]{2,60}|channel\/UC[\w-]{20,30}|c\/[\w.-]{2,60})\/?$/);
      return m ? `https://www.youtube.com/${m[1]}` : '';
    } catch (e) { return ''; }
  }
  function videoId(v) {
    try {
      const u = new URL(String(v || '').trim());
      if (u.protocol !== 'https:') return '';
      let id = '';
      if (u.hostname === 'youtu.be') id = u.pathname.slice(1);
      else if (/(^|\.)youtube\.com$/.test(u.hostname)) id = u.searchParams.get('v') || (u.pathname.match(/^\/(?:shorts|live|embed)\/([\w-]+)/) || [])[1] || '';
      return /^[\w-]{11}$/.test(id) ? id : '';
    } catch (e) { return ''; }
  }

  async function load() {
    if (location.protocol === 'file:') return;
    try {
      const res = await fetch('data/links.json', { cache: 'no-cache' });
      if (res.ok) {
        const d = await res.json();
        channel = channelUrl(d.youtube);
        handle = (channel.match(/@[\w.-]+/) || [''])[0];
        videos = (Array.isArray(d.youtubeVideos) ? d.youtubeVideos : []).map(x => (typeof x === 'string' ? { url: x } : x || {}))
          .map(x => ({ id: videoId(x.url), title: String(x.title || '').slice(0, 100) })).filter(x => x.id).slice(0, 12);
        if (shuffle && videos.length) current = Math.floor(Math.random() * videos.length);   // a different station each visit
      }
    } catch (e) { /* stays off air */ }
    if ($('#view-youtube').classList.contains('active')) render();
  }

  function screen() {
    const box = $('#tubeScreen');
    if (!videos.length) {
      box.innerHTML = `<div class="tube-offair"><span>OFF AIR</span><small>No broadcast scheduled on this set. Catch every upload on the channel.</small></div>`;
      return;
    }
    const v = videos[current];
    box.innerHTML = `<button type="button" class="tube-thumb" id="tubePlay" aria-label="Play ${esc(v.title || 'video')}">
      <img src="https://i.ytimg.com/vi/${v.id}/hqdefault.jpg" alt="" loading="lazy"><span class="tube-play" aria-hidden="true">▶</span>
      ${v.title ? `<span class="tube-title">${esc(v.title)}</span>` : ''}</button>`;
  }
  function play() {
    const v = videos[current]; if (!v) return;
    const f = document.createElement('iframe');
    // Play the chosen video, then the rest (shuffled or in order), looping forever.
    const rest = videos.filter((_, i) => i !== current).map(x => x.id);
    if (shuffle) for (let i = rest.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [rest[i], rest[j]] = [rest[j], rest[i]]; }
    const list = [...rest, v.id].join(',');
    f.src = `https://www.youtube-nocookie.com/embed/${v.id}?autoplay=1&rel=0&loop=1&playlist=${list}`;
    f.title = v.title || 'YouTube video'; f.allow = 'autoplay; encrypted-media; picture-in-picture; fullscreen';
    f.setAttribute('allowfullscreen', ''); f.referrerPolicy = 'strict-origin-when-cross-origin';
    f.setAttribute('sandbox', 'allow-scripts allow-same-origin allow-presentation allow-popups allow-popups-to-escape-sandbox');
    $('#tubeScreen').innerHTML = ''; $('#tubeScreen').appendChild(f);
  }
  function presets() {
    $('#tubePresets').innerHTML = videos.map((v, i) => `<button type="button" class="tube-preset${i === current ? ' on' : ''}" data-preset="${i}" title="${esc(v.title)}">${String(i + 1).padStart(2, '0')}</button>`).join('');
    const sh = $('#tubeShuffle');
    sh.hidden = videos.length < 2;
    sh.textContent = `⤮ Shuffle: ${shuffle ? 'ON' : 'OFF'}`; sh.setAttribute('aria-pressed', String(shuffle)); sh.classList.toggle('on', shuffle);
    $('#tubeDial').style.setProperty('--pos', videos.length > 1 ? `${8 + (current / (videos.length - 1)) * 84}%` : '50%');
  }

  function render() {
    $('#tubeHandle').textContent = handle || 'The channel';
    const go = $('#tubeChannel'), sub = $('#tubeSub');
    go.hidden = sub.hidden = !channel;
    if (channel) { go.href = channel; sub.href = `${channel}?sub_confirmation=1`; }
    presets();
    if (!tuned) {
      tuned = true;
      const st = $('#tubeScreen');
      st.innerHTML = '<div class="tube-static">TUNING…</div>';
      $('#tubeDial').classList.add('sweep');
      setTimeout(() => { $('#tubeDial').classList.remove('sweep'); screen(); }, 1100);
    } else if (!$('#tubeScreen iframe')) screen();
  }

  function init() {
    $('#view-youtube').addEventListener('click', ev => {
      if (ev.target.closest('#tubePlay')) { play(); return; }
      if (ev.target.closest('#tubeShuffle')) { shuffle = !shuffle; localStorage.setItem('fitm.tube.shuffle', shuffle ? 'on' : 'off'); presets(); if ($('#tubeScreen iframe')) play(); return; }
      const pr = ev.target.closest('[data-preset]');
      if (pr) { current = +pr.dataset.preset; presets(); $('#tubeScreen').innerHTML = '<div class="tube-static">TUNING…</div>'; setTimeout(screen, 450); }
    });
    load();
  }
  window.Tube = { init, render };
})();

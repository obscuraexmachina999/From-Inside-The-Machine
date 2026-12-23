/* Support: subscribe on Substack and donate on Ko-fi.
 * Addresses live in data/links.json:
 *   { "substack": "https://NAME.substack.com", "kofi": "https://ko-fi.com/NAME",
 *     "kofiGoal": "https://ko-fi.com/NAME/goal?g=1", "cashapp": "https://cash.app/$NAME" }
 * Only Substack and Ko-fi are embedded; Cash App is a plain link. Anything malformed is ignored. */
(function () {
  'use strict';

  const $ = s => document.querySelector(s);
  let links = { substack: '', kofi: '', kofiGoal: '', cashapp: '' };
  let tab = 'subscribe';
  let loaded = false;

  /* https://NAME.substack.com  or a custom domain the publication uses (must be https). */
  function substackUrl(v) {
    try {
      const u = new URL(String(v || '').trim());
      if (u.protocol !== 'https:' || u.username || u.password) return '';
      return `${u.origin}`;
    } catch (e) { return ''; }
  }
  /* https://ko-fi.com/NAME  ->  NAME */
  function kofiName(v) {
    const m = String(v || '').trim().match(/^https:\/\/(?:www\.)?ko-fi\.com\/([A-Za-z0-9_]{2,40})\/?$/);
    return m ? m[1] : '';
  }

  function kofiGoal(v) {
    const m = String(v || '').trim().match(/^https:\/\/(?:www\.)?ko-fi\.com\/([A-Za-z0-9_]{2,40})\/goal(?:\?g=(\d{1,9}))?$/);
    return m ? `https://ko-fi.com/${m[1]}/goal${m[2] ? `?g=${m[2]}` : ''}` : '';
  }
  function cashApp(v) {
    const m = String(v || '').trim().match(/^https:\/\/cash\.app\/\$([A-Za-z][A-Za-z0-9_]{0,19})\/?$/);
    return m ? `https://cash.app/$${m[1]}` : '';
  }

  let live = null, draft = null;   // the published links, and the owner's draft shown as a preview (js/pageedit.js)
  const httpsUrl = v => { try { const u = new URL(String(v || '').trim()); return u.protocol === 'https:' && !u.username && !u.password ? u.href : ''; } catch (e) { return ''; } };
  const SOCIALS = { github: ['social-gh', 'GitHub'], substackPage: ['social-ss', 'Substack'], tumblr: ['social-tb', 'Tumblr'], youtube: ['social-yt', 'YouTube'] };
  /** The social icons (in the room and on this page) follow links.json; a missing or malformed link keeps the built-in one. */
  function socials(d) {
    for (const [key, [cls, service]] of Object.entries(SOCIALS)) {
      const url = httpsUrl(d[key]);
      document.querySelectorAll(`a.${cls}`).forEach(a => {
        if (!a.dataset.builtin) a.dataset.builtin = a.href;
        const to = url || a.dataset.builtin;
        a.href = to;
        const handle = (new URL(to).pathname.split('/').filter(Boolean).pop() || '').slice(0, 60);
        a.setAttribute('aria-label', handle && service !== 'Substack' ? `${service}: ${handle}` : service);
      });
    }
  }
  function use(d) {
    links = { substack: substackUrl(d.substack), kofi: kofiName(d.kofi) ? d.kofi.trim().replace(/\/$/, '') : '', kofiGoal: kofiGoal(d.kofiGoal), cashapp: cashApp(d.cashapp) };
    socials(d);
  }
  function apply() {
    if (draft || live) use(draft || live);
    if ($('#view-support').classList.contains('active')) render();
  }
  async function load() {
    if (location.protocol === 'file:') { loaded = true; return; }
    try { live = await window.SiteData.fetchJson('data/links.json'); } catch (e) { console.warn('Could not load data/links.json', e); }
    loaded = true;
    apply();
  }
  /** Owner mode: show a draft (or null for the live version). */
  function preview(d) { draft = d && typeof d === 'object' ? d : null; apply(); }

  function frame(box, src, title, height) {
    if (box.dataset.src === src) return;   // keep an already-loaded embed
    box.replaceChildren();
    const f = document.createElement('iframe');
    f.src = src;
    f.title = title;
    f.loading = 'lazy';
    f.height = String(height);
    f.setAttribute('referrerpolicy', 'strict-origin-when-cross-origin');
    // Substack and Ko-fi need scripts, their own cookies and forms; payment windows open as pop-ups.
    f.setAttribute('sandbox', 'allow-scripts allow-same-origin allow-forms allow-popups allow-popups-to-escape-sandbox');
    box.appendChild(f);
    box.dataset.src = src;
  }

  function setTab(t) { if (t === 'subscribe' || t === 'donate') tab = t; }

  function render(t) {
    if (t) setTab(t);
    $$tabs().forEach(b => { const on = b.dataset.support === tab; b.classList.toggle('active', on); b.setAttribute('aria-selected', String(on)); });
    $('#supportSubscribe').hidden = tab !== 'subscribe';
    $('#supportDonate').hidden = tab !== 'donate';

    const sub = links.substack;
    $('#subscribeLink').hidden = !sub;
    $('#subscribeMissing').hidden = !!sub || !loaded;
    if (sub) {
      $('#subscribeLink').href = sub;
      if (tab === 'subscribe') frame($('#subscribeEmbed'), `${sub}/embed`, 'Subscribe on Substack', 320);
    }
    const name = kofiName(links.kofi);
    $('#donateLink').hidden = !name;
    $('#goalLink').hidden = !links.kofiGoal;
    if (links.kofiGoal) $('#goalLink').href = links.kofiGoal;
    $('#cashLink').hidden = !links.cashapp;
    if (links.cashapp) $('#cashLink').href = links.cashapp;
    $('#donateMissing').hidden = !!(name || links.cashapp) || !loaded;
    if (name) {
      $('#donateLink').href = `https://ko-fi.com/${name}`;
      if (tab === 'donate') frame($('#donateEmbed'), `https://ko-fi.com/${name}/?hidefeed=true&widget=true&embed=true&preview=true`, 'Donate on Ko-fi', 690);
    }
  }
  const $$tabs = () => Array.from(document.querySelectorAll('[data-support]'));

  function init() {
    $$tabs().forEach(b => b.addEventListener('click', () => render(b.dataset.support)));
    return load();
  }

  window.Support = { init, render, setTab, preview };
})();

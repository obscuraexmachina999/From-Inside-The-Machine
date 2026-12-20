/* Link previews: find a picture and title for an entry's link when it is saved.
 * YouTube thumbnails come straight from YouTube; other sites go through microlink.io, a free
 * preview service (about 50 look-ups a day), so the link you save is sent to that service.
 * The result is stored with the entry, so visitors never call the service. */
(function () {
  'use strict';
  const httpsUrl = v => { try { const u = new URL(String(v || '')); return u.protocol === 'https:' ? u.href : ''; } catch (e) { return ''; } };
  function youtubeId(url) {
    try {
      const u = new URL(url), h = u.hostname.replace(/^www\.|^m\./, '');
      if (h === 'youtu.be') return u.pathname.slice(1, 12);
      if (h === 'youtube.com' || h === 'music.youtube.com') return u.searchParams.get('v') || (u.pathname.match(/^\/(?:shorts|embed|live)\/([\w-]{11})/) || [])[1] || '';
    } catch (e) { /* not a URL */ }
    return '';
  }
  async function fetchPreview(url) {
    const id = youtubeId(url);
    if (/^[\w-]{11}$/.test(id)) return { image: `https://i.ytimg.com/vi/${id}/hqdefault.jpg`, title: '', site: 'YouTube' };
    const res = await fetch(`https://api.microlink.io/?url=${encodeURIComponent(url)}`);
    if (!res.ok) return null;
    const j = await res.json();
    const d = (j && j.data) || {};
    const image = httpsUrl(d.image && d.image.url) || httpsUrl(d.logo && d.logo.url);
    if (!image) return null;
    return { image, title: String(d.title || '').slice(0, 200), site: String(d.publisher || '').slice(0, 80) };
  }
  /** Returns a clean preview object for storage, or null. */
  function clean(p, url) {
    if (!p || typeof p !== 'object') return null;
    const image = httpsUrl(p.image);
    return image ? { image, title: String(p.title || '').slice(0, 200), site: String(p.site || '').slice(0, 80), for: String(url || p.for || '') } : null;
  }
  /** Everything useful about a page for filling in an entry: title, description, author, date, site, image. */
  async function meta(url) {
    const res = await fetch(`https://api.microlink.io/?url=${encodeURIComponent(url)}`);
    if (!res.ok) return null;
    const d = ((await res.json()) || {}).data || {};
    const s = (v, n) => String(v || '').replace(/\s+/g, ' ').trim().slice(0, n);
    const out = { title: s(d.title, 200), description: s(d.description, 1200), author: s(d.author, 80), site: s(d.publisher, 80), image: httpsUrl(d.image && d.image.url), date: /^\d{4}-\d{2}-\d{2}/.test(d.date || '') ? d.date.slice(0, 10) : '' };
    return out.title || out.description ? out : null;
  }
  window.LinkPreview = { fetch: fetchPreview, clean, youtubeId, meta };
})();

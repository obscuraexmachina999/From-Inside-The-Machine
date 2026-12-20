/* Quick fill for the entry editor: build an entry from a link (title, description, date, author via the
 * link-preview service) or from pasted text (a copied Notion page, notes or Markdown). */
(function () {
  'use strict';
  const $ = s => document.querySelector(s);
  const TYPES = ['log', 'prompt', 'reference', 'conversation', 'music', 'writing'];
  const TYPE_WORDS = { log: 'log', progress: 'log', 'progress log': 'log', prompt: 'prompt', reference: 'reference', ref: 'reference', link: 'reference', conversation: 'conversation', chat: 'conversation', music: 'music', 'music review': 'music', review: 'music', writing: 'writing', story: 'writing', journal: 'writing', poem: 'writing' };
  const KEYS = {
    date: 'date', created: 'date', published: 'date', 'date created': 'date', when: 'date',
    tags: 'tags', tag: 'tags', labels: 'tags', keywords: 'tags', topics: 'tags',
    model: 'model', tool: 'model', ai: 'model', 'model / tool': 'model', artist: 'model', band: 'model', author: 'model',
    url: 'url', link: 'url', source: 'url', listen: 'url',
    rating: 'rating', stars: 'rating', score: 'rating',
    type: 'type', kind: 'type',
    outcome: 'outcome', result: 'outcome', lesson: 'outcome', 'lesson learned': 'outcome', takeaway: 'outcome',
    genre: 'category', category: 'category',
    title: 'title', name: 'title',
  };
  let ctx = { toast: () => {}, change: () => {} };

  function isoDate(v) {
    const s = String(v || '').trim();
    if (/^\d{4}-\d{2}-\d{2}/.test(s)) return s.slice(0, 10);
    const d = new Date(s.replace(/(\d+)(st|nd|rd|th)/, '$1').replace(/\s+\d{1,2}:\d{2}.*$/, ''));
    return isNaN(d) ? '' : `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  }
  const rating = v => { const s = String(v || ''); const stars = (s.match(/[★⭐]/g) || []).length; const n = stars || parseFloat(s); return Number.isFinite(n) ? Math.max(0, Math.min(5, Math.round(n))) : null; };
  const splitList = v => String(v || '').split(/[,;|]/).map(t => t.trim().replace(/^#/, '')).filter(Boolean);

  /** Pasted text -> { title, body, date, tags, model, url, rating, type, outcome, category } */
  function parseText(text) {
    const out = { tags: [] };
    let lines = String(text || '').replace(/\r/g, '').split('\n');
    while (lines.length && !lines[0].trim()) lines.shift();
    if (!lines.length) return null;
    const unmd = s => s.replace(/^#{1,6}\s+/, '').replace(/^\*\*(.+)\*\*$/, '$1').replace(/^__(.+)__$/, '$1').trim();
    // A "Title: …" first line counts as a property; otherwise the first line is the title.
    const prop = /^\s*(?:[-*•]\s*)?(?:\*\*|__)?([A-Za-z][A-Za-z /]{0,22}?)(?:\*\*|__)?\s*[:：]\s*(.*)$/;
    if (!(prop.test(lines[0]) && KEYS[lines[0].match(prop)[1].trim().toLowerCase()])) out.title = unmd(lines.shift());
    // Properties block (Notion copies page properties as "Name: value" lines near the top).
    let i = 0, seen = 0;
    while (i < lines.length) {
      const l = lines[i];
      if (!l.trim()) { if (seen) { i++; break; } i++; continue; }
      const m = l.match(prop), key = m && KEYS[m[1].trim().toLowerCase()];
      if (!key) break;
      const val = m[2].trim();
      if (key === 'date') out.date = isoDate(val) || out.date;
      else if (key === 'tags') out.tags.push(...splitList(val));
      else if (key === 'rating') { const r = rating(val); if (r != null) out.rating = r; }
      else if (key === 'type') { const v = val.toLowerCase().replace(/\s+/g, ''); if (v === 'chatbreaking') { out.type = 'conversation'; out.category = 'chatbreaking'; } else { const t = TYPE_WORDS[val.toLowerCase()]; if (t) out.type = t; } }
      else if (key === 'url') { const u = (val.match(/https?:\/\/\S+/) || [])[0]; if (u) out.url = u.replace(/[)>.,]+$/, ''); }
      else if (val) out[key] = val;
      seen++; i++;
    }
    let body = lines.slice(seen ? i : 0).join('\n').replace(/^\n+|\n+$/g, '');
    // "Outcome:" / "Lesson learned:" section at the end of the body.
    const oc = body.match(/\n(?:#{1,6}\s*)?(?:\*\*)?(?:outcome|lesson(?:s)? learned|takeaways?)(?:\*\*)?\s*[:：]?\s*\n([\s\S]+)$/i);
    if (oc && !out.outcome) { out.outcome = oc[1].trim(); body = body.slice(0, oc.index).trim(); }
    out.body = body;
    // #hashtags anywhere (not Markdown headings) become tags.
    for (const m of body.matchAll(/(?:^|[\s(])#([A-Za-z][\w-]{1,30})\b/g)) out.tags.push(m[1]);
    if (!out.url) { const u = (body.match(/https?:\/\/[^\s)>\]]+/) || [])[0]; if (u && lines.length < 4) out.url = u; }
    out.tags = [...new Set(out.tags.map(t => t.toLowerCase()))];
    return out;
  }

  async function fromLink(url) {
    if (!window.LinkPreview || !window.LinkPreview.meta) return null;
    return window.LinkPreview.meta(url);
  }

  function apply(d, { replaceBody = true } = {}) {
    const f = $('#editorForm');
    if (d.type && TYPES.includes(d.type) && d.type !== f.type.value) { f.type.value = d.type; ctx.change(); }
    if (d.title) f.title.value = d.title.slice(0, 200);
    if (d.date) f.date.value = d.date;
    if (d.model) f.model.value = d.model.slice(0, 80);
    if (d.url) f.url.value = d.url;
    if (d.rating != null) f.rating.value = String(d.rating);
    if (d.outcome) f.outcome.value = d.outcome;
    if (d.category) { const o = [...f.category.options].find(x => x.value === d.category.toLowerCase() || x.textContent.toLowerCase() === d.category.toLowerCase()); if (o) f.category.value = o.value; }
    if (d.tags && d.tags.length) f.tags.value = [...new Set([...f.tags.value.split(',').map(t => t.trim()).filter(Boolean), ...d.tags])].join(', ');
    if (d.body != null && d.body !== '') f.body.value = replaceBody || !f.body.value.trim() ? d.body : `${f.body.value.trim()}\n\n${d.body}`;
  }

  async function goLink() {
    const url = $('#qfUrl').value.trim(), note = $('#qfNote');
    try { if (!/^https?:$/.test(new URL(url).protocol)) throw 0; } catch (e) { note.textContent = 'Paste a full link starting with https://'; return; }
    note.textContent = 'Reading the link…';
    let m = null;
    try { m = await fromLink(url); } catch (e) { m = null; }
    const f = $('#editorForm');
    if (!m) { apply({ url }); note.textContent = 'Couldn\'t read that page, so only the link was added. Type the rest.'; return; }
    const bits = [m.description, m.site || m.author ? `Source: [${m.site || m.author}](${url})` : `Source: ${url}`].filter(Boolean);
    apply({ title: f.title.value.trim() ? '' : m.title, url, date: m.date, model: !f.model.value.trim() && f.type.value === 'music' ? m.author : '', body: bits.join('\n\n') }, { replaceBody: false });
    note.textContent = 'Filled from the link. Check it over, then Save.';
  }
  function goText() {
    const d = parseText($('#qfText').value), note = $('#qfNote');
    if (!d) { note.textContent = 'Paste some text first.'; return; }
    apply(d);
    $('#qfText').value = '';
    note.textContent = `Filled${d.title ? ` "${d.title.slice(0, 40)}"` : ''}. Check it over, then Save.`;
  }

  function reset() { $('#qfUrl').value = ''; $('#qfText').value = ''; $('#qfNote').textContent = ''; }

  function init(opts) {
    ctx = { ...ctx, ...opts };
    $('#qfUrlGo').addEventListener('click', goLink);
    $('#qfTextGo').addEventListener('click', goText);
    $('#qfUrl').addEventListener('keydown', ev => { if (ev.key === 'Enter') { ev.preventDefault(); goLink(); } });
  }
  window.QuickFill = { init, reset, parseText };
})();

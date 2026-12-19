/*
 * Importers: turn outside data into journal entries.
 * Each parser returns an array of partial entries; app.js normalises them.
 *
 * Entry shape:
 *   { id, type: 'log'|'prompt'|'reference'|'conversation', title, date (YYYY-MM-DD),
 *     body, outcome, tags: [], model, rating (0-5), url, source, messages?: [{role, text}] }
 */
(function () {
  'use strict';

  const TYPES = ['log', 'prompt', 'reference', 'conversation', 'music', 'writing'];

  function toDate(value) {
    if (value === undefined || value === null || value === '') return '';
    let d;
    if (typeof value === 'number') {
      d = new Date(value < 1e12 ? value * 1000 : value); // seconds or ms
    } else {
      d = new Date(value);
    }
    return isNaN(d) ? '' : d.toISOString().slice(0, 10);
  }

  function splitTags(value) {
    if (Array.isArray(value)) return value.map(String).map(s => s.trim()).filter(Boolean);
    if (!value) return [];
    return String(value).split(/[;,|]/).map(s => s.trim()).filter(Boolean);
  }

  /* ---------- CSV ---------- */
  function parseCsvRows(text) {
    const rows = [];
    let row = [], field = '', inQuotes = false;
    for (let i = 0; i < text.length; i++) {
      const c = text[i];
      if (inQuotes) {
        if (c === '"') {
          if (text[i + 1] === '"') { field += '"'; i++; }
          else inQuotes = false;
        } else field += c;
      } else if (c === '"') inQuotes = true;
      else if (c === ',') { row.push(field); field = ''; }
      else if (c === '\n' || c === '\r') {
        if (c === '\r' && text[i + 1] === '\n') i++;
        row.push(field); rows.push(row); row = []; field = '';
      } else field += c;
    }
    if (field !== '' || row.length) { row.push(field); rows.push(row); }
    return rows.filter(r => r.some(f => f.trim() !== ''));
  }

  function fromCsv(text, defaultType) {
    const rows = parseCsvRows(text.replace(/^\uFEFF/, ''));
    if (rows.length < 2) throw new Error('CSV needs a header row and at least one data row');
    const header = rows[0].map(h => h.trim().toLowerCase());
    const col = (...names) => header.findIndex(h => names.includes(h));
    const idx = {
      type: col('type', 'kind', 'category'),
      title: col('title', 'name', 'subject'),
      date: col('date', 'created', 'created_at', 'timestamp'),
      body: col('body', 'content', 'notes', 'prompt', 'text', 'description'),
      outcome: col('outcome', 'result', 'lesson', 'lessons'),
      tags: col('tags', 'labels', 'keywords'),
      model: col('model', 'tool', 'ai'),
      rating: col('rating', 'score', 'stars'),
      url: col('url', 'link', 'source'),
      category: col('category', 'genre', 'project', 'style'),
    };
    const get = (r, k) => (idx[k] >= 0 ? (r[idx[k]] || '').trim() : '');
    return rows.slice(1).map((r, i) => {
      const type = get(r, 'type').toLowerCase();
      return {
        type: TYPES.includes(type) ? type : defaultType,
        title: get(r, 'title') || `CSV row ${i + 1}`,
        date: toDate(get(r, 'date')),
        body: get(r, 'body'),
        outcome: get(r, 'outcome'),
        tags: splitTags(get(r, 'tags')),
        model: get(r, 'model'),
        rating: parseInt(get(r, 'rating'), 10) || 0,
        url: get(r, 'url'),
        category: get(r, 'category'),
      };
    });
  }

  /* ---------- Chat exports ---------- */
  function messagesToBody(messages) {
    return messages.map(m => `**${m.role}:**\n${m.text}`).join('\n\n');
  }

  // Claude export: [{ uuid, name, created_at, chat_messages: [{ sender, text, content, created_at }] }]
  function isClaudeExport(data) {
    return Array.isArray(data) && data.length > 0 && data[0] && Array.isArray(data[0].chat_messages);
  }
  function fromClaudeExport(data) {
    return data.map(conv => {
      const messages = (conv.chat_messages || []).map(m => {
        let text = m.text || '';
        if (!text && Array.isArray(m.content)) {
          text = m.content.filter(p => p && p.type === 'text').map(p => p.text).join('\n');
        }
        return { role: m.sender === 'human' ? 'user' : 'assistant', text };
      }).filter(m => m.text);
      return {
        type: 'conversation',
        title: conv.name || 'Untitled Claude conversation',
        date: toDate(conv.created_at),
        model: 'Claude',
        tags: ['claude-export'],
        messages,
        body: messagesToBody(messages),
        source: conv.uuid ? `claude:${conv.uuid}` : '',
      };
    });
  }

  // ChatGPT export: [{ title, create_time, mapping: { id: { message: { author: {role}, content: {parts}, create_time } } }, current_node }]
  function isChatGptExport(data) {
    return Array.isArray(data) && data.length > 0 && data[0] && typeof data[0].mapping === 'object' && data[0].mapping !== null;
  }
  function fromChatGptExport(data) {
    return data.map(conv => {
      const mapping = conv.mapping || {};
      // Follow the active branch from current_node back to the root, if available.
      let chain = [];
      if (conv.current_node && mapping[conv.current_node]) {
        let id = conv.current_node;
        const seen = new Set();
        while (id && mapping[id] && !seen.has(id)) {
          seen.add(id);
          chain.unshift(mapping[id]);
          id = mapping[id].parent;
        }
      } else {
        chain = Object.values(mapping).sort((a, b) =>
          ((a.message && a.message.create_time) || 0) - ((b.message && b.message.create_time) || 0));
      }
      const messages = chain.map(n => n.message).filter(Boolean).map(m => {
        const role = (m.author && m.author.role) || 'unknown';
        const parts = (m.content && m.content.parts) || [];
        const text = parts.filter(p => typeof p === 'string').join('\n').trim();
        return { role, text };
      }).filter(m => m.text && (m.role === 'user' || m.role === 'assistant'));
      const model = chain.map(n => n.message && n.message.metadata && n.message.metadata.model_slug).find(Boolean);
      return {
        type: 'conversation',
        title: conv.title || 'Untitled ChatGPT conversation',
        date: toDate(conv.create_time),
        model: model || 'ChatGPT',
        tags: ['chatgpt-export'],
        messages,
        body: messagesToBody(messages),
        source: conv.id || conv.conversation_id ? `chatgpt:${conv.id || conv.conversation_id}` : '',
      };
    });
  }

  /* ---------- JSON ---------- */
  function fromJson(text, defaultType) {
    const data = JSON.parse(text);
    if (data && Array.isArray(data.entries)) return data.entries;      // this site's backup
    if (isClaudeExport(data)) return fromClaudeExport(data);
    if (isChatGptExport(data)) return fromChatGptExport(data);
    const list = Array.isArray(data) ? data : [data];
    // Generic array of objects: map common field names.
    return list.filter(o => o && typeof o === 'object').map((o, i) => ({
      type: TYPES.includes(o.type) ? o.type : defaultType,
      title: o.title || o.name || o.subject || `Imported item ${i + 1}`,
      date: toDate(o.date || o.created || o.created_at || o.timestamp),
      body: o.body || o.content || o.text || o.prompt || o.notes || o.description || '',
      outcome: o.outcome || o.result || '',
      tags: splitTags(o.tags || o.labels),
      model: o.model || '',
      rating: parseInt(o.rating, 10) || 0,
      url: o.url || o.link || '',
      category: o.category || o.genre || o.project || '',
      messages: Array.isArray(o.messages) ? o.messages : undefined,
    }));
  }

  /* ---------- Markdown / text ---------- */
  // Supports optional YAML-ish front matter:
  // ---\n title: X\n date: 2026-01-01\n tags: [a, b]\n type: prompt\n---
  function fromText(text, name, defaultType) {
    let body = text.replace(/^\uFEFF/, '');
    const meta = {};
    const fm = body.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?/);
    if (fm) {
      fm[1].split(/\r?\n/).forEach(line => {
        const m = line.match(/^\s*([A-Za-z_]+)\s*:\s*(.*)$/);
        if (m) meta[m[1].toLowerCase()] = m[2].trim().replace(/^\[|\]$/g, '').replace(/^["']|["']$/g, '');
      });
      body = body.slice(fm[0].length);
    }
    let title = meta.title;
    if (!title) {
      const h = body.match(/^\s*#\s+(.+)$/m);
      title = h ? h[1].trim() : (name || 'Imported text').replace(/\.(md|markdown|txt|text)$/i, '');
    }
    const type = TYPES.includes((meta.type || '').toLowerCase()) ? meta.type.toLowerCase() : defaultType;
    return [{
      type,
      title,
      date: toDate(meta.date),
      body: body.trim(),
      tags: splitTags(meta.tags),
      model: meta.model || '',
      rating: parseInt(meta.rating, 10) || 0,
      url: meta.url || '',
      category: meta.category || meta.genre || meta.project || '',
    }];
  }

  /* ---------- Dispatcher ---------- */
  function detect(text, name) {
    const ext = ((name || '').match(/\.([a-z0-9]+)$/i) || [])[1];
    const trimmed = text.trim();
    if (ext) {
      const e = ext.toLowerCase();
      if (e === 'json') return 'json';
      if (e === 'csv') return 'csv';
      if (['md', 'markdown', 'txt', 'text'].includes(e)) return 'text';
    }
    if (/^[\[{]/.test(trimmed)) {
      try { JSON.parse(trimmed); return 'json'; } catch (_) { /* not JSON */ }
    }
    const firstLine = trimmed.split(/\r?\n/)[0] || '';
    if (/^[\w ]+(,[\w ]+)+$/.test(firstLine) && /\b(title|body|content|type|date|tags)\b/i.test(firstLine)) return 'csv';
    return 'text';
  }

  function parse(text, { name = '', defaultType = 'reference', format } = {}) {
    const kind = format || detect(text, name);
    if (kind === 'json') return fromJson(text, defaultType);
    if (kind === 'csv') return fromCsv(text, defaultType);
    return fromText(text, name, defaultType);
  }

  window.Importers = { parse, detect, toDate, splitTags, parseCsvRows, TYPES };
})();

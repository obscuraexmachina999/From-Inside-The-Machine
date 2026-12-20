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

  /* ---------- File checks ----------
     Everything imported is checked before it is parsed: allowed extension, size, binary signatures,
     text encoding and encoded (base64) payloads. A JPEG renamed to .txt or .log is refused. */
  const TEXT_EXTENSIONS = ['json', 'csv', 'md', 'markdown', 'txt', 'text'];
  /* Browsers give a site about 5 MB of storage, shared by everything it saves. A bigger file could never be kept. */
  const MAX_IMPORT_BYTES = 5 * 1024 * 1024;
  const SIGNATURES = [
    ['JPEG image', [0xFF, 0xD8, 0xFF]], ['PNG image', [0x89, 0x50, 0x4E, 0x47]], ['GIF image', [0x47, 0x49, 0x46, 0x38]],
    ['PDF document', [0x25, 0x50, 0x44, 0x46]], ['ZIP archive (or a Word/Excel file)', [0x50, 0x4B, 0x03, 0x04]], ['gzip archive', [0x1F, 0x8B]],
    ['WebP/WAV/AVI file', [0x52, 0x49, 0x46, 0x46]], ['executable', [0x4D, 0x5A]], ['ELF executable', [0x7F, 0x45, 0x4C, 0x46]],
    ['7-Zip archive', [0x37, 0x7A, 0xBC, 0xAF]], ['RAR archive', [0x52, 0x61, 0x72, 0x21]], ['SQLite database', [0x53, 0x51, 0x4C, 0x69, 0x74, 0x65]],
    ['MP3 audio', [0x49, 0x44, 0x33]], ['Ogg media', [0x4F, 0x67, 0x67, 0x53]], ['BMP image', [0x42, 0x4D]], ['TIFF image', [0x49, 0x49, 0x2A, 0x00]], ['TIFF image', [0x4D, 0x4D, 0x00, 0x2A]],
  ];
  const ENCODED = [['JPEG image', '/9j/'], ['PNG image', 'iVBORw0KGgo'], ['GIF image', 'R0lGOD'], ['PDF document', 'JVBERi0'], ['ZIP archive', 'UEsDB'], ['WebP image', 'UklGR']];

  class ImportError extends Error {}
  const extOf = name => (((name || '').match(/\.([a-z0-9]+)$/i) || [])[1] || '').toLowerCase();

  function sniffBinary(bytes) {
    for (const [what, sig] of SIGNATURES) if (sig.every((b, i) => bytes[i] === b)) return what;
    if (bytes.length >= 12 && bytes[4] === 0x66 && bytes[5] === 0x74 && bytes[6] === 0x79 && bytes[7] === 0x70) return 'HEIC/MP4 media file';
    const head = bytes.subarray(0, 8192);
    if (head.includes(0) && !(head[0] === 0xFF && head[1] === 0xFE) && !(head[0] === 0xFE && head[1] === 0xFF)) return 'binary file';
    return '';
  }

  function decodeText(bytes) {
    if (bytes[0] === 0xFF && bytes[1] === 0xFE) return new TextDecoder('utf-16le').decode(bytes.subarray(2));
    if (bytes[0] === 0xFE && bytes[1] === 0xFF) return new TextDecoder('utf-16be').decode(bytes.subarray(2));
    try { return new TextDecoder('utf-8', { fatal: true }).decode(bytes).replace(/^\uFEFF/, ''); }
    catch (_) { throw new ImportError('the file is not UTF-8 text. Save it as UTF-8 (most editors offer this under "Save as") and try again'); }
  }

  /** Refuse text that is really an encoded file or full of control characters. Also used for pasted text. */
  function checkText(text) {
    const t = text.trim();
    const uri = t.match(/^data:([\w.+/-]+)?(;[\w-]+=[\w-]+)*;base64,/i);
    if (uri) throw new ImportError(`this is an encoded file (${uri[1] || 'binary data'}), not text`);
    for (const [what, prefix] of ENCODED) if (t.startsWith(prefix) && /^[A-Za-z0-9+/=\s]+$/.test(t.slice(0, 4096))) throw new ImportError(`this is an encoded ${what} (base64), not text`);
    const compact = t.replace(/\s+/g, '');
    if (compact.length > 2048 && /^[A-Za-z0-9+/]+={0,2}$/.test(compact) && !/\s/.test(t.slice(0, 200)) ) throw new ImportError('this looks like an encoded file (one long block of base64), not text');
    const sample = t.slice(0, 20000);
    const ctrl = (sample.match(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g) || []).length;
    if (ctrl > Math.max(4, sample.length * 0.01)) throw new ImportError('this file is full of control characters, so it is probably not text');
    const bad = (sample.match(/\uFFFD/g) || []).length;
    if (bad > Math.max(4, sample.length * 0.01)) throw new ImportError('this text has broken characters; save it as UTF-8 and try again');
    return text;
  }

  /** Read and check an uploaded File (or anything with name, size and arrayBuffer()). Returns its text. */
  async function readText(file, { extensions = TEXT_EXTENSIONS, maxBytes = MAX_IMPORT_BYTES } = {}) {
    const ext = extOf(file.name);
    if (!ext || !extensions.includes(ext)) throw new ImportError(`${ext ? `.${ext}` : 'files without an extension'} can't be imported here. Use ${extensions.map(e => '.' + e).join(', ')}`);
    if (file.size === 0) throw new ImportError('the file is empty');
    if (file.size > maxBytes) throw new ImportError(`the file is ${(file.size / 1048576).toFixed(1)} MB; the limit is ${(maxBytes / 1048576).toFixed(0)} MB, because browsers keep only about 5 MB per site. Split it into smaller files`);
    const bytes = new Uint8Array(await file.arrayBuffer());
    const binary = sniffBinary(bytes);
    if (binary) throw new ImportError(`this is a ${binary} with a .${ext} name, not text`);
    return checkText(decodeText(bytes));
  }

  /** Check the shape of a file before importing it, with messages a person can act on. */
  function validateFormat(text, kind) {
    if (kind === 'json') {
      try { JSON.parse(text); } catch (e) {
        const pos = +((e.message.match(/position (\d+)/) || [])[1]);
        const where = Number.isFinite(pos) ? ` (line ${text.slice(0, pos).split('\n').length})` : '';
        throw new ImportError(`this JSON is malformed${where}: ${e.message}`);
      }
    }
    if (kind === 'csv') {
      let quotes = 0;
      for (let i = 0; i < text.length; i++) if (text[i] === '"') quotes++;
      if (quotes % 2) throw new ImportError('this CSV has an unclosed quote mark, so its rows cannot be read reliably');
    }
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
    validateFormat(text, kind);
    if (kind === 'json') return fromJson(text, defaultType);
    if (kind === 'csv') return fromCsv(text, defaultType);
    return fromText(text, name, defaultType);
  }

  /** One request per data file per page load, shared by every module that needs it. */
  const dataCache = new Map();
  function fetchJson(path) {
    if (!dataCache.has(path)) {
      dataCache.set(path, fetch(path, { cache: 'no-cache' }).then(res => {
        if (!res.ok) throw new Error(`${path}: HTTP ${res.status}`);
        return res.json();
      }));
      dataCache.get(path).catch(() => dataCache.delete(path));   // allow a retry after a failure
    }
    return dataCache.get(path);
  }
  window.SiteData = { fetchJson };

  window.Importers = { parse, detect, toDate, splitTags, parseCsvRows, TYPES, readText, checkText, validateFormat, ImportError, MAX_IMPORT_BYTES, TEXT_EXTENSIONS };
})();

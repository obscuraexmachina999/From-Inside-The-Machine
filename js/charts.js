/*
 * Charts: a small dependency-free SVG chart renderer.
 *
 * Dataset shape: { title, columns: [labelCol, series1, series2, ...], rows: [[label, v1, v2, ...], ...], unit }
 * The first column holds the category / x value; every other column is a numeric series.
 *
 * Types: bar, hbar, stacked, line, area, pie, donut, scatter, radar, histogram, heatmap, table
 *
 * All labels come from user data, so text is only ever set with textContent.
 */
(function () {
  'use strict';

  const SVGNS = 'http://www.w3.org/2000/svg';
  const MAX_SERIES = 8;      // categorical palette size; never generate a 9th hue
  const MAX_SCATTER = 3;     // all-pairs-safe slots for scatter
  const MAX_SLICES = 6;      // pie/donut: fold the rest into "Other"

  const TYPES = [
    ['bar', 'Bar (columns)'], ['hbar', 'Horizontal bar'], ['stacked', 'Stacked bar'],
    ['line', 'Line'], ['area', 'Area'], ['pie', 'Pie'], ['donut', 'Donut'],
    ['scatter', 'Scatter'], ['radar', 'Radar'], ['histogram', 'Histogram'],
    ['heatmap', 'Heatmap'], ['table', 'Table only'],
  ];

  // Sequential ramp (one hue, light -> dark) for heatmaps.
  const RAMP = ['#cce3fd', '#b6d5f8', '#9dc8f7', '#84b9f3', '#6aabf1', '#519ced', '#338ced', '#257de0', '#2370cd', '#1b64be', '#1757ac', '#0f4a96', '#0e3d7e'];

  /* ---------- helpers ---------- */
  function svg(tag, attrs, parent) {
    const e = document.createElementNS(SVGNS, tag);
    for (const k in attrs) if (attrs[k] !== undefined && attrs[k] !== null) e.setAttribute(k, attrs[k]);
    if (parent) parent.appendChild(e);
    return e;
  }
  function html(tag, cls, parent, text) {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text !== undefined) e.textContent = text;
    if (parent) parent.appendChild(e);
    return e;
  }
  function text(parent, x, y, str, attrs = {}) {
    const t = svg('text', { x, y, ...attrs }, parent);
    t.textContent = str;
    return t;
  }

  function num(v) {
    if (typeof v === 'number') return isFinite(v) ? v : null;
    if (v === null || v === undefined) return null;
    const s = String(v).replace(/[,\s$€£%]/g, '');
    if (s === '') return null;
    const n = Number(s);
    return isFinite(n) ? n : null;
  }

  function fmt(n, unit) {
    if (n === null || n === undefined || !isFinite(n)) return '—';
    const a = Math.abs(n);
    let s;
    if (a >= 1e9) s = (n / 1e9).toFixed(a >= 1e10 ? 0 : 1) + 'B';
    else if (a >= 1e6) s = (n / 1e6).toFixed(a >= 1e7 ? 0 : 1) + 'M';
    else if (a >= 1e4) s = (n / 1e3).toFixed(a >= 1e5 ? 0 : 1) + 'K';
    else s = Number.isInteger(n) ? n.toLocaleString() : (+n.toFixed(2)).toLocaleString();
    s = s.replace(/\.0([KMB])$/, '$1');
    return unit ? (unit === '%' ? s + '%' : `${s} ${unit}`) : s;
  }

  function niceScale(min, max, count = 5) {
    if (min === max) { if (min === 0) max = 1; else if (min > 0) min = 0; else max = 0; }
    const span = max - min;
    const raw = span / count;
    const mag = Math.pow(10, Math.floor(Math.log10(raw)));
    const step = [1, 2, 2.5, 5, 10].map(m => m * mag).find(s => s >= raw) || 10 * mag;
    const lo = Math.floor(min / step) * step;
    const hi = Math.ceil(max / step) * step;
    const ticks = [];
    for (let v = lo; v <= hi + step / 2; v += step) ticks.push(+v.toFixed(10));
    return { min: lo, max: hi, ticks };
  }

  function parse(ds) {
    const cols = (ds.columns || []).map(String);
    const rows = (ds.rows || []).filter(r => Array.isArray(r) && r.length);
    const labels = rows.map(r => String(r[0] ?? ''));
    const series = cols.slice(1).map((name, j) => ({ name: name || `Series ${j + 1}`, slot: j, values: rows.map(r => num(r[j + 1])) }));
    return { labels, series, cols, rows };
  }

  /** Rounded data-end bar: square at the baseline, 4px radius at the data end. */
  function barPath(x, base, end, w, horizontal) {
    const len = Math.abs(end - base);
    const r = Math.min(4, len, w / 2);
    if (!horizontal) {
      const up = end < base;
      const y0 = base, y1 = end, d = up ? 1 : -1;
      return `M${x},${y0} V${y1 + d * r} Q${x},${y1} ${x + r},${y1} H${x + w - r} Q${x + w},${y1} ${x + w},${y1 + d * r} V${y0} Z`;
    }
    const right = end > base;
    const d = right ? -1 : 1;
    return `M${base},${x} H${end + d * r} Q${end},${x} ${end},${x + r} V${x + w - r} Q${end},${x + w} ${end + d * r},${x + w} H${base} Z`;
  }

  /* ---------- tooltip ---------- */
  let tip;
  function tooltip() {
    if (!tip) { tip = html('div', 'viz-tip', document.body); tip.setAttribute('role', 'tooltip'); }
    return tip;
  }
  /** rows: [{ value, name, slot, kind }] ; title: string */
  function showTip(evt, title, rows) {
    const t = tooltip();
    t.replaceChildren();
    if (title) html('div', 'viz-tip-title', t, title);
    for (const r of rows) {
      const line = html('div', 'viz-tip-row', t);
      const key = html('span', `viz-key ${r.kind || 'line'}`, line);
      if (r.slot !== undefined) key.style.background = `var(--series-${(r.slot % MAX_SERIES) + 1})`;
      if (r.color) key.style.background = r.color;
      html('strong', '', line, r.value);
      if (r.name) html('span', 'viz-tip-name', line, r.name);
    }
    t.classList.add('show');
    const pad = 14;
    let x, y;
    if (evt.clientX !== undefined && evt.type !== 'focus') { x = evt.clientX; y = evt.clientY; }
    else { const b = evt.target.getBoundingClientRect(); x = b.left + b.width / 2; y = b.top; }
    const w = t.offsetWidth, h = t.offsetHeight;
    t.style.left = Math.min(window.innerWidth - w - 8, x + pad) + 'px';
    t.style.top = (y - h - pad < 8 ? y + pad : y - h - pad) + 'px';
  }
  function hideTip() { if (tip) tip.classList.remove('show'); }

  function bindMarkTip(mark, title, rows) {
    mark.setAttribute('tabindex', '0');
    mark.setAttribute('aria-label', `${title}: ${rows.map(r => `${r.name ? r.name + ' ' : ''}${r.value}`).join(', ')}`);
    mark.addEventListener('pointermove', e => showTip(e, title, rows));
    mark.addEventListener('focus', e => showTip(e, title, rows));
    mark.addEventListener('pointerleave', hideTip);
    mark.addEventListener('blur', hideTip);
  }

  /* ---------- legend & notes ---------- */
  function legend(container, items, kind) {
    if (items.length < 2) return;
    const ul = html('ul', 'viz-legend', container);
    items.forEach(it => {
      const li = html('li', '', ul);
      const sw = html('span', `viz-key ${kind}`, li);
      sw.style.background = it.color || `var(--series-${(it.slot % MAX_SERIES) + 1})`;
      html('span', '', li, it.name);
    });
  }
  function note(container, msg) { html('p', 'viz-note', container, msg); }

  /* ---------- cartesian axes ---------- */
  function frame(width, height, labels, scale, opts = {}) {
    const tickW = Math.max(...scale.ticks.map(t => fmt(t).length)) * 7 + 12;
    const m = { top: 16, right: opts.right || 16, bottom: 30, left: Math.max(36, tickW) };
    const W = width - m.left - m.right, H = height - m.top - m.bottom;
    const root = svg('svg', { viewBox: `0 0 ${width} ${height}`, width, height, class: 'viz-svg', role: 'img' });
    const y = v => m.top + H - ((v - scale.min) / (scale.max - scale.min)) * H;
    const grid = svg('g', { class: 'viz-grid' }, root);
    scale.ticks.forEach(t => {
      svg('line', { x1: m.left, x2: m.left + W, y1: y(t), y2: y(t) }, grid);
      text(grid, m.left - 8, y(t) + 4, fmt(t), { 'text-anchor': 'end', class: 'viz-tick' });
    });
    svg('line', { x1: m.left, x2: m.left + W, y1: y(Math.max(scale.min, Math.min(0, scale.max))), y2: y(Math.max(scale.min, Math.min(0, scale.max))), class: 'viz-axis' }, root);
    // x labels: skip to avoid collisions
    const n = labels.length;
    const band = W / Math.max(1, n);
    const maxChars = Math.max(1, ...labels.map(l => l.length));
    const every = Math.max(1, Math.ceil((maxChars * 6.5 + 8) / band));
    const xs = i => opts.points ? m.left + (n === 1 ? W / 2 : (i * W) / (n - 1)) : m.left + band * i + band / 2;
    labels.forEach((l, i) => {
      if (i % every !== 0 && i !== n - 1) return;
      if (i === n - 1 && i % every !== 0 && (i % every) < every / 2) return;
      const short = l.length > 14 ? l.slice(0, 13) + '…' : l;
      text(root, xs(i), m.top + H + 18, short, { 'text-anchor': 'middle', class: 'viz-tick' });
    });
    return { root, m, W, H, y, xs, band };
  }

  /* ---------- renderers ---------- */
  function renderBar(box, d, width, unit, stacked) {
    const series = d.series.slice(0, MAX_SERIES);
    const n = d.labels.length, k = series.length;
    let lo = 0, hi = 0;
    if (stacked) {
      d.labels.forEach((_, i) => {
        let pos = 0, neg = 0;
        series.forEach(s => { const v = s.values[i] || 0; if (v >= 0) pos += v; else neg += v; });
        hi = Math.max(hi, pos); lo = Math.min(lo, neg);
      });
    } else series.forEach(s => s.values.forEach(v => { if (v !== null) { hi = Math.max(hi, v); lo = Math.min(lo, v); } }));
    const scale = niceScale(lo, hi);
    const f = frame(width, 280, d.labels, scale);
    const base = f.y(0);
    const marks = svg('g', {}, f.root);
    const barW = stacked ? Math.min(24, f.band * 0.6) : Math.min(24, (f.band * 0.75 - 2 * (k - 1)) / k);
    d.labels.forEach((label, i) => {
      const cx = f.xs(i);
      if (stacked) {
        let pos = 0, neg = 0;
        const segs = series.map(s => ({ s, v: s.values[i] || 0 })).filter(x => x.v !== 0);
        const lastPos = segs.filter(x => x.v > 0).pop(), lastNeg = segs.filter(x => x.v < 0).pop();
        segs.forEach(({ s, v }) => {
          const from = v >= 0 ? pos : neg;
          const to = from + v;
          if (v >= 0) pos = to; else neg = to;
          let y0 = f.y(from), y1 = f.y(to);
          // 2px surface gap between stacked segments
          if (from !== 0) y0 += v >= 0 ? -1 : 1;
          if ((v >= 0 && s !== lastPos.s) || (v < 0 && s !== lastNeg.s)) y1 += v >= 0 ? 1 : -1;
          const isEnd = (v >= 0 && s === lastPos.s) || (v < 0 && s === lastNeg.s);
          const p = isEnd ? barPath(cx - barW / 2, y0, y1, barW) : `M${cx - barW / 2},${Math.min(y0, y1)} h${barW} V${Math.max(y0, y1)} h${-barW} Z`;
          const path = svg('path', { d: p, class: `viz-mark s${s.slot + 1}` }, marks);
          bindMarkTip(path, label, [{ value: fmt(v, unit), name: s.name, slot: s.slot, kind: 'box' }]);
        });
      } else {
        const groupW = k * barW + (k - 1) * 2;
        series.forEach((s, j) => {
          const v = s.values[i];
          if (v === null) return;
          const x = cx - groupW / 2 + j * (barW + 2);
          const path = svg('path', { d: barPath(x, base, f.y(v), barW), class: `viz-mark s${s.slot + 1}` }, marks);
          bindMarkTip(path, label, [{ value: fmt(v, unit), name: k > 1 ? s.name : '', slot: s.slot, kind: 'box' }]);
        });
      }
    });
    // Label the extreme of a single series (selective direct label)
    if (!stacked && k === 1 && n) {
      const vals = series[0].values;
      let mi = -1;
      vals.forEach((v, i) => { if (v !== null && (mi < 0 || v > vals[mi])) mi = i; });
      if (mi >= 0) text(f.root, f.xs(mi), f.y(vals[mi]) - 6, fmt(vals[mi], unit), { 'text-anchor': 'middle', class: 'viz-label' });
    }
    box.appendChild(f.root);
    legend(box, series, 'box');
    if (d.series.length > MAX_SERIES) note(box, `Showing the first ${MAX_SERIES} of ${d.series.length} series. The table view has all of them.`);
  }

  function renderHBar(box, d, width, unit) {
    const series = d.series.slice(0, MAX_SERIES);
    const k = series.length, n = d.labels.length;
    const barW = Math.min(18, k > 1 ? 12 : 18);
    const rowH = k * barW + (k - 1) * 2 + 14;
    const labelW = Math.min(160, Math.max(...d.labels.map(l => l.length), 4) * 7 + 12);
    const m = { top: 8, right: 56, bottom: 24, left: labelW };
    const height = m.top + m.bottom + rowH * n;
    let lo = 0, hi = 0;
    series.forEach(s => s.values.forEach(v => { if (v !== null) { hi = Math.max(hi, v); lo = Math.min(lo, v); } }));
    const scale = niceScale(lo, hi, 4);
    const W = width - m.left - m.right;
    const x = v => m.left + ((v - scale.min) / (scale.max - scale.min)) * W;
    const root = svg('svg', { viewBox: `0 0 ${width} ${height}`, width, height, class: 'viz-svg', role: 'img' });
    const grid = svg('g', { class: 'viz-grid' }, root);
    scale.ticks.forEach(t => {
      svg('line', { x1: x(t), x2: x(t), y1: m.top, y2: height - m.bottom }, grid);
      text(grid, x(t), height - 6, fmt(t), { 'text-anchor': 'middle', class: 'viz-tick' });
    });
    svg('line', { x1: x(0), x2: x(0), y1: m.top, y2: height - m.bottom, class: 'viz-axis' }, root);
    d.labels.forEach((label, i) => {
      const top = m.top + i * rowH + 7;
      const short = label.length > 22 ? label.slice(0, 21) + '…' : label;
      text(root, m.left - 8, top + (rowH - 14) / 2 + 4, short, { 'text-anchor': 'end', class: 'viz-tick' });
      series.forEach((s, j) => {
        const v = s.values[i];
        if (v === null) return;
        const y = top + j * (barW + 2);
        const path = svg('path', { d: barPath(y, x(0), x(v), barW, true), class: `viz-mark s${s.slot + 1}` }, root);
        bindMarkTip(path, label, [{ value: fmt(v, unit), name: k > 1 ? s.name : '', slot: s.slot, kind: 'box' }]);
        if (k === 1) text(root, x(v) + (v >= 0 ? 6 : -6), y + barW / 2 + 4, fmt(v, unit), { 'text-anchor': v >= 0 ? 'start' : 'end', class: 'viz-label' });
      });
    });
    box.appendChild(root);
    legend(box, series, 'box');
  }

  function renderLine(box, d, width, unit, area) {
    const series = d.series.slice(0, MAX_SERIES);
    let lo = Infinity, hi = -Infinity;
    series.forEach(s => s.values.forEach(v => { if (v !== null) { lo = Math.min(lo, v); hi = Math.max(hi, v); } }));
    if (!isFinite(lo)) { lo = 0; hi = 1; }
    if (area || lo > 0 && lo < hi * 0.5) lo = Math.min(0, lo);
    const scale = niceScale(lo, hi);
    const named = series.length > 1 && series.length <= 4;
    const f = frame(width, 280, d.labels, scale, { points: true, right: named ? 90 : 40 });
    const g = svg('g', {}, f.root);
    const ends = [];
    series.forEach(s => {
      const pts = s.values.map((v, i) => v === null ? null : [f.xs(i), f.y(v)]);
      // break the line at gaps
      let dStr = '', pen = false;
      pts.forEach(p => { if (!p) { pen = false; return; } dStr += (pen ? 'L' : 'M') + p[0] + ',' + p[1]; pen = true; });
      if (area) {
        const valid = pts.map((p, i) => p && [p, i]).filter(Boolean);
        if (valid.length > 1) {
          const a = `M${valid[0][0][0]},${f.y(Math.max(scale.min, 0))} ` + valid.map(([p]) => `L${p[0]},${p[1]}`).join(' ') + ` L${valid[valid.length - 1][0][0]},${f.y(Math.max(scale.min, 0))} Z`;
          svg('path', { d: a, class: `viz-area s${s.slot + 1}` }, g);
        }
      }
      svg('path', { d: dStr, class: `viz-line s${s.slot + 1}` }, g);
      const last = pts.map((p, i) => p && [p, i]).filter(Boolean).pop();
      if (last) {
        svg('circle', { cx: last[0][0], cy: last[0][1], r: 4, class: `viz-dot s${s.slot + 1}` }, g);
        ends.push({ s, p: last[0], v: s.values[last[1]] });
      }
    });
    // end labels: one series -> value; 2-4 series -> names, only when they sit apart
    if (series.length === 1 && ends[0]) text(f.root, ends[0].p[0] + 8, ends[0].p[1] + 4, fmt(ends[0].v, unit), { class: 'viz-label' });
    let labelled = false;
    if (named) {
      const ys = ends.map(e => e.p[1]).sort((a, b) => a - b);
      const apart = ys.every((y, i) => i === 0 || y - ys[i - 1] >= 14);
      if (apart) {
        labelled = true;
        ends.forEach(e => text(f.root, e.p[0] + 8, e.p[1] + 4, e.s.name.length > 12 ? e.s.name.slice(0, 11) + '…' : e.s.name, { class: 'viz-label' }));
      }
    }
    // crosshair hover layer
    const cross = svg('line', { y1: f.m.top, y2: f.m.top + f.H, class: 'viz-cross', visibility: 'hidden' }, f.root);
    const hit = svg('rect', { x: f.m.left, y: f.m.top, width: f.W, height: f.H, fill: 'transparent', tabindex: 0, 'aria-label': 'Chart values: use the arrow keys' }, f.root);
    const n = d.labels.length;
    let cur = -1;
    const at = (i, evt) => {
      cur = Math.max(0, Math.min(n - 1, i));
      cross.setAttribute('x1', f.xs(cur)); cross.setAttribute('x2', f.xs(cur));
      cross.setAttribute('visibility', 'visible');
      showTip(evt, d.labels[cur], series.map(s => ({ value: fmt(s.values[cur], unit), name: series.length > 1 ? s.name : '', slot: s.slot })));
    };
    hit.addEventListener('pointermove', e => {
      const r = f.root.getBoundingClientRect();
      const px = (e.clientX - r.left) * (width / r.width);
      at(n === 1 ? 0 : Math.round(((px - f.m.left) / f.W) * (n - 1)), e);
    });
    hit.addEventListener('keydown', e => {
      if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') { e.preventDefault(); at(cur + (e.key === 'ArrowRight' ? 1 : -1), { type: 'focus', target: hit }); }
    });
    hit.addEventListener('focus', e => at(Math.max(cur, 0), e));
    const off = () => { cross.setAttribute('visibility', 'hidden'); hideTip(); };
    hit.addEventListener('pointerleave', off);
    hit.addEventListener('blur', off);
    box.appendChild(f.root);
    if (!labelled) legend(box, series, 'line');
    if (d.series.length > MAX_SERIES) note(box, `Showing the first ${MAX_SERIES} of ${d.series.length} series.`);
  }

  function renderPie(box, d, width, unit, donut) {
    const s = d.series[0];
    if (!s) return note(box, 'Pie charts need a label column and one number column.');
    let items = d.labels.map((l, i) => ({ name: l, v: s.values[i] })).filter(x => x.v !== null && x.v > 0);
    if (!items.length) return note(box, 'No positive values to show.');
    items.sort((a, b) => b.v - a.v);
    if (items.length > MAX_SLICES) {
      const rest = items.slice(MAX_SLICES - 1);
      items = items.slice(0, MAX_SLICES - 1).concat([{ name: `Other (${rest.length})`, v: rest.reduce((a, b) => a + b.v, 0), other: true }]);
    }
    items.forEach((it, i) => { it.slot = i; if (it.other) it.color = 'var(--viz-other)'; });
    const total = items.reduce((a, b) => a + b.v, 0);
    const size = Math.min(260, width);
    const r = size / 2 - 6, inner = donut ? r * 0.6 : 0;
    const root = svg('svg', { viewBox: `0 0 ${size} ${size}`, width: size, height: size, class: 'viz-svg', role: 'img' });
    const cx = size / 2, cy = size / 2;
    let a0 = -Math.PI / 2;
    items.forEach(it => {
      const a1 = a0 + (it.v / total) * Math.PI * 2;
      const large = a1 - a0 > Math.PI ? 1 : 0;
      const p = (rad, a) => [cx + rad * Math.cos(a), cy + rad * Math.sin(a)];
      let dStr;
      if (items.length === 1) {
        dStr = `M${cx - r},${cy} a${r},${r} 0 1,0 ${2 * r},0 a${r},${r} 0 1,0 ${-2 * r},0` + (inner ? ` M${cx - inner},${cy} a${inner},${inner} 0 1,1 ${2 * inner},0 a${inner},${inner} 0 1,1 ${-2 * inner},0` : '');
      } else {
        const [x0, y0] = p(r, a0), [x1, y1] = p(r, a1);
        if (inner) {
          const [x2, y2] = p(inner, a1), [x3, y3] = p(inner, a0);
          dStr = `M${x0},${y0} A${r},${r} 0 ${large} 1 ${x1},${y1} L${x2},${y2} A${inner},${inner} 0 ${large} 0 ${x3},${y3} Z`;
        } else dStr = `M${cx},${cy} L${x0},${y0} A${r},${r} 0 ${large} 1 ${x1},${y1} Z`;
      }
      const path = svg('path', { d: dStr, class: `viz-slice ${it.other ? 'other' : 's' + (it.slot + 1)}`, 'fill-rule': 'evenodd' }, root);
      bindMarkTip(path, it.name, [{ value: `${fmt(it.v, unit)} · ${((it.v / total) * 100).toFixed(1)}%`, slot: it.other ? undefined : it.slot, color: it.color, kind: 'box' }]);
      a0 = a1;
    });
    if (donut) {
      text(root, cx, cy + 2, fmt(total, unit), { 'text-anchor': 'middle', class: 'viz-center' });
      text(root, cx, cy + 20, 'total', { 'text-anchor': 'middle', class: 'viz-tick' });
    }
    const wrap = html('div', 'viz-pie', box);
    wrap.appendChild(root);
    const ul = html('ul', 'viz-legend vertical', wrap);
    items.forEach(it => {
      const li = html('li', '', ul);
      const sw = html('span', 'viz-key box', li);
      sw.style.background = it.color || `var(--series-${it.slot + 1})`;
      html('span', '', li, it.name);
      html('span', 'viz-pct', li, `${((it.v / total) * 100).toFixed(0)}%`);
    });
  }

  function renderScatter(box, d, width, unit) {
    const xs = d.rows.map(r => num(r[0]));
    if (xs.every(v => v === null)) return note(box, 'Scatter plots need numbers in the first column (x) and in at least one other column (y).');
    const series = d.series.slice(0, MAX_SCATTER);
    let ylo = Infinity, yhi = -Infinity;
    series.forEach(s => s.values.forEach(v => { if (v !== null) { ylo = Math.min(ylo, v); yhi = Math.max(yhi, v); } }));
    const xv = xs.filter(v => v !== null);
    const sx = niceScale(Math.min(...xv), Math.max(...xv)), sy = niceScale(isFinite(ylo) ? ylo : 0, isFinite(yhi) ? yhi : 1);
    const height = 280;
    const tickW = Math.max(...sy.ticks.map(t => fmt(t).length)) * 7 + 12;
    const m = { top: 16, right: 20, bottom: 40, left: Math.max(36, tickW) };
    const W = width - m.left - m.right, H = height - m.top - m.bottom;
    const X = v => m.left + ((v - sx.min) / (sx.max - sx.min)) * W;
    const Y = v => m.top + H - ((v - sy.min) / (sy.max - sy.min)) * H;
    const root = svg('svg', { viewBox: `0 0 ${width} ${height}`, width, height, class: 'viz-svg', role: 'img' });
    const grid = svg('g', { class: 'viz-grid' }, root);
    sy.ticks.forEach(t => { svg('line', { x1: m.left, x2: m.left + W, y1: Y(t), y2: Y(t) }, grid); text(grid, m.left - 8, Y(t) + 4, fmt(t), { 'text-anchor': 'end', class: 'viz-tick' }); });
    sx.ticks.forEach(t => text(grid, X(t), m.top + H + 18, fmt(t), { 'text-anchor': 'middle', class: 'viz-tick' }));
    svg('line', { x1: m.left, x2: m.left + W, y1: m.top + H, y2: m.top + H, class: 'viz-axis' }, root);
    text(root, m.left + W / 2, height - 4, d.cols[0] || 'x', { 'text-anchor': 'middle', class: 'viz-tick' });
    series.forEach(s => {
      s.values.forEach((v, i) => {
        if (v === null || xs[i] === null) return;
        const g = svg('g', {}, root);
        svg('circle', { cx: X(xs[i]), cy: Y(v), r: 12, fill: 'transparent' }, g); // 24px hit area
        svg('circle', { cx: X(xs[i]), cy: Y(v), r: 4, class: `viz-dot s${s.slot + 1}` }, g);
        bindMarkTip(g, `${d.cols[0] || 'x'} ${fmt(xs[i])}`, [{ value: fmt(v, unit), name: s.name, slot: s.slot }]);
      });
    });
    box.appendChild(root);
    legend(box, series, 'box');
    if (d.series.length > MAX_SCATTER) note(box, `Scatter shows at most ${MAX_SCATTER} series so the colors stay distinguishable. The table view has all ${d.series.length}.`);
  }

  function renderRadar(box, d, width, unit) {
    const series = d.series.slice(0, 4);
    const n = d.labels.length;
    if (n < 3) return note(box, 'Radar charts need at least 3 rows (axes).');
    let hi = 0;
    series.forEach(s => s.values.forEach(v => { if (v !== null) hi = Math.max(hi, v); }));
    const scale = niceScale(0, hi, 4);
    const size = Math.min(360, width);
    const cx = size / 2, cy = size / 2, r = size / 2 - 56;
    const root = svg('svg', { viewBox: `0 0 ${size} ${size}`, width: size, height: size, class: 'viz-svg', role: 'img' });
    const ang = i => -Math.PI / 2 + (i * 2 * Math.PI) / n;
    const pt = (i, v) => [cx + (r * v / scale.max) * Math.cos(ang(i)), cy + (r * v / scale.max) * Math.sin(ang(i))];
    const grid = svg('g', { class: 'viz-grid' }, root);
    scale.ticks.slice(1).forEach(t => {
      svg('polygon', { points: d.labels.map((_, i) => pt(i, t).join(',')).join(' '), fill: 'none' }, grid);
      text(grid, cx + 3, cy - (r * t / scale.max) - 2, fmt(t), { class: 'viz-tick' });
    });
    d.labels.forEach((l, i) => {
      const [x, y] = pt(i, scale.max);
      svg('line', { x1: cx, y1: cy, x2: x, y2: y }, grid);
      const [lx, ly] = [cx + (r + 14) * Math.cos(ang(i)), cy + (r + 14) * Math.sin(ang(i))];
      const anchor = Math.abs(Math.cos(ang(i))) < 0.2 ? 'middle' : Math.cos(ang(i)) > 0 ? 'start' : 'end';
      text(root, lx, ly + 4, l.length > 16 ? l.slice(0, 15) + '…' : l, { 'text-anchor': anchor, class: 'viz-tick' });
    });
    series.forEach(s => {
      const pts = s.values.map((v, i) => pt(i, v || 0));
      svg('polygon', { points: pts.map(p => p.join(',')).join(' '), class: `viz-radar s${s.slot + 1}` }, root);
      pts.forEach((p, i) => {
        const g = svg('g', {}, root);
        svg('circle', { cx: p[0], cy: p[1], r: 12, fill: 'transparent' }, g);
        svg('circle', { cx: p[0], cy: p[1], r: 4, class: `viz-dot s${s.slot + 1}` }, g);
        bindMarkTip(g, d.labels[i], [{ value: fmt(s.values[i], unit), name: series.length > 1 ? s.name : '', slot: s.slot }]);
      });
    });
    const wrap = html('div', 'viz-center-wrap', box);
    wrap.appendChild(root);
    legend(box, series, 'line');
    if (d.series.length > 4) note(box, 'Radar shows at most 4 series to stay readable.');
  }

  function renderHistogram(box, d, width, unit) {
    // Use the first numeric series; with a single column, use the first column.
    let values = d.series[0] ? d.series[0].values : d.rows.map(r => num(r[0]));
    const name = d.series[0] ? d.series[0].name : (d.cols[0] || 'value');
    values = values.filter(v => v !== null);
    if (values.length < 2) return note(box, 'A histogram needs at least 2 numbers.');
    const lo = Math.min(...values), hi = Math.max(...values);
    const bins = Math.max(1, Math.min(20, Math.ceil(Math.log2(values.length) + 1)));
    const span = hi - lo || 1;
    const step = span / bins;
    const counts = new Array(bins).fill(0);
    values.forEach(v => { counts[Math.min(bins - 1, Math.floor((v - lo) / step))]++; });
    const labels = counts.map((_, i) => `${fmt(lo + i * step)}–${fmt(lo + (i + 1) * step)}`);
    const scale = niceScale(0, Math.max(...counts));
    const f = frame(width, 280, labels, scale);
    const w = f.band - 2; // touching bins with 2px surface gap
    counts.forEach((c, i) => {
      if (!c) return;
      const x = f.m.left + f.band * i + 1;
      const path = svg('path', { d: barPath(x, f.y(0), f.y(c), w), class: 'viz-mark s1' }, f.root);
      bindMarkTip(path, `${name} ${labels[i]}${unit ? ' ' + unit : ''}`, [{ value: `${c} value${c === 1 ? '' : 's'}`, slot: 0, kind: 'box' }]);
    });
    box.appendChild(f.root);
    note(box, `${values.length} values of "${name}" in ${bins} bins.`);
  }

  function rampColor(t) {
    const i = Math.max(0, Math.min(RAMP.length - 1, Math.round(t * (RAMP.length - 1))));
    return RAMP[i];
  }

  function renderHeatmap(box, d, width, unit) {
    const series = d.series;
    const n = d.labels.length, k = series.length;
    if (!k) return note(box, 'Heatmaps need row labels in the first column and numbers in the others.');
    let lo = Infinity, hi = -Infinity;
    series.forEach(s => s.values.forEach(v => { if (v !== null) { lo = Math.min(lo, v); hi = Math.max(hi, v); } }));
    if (!isFinite(lo)) { lo = 0; hi = 1; }
    const labelW = Math.min(140, Math.max(...d.labels.map(l => l.length), 3) * 7 + 12);
    const m = { top: 28, right: 8, bottom: 36, left: labelW };
    const cellW = Math.max(18, (width - m.left - m.right) / k);
    const cellH = Math.max(18, Math.min(36, cellW));
    const w = m.left + m.right + cellW * k, h = m.top + m.bottom + cellH * n;
    const root = svg('svg', { viewBox: `0 0 ${w} ${h}`, width: w, height: h, class: 'viz-svg', role: 'img' });
    series.forEach((s, j) => {
      const nm = s.name.length > Math.floor(cellW / 7) ? s.name.slice(0, Math.max(1, Math.floor(cellW / 7) - 1)) + '…' : s.name;
      text(root, m.left + j * cellW + cellW / 2, m.top - 10, nm, { 'text-anchor': 'middle', class: 'viz-tick' });
    });
    d.labels.forEach((l, i) => {
      text(root, m.left - 8, m.top + i * cellH + cellH / 2 + 4, l.length > 18 ? l.slice(0, 17) + '…' : l, { 'text-anchor': 'end', class: 'viz-tick' });
      series.forEach((s, j) => {
        const v = s.values[i];
        const t = v === null ? 0 : (v - lo) / (hi - lo || 1);
        const rect = svg('rect', { x: m.left + j * cellW + 1, y: m.top + i * cellH + 1, width: cellW - 2, height: cellH - 2, rx: 3, fill: v === null ? 'var(--viz-empty)' : rampColor(t), class: 'viz-cell' }, root);
        bindMarkTip(rect, `${l} · ${s.name}`, [{ value: fmt(v, unit), color: v === null ? undefined : rampColor(t), kind: 'box' }]);
        const label = fmt(v);
        if (v !== null && label.length * 7 + 6 < cellW && cellH >= 18) {
          text(root, m.left + j * cellW + cellW / 2, m.top + i * cellH + cellH / 2 + 4, label, { 'text-anchor': 'middle', class: t > 0.5 ? 'viz-in dark' : 'viz-in light', 'pointer-events': 'none' });
        }
      });
    });
    // scale legend
    const lg = svg('g', {}, root);
    const lw = Math.min(160, cellW * k);
    RAMP.forEach((c, i) => svg('rect', { x: m.left + (i * lw) / RAMP.length, y: h - 22, width: lw / RAMP.length + 0.5, height: 8, fill: c }, lg));
    text(lg, m.left, h - 2, fmt(lo, unit), { class: 'viz-tick' });
    text(lg, m.left + lw, h - 2, fmt(hi, unit), { 'text-anchor': 'end', class: 'viz-tick' });
    const wrap = html('div', 'viz-scroll', box);
    wrap.appendChild(root);
  }

  function renderTable(box, d, unit) {
    const wrap = html('div', 'viz-table-wrap', box);
    const table = html('table', 'viz-table', wrap);
    const thead = html('thead', '', table);
    const hr = html('tr', '', thead);
    d.cols.forEach(c => html('th', '', hr, c));
    const tbody = html('tbody', '', table);
    d.rows.forEach(r => {
      const tr = html('tr', '', tbody);
      d.cols.forEach((_, j) => {
        const v = r[j];
        const n = j > 0 ? num(v) : null;
        html('td', n !== null ? 'num' : '', tr, n !== null ? fmt(n, unit) : String(v ?? ''));
      });
    });
    if (!d.rows.length) note(box, 'No rows yet.');
  }

  /* ---------- public ---------- */
  function render(container, ds, type) {
    container.replaceChildren();
    container.classList.add('viz-root');
    const d = parse(ds);
    const unit = ds.unit || '';
    type = type || ds.chart || 'bar';
    if (!d.rows.length) { note(container, 'No data yet. Add rows to see a chart.'); return; }
    if (type !== 'table' && type !== 'scatter' && type !== 'histogram' && !d.series.some(s => s.values.some(v => v !== null))) {
      note(container, 'No numbers found. The first column is the label; the other columns need numbers.');
      renderTable(container, d, unit);
      return;
    }
    const width = Math.max(260, Math.floor(container.clientWidth || 600));
    try {
      ({
        bar: () => renderBar(container, d, width, unit, false),
        stacked: () => renderBar(container, d, width, unit, true),
        hbar: () => renderHBar(container, d, width, unit),
        line: () => renderLine(container, d, width, unit, false),
        area: () => renderLine(container, d, width, unit, true),
        pie: () => renderPie(container, d, width, unit, false),
        donut: () => renderPie(container, d, width, unit, true),
        scatter: () => renderScatter(container, d, width, unit),
        radar: () => renderRadar(container, d, width, unit),
        histogram: () => renderHistogram(container, d, width, unit),
        heatmap: () => renderHeatmap(container, d, width, unit),
        table: () => renderTable(container, d, unit),
      }[type] || (() => renderBar(container, d, width, unit, false)))();
    } catch (err) {
      console.error(err);
      container.replaceChildren();
      note(container, 'This data could not be drawn as a ' + type + ' chart. Try another type or the table view.');
    }
  }

  function table(container, ds) {
    container.replaceChildren();
    renderTable(container, parse(ds), ds.unit || '');
  }

  window.Charts = { render, table, TYPES, num, fmt };
})();

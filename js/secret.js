/* Hidden rooms: a training terminal, the operator's thank-you transmission, channel 00 and the encrypted conspiracy board.
   The board's text is published encrypted (AES-GCM, key from a passphrase via PBKDF2), so reading the site's code doesn't reveal it. */
(function () {
  'use strict';
  const $ = s => document.querySelector(s);
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  const K_PROG = 'fitm.term.v1', K_PASS = 'fitm.redstring', K_LOCAL = 'fitm.conspiracy.v1';
  let ctx = { show: () => {}, toast: () => {}, markdown: s => `<p>${esc(s)}</p>` };
  let secret = { message: '', signature: '' };
  let board = { sets: [], updatedAt: '' };   // published: one encrypted set per signal, rotated daily
  let local = null;                                                       // owner's unpublished copy
  let theories = null;                                                    // decrypted, in memory only

  const owner = () => !!(window.Owner && window.Owner.isOn());
  const cipher = () => local || board;
  const dayNo = () => Math.floor(Date.now() / 864e5);
  // Every visitor gets their own seat: their own set of theories, their own signal, their own route in.
  const seat = (() => { let n = parseInt(localStorage.getItem('fitm.cx.seat'), 10); if (!Number.isFinite(n)) { n = Math.floor(Math.random() * 1e6); localStorage.setItem('fitm.cx.seat', String(n)); } return n; })();
  const todaySet = () => { const s = cipher().sets; return s.length ? s[seat % s.length] : null; };
  const cleanSignal = v => String(v || '').toUpperCase().replace(/[^A-Z0-9 ]/g, '').replace(/\s+/g, ' ').trim().slice(0, 40);
  let channels = [], names = {};
  /** The channel the static hides behind changes every day. */
  const afterView = () => (channels.length ? channels[(dayNo() * 7 + seat * 3 + 3) % channels.length] : '');

  /* ---------- crypto ---------- */
  const te = new TextEncoder(), td = new TextDecoder();
  const b64 = buf => btoa(String.fromCharCode(...new Uint8Array(buf)));
  const unb64 = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));
  const normPass = s => String(s || '').toLowerCase().replace(/[^a-z0-9]/g, '');
  async function keyFor(pass, salt) {
    const base = await crypto.subtle.importKey('raw', te.encode(normPass(pass)), 'PBKDF2', false, ['deriveKey']);
    return crypto.subtle.deriveKey({ name: 'PBKDF2', salt, iterations: 250000, hash: 'SHA-256' }, base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
  }
  async function decrypt(pass, c = todaySet()) {
    if (!c || !c.ct) return null;
    try {
      const key = await keyFor(pass, unb64(c.salt));
      const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(c.iv) }, key, unb64(c.ct));
      const d = JSON.parse(td.decode(plain));
      return Array.isArray(d.theories) ? d.theories : [];
    } catch (e) { return null; }
  }
  async function encrypt(pass, list) {
    const salt = crypto.getRandomValues(new Uint8Array(16)), iv = crypto.getRandomValues(new Uint8Array(12));
    const key = await keyFor(pass, salt);
    const ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, te.encode(JSON.stringify({ theories: list })));
    return { salt: b64(salt), iv: b64(iv), ct: b64(ct) };
  }

  /* ---------- data ---------- */
  async function load() {
    try { local = JSON.parse(localStorage.getItem(K_LOCAL) || 'null'); } catch (e) { local = null; }
    if (local && !Array.isArray(local.sets)) local = null;
    if (location.protocol === 'file:') return;
    try {
      const [s, c] = await Promise.all([fetch('data/secret.json', { cache: 'no-cache' }), fetch('data/conspiracy.json', { cache: 'no-cache' })]);
      if (s.ok) { const d = await s.json(); secret = { message: String(d.message || ''), signature: String(d.signature || '') }; }
      if (c.ok) {
        const d = await c.json();
        board = { sets: (Array.isArray(d.sets) ? d.sets : []).filter(x => x && x.ct && x.salt && x.iv).map(x => ({ salt: String(x.salt), iv: String(x.iv), ct: String(x.ct), signal: cleanSignal(x.signal) })).filter(x => x.signal), updatedAt: String(d.updatedAt || '') };
      }
    } catch (e) { /* offline: the hidden rooms stay quiet */ }
    if (local && board.updatedAt && board.updatedAt >= String(local.updatedAt || '')) { local = null; localStorage.removeItem(K_LOCAL); }
  }

  /* ---------- terminal ---------- */
  const FS = {
    '~': { type: 'dir', kids: ['readme.txt', 'notes', 'logs', '.static.log'] },
    '~/readme.txt': { type: 'file', text: 'You found the room\'s terminal.\nEverything here is practice: nothing you type can break the site.\nType "mission" any time to see your current task.' },
    '~/notes': { type: 'dir', kids: ['todo.txt', 'tapes.txt'] },
    '~/notes/todo.txt': { type: 'file', text: '- fix the radiator\n- label the tapes\n- stop leaving the lamp on' },
    '~/notes/tapes.txt': { type: 'file', text: 'phonk / grunge / trip-hop / grime / nu-metal\n(the crate is getting heavy)' },
    '~/logs': { type: 'dir', kids: ['radio.log'] },
    '~/logs/radio.log': { type: 'file', text: '02:11 carrier lost\n02:14 carrier lost\n02:19 static on all bands\n02:23 faint signal past the last channel\n02:31 carrier lost\n02:40 lamp flickered, static got louder\n02:52 carrier lost' },
    '~/.static.log': { type: 'file', get text() { return `it only comes through in the dark.\nlights out. tune to ${(names[afterView()] || 'the last channel').toLowerCase()}. one more turn.\nlisten to the dot. then: decrypt <what you heard>\n(this is your route. nobody else's. it won't be the same tomorrow.)`; } },
  };
  const MISSIONS = [
    { say: 'Find out who you are. Type: whoami', ok: c => c === 'whoami' },
    { say: 'Print where you are. Type: pwd', ok: c => c === 'pwd' },
    { say: 'List what\'s here. Type: ls', ok: c => c === 'ls' },
    { say: 'Read a file. Type: cat readme.txt', ok: c => /^cat (\.\/)?readme\.txt$/.test(c) },
    { say: 'Move into a folder. Type: cd logs', ok: (c, st) => st.cwd === '~/logs' },
    { say: 'Search a file for a word. Type: grep signal radio.log', ok: c => /^grep signal (\.\/)?radio\.log$/.test(c) },
    { say: 'Go back up a level. Type: cd ..', ok: (c, st) => st.cwd === '~' },
    { say: 'Some files hide. Show them all. Type: ls -a', ok: c => c === 'ls -a' },
    { say: 'Read the hidden file. Type: cat .static.log', ok: c => /^cat (\.\/)?\.static\.log$/.test(c) },
  ];
  let st = { cwd: '~', step: 0, done: false };
  try { st = { ...st, ...JSON.parse(localStorage.getItem(K_PROG) || '{}') }; st.cwd = '~'; } catch (e) { /* fresh start */ }
  const saveProg = () => localStorage.setItem(K_PROG, JSON.stringify({ step: st.step, done: st.done }));
  const history = [];
  let hIdx = 0;

  function resolve(arg) {
    let parts = st.cwd.split('/');
    for (const p of String(arg || '').split('/').filter(Boolean)) {
      if (p === '~') parts = ['~'];
      else if (p === '..') { if (parts.length > 1) parts.pop(); }
      else if (p !== '.') parts.push(p);
    }
    return parts.join('/');
  }
  const out = (html, cls) => { const o = $('#termOut'); o.insertAdjacentHTML('beforeend', `<div class="t-line${cls ? ' ' + cls : ''}">${html}</div>`); o.scrollTop = o.scrollHeight; };
  const say = (text, cls) => out(esc(text).replace(/\n/g, '<br>'), cls);
  const mission = () => (st.done ? say('Training complete. A transmission is waiting for you. Type: thanks', 't-ok') : say(`MISSION ${st.step + 1}/${MISSIONS.length}: ${MISSIONS[st.step].say}`, 't-mission'));

  async function run(raw) {
    const line = raw.trim().replace(/\s+/g, ' ');
    out(`<span class="t-prompt">visitor@room:${esc(st.cwd)}$</span> ${esc(raw)}`);
    if (!line) return;
    const [cmd, ...args] = line.split(' ');
    const a = args.join(' ');
    switch (cmd) {
      case 'help': say('commands: whoami  pwd  ls [-a]  cd <dir>  cat <file>  grep <word> <file>  echo <text>  clear  mission  man <command>  exit'); break;
      case 'man': {
        const m = { ls: 'ls: list a folder. ls -a also shows hidden files (names starting with a dot).', cd: 'cd: change folder. cd .. goes up one, cd ~ goes home.', cat: 'cat: print a file.', grep: 'grep: print the lines of a file that contain a word.', pwd: 'pwd: print the folder you\'re in.', whoami: 'whoami: print your user name.' };
        say(m[a] || (a ? `No manual entry for ${a}.` : 'What manual page do you want? Try: man ls')); break;
      }
      case 'whoami': say('visitor'); break;
      case 'pwd': say(st.cwd.replace('~', '/home/visitor')); break;
      case 'ls': {
        const all = args.includes('-a'), path = resolve(args.filter(x => x !== '-a')[0] || '.'), node = FS[path];
        if (!node) say(`ls: cannot access '${args[0]}': No such file or directory`, 't-err');
        else if (node.type === 'file') say(path.split('/').pop());
        else out(node.kids.filter(k => all || !k.startsWith('.')).map(k => (FS[`${path}/${k}`].type === 'dir' ? `<span class="t-dir">${esc(k)}/</span>` : esc(k))).join('  ') || '&nbsp;');
        break;
      }
      case 'cd': {
        const path = resolve(a || '~'), node = FS[path];
        if (!node) say(`cd: ${a}: No such file or directory`, 't-err');
        else if (node.type !== 'dir') say(`cd: ${a}: Not a directory`, 't-err');
        else st.cwd = path;
        break;
      }
      case 'cat': {
        const node = FS[resolve(a)];
        if (!a) say('cat: tell me which file, like: cat readme.txt', 't-err');
        else if (!node) say(`cat: ${a}: No such file or directory`, 't-err');
        else if (node.type === 'dir') say(`cat: ${a}: Is a directory`, 't-err');
        else say(node.text);
        break;
      }
      case 'grep': {
        const [word, file] = args, node = FS[resolve(file)];
        if (!word || !file) say('usage: grep <word> <file>', 't-err');
        else if (!node || node.type !== 'file') say(`grep: ${file}: No such file`, 't-err');
        else { const hits = node.text.split('\n').filter(l => l.toLowerCase().includes(word.toLowerCase())); out(hits.map(l => esc(l).replace(new RegExp(esc(word).replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi'), m => `<mark>${m}</mark>`)).join('<br>') || '&nbsp;'); }
        break;
      }
      case 'echo': say(a); break;
      case 'clear': $('#termOut').innerHTML = ''; break;
      case 'mission': mission(); return;
      case 'exit': $('#termDialog').close(); return;
      case 'sudo': say('visitor is not in the sudoers file. This incident will be reported. (not really)', 't-err'); break;
      case 'thanks':
        if (!st.done) { say('thanks: command not found', 't-err'); break; }
        $('#termDialog').close(); transmission(); return;
      case 'decrypt': {
        if (!a) { say('decrypt: nothing to decrypt', 't-err'); break; }
        if (!todaySet()) { say('decrypt: the board is empty. Nothing has been pinned yet.', 't-err'); break; }
        say('decrypting…', 't-dim');
        const list = await decrypt(a);
        if (!list) { say(localStorage.getItem(K_PASS) === normPass(a) ? 'decrypt: that signal went dead. It moved.' : 'decrypt: wrong signal. Listen again.', 't-err'); break; }
        theories = list; localStorage.setItem(K_PASS, normPass(a));
        say('ACCESS GRANTED. They don\'t want you to see this.', 't-ok');
        setTimeout(() => { $('#termDialog').close(); ctx.show('conspiracy'); }, 900);
        return;
      }
      case 'wall':
        if (!owner()) { say('wall: command not found. Type "help".', 't-err'); break; }
        $('#termDialog').close(); ctx.show('conspiracy'); return;
      case 'redstring': {
        const pass = localStorage.getItem(K_PASS);
        const list = pass && await decrypt(pass);
        if (!list) { say(pass ? 'redstring: the string\'s been cut. Find the signal again.' : 'redstring: command not found', 't-err'); break; }
        theories = list; $('#termDialog').close(); ctx.show('conspiracy'); return;
      }
      default: say(`${cmd}: command not found. Type "help".`, 't-err');
    }
    if (!st.done && MISSIONS[st.step].ok(line, st)) {
      st.step++;
      if (st.step >= MISSIONS.length) { st.done = true; say('✔ TRAINING COMPLETE.', 't-ok'); }
      else say('✔ done', 't-ok');
      saveProg(); mission();
    }
  }

  function openTerminal() {
    const d = $('#termDialog');
    if (d.open) return;
    if (!$('#termOut').childElementCount) { say('ROOM TERMINAL v0.6 · type "help" for commands', 't-dim'); mission(); }
    d.showModal();
    setTimeout(() => $('#termIn').focus(), 30);
  }

  /* ---------- thank-you transmission ---------- */
  function jingle() {
    try {
      const AC = window.AudioContext || window.webkitAudioContext, ac = new AC(), t0 = ac.currentTime + 0.05;
      // An original little arpeggio: rises, wobbles out of key, then resolves.
      const notes = [[523, 0], [659, .12], [784, .24], [1047, .36], [988, .6], [932, .72], [880, .84], [784, 1.08], [1047, 1.32], [1319, 1.44], [1568, 1.56]];
      notes.forEach(([f, t], i) => {
        const o = ac.createOscillator(), g = ac.createGain();
        o.type = i % 2 ? 'square' : 'triangle'; o.frequency.value = f;
        g.gain.setValueAtTime(0.0001, t0 + t); g.gain.exponentialRampToValueAtTime(0.12, t0 + t + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, t0 + t + (i === notes.length - 1 ? 0.9 : 0.2));
        o.connect(g).connect(ac.destination); o.start(t0 + t); o.stop(t0 + t + 1);
      });
      setTimeout(() => ac.close(), 3500);
    } catch (e) { /* no audio: the message still shows */ }
  }
  function transmission() {
    const d = $('#thanksDialog');
    $('#thanksBody').innerHTML = secret.message
      ? `<div class="md">${ctx.markdown(secret.message)}</div>${secret.signature ? `<p class="thanks-sig">${esc(secret.signature)}</p>` : ''}`
      : '<p class="muted">The operator is still writing this one. Come back soon.</p>';
    d.classList.remove('tuned'); d.showModal();
    jingle();
    setTimeout(() => d.classList.add('tuned'), 1700);
  }

  /* ---------- channel 00 ---------- */
  const MORSE = { A: '.-', B: '-...', C: '-.-.', D: '-..', E: '.', F: '..-.', G: '--.', H: '....', I: '..', J: '.---', K: '-.-', L: '.-..', M: '--', N: '-.', O: '---', P: '.--.', Q: '--.-', R: '.-.', S: '...', T: '-', U: '..-', V: '...-', W: '.--', X: '-..-', Y: '-.--', Z: '--..', 0: '-----', 1: '.----', 2: '..---', 3: '...--', 4: '....-', 5: '.....', 6: '-....', 7: '--...', 8: '---..', 9: '----.' };
  let staticRun = 0, beep = false, ac = null;
  function tone(on) {
    if (!beep) return;
    try {
      ac = ac || new (window.AudioContext || window.webkitAudioContext)();
      if (on) { const o = ac.createOscillator(), g = ac.createGain(); o.frequency.value = 620; g.gain.value = 0.08; o.connect(g).connect(ac.destination); o.start(); tone.o = o; }
      else if (tone.o) { tone.o.stop(); tone.o = null; }
    } catch (e) { /* silent */ }
  }
  function renderStatic() {
    const run = ++staticRun, cv = $('#staticCanvas'), g = cv.getContext('2d'), dot = $('#staticDot');
    // Reduced motion: one still frame of snow instead of flicker.
    const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const noise = () => {
      if (run !== staticRun || !$('#view-static').classList.contains('active')) { tone(false); return; }
      const w = cv.width = 160, h = cv.height = 100, img = g.createImageData(w, h);
      for (let i = 0; i < img.data.length; i += 4) { const v = Math.random() * 255; img.data[i] = img.data[i + 1] = img.data[i + 2] = v; img.data[i + 3] = 255; }
      g.putImageData(img, 0, 0);
      if (!still) setTimeout(noise, 70);
    };
    noise();
    const sig = (todaySet() || {}).signal;
    if (!sig) { dot.hidden = true; return; }
    dot.hidden = false;
    const U = 220, seq = [];
    sig.split(' ').forEach((word, wi) => {
      if (wi) seq.push([0, 7]);
      [...word].forEach((ch, ci) => {
        if (ci) seq.push([0, 3]);
        [...(MORSE[ch] || '')].forEach((s, si) => { if (si) seq.push([0, 1]); seq.push([1, s === '.' ? 1 : 3]); });
      });
    });
    seq.push([0, 14]);
    let i = 0;
    const step = () => {
      if (run !== staticRun || !$('#view-static').classList.contains('active')) { tone(false); dot.classList.remove('on'); return; }
      const [on, len] = seq[i % seq.length]; i++;
      dot.classList.toggle('on', !!on); tone(!!on);
      setTimeout(() => { tone(false); step(); }, len * U);
    };
    step();
  }

  /* ---------- conspiracy board ---------- */
  /* Owner format: "=== SIGNAL" starts a set; "## Title" starts a theory inside it. */
  function parseSets(text) {
    return String(text || '').split(/^=== */m).map(s => s.trim()).filter(Boolean).map(block => {
      const [head, ...rest] = block.split('\n');
      return { signal: cleanSignal(head), theories: parseTheories(rest.join('\n')) };
    }).filter(x => x.signal.replace(/ /g, '').length >= 3);
  }
  function parseTheories(text) {
    return String(text || '').split(/^## /m).map(s => s.trim()).filter(Boolean).map(block => {
      const [title, ...rest] = block.split('\n');
      return { title: title.trim().slice(0, 140), body: rest.join('\n').trim().slice(0, 8000) };
    }).filter(t => t.title);
  }
  const theoriesText = list => (list || []).map(t => `## ${t.title}\n${t.body}`).join('\n\n');

  function renderBoard() {
    const box = $('#conspiracyBoard');
    const list = theories || [];
    box.innerHTML = list.length
      ? `<svg class="redstring" aria-hidden="true"></svg>${list.map((t, i) => `<article class="pinned-note" style="--tilt:${((i * 37) % 7) - 3}deg"><span class="tack"></span><h4>${esc(t.title)}</h4><div class="md">${ctx.markdown(t.body)}</div></article>`).join('')}`
      : '<p class="empty">Nothing pinned yet. They got to it first.</p>';
    requestAnimationFrame(() => {
      const svg = box.querySelector('.redstring'); if (!svg) return;
      const r0 = box.getBoundingClientRect(), pts = [...box.querySelectorAll('.tack')].map(t => { const r = t.getBoundingClientRect(); return [r.left - r0.left + r.width / 2, r.top - r0.top + r.height / 2]; });
      svg.setAttribute('viewBox', `0 0 ${box.clientWidth} ${box.scrollHeight}`);
      svg.innerHTML = pts.slice(1).map((p, i) => { const q = pts[i]; const mx = (p[0] + q[0]) / 2, my = Math.max(p[1], q[1]) + 30; return `<path d="M${q[0]},${q[1]} Q${mx},${my} ${p[0]},${p[1]}"/>`; }).join('')
        + (pts.length > 2 ? `<path d="M${pts[0][0]},${pts[0][1]} Q${(pts[0][0] + pts[pts.length - 1][0]) / 2},${Math.min(pts[0][1], pts[pts.length - 1][1]) - 40} ${pts[pts.length - 1][0]},${pts[pts.length - 1][1]}"/>` : '');
    });
    $('#conspiracyOwner').hidden = !owner();
    if (owner()) {
      $('#cxLocalNote').hidden = !local;
      $('#cxToday').textContent = todaySet() ? `${cipher().sets.length} set(s). Each visitor is dealt one at random. Yours: ${todaySet().signal} · your route today: after ${names[afterView()] || afterView()}` : 'No sets yet.';
      Promise.all(cipher().sets.map(async x => `=== ${x.signal}\n${theoriesText(await decrypt(x.signal, x) || [])}`)).then(parts => { $('#cxText').value = parts.join('\n\n') || '=== FIRST SIGNAL\n## Your first theory\nWrite it here.'; });
    }
  }

  async function saveBoard() {
    const sets = parseSets($('#cxText').value);
    if (!sets.length) { ctx.toast('Start each set with a line like: === BLACK HELICOPTER'); return; }
    const enc = await Promise.all(sets.map(async x => ({ ...(await encrypt(x.signal, x.theories)), signal: x.signal })));
    local = { sets: enc, updatedAt: new Date().toISOString() };
    localStorage.setItem(K_LOCAL, JSON.stringify(local));
    const t = todaySet(); theories = t ? await decrypt(t.signal) : [];
    ctx.toast(`${sets.length} set${sets.length === 1 ? '' : 's'} encrypted and saved here. Tap ⇪ Publish to put them on the wall.`);
    renderBoard();
  }

  function exportForPublish() {
    if (!local) return null;
    const snap = { about: 'Encrypted. Each visitor is dealt one set; each set opens with its own signal.', sets: local.sets, updatedAt: local.updatedAt };
    return { json: snap, done: () => { board = snap; local = null; localStorage.removeItem(K_LOCAL); } };
  }

  function render(view) {
    if (view === 'static') { renderStatic(); if (window.Found) window.Found.mark('channel-00'); }
    if (view === 'conspiracy') {
      if (!theories && !owner()) { ctx.show('room'); return; }
      if (!theories && owner() && todaySet()) { decrypt(todaySet().signal).then(l => { theories = l || []; renderBoard(); }); return; }
      if (theories && window.Found && !owner()) window.Found.mark('red-string-board');
      renderBoard();
    }
  }

  function init(opts) {
    ctx = { ...ctx, ...opts };
    channels = opts.channels || []; names = opts.names || {};
    $('#shellForm').addEventListener('submit', ev => {
      ev.preventDefault();
      const v = $('#termIn').value; $('#termIn').value = '';
      if (v.trim()) { history.push(v); hIdx = history.length; }
      run(v);
    });
    $('#termIn').addEventListener('keydown', ev => {
      if (ev.key === 'ArrowUp' && history.length) { hIdx = Math.max(0, hIdx - 1); $('#termIn').value = history[hIdx]; ev.preventDefault(); }
      if (ev.key === 'ArrowDown' && history.length) { hIdx = Math.min(history.length, hIdx + 1); $('#termIn').value = history[hIdx] || ''; ev.preventDefault(); }
    });
    $('#termDialog').addEventListener('click', ev => { if (ev.target === ev.currentTarget) $('#termIn').focus(); });
    $('#thanksClose').addEventListener('click', () => $('#thanksDialog').close());
    document.addEventListener('keydown', ev => {
      const tag = (ev.target.tagName || '').toLowerCase();
      if (window.House && !window.House.owns('room')) return;
      if (ev.key === '`' && !['input', 'textarea', 'select'].includes(tag) && !ev.target.isContentEditable) { ev.preventDefault(); openTerminal(); }
    });
    $('#globalSearch').addEventListener('input', ev => { if (ev.target.value.trim().toLowerCase() === 'sudo') { ev.target.value = ''; openTerminal(); } });
    $('#view-static').addEventListener('click', () => { beep = !beep; if (!beep) tone(false); });
    $('#cxSave').addEventListener('click', saveBoard);
    load();
  }

  window.Secret = { init, render, exportForPublish, openTerminal, afterView };
})();

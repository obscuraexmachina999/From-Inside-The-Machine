/* Found: the hidden spaces a visitor has found, kept in this browser only (nothing is sent anywhere), and the
 * "Hidden spaces" panel on the Stats page. Names stay hidden until found, so the panel spoils nothing.
 *
 * Counting how many different visitors find them needs a counter outside this static site; until one is chosen,
 * the panel says they are not counted. */
(function () {
  'use strict';
  const KEY = 'fitm.found.v1';
  const SPACES = [
    { id: 'channel-00', name: 'Channel 00', where: 'the room' },
    { id: 'red-string-board', name: 'The red-string board', where: 'the room' },
    { id: 'hallway-note', name: 'The note under the door', where: 'the hallway' },
    { id: 'darkroom-frame', name: 'The unexposed frame', where: 'the darkroom' },
  ];
  const read = () => { try { return JSON.parse(localStorage.getItem(KEY)) || {}; } catch (e) { return {}; } };
  function mark(id) {
    const f = read();
    if (f[id] || !SPACES.some(s => s.id === id)) return;
    f[id] = new Date().toISOString().slice(0, 10);
    try { localStorage.setItem(KEY, JSON.stringify(f)); } catch (e) { /* storage full: nothing to keep */ }
    render();
  }
  function render() {
    const box = document.getElementById('hiddenSpaces');
    if (!box) return;
    const f = read(), n = SPACES.filter(s => f[s.id]).length;
    box.querySelector('.hs-progress').textContent = `You have found ${n} of ${SPACES.length}.`;
    const list = box.querySelector('ul'); list.replaceChildren();
    SPACES.forEach(s => {
      const li = document.createElement('li');
      li.className = f[s.id] ? 'found' : 'unfound';
      li.textContent = f[s.id] ? `✓ ${s.name}, in ${s.where} (found ${f[s.id]})` : `? Something hidden in ${s.where}`;
      list.appendChild(li);
    });
  }
  window.addEventListener('storage', ev => { if (ev.key === KEY) render(); });
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', render); else render();
  window.Found = { mark, render, spaces: SPACES, KEY };
})();

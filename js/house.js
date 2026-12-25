/* House: the rooms of The User's house and the ways between them.
 *
 * The original room (#room, the bedroom with the TV) is home. Every other room is a module of its own (js/rooms/*.js)
 * that registers here with House.register({ id, hash, el, enter, leave, escape }). The house, not the rooms, owns:
 *  - which room is active: House.current, House.owns(id). Keyboard shortcuts belong to the active room only; home's
 *    shortcuts (/, L, `) check House.owns('room') before acting.
 *  - the address bar: each room has its own #hash. Walking through a door adds one history entry, so the browser's
 *    Back retraces the way in, room by room, and Forward walks back out. A room opened by its address adds none.
 *  - focus: entering a room focuses its title ([data-house-title]); coming home focuses the door you left by, unless
 *    the address names a section of the TV, which then opens with focus on its screen.
 *  - the room behind: rooms other than the active one are hidden or inert, so nothing behind can be clicked or tabbed to.
 *
 * Markup: a button with data-house-door="<id>" walks into that room; one with data-house-back steps back one room;
 * one with data-house-home goes straight back to The User's room, however deep in the house you are.
 * Events: 'house:away' (home is being left: close its TV), 'house:home' (detail.address: the #section to open, if any). */
(function () {
  'use strict';
  const HOME = 'room';
  const rooms = {};
  let current = HOME, opener = null, settle = null;
  const home = () => document.getElementById('room');
  // The address after #, decoded. A malformed one (#%E0%A4%A) is used as typed: it names no room, so it leads home.
  const address = () => { const raw = location.hash.slice(1); try { return decodeURIComponent(raw); } catch (e) { return raw; } };
  const roomAt = hash => Object.values(rooms).find(r => r.hash === hash);
  const setInert = (el, on) => { if (!el) return; el.inert = on; if (on) el.setAttribute('aria-hidden', 'true'); else el.removeAttribute('aria-hidden'); };

  function hideRoom(r) {
    if (r.leave) r.leave();
    r.el.hidden = true;
  }
  function enter(id, opts = {}) {
    const r = rooms[id];
    if (!r || current === id) return;
    settle = null;
    const fromDepth = depth(); // doors between home and the room being left, read before it changes
    if (current === HOME) document.dispatchEvent(new CustomEvent('house:away'));
    else hideRoom(rooms[current]);
    setInert(home(), true);
    if (opts.from) opener = opts.from;
    current = id;
    r.el.hidden = false;
    // depth: how many doors from home this history entry is, so the way home can retrace all of them at once.
    if (!opts.fromAddress && address() !== r.hash) history.pushState({ fitmHouse: id, depth: fromDepth + 1 }, '', '#' + r.hash);
    if (r.enter) r.enter();
    const title = r.el.querySelector('[data-house-title]') || r.el;
    title.focus({ preventScroll: true });
  }
  function comeHome(section) {
    if (current === HOME) return;
    const left = current;
    hideRoom(rooms[current]);
    current = HOME;
    setInert(home(), false);
    if (section) {
      document.dispatchEvent(new CustomEvent('house:home', { detail: { address: section } }));
      settle = document.activeElement; // kept until the browser has finished moving to the new address (below)
    }
    else {
      const door = (opener && opener.isConnected && home().contains(opener)) ? opener : (home().querySelector(`[data-house-door="${left}"]`) || home().querySelector('[data-house-door]'));
      if (door) door.focus({ preventScroll: true });
    }
    opener = null;
  }
  const depth = () => (current !== HOME && history.state && history.state.fitmHouse === current && history.state.depth) || 0;
  /** Straight back to The User's room: retrace every door walked through (Forward walks back out), or, if this room
   * was opened by its address, go home without leaving a history entry behind. */
  function goHome() {
    if (current === HOME) return;
    const d = depth();
    if (d > 0) { history.go(-d); return; }
    history.replaceState(null, '', location.pathname + location.search);
    comeHome('');
  }
  /** Step back the way you came: through history if a door added an entry, otherwise straight home. */
  function back() {
    if (current === HOME) return;
    if (history.state && history.state.fitmHouse === current) { history.back(); return; }
    history.replaceState(null, '', location.pathname + location.search);
    comeHome('');
  }
  // Back, Forward, a typed or followed #address: go wherever the address says.
  function follow() {
    const r = roomAt(address());
    if (r) enter(r.id, { fromAddress: true });
    else comeHome(address());
  }
  // The active room gets Escape first (to close what it has open); otherwise Escape steps back.
  document.addEventListener('keydown', ev => {
    if (ev.key !== 'Escape' || current === HOME || document.querySelector('dialog[open]')) return;
    ev.preventDefault(); ev.stopImmediatePropagation();
    const r = rooms[current];
    if (!(r.escape && r.escape())) back();
  }, true);
  document.addEventListener('click', ev => {
    const door = ev.target.closest('[data-house-door]');
    if (door && rooms[door.dataset.houseDoor]) { ev.preventDefault(); enter(door.dataset.houseDoor, { from: door }); return; }
    if (ev.target.closest('[data-house-back]')) { ev.preventDefault(); back(); return; }
    if (ev.target.closest('[data-house-home]')) { ev.preventDefault(); goHome(); }
  });
  // Registered before app.js's router, so the house settles which room is active before the TV opens a section.
  window.addEventListener('popstate', follow);
  window.addEventListener('hashchange', follow);
  // Arriving at an address, the browser scrolls to any element with that id (#stats is also the dashboard's stats box)
  // and drops focus on the way, after popstate has run. Put focus back where coming home put it.
  window.addEventListener('hashchange', () => {
    const f = settle; settle = null;
    if (f && f.isConnected && current === HOME && (!document.activeElement || document.activeElement === document.body)) f.focus({ preventScroll: true });
  });

  function register(spec) {
    if (!spec || !spec.id || spec.id === HOME || !spec.el || !spec.hash) throw new Error('House.register: id, hash and el are required');
    rooms[spec.id] = spec;
    spec.el.hidden = true;
    if (address() === spec.hash) enter(spec.id, { fromAddress: true });
  }

  window.House = {
    HOME, register, back, home: goHome,
    go: (id, from) => enter(id, { from }),
    owns: id => current === id,
    get current() { return current; },
    isRoomAddress: hash => !!roomAt(hash),
  };
})();

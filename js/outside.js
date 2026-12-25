/* Outside: the hallway beyond the room's exit.
 *
 * The Exit by the room's doorway leads here (#hallway). Every door leads somewhere different: until its room is built,
 * a door says it is under construction. To open a door onto a room later, give it a destination in DOORS.
 *
 * Hidden: switch the hallway lights off at the fuse box and a red light shows under the far door. Follow it for a
 * note with riddles (data/hallway.json) and, once they are solved, a thank-you note.
 *
 * Esc closes what is open, then leaves the hallway; the Back button and the browser's Back also return to the room. */
(function () {
  'use strict';
  const $ = s => document.querySelector(s);
  const page = $('#outside'), hall = $('#hall'), room = $('#room');
  const exit = document.querySelector('.hotspot[data-action="exit"]');
  if (!page || !hall || !room || !exit) return;
  const HASH = '#hallway';
  // Where each door leads. null: not built yet (the door says it is under construction).
  const DOORS = {
    'door-3': { name: 'Door 3 · Radio Room', to: null },
    'side-door': { name: 'The unmarked door', to: null },
    'far-door': { name: 'The door at the end', to: null },
    'door-5': { name: 'Door 5', to: null },
    'door-4': { name: 'Door 4', to: null },
  };
  let pushed = false, opener = null, data = null, step = 0;

  /* ---------- the hallway ---------- */
  function open(fromAddress) {
    if (!page.hidden) return;
    page.hidden = false;
    delete hall.dataset.lamp; $('.hotspot[data-hall="glow"]').hidden = true;
    room.inert = true; room.setAttribute('aria-hidden', 'true');
    if (!fromAddress && location.hash !== HASH) { history.pushState(null, '', HASH); pushed = true; }
    // On narrow screens the hallway pans: start looking down the middle.
    requestAnimationFrame(() => { hall.scrollLeft = (hall.scrollWidth - hall.clientWidth) / 2; });
    $('#hallTitle').focus({ preventScroll: true });
  }
  function close(viaHistory) {
    if (page.hidden) return;
    closeCard(true);
    page.hidden = true;
    room.inert = false; room.removeAttribute('aria-hidden');
    if (!viaHistory && location.hash === HASH) {
      if (pushed) history.back();
      else history.replaceState(null, '', location.pathname + location.search);
    }
    pushed = false;
    exit.focus({ preventScroll: true });
  }

  /* ---------- cards: a door's notice, the riddles ---------- */
  const openCard = () => [$('#doorNotice'), $('#riddle')].find(c => !c.hidden);
  function showCard(card, from) {
    opener = from; card.hidden = false; hall.inert = true;
    card.querySelector('h2').focus({ preventScroll: true });
  }
  function closeCard(quiet) {
    const card = openCard(); if (!card) return false;
    card.hidden = true; hall.inert = false;
    if (!quiet && opener) opener.focus({ preventScroll: true });
    opener = null;
    return true;
  }
  function door(btn) {
    const d = DOORS[btn.dataset.door] || { name: 'This door' };
    $('#doorName').textContent = d.name;
    showCard($('#doorNotice'), btn);
  }

  /* ---------- the hidden riddle ---------- */
  const markFound = id => { if (window.Found) window.Found.mark(id); };
  async function loadRiddles() {
    if (data) return data;
    try { const r = await fetch('data/hallway.json', { cache: 'no-cache' }); if (r.ok) data = await r.json(); } catch (e) { data = null; }
    return data;
  }
  function paintStep() {
    const R = data.riddles, q = R[step];
    $('#riddleStep').textContent = `Riddle ${step + 1} of ${R.length}`;
    $('#riddleQ').textContent = q.question;
    const box = $('#riddleChoices'); box.replaceChildren();
    q.choices.forEach((c, i) => {
      const b = document.createElement('button');
      b.type = 'button'; b.className = 'btn'; b.textContent = c;
      b.addEventListener('click', () => answer(i, b));
      box.appendChild(b);
    });
  }
  function answer(i, b) {
    const q = data.riddles[step];
    if (i !== q.answer) {
      b.classList.remove('wrong'); void b.offsetWidth; b.classList.add('wrong');
      $('#riddleSay').textContent = `Not quite. ${q.hint || 'Try again.'}`;
      return;
    }
    step++;
    if (step < data.riddles.length) { paintStep(); $('#riddleSay').textContent = 'Right. Next one.'; $('#riddleChoices .btn').focus(); return; }
    // solved: the thank-you note
    $('#riddleGame').hidden = true;
    const note = $('#riddleNote'); note.replaceChildren();
    String((data.thanks && data.thanks.message) || '').split(/\n\s*\n/).forEach(t => { const p = document.createElement('p'); p.textContent = t.trim(); note.appendChild(p); });
    $('#riddleSig').textContent = data.thanks && data.thanks.signature ? `— ${data.thanks.signature}` : '';
    $('#riddleThanks').hidden = false;
    $('#riddleTitle').textContent = 'A thank-you note';
    $('#riddleTitle').focus({ preventScroll: true });
    markFound('hallway-note');
  }
  async function riddle(btn) {
    $('#riddleTitle').textContent = 'A note under the door';
    $('#riddleThanks').hidden = true; $('#riddleGame').hidden = false; $('#riddleSay').textContent = '';
    showCard($('#riddle'), btn);
    const d = await loadRiddles();
    if (!d || !Array.isArray(d.riddles) || !d.riddles.length) { $('#riddleIntro').textContent = 'The note is too faded to read.'; $('#riddleGame').hidden = true; return; }
    $('#riddleIntro').textContent = d.intro || '';
    step = 0; paintStep();
  }

  /* ---------- wiring ---------- */
  exit.addEventListener('click', () => open(false));
  $('#hallBack').addEventListener('click', () => close(false));
  $('#doorClose').addEventListener('click', () => closeCard());
  $('#riddleClose').addEventListener('click', () => closeCard());
  hall.querySelectorAll('.hotspot[data-door]').forEach(b => b.addEventListener('click', () => door(b)));
  $('.hotspot[data-hall="fuse"]').addEventListener('click', () => {
    const off = hall.dataset.lamp !== 'off';
    if (off) hall.dataset.lamp = 'off'; else delete hall.dataset.lamp;
    $('.hotspot[data-hall="glow"]').hidden = !off;
  });
  $('.hotspot[data-hall="glow"]').addEventListener('click', ev => riddle(ev.currentTarget));
  document.addEventListener('keydown', ev => {
    if (ev.key !== 'Escape' || page.hidden) return;
    ev.preventDefault(); ev.stopPropagation();
    if (!closeCard()) close(false);
  }, true);
  const follow = () => { if (location.hash === HASH) open(true); else close(true); };
  window.addEventListener('popstate', follow);
  window.addEventListener('hashchange', follow);
  if (location.hash === HASH) open(true);

  window.Outside = { open: () => open(false), close: () => close(false), get isOpen() { return !page.hidden; }, doors: DOORS };
})();

# The house: adding a room

The User's room is home. Every other room is static 2D, like the room: a photo with buttons over it, in the same visual
language (`.room`, `.scene`, `.hotspot`, `.room-hud`). Each room is its own module and can be changed or removed
without touching the others.

## The parts

| Part | What it owns |
| --- | --- |
| `js/house.js` | Which room is active, the address bar and history, focus between rooms, keyboard ownership, Esc. |
| `js/rooms/<room>.js` | Only what is inside that room. It registers with the house. |
| `index.html` | One `<section hidden>` per room. Its photo uses `data-src`, so it loads only when the room is first entered. |
| `css/styles.css` | Room styles reuse the room's classes. Add only what is particular to the room. |
| `tests/browser/<room>.test.js` | Tests for the room. |

## Adding one

1. Add the photo under `assets/` (JPEG, about 1600 px wide, no location data).
2. Add `<section class="outside" id="<room>" hidden>` to `index.html`, holding a `.room` with a `.scene`.
   - Give the scene image `src` = the 1×1 placeholder and `data-src` = the photo.
   - Give the room's title `tabindex="-1" data-house-title`.
   - Give its way back `data-house-back`.
   - Give its way straight home to The User's room `data-house-home`.
3. Write `js/rooms/<room>.js`:
   ```js
   House.register({ id: 'radio-room', hash: 'radio-room', el: document.getElementById('radio-room'),
     enter() { /* load the photo from data-src, reset the room */ },
     leave() { /* close anything open inside */ },
     escape() { /* close one thing; return true if something closed, false to let Esc step back */ } });
   ```
   Load it after `js/house.js` (rooms load at the end of `index.html`).
4. Point a door at it: give the door's button `data-house-door="radio-room"`.

## Design rule: one house, one outside world

Every room's artwork has to read as part of the same physical building:

- **Consistent exterior geography.**
- **The satellite dish** is visible from right-facing windows where the sightline permits.
- **Perspective changes** according to each room's position in the house.
- **Consistent weather, nighttime lighting and surrounding buildings.**

Room positions so far: The User's room opens onto the hallway. The Darkroom is the second door on the left, immediately past Door 3.

## How navigation behaves (reversible by design)

- Walking through a door adds one history entry. Back retraces the way in, room by room; Forward walks back out.
- A room opened by its address (`#hallway`) adds no entry, and its way back goes home.
- Only the active room is shown and usable. The rooms behind it are hidden or inert.
- Only the active room gets keys. Home's shortcuts (`/`, `L`, `` ` ``) do nothing elsewhere.
- Esc closes what the room has open, then steps back.
- The way home (`data-house-home`) retraces every door at once. Forward walks back out the same way. A room opened by its address goes home without leaving history behind.
- Coming home focuses the door you left by. If the address names one of the TV's sections, that section opens, with focus on the TV.

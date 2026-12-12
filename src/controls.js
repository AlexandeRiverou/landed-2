// The Controls menu: every key, button and gesture on one scrolling card, opened from 🎮 CONTROLS on the title card
// and the pause card. The title card keeps a one-line tip; this is the full list. Keyboard sections hide on touch
// screens (.key-rows) and the touch section shows only there (.touch-rows), as the title card used to do.

// [section title, where it shows ('keys' | 'touch' | 'all'), rows of [keys, what]]
export const SECTIONS = [
  ['✈️ Flying', 'keys', [
    ['W / ↑', 'climb'], ['S / ↓', 'dive'], ['A D / ← →', 'bank & turn'], ['Q E', 'rudder'],
    ['Shift', 'boost'], ['Space / click', 'shoot'], ['F (hold, let go)', '🚀 lock-on missile (Hangar upgrade)'], ['G', '🔑 engine off / on (Hangar upgrade)'],
    ['Double-tap ↑', 'turn back'], ['Double-tap ↓', 'dive back'], ['Double-tap ← →', 'barrel roll'],
    ['Land', 'slow, level, gentle sink'], ['W / ↑ on the ground', 'take off'],
  ]],
  ['🌟 Modes & options', 'keys', [
    ['P / Esc', 'pause'], ['R', '☁️ Relax Mode: no objectives, no enemies, just fly'], ['V', '📷 Photo Mode'],
    ['I', 'invert pitch'], ['N', 'music'], ['M', 'mute'],
  ]],
  ['📷 Photo Mode', 'keys', [
    ['WASD', 'move'], ['Q E', 'down / up'], ['Mouse drag / arrows', 'look'], ['< > / right-drag', 'orbit the plane'],
    ['Wheel / + −', 'zoom'], ['Z X', 'tilt'], ['Shift', 'faster'], ['F', 'next look'], ['B', 'vignette'],
    ['G', 'thirds grid'], ['L', '🖼️ your photos'], ['H', 'hide hints'], ['R', 'reset camera'], ['Space', 'snap'], ['V / Esc', 'back'],
  ]],
  ['🎮 Controller', 'all', [
    ['Left stick', 'fly'], ['RT / A', 'shoot'], ['LT / X', 'boost'], ['Y (hold, let go)', '🚀 missile (Hangar upgrade)'], ['B', '🔑 engine off / on (Hangar upgrade)'], ['LB RB', 'rudder'], ['Right stick', 'stunts'],
    ['View', 'invert pitch'], ['Start', 'pause'], ['Y (paused)', '📷 Photo Mode'],
  ]],
  ['🎮 Controller in Photo Mode', 'all', [
    ['Left stick', 'move'], ['Right stick', 'look'], ['D-pad ← →', 'orbit the plane'], ['D-pad ↑ ↓', 'zoom'],
    ['LT RT', 'down / up'], ['LB RB', 'tilt'], ['Y', 'next look'], ['A', 'snap'], ['X', 'reset camera'],
    ['View', '🖼️ your photos'], ['R3', 'hide hints'], ['B', 'back'],
  ]],
  ['📱 Touch', 'touch', [
    ['Drag', 'steer, anywhere on the screen'], ['BOOST · FIRE', 'buttons on the right'], ['🚀 (hold, let go)', 'lock-on missile (Hangar upgrade)'], ['🔑', 'engine off / on (Hangar upgrade)'],
    ['Flick twice ← →', 'barrel roll'], ['Flick twice ↑', 'turn back'], ['Flick twice ↓', 'dive back'],
    ['☁️ button', 'Relax Mode'], ['Drag up on the ground', 'take off'],
    ['Photo Mode', 'drag to look, hold ⟲ ⟳ to orbit, pinch to zoom'],
  ]],
  ['❤️ Planes', 'all', [
    ['❤️❤️❤️', 'three planes: each crash costs one'], ['Level up', 'repairs the hull'], ['Beat a boss', 'a spare plane'],
  ]],
];

export class ControlsMenu {
  constructor(G) {
    this.G = G;
    this.btns = [];
    this.build();
    // On the title card, beside Hangar, Lore and Trophies; and on the pause card, beside Photo Mode.
    const row = document.querySelector('#title .menu-row');
    if (row) row.append(this.button('menu-btn controls-btn'));
    document.getElementById('photo-btn')?.after(this.button('photo-btn controls-btn', 'controls-btn'));
  }

  button(cls, id) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = cls;
    if (id) b.id = id;
    b.textContent = '🎮 CONTROLS';
    b.addEventListener('click', () => this.open());
    this.btns.push(b);
    return b;
  }

  build() {
    const el = (this.panel = document.createElement('div'));
    el.id = 'controls-panel';
    el.className = 'overlay menu-panel hidden';
    const card = document.createElement('div');
    card.className = 'card controls-card';
    const h = document.createElement('h2');
    h.textContent = '🎮 Controls';
    const sub = document.createElement('p');
    sub.className = 'panel-sub';
    sub.textContent = 'Keyboard, controller or touch: they all work, even mid-flight.';
    const list = document.createElement('div');
    list.className = 'panel-list ctl-list';
    for (const [title, where, rows] of SECTIONS) {
      const s = document.createElement('section');
      s.className = `ctl-section${where === 'keys' ? ' key-rows' : where === 'touch' ? ' touch-rows' : ''}`;
      const t = document.createElement('h3');
      t.textContent = title;
      const grid = document.createElement('div');
      grid.className = 'ctl-grid';
      for (const [k, what] of rows) {
        const key = document.createElement('span');
        key.className = 'ctl-key';
        for (const part of k.split(' / ')) {
          const b = document.createElement('b');
          b.textContent = part;
          key.append(b);
        }
        const w = document.createElement('span');
        w.className = 'ctl-what';
        w.textContent = what;
        grid.append(key, w);
      }
      s.append(t, grid);
      list.append(s);
    }
    const back = document.createElement('button');
    back.type = 'button';
    back.className = 'panel-back';
    back.textContent = 'BACK';
    back.addEventListener('click', () => this.close());
    card.append(h, sub, list, back);
    el.append(card);
    el.addEventListener('click', (e) => { if (e.target === el) this.close(); });
    document.addEventListener('keydown', (e) => {
      if (!this.isOpen()) return;
      if (e.code === 'Escape') { this.close(); e.preventDefault(); }
      e.stopPropagation(); // the game's keys sleep while the menu is open, as in the Hangar
    }, true);
    document.body.append(el);
  }

  isOpen() { return !this.panel.classList.contains('hidden'); }

  open() {
    this.G.hangar?.close?.();
    this.G.postcards?.close?.();
    if (this.G.achievements?.isOpen?.()) this.G.achievements.close();
    this.opener = document.activeElement;
    this.panel.classList.remove('hidden');
    this.panel.querySelector('.panel-list').scrollTop = 0;
    this.panel.querySelector('.panel-back').focus({ preventScroll: true });
  }

  close() {
    if (!this.isOpen()) return;
    this.panel.classList.add('hidden');
    this.opener?.focus?.({ preventScroll: true });
    this.opener?.blur?.(); // Space and Enter must not re-click a menu button
    this.opener = null;
  }
}

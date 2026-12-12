// Keyboard, mouse, touch and gamepad → { pitch, roll, yaw, boost, shoot, missile, engine, gesture }.
// A gesture is a double tap of a direction key, or two quick flicks of the touch stick the same way.
// Keyboard: a tap is a press released within KEY_TAP_HOLD_MS; the gesture fires on the next press of the same
// direction (W/↑ and S/↓ etc. count as one) if it starts within KEY_DOUBLE_TAP_MS of that release. Pressing any
// other direction in between cancels it, so steering by holding and re-pressing a key never turns the plane around.
const clamp1 = (v) => Math.max(-1, Math.min(1, v));
const GAME_KEYS = new Set(['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight']);
const KEY_DIR = { KeyW: 'up', ArrowUp: 'up', KeyS: 'down', ArrowDown: 'down', KeyA: 'left', ArrowLeft: 'left', KeyD: 'right', ArrowRight: 'right' };
const DOUBLE_TAP_MS = 350;   // touch: two flicks the same way within this make a gesture
const KEY_TAP_HOLD_MS = 200; // keyboard: a press held longer than this is steering, not a tap
const KEY_DOUBLE_TAP_MS = 250; // keyboard: the second press must start within this of the first tap's release
const FLICK_OUT = 80, FLICK_BACK = 22; // px: a flick pushes the stick past FLICK_OUT; it re-arms once back inside FLICK_BACK
const FLICK_MS = 220; // ...and gets there within this of leaving FLICK_BACK (a slow, wide steer is not a flick)

// Gamepad (Gamepad API, "standard" mapping; names are the Xbox / Steam Deck layout):
// left stick flies (up climbs, like touch; I or View inverts), LB / RB rudder, RT or A shoots, LT or X boosts, Y held
// locks a missile on (let go to fire), B cuts or restarts the engine (Engine Cut-off upgrade),
// a push of the right stick is a stunt that way, the D-pad steers and double-taps like the arrow keys.
// Menus: A takes off / flies again / resumes, Start pauses (or takes off), B resumes, Y continues, View inverts pitch.
const PAD_DEAD = 0.18;       // stick deadzone (radial); the rest of the throw is rescaled to 0..1
const PAD_TRIGGER = 0.3;     // an analogue trigger counts as pressed past this
const PAD_STUNT_OUT = 0.75, PAD_STUNT_BACK = 0.35; // right stick: a push past OUT is a stunt; it re-arms back inside BACK
const PAD_ACTIVE_MS = 30000; // rumble only while the pad was used this recently (a forgotten pad on the desk stays still)
const PAD = { A: 0, B: 1, X: 2, Y: 3, LB: 4, RB: 5, LT: 6, RT: 7, VIEW: 8, START: 9, UP: 12, DOWN: 13, LEFT: 14, RIGHT: 15 };
const PAD_DIR = { [PAD.UP]: 'up', [PAD.DOWN]: 'down', [PAD.LEFT]: 'left', [PAD.RIGHT]: 'right' };
const PAD_HANDLER = { [PAD.A]: 'PadA', [PAD.B]: 'PadB', [PAD.Y]: 'PadY', [PAD.START]: 'PadStart', [PAD.VIEW]: 'PadView' };
const deadzone = (x, y) => {
  const m = Math.hypot(x, y);
  if (m < PAD_DEAD) return [0, 0];
  const k = Math.min(1, (m - PAD_DEAD) / (1 - PAD_DEAD)) / m;
  return [x * k, y * k];
};

export class Input {
  constructor(canvas) {
    this.keys = new Set();
    this.handlers = {};
    this.invert = false;
    this.p = 0; this.r = 0;
    this.mouseFire = false;
    this.stick = { id: null, sx: 0, sy: 0, dx: 0, dy: 0 };
    this.touchFire = false; this.touchBoost = false; this.touchMissile = false;
    this.gestures = [];
    this.lastTap = {};   // touch: dir → time of the last flick
    this.keyDownAt = {}; // keyboard: dir → when its key went down
    this.keyTap = null;  // keyboard: { dir, t } of the last short tap, waiting for a second press
    this.flickArmed = true;
    this.armedAt = 0;   // touch: when the stick was last inside FLICK_BACK
    this.pad = null;    // the gamepad in use: { index, ax: [lx, ly, rx, ry], btn: [pressed...], usedAt }
    this.padPrev = [];  // last poll's buttons, for presses
    this.stuntArmed = true;
    this.onPad = null;  // (connected: bool, id) → called when a controller connects or goes away
    this.lock = null; // a Set of codes: while set (developer menu open), only these keys are tracked, and no handlers run

    addEventListener('keydown', (e) => {
      if (this.lock) { if (this.lock.has(e.code)) this.keys.add(e.code); return; }
      if (GAME_KEYS.has(e.code)) e.preventDefault();
      if (!this.keys.has(e.code)) { this.handlers[e.code]?.(); if (KEY_DIR[e.code]) this.keyDown(KEY_DIR[e.code]); }
      this.keys.add(e.code);
    });
    addEventListener('keyup', (e) => {
      if (!this.lock && this.keys.has(e.code) && KEY_DIR[e.code]) this.keyUp(KEY_DIR[e.code]);
      this.keys.delete(e.code);
    });
    addEventListener('blur', () => { this.keys.clear(); this.mouseFire = false; this.clearKeyTaps(); });
    addEventListener('gamepadconnected', (e) => this.onPad?.(true, e.gamepad.id));
    addEventListener('gamepaddisconnected', (e) => {
      if (this.pad?.index !== e.gamepad.index) return;
      this.pad = null; this.padPrev = []; this.clearKeyTaps();
      this.onPad?.(false, e.gamepad.id);
    });
    canvas.addEventListener('mousedown', (e) => { if (e.button === 0) this.mouseFire = true; });
    addEventListener('mouseup', () => { this.mouseFire = false; });

    canvas.addEventListener('touchstart', (e) => {
      document.body.classList.add('touch');
      for (const t of e.changedTouches) {
        if (this.stick.id === null) { Object.assign(this.stick, { id: t.identifier, sx: t.clientX, sy: t.clientY, dx: 0, dy: 0 }); this.flickArmed = true; this.armedAt = performance.now(); }
      }
      e.preventDefault();
    }, { passive: false });
    canvas.addEventListener('touchmove', (e) => {
      for (const t of e.changedTouches) {
        if (t.identifier === this.stick.id) { this.stick.dx = t.clientX - this.stick.sx; this.stick.dy = t.clientY - this.stick.sy; this.flick(); }
      }
      e.preventDefault();
    }, { passive: false });
    const end = (e) => { for (const t of e.changedTouches) if (t.identifier === this.stick.id) this.stick.id = null; };
    canvas.addEventListener('touchend', end);
    canvas.addEventListener('touchcancel', end);

    const btn = (id, prop) => {
      const el = document.getElementById(id);
      el.addEventListener('touchstart', (e) => { this[prop] = true; el.classList.add('on'); e.preventDefault(); }, { passive: false });
      el.addEventListener('touchend', () => { this[prop] = false; el.classList.remove('on'); });
    };
    btn('t-fire', 'touchFire');
    btn('t-boost', 'touchBoost');
    btn('t-missile', 'touchMissile'); // Lock-on Missiles (missiles.js): hidden until bought
    btn('t-engine', 'touchEngine'); // Engine Cut-off (engine.js): hidden until bought
  }

  on(code, fn) { this.handlers[code] = fn; }

  // Keyboard: a second press soon after a short tap of the same direction is a gesture; anything else resets.
  keyDown(dir) {
    const now = performance.now(), t = this.keyTap;
    this.keyTap = null;
    // The press that fires a gesture can't also start the next one (a triple tap is one stunt).
    if (t && t.dir === dir && now - t.t < KEY_DOUBLE_TAP_MS) { this.gestures.push(dir); delete this.keyDownAt[dir]; }
    else this.keyDownAt[dir] = now;
  }

  keyUp(dir) {
    const now = performance.now(), down = this.keyDownAt[dir];
    delete this.keyDownAt[dir];
    if (down !== undefined && now - down < KEY_TAP_HOLD_MS) this.keyTap = { dir, t: now };
  }

  clearKeyTaps() { this.keyDownAt = {}; this.keyTap = null; }

  // Drop stunts and half-made double taps queued while the game wasn't running (title, pause).
  clearQueued() { this.gestures = []; this.clearKeyTaps(); }

  // Gamepad: read the first connected pad. Called every frame (menus need it too) and again by state().
  poll() {
    const pads = navigator.getGamepads?.() || [];
    let gp = null;
    for (const p of pads) if (p && p.connected) { gp = p; break; }
    if (!gp) { this.pad = null; return; }
    const btn = gp.buttons.map((b, i) => (i === PAD.LT || i === PAD.RT ? b.value > PAD_TRIGGER || b.pressed : b.pressed));
    const ax = [0, 1, 2, 3].map((i) => gp.axes[i] || 0);
    const prev = this.pad?.index === gp.index ? this.padPrev : btn; // a newly found pad: nothing counts as pressed yet
    const now = performance.now();
    if (!this.pad || this.pad.index !== gp.index) this.pad = { index: gp.index, usedAt: -1e9, gp };
    Object.assign(this.pad, { ax, btn, gp });
    if (btn.some(Boolean) || ax.some((v) => Math.abs(v) > PAD_DEAD)) this.pad.usedAt = now;
    for (let i = 0; i < btn.length; i++) {
      if (btn[i] === !!prev[i]) continue;
      const dir = PAD_DIR[i];
      if (btn[i]) {
        if (this.lock) continue;
        if (PAD_HANDLER[i]) this.handlers[PAD_HANDLER[i]]?.();
        if (dir) this.keyDown(dir);
      } else if (dir && !this.lock) this.keyUp(dir);
    }
    this.padPrev = btn;
    // Right stick: a push is a stunt that way (one per push).
    const [rx, ry] = deadzone(ax[2], ax[3]), m = Math.hypot(rx, ry);
    if (m < PAD_STUNT_BACK) this.stuntArmed = true;
    else if (this.stuntArmed && m > PAD_STUNT_OUT && !this.lock) {
      this.stuntArmed = false;
      this.gestures.push(Math.abs(rx) > Math.abs(ry) ? (rx > 0 ? 'right' : 'left') : (ry < 0 ? 'up' : 'down'));
    }
  }

  // Gamepad rumble: strength 0..1 (strong motor), ms long. Only for a pad that was used lately; quiet if it can't.
  rumble(strength, ms) {
    const pad = this.pad, act = pad?.gp?.vibrationActuator;
    if (!act || performance.now() - pad.usedAt > PAD_ACTIVE_MS) return;
    const s = Math.max(0, Math.min(1, strength));
    act.playEffect?.('dual-rumble', { duration: ms, strongMagnitude: s, weakMagnitude: Math.min(1, s * 0.6 + 0.2) })?.catch?.(() => {});
  }

  // Touch: two flicks of the same direction within DOUBLE_TAP_MS make a gesture.
  tap(dir) {
    const now = performance.now();
    if (now - (this.lastTap[dir] ?? -1e9) < DOUBLE_TAP_MS) { this.gestures.push(dir); this.lastTap[dir] = -1e9; }
    else this.lastTap[dir] = now;
  }

  // Touch: each quick push of the stick out past FLICK_OUT (within FLICK_MS) counts as one tap of that direction.
  flick() {
    const { dx, dy } = this.stick, d = Math.hypot(dx, dy), now = performance.now();
    if (d < FLICK_BACK) { this.flickArmed = true; this.armedAt = now; return; }
    if (!this.flickArmed || d < FLICK_OUT) return;
    this.flickArmed = false;
    if (now - this.armedAt > FLICK_MS) return;
    this.tap(Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 'right' : 'left') : (dy < 0 ? 'up' : 'down'));
  }

  state(dt) {
    const k = this.keys;
    this.poll();
    const pad = this.lock ? null : this.pad, b = pad?.btn || []; // the developer menu holds the pad, like the keys
    let tp = (k.has('KeyW') || k.has('ArrowUp') ? 1 : 0) - (k.has('KeyS') || k.has('ArrowDown') ? 1 : 0);
    let tr = (k.has('KeyD') || k.has('ArrowRight') ? 1 : 0) - (k.has('KeyA') || k.has('ArrowLeft') ? 1 : 0);
    let yaw = (k.has('KeyE') ? 1 : 0) - (k.has('KeyQ') ? 1 : 0);
    if (pad) {
      // D-pad steers like the arrow keys; the left stick, when pushed, takes over (analogue, like the touch stick).
      tp += (b[PAD.UP] ? 1 : 0) - (b[PAD.DOWN] ? 1 : 0);
      tr += (b[PAD.RIGHT] ? 1 : 0) - (b[PAD.LEFT] ? 1 : 0);
      const [lx, ly] = deadzone(pad.ax[0], pad.ax[1]);
      if (lx || ly) { tr = lx; tp = -ly; }
      tp = clamp1(tp); tr = clamp1(tr);
      yaw = clamp1(yaw + (b[PAD.RB] ? 1 : 0) - (b[PAD.LB] ? 1 : 0));
    }
    if (this.stick.id !== null) { tr = clamp1(this.stick.dx / 70); tp = clamp1(-this.stick.dy / 70); }
    if (this.invert) tp = -tp;
    const a = 1 - Math.exp(-dt * 8);
    this.p += (tp - this.p) * a;
    this.r += (tr - this.r) * a;
    return {
      pitch: this.p, roll: this.r, yaw,
      boost: k.has('ShiftLeft') || k.has('ShiftRight') || this.touchBoost || !!(b[PAD.LT] || b[PAD.X]),
      shoot: k.has('Space') || k.has('KeyJ') || this.mouseFire || this.touchFire || !!(b[PAD.RT] || b[PAD.A]),
      missile: k.has('KeyF') || this.touchMissile || !!b[PAD.Y], // hold to lock on, let go to fire (missiles.js)
      engine: k.has('KeyG') || this.touchEngine || !!b[PAD.B], // a press cuts or restarts the engine (engine.js)
      gesture: this.gestures.shift() || null,
    };
  }
}

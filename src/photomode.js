// Photo mode: pause into a free camera with the HUD hidden, frame a shot and save it as a PNG.
// V (or 📷 PHOTO MODE on the pause card, or Y on a paused pad) enters; L (View on a pad, or the print) opens the album; < > (D-pad ←→, ⟲ ⟳, right-drag) circle the plane; V / Esc / P (B / Start on a pad) goes back to
// the pause card. The world stays frozen, the camera flies on a leash around the plane, and a snapshot is saved at
// least SHOT_MIN_W pixels wide, so it is ready for the Steam store. Filters and the vignette are baked into the file.
import * as THREE from 'three';
import { world, waterLine } from './world.js';

const MOVE = 22, FAST = 4, VERT = 14;      // m/s: fly speed, Shift multiplier, straight up / down (Q E, LT RT)
const MOVE_EASE = 6;                       // 1/s: how fast the camera glides up to speed and settles
const LOOK = 1.7, LOOK_EASE = 10;          // rad/s with arrows / right stick, and their smoothing
const MOUSE = 0.0032;                      // rad per pixel of drag, at 70°; zoomed in, a drag turns less
const ROLL = 0.9, MAX_ROLL = 0.6;          // rad/s and limit (34°) of the Dutch tilt (Z X, LB RB)
const ORBIT = 1.1, ORBIT_MOUSE = 0.006;    // rad/s (< > keys, D-pad, ⟲ ⟳) and rad per pixel of right-drag: circle the plane
const MAX_PITCH = 1.48;                    // about 85°: straight up or down without flipping over
const FOV_MIN = 18, FOV_MAX = 100, ZOOM = 1.6; // degrees; ZOOM: how many times per second the D-pad / +- keys zoom
const LEASH = 320;                         // m: the camera stays this close to the plane (the world is built around it)
const CLEAR = 1.5;                         // m above the ground, water or under a tunnel roof
const SHOT_MIN_W = 1920, SHOT_MAX_W = 3840; // px: snapshot width (Steam wants at least 1920 x 1080)
const HINT_IDLE = 5;                       // s without input before the hints dim
const PAD_DEAD = 0.18;
const PAD = { A: 0, B: 1, X: 2, Y: 3, LB: 4, RB: 5, LT: 6, RT: 7, VIEW: 8, START: 9, R3: 11, UP: 12, DOWN: 13, LEFT: 14, RIGHT: 15 };

// Looks: shown on the canvas as a CSS filter and drawn into the file with the same filter.
export const FILTERS = [
  { name: 'Natural', css: '' },
  { name: 'Golden Hour', css: 'sepia(0.28) saturate(1.35) contrast(1.06) brightness(1.04)' },
  { name: 'Vivid', css: 'saturate(1.55) contrast(1.12)' },
  { name: 'Dusk', css: 'hue-rotate(-14deg) saturate(1.15) brightness(0.92) contrast(1.08)' },
  { name: 'Postcard', css: 'sepia(0.18) saturate(0.85) contrast(0.92) brightness(1.08)' },
  { name: 'Noir', css: 'grayscale(1) contrast(1.3) brightness(1.02)' },
];
// Keys photo mode reads while it holds the keyboard (Input tracks only these and runs no other handlers).
const HELD = ['KeyW', 'KeyA', 'KeyS', 'KeyD', 'KeyQ', 'KeyE', 'KeyZ', 'KeyX', 'ShiftLeft', 'ShiftRight',
  'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Equal', 'Minus', 'NumpadAdd', 'NumpadSubtract', 'Comma', 'Period'];
const ACTION = { Space: 'snap', Enter: 'snap', KeyF: 'filter', KeyB: 'vignette', KeyG: 'grid', KeyH: 'hints',
  KeyR: 'reset', Backspace: 'reset', KeyL: 'album', KeyV: 'exit', Escape: 'exit', KeyP: 'exit' };
const HELP = {
  keys: [['WASD', 'move'], ['Q E', 'down / up'], ['Mouse / ↑↓←→', 'look'], ['< > / right-drag', 'orbit'], ['Wheel / + −', 'zoom'], ['Z X', 'tilt'], ['Shift', 'faster'], ['F', 'filter'], ['B', 'vignette'], ['G', 'grid'], ['L', 'photos'], ['R', 'reset'], ['H', 'hide hints'], ['Space', 'snap'], ['V / Esc', 'back']],
  pad: [['L stick', 'move'], ['R stick', 'look'], ['D-pad ←→', 'orbit'], ['LT RT', 'down / up'], ['LB RB', 'tilt'], ['D-pad ↑↓', 'zoom'], ['Y', 'filter'], ['X', 'reset'], ['View', 'photos'], ['R3', 'hide hints'], ['A', 'snap'], ['B', 'back']],
  touch: [['Drag', 'look'], ['⟲ ⟳', 'orbit'], ['Pinch', 'zoom']],
};
const dead = (x, y) => {
  const m = Math.hypot(x, y);
  if (m < PAD_DEAD) return [0, 0];
  const k = Math.min(1, (m - PAD_DEAD) / (1 - PAD_DEAD)) / m;
  return [x * k, y * k];
};
const UP = new THREE.Vector3(0, 1, 0);
const ease = (dt, rate) => 1 - Math.exp(-dt * rate);
// 35 mm-equivalent focal length for a vertical field of view (a full frame is 24 mm tall).
export const focal = (fov) => Math.round(12 / Math.tan(THREE.MathUtils.degToRad(fov) / 2));
const stamp = (d) => {
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`;
};

export class PhotoMode {
  // pause(on): main.js's setPaused, so leaving photo mode lands on the pause card exactly as Esc would.
  constructor(G, pause) {
    this.G = G;
    this.pause = pause;
    this.active = false;
    this.pos = new THREE.Vector3();
    this.vel = new THREE.Vector3();
    this.yaw = 0; this.pitch = 0; this.roll = 0; this.fov = 70;
    this.look = { yaw: 0, pitch: 0 };   // smoothed look rates
    this.orbitRate = 0; this.touchOrbit = 0; // smoothed orbit rate around the plane, and a held ⟲ ⟳ button
    this.filter = 0; this.vignette = true; this.grid = false; this.hints = true;
    this.shots = 0; this.lastShot = null;
    this.saved = null;                  // the chase camera to put back
    this.padPrev = [];
    this.idle = 0; this.helpKind = '';
    this.drag = null; this.pinch = null; this.pointers = new Map();
    this.build();
    addEventListener('keydown', (e) => this.key(e));
  }

  build() {
    const root = (this.root = document.createElement('div'));
    root.id = 'photo';
    root.className = 'hidden';
    root.setAttribute('aria-label', 'Photo mode');
    root.innerHTML = `
      <div class="pm-vignette"></div>
      <div class="pm-grid"><i></i><i></i><i></i><i></i></div>
      <div class="pm-frame"><i></i><i></i><i></i><i></i></div>
      <div class="pm-top"><span class="pm-badge"><span class="pm-rec"></span>PHOTO MODE</span><span class="pm-look"></span><span class="pm-lens"></span></div>
      <div class="pm-bottom">
        <div class="pm-help"></div>
        <div class="pm-buttons">
          <button type="button" data-orbit="-1" class="pm-btn pm-orbit" title="Orbit left (&lt;)" aria-label="Orbit left">⟲</button>
          <button type="button" data-act="filter" class="pm-btn">🎨 FILTER</button>
          <button type="button" data-act="snap" class="pm-btn pm-snap">📸 SNAP</button>
          <button type="button" data-act="album" class="pm-btn">🖼️ PHOTOS</button>
          <button type="button" data-act="exit" class="pm-btn">✕ BACK</button>
          <button type="button" data-orbit="1" class="pm-btn pm-orbit" title="Orbit right (&gt;)" aria-label="Orbit right">⟳</button>
        </div>
      </div>
      <div class="pm-flash"></div>
      <div class="pm-shot"><img alt=""><div class="pm-caption"></div></div>`;
    document.body.append(root);
    const q = (s) => root.querySelector(s);
    this.el = { vignette: q('.pm-vignette'), grid: q('.pm-grid'), look: q('.pm-look'), lens: q('.pm-lens'), help: q('.pm-help'),
      flash: q('.pm-flash'), shot: q('.pm-shot'), img: q('.pm-shot img'), caption: q('.pm-caption') };
    for (const b of root.querySelectorAll('[data-act]')) {
      b.addEventListener('click', (e) => { e.stopPropagation(); this.act(b.dataset.act); b.blur(); });
      b.addEventListener('pointerdown', (e) => e.stopPropagation()); // a press on a button is not a drag
    }
    // The print that slides in after a snap opens the album on it.
    this.el.shot.addEventListener('pointerdown', (e) => e.stopPropagation());
    this.el.shot.addEventListener('click', (e) => { e.stopPropagation(); this.act('album'); });
    // ⟲ ⟳ circle the plane while held.
    for (const b of root.querySelectorAll('[data-orbit]')) {
      const hold = (on) => (e) => { e.stopPropagation(); e.preventDefault(); this.touchOrbit = on ? +b.dataset.orbit : 0; if (on) this.wake(); };
      b.addEventListener('pointerdown', hold(true));
      for (const ev of ['pointerup', 'pointercancel', 'pointerleave']) b.addEventListener(ev, hold(false));
      b.addEventListener('contextmenu', (e) => e.preventDefault());
    }
    // Drag to look (mouse or one finger), right-drag to orbit, wheel or pinch to zoom.
    root.addEventListener('contextmenu', (e) => { if (this.active) e.preventDefault(); });
    root.addEventListener('pointerdown', (e) => {
      if (!this.active) return;
      this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY, orbit: e.button === 2 });
      root.setPointerCapture?.(e.pointerId);
      this.wake();
    });
    root.addEventListener('pointermove', (e) => {
      const p = this.pointers.get(e.pointerId);
      if (!this.active || !p) return;
      const dx = e.clientX - p.x, dy = e.clientY - p.y;
      p.x = e.clientX; p.y = e.clientY;
      if (this.pointers.size >= 2) {
        const [a, b] = [...this.pointers.values()], d = Math.hypot(a.x - b.x, a.y - b.y);
        if (this.pinch) this.zoomBy(this.pinch / Math.max(1, d));
        this.pinch = d;
        return;
      }
      if (p.orbit) { this.orbit(-dx * ORBIT_MOUSE); this.wake(); return; }
      const k = MOUSE * (this.fov / 70);
      this.turn(-dx * k, -dy * k);
      this.wake();
    });
    const up = (e) => { this.pointers.delete(e.pointerId); if (this.pointers.size < 2) this.pinch = null; };
    root.addEventListener('pointerup', up);
    root.addEventListener('pointercancel', up);
    root.addEventListener('wheel', (e) => { if (!this.active) return; e.preventDefault(); this.zoomBy(Math.exp(e.deltaY * 0.0012)); this.wake(); }, { passive: false });
  }

  canEnter() {
    const G = this.G;
    return G.started && !G.gameOver && !G.devmenu?.isOpen && !G.player.dead && !this.active;
  }

  toggle() { if (this.active) this.exit(); else this.enter(); }

  enter() {
    const G = this.G, cam = G.camera;
    if (!this.canEnter()) return false;
    if (!G.paused) this.pause(true); // engine off, music ducked, as on the pause card
    document.getElementById('pause').classList.add('hidden');
    this.active = true;
    // The key press that brought us here (V) mustn't also leave: keys count from the next task on. (Not by the
    // event's timeStamp: synthetic and some real key events carry a different clock.)
    this.armed = false;
    setTimeout(() => { this.armed = true; }, 0);
    this.saved = { pos: cam.position.clone(), quat: cam.quaternion.clone(), up: cam.up.clone(), fov: cam.fov };
    // Start from the chase view, levelled.
    const dir = cam.getWorldDirection(new THREE.Vector3());
    this.yaw = Math.atan2(-dir.x, -dir.z);
    this.pitch = Math.asin(THREE.MathUtils.clamp(dir.y, -1, 1));
    this.roll = 0;
    this.fov = cam.fov;
    this.pos.copy(cam.position);
    this.vel.set(0, 0, 0);
    this.look.yaw = this.look.pitch = 0;
    this.orbitRate = 0; this.touchOrbit = 0;
    this.start = { pos: this.pos.clone(), yaw: this.yaw, pitch: this.pitch, fov: this.fov };
    G.input.lock = new Set(HELD);
    G.input.keys.clear();
    G.input.clearQueued();
    this.padPrev = G.input.pad?.btn.slice() || []; // a button held to get here (Y) doesn't count as pressed in here
    document.body.classList.add('photo');
    this.root.classList.remove('hidden');
    this.idle = 0; this.helpKind = '';
    this.apply();
    this.refresh();
    this.el.lens.textContent = `${focal(this.fov)} mm`; // before the first frame, not after it
    G.audio.whoosh?.();
    return true;
  }

  exit() {
    const G = this.G, cam = G.camera, s = this.saved;
    if (!this.active) return;
    this.active = false;
    this.pointers.clear(); this.pinch = null;
    cam.position.copy(s.pos); cam.quaternion.copy(s.quat); cam.up.copy(s.up);
    cam.fov = s.fov; cam.updateProjectionMatrix();
    G.renderer.domElement.style.filter = '';
    document.body.classList.remove('photo');
    this.root.classList.add('hidden');
    this.el.shot.classList.remove('show');
    G.input.lock = null;
    G.input.keys.clear();
    G.input.clearQueued();
    document.activeElement?.blur();
    this.pause(true); // back to the pause card
  }

  // Keyboard actions (held keys are read from Input in update).
  key(e) {
    if (!this.active || !this.armed || this.G.gallery?.isOpen()) return;
    const a = ACTION[e.code];
    if (a || HELD.includes(e.code)) e.preventDefault();
    if (!a || e.repeat) return;
    this.act(a);
  }

  act(a) {
    if (!this.active) return;
    this.wake();
    if (a === 'snap') this.snap();
    else if (a === 'filter') { this.filter = (this.filter + 1) % FILTERS.length; this.apply(); this.G.audio.ding?.(1.2); }
    else if (a === 'vignette') { this.vignette = !this.vignette; this.apply(); }
    else if (a === 'grid') { this.grid = !this.grid; this.apply(); }
    else if (a === 'hints') { this.hints = !this.hints; this.apply(); }
    else if (a === 'reset') { Object.assign(this, { yaw: this.start.yaw, pitch: this.start.pitch, roll: 0, fov: this.start.fov }); this.pos.copy(this.start.pos); this.vel.set(0, 0, 0); this.orbitRate = 0; }
    else if (a === 'album') { this.touchOrbit = 0; this.el.shot.classList.remove('show'); this.G.gallery?.open(0); }
    else if (a === 'exit') this.exit();
  }

  wake() { this.idle = 0; }

  turn(dy, dp) {
    this.yaw += dy;
    this.pitch = THREE.MathUtils.clamp(this.pitch + dp, -MAX_PITCH, MAX_PITCH);
  }

  // Circle the plane: swing the camera around a vertical axis through it and turn with it, so the framing holds.
  orbit(a) {
    const off = this.pos.clone().sub(this.G.player.pos).applyAxisAngle(UP, a);
    this.pos.copy(this.G.player.pos).add(off);
    this.vel.applyAxisAngle(UP, a);
    this.yaw += a;
  }

  zoomBy(k) { this.fov = THREE.MathUtils.clamp(this.fov * k, FOV_MIN, FOV_MAX); }

  // Show the current look, vignette, grid and hints.
  apply() {
    const f = FILTERS[this.filter];
    this.G.renderer.domElement.style.filter = f.css;
    this.el.look.textContent = `🎨 ${f.name}`;
    this.el.vignette.classList.toggle('on', this.vignette);
    this.el.grid.classList.toggle('on', this.grid);
    this.root.classList.toggle('no-hints', !this.hints);
  }

  // The hint row for what the player is holding: a pad used lately, touch, or the keyboard.
  refresh() {
    const G = this.G, pad = G.input.pad;
    const kind = pad && performance.now() - pad.usedAt < 30000 ? 'pad' : document.body.classList.contains('touch') ? 'touch' : 'keys';
    if (kind === this.helpKind) return;
    this.helpKind = kind;
    this.el.help.replaceChildren(...HELP[kind].map(([k, what]) => {
      const s = document.createElement('span');
      const b = document.createElement('b'); b.textContent = k;
      s.append(b, ` ${what}`);
      return s;
    }));
  }

  update(dt) {
    if (!this.active) return;
    const G = this.G, k = G.input.keys;
    G.input.poll();
    const pad = G.input.pad, b = pad?.btn || [], prev = this.padPrev;
    const pressed = (i) => b[i] && !prev[i];
    const album = this.G.gallery;
    if (album?.isOpen()) { // the album is over photo mode: the pad leafs through it, and the camera waits
      if (pressed(PAD.B) || pressed(PAD.START) || pressed(PAD.VIEW)) album.back();
      if (pressed(PAD.RIGHT) || pressed(PAD.RB)) album.step(1);
      if (pressed(PAD.LEFT) || pressed(PAD.LB)) album.step(-1);
      if (pressed(PAD.A) && album.view < 0 && album.count) album.show(0);
      this.padPrev = b.slice();
      this.vel.set(0, 0, 0); this.orbitRate = 0; this.look.yaw = this.look.pitch = 0;
      return;
    }
    if (pressed(PAD.A)) this.act('snap');
    if (pressed(PAD.B) || pressed(PAD.START)) { this.padPrev = b.slice(); this.act('exit'); return; }
    if (pressed(PAD.X)) this.act('reset');
    if (pressed(PAD.Y)) this.act('filter');
    if (pressed(PAD.VIEW)) { this.padPrev = b.slice(); this.act('album'); return; }
    if (pressed(PAD.R3)) this.act('hints');
    this.padPrev = b.slice();

    // Move: in the camera's heading (flat), plus straight up and down.
    let mx = (k.has('KeyD') ? 1 : 0) - (k.has('KeyA') ? 1 : 0);
    let mz = (k.has('KeyW') ? 1 : 0) - (k.has('KeyS') ? 1 : 0);
    let my = (k.has('KeyE') ? 1 : 0) - (k.has('KeyQ') ? 1 : 0);
    let ly = (k.has('ArrowLeft') ? 1 : 0) - (k.has('ArrowRight') ? 1 : 0);
    let lp = (k.has('ArrowUp') ? 1 : 0) - (k.has('ArrowDown') ? 1 : 0);
    let rl = (k.has('KeyX') ? 1 : 0) - (k.has('KeyZ') ? 1 : 0);
    let orb = (k.has('Period') ? 1 : 0) - (k.has('Comma') ? 1 : 0) + this.touchOrbit;
    let zm = (k.has('Minus') || k.has('NumpadSubtract') ? 1 : 0) - (k.has('Equal') || k.has('NumpadAdd') ? 1 : 0);
    if (pad) {
      const [lx, lyy] = dead(pad.ax[0], pad.ax[1]), [rx, ry] = dead(pad.ax[2], pad.ax[3]);
      if (lx || lyy) { mx = lx; mz = -lyy; }
      if (rx || ry) { ly = -rx; lp = -ry; }
      my += (b[PAD.RT] ? 1 : 0) - (b[PAD.LT] ? 1 : 0);
      rl += (b[PAD.RB] ? 1 : 0) - (b[PAD.LB] ? 1 : 0);
      zm += (b[PAD.DOWN] ? 1 : 0) - (b[PAD.UP] ? 1 : 0);
      orb += (b[PAD.RIGHT] ? 1 : 0) - (b[PAD.LEFT] ? 1 : 0);
    }
    if (G.input.invert) lp = -lp;
    if (mx || mz || my || ly || lp || rl || zm || orb) this.wake();
    const fast = k.has('ShiftLeft') || k.has('ShiftRight') || !!b[10] ? FAST : 1; // L3 on a pad
    const sy = Math.sin(this.yaw), cy = Math.cos(this.yaw);
    const want = new THREE.Vector3(cy * mx - sy * mz, 0, -sy * mx - cy * mz).multiplyScalar(MOVE * fast);
    want.y = THREE.MathUtils.clamp(my, -1, 1) * VERT * fast;
    this.vel.lerp(want, ease(dt, MOVE_EASE));
    this.pos.addScaledVector(this.vel, dt);
    this.look.yaw += (ly * LOOK - this.look.yaw) * ease(dt, LOOK_EASE);
    this.look.pitch += (lp * LOOK - this.look.pitch) * ease(dt, LOOK_EASE);
    const zoomK = this.fov / 70; // zoomed in, the sticks turn slower too
    this.turn(this.look.yaw * dt * zoomK, this.look.pitch * dt * zoomK);
    this.roll = THREE.MathUtils.clamp(this.roll + THREE.MathUtils.clamp(rl, -1, 1) * ROLL * dt, -MAX_ROLL, MAX_ROLL);
    this.orbitRate += (THREE.MathUtils.clamp(orb, -1, 1) * ORBIT - this.orbitRate) * ease(dt, LOOK_EASE);
    if (Math.abs(this.orbitRate) > 1e-4) this.orbit(this.orbitRate * dt);
    if (zm) this.zoomBy(Math.pow(ZOOM, THREE.MathUtils.clamp(zm, -1, 1) * dt));
    this.keepIn();

    const cam = G.camera;
    cam.position.copy(this.pos);
    cam.up.set(0, 1, 0);
    cam.rotation.set(this.pitch, this.yaw, this.roll, 'YXZ');
    if (Math.abs(cam.fov - this.fov) > 0.01) { cam.fov = this.fov; cam.updateProjectionMatrix(); }
    cam.updateMatrixWorld();
    this.el.lens.textContent = `${focal(this.fov)} mm`;
    this.idle += dt;
    this.root.classList.toggle('dim', this.idle > HINT_IDLE);
    this.refresh();
  }

  // On a leash around the plane, above the ground or water, under a tunnel roof, and in the sea when it's underwater.
  keepIn() {
    const G = this.G, p = this.pos, home = G.player.pos;
    const off = p.clone().sub(home);
    if (off.length() > LEASH) { p.copy(home).addScaledVector(off.normalize(), LEASH); this.vel.multiplyScalar(0.5); }
    const ground = world.underwater ? G.terrain.surfaceHeight(p.x, p.z, p.y) : Math.max(G.terrain.surfaceHeight(p.x, p.z, p.y), waterLine());
    if (p.y < ground + CLEAR) { p.y = ground + CLEAR; if (this.vel.y < 0) this.vel.y = 0; }
    if (world.tunnels) p.y = Math.min(p.y, G.terrain.ceilingHeight(p.x, p.z, p.y) - CLEAR);
    if (world.underwater) p.y = Math.min(p.y, world.seaLevel - CLEAR);
  }

  // Render one frame at snapshot size, bake the look and vignette in, and save it as a PNG.
  snap() {
    const G = this.G, r = G.renderer, canvas = r.domElement;
    const ratio = r.getPixelRatio(), cssW = Math.max(1, canvas.clientWidth || innerWidth);
    const maxW = Math.min(SHOT_MAX_W, r.capabilities.maxTextureSize || SHOT_MAX_W);
    const want = THREE.MathUtils.clamp(Math.max(ratio, SHOT_MIN_W / cssW), 0.1, maxW / cssW);
    if (want !== ratio) r.setPixelRatio(want);
    r.render(G.scene, G.camera);
    const out = document.createElement('canvas');
    out.width = canvas.width; out.height = canvas.height;
    const ctx = out.getContext('2d');
    const css = FILTERS[this.filter].css;
    if (css) ctx.filter = css; // ignored where unsupported: the shot is then unfiltered
    ctx.drawImage(canvas, 0, 0); // straight after render, before the frame is shown, so the buffer is still there
    ctx.filter = 'none';
    if (this.vignette) {
      const w = out.width, h = out.height, rad = Math.hypot(w, h) / 2;
      const g = ctx.createRadialGradient(w / 2, h / 2, rad * 0.55, w / 2, h / 2, rad);
      g.addColorStop(0, 'rgba(12, 8, 24, 0)');
      g.addColorStop(1, 'rgba(12, 8, 24, 0.5)');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, w, h);
    }
    if (want !== ratio) { r.setPixelRatio(ratio); r.render(G.scene, G.camera); }
    const name = `landed-${stamp(new Date())}.png`;
    this.shots++;
    this.lastShot = { name, w: out.width, h: out.height, filter: FILTERS[this.filter].name, bytes: 0 };
    this.feedback();
    out.toBlob((blob) => {
      if (!blob) return;
      this.lastShot.bytes = blob.size;
      this.G.gallery?.add(blob, { name, w: out.width, h: out.height, filter: FILTERS[this.filter].name, zone: this.G.zones?.current?.name || '' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url; a.download = name;
      document.body.append(a); a.click(); a.remove();
      this.el.img.src = url;
      this.el.caption.textContent = `Saved ${name} · ${out.width}×${out.height} · tap to open the album`;
      this.el.shot.classList.remove('show'); void this.el.shot.offsetWidth; // restart the slide-in
      this.el.shot.classList.add('show');
      clearTimeout(this.shotTimer);
      this.shotTimer = setTimeout(() => { this.el.shot.classList.remove('show'); setTimeout(() => URL.revokeObjectURL(url), 600); }, 3200);
    }, 'image/png');
  }

  // Shutter: a white flash, a ka-chick and a little rumble.
  feedback() {
    const G = this.G, f = this.el.flash;
    f.classList.remove('go'); void f.offsetWidth; f.classList.add('go');
    if (G.comfort?.reducedMotion) f.classList.add('soft'); else f.classList.remove('soft');
    G.audio.noise?.(0.04, { vol: 0.22, freq: 5200 });
    G.audio.tone?.(2400, 0.03, { type: 'square', vol: 0.03, delay: 0.07 });
    G.audio.noise?.(0.06, { vol: 0.16, freq: 3400, delay: 0.08 });
    G.input.rumble?.(0.25, 60);
  }
}

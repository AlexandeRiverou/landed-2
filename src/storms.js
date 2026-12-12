// Land storms: weather that rolls in mid-flight in three lands. A sandstorm in the Dune Sea, a blizzard in Frozen
// Peaks, an ash storm in Volcano Land.
//
// Every so often a storm front appears on the horizon upwind: a tall rolling wall of sand, snow or ash that churns
// as it comes ("A sandstorm is rolling in!"). When it reaches you the sky turns its colour, the view closes right
// in, the air fills with blowing sand, snow or ash and embers, the wind howls, and gusts push the plane sideways,
// bump it up and down and rock the wings. You keep the stick the whole time: it shoves you about, it never flies for
// you. The ash storm also crackles with volcanic lightning. After half a minute or so it blows over, and if you flew
// through the thick of it without crashing, "+25 Weathered the storm!".
//
// The sandstorm hides the cloud layer (no clouds in a desert storm, just haze). No storm starts while a boss is up
// or in Relax Mode, and one that's blowing dies down when a boss arrives, so it never changes a fight. Like the
// thermals it rolls its own dice (a small seeded generator), so the land's rolls and the smoke test's seeded worlds
// stay the same.
import * as THREE from 'three';
import { seeded } from './thermals.js';
import { dotTexture } from './sky.js';

const _q = new THREE.Quaternion(), _Z = new THREE.Vector3(0, 0, 1);
const _c = new THREE.Color();

export const STORM = {
  first: [22, 38],        // s into the land before the first one shows up
  gap: [45, 75],          // s of calm after one blows over
  warn: 7,                // s the front is on its way before it reaches you
  build: 4,               // s from the front's edge to the thick of it
  peak: [22, 32],         // s in the thick of it
  out: 7,                 // s to blow over
  frontFar: 700,          // m upwind the front first shows
  frontWide: 760,         // m either side of you the front reaches
  push: 0.75,             // share of the wind that pushes the plane sideways
  bump: 4.5,              // m/s of up-and-down buffeting at full strength
  rock: 0.12,             // rad of wing rock at full strength
  earn: 10,               // s flown in the thick of it (k > 0.8) to earn the bonus
  score: 25,
  box: 110, boxY: 60,     // m: the blowing sand, snow or ash fills this box round the camera
};

// Per land: the haze, how much of the view it takes (cut, a share of the fog distances), how much of the cloud layer
// it hides, the wind (m/s), and the blowing stuff: motes (points) and streaks (lines).
const LOOKS = {
  sand: {
    name: 'sandstorm', haze: '#c9a26e', front: ['#b88a54', '#d4ae78', '#a47a4a'], cut: 0.62, clouds: 1, wind: 15,
    motes: { n: 1300, colors: ['#e2c08e', '#c9a06c', '#b0875a', '#f0d6aa'], size: 1.6, opacity: 0.85, fall: 0.5, speed: [1.2, 2.3] },
    streaks: { n: 420, colors: ['#f0d6aa', '#d8b482'], len: [3, 8], opacity: 0.55 },
    tip: 'A sandstorm is rolling in! It cuts the view and pushes you about. Fly through it for a bonus.',
  },
  snow: {
    name: 'blizzard', haze: '#dfe8f2', front: ['#eef3fa', '#d6e2ee', '#ffffff'], cut: 0.68, clouds: 0.6, wind: 12,
    motes: { n: 1500, colors: ['#ffffff', '#eef6ff', '#dbe8f6'], size: 2.3, opacity: 0.95, fall: 5, speed: [0.9, 1.8] },
    streaks: { n: 300, colors: ['#ffffff'], len: [2, 5], opacity: 0.45 },
    tip: 'A blizzard is rolling in! It cuts the view and pushes you about. Fly through it for a bonus.',
  },
  ash: {
    name: 'ash storm', haze: '#4f403a', front: ['#3e3230', '#5a4842', '#2e2624'], cut: 0.56, clouds: 0.35, wind: 11,
    motes: { n: 1300, colors: ['#5a5a5a', '#8a8a8a', '#3a3a3a', '#6e6660', '#ff8a2a', '#ffb040'], size: 2, opacity: 0.9, fall: 3, speed: [0.8, 1.7] },
    streaks: { n: 240, colors: ['#ff7a1a', '#ffa84a', '#7a6a62'], len: [2, 5], opacity: 0.6 },
    lightning: [2.5, 6],  // s between flashes in the thick of it
    tip: 'An ash storm is rolling in! It cuts the view, pushes you about and crackles with lightning. Fly through it for a bonus.',
  },
};

const COLS = 18, LAYERS = 4;

export class Storms {
  constructor(G) {
    this.G = G;
    this.kind = null;
    this.state = 'calm';
    this.t = 0;
    this.nextT = 0;
    this.peakFor = 25;
    this.k = 0;            // how far in the storm is (0..1, eased)
    this.gust = 1;         // the wind's strength right now (about 0.6..1.5 of the land's wind)
    this.angle = 0;        // where the wind blows to (rad, round world up)
    this.sway = 0;         // rad of wing rock it has put on now
    this.drift = 0;        // m it has pushed you sideways, all told (for the tests)
    this.rocked = 0;       // biggest wing rock so far (for the tests)
    this.flown = 0;        // s you've flown in the thick of this storm
    this.downed = false;   // you crashed during this storm
    this.paid = 0;         // storms weathered (bonus paid), all told
    this.bolts = 0;        // lightning flashes, all told
    this.boltT = 0;
    this.tipped = {};
    this.rng = seeded(0x5a0d);
    this.R = (a, b) => a + this.rng() * (b - a);
    this.built = null;     // the particles, front and bolt, made the first time a storm comes
    // They roll in by themselves, except under the smoke test: its other checks fly long stretches in these lands
    // and a storm blowing in mid-check would push them about. Its storm check starts them by hand (summon).
    this.auto = !globalThis.__smokeStormsOff;
  }

  get look() { return LOOKS[this.kind]; }
  get name() { return this.look?.name; }

  // The current zone's storm ('sand', 'snow', 'ash' or none). Every zone entry starts calm.
  configure(kind) {
    this.kind = LOOKS[kind] ? kind : null;
    this.state = 'calm';
    this.t = 0;
    this.rng = seeded((Math.floor((this.G.time || 0) * 1000) ^ 0x5a0d) | 0);
    this.nextT = this.R(...STORM.first);
    this.flown = 0; this.downed = false;
    if (this.built) this.dress();
  }

  // Start one now (the dev menu, and the smoke test): its front shows upwind and heads your way.
  summon() {
    if (!this.kind) return false;
    this.begin();
    return true;
  }

  begin() {
    this.state = 'warn';
    this.t = 0;
    this.angle = this.R(0, Math.PI * 2);
    this.peakFor = this.R(...STORM.peak);
    this.flown = 0; this.downed = false;
    this.boltT = this.look.lightning ? this.R(...this.look.lightning) : 0;
    if (!this.built) this.build();
    this.dress();
    if (!this.tipped[this.kind]) { this.tipped[this.kind] = true; this.G.ui.notify(this.look.tip, 'warn', 4.5, 1); }
    else this.G.ui.notify(`${/^[aeiou]/.test(this.look.name) ? 'An' : 'A'} ${this.look.name} is rolling in!`, 'warn', 3, 1);
  }

  build() {
    const G = this.G, tex = dotTexture(), max = Math.max(...Object.values(LOOKS).map((l) => l.motes.n));
    const maxS = Math.max(...Object.values(LOOKS).map((l) => l.streaks.n));
    const mk = (n, per) => {
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * per * 3), 3));
      geo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(n * per * 3), 3));
      return geo;
    };
    const motes = new THREE.Points(mk(max, 1), new THREE.PointsMaterial({ size: 2, map: tex, vertexColors: true, transparent: true, depthWrite: false, sizeAttenuation: true }));
    const streaks = new THREE.LineSegments(mk(maxS, 2), new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false }));
    // The front: a wide rolling wall of billows, in layers that turn at their own speeds.
    const front = new THREE.Group(), layers = [];
    for (let l = 0; l < LAYERS; l++) {
      const mat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false, fog: false, color: '#ffffff' });
      const sprites = [];
      for (let i = 0; i < COLS; i++) {
        const s = new THREE.Sprite(mat);
        s.userData = { side: (i / (COLS - 1)) * 2 - 1 + this.R(-0.03, 0.03), size: this.R(150, 230) * (1 - l * 0.12), ph: this.R(0, 9), back: this.R(0, 60) };
        front.add(s); sprites.push(s);
      }
      layers.push({ mat, sprites, spin: (l % 2 ? -1 : 1) * this.R(0.15, 0.35) });
    }
    front.visible = false;
    // A lightning bolt (the ash storm): a jagged line from the murk down to the ground.
    const bolt = new THREE.Line(new THREE.BufferGeometry().setFromPoints(Array.from({ length: 9 }, () => new THREE.Vector3())), new THREE.LineBasicMaterial({ color: '#f4eeff', transparent: true, fog: false }));
    bolt.visible = false; bolt.frustumCulled = false;
    for (const o of [motes, streaks]) { o.frustumCulled = false; o.visible = false; }
    G.scene.add(motes, streaks, front, bolt);
    this.built = { motes, streaks, front, layers, bolt, boltLife: 0, speed: new Float32Array(max), ph: new Float32Array(max), len: new Float32Array(maxS), sp2: new Float32Array(maxS) };
  }

  // Colour and scatter the particles and front for this land.
  dress() {
    const b = this.built, L = this.look;
    if (!L) { b.motes.visible = b.streaks.visible = b.front.visible = false; return; }
    const cam = this.G.camera.position, B = STORM.box, BY = STORM.boxY;
    const fill = (obj, spec, per, init) => {
      const pos = obj.geometry.attributes.position.array, col = obj.geometry.attributes.color.array;
      for (let i = 0; i < spec.n; i++) {
        const x = cam.x + this.R(-B, B), y = cam.y + this.R(-BY, BY), z = cam.z + this.R(-B, B);
        _c.set(spec.colors[i % spec.colors.length]);
        for (let v = 0; v < per; v++) {
          const k = (i * per + v) * 3;
          pos[k] = x; pos[k + 1] = y; pos[k + 2] = z;
          col[k] = _c.r; col[k + 1] = _c.g; col[k + 2] = _c.b;
          if (v) { col[k] *= 0.4; col[k + 1] *= 0.4; col[k + 2] *= 0.4; } // the tail fades
        }
        init(i);
      }
      obj.geometry.setDrawRange(0, spec.n * per);
      obj.geometry.attributes.position.needsUpdate = true;
      obj.geometry.attributes.color.needsUpdate = true;
    };
    fill(b.motes, L.motes, 1, (i) => { b.speed[i] = this.R(...L.motes.speed); b.ph[i] = this.R(0, 50); });
    fill(b.streaks, L.streaks, 2, (i) => { b.len[i] = this.R(...L.streaks.len); b.sp2[i] = this.R(1.8, 2.8); });
    b.motes.material.size = L.motes.size;
    b.layers.forEach((l, i) => l.mat.color.set(L.front[i % L.front.length]));
    this.G.sky.haze.color.set(L.haze);
  }

  // How far the front is upwind of you now (m), or null when there's no front to show.
  frontDist() {
    if (this.state === 'warn') return STORM.frontFar * (1 - (this.t / (STORM.warn + STORM.build)));
    if (this.state === 'in') return STORM.frontFar * (1 - ((STORM.warn + this.t) / (STORM.warn + STORM.build)));
    return null;
  }

  update(dt) {
    const G = this.G, p = G.player, T = G.time;
    const boss = G.enemies?.list?.some((e) => e.boss && !e.dead);
    const hold = boss || G.relax;
    // The timeline: calm, its front on the way, rolling in, the thick of it, blowing over.
    this.t += dt;
    if (this.state === 'calm') {
      if (this.kind && this.auto && !hold && !G.terrain.stale && (this.nextT -= dt) <= 0) this.begin();
    } else if (hold && this.state !== 'out') { this.state = 'out'; this.t = 0; this.downed = true; } // no bonus: it never finished
    else if (this.state === 'warn' && this.t >= STORM.warn) { this.state = 'in'; this.t = 0; }
    else if (this.state === 'in' && this.t >= STORM.build) { this.state = 'peak'; this.t = 0; }
    else if (this.state === 'peak' && this.t >= this.peakFor) { this.state = 'out'; this.t = 0; }
    else if (this.state === 'out' && this.t >= STORM.out) this.end();
    const want = { calm: 0, warn: 0, in: Math.min(1, this.t / STORM.build), peak: 1, out: Math.max(0, 1 - this.t / STORM.out) }[this.state];
    this.k += (want - this.k) * (1 - Math.exp(-dt * 2.5));
    if (!this.kind && this.k < 0.002) this.k = 0;
    const k = this.k, L = this.look;
    // The wind wanders a little and gusts.
    this.angle += 0.06 * Math.sin(T * 0.11) * dt;
    this.gust = 1 + 0.32 * Math.sin(T * 0.83) + 0.18 * Math.sin(T * 2.1 + 1.3) + 0.08 * Math.sin(T * 5.3);
    const wind = (L?.wind || 0) * this.gust, wx = Math.cos(this.angle), wz = Math.sin(this.angle);
    // The sky: haze, the view closing in, the cloud layer hidden (a sandstorm has none), lightning.
    const hz = G.sky.haze;
    hz.k = k;
    hz.cut = (L?.cut || 0) * (0.88 + 0.18 * (this.gust - 1)); // gusts close it in further
    hz.clouds = L?.clouds || 0;
    this.lightning(dt, k);
    hz.flash = this.built ? Math.max(0, this.built.boltLife) * 5 : 0;
    G.audio.setStorm?.(k, 0.8 + 0.45 * this.gust);
    // The plane: pushed with the wind, buffeted up and down, wings rocked. Not landed, wrecked, mid-stunt or in a boss fight.
    const flying = !p.dead && !p.landed && !p.maneuver && !boss;
    if (p.dead && this.state !== 'calm') this.downed = true;
    if (flying && k > 0.01) {
      const push = wind * STORM.push * k;
      p.pos.x += wx * push * dt; p.pos.z += wz * push * dt;
      this.drift += push * dt;
      p.pos.y += STORM.bump * k * (Math.sin(T * 2.3) + 0.6 * Math.sin(T * 5.1 + 1)) * this.gust * dt;
      if (k > 0.8 && this.state === 'peak') this.flown += dt;
    }
    const sway = flying && !G.comfort?.reducedMotion ? STORM.rock * k * this.gust * Math.sin(T * 2.9) * Math.sin(T * 0.7 + 0.5) : 0;
    if (Math.abs(sway - this.sway) > 1e-5) {
      p.quat.multiply(_q.setFromAxisAngle(_Z, sway - this.sway)).normalize();
      p.updateAxes();
    }
    this.sway = sway;
    this.rocked = Math.max(this.rocked, Math.abs(sway));
    if (this.built) this.animate(dt, T, k, wind, wx, wz);
  }

  end() {
    const G = this.G, p = G.player;
    if (!this.downed && this.flown >= STORM.earn && !p.dead) {
      this.paid++;
      G.score += STORM.score;
      G.fx.popText(p.pos.clone().setY(p.pos.y + 6), `+${STORM.score} Weathered the storm!`);
      G.audio.ding?.(0.8);
    }
    this.state = 'calm'; this.t = 0;
    this.nextT = this.R(...STORM.gap);
  }

  // Volcanic lightning in the thick of an ash storm: a jagged bolt off to one side, a flash, and thunder.
  lightning(dt, k) {
    const b = this.built;
    if (!b) return;
    b.boltLife -= dt;
    b.bolt.visible = b.boltLife > 0;
    if (b.bolt.visible) b.bolt.material.opacity = Math.min(1, b.boltLife * 8);
    const L = this.look;
    if (!L?.lightning || k < 0.6 || (this.boltT -= dt) > 0) return;
    this.boltT = this.R(...L.lightning);
    const G = this.G, p = G.player.pos, a = this.R(0, Math.PI * 2), d = this.R(140, 320);
    const x = p.x + Math.cos(a) * d, z = p.z + Math.sin(a) * d, g = G.terrain.surfaceHeight(x, z), top = Math.max(p.y, g) + this.R(180, 260);
    const pos = b.bolt.geometry.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      const u = i / (pos.count - 1), j = i && i < pos.count - 1 ? 22 : 0;
      pos.setXYZ(i, x + this.R(-j, j), top + (g - top) * u, z + this.R(-j, j));
    }
    pos.needsUpdate = true;
    b.bolt.geometry.computeBoundingSphere();
    b.boltLife = 0.18;
    this.bolts++;
    G.audio.noise?.(1.6, { vol: 0.12 + 0.12 * (1 - d / 320), freq: 140, delay: d / 900 });
  }

  // Keep it all moving: the blowing stuff streams past with the wind, the front rolls and churns its way in.
  animate(dt, T, k, wind, wx, wz) {
    const b = this.built, L = this.look, cam = this.G.camera.position, B = STORM.box, BY = STORM.boxY;
    const show = !!L && k > 0.01;
    b.motes.visible = b.streaks.visible = show;
    if (show) {
      b.motes.material.opacity = L.motes.opacity * k;
      b.streaks.material.opacity = L.streaks.opacity * k;
      const wrap = (a, k3) => {
        let d = a[k3] - cam.x; if (d > B) a[k3] -= 2 * B; else if (d < -B) a[k3] += 2 * B;
        d = a[k3 + 1] - cam.y; if (d > BY) a[k3 + 1] -= 2 * BY; else if (d < -BY) a[k3 + 1] += 2 * BY;
        d = a[k3 + 2] - cam.z; if (d > B) a[k3 + 2] -= 2 * B; else if (d < -B) a[k3 + 2] += 2 * B;
      };
      const mp = b.motes.geometry.attributes.position.array;
      for (let i = 0; i < L.motes.n; i++) {
        const j = i * 3, v = wind * b.speed[i], ph = b.ph[i];
        mp[j] += (wx * v + 3 * Math.sin(T * 1.7 + ph)) * dt;
        mp[j + 1] += (2.5 * Math.sin(T * 2.2 + ph * 1.3) - L.motes.fall) * dt;
        mp[j + 2] += (wz * v + 3 * Math.cos(T * 1.5 + ph)) * dt;
        wrap(mp, j);
      }
      b.motes.geometry.attributes.position.needsUpdate = true;
      const sp = b.streaks.geometry.attributes.position.array;
      for (let i = 0; i < L.streaks.n; i++) {
        const j = i * 6, v = wind * b.sp2[i];
        sp[j] += wx * v * dt; sp[j + 1] += (Math.sin(T * 3 + i) * 2 - L.motes.fall) * dt; sp[j + 2] += wz * v * dt;
        wrap(sp, j);
        const len = b.len[i] * this.gust;
        sp[j + 3] = sp[j] - wx * len; sp[j + 4] = sp[j + 1] + 0.3; sp[j + 5] = sp[j + 2] - wz * len;
      }
      b.streaks.geometry.attributes.position.needsUpdate = true;
    }
    // The front: upwind of you, across the wind, rolling as it comes; it fades in from the horizon and swallows you.
    const D = this.frontDist(), f = b.front;
    f.visible = !!L && D !== null;
    if (!f.visible) return;
    const G = this.G, p = G.player.pos, ux = -wx, uz = -wz; // upwind
    const vis = Math.min(1, Math.max(0, (STORM.frontFar + 80 - D) / 200)) * Math.min(1, Math.max(0, (D - 20) / 160));
    for (const [li, l] of b.layers.entries()) {
      l.mat.opacity = 0.82 * vis * (1 - li * 0.1);
      l.mat.rotation += l.spin * dt;
      for (const s of l.sprites) {
        const u = s.userData, side = u.side * STORM.frontWide, dd = D + u.back + li * 25;
        const x = p.x + ux * dd - uz * side, z = p.z + uz * dd + ux * side;
        const g = G.terrain.surfaceHeight(x, z);
        const roll = Math.sin(T * 0.9 + u.ph);
        s.position.set(x, Math.max(g, p.y - 200) + 40 + li * u.size * 0.55 + roll * 14, z);
        s.scale.setScalar(u.size * (1 + 0.12 * Math.sin(T * 1.3 + u.ph * 2)));
      }
    }
  }
}

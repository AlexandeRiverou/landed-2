// Wind rivers: long ribbons of fast air that stream across the sky of every open land. Each one is a softly glowing
// tube of pale streaks flowing along a gentle, winding course about 1 km long, with wisps spiralling down it and a
// brighter core, so you can see which way it runs from far off. Fly into one heading its way and it sweeps you along:
// a push along the flow that eases in and out (strongest at the core, nothing at the rim or its two ends, nothing if
// you're flying against it), with a gentle pull toward its middle, never touching the controls. Stay in it a moment and it's "+5 Riding the wind!", once
// per river.
//
// Each river lives a while: it fades in somewhere ahead, crossing your way at about your height and well clear of the
// ground, flows for a minute or so, then fades away, and another appears. Space gets bright solar-wind streams; the
// caves and the reef have none (no open sky). While a boss is up no new river starts and none pushes you.
//
// Like the thermals it rolls its own dice (a small seeded generator), so the world's rolls stay the same.
import * as THREE from 'three';
import { VERT, FRAG, seeded } from './thermals.js';

export const RIVER = {
  count: 2,               // rivers around you at once
  near: 350, far: 750,    // a new one passes this far ahead of you
  every: [8, 16],         // s between new rivers
  length: 1000,           // m along its course
  radius: 20,             // m: the part that carries you
  look: 15,               // m: the visible tube's radius (the carry reaches a little past it)
  clear: 55,              // m above the ground (and any hill along it)
  minClear: 35,           // m: no point of its course comes lower than this over the ground under it
  push: 52,               // m/s along the flow at the core, heading straight down it
  pull: 7,                // m/s toward the core at the rim (less nearer the middle), while it carries you
  ends: 0.12,             // the push fades in over this share of the length at each end
  ease: 0.4,              // s for the push to ease in or out
  ride: 1.5,              // s riding it (pushed at least minPush) before it counts
  minPush: 12,            // m/s
  score: 5,
  flow: 70,               // m/s the streaks and wisps travel (looks only)
  wisps: 110,
  life: [45, 80],         // s before it starts to fade
  fadeIn: 3, fadeOut: 4,  // s
  drop: 1700,             // m: gone once you're this far from all of it
};

const LOOKS = {
  sky: { tube: '#eaf6ff', core: '#ffffff', wisps: ['#ffffff', '#dff2ff', '#c4e6ff', '#f4fbff'], tubeA: 0.28, coreA: 0.3, wispA: 0.5, puff: ['#ffffff', '#cfeaff'] },
  space: { tube: '#8ae8ff', core: '#e6c4ff', wisps: ['#9af0ff', '#c8a8ff', '#ffffff', '#6ad8ff'], tubeA: 0.32, coreA: 0.38, wispA: 0.55, puff: ['#9af0ff', '#e0c8ff'] },
};
const TIP = 'Wind river! Fly into the streaming air, heading its way, for a speed boost.';

const _v = new THREE.Vector3(), _w = new THREE.Vector3(), _c = new THREE.Color(), _Y = new THREE.Vector3(0, 1, 0);

export class WindRivers {
  constructor(G) {
    this.G = G;
    this.look = null;
    this.list = [];
    this.push = new THREE.Vector3(); // m/s you're being carried right now (eased)
    this.target = new THREE.Vector3();
    this.placeT = 0;
    this.tip = false;
    this.puffT = 0;
    this.rides = 0;
    this.rng = seeded(0x51ad3);
    this.R = (a, b) => a + this.rng() * (b - a);
    this.tex = null;  // made with the first river
    this.off = typeof window !== 'undefined' && !!window.__smokeNoRivers; // the smoke test measures other things undisturbed
  }

  get rivers() { return this.list; }

  // Each land entry starts afresh. No rivers in the caves or under the sea.
  configure(z) {
    while (this.list.length) this.drop(this.list.length - 1);
    const w = z?.world || {};
    this.look = !z || w.cave || w.underwater ? null : z.sky === 'space' ? 'space' : 'sky';
    this.push.set(0, 0, 0);
    this.placeT = 3;
    this.rng = seeded((Math.floor((this.G.time || 0) * 1000) ^ 0x51ad3) | 0);
  }

  // Soft horizontal streaks on a faint haze, tiling along the river (u runs along its length).
  makeTex() {
    const cv = document.createElement('canvas');
    cv.width = 256; cv.height = 64;
    const x = cv.getContext('2d'), R = this.R;
    x.fillStyle = 'rgba(255,255,255,0.05)';
    x.fillRect(0, 0, 256, 64);
    for (let i = 0; i < 16; i++) {
      const y = R(2, 62), len = R(40, 150), x0 = R(0, 256), h = R(1, 3), a = R(0.25, 0.65);
      for (const off of [0, -256]) { // wraps round the tile's seam
        const g = x.createLinearGradient(x0 + off, 0, x0 + off + len, 0);
        g.addColorStop(0, 'rgba(255,255,255,0)');
        g.addColorStop(0.7, `rgba(255,255,255,${a})`);
        g.addColorStop(1, 'rgba(255,255,255,0)');
        x.fillStyle = g;
        x.fillRect(x0 + off, y - h / 2, len, h);
      }
    }
    const t = new THREE.CanvasTexture(cv);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    return t;
  }

  // A tube along the course whose alpha fades in at its two ends.
  tube(curve, segs, radius, color, alpha) {
    const geo = new THREE.TubeGeometry(curve, segs, radius, 12, false), n = geo.attributes.position.count, col = new Float32Array(n * 4);
    _c.set(color);
    for (let i = 0; i < n; i++) {
      const t = Math.floor(i / 13) / segs, env = Math.min(1, t / 0.08, (1 - t) / 0.08);
      col.set([_c.r, _c.g, _c.b, alpha * env * env * (3 - 2 * env)], i * 4);
    }
    geo.setAttribute('color', new THREE.BufferAttribute(col, 4));
    return geo;
  }

  build(start, dir, y) {
    const G = this.G, R = this.R, L = LOOKS[this.look], len = RIVER.length;
    if (!this.tex) this.tex = this.makeTex();
    // A gently winding course: sideways meanders and a soft rise and fall.
    const side = new THREE.Vector3(-dir.z, 0, dir.x), pts = [];
    const wa = R(40, 80), wf = R(1.2, 2.2), wp = R(0, 6), ha = R(6, 16), hp = R(0, 6);
    for (let i = 0; i <= 8; i++) {
      const t = i / 8, s = t * len;
      pts.push(new THREE.Vector3(
        start.x + dir.x * s + side.x * wa * Math.sin(t * wf * Math.PI + wp),
        y + ha * Math.sin(t * Math.PI * 1.5 + hp),
        start.z + dir.z * s + side.z * wa * Math.sin(t * wf * Math.PI + wp)));
    }
    let curve = new THREE.CatmullRomCurve3(pts);
    const n = Math.round(len / 10);
    let P = curve.getSpacedPoints(n);
    // The hills were only sampled every 50 m beside the course: a meander or a ridge between samples could still dip
    // it into the ground. Lift the whole course until every point of it clears the ground by minClear.
    if (!G.zones?.current?.noGround) {
      let lack = 0;
      for (const q of P) lack = Math.max(lack, G.terrain.surfaceHeight(q.x, q.z) + RIVER.minClear - q.y);
      if (lack > 0) { for (const q of pts) q.y += lack; curve = new THREE.CatmullRomCurve3(pts); P = curve.getSpacedPoints(n); }
    }
    const T = [], N = [], B = [];
    for (let i = 0; i <= n; i++) {
      const t = P[Math.min(n, i + 1)].clone().sub(P[Math.max(0, i - 1)]).normalize();
      const nn = new THREE.Vector3().crossVectors(t, _Y).normalize();
      T.push(t); N.push(nn); B.push(new THREE.Vector3().crossVectors(nn, t));
    }
    const g = new THREE.Group(), segs = Math.round(len / 8);
    const outerMat = new THREE.MeshBasicMaterial({ map: this.tex.clone(), color: L.tube, vertexColors: true, transparent: true, depthWrite: false, side: THREE.DoubleSide, opacity: 0 });
    outerMat.map.repeat.set(len / 110, 2);
    outerMat.map.needsUpdate = true;
    const coreMat = new THREE.MeshBasicMaterial({ map: this.tex.clone(), color: L.core, vertexColors: true, transparent: true, depthWrite: false, side: THREE.DoubleSide, opacity: 0, blending: THREE.AdditiveBlending });
    coreMat.map.repeat.set(len / 60, 1);
    coreMat.map.needsUpdate = true;
    const outer = new THREE.Mesh(this.tube(curve, segs, RIVER.look, '#ffffff', L.tubeA), outerMat);
    const core = new THREE.Mesh(this.tube(curve, segs, RIVER.look * 0.3, '#ffffff', L.coreA), coreMat);
    outer.renderOrder = 2; core.renderOrder = 3;
    g.add(outer, core);
    // Wisps: spiralling down the river at the flow's speed, each its own ring, pace and spin.
    const k = RIVER.wisps, W = { s: new Float32Array(k), a: new Float32Array(k), r: new Float32Array(k), v: new Float32Array(k), w: new Float32Array(k), base: new Float32Array(k) };
    const pos = new Float32Array(k * 3), col = new Float32Array(k * 4), size = new Float32Array(k);
    for (let i = 0; i < k; i++) {
      W.s[i] = R(0, len); W.a[i] = R(0, Math.PI * 2); W.r[i] = R(0.15, 1.05) * RIVER.look;
      W.v[i] = RIVER.flow * R(0.75, 1.3); W.w[i] = R(-2.2, 2.2); W.base[i] = R(0.5, 1) * L.wispA;
      _c.set(L.wisps[i % L.wisps.length]);
      col.set([_c.r, _c.g, _c.b, 0], i * 4);
      size[i] = R(3.5, 7);
    }
    const wg = new THREE.BufferGeometry();
    wg.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    wg.setAttribute('pcolor', new THREE.BufferAttribute(col, 4));
    wg.setAttribute('size', new THREE.BufferAttribute(size, 1));
    if (!this.wispMat) {
      const uniforms = THREE.UniformsUtils.merge([THREE.UniformsLib.fog, { uScale: { value: innerHeight * 0.6 } }]);
      if (G.fx?.uniforms?.uScale) uniforms.uScale = G.fx.uniforms.uScale;
      this.wispMat = new THREE.ShaderMaterial({ uniforms, vertexShader: VERT, fragmentShader: FRAG, transparent: true, depthWrite: false, fog: true });
    }
    const wisps = new THREE.Points(wg, this.wispMat);
    wisps.frustumCulled = false;
    g.add(wisps);
    G.scene.add(g);
    const r = { group: g, outer, core, wisps, W, P, T, N, B, n, len, age: 0, life: R(...RIVER.life), vis: 0, ride: 0, scored: false, mid: P[n >> 1] };
    this.list.push(r);
    return r;
  }

  drop(i) {
    const r = this.list[i];
    this.G.scene.remove(r.group);
    for (const m of [r.outer, r.core]) { m.geometry.dispose(); m.material.map.dispose(); m.material.dispose(); }
    r.wisps.geometry.dispose();
    this.list.splice(i, 1);
  }

  // Hills along a course from `a` heading `dir` (with room for its meanders): the highest ground, or -Infinity.
  highest(a, dir) {
    const G = this.G, T = G.terrain, nog = G.zones?.current?.noGround;
    if (nog) return -Infinity;
    let top = -Infinity;
    for (let s = 0; s <= RIVER.length; s += 50) for (const o of [-90, 0, 90]) {
      top = Math.max(top, T.surfaceHeight(a.x + dir.x * s - dir.z * o, a.z + dir.z * s + dir.x * o));
    }
    return top;
  }

  // A new river crossing your way somewhere ahead, flowing roughly the way you're going (so you can join it), at about
  // your height but always well clear of the ground beneath it.
  place() {
    const G = this.G, p = G.player, R = this.R, f = p.forward.clone().setY(0);
    if (f.lengthSq() < 1e-6) f.set(0, 0, -1);
    f.normalize();
    for (let tries = 0; tries < 4; tries++) {
      const d = R(RIVER.near, RIVER.far), s = R(-0.4, 0.4) * d;
      const ax = p.pos.x + f.x * d - f.z * s, az = p.pos.z + f.z * d + f.x * s;
      if (this.list.some((r) => Math.hypot(r.mid.x - ax, r.mid.z - az) < 350)) continue;
      const yaw = Math.atan2(f.z, f.x) + R(-0.9, 0.9), dir = new THREE.Vector3(Math.cos(yaw), 0, Math.sin(yaw));
      const start = new THREE.Vector3(ax - dir.x * RIVER.length * 0.35, 0, az - dir.z * RIVER.length * 0.35);
      const ground = this.highest(start, dir), y = Math.max(p.pos.y + R(-20, 25), ground + RIVER.clear);
      if (y > p.pos.y + 160) continue; // a mountain in the way: try elsewhere
      const keep = Math.random; // three rolls ids for new meshes from Math.random: use our own dice for that too
      Math.random = this.rng;
      try { return this.build(start, dir, y); } finally { Math.random = keep; }
    }
    return null;
  }

  // Where (x, y, z) sits in river r: the nearest point's index and the distance to it (m).
  nearest(r, pos) {
    let bi = 0, bd = Infinity;
    for (let i = 0; i <= r.n; i += 2) { const d = r.P[i].distanceToSquared(pos); if (d < bd) { bd = d; bi = i; } }
    for (const i of [bi - 1, bi + 1]) if (i >= 0 && i <= r.n) { const d = r.P[i].distanceToSquared(pos); if (d < bd) { bd = d; bi = i; } }
    return { i: bi, d: Math.sqrt(bd) };
  }

  // The push (m/s, along the flow) river r gives a plane at `pos` heading `fwd`: 0 outside it, against its flow or at
  // its ends; strongest at the core heading straight down it.
  pushAt(r, pos, fwd) {
    const { i, d } = this.nearest(r, pos);
    if (d >= RIVER.radius) return 0;
    const t = i / r.n, ends = Math.min(1, t / RIVER.ends, (1 - t) / RIVER.ends);
    const along = Math.max(0, fwd.dot(r.T[i]));
    return RIVER.push * Math.sqrt(1 - (d / RIVER.radius) ** 2) * ends * along * r.vis;
  }

  // The gentle pull toward the core that river r adds while it carries you (m/s, into `out`): stronger the further
  // out you are, scaled with the push, and never along the flow (only across it).
  pullAt(r, pos, v, out) {
    const { i, d } = this.nearest(r, pos);
    out.copy(r.P[i]).sub(pos);
    out.addScaledVector(r.T[i], -out.dot(r.T[i])); // across the flow only
    const off = out.length();
    if (off < 0.5 || d >= RIVER.radius) return out.set(0, 0, 0);
    return out.multiplyScalar((RIVER.pull * Math.min(1, off / RIVER.radius) * (v / RIVER.push)) / off);
  }

  update(dt) {
    if (!this.look || this.off) {
      if (this.list.length) { while (this.list.length) this.drop(this.list.length - 1); this.push.set(0, 0, 0); }
      return;
    }
    const G = this.G, p = G.player, T = G.time;
    const boss = G.enemies?.list?.some((e) => e.boss && !e.dead);
    for (let i = this.list.length - 1; i >= 0; i--) {
      const r = this.list[i];
      r.age += dt;
      r.vis = Math.min(1, r.age / RIVER.fadeIn) * Math.max(0, Math.min(1, 1 - (r.age - r.life) / RIVER.fadeOut));
      if (r.age > r.life + RIVER.fadeOut || this.nearest(r, p.pos).d > RIVER.drop) this.drop(i);
    }
    if (this.list.length < RIVER.count && !boss && !G.terrain.stale && (this.placeT -= dt) <= 0) {
      this.placeT = this.R(...RIVER.every);
      this.place();
    }
    // The push: from the river carrying you hardest, eased in and out. Not while landed, wrecked, mid-stunt or in a boss fight.
    const flying = !p.dead && !p.landed && !p.maneuver && !boss;
    let best = 0, inside = null;
    this.target.set(0, 0, 0);
    if (flying) {
      for (const r of this.list) {
        const v = this.pushAt(r, p.pos, p.forward);
        if (v > best) { best = v; inside = r; this.target.copy(r.T[this.nearest(r, p.pos).i]).multiplyScalar(v).add(this.pullAt(r, p.pos, v, _w)); }
      }
    }
    const wasIn = this.push.length() > RIVER.minPush;
    this.push.lerp(this.target, 1 - Math.exp(-dt * 3 / RIVER.ease));
    if (!flying) this.push.set(0, 0, 0);
    if (this.push.lengthSq() > 1e-4) {
      // Stop short of a hill rather than carrying you into it.
      _v.copy(this.push).normalize().multiplyScalar(12).add(p.pos);
      if (G.terrain.surfaceHeight(_v.x, _v.z, p.pos.y) > p.pos.y - 5) this.push.set(0, 0, 0);
      else p.pos.addScaledVector(this.push, dt);
    }
    const carried = this.push.length();
    if (carried > RIVER.minPush) {
      if (!wasIn) G.audio?.whoosh?.();
      if ((this.puffT -= dt) <= 0) {
        this.puffT = 0.06;
        G.fx.emit(_v.copy(p.pos).addScaledVector(p.forward, -5), 1, { colors: LOOKS[this.look].puff, speed: 3, life: 0.6, size: 3, drag: 1, rng: this.rng });
      }
    }
    for (const r of this.list) {
      if (r === inside && carried >= RIVER.minPush) r.ride += dt; else r.ride = 0;
      if (!r.scored && r.ride >= RIVER.ride) {
        r.scored = true;
        this.rides++;
        G.score += RIVER.score;
        G.fx.popText(p.pos.clone().setY(p.pos.y + 6), `+${RIVER.score} Riding the wind!`);
        G.fx.emit(p.pos, 14, { colors: LOOKS[this.look].puff, speed: 10, up: 4, life: 1, size: 4, drag: 1, rng: this.rng });
        if (!this.tip) { this.tip = true; G.ui.notify(TIP, 'info', 4, 1); }
      }
      this.animate(r, dt, T);
    }
  }

  // The streaks flow down the tube (the core faster), and the wisps spiral along it, fading in and out at the ends.
  animate(r, dt, T) {
    const om = r.outer.material, cm = r.core.material;
    om.opacity = r.vis * (0.85 + 0.15 * Math.sin(T * 1.3 + r.len));
    cm.opacity = r.vis * (0.7 + 0.3 * Math.sin(T * 2.1));
    om.map.offset.x -= dt * RIVER.flow / 110;
    om.map.offset.y += dt * 0.05;
    cm.map.offset.x -= dt * RIVER.flow * 1.4 / 60;
    const W = r.W, pos = r.wisps.geometry.attributes.position, col = r.wisps.geometry.attributes.pcolor;
    for (let i = 0; i < W.s.length; i++) {
      W.s[i] += W.v[i] * dt;
      if (W.s[i] > r.len) W.s[i] -= r.len;
      W.a[i] += W.w[i] * dt;
      const f = W.s[i] / r.len * r.n, j = Math.min(r.n - 1, Math.floor(f)), u = f - j, P0 = r.P[j], P1 = r.P[j + 1];
      const N = r.N[j], B = r.B[j], ca = Math.cos(W.a[i]) * W.r[i], sa = Math.sin(W.a[i]) * W.r[i];
      pos.setXYZ(i, P0.x + (P1.x - P0.x) * u + N.x * ca + B.x * sa, P0.y + (P1.y - P0.y) * u + N.y * ca + B.y * sa, P0.z + (P1.z - P0.z) * u + N.z * ca + B.z * sa);
      const t = W.s[i] / r.len;
      col.setW(i, r.vis * W.base[i] * Math.min(1, t / 0.08, (1 - t) / 0.08));
    }
    pos.needsUpdate = true;
    col.needsUpdate = true;
  }
}

// The next-land portal (David, Dec 20). Finishing a land no longer flies you straight on: a big painted portal opens
// ahead, its window a living picture of the next land (that land's postcard, drifting slowly like a view through a
// window). It's the objective now (David, Dec 20): no new objectives start while it's open, the objective card names
// it and the marker and edge arrow point at it. There's no rush: stay and fly as long as you like. Fly away from it and
// it follows a good way back (TRAIL), so a normal turn brings it into view; it always turns to face the plane, so
// you fly straight in, and it holds still once you turn toward it or get close.
//
// zones.js opens it (onObjectiveComplete) and flies you on through it (advance). A campaign chapter never opens one
// (a chapter stays in its land), and any other land change (Boss Rush, the dev menu, a new flight) closes it.
import * as THREE from 'three';
import { paintPostcard, recipeFor, POSTCARD } from './postcards.js';
import { noCurve } from './curve.js';

export const NEXT_PORTAL = {
  R: 16,          // window radius (m); fly through within R - 1 of its middle
  ahead: 230,     // m ahead of you where it opens
  grow: 1.6,      // s it takes to paint itself open
  trail: 320,     // m behind you where it waits once it follows (David: not too close, a normal turn brings it into view)
  fightTrail: 420, // m behind you while a boss or the aces are up: it keeps out of the fight
  start: 380,     // m: further than this, and behind you, it starts to follow
  far: 800,       // m: this far away (anywhere) and it comes after you
  behind: -0.25,  // it's behind you while (portal - you) · forward < behind × distance; turn so it isn't and it stops
  catchUp: 30,    // m/s faster than you it can close the gap
  face: 2,        // how fast it turns to face the plane (1/s)
  faceNear: 60,   // m: closer than this it stops turning, so you can line up and fly in
  clear: 8,       // m it keeps above the ground (beyond its radius)
  teleport: 40,   // m: a jump bigger than this in one frame (a respawn, a test) doesn't count as flying through
  hum: 260,       // m: within this it hums now and then
};

const INK = '#1d1b2e';
const _v = new THREE.Vector3(), _w = new THREE.Vector3(), _t = new THREE.Vector3();

export class NextPortal {
  constructor(G) {
    this.G = G;
    this.gate = null; // { index, name, mesh, pos, normal, t, following, told, hum, tex }
  }

  // Open the portal to land `index` (name for the HUD) ahead of the plane, facing it.
  open(index, name) {
    const G = this.G, p = G.player;
    this.close();
    const normal = _v.copy(p.forward).setY(0);
    if (normal.lengthSq() < 1e-6) normal.set(0, 0, -1);
    normal.normalize();
    const pos = p.pos.clone().addScaledVector(normal, NEXT_PORTAL.ahead);
    this.lift(pos);
    normal.negate(); // `normal` faces the plane: the picture is painted on that side
    const mesh = this.build(index, name);
    mesh.position.copy(pos);
    mesh.lookAt(_w.copy(pos).add(normal));
    mesh.scale.setScalar(0.01);
    G.scene.add(mesh);
    this.gate = { index, name, mesh, pos: mesh.position, normal: normal.clone(), t: 0, following: false, told: false, hum: 0, sealed: false, toldSealed: false, carded: false };
    G.audio.sparkle();
    return this.gate;
  }

  close() {
    const g = this.gate;
    if (!g) return;
    if (g.carded && !this.G.objectives.current) this.G.ui.setObjective(null);
    this.G.scene.remove(g.mesh);
    g.mesh.traverse((o) => { o.geometry?.dispose(); if (o.material) { o.material.map?.dispose(); o.material.dispose(); } });
    this.gate = null;
  }

  // Through it: on to the next land.
  pass() {
    const G = this.G, g = this.gate;
    if (!g) return null;
    const at = g.pos.clone();
    G.fx.confetti?.(at);
    G.audio.whoosh?.();
    G.audio.success();
    G.shake?.(0.6, 0.5);
    G.ui.notify(`🎨 Welcome to ${g.name}!`, 'good', 3, 1);
    return G.zones.advance(); // closes this portal (zones.enterNow)
  }

  // Keep it clear of the ground (and under any roof).
  lift(pos) {
    const T = this.G.terrain, R = NEXT_PORTAL.R + NEXT_PORTAL.clear;
    const ground = T.surfaceHeight(pos.x, pos.z, pos.y), roof = T.ceilingHeight(pos.x, pos.z, pos.y);
    pos.y = Math.max(pos.y, ground + R);
    if (pos.y > roof - R) pos.y = Math.max(ground + R, (ground + roof) / 2);
  }

  update(dt) {
    const G = this.G, g = this.gate, p = G.player;
    if (!g) return;
    g.t += dt;
    this.animate(g, dt);
    if (p.dead) return;
    // In a fight (a boss, a world boss, the Sour Kestrels) it's sealed: flying through doesn't whisk you out of it.
    const O = G.objectives, fight = !!(O.current?.boss || O.current?.siege || G.aces?.squad || G.enemies.list.some((e) => e.boss));
    if (fight !== g.sealed) { g.sealed = fight; g.mesh.userData.swirl.material.color.set(fight ? '#888888' : '#ffffff'); }
    // Through it: the plane crossed the window's plane this frame, inside the ring (and didn't just jump there).
    const now = _v.copy(p.pos).sub(g.pos).dot(g.normal), was = _w.copy(p.prevPos).sub(g.pos).dot(g.normal);
    if ((Math.sign(now) !== Math.sign(was) || now === 0) && p.pos.distanceTo(p.prevPos) < NEXT_PORTAL.teleport) {
      _v.copy(p.pos).sub(g.pos);
      if (_v.addScaledVector(g.normal, -now).length() < NEXT_PORTAL.R - 1) {
        if (!fight) { this.pass(); return; }
        if (!g.toldSealed) { g.toldSealed = true; G.ui.notify('🎨 The portal waits until the fight is over.', 'info', 3, 1); }
      }
    }
    // Follow: once it's well behind you, or far off, it comes after you, keeping a good way back.
    const to = _v.copy(g.pos).sub(p.pos), d = to.length();
    const behind = to.dot(p.forward) < NEXT_PORTAL.behind * d;
    const follow = (behind && d > (fight ? NEXT_PORTAL.fightTrail : NEXT_PORTAL.start)) || d > NEXT_PORTAL.far;
    if (follow) {
      if (!g.told) {
        g.told = true;
        G.ui.notify(`🎨 The portal to ${g.name} follows you. Turn around whenever you're ready.`, 'info', 4, 1);
      }
      const flat = _w.copy(p.forward).setY(0);
      if (flat.lengthSq() < 1e-6) flat.set(0, 0, -1);
      flat.normalize();
      const target = _t.copy(p.pos).addScaledVector(flat, -(fight ? NEXT_PORTAL.fightTrail : NEXT_PORTAL.trail));
      target.y = p.pos.y + 6;
      this.lift(target);
      const step = target.sub(g.pos), gap = step.length();
      const move = Math.min(((p.speed || 0) + gap) * dt, ((p.speed || 0) + NEXT_PORTAL.catchUp) * dt, gap);
      if (gap > 1e-3) g.pos.addScaledVector(step, move / gap);
    }
    // Always face the plane, upright, so you can fly straight in from wherever you are (but not once you're lining up).
    if (d > NEXT_PORTAL.faceNear) {
      const face = _w.copy(p.pos).sub(g.pos).setY(0);
      if (face.lengthSq() > 1e-6) {
        face.normalize();
        g.normal.lerp(face, 1 - Math.exp(-dt * NEXT_PORTAL.face)).normalize();
        g.mesh.lookAt(_t.copy(g.pos).add(g.normal));
      }
    }
    // Its own objective card, once the success banner has had its moment.
    if (!g.carded && g.t > 1.5 && !G.objectives.current) {
      g.carded = true;
      G.ui.setObjective({ title: `🎨 Portal to ${g.name}`, desc: 'Fly through it when you\'re ready. No rush.' });
    }
    g.following = follow;
    if (d < NEXT_PORTAL.hum && (g.hum -= dt) <= 0) {
      g.hum = 0.5 + (d / NEXT_PORTAL.hum) * 1.5;
      G.audio.tone(262 + (1 - d / NEXT_PORTAL.hum) * 130, 0.4, { type: 'triangle', vol: 0.05 });
    }
  }

  // Alive from far off: it paints itself open, the frame's paint bands spin both ways, drops of the next land's
  // colours orbit and bob, the picture drifts and breathes, and a brushstroke swirl turns across the window.
  animate(g, dt) {
    const u = g.mesh.userData, k = Math.min(1, g.t / NEXT_PORTAL.grow);
    const pop = k < 1 ? 1 - Math.pow(1 - k, 3) * Math.cos(k * 7) : 1;
    g.mesh.scale.setScalar(Math.max(0.01, pop * (1 + 0.025 * Math.sin(g.t * 2.2))));
    u.bands[0].rotation.z += dt * 0.5;
    u.bands[1].rotation.z -= dt * 0.8;
    u.swirl.rotation.z -= dt * 1.4;
    u.swirl.material.opacity = 0.35 + 0.15 * Math.sin(g.t * 1.7);
    u.drops.rotation.z += dt * 0.6;
    u.drops.children.forEach((s, i) => { s.position.z = Math.sin(g.t * 2 + i) * 2.5; s.rotation.x += dt * 2; s.rotation.y += dt * 1.3; });
    const tex = u.view.material.map; // a slow drift across the picture, like looking through a window as you move
    tex.offset.set(0.16 + Math.sin(g.t * 0.23) * 0.07, 0.02 + Math.sin(g.t * 0.31) * 0.02);
    u.brushes.rotation.z -= dt * 0.35;
  }

  build(index, name) {
    const R = NEXT_PORTAL.R, r = recipeFor(name), g = new THREE.Group();
    const flat = (m) => noCurve(m); // it stands in the sky like a sign, so no horizon bend
    // The window: the next land's postcard, cropped to a circle (the middle of the scene).
    const card = new THREE.CanvasTexture(paintPostcard(index, name));
    card.colorSpace = THREE.SRGBColorSpace;
    const aspect = POSTCARD.H / POSTCARD.W;
    card.repeat.set(aspect * 1.0, 0.96);
    const view = new THREE.Mesh(new THREE.CircleGeometry(R, 56), flat(new THREE.MeshBasicMaterial({ map: card, side: THREE.DoubleSide, fog: false })));
    // A brushstroke swirl over the picture.
    const swirl = new THREE.Mesh(new THREE.CircleGeometry(R - 0.3, 56), flat(new THREE.MeshBasicMaterial({
      map: swirlTexture(r.sky[0], r.title?.[1] || '#ffc23a'), transparent: true, opacity: 0.4, side: THREE.DoubleSide, depthWrite: false,
    })));
    swirl.position.z = 0.15;
    // The frame: a thick ink outline with two bands of crayon colour spinning opposite ways.
    const ink = new THREE.Mesh(new THREE.TorusGeometry(R + 0.6, 1.5, 10, 72), flat(new THREE.MeshBasicMaterial({ color: INK })));
    const colours = [r.title?.[1] || '#ffc23a', r.sky[0], r.stamp?.[1] || '#5a8ad8', '#ff6fa8', '#7cd35a', '#ffffff'];
    const bands = [band(R + 2.3, 0.9, colours, 12), band(R + 4.2, 0.55, colours.slice().reverse(), 18)];
    // Orbiting paint drops in the next land's colours.
    const drops = new THREE.Group(), dg = new THREE.IcosahedronGeometry(1.3, 0);
    for (let i = 0; i < 10; i++) {
      const s = new THREE.Mesh(dg, flat(new THREE.MeshBasicMaterial({ color: colours[i % colours.length] })));
      const a = (i / 10) * Math.PI * 2;
      s.position.set(Math.cos(a) * (R + 7.5), Math.sin(a) * (R + 7.5), 0);
      s.scale.set(1, 1.5, 1); // a drop, not a ball
      drops.add(s);
    }
    // Three big paintbrushes slowly circling the frame, bristles in.
    const brushes = new THREE.Group();
    for (let i = 0; i < 3; i++) {
      const b = brush(colours[i]), a = (i / 3) * Math.PI * 2;
      b.position.set(Math.cos(a) * (R + 11), Math.sin(a) * (R + 11), 0);
      b.rotation.z = a + Math.PI / 2;
      brushes.add(b);
    }
    // Its name, hand-lettered on a paper tag above it.
    const tag = new THREE.Sprite(flat(new THREE.SpriteMaterial({ map: tagTexture(name), fog: false, depthWrite: false, transparent: true })));
    tag.scale.set(30, 7.5, 1);
    tag.position.y = R + 16;
    g.add(view, swirl, ink, ...bands, drops, brushes, tag);
    Object.assign(g.userData, { view, swirl, bands, drops, brushes });
    return g;
  }
}

// A ring of crayon colour: `n` arcs, one colour each.
function band(radius, tube, colours, n) {
  const g = new THREE.Group();
  for (let i = 0; i < n; i++) {
    const arc = new THREE.Mesh(new THREE.TorusGeometry(radius, tube, 6, 10, (Math.PI * 2) / n * 0.86),
      noCurve(new THREE.MeshBasicMaterial({ color: colours[i % colours.length] })));
    arc.rotation.z = (i / n) * Math.PI * 2;
    g.add(arc);
  }
  return g;
}

// A paintbrush: wooden handle, metal ferrule, a bristle tip dipped in paint.
function brush(paint) {
  const g = new THREE.Group();
  const handle = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.7, 7, 8), noCurve(new THREE.MeshBasicMaterial({ color: '#c8824a' })));
  handle.position.y = 3.5;
  const ferrule = new THREE.Mesh(new THREE.CylinderGeometry(0.75, 0.75, 1.4, 8), noCurve(new THREE.MeshBasicMaterial({ color: '#c9ccd6' })));
  const tip = new THREE.Mesh(new THREE.ConeGeometry(0.85, 2.6, 8), noCurve(new THREE.MeshBasicMaterial({ color: paint })));
  tip.rotation.z = Math.PI;
  tip.position.y = -1.9;
  g.add(handle, ferrule, tip);
  return g;
}

function swirlTexture(a, b) {
  const cv = document.createElement('canvas');
  cv.width = cv.height = 256;
  const c = cv.getContext('2d');
  if (c) {
    c.lineCap = 'round';
    for (let k = 0; k < 7; k++) { // spiral brushstrokes from the rim inward, alternating colours
      c.strokeStyle = k % 2 ? a : b;
      c.globalAlpha = 0.55;
      c.lineWidth = 10 - k;
      c.beginPath();
      for (let s = 0; s <= 60; s++) {
        const t = s / 60, ang = (k / 7) * Math.PI * 2 + t * 4.2, rad = 124 * (1 - t * 0.85);
        const x = 128 + Math.cos(ang) * rad, y = 128 + Math.sin(ang) * rad;
        if (s) c.lineTo(x, y); else c.moveTo(x, y);
      }
      c.stroke();
    }
  }
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function tagTexture(name) {
  const cv = document.createElement('canvas');
  cv.width = 512; cv.height = 128;
  const c = cv.getContext('2d');
  if (c) {
    c.fillStyle = '#fbf4e2';
    c.strokeStyle = INK;
    c.lineWidth = 6;
    c.beginPath();
    c.roundRect ? c.roundRect(6, 6, 500, 116, 22) : c.rect(6, 6, 500, 116);
    c.fill(); c.stroke();
    c.fillStyle = INK;
    c.textAlign = 'center'; c.textBaseline = 'middle';
    let size = 56;
    c.font = `bold ${size}px 'Fredoka', 'Trebuchet MS', system-ui, sans-serif`;
    const text = `➜ ${name}`;
    while (c.measureText(text).width > 470 && size > 24) { size -= 4; c.font = `bold ${size}px 'Fredoka', 'Trebuchet MS', system-ui, sans-serif`; }
    c.fillText(text, 256, 68);
  }
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

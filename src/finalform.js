// Boss final forms: below FINAL.at of its hull, a boss transforms once. For FINAL.morph s it holds its fire while a
// glowing aura (a pulsing shell, a halo and orbiting shards) grows round it, its body swells by FINAL.grow and lights up
// in its form's colour. Then it unleashes its signature attack (FORMS[kind].attack, one of ATTACKS), telegraphed for
// ATTACKS[type].tell s (the aura flickers fast and a tip names the dodge), and again every FINAL.every s after that.
// The signature never starts while the boss is on a break, mid-move, out of reach (under the lava), dazed or puffed up,
// nor from a lead boss still swinging back round in front of you; its regular attacks wait while it morphs and tells.
// Grumbleglobe (planetboss.js) has its own meltdown phase instead. Times are enemy-time s (bossBehave's dt).
import * as THREE from 'three';
import { pick } from './texts.js';

export const FINAL = { at: 0.25, morph: 1.6, every: 15, grow: 1.12, glow: 0.35, flicker: 14 };

// What each signature attack does (speeds enemy-unit m/s, damage per orb):
// nova: a level ring of `n` orbs out from the boss (a second ring half a step round `gap` s later): climb or dive out.
// rain: `n` rings along your path, `first` to `first + n * step` m ahead, `side` m to either side; `fall` s after each
//   one shows, a big orb drops on it from `high` m up.
// vortex: for `last` s a spinning hollow cone of orbs `arms` at a time every `tick` s, around the line to you, closing
//   from `wide` to `narrow` rad: hold steady in the calm middle.
// barrage: a `burst` round burst at where you'll be, plus a fan of `fan` orbs each side `spread` rad apart.
export const ATTACKS = {
  nova: { tell: 1.3, n: 30, gap: 0.6, speed: 50, dmg: 12, size: 1.5, name: 'Supernova Ring', tip: 'Climb or dive out of its ring!' },
  rain: { tell: 1, n: 8, first: 110, step: 40, side: 28, fall: 1.3, high: 70, speed: 60, r: 16, dmg: 14, size: 1.9, name: 'Meteor Rain', tip: 'Steer clear of the rings!' },
  vortex: { tell: 1, last: 2.6, tick: 0.09, arms: 3, turn: 0.45, wide: 0.42, narrow: 0.22, speed: 60, dmg: 9, size: 1.1, name: 'Vortex Spiral', tip: 'Hold steady in the calm middle!' },
  barrage: { tell: 1, burst: 16, burstSpeed: 95, burstDmg: 8, fan: 4, spread: 0.12, speed: 70, dmg: 9, size: 1.2, name: 'Final Barrage', tip: 'Jink side to side!' },
};

// Every boss's final form: its name, signature attack and colour.
export const FORMS = {
  kingDrone: { name: 'Emperor Drone', attack: 'nova', color: '#ffd23a' },
  gooseQueen: { name: 'The Goose Empress', attack: 'rain', color: '#fff3a0' },
  megaUfo: { name: 'Mothership Omega', attack: 'vortex', color: '#7aff5a' },
  thunder: { name: 'Thunderclaus Supercell', attack: 'rain', color: '#fff36a' },
  blimpBaron: { name: 'The Zeppelin Tsar', attack: 'rain', color: '#ff8a3a' },
  jellyEmpress: { name: 'Wobblina Supreme', attack: 'nova', color: '#ff8ad8' },
  garyPrime: { name: 'Gary Ultimate', attack: 'barrage', color: '#ff3ad0' },
  hiveQueen: { name: 'Queen Bee-atrice, the Swarm', attack: 'vortex', color: '#ffcc1a' },
  pigeonDon: { name: 'The Godfeather Part III', attack: 'rain', color: '#f4f4f4' },
  seagullSteven: { name: 'Steven Unchained', attack: 'barrage', color: '#9ad0ff' },
  mineMother: { name: 'Mother Spikiest', attack: 'nova', color: '#e8c86a' },
  fortGrump: { name: 'Fortress Furiosa', attack: 'rain', color: '#ff6a3a' },
  carrier: { name: 'HMS Overkill Plus', attack: 'rain', color: '#ffb03a' },
  lavaSerpent: { name: 'Magmadora Ascendant', attack: 'rain', color: '#ff6a1a' },
  auroraRay: { name: 'Glacierra Borealis', attack: 'nova', color: '#4fc8ff' },
  sunBeetle: { name: 'Pharaoh Supernova', attack: 'nova', color: '#ffb03a' },
  harvestOwl: { name: 'Lady Hootrude of the Harvest Moon', attack: 'vortex', color: '#e8a33a' },
  toadBaron: { name: 'Emperor Ribbiton', attack: 'rain', color: '#9ae04a' },
  castleDragon: { name: 'Duchess Flambé', attack: 'vortex', color: '#ff6ac8' },
  islandTurtle: { name: 'Grandma Tsunami', attack: 'rain', color: '#5ad8ff' },
  crystalSpider: { name: 'Queen Prismelle', attack: 'nova', color: '#b48cff' },
  boomboxMech: { name: 'DJ Terawatt', attack: 'vortex', color: '#3af0ff' },
  hermitKing: { name: 'Baron Barnacle of the Deep', attack: 'rain', color: '#ff5a3a' },
  cloudRam: { name: 'Lord Megamutton', attack: 'barrage', color: '#7af0ff' },
  moonWalrus: { name: 'Commodore Eclipse', attack: 'rain', color: '#d8d0ff' },
  octopus: { name: 'Kraken Inkworth', attack: 'vortex', color: '#c86aff' },
  crab: { name: 'Clawdia Colossal', attack: 'barrage', color: '#bfefff' },
  puffer: { name: 'Sir Puffington Maximus', attack: 'nova', color: '#ffe08a' },
};
const LINES = ['This is not even its final form. Oh wait, it is.', 'It saved the best for last. The best is bad news.', 'It has been holding back. Not any more.'];

const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _c = new THREE.Vector3(), _d = new THREE.Vector3();
const Y = new THREE.Vector3(0, 1, 0);
const TAU = Math.PI * 2;

// The aura round the boss, in model units under its mesh (so it follows and goes with it).
function makeAura(e, color) {
  const g = new THREE.Group(), s = e.mesh.scale.x || 1, r = e.radius / s, add = { transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false };
  const shell = new THREE.Mesh(new THREE.SphereGeometry(r * 1.25, 16, 12), new THREE.MeshBasicMaterial({ color, opacity: 0.16, ...add }));
  const halo = new THREE.Mesh(new THREE.TorusGeometry(r * 1.5, r * 0.05, 6, 40), new THREE.MeshBasicMaterial({ color, opacity: 0.7, ...add }));
  halo.rotation.x = Math.PI / 2;
  const shards = new THREE.Group(), shardGeo = new THREE.OctahedronGeometry(r * 0.14, 0), shardMat = new THREE.MeshBasicMaterial({ color: '#ffffff', opacity: 0.9, ...add });
  for (let k = 0; k < 6; k++) {
    const m = new THREE.Mesh(shardGeo, k % 2 ? shardMat : halo.material);
    m.position.set(Math.cos((k / 6) * TAU) * r * 1.7, 0, Math.sin((k / 6) * TAU) * r * 1.7);
    m.scale.set(1, 2.2, 1);
    shards.add(m);
  }
  g.add(shell, halo, shards);
  g.position.y = (e.def.crownY || 0) * 0.45;
  g.scale.setScalar(0.001);
  g.userData = { shell, halo, shards };
  e.mesh.add(g);
  return g;
}

// The body's own materials (each boss builds its own) take on a glow of the form's colour.
function lightUp(e, color) {
  const c = new THREE.Color(color).multiplyScalar(FINAL.glow);
  e.mesh.children[0]?.traverse((o) => {
    for (const m of Array.isArray(o.material) ? o.material : o.material ? [o.material] : []) if (m.emissive) m.emissive.add(c);
  });
}

function start(en, e) {
  const G = en.G, form = FORMS[e.kind];
  e.final = { form, type: ATTACKS[form.attack], state: 'morph', t: 0, next: 0, fired: 0, grow: 1, aura: makeAura(e, form.color) };
  lightUp(e, form.color);
  G.ui.notify(`FINAL FORM! ${e.short} becomes ${form.name}! ${pick(LINES)}`, 'bad', 4.5, 2);
  G.audio.tone(90, 1.4, { type: 'sawtooth', vol: 0.09, slide: 260 });
  G.audio.noise(1.2, { vol: 0.12, freq: 500 });
  G.fx.emit(e.pos, 60, { colors: [form.color, '#ffffff'], speed: 40, life: 1.4, size: 7 });
}

// Can the signature start now? Same holds as its regular attacks, plus out of reach, dazed or puffed up.
function clear(en, e, move, dist) {
  return !e.chase && !(e.def.lead && e.behind) && dist < 650 && !en.G.player.dead && !move?.hold?.(e) && e.shield !== 0 && !(e.dazed > 0) && !(e.puffT > 0);
}

// Each frame from bossBehave (before its attack): transform once below FINAL.at, then run the signature.
export function finalStep(en, e, dt, dist, move) {
  if (!e.final) {
    if (e.hp > 0 && e.hp < e.maxHp * FINAL.at && FORMS[e.kind]) start(en, e);
    else return;
  }
  const f = e.final, G = en.G, A = f.type, u = f.aura.userData;
  f.t += dt;
  // The aura: grows in over the morph, turns, and flickers fast while a signature is told.
  const k = f.state === 'morph' ? Math.min(1, f.t / FINAL.morph) : 1, tell = f.state === 'tell';
  f.aura.scale.setScalar(Math.max(0.001, k * (1 + 0.06 * Math.sin(e.t * (tell ? FINAL.flicker : 3)))));
  u.halo.rotation.z += dt * (tell ? 4 : 1.2);
  u.shards.rotation.y -= dt * (tell ? 3 : 0.8);
  u.shell.material.opacity = tell ? 0.18 + 0.14 * Math.abs(Math.sin(e.t * FINAL.flicker)) : 0.16;
  f.grow = 1 + (FINAL.grow - 1) * k;
  if (Math.random() < dt * 6) G.fx.emit(e.pos, 2, { colors: [f.form.color, '#ffffff'], speed: 8, life: 1, size: 5 });
  if (f.state === 'morph') { if (f.t >= FINAL.morph) Object.assign(f, { state: 'ready', t: 0, next: 0 }); return; }
  if (f.state === 'ready') {
    f.next -= dt;
    if (f.next <= 0 && clear(en, e, move, dist)) {
      Object.assign(f, { state: 'tell', t: 0 });
      G.ui.notify(`${f.form.name}: ${A.name}! ${A.tip}`, 'warn', 2.5, 1);
      G.audio.tone(180, A.tell, { type: 'triangle', vol: 0.08, slide: 600 });
    }
    return;
  }
  if (f.state === 'tell') {
    if (e.chase) { Object.assign(f, { state: 'ready', t: 0, next: 1 }); return; } // a breakaway calls it off
    if (f.t >= A.tell) { Object.assign(f, { state: 'fire', t: 0, step: 0, a: Math.random() * TAU }); f.fired++; fire[f.form.attack](en, e, f, true); }
    return;
  }
  // 'fire': most attacks go off at once; the vortex and the nova's second ring follow over time.
  if (e.chase || G.player.dead || fire[f.form.attack](en, e, f, false)) Object.assign(f, { state: 'ready', t: 0, next: FINAL.every });
}

// Its regular attacks wait while it morphs or tells.
export const finalHold = (e) => e.final && (e.final.state === 'morph' || e.final.state === 'tell');

// Each signature: called with first = true when it goes off, then every frame until it returns true (done).
const fire = {
  nova(en, e, f, first) {
    const A = f.type;
    const ring = (off) => {
      for (let k = 0; k < A.n; k++) { const a = ((k + off) / A.n) * TAU + f.a; en.fireOrb(e.pos, _a.set(Math.cos(a), 0, Math.sin(a)), A.speed, A.dmg, f.form.color, A.size); }
      en.G.audio.tone(140, 0.5, { type: 'sine', vol: 0.1, slide: -80 });
    };
    if (first) { ring(0); en.G.fx.emit(e.pos, 40, { colors: [f.form.color, '#ffffff'], speed: 50, life: 0.8, size: 6 }); return false; }
    if (f.t >= A.gap) { ring(0.5); return true; }
    return false;
  },
  rain(en, e, f, first) {
    if (!first) return true;
    const A = f.type, p = en.G.player, side = _b.set(-p.forward.z, 0, p.forward.x).normalize();
    for (let k = 0; k < A.n; k++) {
      const at = p.pos.clone().addScaledVector(p.forward, A.first + k * A.step).addScaledVector(side, (Math.random() * 2 - 1) * A.side);
      en.warn(at, A.r, f.form.color, A.fall + k * 0.1, () => en.fireOrb(at.clone().setY(at.y + A.high), _c.set(0, -1, 0), A.speed, A.dmg, f.form.color, A.size), { shape: 'ring', owner: e });
    }
    en.G.audio.tone(1200, 0.8, { type: 'sine', vol: 0.04, slide: -900 });
    return true;
  },
  vortex(en, e, f, first) {
    const A = f.type, p = en.G.player;
    if (first) f.step = 0;
    while (f.step * A.tick <= f.t && f.step * A.tick < A.last) {
      const dir = _a.subVectors(p.pos, e.pos).normalize(), side = _b.crossVectors(dir, Y).normalize(), up = _c.crossVectors(side, dir);
      const w = A.wide + (A.narrow - A.wide) * Math.min(1, (f.step * A.tick) / A.last);
      for (let k = 0; k < A.arms; k++) {
        const a = f.a + f.step * A.turn + (k / A.arms) * TAU;
        en.fireOrb(e.pos, _d.copy(dir).addScaledVector(side, Math.cos(a) * w).addScaledVector(up, Math.sin(a) * w), A.speed, A.dmg, f.form.color, A.size);
      }
      if (f.step % 6 === 0) en.G.audio.tone(500 + (f.step % 24) * 20, 0.08, { type: 'square', vol: 0.03 });
      f.step++;
    }
    return f.t >= A.last;
  },
  barrage(en, e, f, first) {
    if (!first) return e.burst <= 0 && (e.burstShot = f.keep, true);
    const A = f.type, p = en.G.player, lead = _a.copy(p.pos).addScaledVector(p.forward, p.speed * 0.6).sub(e.pos).normalize();
    f.keep = e.burstShot;
    e.burst = A.burst; e.burstT = 0; e.burstShot = [A.burstSpeed, A.burstDmg, f.form.color, 1];
    for (let k = 1; k <= A.fan; k++) for (const s of [-1, 1]) en.fireOrb(e.pos, _b.copy(lead).applyAxisAngle(Y, s * k * A.spread), A.speed, A.dmg, f.form.color, A.size);
    en.G.audio.zap();
    return false;
  },
};

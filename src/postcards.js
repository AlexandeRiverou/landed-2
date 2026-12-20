// Zone postcards: a painted "Greetings from" postcard for each land. The first time you fly in a land you
// have never had, its postcard is saved (localStorage `landed.postcards`) and, once the zone name card, a lore card and
// a trophy toast are out of the way (and no boss is up), a small tilted card slides in, holds, and slides away. It never
// pauses and never takes clicks. The Album (a "📮 POSTCARDS · 7/30" button on the title and Game Over cards) shows them all
// in journey order: found ones flip to a handwritten note on the back, missing ones are a blank "?".
//
// Every card is painted on a canvas from a small per-land recipe (RECIPES), seeded by the zone's place in the journey
// so it always looks the same, once, on first need (the Album paints a few per frame). Keys are land names, the same as
// the Globetrotter achievement's list, so lands visited before postcards existed are added quietly at boot. Like
// trophies, postcards still count with the developer menu in use; its "Show this land's postcard" shows one without
// saving it.
import { ZONES } from './zones.js';

const KEY = 'landed.postcards';
export const POSTCARD = {
  W: 480, H: 320,  // painted size (shown at half that, so it's sharp at 2x)
  ARRIVE: 1.5,     // s after the zone name card has gone (or after take-off) before the card is yours
  HOLD: 5,         // s the card stays up
  GIVE_UP: 30,     // s a waiting popup waits for the screen to clear, then it's skipped (the Album's NEW ribbon remains)
  PER_FRAME: 3,    // Album cards painted per frame
};
const NAMES = ZONES.map((z) => z.name);

// ---------- the art ----------
// sky: gradient top to bottom. layers: silhouettes, back to front ({ k: kind, y: 0-1 of the scene, a: height, c: colour,
// snow / lit / glow extras }). sun / planets / stars / clouds / fx: extras. motif: emoji in the scene ([e, x, y, size]).
// stamp: the stamp's emoji and colour. title: the name's letter gradient.
const RECIPES = {
  'Meadowlands': { sky: ['#4f9ee8', '#bfe6ff'], sun: [0.8, 0.5, 26, '#fff6b0'], clouds: 4, layers: [{ k: 'hills', y: 0.6, a: 0.12, c: '#8ccf62' }, { k: 'hills', y: 0.74, a: 0.1, c: '#4f9a3a' }], motif: [['🐑', 0.28, 0.8, 34], ['🐑', 0.4, 0.84, 26], ['🌼', 0.7, 0.88, 22]], stamp: ['🐑', '#7fc85a'], title: ['#fff6a0', '#ffb43a'] },
  'Autumn Woods': { sky: ['#f39a5a', '#ffe4b8'], sun: [0.8, 0.45, 30, '#fff0c0'], clouds: 2, layers: [{ k: 'hills', y: 0.58, a: 0.14, c: '#d9822b' }, { k: 'trees', y: 0.7, a: 0.12, c: '#b4501e' }, { k: 'hills', y: 0.82, a: 0.06, c: '#7a3a16' }], fx: 'leaves', motif: [['🎃', 0.7, 0.86, 30]], stamp: ['🍁', '#e0702a'], title: ['#ffe08a', '#ff6a2a'] },
  'Canyon Country': { sky: ['#f6a25e', '#ffe8c4'], sun: [0.82, 0.5, 24, '#fff4d0'], layers: [{ k: 'mesa', y: 0.5, a: 0.16, c: '#d0703a' }, { k: 'mesa', y: 0.68, a: 0.14, c: '#a8461e' }, { k: 'canyon', y: 0.84, a: 0.1, c: '#6e2a12' }], motif: [['🌵', 0.18, 0.84, 34], ['🚂', 0.62, 0.62, 26]], stamp: ['🌵', '#d8602a'], title: ['#fff0b0', '#ff7a3a'] },
  'Dune Sea': { sky: ['#5ab0ec', '#fff0c8'], sun: [0.74, 0.55, 40, '#fffbe0'], layers: [{ k: 'dunes', y: 0.6, a: 0.1, c: '#f2c46a' }, { k: 'dunes', y: 0.74, a: 0.1, c: '#e0a448' }, { k: 'dunes', y: 0.88, a: 0.06, c: '#c08430' }], motif: [['🐪', 0.3, 0.66, 30], ['🐪', 0.38, 0.67, 24], ['🌵', 0.8, 0.86, 28]], stamp: ['🐪', '#e8a83a'], title: ['#fffbe0', '#ffb43a'] },
  'Frozen Peaks': { sky: ['#8aa6e8', '#ffd8e8'], sun: [0.85, 0.45, 22, '#fff0f4'], fx: 'snow', layers: [{ k: 'peaks', y: 0.62, a: 0.24, c: '#8ea4cc', snow: true }, { k: 'peaks', y: 0.74, a: 0.22, c: '#5a6e9a', snow: true }, { k: 'hills', y: 0.9, a: 0.04, c: '#f4f8ff' }], motif: [['⛄', 0.78, 0.86, 32]], stamp: ['❄️', '#6a9ae0'], title: ['#ffffff', '#8ad0ff'] },
  'Hollow Peaks': { sky: ['#5aa8ec', '#d8f0ff'], clouds: 3, layers: [{ k: 'peaks', y: 0.6, a: 0.34, c: '#8a9a7a', hole: true }, { k: 'peaks', y: 0.78, a: 0.22, c: '#5a6a4a', hole: true }, { k: 'hills', y: 0.9, a: 0.04, c: '#4a7a3a' }], motif: [['✈️', 0.42, 0.44, 22]], stamp: ['⛰️', '#7a9a6a'], title: ['#e8ffc0', '#7acc5a'] },
  'Crystal Caverns': { sky: ['#151538', '#3e2a70'], fx: 'spores', layers: [{ k: 'ceiling', y: 0.2, a: 0.2, c: '#231c44' }, { k: 'spikes', y: 0.72, a: 0.16, c: '#3a2a62', glow: '#9a7aff' }, { k: 'spikes', y: 0.86, a: 0.1, c: '#241a44', glow: '#6affe8' }], motif: [['💎', 0.3, 0.78, 30], ['💎', 0.72, 0.84, 22]], stamp: ['💎', '#7a5ae0'], title: ['#d8fff8', '#9a7aff'] },
  'Volcano Land': { sky: ['#2a1214', '#ff6a2a'], fx: 'ash', layers: [{ k: 'volcano', y: 0.8, a: 0.24, c: '#2e2224' }, { k: 'peaks', y: 0.76, a: 0.12, c: '#1e1416' }, { k: 'lava', y: 0.88, a: 0.03, c: '#ff5a1a' }], stamp: ['🌋', '#e0441a'], title: ['#ffe08a', '#ff3a1a'] },
  'Tropical Archipelago': { sky: ['#ff7a6a', '#ffd88a'], sun: [0.5, 0.6, 38, '#fff0a0'], layers: [{ k: 'sea', y: 0.62, c: '#2aa0c8' }, { k: 'islands', y: 0.66, a: 0.08, c: '#3aa84a' }], motif: [['🌴', 0.22, 0.6, 38], ['🌴', 0.76, 0.62, 30], ['🐋', 0.5, 0.82, 34]], stamp: ['🌴', '#2ab0a0'], title: ['#fffbe0', '#ff8a5a'] },
  'Metropolis': { sky: ['#ff8a4a', '#ffe0a0'], sun: [0.5, 0.56, 44, '#fff2b0'], layers: [{ k: 'city', y: 0.62, a: 0.22, c: '#6a5a8a', lit: true }, { k: 'city', y: 0.78, a: 0.36, c: '#3a2a5a', lit: true }, { k: 'hills', y: 0.94, a: 0.01, c: '#2a1e40' }], stamp: ['🏙️', '#8a6ad0'], title: ['#fff0b0', '#ff9a4a'] },
  'Sunken Reef': { sky: ['#0a4a7a', '#2ab8d8'], fx: 'water', layers: [{ k: 'dunes', y: 0.82, a: 0.06, c: '#e8d08a' }, { k: 'coral', y: 0.86, a: 0.16, c: '#ff6a8a' }], motif: [['🐠', 0.3, 0.52, 28], ['🐟', 0.66, 0.5, 22], ['🐙', 0.78, 0.76, 36], ['⚓', 0.2, 0.84, 26]], stamp: ['🐠', '#2a9ad8'], title: ['#e8ffff', '#4ad8ff'] },
  'Giant\'s Garden': { sky: ['#5aa8ec', '#d8f4ff'], clouds: 3, layers: [{ k: 'hills', y: 0.84, a: 0.04, c: '#4a9a3a' }, { k: 'grass', y: 0.92, a: 0.5, c: '#3a8a2a' }], motif: [['🌻', 0.7, 0.56, 74], ['🐌', 0.3, 0.84, 34], ['✈️', 0.46, 0.58, 18]], stamp: ['🌻', '#e8c02a'], title: ['#fffbe0', '#7acc3a'] },
  'Mushroom Forest': { sky: ['#14301e', '#8aee5a'], fx: 'spores', layers: [{ k: 'hills', y: 0.72, a: 0.1, c: '#1e4a2a' }, { k: 'hills', y: 0.86, a: 0.06, c: '#0e2a16' }], motif: [['🍄', 0.26, 0.66, 80], ['🍄', 0.7, 0.74, 54], ['🍄', 0.86, 0.82, 30]], stamp: ['🍄', '#e04a4a'], title: ['#e8ffc0', '#6aff6a'] },
  'Neon Grid': { sky: ['#140838', '#ff3aa0'], stars: 30, sun: [0.5, 0.56, 64, 'retro'], layers: [{ k: 'peaks', y: 0.62, a: 0.2, c: '#2a0a4a', glow: '#ff3af0' }, { k: 'grid', y: 0.62, c: '#12062a', glow: '#3af0ff' }], stamp: ['🕹️', '#c83aff'], title: ['#fff27a', '#ff2aa0'] },
  'Princess Kingdom': { sky: ['#ffa8d4', '#ffeef8'], clouds: 3, layers: [{ k: 'hills', y: 0.66, a: 0.12, c: '#ff9ad0' }, { k: 'hills', y: 0.8, a: 0.08, c: '#e060a8' }], motif: [['🏰', 0.6, 0.6, 64], ['🦄', 0.24, 0.82, 34], ['💖', 0.82, 0.84, 20]], stamp: ['👑', '#ff6ac0'], title: ['#ffffff', '#ff6ac8'] },
  'Candy Kingdom': { sky: ['#ffbce6', '#c8f0ff'], clouds: 3, layers: [{ k: 'hills', y: 0.66, a: 0.12, c: '#ffd86a' }, { k: 'hills', y: 0.8, a: 0.08, c: '#ff8ac8' }], motif: [['🍭', 0.22, 0.66, 54], ['🍭', 0.78, 0.7, 40], ['🍩', 0.5, 0.86, 34]], stamp: ['🍭', '#ff5ab0'], title: ['#ffffff', '#ff9ad8'] },
  'Blockland': { sky: ['#5aa8ec', '#c8ecff'], clouds: 2, layers: [{ k: 'blocks', y: 0.62, a: 0.14, c: '#7acc4a' }, { k: 'blocks', y: 0.78, a: 0.1, c: '#8a5a3a' }], motif: [['🐄', 0.3, 0.74, 30], ['📦', 0.72, 0.58, 26]], stamp: ['🧱', '#c8603a'], title: ['#fff6a0', '#6acc3a'] },
  'Salt Mirror': { sky: ['#ffc4d8', '#c8e8ff'], sun: [0.75, 0.42, 26, '#fff6f0'], clouds: 3, layers: [{ k: 'mirror', y: 0.62 }], motif: [['🦩', 0.3, 0.6, 32], ['🦩', 0.4, 0.62, 26]], stamp: ['🦩', '#ff7aa0'], title: ['#ffffff', '#ff9ab8'] },
  'Sky Islands': { sky: ['#4f9ee8', '#ffffff'], sun: [0.85, 0.5, 24, '#fff6c0'], clouds: 5, layers: [{ k: 'floating', y: 0.5, a: 0.1, c: '#5aaa3a' }, { k: 'cloudsea', y: 0.88, c: '#ffffff' }], stamp: ['🏝️', '#5aaaff'], title: ['#ffffff', '#7ac8ff'] },
  'Cloud Kingdom': { sky: ['#ffe8a8', '#ffffff'], sun: [0.82, 0.5, 30, '#fffbe0'], layers: [{ k: 'cloudsea', y: 0.7, c: '#ffffff' }], motif: [['🏰', 0.5, 0.6, 70], ['🪽', 0.22, 0.5, 28]], stamp: ['☁️', '#e8c04a'], title: ['#fff6c0', '#ffb43a'] },
  'Stratosphere': { sky: ['#06103a', '#6ab0ff'], stars: 40, layers: [{ k: 'cloudsea', y: 0.8, c: '#e8f0ff' }], motif: [['🎈', 0.66, 0.46, 50]], stamp: ['🎈', '#3a6ad8'], title: ['#ffffff', '#6ab0ff'] },
  'Low Orbit': { sky: ['#000008', '#0a1030'], stars: 120, planets: [[0.5, 2.4, 1.9, '#2a6ad0', 'earth']], motif: [['🛰️', 0.78, 0.55, 40]], stamp: ['🛰️', '#3a5ab0'], title: ['#ffffff', '#5aa8ff'] },
  'Meteor Belt': { sky: ['#050510', '#1a1030'], stars: 120, fx: 'rocks', motif: [['☄️', 0.62, 0.6, 44]], stamp: ['☄️', '#8a6a5a'], title: ['#ffe0c0', '#ff8a3a'] },
  'Gas Giant': { sky: ['#6a321a', '#f0c890'], planets: [[0.68, 0.58, 0.2, '#e8b07a', 'banded']], layers: [{ k: 'bands', y: 0.7, c: '#e8a060' }], motif: [['🪼', 0.2, 0.6, 40]], stamp: ['🪐', '#d08850'], title: ['#fff0d8', '#ff9a4a'] },
  'Grumbleglobe': { sky: ['#06061a', '#2a1a40'], stars: 100, planets: [[0.56, 0.64, 0.25, '#7a9a4a', 'grumble'], [0.14, 0.78, 0.05, '#c8c0b0'], [0.88, 0.5, 0.06, '#d8b8a0'], [0.86, 0.86, 0.04, '#b0b8c8']], stamp: ['😠', '#a84a4a'], title: ['#e8ffb0', '#9acc3a'] },
  'The Moon': { sky: ['#000008', '#10101e'], stars: 100, planets: [[0.74, 0.44, 0.1, '#2a6ad0', 'earth']], layers: [{ k: 'craters', y: 0.72, a: 0.06, c: '#9a9aa4' }], motif: [['🚩', 0.28, 0.7, 30]], stamp: ['🌙', '#8a8aa0'], title: ['#ffffff', '#c8c8d8'] },
  'Mars': { sky: ['#b8582e', '#f0b07a'], planets: [[0.62, 0.42, 0.03, '#b8a898'], [0.76, 0.36, 0.018, '#a89888']], layers: [{ k: 'mesa', y: 0.6, a: 0.14, c: '#b8482a' }, { k: 'canyon', y: 0.8, a: 0.1, c: '#7a2a16' }], motif: [['🚀', 0.74, 0.62, 34]], stamp: ['🔴', '#c8482a'], title: ['#ffe0c0', '#ff5a2a'] },
  'Planet Pebble': { sky: ['#4f9ee8', '#d8f4ff'], clouds: 3, layers: [{ k: 'pebble', y: 0.7, c: '#5aaa3a' }], motif: [['🌳', 0.5, 0.62, 44], ['🏠', 0.66, 0.68, 24]], stamp: ['🌍', '#3a9a5a'], title: ['#ffffff', '#5acc6a'] },
  'Ringworld': { sky: ['#4f9ee8', '#c8ecff'], layers: [{ k: 'ring', y: 0.4, c: '#5c9e3c' }, { k: 'hills', y: 0.8, a: 0.08, c: '#4a8a2a' }], stamp: ['💫', '#5a8ad8'], title: ['#ffffff', '#7ac8ff'] },
  'Alien World': { sky: ['#8aee2a', '#eaffa8'], planets: [[0.8, 0.46, 0.08, '#ffd0f0'], [0.6, 0.4, 0.045, '#c8fff0']], layers: [{ k: 'spikes', y: 0.68, a: 0.14, c: '#8a3ac8', glow: '#ff8aff' }, { k: 'hills', y: 0.8, a: 0.08, c: '#5a1a9a' }], motif: [['👽', 0.68, 0.82, 32]], stamp: ['👽', '#7a3ac8'], title: ['#ffffff', '#c86aff'] },
  'Haunted Hollow': { sky: ['#1e1440', '#e88a5a'], stars: 30, sun: [0.78, 0.36, 26, '#fff6d0'], layers: [{ k: 'hills', y: 0.62, a: 0.12, c: '#4a3a6a' }, { k: 'trees', y: 0.72, a: 0.14, c: '#2a1e3a' }, { k: 'hills', y: 0.86, a: 0.05, c: '#1a1428' }], motif: [['👻', 0.3, 0.48, 34], ['👻', 0.62, 0.4, 24], ['🎃', 0.22, 0.86, 34], ['🎃', 0.72, 0.88, 26]], stamp: ['🎃', '#ff7a1a'], title: ['#ffe8a8', '#ff7a1a'] },
  'Lost Temple': { sky: ['#3a8ac0', '#e8f4c8'], sun: [0.82, 0.42, 24, '#fff6d0'], clouds: 2, layers: [{ k: 'trees', y: 0.66, a: 0.14, c: '#3a8a3a' }, { k: 'mesa', y: 0.7, a: 0.16, c: '#9a9478' }, { k: 'trees', y: 0.84, a: 0.1, c: '#1f5a24' }], motif: [['🪨', 0.5, 0.86, 34], ['🐒', 0.24, 0.62, 26], ['🌿', 0.8, 0.8, 30]], stamp: ['🗿', '#5a8a4a'], title: ['#fff6c0', '#6acc4a'] },
};
const FALLBACK = { sky: ['#4f9ee8', '#d8f4ff'], clouds: 3, layers: [{ k: 'hills', y: 0.66, a: 0.12, c: '#7cc35a' }, { k: 'hills', y: 0.8, a: 0.08, c: '#4f9a3a' }], stamp: ['✈️', '#5a8ad8'], title: ['#ffffff', '#ffc23a'] };
export const recipeFor = (name) => RECIPES[name] || FALLBACK;

// Seeded random (mulberry32), so a land's card is the same every time.
function rng(seed) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6d2b79f5) >>> 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
const FONT = "'Fredoka', 'Trebuchet MS', system-ui, sans-serif";
const INK = '#1d1b2e';

// Paint one land's front on a canvas (W x H). index: its place in the journey (the seed and the stamp's number).
export function paintPostcard(index, name = NAMES[index]) {
  const { W, H } = POSTCARD, r = recipeFor(name), R = rng(9001 + index * 7919);
  const cv = document.createElement('canvas');
  cv.width = W; cv.height = H;
  const c = cv.getContext('2d');
  if (!c) return cv; // no 2D canvas (a stripped-down browser): a blank card
  // Paper and border.
  c.fillStyle = '#fbf4e2';
  c.fillRect(0, 0, W, H);
  const B = 14, sx = B, sy = B, sw = W - 2 * B, sh = H - 2 * B;
  c.save();
  roundRect(c, sx, sy, sw, sh, 8);
  c.clip();
  c.translate(sx, sy);
  paintScene(c, r, sw, sh, R);
  // Warm vintage wash and a soft vignette.
  c.fillStyle = 'rgba(255, 200, 120, 0.08)';
  c.fillRect(0, 0, sw, sh);
  const v = c.createRadialGradient(sw / 2, sh / 2, sh * 0.3, sw / 2, sh / 2, sw * 0.7);
  v.addColorStop(0, 'rgba(0,0,0,0)'); v.addColorStop(1, 'rgba(40,20,0,0.32)');
  c.fillStyle = v;
  c.fillRect(0, 0, sw, sh);
  c.restore();
  c.strokeStyle = 'rgba(29,27,46,0.55)'; c.lineWidth = 2;
  roundRect(c, sx, sy, sw, sh, 8); c.stroke();
  lettering(c, r, name, W);
  stamp(c, r, index, W - B - 74, B + 10);
  postmark(c, index, W - B - 84, B + 80, R, dark(r.sky[0]));
  // Paper grain.
  for (let k = 0; k < 260; k++) { c.fillStyle = `rgba(${R() < 0.5 ? '255,255,255' : '80,50,20'}, ${(0.03 + R() * 0.05).toFixed(3)})`; c.fillRect(R() * W, R() * H, 1.5, 1.5); }
  return cv;
}

function roundRect(c, x, y, w, h, rad) {
  c.beginPath();
  c.moveTo(x + rad, y); c.lineTo(x + w - rad, y); c.quadraticCurveTo(x + w, y, x + w, y + rad);
  c.lineTo(x + w, y + h - rad); c.quadraticCurveTo(x + w, y + h, x + w - rad, y + h);
  c.lineTo(x + rad, y + h); c.quadraticCurveTo(x, y + h, x, y + h - rad);
  c.lineTo(x, y + rad); c.quadraticCurveTo(x, y, x + rad, y);
  c.closePath();
}

function paintScene(c, r, w, h, R) {
  const g = c.createLinearGradient(0, 0, 0, h);
  g.addColorStop(0, r.sky[0]); g.addColorStop(1, r.sky[1]);
  c.fillStyle = g;
  c.fillRect(0, 0, w, h);
  for (let k = 0; k < (r.stars || 0); k++) { c.fillStyle = `rgba(255,255,255,${(0.3 + R() * 0.7).toFixed(2)})`; const s = R() < 0.1 ? 2.4 : 1.3; c.fillRect(R() * w, R() * h * 0.9, s, s); }
  if (r.sun) sun(c, r.sun, w, h);
  for (const p of r.planets || []) planetDisc(c, p, w, h, R);
  for (let k = 0; k < (r.clouds || 0); k++) cloud(c, w * (0.08 + R() * 0.84), h * (0.12 + R() * 0.3), 22 + R() * 26, 'rgba(255,255,255,0.9)', R);
  if (r.fx === 'rocks') for (let k = 0; k < 14; k++) rock(c, R() * w, h * (0.2 + R() * 0.75), 6 + R() * 26, R);
  for (const L of r.layers || []) layer(c, L, w, h, R);
  for (const [e, x, y, s] of r.motif || []) emoji(c, e, x * w, y * h, s);
  if (r.fx === 'water') {
    c.save(); c.globalCompositeOperation = 'lighter';
    for (let k = 0; k < 5; k++) { const x = R() * w; c.fillStyle = 'rgba(160,240,255,0.07)'; c.beginPath(); c.moveTo(x, 0); c.lineTo(x + 30, 0); c.lineTo(x - 60 + R() * 40, h); c.lineTo(x - 110, h); c.fill(); }
    c.restore();
    for (let k = 0; k < 18; k++) { c.strokeStyle = 'rgba(255,255,255,0.55)'; c.lineWidth = 1.2; c.beginPath(); c.arc(R() * w, R() * h * 0.8, 1.5 + R() * 4, 0, Math.PI * 2); c.stroke(); }
  }
  const specks = { snow: ['#ffffff', 60, 2.2], spores: ['#c8ffb0', 40, 1.8], ash: ['#8a8080', 50, 1.6], leaves: ['#ff9a3a', 22, 3.2] }[r.fx];
  if (specks) for (let k = 0; k < specks[1]; k++) { c.fillStyle = specks[0]; c.globalAlpha = 0.5 + R() * 0.5; c.beginPath(); c.ellipse(R() * w, R() * h, specks[2], specks[2] * (r.fx === 'leaves' ? 0.55 : 1), R() * 3, 0, Math.PI * 2); c.fill(); }
  c.globalAlpha = 1;
}

function sun(c, [x, y, rad, col], w, h) {
  x *= w; y *= h;
  if (col === 'retro') {
    const g = c.createLinearGradient(0, y - rad, 0, y + rad);
    g.addColorStop(0, '#fff27a'); g.addColorStop(0.5, '#ffa040'); g.addColorStop(1, '#ff2aa0');
    c.save();
    c.beginPath(); c.arc(x, y, rad, 0, Math.PI * 2); c.clip();
    c.fillStyle = g; c.fillRect(x - rad, y - rad, rad * 2, rad * 2);
    c.fillStyle = 'rgba(20,8,56,1)';
    for (let k = 0, yy = y + 4; yy < y + rad; k++) { const t = 2 + k * 2; c.fillRect(x - rad, yy, rad * 2, t); yy += t + 10 - k; }
    c.restore();
    return;
  }
  const halo = c.createRadialGradient(x, y, rad * 0.5, x, y, rad * 3);
  halo.addColorStop(0, 'rgba(255,250,220,0.7)'); halo.addColorStop(1, 'rgba(255,250,220,0)');
  c.fillStyle = halo; c.fillRect(x - rad * 3, y - rad * 3, rad * 6, rad * 6);
  c.fillStyle = col; c.beginPath(); c.arc(x, y, rad, 0, Math.PI * 2); c.fill();
}

function planetDisc(c, [x, y, rf, col, kind], w, h, R) {
  x *= w; y *= h;
  const rad = rf * h;
  c.save();
  c.beginPath(); c.arc(x, y, rad, 0, Math.PI * 2); c.clip();
  const g = c.createRadialGradient(x - rad * 0.4, y - rad * 0.4, rad * 0.1, x, y, rad);
  g.addColorStop(0, '#ffffff'); g.addColorStop(0.12, col); g.addColorStop(1, shade(col, -0.45));
  c.fillStyle = g; c.fillRect(x - rad, y - rad, rad * 2, rad * 2);
  if (kind === 'earth') {
    c.fillStyle = 'rgba(70,160,70,0.85)';
    for (let k = 0; k < 9; k++) { c.beginPath(); c.ellipse(x + (R() - 0.5) * rad * 1.6, y + (R() - 0.5) * rad * 1.6, rad * (0.1 + R() * 0.25), rad * (0.06 + R() * 0.14), R() * 3, 0, Math.PI * 2); c.fill(); }
    c.fillStyle = 'rgba(255,255,255,0.6)';
    for (let k = 0; k < 10; k++) { c.beginPath(); c.ellipse(x + (R() - 0.5) * rad * 1.8, y + (R() - 0.5) * rad * 1.8, rad * (0.1 + R() * 0.2), rad * 0.03, 0.2, 0, Math.PI * 2); c.fill(); }
  } else if (kind === 'banded') {
    const cols = ['#f6e2c0', '#c8743a', '#f0c890', '#a85a2a'];
    for (let k = 0, yy = y - rad; yy < y + rad; k++) { const t = rad * (0.08 + R() * 0.14); c.fillStyle = cols[k % 4]; c.globalAlpha = 0.7; c.fillRect(x - rad, yy, rad * 2, t); yy += t; }
    c.globalAlpha = 1;
    c.fillStyle = '#c0502a'; c.beginPath(); c.ellipse(x + rad * 0.3, y + rad * 0.25, rad * 0.16, rad * 0.08, 0, 0, Math.PI * 2); c.fill();
  } else if (kind === 'grumble') {
    c.fillStyle = 'rgba(40,70,30,0.5)';
    for (let k = 0; k < 7; k++) { c.beginPath(); c.arc(x + (R() - 0.5) * rad * 1.5, y + (R() - 0.5) * rad * 1.5, rad * (0.06 + R() * 0.1), 0, Math.PI * 2); c.fill(); }
    c.fillStyle = '#ffffff'; c.beginPath(); c.ellipse(x, y - rad * 0.1, rad * 0.34, rad * 0.26, 0, 0, Math.PI * 2); c.fill();
    c.fillStyle = '#c8202a'; c.beginPath(); c.arc(x, y - rad * 0.06, rad * 0.14, 0, Math.PI * 2); c.fill();
    c.fillStyle = INK; c.beginPath(); c.arc(x, y - rad * 0.06, rad * 0.06, 0, Math.PI * 2); c.fill();
    c.strokeStyle = INK; c.lineWidth = rad * 0.07; c.lineCap = 'round';
    c.beginPath(); c.moveTo(x - rad * 0.4, y - rad * 0.48); c.lineTo(x + rad * 0.1, y - rad * 0.34); c.stroke(); // the frown
    c.beginPath(); c.moveTo(x - rad * 0.24, y + rad * 0.44); c.quadraticCurveTo(x, y + rad * 0.3, x + rad * 0.24, y + rad * 0.44); c.stroke();
  }
  c.restore();
  if (kind === 'banded') { // its ring, in front
    c.strokeStyle = 'rgba(255,230,190,0.8)'; c.lineWidth = rad * 0.08;
    c.beginPath(); c.ellipse(x, y, rad * 1.7, rad * 0.34, -0.3, 0.15, Math.PI - 0.15); c.stroke();
  }
  if (kind === 'earth') { c.strokeStyle = 'rgba(140,200,255,0.5)'; c.lineWidth = Math.max(3, rad * 0.04); c.beginPath(); c.arc(x, y, rad * 1.01, 0, Math.PI * 2); c.stroke(); }
}

function cloud(c, x, y, s, col, R) {
  c.fillStyle = col;
  for (let k = 0; k < 5; k++) { c.beginPath(); c.ellipse(x + (k - 2) * s * 0.5, y + (k % 2 ? -s * 0.2 : 0), s * (0.5 + R() * 0.3), s * (0.32 + R() * 0.18), 0, 0, Math.PI * 2); c.fill(); }
}

function rock(c, x, y, s, R) {
  c.fillStyle = shade('#8a7a6a', (R() - 0.6) * 0.5);
  c.beginPath();
  for (let k = 0; k < 8; k++) { const a = (k / 8) * Math.PI * 2, rr = s * (0.7 + R() * 0.4); c.lineTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr * 0.8); }
  c.closePath(); c.fill();
  c.fillStyle = 'rgba(255,255,255,0.18)'; c.beginPath(); c.arc(x - s * 0.25, y - s * 0.25, s * 0.3, 0, Math.PI * 2); c.fill();
}

// A ground profile across the card: n points from smooth sines (jag adds sharp noise).
function profile(R, w, n, base, amp, jag = 0) {
  const f1 = 1 + R() * 2, f2 = 3 + R() * 4, p1 = R() * 6, p2 = R() * 6, pts = [];
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    pts.push([t * w, base - amp * (0.55 * Math.sin(t * Math.PI * f1 + p1) + 0.3 * Math.sin(t * Math.PI * f2 + p2) + 0.5) - (jag ? amp * jag * R() : 0)]);
  }
  return pts;
}
function fillDown(c, pts, h, col) {
  c.fillStyle = col;
  c.beginPath(); c.moveTo(0, h);
  for (const [x, y] of pts) c.lineTo(x, y);
  c.lineTo(pts[pts.length - 1][0], h); c.closePath(); c.fill();
}

function layer(c, L, w, h, R) {
  const base = L.y * h, amp = (L.a || 0) * h;
  switch (L.k) {
    case 'hills': case 'dunes': {
      const pts = profile(R, w, 40, base, amp);
      fillDown(c, pts, h, L.c);
      c.strokeStyle = 'rgba(255,255,255,0.25)'; c.lineWidth = 2; c.beginPath(); pts.forEach(([x, y], i) => (i ? c.lineTo(x, y) : c.moveTo(x, y))); c.stroke();
      if (L.k === 'dunes') { c.strokeStyle = 'rgba(120,70,20,0.18)'; for (let k = 0; k < 4; k++) { c.beginPath(); const y = base + 10 + k * 12; c.moveTo(0, y); c.bezierCurveTo(w * 0.3, y - 8, w * 0.6, y + 8, w, y - 4); c.stroke(); } }
      break;
    }
    case 'trees': {
      fillDown(c, profile(R, w, 30, base, amp * 0.4), h, L.c);
      for (let x = -10; x < w + 20; x += 16 + R() * 14) {
        const y = base - amp * 0.2 * R(), s = amp * (0.6 + R() * 0.6);
        c.fillStyle = shade(L.c, (R() - 0.5) * 0.3); c.beginPath(); c.ellipse(x, y - s * 0.4, s * 0.45, s * 0.6, 0, 0, Math.PI * 2); c.fill();
      }
      break;
    }
    case 'peaks': case 'volcano': {
      const n = L.k === 'volcano' ? 3 : 6 + Math.floor(R() * 3), pts = [[0, base]];
      for (let i = 0; i < n; i++) {
        const x0 = (i / n) * w, x1 = ((i + 1) / n) * w, top = base - amp * (0.6 + R() * 0.5) * (L.k === 'volcano' && i === 1 ? 1.4 : L.k === 'volcano' ? 0.5 : 1);
        pts.push([x0 + (x1 - x0) * (0.35 + R() * 0.3), top], [x1, base - amp * 0.1 * R()]);
      }
      fillDown(c, pts, h, L.c);
      if (L.glow) { c.strokeStyle = L.glow; c.lineWidth = 2.5; c.shadowColor = L.glow; c.shadowBlur = 10; c.beginPath(); pts.forEach(([x, y], i) => (i ? c.lineTo(x, y) : c.moveTo(x, y))); c.stroke(); c.shadowBlur = 0; }
      for (let i = 1; i < pts.length; i += 2) {
        const [px, py] = pts[i], s = (base - py) * 0.3;
        if (L.snow) { c.fillStyle = '#f6faff'; c.beginPath(); c.moveTo(px, py); c.lineTo(px - s * 0.9, py + s); c.lineTo(px - s * 0.3, py + s * 0.8); c.lineTo(px, py + s * 1.1); c.lineTo(px + s * 0.4, py + s * 0.8); c.lineTo(px + s * 0.9, py + s); c.closePath(); c.fill(); }
        if (L.hole && (i === 3 || i === 7)) { c.fillStyle = 'rgba(200,236,255,0.95)'; c.beginPath(); c.ellipse(px, py + (base - py) * 0.55, s * 0.9, s * 0.8, 0, 0, Math.PI * 2); c.fill(); }
        if (L.k === 'volcano' && i === 3) {
          c.fillStyle = '#ff8a2a'; c.shadowColor = '#ff5a1a'; c.shadowBlur = 18;
          c.beginPath(); c.ellipse(px, py + 2, s * 0.5, 4, 0, 0, Math.PI * 2); c.fill();
          c.beginPath(); c.moveTo(px - 4, py); c.lineTo(px - 14, py + (base - py) * 0.7); c.lineTo(px - 6, py + (base - py) * 0.5); c.lineTo(px + 2, py + (base - py) * 0.8); c.closePath(); c.fill();
          c.shadowBlur = 0;
          for (let k = 0; k < 6; k++) { c.fillStyle = `rgba(70,60,60,${0.5 - k * 0.06})`; c.beginPath(); c.arc(px + k * 10 - 8, py - 14 - k * 16, 10 + k * 5, 0, Math.PI * 2); c.fill(); }
        }
      }
      break;
    }
    case 'mesa': {
      const pts = [[0, base]];
      for (let x = 0; x < w;) { const run = 40 + R() * 90, top = base - amp * (0.5 + R() * 0.6); pts.push([x + 6, top], [x + run - 6, top], [x + run, base - amp * 0.1]); x += run + 20 + R() * 40; pts.push([x, base - amp * 0.1]); }
      fillDown(c, pts, h, L.c);
      c.strokeStyle = 'rgba(255,220,180,0.25)'; c.lineWidth = 1.5;
      for (let k = 1; k < 4; k++) { c.beginPath(); c.moveTo(0, base - amp * 0.15 * k); c.lineTo(w, base - amp * 0.15 * k); c.stroke(); }
      break;
    }
    case 'canyon': {
      const pts = profile(R, w, 30, base, amp * 0.3);
      fillDown(c, pts, h, L.c);
      c.fillStyle = shade(L.c, -0.35); c.beginPath(); c.moveTo(w * 0.42, h); c.lineTo(w * 0.47, base); c.lineTo(w * 0.55, base); c.lineTo(w * 0.62, h); c.fill();
      break;
    }
    case 'spikes': {
      fillDown(c, profile(R, w, 20, base, amp * 0.2), h, L.c);
      for (let x = 0; x < w; x += 14 + R() * 22) {
        const s = amp * (0.4 + R() * 0.9);
        c.fillStyle = L.c; c.beginPath(); c.moveTo(x - s * 0.18, base + 4); c.lineTo(x, base - s); c.lineTo(x + s * 0.18, base + 4); c.fill();
        if (L.glow) { c.strokeStyle = L.glow; c.lineWidth = 1.5; c.shadowColor = L.glow; c.shadowBlur = 8; c.beginPath(); c.moveTo(x, base - s); c.lineTo(x + s * 0.18, base + 4); c.stroke(); c.shadowBlur = 0; }
      }
      break;
    }
    case 'ceiling': {
      c.fillStyle = L.c; c.beginPath(); c.moveTo(0, 0);
      for (let x = 0; x <= w; x += 10) c.lineTo(x, base + Math.sin(x * 0.03) * amp * 0.2);
      c.lineTo(w, 0); c.fill();
      for (let x = 6; x < w; x += 18 + R() * 24) { const s = amp * (0.4 + R()); c.beginPath(); c.moveTo(x - 6, base - 4); c.lineTo(x, base + s); c.lineTo(x + 6, base - 4); c.fill(); }
      break;
    }
    case 'lava': {
      const g = c.createLinearGradient(0, base, 0, h);
      g.addColorStop(0, '#ffd23a'); g.addColorStop(0.3, L.c); g.addColorStop(1, '#a01e0a');
      c.fillStyle = g; c.fillRect(0, base, w, h - base);
      c.strokeStyle = 'rgba(255,240,160,0.6)'; c.lineWidth = 1.5;
      for (let k = 0; k < 6; k++) { c.beginPath(); const y = base + 6 + k * 6; c.moveTo(R() * w * 0.5, y); c.lineTo(w * 0.5 + R() * w * 0.5, y); c.stroke(); }
      break;
    }
    case 'sea': {
      const g = c.createLinearGradient(0, base, 0, h);
      g.addColorStop(0, shade(L.c, 0.2)); g.addColorStop(1, shade(L.c, -0.35));
      c.fillStyle = g; c.fillRect(0, base, w, h - base);
      c.strokeStyle = 'rgba(255,255,255,0.45)'; c.lineWidth = 1.5;
      for (let k = 0; k < 14; k++) { const x = R() * w, y = base + 6 + R() * (h - base - 10), s = 6 + R() * 14; c.beginPath(); c.moveTo(x - s, y); c.quadraticCurveTo(x, y - 3, x + s, y); c.stroke(); }
      break;
    }
    case 'islands': {
      for (let k = 0; k < 3; k++) { const x = w * (0.15 + k * 0.33 + R() * 0.08), s = w * (0.08 + R() * 0.08); c.fillStyle = '#f0dc9a'; c.beginPath(); c.ellipse(x, base + 4, s * 1.15, 6, 0, 0, Math.PI * 2); c.fill(); c.fillStyle = L.c; c.beginPath(); c.ellipse(x, base + 2, s, amp * 0.8, 0, Math.PI, 0); c.fill(); }
      break;
    }
    case 'city': {
      for (let x = -4; x < w;) {
        const bw = 18 + R() * 30, bh = amp * (0.4 + R() * 0.9);
        c.fillStyle = shade(L.c, (R() - 0.5) * 0.15); c.fillRect(x, base - bh, bw, h - base + bh);
        if (R() < 0.3) c.fillRect(x + bw * 0.4, base - bh - 10, 2, 10); // an aerial
        if (L.lit) { c.fillStyle = 'rgba(255,220,130,0.8)'; for (let yy = base - bh + 6; yy < h; yy += 9) for (let xx = x + 3; xx < x + bw - 4; xx += 7) if (R() < 0.45) c.fillRect(xx, yy, 3, 4); }
        x += bw + 2;
      }
      break;
    }
    case 'coral': {
      const cols = ['#ff6a8a', '#ffb03a', '#c86aff', '#3ad8c8'];
      for (let k = 0; k < 9; k++) {
        const x = R() * w, s = amp * (0.4 + R() * 0.8); c.strokeStyle = cols[k % 4]; c.lineWidth = 5; c.lineCap = 'round';
        c.beginPath(); c.moveTo(x, base + 20); c.lineTo(x, base - s * 0.5); c.lineTo(x - s * 0.3, base - s); c.moveTo(x, base - s * 0.5); c.lineTo(x + s * 0.35, base - s * 0.9); c.stroke();
      }
      break;
    }
    case 'grass': {
      for (let k = 0; k < 18; k++) {
        const x = R() * w, s = amp * (0.4 + R() * 0.8), bend = (R() - 0.5) * 40;
        c.fillStyle = shade(L.c, (R() - 0.5) * 0.3); c.beginPath(); c.moveTo(x - 6, h); c.quadraticCurveTo(x + bend * 0.5, base - s * 0.5, x + bend, base - s); c.quadraticCurveTo(x + bend * 0.4, base - s * 0.4, x + 6, h); c.fill();
      }
      break;
    }
    case 'grid': {
      c.fillStyle = L.c; c.fillRect(0, base, w, h - base);
      c.strokeStyle = L.glow; c.lineWidth = 1.5; c.shadowColor = L.glow; c.shadowBlur = 6;
      for (let k = 1; k < 9; k++) { const y = base + (h - base) * Math.pow(k / 8, 1.8); c.beginPath(); c.moveTo(0, y); c.lineTo(w, y); c.stroke(); }
      for (let k = -10; k <= 10; k++) { c.beginPath(); c.moveTo(w / 2 + k * 8, base); c.lineTo(w / 2 + k * 70, h); c.stroke(); }
      c.shadowBlur = 0;
      break;
    }
    case 'blocks': {
      for (let x = 0; x < w; x += 22) {
        const steps = 1 + Math.floor(R() * 4), top = base - steps * amp * 0.3;
        c.fillStyle = L.c; c.fillRect(x, top, 22, h - top);
        c.fillStyle = 'rgba(0,0,0,0.12)'; c.fillRect(x + 18, top, 4, h - top);
        c.fillStyle = 'rgba(255,255,255,0.18)'; c.fillRect(x, top, 22, 4);
      }
      break;
    }
    case 'mirror': {
      // The sky, upside down, under a thin bright horizon.
      const g = c.createLinearGradient(0, base, 0, h);
      g.addColorStop(0, '#e8f4ff'); g.addColorStop(1, '#ffc4d8');
      c.fillStyle = g; c.fillRect(0, base, w, h - base);
      c.fillStyle = 'rgba(255,255,255,0.9)'; c.fillRect(0, base - 1, w, 3);
      c.strokeStyle = 'rgba(255,255,255,0.5)'; c.lineWidth = 1;
      for (let k = 0; k < 10; k++) { const y = base + 8 + R() * (h - base - 8); c.beginPath(); c.moveTo(R() * w, y); c.lineTo(R() * w, y); c.stroke(); }
      break;
    }
    case 'floating': {
      for (let k = 0; k < 4; k++) {
        const x = w * (0.12 + k * 0.26 + R() * 0.06), y = base + (R() - 0.5) * h * 0.3, s = w * (0.06 + R() * 0.07);
        c.fillStyle = '#8a6a4a'; c.beginPath(); c.moveTo(x - s, y); c.lineTo(x + s, y); c.lineTo(x + s * 0.2, y + s * 1.2); c.closePath(); c.fill();
        c.fillStyle = L.c; c.beginPath(); c.ellipse(x, y, s * 1.05, s * 0.32, 0, Math.PI, 0); c.fill(); c.fillRect(x - s * 1.05, y - 1, s * 2.1, 5);
        c.fillStyle = '#2a7a2a'; c.beginPath(); c.arc(x + s * 0.3, y - s * 0.4, s * 0.25, 0, Math.PI * 2); c.fill();
      }
      break;
    }
    case 'cloudsea': {
      c.fillStyle = L.c; c.fillRect(0, base + 12, w, h);
      for (let x = -20; x < w + 40; x += 34) { c.beginPath(); c.arc(x + R() * 10, base + 14 - R() * 10, 22 + R() * 16, 0, Math.PI * 2); c.fill(); }
      c.fillStyle = 'rgba(160,180,220,0.2)'; c.fillRect(0, base + 30, w, h);
      break;
    }
    case 'bands': {
      const cols = ['#f0c890', '#c8743a', '#fff0d8', '#e8a060', '#a85a2a'];
      for (let k = 0, y = base; y < h; k++) { const t = 8 + R() * 14; c.fillStyle = cols[k % 5]; c.beginPath(); c.moveTo(0, y); for (let x = 0; x <= w; x += 20) c.lineTo(x, y + Math.sin(x * 0.03 + k) * 3); c.lineTo(w, y + t + 4); c.lineTo(0, y + t + 4); c.fill(); y += t; }
      break;
    }
    case 'craters': {
      fillDown(c, profile(R, w, 30, base, amp), h, L.c);
      for (let k = 0; k < 8; k++) { const x = R() * w, y = base + 14 + R() * (h - base - 20), s = 8 + R() * 22; c.fillStyle = 'rgba(60,60,70,0.4)'; c.beginPath(); c.ellipse(x, y, s, s * 0.35, 0, 0, Math.PI * 2); c.fill(); c.strokeStyle = 'rgba(255,255,255,0.3)'; c.lineWidth = 1.5; c.beginPath(); c.ellipse(x, y + 1, s, s * 0.35, 0, 0.2, Math.PI - 0.2); c.stroke(); }
      break;
    }
    case 'pebble': { // a planet so small it curves away
      const rad = w * 0.7;
      c.fillStyle = '#9adcff'; c.beginPath(); c.arc(w / 2, base + rad, rad + 8, 0, Math.PI * 2); c.fill();
      c.fillStyle = L.c; c.beginPath(); c.arc(w / 2, base + rad, rad, 0, Math.PI * 2); c.fill();
      c.fillStyle = shade(L.c, -0.2); c.beginPath(); c.arc(w / 2, base + rad + 40, rad, 0, Math.PI * 2); c.fill();
      break;
    }
    case 'ring': { // the far side of the ring, arching overhead
      c.strokeStyle = L.c; c.lineWidth = 26; c.beginPath(); c.ellipse(w / 2, h * 1.25, w * 0.75, h * 0.8, 0, Math.PI, Math.PI * 2); c.stroke();
      c.strokeStyle = 'rgba(43,139,209,0.7)'; c.lineWidth = 6; c.setLineDash([18, 22]); c.stroke(); c.setLineDash([]);
      break;
    }
    default: break;
  }
}

function emoji(c, e, x, y, s) {
  c.save();
  c.font = `${s}px ${FONT}`;
  c.textAlign = 'center'; c.textBaseline = 'middle';
  c.shadowColor = 'rgba(0,0,0,0.3)'; c.shadowOffsetY = 2; c.shadowBlur = 3;
  c.fillText(e, x, y);
  c.restore();
}

// "Greetings from" in a small script over the sky, the land's name in big block letters under it, left of the stamp.
// A long name shrinks to fit, and goes on two lines rather than get too small to read.
function lettering(c, r, name, W) {
  c.save();
  c.textAlign = 'left'; c.textBaseline = 'alphabetic'; c.lineJoin = 'round';
  const x = 32, room = W - 160; // the stamp and postmark sit to the right
  c.font = `italic 600 24px ${FONT}`;
  c.lineWidth = 5; c.strokeStyle = INK; c.strokeText('Greetings from', x, 50);
  c.fillStyle = '#ffffff'; c.fillText('Greetings from', x, 50);
  const fit = (lines, max) => {
    let size = max;
    c.font = `700 ${size}px ${FONT}`;
    while (size > 20 && lines.some((l) => c.measureText(l).width > room)) { size -= 2; c.font = `700 ${size}px ${FONT}`; }
    return size;
  };
  const text = name.toUpperCase(), words = text.split(' ');
  let lines = [text], size = fit(lines, 60);
  if (size < 40 && words.length > 1) { // two lines: split where the halves are most even
    let best = null;
    for (let k = 1; k < words.length; k++) {
      const two = [words.slice(0, k).join(' '), words.slice(k).join(' ')];
      const s2 = fit(two, 50);
      if (!best || s2 > best.size) best = { lines: two, size: s2 };
    }
    if (best.size > size) ({ lines, size } = best);
  }
  c.font = `700 ${size}px ${FONT}`;
  lines.forEach((line, k) => {
    const y = 58 + size * 0.86 + k * size * 0.98;
    c.fillStyle = 'rgba(29,27,46,0.55)'; c.fillText(line, x + 4, y + 5); // the drop shadow
    c.lineWidth = Math.max(5, size * 0.14); c.strokeStyle = INK; c.strokeText(line, x, y);
    const g = c.createLinearGradient(0, y - size * 0.8, 0, y);
    g.addColorStop(0, r.title[0]); g.addColorStop(1, r.title[1]);
    c.fillStyle = g; c.fillText(line, x, y);
    c.lineWidth = 1.5; c.strokeStyle = 'rgba(255,255,255,0.55)'; c.strokeText(line, x - 1, y - 2); // a sheen on the letters
  });
  c.restore();
}

// A perforated stamp with the land's emoji and its zone number.
function stamp(c, r, index, x, y) {
  const w = 62, h = 74;
  c.save();
  c.translate(x + w / 2, y + h / 2); c.rotate(0.06); c.translate(-w / 2, -h / 2);
  c.shadowColor = 'rgba(0,0,0,0.3)'; c.shadowOffsetY = 2; c.shadowBlur = 3;
  c.fillStyle = '#fffdf6';
  c.beginPath();
  const step = 7.4, rr = 2.6;
  c.rect(0, 0, w, h);
  c.fill();
  c.shadowColor = 'transparent';
  c.globalCompositeOperation = 'destination-out';
  for (let k = 0; k <= w; k += step) { c.beginPath(); c.arc(k, 0, rr, 0, Math.PI * 2); c.arc(k, h, rr, 0, Math.PI * 2); c.fill(); }
  for (let k = 0; k <= h; k += step) { c.beginPath(); c.arc(0, k, rr, 0, Math.PI * 2); c.arc(w, k, rr, 0, Math.PI * 2); c.fill(); }
  c.globalCompositeOperation = 'source-over';
  c.fillStyle = r.stamp[1]; c.fillRect(6, 6, w - 12, h - 12);
  c.fillStyle = 'rgba(255,255,255,0.18)'; c.fillRect(6, 6, w - 12, (h - 12) / 2);
  c.font = `30px ${FONT}`; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText(r.stamp[0], w / 2, h / 2 - 6);
  c.font = `700 10px ${FONT}`; c.fillStyle = '#ffffff'; c.fillText(`ZONE ${String(index + 1).padStart(2, '0')}`, w / 2, h - 14);
  c.restore();
}

// A round inky postmark with wavy cancel lines, partly over the stamp.
function postmark(c, index, x, y, R, onDark) {
  c.save();
  const ink = onDark ? '255,244,214' : '40,30,70'; // cream ink on a night sky, or it vanishes
  c.strokeStyle = `rgba(${ink},0.6)`; c.fillStyle = `rgba(${ink},0.7)`; c.lineWidth = 2;
  c.translate(x, y); c.rotate(-0.2 + R() * 0.1);
  c.beginPath(); c.arc(0, 0, 26, 0, Math.PI * 2); c.stroke();
  c.beginPath(); c.arc(0, 0, 18, 0, Math.PI * 2); c.stroke();
  c.font = `700 8px ${FONT}`; c.textAlign = 'center'; c.textBaseline = 'middle';
  const ring = 'LANDED · AIR MAIL · ';
  for (let k = 0; k < ring.length; k++) { c.save(); c.rotate((k / ring.length) * Math.PI * 2); c.fillText(ring[k], 0, -22); c.restore(); }
  c.font = `700 9px ${FONT}`; c.fillText(String(index + 1).padStart(2, '0'), 0, 0);
  for (let k = 0; k < 4; k++) { c.beginPath(); for (let t = 0; t <= 60; t += 4) c.lineTo(30 + t, -12 + k * 8 + Math.sin(t * 0.25) * 3); c.stroke(); }
  c.restore();
}

const dark = (hex) => { const n = parseInt(hex.slice(1), 16); return 0.299 * (n >> 16) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255) < 90; };

function shade(hex, amt) {
  const n = parseInt(hex.slice(1), 16), f = (v) => Math.max(0, Math.min(255, Math.round(amt < 0 ? v * (1 + amt) : v + (255 - v) * amt)));
  return `rgb(${f(n >> 16)}, ${f((n >> 8) & 255)}, ${f(n & 255)})`;
}

// ---------- the collection ----------

export class Postcards {
  constructor(G) {
    this.G = G;
    this.state = load();
    this.art = new Map(); // name -> painted image URL, painted once on first need
    this.here = { name: null, t: 0 };
    this.pending = null;  // { index, wait } a popup waiting for the screen to clear
    this.showT = 0;
    // Lands flown before postcards existed (the Globetrotter list): theirs, quietly, with no date.
    for (const name of G.achievements?.state?.set?.lands || []) if (NAMES.includes(name) && !this.has(name)) this.state.got[name] = 0;
    this.save();
    this.buildButtons();
    this.buildPanel();
    this.buildToast();
    this.refresh();
    // A card painted before the Fredoka font arrived would keep the fallback letters: repaint from then on.
    document.fonts?.ready?.then(() => this.art.clear()).catch(() => {});
  }

  // ---------- public API (also G.postcards in the console and tests) ----------

  has(name) { return Object.hasOwn(this.state.got, name); }
  get count() { return NAMES.filter((n) => this.has(n)).length; }
  get total() { return NAMES.length; }
  isShowing() { return this.toast.classList.contains('show') || !!this.pending; }

  // Every frame of flight (main.js step).
  update(dt) {
    const G = this.G, z = G.zones?.current;
    if (this.showT > 0 && (this.showT -= dt) <= 0) this.toast.classList.remove('show');
    if (!z) return;
    if (this.here.name !== z.name) this.here = { name: z.name, t: 0 };
    // The clock starts once the zone name card has gone.
    if (!document.getElementById('zone-card')?.classList.contains('show')) this.here.t += dt;
    if (this.here.t >= POSTCARD.ARRIVE && !this.has(z.name) && NAMES.includes(z.name)) {
      this.state.got[z.name] = Date.now();
      this.save();
      this.refresh();
      this.pending = { index: NAMES.indexOf(z.name), wait: 0 };
    }
    if (this.pending) {
      if ((this.pending.wait += dt) > POSTCARD.GIVE_UP) { this.pending = null; return; }
      if (this.busy()) return;
      const { index, preview } = this.pending;
      this.pending = null;
      this.show(index, preview);
    }
  }

  // Something else is on screen: the zone name card, a lore card, a trophy toast, a boss fight.
  busy() {
    const on = (id) => document.getElementById(id)?.classList.contains('show');
    return on('zone-card') || on('lore-card') || on('trophy-toast') || this.G.objectives?.current?.type === 'boss';
  }

  // Slide a land's card in (preview: the dev menu's look, saving nothing).
  show(index, preview = false) {
    const name = NAMES[index];
    if (!name) return;
    const t = this.toast, n = this.count;
    t.querySelector('img').src = this.image(index);
    t.querySelector('img').alt = `Postcard: greetings from ${name}`;
    t.querySelector('.pt-kicker').textContent = preview ? '📮 POSTCARD PREVIEW' : '📮 NEW POSTCARD';
    t.querySelector('.pt-count').textContent = `${n}/${this.total} lands found`;
    t.classList.toggle('tilt-left', index % 2 === 1);
    t.classList.remove('show');
    void t.offsetWidth; // restart the slide-in
    t.classList.add('show');
    this.showT = POSTCARD.HOLD;
    const au = this.G.audio;
    au?.noise?.(0.22, { vol: 0.05, freq: 2600 });                 // paper slide
    au?.tone?.(150, 0.1, { type: 'triangle', vol: 0.1, delay: 0.32 }); // the stamp
    au?.tone?.(1046, 0.25, { type: 'sine', vol: 0.05, delay: 0.4 });
  }

  // Dev menu: show the current land's card without saving it.
  preview() { this.pending = null; this.show(this.G.zones?.index ?? 0, true); }

  // Forget every postcard (dev menu, tests).
  reset() {
    this.state = { v: 1, got: {}, seen: [] };
    this.save();
    this.refresh();
  }

  image(index) {
    const name = NAMES[index];
    if (!this.art.has(name)) {
      let url = '';
      try { url = paintPostcard(index, name).toDataURL('image/png'); } catch { /* no canvas: a blank card */ }
      this.art.set(name, url);
    }
    return this.art.get(name);
  }

  save() { try { localStorage.setItem(KEY, JSON.stringify(this.state)); } catch { /* storage unavailable: kept for this session */ } }

  // ---------- the toast ----------

  buildToast() {
    const t = (this.toast = document.createElement('div'));
    t.id = 'postcard-toast';
    t.setAttribute('role', 'status');
    t.innerHTML = '<div class="pt-card"><img alt="" draggable="false"></div><div class="pt-label"><span class="pt-kicker"></span><b class="pt-count"></b></div>';
    document.body.append(t);
  }

  // ---------- the Album ----------

  buildButtons() {
    this.btns = [];
    for (const row of document.querySelectorAll('.menu-row')) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'menu-btn postcard-btn';
      b.addEventListener('click', () => this.open());
      row.append(b);
      this.btns.push(b);
    }
  }

  buildPanel() {
    const el = (this.panel = document.createElement('div'));
    el.id = 'postcards';
    el.className = 'overlay menu-panel hidden';
    el.innerHTML = `<div class="card album-card">
      <h2>📮 Postcards</h2>
      <p class="panel-sub"></p>
      <div class="album-bar"><div></div></div>
      <div class="panel-list album-grid"></div>
      <button type="button" class="panel-back">BACK</button>
    </div>`;
    el.querySelector('.panel-back').addEventListener('click', () => this.close());
    el.addEventListener('click', (e) => { if (e.target === el) this.close(); });
    document.addEventListener('keydown', (e) => {
      if (el.classList.contains('hidden')) return;
      if (e.code === 'Escape') { this.close(); e.preventDefault(); }
      e.stopPropagation(); // the game's keys sleep while the Album is open, as in the Trophy Room
    }, true);
    document.body.append(el);
  }

  isOpen() { return !this.panel.classList.contains('hidden'); }

  open() {
    this.G.hangar?.close?.();
    this.G.achievements?.close?.();
    this.opener = document.activeElement;
    this.fill();
    this.panel.classList.remove('hidden');
    this.panel.querySelector('.panel-list').scrollTop = 0;
    this.panel.querySelector('.panel-back').focus({ preventScroll: true });
    this.state.seen = NAMES.filter((n) => this.has(n)); // the NEW ribbons go next time
    this.save();
    this.refresh();
  }

  close() {
    if (!this.panel || this.panel.classList.contains('hidden')) return;
    this.panel.classList.add('hidden');
    cancelAnimationFrame(this.painting);
    this.opener?.focus?.({ preventScroll: true });
    this.opener?.blur?.(); // Space and Enter must not re-click a menu button
    this.opener = null;
  }

  refresh() {
    const fresh = NAMES.some((n) => this.has(n) && !this.state.seen.includes(n));
    for (const b of this.btns || []) {
      b.innerHTML = '';
      const long = document.createElement('span'), short = document.createElement('span');
      long.className = 'pc-long'; short.className = 'pc-short';
      long.textContent = `📮 POSTCARDS · ${this.count}/${this.total}`;
      short.textContent = `📮 ${this.count}/${this.total}`;
      b.append(long, short);
      b.setAttribute('aria-label', `Postcards: ${this.count} of ${this.total} lands found`);
      b.classList.toggle('has-new', fresh);
    }
  }

  fill() {
    const P = this.panel, n = this.count, total = this.total;
    P.querySelector('.panel-sub').textContent = n === total ? `All ${total} lands found. The fridge is full of postcards.`
      : n === 0 ? 'An empty album. Fly somewhere new and a postcard turns up.' : `${n}/${total} lands found · ${total - n} still out there`;
    P.querySelector('.album-bar div').style.width = `${(n / total) * 100}%`;
    const todo = [];
    P.querySelector('.album-grid').replaceChildren(...NAMES.map((name, i) => {
      const got = this.has(name), b = document.createElement('button');
      b.type = 'button';
      b.className = `pc-tile${got ? ' got' : ' missing'}`;
      b.dataset.index = i;
      if (!got) {
        b.disabled = true;
        b.setAttribute('aria-label', `Zone ${i + 1}: not found yet`);
        b.innerHTML = '<div class="pc-blank"><b>?</b></div>';
        b.querySelector('.pc-blank').append(Object.assign(document.createElement('span'), { textContent: `Zone ${i + 1}` }));
        return b;
      }
      if (!this.state.seen.includes(name)) b.classList.add('new');
      b.setAttribute('aria-label', `Postcard from ${name}, zone ${i + 1}. Tap to turn it over.`);
      b.addEventListener('click', () => b.classList.toggle('flipped'));
      const inner = document.createElement('div');
      inner.className = 'pc-inner';
      const front = document.createElement('div');
      front.className = 'pc-front';
      const img = document.createElement('img');
      img.alt = ''; img.draggable = false;
      if (this.art.has(name)) img.src = this.art.get(name); else todo.push([i, img]);
      front.append(img);
      const back = document.createElement('div');
      back.className = 'pc-back';
      const note = document.createElement('p');
      note.className = 'pc-note';
      note.textContent = `${ZONES[i].blurb} Wish you were here!`;
      const sign = document.createElement('span');
      sign.className = 'pc-sign';
      sign.textContent = '✈ your pilot';
      const addr = document.createElement('div');
      addr.className = 'pc-addr';
      const at = this.state.got[name];
      addr.append(
        Object.assign(document.createElement('b'), { textContent: name }),
        Object.assign(document.createElement('span'), { textContent: `Zone ${i + 1} of ${total}` }),
        Object.assign(document.createElement('span'), { textContent: at ? `Found ${new Date(at).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })}` : 'Found on an earlier trip' }),
      );
      back.append(note, sign, addr);
      inner.append(front, back);
      b.append(inner);
      return b;
    }));
    // Paint the missing art a few cards a frame, so opening the Album never stalls.
    cancelAnimationFrame(this.painting);
    const step = () => {
      for (let k = 0; k < POSTCARD.PER_FRAME && todo.length; k++) { const [i, img] = todo.shift(); img.src = this.image(i); }
      if (todo.length) this.painting = requestAnimationFrame(step);
    };
    if (todo.length) this.painting = requestAnimationFrame(step);
  }
}

function load() {
  const s = { v: 1, got: {}, seen: [] };
  try {
    const d = JSON.parse(localStorage.getItem(KEY) || 'null');
    if (d && typeof d === 'object') {
      for (const [name, at] of Object.entries(d.got || {})) if (NAMES.includes(name) && Number.isFinite(at) && at >= 0) s.got[name] = Math.min(at, Date.now());
      if (Array.isArray(d.seen)) s.seen = [...new Set(d.seen.filter((n) => NAMES.includes(n)))];
    }
  } catch { /* a broken save starts a fresh album */ }
  return s;
}

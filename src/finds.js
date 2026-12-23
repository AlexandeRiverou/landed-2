// Hidden finds: rare coins and lore notes tucked where only curious pilots look. One waits somewhere off your path
// at a time: skimming the ground in a dip, behind a peak (on its far side, so the mountain hides it), or high in the
// sky. From far off only a faint twinkle gives it away (a mountain in the way hides the twinkle too). Closer in it gets
// warmer and warmer, without giving the spot away from afar (no pillar or column of light): a
// chime pings faster, higher and louder the nearer you get, panned to its side, the twinkle grows, motes of light drift
// up from it, and the HUD notices ("something glints nearby") with a ring on it or a sparkle at the screen edge. Coins pay points, refill boost and patch the hull; lore
// notes (paper planes) pay points and open a short card. Lore and the coin tally are remembered between visits.
import * as THREE from 'three';
import { rand } from './texts.js';
import { flatForward, groundAt } from './objectives.js';
import { world } from './world.js';
import { curveDrop } from './curve.js';

const LORE_KEY = 'landed.lore', COIN_KEY = 'landed.coins';

// Timing and placement. A find appears first `first` s into a flight, then `every` s after the last one was grabbed
// or lost; it waits `ahead` m in front and `side` m off to one side (never on your line), for `life` s.
export const FINDS = {
  first: 30, every: [45, 75], ahead: [340, 540], side: [70, 170], life: 120, lose: 1600, radius: 16,
  low: 6,          // m over the lowest ground of a dip
  tuck: 22,        // m past a peak, on its far side, and…
  tuckUp: 7,       // …this far over the ground there
  sky: [200, 300], // m over you (or the ground, whichever is higher)
  top: 1080,       // never above this (the soft ceiling starts at 1150)
  chime: 220,      // m: within this the chime pings, every 1.2 s far out down to 0.3 s close in, and the twinkle grows
  hint: 260,       // m: within this the HUD says something glints nearby and marks where
  motes: 200,      // m: within this motes of light drift up from it (not with reduced motion)
  lore: 0.4,       // chance a find is a lore note while notes are left to find
  spots: { low: 0.4, peak: 0.35, sky: 0.25 },
};
export const COIN = { points: 120, hull: 20 };   // and boost refilled to full
export const NOTE = { points: 150, minShow: 7, perWord: 0.32 };

// The lore, in two layers. On the surface: a plane came down into a gray world and paints it back as it flies. Underneath,
// note by note, the lands turn out to be a sketchbook a kid kept while growing up: each boss a hard stretch they got
// through, each find (coins, lights, planes, doors) something they learned. Notes come in stages: every stage 1 note is
// found before any stage 2, and so on, so the early ones stay cryptic and the later ones say more. The last one only
// turns up once every other note is found. A note with `chapter` is never hidden out there: clearing that story
// campaign chapter gives it (campaign.js), and it counts like any other note, the last page included.
export const LORE = [
  { id: 'dent', stage: 1, title: 'The First Landing', text: 'A plane came down out of nowhere and touched the grass. Wherever it flew, the gray gave way to green. Nobody here had seen that colour before.' },
  { id: 'paint', stage: 1, title: 'Wet Paint', text: 'The trail behind the plane is not smoke. Touch it and your finger comes away blue.' },
  { id: 'rule', stage: 1, title: 'The Only Rule', text: 'The lands stay bright only while someone flies over them. So someone has to keep flying.' },
  { id: 'meadow', stage: 1, title: 'The Big Field', text: 'The first field was too big and the plane was too small. I flew round the edge for a long time. Then I flew straight across, and it was not so big after all.' },
  { id: 'owl', stage: 1, title: 'The Owl\'s Eyes', text: 'The owl in these woods sees every mistake. I flew past her every day until she started looking the other way. Maybe she got bored. Maybe I got better.' },
  { id: 'snowmen', stage: 1, title: 'Nobody Waves Back', text: 'Up in the peaks, nobody waves back. I kept waving anyway. One morning the snowmen had scarves, and one of them waved.' },
  { id: 'faster', stage: 1, title: 'The Faster One', text: 'There is always one pilot who flies faster and laughs louder. I raced him every day and lost every day. Then I stopped racing and just flew. He followed me.' },
  { id: 'lights', stage: 1, title: 'Little Lights', text: 'Little lights fall from the sky when I try again. Nobody hands them out. They come when trying wins over sulking.' },
  { id: 'coins', stage: 1, title: 'Where Coins Hide', text: 'The best coins are tucked where nobody looks: behind a hill, under a ledge, way up high. I only find them when I slow down.' },
  { id: 'garden', stage: 1, title: 'The Giant\'s Garden', text: 'Everything in the garden is bigger than me. The flowers, the watering can, the steps. I keep coming back to see if I have grown. A little, I think.' },
  { id: 'ch-woods', stage: 1, chapter: 'woods', title: 'Outside The Lines', text: 'The colour kept spilling past the edges of the woods. Something with big round eyes watched from the branches and said nothing. Next morning the edges were neater, and the leaves were orange anyway.' },
  { id: 'ch-peaks', stage: 1, chapter: 'peaks', title: 'Two Sets Of Tracks', text: 'The peaks were the quietest part of the sky. One ray of light glided there all alone. Then a second set of tracks showed up in the snow, right beside the first.' },
  { id: 'ch-volcano', stage: 1, chapter: 'volcano', title: 'Under The Crust', text: 'The mountain only rumbles when something is not fair. Fly high enough and you can watch it boil without getting burned.' },
  { id: 'lava', stage: 2, title: 'Hot Lava', text: 'The lava runs hottest after I lose. Today I lost, and I clapped for the winner anyway. Down in the volcano, something went quiet.' },
  { id: 'move', stage: 2, title: 'A New Sky', text: 'We moved, so I drew a new sky. The clouds here do not know me yet. I am learning their names one storm at a time.' },
  { id: 'planes', stage: 2, title: 'New Wings', text: 'Every time I learn something new, a little light shows up in the sky. Yesterday it was a whole new plane.' },
  { id: 'mushrooms', stage: 2, title: 'The Quiet Ones', text: 'In the mushroom forest, the quiet ones glow the brightest. I did not talk much that year. I glowed a little anyway.' },
  { id: 'gray', stage: 2, title: 'Gray Pages', text: 'Some lands I left gray. Not because I forgot. I will colour them when I am ready.' },
  { id: 'candy', stage: 2, title: 'The Sick Week', text: 'I drew a whole kingdom out of sweets the week I had a cold and stayed in bed. It is silly. I still like it best.' },
  { id: 'doors', stage: 2, title: 'Small Doors', text: 'Some doors only open after a hard day is done. I drew them small, so you have to look for them.' },
  { id: 'neon', stage: 2, title: 'Everybody\'s Songs', text: 'The loud one plays the songs everyone else already knows. I learned them on my own, slowly. Now the grid lights up when I fly through.' },
  { id: 'buddy', stage: 2, title: 'Picked Last', text: 'The little plane beside you showed up the year I met my best friend. We were both picked last that day. Nobody gets picked last up here.' },
  { id: 'hangar', stage: 2, title: 'The Shelf', text: 'The hangar fills up the way my shelf does: one new thing at a time, each one earned. I keep the old planes too. They got me here.' },
  { id: 'caves', stage: 2, title: 'Wrong Turns', text: 'Down in the caves, every wrong turn sparkles. I got lost so many times I started drawing the sparkles on purpose.' },
  { id: 'ch-islands', stage: 2, chapter: 'islands', title: 'Low Tide', text: 'The islands only show their sandbars at low tide. I used to sit on the shore and wait for them, cross and bored. Now I bring a book. The sea comes and goes, and so do I.' },
  { id: 'ch-neon', stage: 2, chapter: 'neon', title: 'The Loud Room', text: 'The Grid was so loud I stood at the edge all night. Then my song came on and I danced anyway, badly. Nobody laughed. Two others joined in.' },
  { id: 'ch-sky', stage: 2, chapter: 'sky', title: 'The Sulk Cloud', text: 'When I sulk I go gray and puffy like the clouds up here, and say I like it that way. Somebody always sits and waits it out with me. By dinner the cloud has blown away.' },
  { id: 'moon', stage: 3, title: 'The Team', text: 'I did not make the team the first year. So I drew the walrus in charge and put him far away, on the dark side of the moon. The next year I made it. I left him there anyway. He looks happy.' },
  { id: 'island', stage: 3, title: 'Grandma\'s Island', text: 'I drew Grandma\'s island the summer she taught me to swim. In here she guards it fiercely. Back then she just held my hands until I let go.' },
  { id: 'space', stage: 3, title: 'Far Away', text: 'When I started drawing space, I was old enough to know how far away it is. I drew it anyway. Far is not the same as never.' },
  { id: 'map', stage: 3, title: 'No Map', text: 'There was never a map, because I never knew where the next page would go. I still do not. That is the fun part.' },
  { id: 'box', stage: 3, title: 'The Box', text: 'Found my old sketchbook in a box today. The owl, the snowmen, the lava lady. I used to think they were monsters. They were just the hard parts, drawn big.' },
  { id: 'mom', stage: 3, title: 'Under The Bed', text: 'Mom found the sketchbook under my bed and turned every page. She stopped at the frowning planet and did not ask. She just said the colours were getting better.' },
  { id: 'frown', stage: 3, title: 'The Frowning Planet', text: 'I drew the frowning planet the year I was angry at everything. I never wrote down who it was. Tonight I erased the frown and drew a small smile. It fits better now.' },
  { id: 'school', stage: 3, title: 'Last Day Of School', text: 'Last day of school. I flipped through every page from the start. The early ones are messy. I would not fix a single line.' },
  { id: 'ch-moon', stage: 3, chapter: 'moon', title: 'Laps', text: 'All summer I practised on the empty court after dinner, round and round, like the Moon. Nobody watched but the Moon, and it never tells anyone how many shots I missed.' },
  { id: 'ch-globe', stage: 3, chapter: 'globe', title: 'Open Hand', text: 'For a long time I kept my fist closed around something hot. I could not even remember what it was any more. Tonight I opened my hand. Nothing fell out. It just felt lighter, like a balloon string slipping through my fingers, and the sky got a little brighter.' },
  { id: 'lastpage', stage: 3, title: 'The Last Page', text: 'You found every page. I had forgotten this old sketchbook. Tonight I turned the pages one by one, and wherever I looked, the colour came back to me. Remembering was like flying a little plane through my own faraway memories. Thank you for flying through.', last: true },
];

const _v = new THREE.Vector3(), _w = new THREE.Vector3(), _c = new THREE.Vector3();
const clamp01 = (x) => Math.min(1, Math.max(0, x));

export class Finds {
  constructor(G) {
    this.G = G;
    this.off = false;        // tests: no surprise finds while other systems are being measured
    this.find = null;        // { kind: 'coin' | 'note', spot, note, mesh, glint, pos, life, t, ping }
    this.timer = FINDS.first;
    this.runCoins = 0;
    this.runNotes = 0;
    this.hinted = false;
    this.lore = loadLore();
    this.coins = loadCoins();
    this.build();
    this.buildCard();
    this.buildPip();
    this.refreshTitle();
  }

  // ---------- public API (also G.finds in the console and the developer menu) ----------

  loreLeft() { return LORE.filter((n) => !this.lore.has(n.id)); }

  // Put a find in the world now: kind 'coin' or 'note', at pos, or (no pos) in a hidden spot ahead.
  drop(kind = 'coin', pos = null, spot = null) {
    this.clear();
    const note = kind === 'note' ? this.nextNote() : null;
    if (kind === 'note' && !note) kind = 'coin';
    if (!pos) ({ pos, spot } = this.hidingSpot(spot));
    else spot = spot || 'here';
    const mesh = kind === 'note' ? this.noteMesh : this.coinMesh;
    mesh.position.copy(pos);
    mesh.visible = true;
    this.glint.material.color.set(kind === 'note' ? '#dff4ff' : '#fff0a0');
    this.glint.position.copy(pos);
    this.glint.visible = true;
    // Not 'note': that's the HUD message bubble's class (.note), and it boxed the marker in a gray rectangle.
    this.pip.classList.toggle('lore', kind === 'note');
    this.pipDist = -1;
    this.G.scene.add(mesh, this.glint);
    this.find = { kind, spot, note, mesh, pos: mesh.position, base: pos.y, life: FINDS.life, t: Math.random() * 6, ping: 0, mote: 0, near: false };
    if (!this.hinted) {
      this.hinted = true;
      this.G.ui.notify('✨ Something glints out there. Hidden treasures hide low over the ground, behind peaks and up high.', 'info', 5, 1);
    }
    return this.find;
  }

  clear() {
    if (!this.find) return;
    this.G.scene.remove(this.find.mesh, this.glint);
    this.pip.style.display = 'none';
    this.find = null;
  }

  // A fresh run after a Game Over: nothing waiting out there, the clock starts over. Lore and coins found stay found.
  resetRun() {
    this.clear();
    this.timer = FINDS.first;
    this.runCoins = 0;
    this.runNotes = 0;
  }

  // Hangar coins earned another way (portals.js: a clean clear of the Prism Vault): counted and remembered like a find.
  earn(n = 1) {
    this.runCoins += n;
    this.coins += n;
    saveCoins(this.coins);
    this.refreshTitle();
    if (this.G.player && !this.G.player.dead) this.G.rewards?.coin(null, n, this.runCoins);
  }

  // Forget lore read and coins counted (developer menu, tests).
  reset() {
    this.lore.clear();
    this.coins = 0;
    try { localStorage.removeItem(LORE_KEY); localStorage.removeItem(COIN_KEY); } catch { /* storage unavailable */ }
    this.refreshTitle();
  }

  // ---------- placement ----------

  nextNote() {
    const left = this.loreLeft();
    if (!left.length) return null;
    if (left.length === 1 && left[0].last) return left[0]; // the last page, once every other note is read
    const open = left.filter((n) => !n.last && !n.chapter); // a chapter's note comes from its clear, not out here
    if (!open.length) return null;
    const stage = Math.min(...open.map((n) => n.stage || 1)); // the earliest stage with notes still to find
    const pool = open.filter((n) => (n.stage || 1) === stage);
    return pool[Math.floor(Math.random() * pool.length)];
  }

  // A story campaign chapter cleared (campaign.js): its lore note is read and kept, and its card shows. False if the
  // chapter has no note.
  giveChapter(id) {
    const note = LORE.find((n) => n.chapter === id);
    if (!note) return false;
    this.lore.add(note.id);
    saveLore(this.lore);
    this.showNote(note);
    this.refreshTitle();
    return true;
  }

  // Somewhere ahead and off to one side, then tucked low, behind a peak or up high.
  hidingSpot(force = null) {
    const G = this.G, p = G.player;
    const f = flatForward(G), side = _w.set(-f.z, 0, f.x).multiplyScalar(Math.random() < 0.5 ? -1 : 1);
    const base = p.pos.clone().addScaledVector(f, rand(...FINDS.ahead)).addScaledVector(side, rand(...FINDS.side));
    const ground = (x, z) => groundAt(G, x, z, p.pos.y);
    let spot = FINDS.spots[force] ? force : pickWeighted(FINDS.spots);
    if (world.floor < -200) spot = 'sky'; // islands over a far-off floor: no ground worth hugging
    const pos = base.clone();
    if (spot === 'low') {
      // The lowest of a few points around: a dip, a valley floor, a canyon.
      let best = ground(base.x, base.z);
      for (let k = 0; k < 6; k++) {
        const a = (k / 6) * Math.PI * 2, x = base.x + Math.cos(a) * 70, z = base.z + Math.sin(a) * 70, g = ground(x, z);
        if (g < best) { best = g; pos.set(x, 0, z); }
      }
      pos.y = best + FINDS.low;
    } else if (spot === 'peak') {
      // The highest of a ring of points, then a little past it, away from you: the peak hides it until you go round.
      let best = -Infinity, px = base.x, pz = base.z;
      for (let k = 0; k < 10; k++) {
        const a = (k / 10) * Math.PI * 2, r = k % 2 ? 180 : 90;
        const x = base.x + Math.cos(a) * r, z = base.z + Math.sin(a) * r, g = ground(x, z);
        if (g > best) { best = g; px = x; pz = z; }
      }
      _v.set(px - p.pos.x, 0, pz - p.pos.z).normalize();
      pos.set(px + _v.x * FINDS.tuck, 0, pz + _v.z * FINDS.tuck);
      pos.y = ground(pos.x, pos.z) + FINDS.tuckUp;
    } else {
      pos.y = Math.min(FINDS.top, Math.max(p.pos.y, ground(base.x, base.z)) + rand(...FINDS.sky));
      if (world.floor < -200) pos.y = Math.min(FINDS.top, p.pos.y + rand(-40, 120));
    }
    // Under a roof (caverns, the reef's surface, a tunnel): keep it in the air between floor and roof.
    const g = ground(pos.x, pos.z), roof = G.terrain.ceilingHeight(pos.x, pos.z, pos.y);
    pos.y = Math.max(pos.y, g + 5);
    if (pos.y > roof - 12) pos.y = roof - g < 30 ? (g + roof) / 2 : roof - 12;
    return { pos, spot };
  }

  // ---------- per frame ----------

  update(dt) {
    const G = this.G, p = G.player;
    if (!this.find) {
      if (this.off || p.dead) return;
      this.timer -= dt;
      if (this.timer <= 0) {
        this.timer = rand(...FINDS.every);
        this.drop(this.loreLeft().length && Math.random() < FINDS.lore ? 'note' : 'coin');
      }
      return;
    }
    const k = this.find;
    k.life -= dt;
    k.t += dt;
    // Coins spin; paper planes circle lazily on the spot.
    if (k.kind === 'coin') k.mesh.rotation.y += dt * 2.6;
    else { k.mesh.rotation.y = -k.t * 1.1; k.mesh.rotation.z = Math.sin(k.t * 2) * 0.25; }
    k.pos.y = k.base + Math.sin(k.t * 1.8) * 1.2;
    // The twinkle: dim most of the time, a bright flash about every 1.6 s. A mountain in front hides it.
    const flash = Math.max(0, Math.sin(k.t * 3.9)) ** 12;
    this.glint.position.copy(k.pos);
    const d = k.pos.distanceTo(p.pos), close = clamp01(1 - d / FINDS.chime), still = G.comfort?.reducedMotion;
    // Within 220 m the twinkle grows (about 2.5x its far-off size right next to it) and never quite dims.
    this.glint.material.opacity = Math.max(0.35 + 0.65 * flash, 0.4 + 0.5 * close);
    this.glint.material.rotation = still ? 0 : k.t * 0.6;
    this.glint.scale.setScalar(0.028 + 0.03 * flash + 0.045 * close);

    if (!p.dead && d < FINDS.radius * G.progress.pickupMul * Math.max(1, p.sizeScale)) { this.collect(); return; }
    // Motes of light drifting up from it.
    if (!p.dead && !still && d < FINDS.motes) {
      k.mote -= dt;
      if (k.mote <= 0) {
        k.mote = 0.22;
        _c.set(k.pos.x + rand(-4, 4), k.pos.y + rand(-2, 2), k.pos.z + rand(-4, 4));
        G.fx.emit(_c, 2, { colors: k.kind === 'note' ? ['#dff4ff', '#ffffff'] : ['#ffe27a', '#fff6c0'], speed: 4, life: 1.6, size: 3.5, up: 8, drag: 0.6 });
      }
    }
    // The HUD notices: one line the first time you come near, then a ring on it (or a sparkle at the screen edge
    // pointing its way) that firms up as you close in.
    if (!p.dead && d < FINDS.hint) {
      if (!k.near) { k.near = true; G.ui.notify(`✨ Something glints nearby, ${this.whereIs(k.pos)}.`, 'info', 3.5, 1); }
      this.updatePip(k.pos, d);
    } else this.pip.style.display = 'none';
    // Warmer, warmer: a chime that speeds up and rises as you close in, on the side it's on.
    if (!p.dead && d < FINDS.chime) {
      k.ping -= dt;
      if (k.ping <= 0) {
        const c = d / FINDS.chime;
        k.ping = 0.3 + 0.9 * c;
        const pan = THREE.MathUtils.clamp(_v.subVectors(k.pos, p.pos).normalize().dot(p.right), -1, 1) * 0.8;
        G.audio.ping(pan, 1.5 - 0.6 * c, 0.07 + 0.11 * (1 - c));
      }
    }
    if (k.life <= 0 || d > FINDS.lose) { this.clear(); }
  }

  // Which way it is, in words, from the plane's point of view.
  whereIs(pos) {
    const p = this.G.player, rel = _v.subVectors(pos, p.pos);
    const fwd = rel.dot(p.forward), right = rel.dot(p.right), up = rel.y;
    if (fwd < -Math.abs(right)) return 'behind you';
    if (up > 60 && up > Math.abs(right)) return 'high above';
    if (up < -60 && -up > Math.abs(right)) return 'down low';
    if (Math.abs(right) > fwd * 0.5) return right > 0 ? 'off to your right' : 'off to your left';
    return 'just ahead';
  }

  // A ring on the find when it's on screen, a pulsing sparkle at the screen edge when it isn't.
  updatePip(pos, d) {
    const cam = this.G.camera, el = this.pip, w = innerWidth, h = innerHeight;
    const t = _c.copy(pos);
    t.y -= curveDrop(t.x, t.z, cam.position); // on a tiny planet, mark where it's drawn
    _v.copy(t).applyMatrix4(cam.matrixWorldInverse);
    const behind = _v.z > 0, camX = _v.x, camY = _v.y;
    _v.copy(t).project(cam);
    const on = !behind && Math.abs(_v.x) < 0.94 && Math.abs(_v.y) < 0.9;
    el.style.display = 'block';
    el.style.opacity = (0.35 + 0.65 * clamp01(1 - d / FINDS.hint)).toFixed(2);
    el.classList.toggle('edge', !on);
    el.classList.toggle('still', !!this.G.comfort?.reducedMotion);
    if (on) {
      el.style.left = `${((_v.x + 1) / 2) * w}px`;
      el.style.top = `${((1 - _v.y) / 2) * h}px`;
    } else {
      const ang = Math.atan2(camY, camX);
      el.style.left = `${w / 2 + Math.cos(ang) * (w / 2 - 40)}px`;
      el.style.top = `${h / 2 - Math.sin(ang) * (h / 2 - 50)}px`;
      el.style.setProperty('--ang', `${(-ang).toFixed(3)}rad`); // the lore chevron points at it
    }
    // Lore: the brackets draw in from wide to snug as you close in, and the tag counts the distance down in 10 m steps
    // (it fades out in the last 40 m, so the note itself is all you see as you pick it up).
    if (this.find?.kind === 'note') {
      el.style.setProperty('--s', `${Math.round(40 + 30 * clamp01(d / FINDS.hint))}px`);
      const m = Math.max(10, Math.round(d / 10) * 10);
      if (m !== this.pipDist) { this.pipDist = m; this.pipTag.textContent = `📜 ${m} m`; }
      el.classList.toggle('close', d < 40);
    }
  }

  collect() {
    const G = this.G, p = G.player, k = this.find;
    const at = k.pos.clone();
    this.clear();
    if (k.kind === 'coin') {
      this.runCoins++;
      this.coins++;
      saveCoins(this.coins);
      G.score += COIN.points;
      p.boost = 1;
      p.health = Math.min(p.maxHealth, p.health + COIN.hull);
      G.fx.emit(at, 70, { colors: ['#ffd23a', '#fff3a0', '#ffffff'], speed: 45, life: 1.1, size: 5, up: 15 });
      G.fx.popText(at, `🪙 Hidden coin! +${COIN.points}`);
      G.rewards?.coin(at, 1, this.runCoins); // the ka-ching, the ring and the coin flying into the tally (pickupfx.js)
      const where = { low: 'Ground skimmer!', peak: 'Peak peeker!', sky: 'Cloud diver!' }[k.spot] || 'Sharp eyes!';
      G.ui.notify(`🪙 ${where} Boost refilled, +${COIN.hull} hull. ${this.runCoins > 1 ? `${this.runCoins} coins this flight.` : ''}`.trim(), 'good', 3.5, 1);
    } else {
      this.runNotes++;
      this.lore.add(k.note.id);
      saveLore(this.lore);
      G.score += NOTE.points;
      G.fx.emit(at, 60, { colors: ['#fff8e0', '#dff4ff', '#ffffff'], speed: 35, life: 1.4, size: 5, up: 10 });
      G.fx.popText(at, `📜 Lore note! +${NOTE.points}`);
      this.showNote(k.note);
      G.rewards?.note(at, this.card); // a paper rustle, a warm chord, the card unfolding (pickupfx.js)
    }
    this.refreshTitle();
  }

  // ---------- meshes ----------

  build() {
    // A gold coin with a rim, and a folded paper plane: one of each, reused (only one find is out at a time).
    const coin = new THREE.Group();
    const gold = new THREE.MeshLambertMaterial({ color: '#ffcf3a', emissive: '#b07a00', emissiveIntensity: 0.55, flatShading: true });
    const face = new THREE.Mesh(new THREE.CylinderGeometry(3.2, 3.2, 0.9, 20), gold);
    face.rotation.x = Math.PI / 2;
    const rim = new THREE.Mesh(new THREE.TorusGeometry(3.2, 0.35, 6, 24), new THREE.MeshLambertMaterial({ color: '#e0a020', emissive: '#7a5000', emissiveIntensity: 0.5 }));
    const star = new THREE.Mesh(new THREE.OctahedronGeometry(1.2, 0), new THREE.MeshBasicMaterial({ color: '#fff6c0' }));
    star.scale.set(1, 1, 0.9);
    coin.add(face, rim, star);
    coin.scale.setScalar(1.3);
    this.coinMesh = coin;

    const paper = new THREE.MeshLambertMaterial({ color: '#fffaf0', emissive: '#806a40', emissiveIntensity: 0.35, side: THREE.DoubleSide, flatShading: true });
    const plane = new THREE.Group();
    const g = new THREE.BufferGeometry();
    // Nose at +z; two wings folded up from a centre keel.
    g.setAttribute('position', new THREE.Float32BufferAttribute([
      0, 0, 4, -3.2, 0.9, -3, 0, -0.6, -3,
      0, 0, 4, 0, -0.6, -3, 3.2, 0.9, -3,
    ], 3));
    g.computeVertexNormals();
    const body = new THREE.Mesh(g, paper);
    body.position.x = 9; // circles a small loop around its spot
    const seal = new THREE.Mesh(new THREE.SphereGeometry(0.55, 8, 6), new THREE.MeshBasicMaterial({ color: '#d8343a' }));
    seal.position.set(9, 0.2, -1.6);
    plane.add(body, seal);
    plane.scale.setScalar(1.4);
    this.noteMesh = plane;

    // The twinkle: a four-point star that keeps its size on screen, so you can spot it from far off.
    const c = document.createElement('canvas');
    c.width = c.height = 64;
    const x = c.getContext('2d');
    const grad = x.createRadialGradient(32, 32, 0, 32, 32, 32);
    grad.addColorStop(0, 'rgba(255,255,255,1)');
    grad.addColorStop(0.25, 'rgba(255,255,255,0.5)');
    grad.addColorStop(1, 'rgba(255,255,255,0)');
    x.fillStyle = grad;
    x.beginPath();
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2, r = i % 2 ? 7 : 32;
      x.lineTo(32 + Math.cos(a) * r, 32 + Math.sin(a) * r);
    }
    x.fill();
    this.glint = new THREE.Sprite(new THREE.SpriteMaterial({
      map: new THREE.CanvasTexture(c), transparent: true, depthWrite: false, sizeAttenuation: false, blending: THREE.AdditiveBlending,
    }));
    this.glint.scale.setScalar(0.03);
  }

  buildPip() {
    // Coins: a dashed ring on it, a sparkle at the screen edge. Lore notes: four soft parchment corner brackets that
    // frame the paper plane (the middle stays clear) with a small "📜 120 m" tag under them, and at the screen edge a
    // little scroll with a chevron pointing its way. No box, no background: it sits over the sky, not in front of it.
    const pip = document.createElement('div');
    pip.id = 'find-pip';
    const ring = document.createElement('div');
    ring.className = 'ring';
    const frame = document.createElement('div');
    frame.className = 'frame';
    for (const c of ['tl', 'tr', 'bl', 'br']) { const k = document.createElement('i'); k.className = c; frame.append(k); }
    const spark = document.createElement('div');
    spark.className = 'spark';
    spark.textContent = '✨';
    const arrow = document.createElement('div');
    arrow.className = 'arrow';
    const scroll = document.createElement('span');
    scroll.textContent = '📜';
    const chev = document.createElement('i');
    arrow.append(chev, scroll);
    this.pipTag = document.createElement('div');
    this.pipTag.className = 'tag';
    pip.append(ring, frame, spark, arrow, this.pipTag);
    (document.getElementById('ui') || document.body).append(pip); // under the pause and game over overlays
    this.pip = pip;
    this.pipDist = -1;
  }

  // ---------- the lore card (no pause: tap or click it to put it away, or it folds away by itself) ----------

  buildCard() {
    const card = document.createElement('div');
    card.id = 'lore-card';
    card.setAttribute('role', 'status');
    this.cardCount = document.createElement('div');
    this.cardCount.className = 'lore-count';
    this.cardTitle = document.createElement('b');
    this.cardText = document.createElement('p');
    const hint = document.createElement('div');
    hint.className = 'lore-hint';
    hint.textContent = 'Kept on your Lore shelf · tap to fold away';
    card.append(this.cardCount, this.cardTitle, this.cardText, hint);
    card.addEventListener('click', () => this.hideNote());
    document.body.append(card);
    this.card = card;
    this.cardTimer = null;
  }

  showNote(note) {
    this.cardCount.textContent = `📜 Lore ${this.lore.size}/${LORE.length}`;
    this.cardTitle.textContent = note.title;
    if (this.G.rewards) this.G.rewards.ink(this.cardText, note.text); // the words write themselves in
    else this.cardText.textContent = note.text;
    this.card.classList.add('show');
    clearTimeout(this.cardTimer);
    const secs = Math.max(NOTE.minShow, note.text.split(/\s+/).length * NOTE.perWord);
    this.cardTimer = setTimeout(() => this.hideNote(), secs * 1000);
    this.shown = note.id;
  }

  hideNote() {
    clearTimeout(this.cardTimer);
    this.card.classList.remove('show');
  }

  // "📜 Lore n/N · 🪙 k hidden coins" on the title card, or a nudge before the first find.
  refreshTitle() {
    const el = document.getElementById('finds-count');
    if (!el) return;
    const n = this.lore.size;
    el.textContent = n || this.coins
      ? `📜 Lore ${n}/${LORE.length} · 🪙 ${this.coins} hidden coin${this.coins === 1 ? '' : 's'} found${n === LORE.length ? ' · every note read!' : ''}`
      : '✨ Hidden coins and lore notes glint out there. Look low, look behind peaks, look up.';
  }
}

function pickWeighted(w) {
  let r = Math.random() * Object.values(w).reduce((a, b) => a + b, 0);
  for (const k in w) { r -= w[k]; if (r <= 0) return k; }
  return Object.keys(w)[0];
}

function loadLore() {
  try {
    const ids = JSON.parse(localStorage.getItem(LORE_KEY) || '[]');
    return new Set(Array.isArray(ids) ? ids.filter((id) => LORE.some((n) => n.id === id)) : []);
  } catch { return new Set(); }
}
function saveLore(set) { try { localStorage.setItem(LORE_KEY, JSON.stringify([...set])); } catch { /* storage unavailable */ } }
function loadCoins() {
  try { const n = Number(localStorage.getItem(COIN_KEY)); return Number.isFinite(n) && n > 0 ? Math.floor(n) : 0; } catch { return 0; }
}
function saveCoins(n) { try { localStorage.setItem(COIN_KEY, String(n)); } catch { /* storage unavailable */ } }

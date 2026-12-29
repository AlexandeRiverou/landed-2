// Flight School: a skippable one-minute lesson on a player's very first flight (D16). Three hoops in a gentle line,
// a practice target that floats in front of you with a big SHOOT! sign (three hits), then three stunts called out one
// at a time in the middle of the screen (roll left, roll right, loop up), then the normal objectives take over. It is an objective like the others
// (objectives.js startLesson / endLesson), so the HUD marker, arrow and objective panel point the way, but `calm`
// keeps enemies, power-ups and the persuasion engine out of it. Finished or skipped, it is saved as seen in this
// browser (localStorage `landed.lesson`) and never comes back on its own; a run that ends mid-lesson offers it again
// on the next run. The developer menu can replay it. Skip: Enter (after the first 1.5 s, so the key that started the
// flight can't skip it unseen), B on a pad, or the card's button.
import * as THREE from 'three';
import { makeRing, setRingColor, makeLessonTarget, disposeTree } from './models.js';
import { objective, crossRing, spinRing, anim, faceFlat, inFront, flatForward, clearance, underRoof } from './objectives.js';

export const LESSON = {
  key: 'landed.lesson',
  hoops: [230, 400, 570],  // metres ahead of the plane, in a line
  sway: [0, 28, -28],      // metres left/right of that line, so each one asks for a small turn
  lift: [0, 10, 18],       // metres above the first one: a gentle climb
  radius: 22,              // a regular hoop is 17: easy to thread
  help: 16,                // seconds on one hoop or the target before it comes closer (again every 16 s);
                           // on each stunt, a slower hint, and after a second wait the lesson lets you off that one
  skipLock: 1.5,           // seconds before Enter can skip it
  targetAt: 120,           // metres ahead: the target floats there, in front of you, as you fly
  targetSway: 9,           // metres it drifts side to side, so you aim a little
  targetHits: 3,           // hits to finish it
  stunts: ['left', 'right', 'up'], // in this order, one at a time
  reward: 100,
};
const GOLD = '#ffc23a', LATER = '#4dd6ff';

export function lessonSeen() { try { return !!localStorage.getItem(LESSON.key); } catch { return true; } } // no storage: no lesson
export function markLessonSeen() { try { localStorage.setItem(LESSON.key, '1'); } catch { /* storage unavailable */ } }

// Which controls to name: a pad used in the last 30 s, a touch screen, or the keyboard (as photomode.js does).
function device(G) {
  const pad = G.input.pad;
  return pad && performance.now() - pad.usedAt < 30000 ? 'pad' : document.body.classList.contains('touch') ? 'touch' : 'keys';
}
const BEATS = [
  { say: 'Three hoops, dead ahead. Fly THROUGH them. Around does not count.',
    keys: { keys: 'Steer with the arrow keys or WASD · Shift boosts', touch: 'Drag anywhere to steer · BOOST goes faster', pad: 'Left stick steers · LT boosts' } },
  { say: 'A target is floating in front of you. SHOOT it! Three hits.',
    keys: { keys: 'Point your nose at it · hold Space or click to shoot', touch: 'Point your nose at it · hold FIRE', pad: 'Point your nose at it · hold RT to shoot' } },
  { say: 'Stunt time: roll LEFT, roll RIGHT, then loop UP. Nothing can hit you mid-roll.',
    keys: null }, // the keys come from STUNTS, for the stunt you're on
];
// The stunts of the last beat: the big call in the middle of the screen, the controls, and a slower hint if stuck.
const STUNTS = {
  left: { cue: 'ROLL LEFT', arrow: '←', progress: 'Roll left',
    keys: { keys: 'Double-tap ← or A (two quick taps)', touch: 'Flick left twice, quickly', pad: 'Push the right stick left' },
    help: { keys: 'Tap ← twice, FAST, like knocking on a door. Then let go.', touch: 'Two short, fast flicks to the left. Not a slow drag.', pad: 'Just push the right stick left and let go.' } },
  right: { cue: 'ROLL RIGHT', arrow: '→', progress: 'Roll right',
    keys: { keys: 'Double-tap → or D (two quick taps)', touch: 'Flick right twice, quickly', pad: 'Push the right stick right' },
    help: { keys: 'Tap → twice, FAST. Then let go.', touch: 'Two short, fast flicks to the right.', pad: 'Just push the right stick right and let go.' } },
  up: { cue: 'LOOP UP', arrow: '↑', progress: 'Loop up',
    keys: { keys: 'Double-tap ↑ or W: half a loop, back the way you came', touch: 'Flick up twice, quickly: half a loop', pad: 'Push the right stick up: half a loop' },
    help: { keys: 'Tap ↑ twice, FAST. Then let go.', touch: 'Two short, fast flicks upward.', pad: 'Just push the right stick up and let go.' } },
};
// Which way a stunt went, from the player's maneuver (player.js MANEUVERS): a roll slides left or right; the
// Immelmann goes up, the Split-S down.
const stuntDir = (m) => (m.slide < 0 ? 'left' : m.slide > 0 ? 'right' : m.name === 'Immelmann' ? 'up' : 'down');
const SKIP = { keys: 'Skip · Enter', touch: 'Skip lesson', pad: 'Skip · B' };

export function mkLesson(G) {
  const el = {
    card: document.getElementById('lesson'), say: document.getElementById('lesson-say'),
    keys: document.getElementById('lesson-keys'), skip: document.getElementById('lesson-skip'),
    pips: [...document.querySelectorAll('#lesson .lesson-pips i')],
    cue: document.getElementById('lesson-cue'), cueText: document.getElementById('lesson-cue-text'), cueArrow: document.getElementById('lesson-cue-arrow'),
  };
  const p = G.player, f = flatForward(G), side = new THREE.Vector3(-f.z, 0, f.x);
  // The hoops: built once, in a line from where the plane is. The next one is gold, the later ones blue.
  const base = Math.max(p.pos.y, clearance(G, p.pos.x + f.x * 230, p.pos.z + f.z * 230) + 45);
  const rings = LESSON.hoops.map((d, k) => {
    const r = makeRing(LESSON.radius, k ? LATER : GOLD);
    const x = p.pos.x + f.x * d + side.x * LESSON.sway[k], z = p.pos.z + f.z * d + side.z * LESSON.sway[k];
    r.position.set(x, underRoof(G, x, z, Math.max(base + LESSON.lift[k], clearance(G, x, z) + 35)), z);
    faceFlat(r, p.pos);
    G.scene.add(r);
    return r;
  });
  let beat = 0, hoop = 0, beatT = 0, board = null, tScale = 1, hits = 0, shown = '';
  let stunt = 0, flying = null, stuntHelps = 0, hinted = false; // stunt: index into LESSON.stunts; flying: the stunt playing out
  const stuntDone = new Set();

  const showCue = (dir) => { // the big call in the middle: pops in again for each new stunt
    if (!el.cue) return;
    if (!dir) { el.cue.classList.add('hidden'); return; }
    el.cueText.textContent = STUNTS[dir].cue;
    el.cueArrow.textContent = STUNTS[dir].arrow;
    el.cue.className = `dir-${dir}`;
    void el.cue.offsetWidth;
    el.cue.classList.add('pop');
  };
  const show = () => { // the card: pips, the line for this beat and the controls for this device
    const dev = device(G), dir = LESSON.stunts[stunt], text = `${beat}|${dev}|${stunt}|${hinted}`;
    if (text === shown) return;
    const sameBeat = shown.split('|')[0] === String(beat);
    shown = text;
    el.say.textContent = BEATS[beat].say;
    el.keys.textContent = beat === 2 ? STUNTS[dir][hinted ? 'help' : 'keys'][dev] : BEATS[beat].keys[dev];
    el.skip.textContent = SKIP[dev];
    el.pips.forEach((pip, k) => { pip.classList.toggle('done', k < beat); pip.classList.toggle('now', k === beat); });
    if (sameBeat) return; // a new stunt or device: just the words change, the card stays put
    el.card.classList.remove('hidden', 'next');
    void el.card.offsetWidth;
    el.card.classList.add('next');
  };
  const nextBeat = () => {
    beat++; beatT = 0; G.audio.success();
    if (beat === 1) spawnTarget();
    if (beat === 2) showCue(LESSON.stunts[0]);
    if (beat < BEATS.length) show();
  };
  // Where the target floats: ahead of you on your heading, at your height, drifting gently side to side.
  const targetSpot = (t, d = LESSON.targetAt) => {
    const v = inFront(G, d, 25), f2 = flatForward(G);
    const s = Math.sin(t * 0.7) * LESSON.targetSway;
    v.x += -f2.z * s; v.z += f2.x * s;
    v.y += 4 + Math.sin(t * 1.3) * 2;
    return v;
  };
  const spawnTarget = () => { // the practice target (the objective's own target() is where the HUD points)
    board = makeLessonTarget();
    board.position.copy(targetSpot(0));
    board.scale.setScalar(0.01);
    board.userData.tscale = 1;
    G.scene.add(board);
  };
  const _seg = new THREE.Line3(), _cp = new THREE.Vector3(), _tp = new THREE.Vector3();

  const obj = objective({
    type: 'lesson', lesson: true, calm: true, reward: LESSON.reward, par: Infinity, noun: 'the lesson',
    title: 'Flight School', desc: 'A one-minute lesson. Then the sky is all yours.',
    rings,
    target() { return beat === 0 ? rings[hoop].position : beat === 1 ? board?.position || null : null; },
    onUpdate(dt, G) {
      beatT += dt;
      show();
      for (const r of rings) if (r.visible) { spinRing(r, dt, this.t); anim(r, dt); }
      if (beat === 0) {
        this.progress = `Hoop ${hoop + 1} / 3`;
        const r = rings[hoop];
        if (p.pos.distanceTo(r.position) > 120) faceFlat(r, p.pos, dt);
        if (beatT > LESSON.help) { beatT = 0; r.userData.tpos = inFront(G, 170); G.ui.notify('The hoop is coming to you. Hoops are friendly like that.', 'info', 3, 0); }
        if (crossRing(r, p.prevPos, p.pos, LESSON.radius * (r.scale.x || 1)) === 'hit') {
          G.fx.sparkle(r.position); G.audio.ding(1 + hoop * 0.15);
          r.visible = false;
          hoop++; beatT = 0;
          if (hoop < rings.length) setRingColor(rings[hoop], GOLD);
          else nextBeat();
        }
      } else if (beat === 1) {
        this.progress = `🎯 Target hits ${hits} / ${LESSON.targetHits}`;
        const u = board.userData;
        // It floats in front of you as you fly: always the same distance ahead, easing after your turns.
        if (beatT > LESSON.help) { beatT = 0; tScale = Math.min(2.2, tScale + 0.6); u.tscale = tScale; G.ui.notify('Bigger board, closer board. Hold the trigger and point.', 'info', 3, 0); }
        board.position.lerp(targetSpot(this.t, LESSON.targetAt - (tScale - 1) * 30), 1 - Math.exp(-dt * 2.2));
        anim(board, dt);
        faceFlat(board, p.pos);
        u.body.rotation.z += dt * 0.6;
        u.body.position.z *= Math.exp(-dt * 6); // a hit knocks it back; it springs home
        u.body.rotation.x *= Math.exp(-dt * 5);
        u.balloons.forEach((bl, k) => { bl.position.y = bl.userData.y0 + Math.sin(this.t * 2 + k * 2.1) * 0.8; bl.rotation.z = Math.sin(this.t * 1.5 + k) * 0.12; });
        u.sign.scale.set(22, 8.25, 1).multiplyScalar(1 + Math.sin(this.t * 6) * 0.08);
        u.halo.material.opacity = 0.18 + Math.sin(this.t * 4) * 0.08;
        // A hit: a bullet's last step passed within the face's radius of its centre.
        const r2 = (u.radius * 1.25 * board.scale.x) ** 2;
        _tp.copy(board.position);
        for (let b = p.bullets.length - 1; b >= 0; b--) {
          const bl = p.bullets[b];
          _seg.set(_cp.copy(bl.pos).addScaledVector(bl.vel, -dt), bl.pos);
          if (_seg.closestPointToPoint(_tp, true, _cp).distanceToSquared(_tp) > r2) continue;
          p.removeBullet(b);
          hits++;
          u.body.position.z = -2.5; u.body.rotation.x = 0.35;
          G.fx.sparkle(board.position); G.audio.ding(1 + hits * 0.12);
          if (hits < LESSON.targetHits) continue;
          G.fx.confetti(board.position); G.audio.pop();
          G.scene.remove(board); disposeTree(board); board = null;
          nextBeat();
          break;
        }
      } else {
        const dir = LESSON.stunts[stunt];
        this.progress = `🌀 ${STUNTS[dir].progress} (${stunt + 1} / ${LESSON.stunts.length})`;
        if (p.maneuver && !flying) flying = stuntDir(p.maneuver);
        if (flying && !p.maneuver) { // a stunt has played out: count it if it is one still to do
          const did = flying;
          flying = null;
          if (LESSON.stunts.includes(did) && !stuntDone.has(did)) stuntDone.add(did);
          else if (!stuntDone.has(did)) G.ui.notify(`Fancy! But we asked for ${STUNTS[dir].cue.toLowerCase()}.`, 'info', 2.5, 0);
          return advanceStunt();
        }
        if (!flying && beatT > LESSON.help) { // stuck on the gesture: a slower hint, then a pass on this one
          beatT = 0;
          if (++stuntHelps === 1) { hinted = true; G.ui.notify('Stunts are tricky. Quick taps, not holds.', 'info', 3, 0); }
          else { G.ui.notify("We'll call that one done. Practice it later, nobody saw.", 'info', 3, 1); stuntDone.add(dir); return advanceStunt(); }
        }
      }
      return null;
    },
    dispose(G) {
      for (const r of rings) { G.scene.remove(r); disposeTree(r); }
      if (board) { G.scene.remove(board); disposeTree(board); board = null; }
      el.card.classList.add('hidden');
      showCue(null);
    },
  });
  // The next stunt still to do, or 'done' when all three are; a newly called stunt resets the hint and timer.
  function advanceStunt() {
    while (stunt < LESSON.stunts.length && stuntDone.has(LESSON.stunts[stunt])) stunt++;
    if (stunt >= LESSON.stunts.length) return 'done';
    beatT = 0; stuntHelps = 0; hinted = false;
    G.audio.ding(1.2 + stunt * 0.1);
    showCue(LESSON.stunts[stunt]);
    return null;
  }
  // Live views of the beat, the practice target (board) and the stunts, for the smoke test (objective() copies plain values, so they go on afterwards).
  Object.defineProperties(obj, {
    beat: { get: () => beat }, board: { get: () => board }, hits: { get: () => hits },
    stunt: { get: () => LESSON.stunts[stunt] || null }, cue: { get: () => (el.cue && !el.cue.classList.contains('hidden') ? el.cueText.textContent : '') },
  });
  show();
  return obj;
}

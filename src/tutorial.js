// Flight School: a skippable one-minute lesson on a player's very first flight (D16). Three hoops in a gentle line,
// one balloon to shoot, one barrel roll, then the normal objectives take over. It is an objective like the others
// (objectives.js startLesson / endLesson), so the HUD marker, arrow and objective panel point the way, but `calm`
// keeps enemies, power-ups and the persuasion engine out of it. Finished or skipped, it is saved as seen in this
// browser (localStorage `landed.lesson`) and never comes back on its own; a run that ends mid-lesson offers it again
// on the next run. The developer menu can replay it. Skip: Enter (after the first 1.5 s, so the key that started the
// flight can't skip it unseen), B on a pad, or the card's button.
import * as THREE from 'three';
import { makeRing, setRingColor, makeBalloon, disposeTree } from './models.js';
import { objective, crossRing, spinRing, anim, faceFlat, inFront, flatForward, clearance, underRoof } from './objectives.js';

export const LESSON = {
  key: 'landed.lesson',
  hoops: [230, 400, 570],  // metres ahead of the plane, in a line
  sway: [0, 28, -28],      // metres left/right of that line, so each one asks for a small turn
  lift: [0, 10, 18],       // metres above the first one: a gentle climb
  radius: 22,              // a regular hoop is 17: easy to thread
  help: 16,                // seconds on one hoop or the balloon before it drifts in front of you (again every 16 s);
                           // on the roll, a slower hint, and after a second wait the lesson lets you off
  skipLock: 1.5,           // seconds before Enter can skip it
  balloonAt: 210,          // metres ahead
  balloonHit: 11,          // bullet hit radius, metres (grows when it comes to help)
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
  { say: 'A balloon is loitering. Shoot it. Balloons cannot sue.',
    keys: { keys: 'Point your nose at it · hold Space or click to shoot', touch: 'Point your nose at it · hold FIRE', pad: 'Point your nose at it · hold RT to shoot' } },
  { say: 'Now a barrel roll. Nothing can hit you mid-roll. Not even regret.',
    keys: { keys: 'Double-tap ← or → (two quick taps)', touch: 'Flick left or right twice, quickly', pad: 'Push the right stick left or right' } },
];
const ROLL_HELP = { keys: 'Tap ← twice, FAST, like knocking on a door. Then let go.', touch: 'Two short, fast flicks the same way. Not a slow drag.', pad: 'Just push the right stick sideways and let go.' };
const SKIP = { keys: 'Skip · Enter', touch: 'Skip lesson', pad: 'Skip · B' };

export function mkLesson(G) {
  const el = {
    card: document.getElementById('lesson'), say: document.getElementById('lesson-say'),
    keys: document.getElementById('lesson-keys'), skip: document.getElementById('lesson-skip'),
    pips: [...document.querySelectorAll('#lesson .lesson-pips i')],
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
  let beat = 0, hoop = 0, beatT = 0, balloon = null, bScale = 1, rolled = false, rollHelps = 0, shown = '';

  const show = () => { // the card: pips, the line for this beat and the controls for this device
    const dev = device(G), text = `${beat}|${dev}`;
    if (text === shown) return;
    shown = text;
    el.say.textContent = BEATS[beat].say;
    el.keys.textContent = BEATS[beat].keys[dev];
    el.skip.textContent = SKIP[dev];
    el.pips.forEach((pip, k) => { pip.classList.toggle('done', k < beat); pip.classList.toggle('now', k === beat); });
    el.card.classList.remove('hidden', 'next');
    void el.card.offsetWidth;
    el.card.classList.add('next');
  };
  const nextBeat = () => { beat++; beatT = 0; G.audio.success(); if (beat === 1) spawnBalloon(); if (beat < BEATS.length) show(); };
  const spawnBalloon = () => {
    balloon = makeBalloon('#ff4d6d', { glow: true });
    balloon.position.copy(inFront(G, LESSON.balloonAt, 30));
    G.scene.add(balloon);
  };

  const obj = objective({
    type: 'lesson', lesson: true, calm: true, reward: LESSON.reward, par: Infinity, noun: 'the lesson',
    title: 'Flight School', desc: 'A one-minute lesson. Then the sky is all yours.',
    rings,
    target() { return beat === 0 ? rings[hoop].position : beat === 1 ? balloon?.position || null : null; },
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
        this.progress = '🎈 Pop the balloon';
        const u = balloon.userData;
        balloon.position.y += Math.sin(this.t * 2) * dt * 2;
        balloon.rotation.z = Math.sin(this.t * 1.4) * 0.15;
        if (beatT > LESSON.help) { beatT = 0; u.tpos = inFront(G, 140); bScale = 1.8; u.tscale = bScale; G.ui.notify('Bigger balloon, closer balloon. You got this.', 'info', 3, 0); }
        anim(balloon, dt);
        if (u.halo) u.halo.material.opacity = 0.14 + Math.sin(this.t * 5) * 0.06;
        const hit = (LESSON.balloonHit * bScale) ** 2;
        for (let b = p.bullets.length - 1; b >= 0; b--) {
          if (p.bullets[b].pos.distanceToSquared(balloon.position) > hit) continue;
          p.removeBullet(b);
          G.fx.confetti(balloon.position); G.audio.pop();
          G.scene.remove(balloon); disposeTree(balloon); balloon = null;
          nextBeat();
          break;
        }
        if (balloon && !u.hugged && p.pos.distanceTo(balloon.position) < 12 * bScale) { u.hugged = true; G.ui.notify("Shoot it, don't hug it!", 'warn', 2.5, 0); }
      } else {
        this.progress = '🌀 Do a barrel roll';
        if (p.maneuver?.dodge) rolled = true;
        if (rolled && !p.maneuver) return 'done'; // once the roll has played out
        if (!rolled && !p.maneuver && beatT > LESSON.help) { // stuck on the gesture: a slower hint, then a pass
          beatT = 0;
          if (++rollHelps === 1) { el.keys.textContent = ROLL_HELP[device(G)]; G.ui.notify('Rolls are tricky. Quick taps, not holds.', 'info', 3, 0); }
          else { G.ui.notify("We'll call that a barrel roll. Practice it later, nobody saw.", 'info', 4, 2); return 'done'; }
        }
      }
      return null;
    },
    dispose(G) {
      for (const r of rings) { G.scene.remove(r); disposeTree(r); }
      if (balloon) { G.scene.remove(balloon); disposeTree(balloon); balloon = null; }
      el.card.classList.add('hidden');
    },
  });
  // Live views of the beat and the balloon, for the smoke test (objective() copies plain values, so they go on afterwards).
  Object.defineProperties(obj, { beat: { get: () => beat }, balloon: { get: () => balloon } });
  show();
  return obj;
}

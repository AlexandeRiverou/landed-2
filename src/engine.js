// Engine Cut-off: a Hangar upgrade (hangar.js UPGRADES), like Lock-on Missiles. Once it's fitted, a press of G
// (controller B, touch 🔑) cuts the engine mid-flight: the prop winds down, the engine goes quiet and the plane glides
// (player.js fly reads `off`). Gliding, you can't boost; diving builds speed and climbing bleeds it, and you sink a
// little all the time. Too slow and it stalls: the nose drops on its own until you pick up speed again. Press again to
// restart: the engine coughs for ENGINE.restart s, then pulls again. Touching down with it off is a dead-stick
// landing and pays ENGINE.deadStick on top of the grade. On the ground it rolls to a stop and won't take off until
// you restart. A new plane, a new run or the Prism Vault always has it running.
export const ENGINE = {
  restart: 1.0,     // s of coughing before it pulls again
  cruise: 0.72,     // gliding level, the speed eases towards this × cruise speed
  dive: 45,         // m/s gained per unit of nose-down (lost nose-up): a dive speeds you up, a climb slows you down
  ease: 0.6,        // how quickly the glide speed follows (1/s)
  sink: 2.5,        // m/s you always sink with the engine off
  stall: 0.42,      // below this × cruise speed, the plane stalls
  stallSink: 6,     // extra m/s of sink while stalled
  stallNose: 0.7,   // rad/s the nose drops while stalled (until it points this far down: noseFloor)
  noseFloor: -0.35,
  minSpeed: 12,     // m/s: a stall never stops the plane dead
  deadStick: 150,   // points for a landing with the engine off (with the usual flown-a-while rule)
};

export class Engine {
  constructor(G) {
    this.G = G;
    this.off = false;     // cut: the plane glides
    this.restartT = 0;    // > 0: coughing back to life
    this.held = false;
    this.stalled = false;
    this.spin = 1;        // the prop's speed, 0..1 (eases down when cut, up when running)
    this.taxiNoted = false;
    this.touch = document.getElementById('t-engine');
    this.refresh();
  }

  get owned() { return !!this.G.hangar?.hasUpgrade('engine'); }

  // Show or hide the touch button (bought or not); taking it off restarts the engine.
  refresh() {
    this.touch?.classList.toggle('hidden', !this.owned);
    if (!this.owned) this.reset();
  }

  // Running again at once, no cough (a new run, a respawn, the Prism Vault).
  reset() {
    this.off = false; this.restartT = 0; this.stalled = false; this.taxiNoted = false;
    this.touch?.classList.remove('cut');
  }

  // Why it can't be cut right now, or null.
  blocked() {
    const G = this.G, p = G.player;
    if (p.dead) return 'dead';
    if (G.portals?.active) return 'vault';
    if (G.world?.underwater) return 'water';
    if (G.objectives?.current?.lesson) return 'lesson';
    return null;
  }

  toggle() {
    const G = this.G;
    if (this.off) {
      if (this.restartT > 0) return; // already coughing
      this.restartT = ENGINE.restart;
      G.audio.sputter?.();
      G.ui.notify('🔑 Restarting… cough, cough.', 'info', 1.5, 1);
      return;
    }
    const why = this.blocked();
    if (why === 'water') { G.ui.notify('Not underwater. It would never start again, and neither would you.', 'warn', 2.5, 1); return; }
    if (why) return;
    this.off = true;
    this.stalled = false;
    this.taxiNoted = false;
    this.touch?.classList.add('cut');
    G.audio.tone?.(180, 0.35, { type: 'sawtooth', vol: 0.06, slide: -140 });
    G.ui.notify('🔑 Engine off. Gliding: dive for speed, don\'t climb too much. G (controller B) restarts.', 'info', 4, 1);
  }

  update(dt, input) {
    const G = this.G, p = G.player;
    if (!this.owned) { this.spin = 1; return; }
    const hold = !!input.engine && !p.dead && G.started && !G.paused && !G.gameOver;
    // A press counts only if it starts mid-flight: B that just closed the pause card (or Photo Mode) is still down.
    const now = performance.now(), fresh = now - (this.seenAt ?? -1e9) < 250;
    this.seenAt = now;
    if (hold && !this.held && fresh) this.toggle();
    this.held = hold;
    if (this.off && this.blocked() && this.blocked() !== 'lesson') this.reset(); // dead, in the vault or underwater: running again
    if (this.restartT > 0 && (this.restartT -= dt) <= 0) {
      this.reset();
      G.audio.tone?.(90, 0.4, { type: 'sawtooth', vol: 0.08, slide: 60 });
      G.ui.notify('🔑 Engine running. Vroom.', 'good', 2, 1);
    }
    const want = this.off ? (this.restartT > 0 ? 0.35 + 0.25 * Math.sin(G.time * 30) : 0) : 1;
    this.spin += (want - this.spin) * (1 - Math.exp(-dt * (this.off ? 1.2 : 4)));
  }
}

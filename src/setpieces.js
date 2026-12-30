// Land set pieces: big landmarks that belong to one land. Volcano Land's fire geysers, Princess Kingdom's castle,
// meteors falling onto the Moon and Mars, Frozen Peaks' ice arches, the Tropical Archipelago's breaching whales and
// the Mushroom Forest's giant bounce mushrooms, the Autumn Woods' great windmill, Canyon Country's railway trestle, the Candy Kingdom's
// gumball machine, the Dune Sea's camel caravan, the Meadowlands' big red barn, the Giant's Garden watering can, the
// Salt Mirror's flamingo flock, the Cloud Kingdom's golden harp, the Low Orbit space station, the Neon Grid's neon gate, the Stratosphere's research balloon, the Gas Giant's sky jellyfish, the Sunken Reef's
// shipwreck, the Alien World's mothership, Blockland's block roller coaster, the Sky Islands' sky gondola and the
// Hollow Peaks' sleeping giant.
// Fire geysers: Dark rock cones sit
// on the slopes above the lava; every so often one rumbles (its crater glows brighter, smoke and embers puff out) and
// then blows a tall pillar of fire straight up. Flying through the pillar scorches you; skimming past it, close but
// not in it, is a "Toasty!" near miss worth a few points. The effects are kept subtle: a warm glow, not a light show.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { rand } from './texts.js';
import { tunnelsNear, cityDensity, CITY_AVENUE } from './world.js';

export const GEYSER = {
  count: 5,              // vents kept around the player at once
  near: 260, far: 720,   // new vents appear this far ahead (out in the haze)
  drop: 1000,            // a vent this far behind is recycled
  dry: 6,                // only on rock at least this high above the lava
  idle: [5, 11],         // s between eruptions
  rumble: 1.6,           // s of warning (brighter crater, smoke, embers)
  blast: 2.4,            // s the pillar of fire lasts
  height: 110,           // how tall the pillar gets
  radius: 9,             // pillar radius that scorches
  dmg: 8,                // per scorch (x1.5 enemy damage = 12 hull), once per eruption
  nearMiss: 22,          // within this (but outside the pillar) while it blows: Toasty!
  nearScore: 15,
};

export const CASTLE = {
  near: 650, far: 950,    // a new castle appears this far ahead, out in the haze
  drop: 1600,             // and goes once it's this far behind
  half: 75,               // half the curtain walls' square
  slope: 30,              // the most the ground may rise and fall across its footprint
  wallH: 34, wallT: 8, base: 40,
  gateW: 36, gateH: 26,   // the way in
  towerR: 11, towerH: 80,
  keep: 44, keepH: 44, keepZ: -0.45, // the keep sits back, so there's room to climb over it after the gate
  dmg: 6,                 // a bump (x1.5 enemy damage = 9 hull), at most once per bumpEvery s
  bumpEvery: 1,
  gateScore: 50,
};

// Meteors (The Moon, Mars): every few seconds a burning rock streaks down at the ground somewhere ahead. A faint ring
// marks where it will land. Shoot it on the way down for points; left alone it digs a crater, and the blast hurts if
// you're close. Flying into one hurts too.
export const METEOR = {
  first: [3, 6],         // s before the first one in a land
  every: [5, 9],         // s between meteors
  max: 3,                // in the air at once
  ahead: [320, 700],     // where it lands, ahead of the player
  height: 420,           // starts this high above its landing spot
  speed: 95,             // m/s on the way down
  size: [5, 8],
  hp: 2,
  score: 20,             // shot down
  crater: [20, 7],       // radius, depth
  blast: 34,             // the impact hurts within this
  dmg: 8,                // x1.5 enemy damage = 12 hull (impact blast or ramming one)
};

// Ice arches (Frozen Peaks): a couple of great natural arches of blue ice stand in the valleys ahead. Each is a
// showpiece: a deep-blue core inside a pale shell, frost crags along the span, glowing crystal spires on the crown and
// at the feet, a snow cap, long icicles, an aurora rippling over the top, snow swirling round it, a glint of light
// sweeping along the ice, and a yeti sitting on the crown who watches you (waves, cheers when you thread, covers its
// eyes when you hit the ice). In the middle of the opening a spinning snowflake ring, the frost heart, hovers:
// threading the arch is a "+30 Ice threader!", right through the heart a "+75 Frost heart!" instead, once per arch.
// The heart is light, not ice: harmless. The ice is solid: like the castle, a bump knocks a little hull and shoves you
// clear, never a wreck.
export const ARCH = {
  count: 2,              // arches around at once
  near: 450, far: 900,   // a new one appears this far ahead
  drop: 1300,
  apart: 400,            // arches keep at least this far from each other
  span: [110, 150],      // inner width of the opening
  rise: [42, 56],        // how high the arch's legs stand before the curve starts
  thick: 9,              // half the thickness of the ice
  score: 30,
  heart: 75,             // through the frost heart instead
  heartR: 14,            // the heart ring's radius (a hit inside it, less half the plane)
  heartBob: 2.5,         // how far it bobs up and down
  animate: 1100,         // the aurora, the yeti and the glints only move within this
  dmg: 6, bumpEvery: 1,  // x1.5 enemy damage = 9 hull, at most once a second
};
// A small seeded generator, for set pieces that roll their own dice.
const ARCH_WORLD_ROLLS = 135; // what the old arch's build rolled: ids of its 27 meshes, geometries and group (4 each) and 27 icicle rolls
const mulberry32 = (a) => () => { a = (a + 0x6d2b79f5) >>> 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const AURORA = ['#3affb0', '#4ae8ff', '#b07aff'].map((c) => new THREE.Color(c)); // bottom, middle, top hues (the top fades out)

// Breaching whales (Tropical Archipelago): every so often the sea ahead froths white, then a great whale bursts out,
// arcs through the air with a lazy twist and crashes back in a big splash. Skimming close past one while it's in the
// air is a "+25 Whale watcher!", once per jump. The whale is solid: flying into it knocks a little hull (once per
// jump) and shoves you clear, never a wreck.
export const WHALE = {
  first: [3, 6],         // s before the first one in a land
  every: [6, 11],        // s between jumps
  max: 2,                // in the sea at once
  ahead: [260, 560],     // where it comes up, ahead of the player
  deep: 12,              // only where the sea is at least this deep (the whole jump)
  warn: 1.8,             // s of white froth before it breaks the surface
  height: [30, 44],      // how high its middle rises above the sea
  gravity: 28,
  speed: 14,             // m/s along its jump
  size: [1, 1.3],        // scale: about 40 m nose to flukes at 1
  radius: 5,             // body radius (x size) that's solid
  close: 16,             // within this of its body (but not touching) while it's up: Whale watcher!
  score: 25,
  dmg: 7,                // x1.5 enemy damage = 10.5 hull, once per jump
};

// Bounce mushrooms (Mushroom Forest): a few giant glowing toadstools tower over the forest ahead. Their caps are
// springy: touch one and it boings you up into the sky, nose lifted ("+15 Boing!", once per mushroom; more bounces
// are just for fun). Nothing here hurts: the stalks are soft and only nudge you aside.
export const SHROOM = {
  count: 3,              // around at once
  near: 380, far: 850,   // a new one appears this far ahead
  drop: 1300,
  apart: 260,            // they keep at least this far from each other
  stem: [45, 75],        // stalk height
  cap: [28, 38],         // cap radius
  capH: 0.55,            // cap height, x its radius
  lift: 0.8,             // s the bounce lifts you
  rise: 70,              // m/s up at the start of a bounce
  nose: 1.4,             // rad/s the nose is lifted, up to noseMax
  noseMax: 0.45,         // forward.y
  every: 2,              // s before the same cap bounces you again (so circling low over one isn't a pogo)
  score: 15,
};
// The great windmill (Autumn Woods): one huge old harvest mill stands on a rise ahead, its four canvas sails turning
// in the wind (faster in the gusts), shedding the odd autumn leaf. It faces you. Flying through the turning sails,
// between two of them, is a "+25 Through the sails!", once per mill. The sails, the tower and its roof are solid:
// a bump costs a little hull at most once a second and shoves you clear, never a wreck.
export const MILL = {
  near: 550, far: 900,   // a new mill appears this far ahead
  drop: 1500,
  foot: 18,              // footprint radius checked for flat ground
  slope: 10,             // the most the ground may rise and fall across it
  base: 10,              // stone foundation height (it also sinks 8 m into the ground)
  towerH: 58,
  hubZ: 15,              // the sails turn this far in front of the tower
  sail: 46,              // sail length from the hub
  sailW: 9,              // canvas width
  thick: 3,              // half the depth of the sails' plane that's solid
  spin: 0.45,            // rad/s, and up to gust x that in the gusts
  gust: 0.35,
  score: 25,
  dmg: 6, bumpEvery: 1,  // x1.5 enemy damage = 9 hull, at most once a second
};

// The trestle (Canyon Country): a tall timber railway trestle spans a gorge ahead, from a rocky bluff on one side to
// another, each with a tunnel mouth. Every so often a little steam train puffs out of one tunnel, rattles across and
// disappears into the other (its wheels turn, its chimney smokes, now and then it blows off steam). Flying under the
// deck between two of its bents is "+25 Under the trestle!", and skimming close past the engine is "+25 Racing the
// train!", each once per trestle. The deck, the bents, the bluffs and the train are solid: a bump costs a little hull
// at most once a second and shoves you clear, never a wreck.
export const TRESTLE = {
  near: 550, far: 950,   // a new trestle appears this far ahead, across your way
  drop: 1600,
  len: 240,              // deck length, bluff to bluff
  deep: 25,              // the gorge drops at least this far under the middle of the deck
  tries: 40,             // spots tried every half second (gorges that fit are rare)
  bentEvery: 24,
  deckW: 9,
  splay: 0.18,           // the bents widen this much per metre down
  speed: 20,             // the train, m/s
  wait: [3, 7],          // s before the next train comes out of the first tunnel
  width: 5, gauge: 3.4, wheel: 1.1,
  cars: [{ kind: 'loco', len: 16, h: 9 }, { kind: 'tender', len: 9, h: 6.5 }, { kind: 'coach', len: 15, h: 7.5 }, { kind: 'coach', len: 15, h: 7.5 }],
  gap: 1.6,              // between cars
  close: 16,             // m from the engine's middle: racing it
  score: 25,
  dmg: 6, bumpEvery: 1,  // x1.5 enemy damage = 9 hull, at most once a second
  steamEvery: [5, 9],
};

// The gumball machine (Candy Kingdom): a giant old penny gumball machine stands on a rise ahead, its glass globe
// heaped with gumballs. Every few seconds its big silver crank turns by itself, the gumballs churn, the chute's flap
// swings open and a huge gumball pops out and rolls away down the hills, spinning and bouncing as it goes. Shooting a
// rolling gumball pops it for "+10 Gumball popped!"; flying into one just splats it (sticky, harmless). The machine
// itself is solid: a bump costs a little hull at most once a second and shoves you clear, never a wreck.
export const GUMBALL = {
  near: 550, far: 900,   // a new machine appears this far ahead
  drop: 1500,
  foot: 16,              // footprint radius checked for flat ground
  slope: 10,             // the most the ground may rise and fall across it
  baseR: 13, baseH: 24,  // the red pedestal (it also sinks 8 m into the ground)
  globeR: 19,
  ball: 2.6,             // a rolling gumball's radius
  every: [4, 8],         // s between gumballs
  crank: 1.4,            // s for one turn of the crank
  max: 6,                // rolling at once
  push: 12,              // m/s out of the chute
  gravity: 30,
  roll: 0.15,            // rolling friction, per s
  life: 30,              // s before a gumball goes pop by itself
  score: 10,
  dmg: 6, bumpEvery: 1,  // x1.5 enemy damage = 9 hull, at most once a second
};
// The camel caravan (Dune Sea): a line of camels plods across the dunes ahead, a robed rider on the lead camel, rugs
// and packs on the rest, legs swinging, necks nodding, kicking up little puffs of sand. Each camel follows the dunes
// underfoot, tilting up and down their slopes, and the caravan rests at the end of its route. Buzzing low past the
// lead camel is "+25 Buzzing the caravan!", once per caravan. The camels are solid: a bump costs a little hull at most
// once a second and shoves you clear, never a wreck.
export const CARAVAN = {
  near: 500, far: 850,   // a new caravan appears this far ahead, crossing your way
  drop: 1500,
  route: 360,            // m it walks before it stops to rest
  camels: 5,
  spacing: 13,           // m between camels
  scale: 1.5,            // the camels are a bit larger than life, so you see them from the air
  speed: 2.6,            // m/s
  swing: 0.32,           // rad each leg swings fore and aft (the pace follows the ground covered, so feet never skate)
  leg: 3.8,              // hip to hoof, unscaled
  close: 15,             // m from the lead camel's middle: buzzing it
  score: 25,
  dmg: 6, bumpEvery: 1,  // x1.5 enemy damage = 9 hull, at most once a second
};
// Meadowlands: a big red barn with doors open at both ends. Flying in one door and out the other is "Barnstormer!".
export const BARN = {
  near: 550, far: 900,   // a new barn appears this far ahead, doorway toward you
  drop: 1500,
  wait: 20,              // s airborne in the land before the first one, so the starting runway stays clear
  len: 60, wid: 32,      // along the doors' line, and across
  wall: 1.6,             // wall thickness
  doorW: 22, doorH: 16,  // each end's doorway
  eave: 18, brk: 26, ridge: 30, // the gambrel roof: eaves, where the slope breaks, the ridge
  brkX: 10,              // half width at the break
  base: 14,              // the stone footing, walls and floor go this far down, for a rolling meadow
  slope: 12,             // the most the ground may rise and fall across the footprint (the footing makes up the rest)
  apron: 40,             // the ground this far out of each door must not block it
  siloR: 6, siloH: 34, siloGap: 8, // the silo, standing off one long side
  chickens: 6, scare: 30, scareUp: 20, // chickens scatter when you pass this close, this low
  hop: 3, flee: 8, settle: 3,          // up 3 m, 8 m away, pecking again after 3 s
  score: 40,
  dmg: 6, bumpEvery: 1,  // x1.5 enemy damage = 9 hull, at most once a second
};

// Giant's Garden: a giant's watering can stands in the flowerbeds, its rose still dripping a curtain of water. Its top
// handle arches over the open can: fly under it, through the gap, for a bonus. The water is harmless: it pushes you
// down a little and splashes you clean. The tin is solid.
export const CAN = {
  near: 550, far: 900, drop: 1500,
  R: 16, H: 26,          // the can's radius and height (local y 0 is the ground on its low side)
  slope: 8,              // the most the ground may rise across its foot (the can sinks into the high side)
  handleR: 16, tube: 1.6, // the top handle: an arch over the can's mouth, in the plane of the spout
  backR: 8,              // the back handle, on the side away from the spout
  spoutLen: 34, spoutTip: 34, // the spout reaches out this far beyond the rim, up to this height
  roseR: 5,              // the sprinkler head on the spout's tip
  streamR: 5, streamPush: 10, // the dripping curtain: its radius, and how fast it pushes you down (m/s), easing off
  streamEase: 8,         // over this many metres above the puddle, so it never pushes you into the ground
  drops: 36,
  score: 30,             // through the handle, once per can
  splash: 10,            // flying through the water, once per can
  dmg: 6, bumpEvery: 1,
};

// Salt Mirror: a flock of flamingos wading in the shallow water, feeding and preening. Buzz them low and the whole
// flock runs across the water and takes off, circles the flat in a V and glides back down to its spot. Fly along with
// the flock for a bonus. The birds are harmless: brushing one only ruffles its feathers.
export const FLOCK = {
  near: 450, far: 800, drop: 1500,
  birds: 14, spread: 24, gap: 4.5, // the flock stands within this radius of its middle, birds at least this far apart
  size: 2.6,             // a flamingo is about 1.5 m tall, shown at this scale so you see them from the air
  wade: [-1.5, 0],       // the ground under every bird, from the water's surface: they wade in the shallows
  scare: 55, scareUp: 30, // buzzing the flock this close, this low, sends it up
  rest: 8,               // s on the ground after landing before it can be sent up again
  takeoff: 6, landing: 8, // s of the run and climb, and of the glide down
  loop: 110, speed: 26,  // the flight: one loop of this radius at this speed (m/s), back to where they started
  alt: 40,               // m over the water
  rank: [4.5, 3.6],      // the V: each rank this far behind and to the side
  startle: 10,           // sending them up, once per flock
  with: 30, withT: 2.5, score: 40, // this close to any bird of the flock for this long, in the air: "Flying with the flamingos!"
  brush: 3.5,            // m: closer than this ruffles a bird's feathers
};

// Cloud Kingdom: a giant golden harp stands on the clouds, the one nobody tunes. Its strings are harmless: fly through
// one and it rings out; skim along them and you play a glissando for a bonus. Its gold frame is solid.
export const HARP = {
  near: 550, far: 900, drop: 1500,
  slope: 8, base: 10,    // the ground may fall this much across the pedestal, which sinks this far into the cloud
  P: 6, padW: 16, padD: 10, padX: -21, // the pedestal: its height over the low side, its length and depth, and where
                         // it stands (under the pillar and the soundboard's foot, the harp's base)
  pillarX: -24, top: 76, // the pillar (the harp's front column) and the height of its capital
  board: [[-20, 9], [24, 50]], boardR: [3.2, 1.6], // the soundboard, from its foot up to the neck, widest at the foot
  neck: [[-24, 76], [-12, 74], [0, 66], [10, 61], [18, 60], [24, 54]], neckR: 1.8, // the neck's S-curve
  strings: 13, x0: -17, dx: 3, sR: 0.18, // the strings: how many, where the first stands, how far apart, how thick
  reach: 0.8,            // a string sounds when you pass this close to it (past your plane's own size)
  gliss: 6, glissT: 2.5, score: 40, // this many different strings within this many seconds: "Glissando!", once per harp
  ghost: [2, 5], ghostNear: 400, // now and then a string rings on its own, when you're this close
  dmg: 6, bumpEvery: 1,
};

// Low Orbit: an old space station, its big wheel turning slowly on a still hub. Thread through the wheel between its
// spokes for a bonus; its solar wings stick out past the rim. An astronaut on a tether floats in front of the hub and
// waves back if you fly by. The hull is solid.
export const STATION = {
  near: 600, far: 900, drop: 1600,
  R: 60, tube: 4.5, hubR: 9, hubL: 18, // the wheel's radius and its tube; the hub at its middle and its length
  spokes: 4, spokeR: 2, spin: 0.15, // the spokes (with their lift cars), how fat they are to hit; the wheel's spin (rad/s)
  wing: [10, 52, 20], // the two solar wings on the rim: how far past it they start, how long they are and how wide
  score: 25, most: 3, every: 2, // threading the wheel: +25, up to 3 times per station, at least 2 s apart
  tether: 16, wave: 16, waveScore: 10, // the astronaut floats this far out; fly this close and he waves back, +10 once
  dmg: 6, bumpEvery: 1,
};

// Neon Grid: a giant neon gate, a hollow triangle of glowing tubes on two chrome legs, a laser sweeping up and down
// inside it and a chrome palm tree either side. Fly through while the laser is out of your way for a bonus; meet the
// laser and it only zaps you (no bonus that time). The tubes and legs are solid.
export const NEON = {
  near: 550, far: 900, drop: 1500,
  W: 45, H: 80, tube: 1.6, // the triangle: half its base, its height, its tubes' radius
  lift: 6, legMax: 34,   // the base stands this far over the highest ground under it, on legs no longer than this
  seg: 12,               // glowing segments per side (the colour runs along them)
  sweep: 3.2, low: 7.6, high: 0.8, // the laser: one sweep up and down in this many s, from this height to this part of H
  zap: 1.5,              // the laser's own half-thickness, for zapping
  score: 30,             // a clean run through: +30 once per gate
  palm: 68, palmH: 30,   // the palm trees: how far out to either side, how tall
  dmg: 6, bumpEvery: 1,
};

// Stratosphere: a giant research balloon riding high over the clouds. A pearly envelope as tall as a tower turns
// slowly at the top; under it hang a folded parachute and the flight train, a square spreader and, on four lines, a
// gold-foil gondola with solar wings, a spinning wind gauge and a camera that turns to follow you. Fly through the
// rigging (between the gondola and the spreader, clear of the lines, from any side) for a bonus; the camera snaps you if you pass
// close. The envelope is soft and bounces you off; the gondola, its wings, the spreader and the train are solid.
export const BALLOON = {
  near: 1150, far: 1300, drop: 1700, // far enough out that it comes slowly out of the haze
  gondola: [5, 4, 5],    // half the gondola's width, height and depth (its middle is the balloon's origin)
  spread: 15, spreadY: 28, // the spreader: half its width, its height
  hookY: 42, chute: [50, 58, 4.5], ringY: 68, // the hook the lines meet at; the folded parachute (from, to, radius); the load ring
  env: [72, 175, 48],    // the envelope: its bottom, its top and its widest radius
  score: 30,             // through the rigging, clear of the lines: +30 once per balloon
  twang: -0.5,           // a line twangs when you touch it (your plane's size, less this); no knock, but no bonus that pass
  snap: 22, snapScore: 10, // fly this close past the camera and it snaps you: +10 once
  bob: [1, 0.06],        // the whole rig bobs this far up and down, this often (Hz), as it drifts on the wind
  dmg: 6, bumpEvery: 1,
};

// Gas Giant: a giant sky jellyfish drifting in the warm haze. Its glassy bell pulses as it swims, light runs down its
// long tentacles after every beat, frilly arms hang in the middle and three baby jellies bob around it. Slip in between
// the tentacles, under the bell, and out the other side without a sting for a bonus; boop a baby for a few points. The
// bell is soft and bounces you off; a tentacle or an arm gives a small sting.
export const JELLY = {
  near: 1150, far: 1300, drop: 1700,
  R: 42, H: 26,          // the bell: its radius at the rim, how tall its dome is
  tent: 10, tentR: 40, tentL: 70, tentN: 14, tentW: 0.9, // the tentacles: how many, round what radius, how long, segments each, how thick at the top
  arms: 4, armL: 20, armN: 8, // the frilly arms in the middle: how many, how long, segments each
  pulse: 3.6, swim: 4,   // the bell beats every this many s and swims up about this far, then sinks back
  score: 30,             // in under the bell and out again without a sting: +30 once per jelly
  babies: 3, babyR: 6, boop: 5, // the baby jellies: how many, how close is a boop, +5 each, once
  sting: 3, stingEvery: 1, // a tentacle or arm gives a small sting (this, scaled like any enemy hit), at most once a second
  wave: 5,               // how far the tentacle tips sway
  brush: 1.5,            // a sting needs you this much closer than your plane's size: they're thin, a near pass is fine
};

// Sunken Reef: a giant galleon lies on the seabed, broken in two, its halves half sunk in the sand, and a giant
// octopus has made it home: it sprawls over the stern half, arms wrapped round the hull and coiled up the mainmast, two
// more reaching up into the water, one curled round the treasure chest in the gap. Its eyes follow you, it blinks,
// and it flushes dark red when you buzz it. Light falls in shafts from the surface; lamps glow in the stern cabin's
// windows, tattered sails sway in the current, a school of fish circles the mast and kelp waves along the keel. Every
// so often the chest's lid creaks open and a few gold coins float up in bubbles. Swim through the gap between the
// halves for a bonus, and catch a coin or two. The wood and the octopus are solid: a knock, and you're shoved clear.
export const WRECK = {
  near: 650, far: 950, drop: 1700,
  scale: 2.4,            // it's built in the units below and shown this many times bigger: a galleon to fly through
  W: 10, H: 16,          // the hull's half width and how high its rail stands above the sand line
  gap: 28,               // between the bow half and the stern half
  bowL: 44, sternL: 40,  // each half's length
  mast: 46, tilt: 0.1,   // the mainmast: how tall above the deck, how far it leans (rad)
  slope: 32,             // the most the seabed may rise and fall under it (true size): deep sand drifts fill in under the keel
  score: 30,             // through the gap between the halves, no knock: +30 once
  open: 7, openFor: 2.5, // the chest's lid opens every 7 s for 2.5 s
  coins: 5, coinRise: 4, coinLife: 6, coinR: 1.4, coinScore: 3, // gold coins float up in bubbles: catch one for +3
  fish: 44,
  arms: 8, armN: 22,     // the octopus: its arms, each a chain of this many beads
  octoR: 5,              // its head and mantle, solid
  flush: 14,             // it flushes dark red when you pass this close to its head
  dmg: 6, bumpEvery: 1,  // a knock on the wood: x1.5 enemy damage = 9 hull, at most once a second
};
// Its cross-section, one side, from the rail down to the keel (x across, 1 at the widest; y up, 1 at the rail).
const WRECK_PROF = [[1, 1], [1, 0.78], [0.97, 0.56], [0.9, 0.36], [0.76, 0.19], [0.55, 0.07], [0.28, 0.01], [0, 0]];

// Alien World: a giant flying saucer, a mothership, hangs over a crop circle in the purple grass, its hull turning
// slowly in a ring of chasing lights. Its tractor beam pours down onto the circle, where a few purple alien cows graze;
// every so often one starts to float up the beam, legs paddling, and vanishes into the hatch (it's beamed back down a
// little later, none the worse). Three little green aliens in the glass dome on top turn to watch you, wave when you
// come close and shake their fists when you spoil their fun. The mothership drifts slowly round the field, leaning into
// its turn, its beam sweeping the grass and swirling crop bits up into the hatch, and the cows trot out of its way.
// Little scout saucers zip round it, swoop low over the crop circle with their own small beams, pop out of the hatch
// and dock again, and one comes over to fly alongside you for a look. Shoot a scout and it spins away smoking, back
// to the mothership. Fly into the big beam and it lifts you up: stay in it a moment for a bonus. Knock a rising cow
// out of the beam and it floats back down safely. The hull is solid: a knock, and you're shoved clear.
export const SAUCER = {
  near: 1150, far: 1300, drop: 1800, // it appears out in the haze, not in clear view
  R: 70,                 // the rim's radius
  belly: 16,             // the hatch in its belly, this far under the rim
  hover: 110,            // the belly hangs at least this high over the crop circle
  clear: 40,             // and the rim at least this high over the ground under it
  slope: 15,             // the most the ground may rise and fall across the crop circle (no crystal spike in it)
  hatchR: 11, beamR: 32, // the tractor beam: as wide as the hatch at the top, this wide on the ground
  lift: 10,              // m/s up in the beam, easing off under the belly
  beamFor: 0.7, beamScore: 25, // stay in the beam this long (about a pass through its middle): +25 once per saucer
  cows: 4, cowS: 2.2,    // the cows: how many, how big
  every: [5, 9], rise: 8, away: 6, // s between lifts, s a lift takes, s before a cow is beamed back down
  cowScore: 5, cowR: 7,  // knock a rising cow out of the beam: +5, once per cow
  lights: 32, spin: 0.2, // the rim's chasing lights; how fast the hull turns (rad/s)
  drift: 22, driftSpin: 0.1, lean: 0.035, // it drifts round the crop circle this far out, this fast (rad/s), leaning in
  scouts: 3, scoutR: 7,  // the scout saucers: how many, how big
  scoutSpeed: 34, scoutHp: 2, scoutHit: 8, scoutScore: 10, // m/s round the mothership; shots to zap one; +10 once per scout
  scoutBack: 8,          // s before a zapped scout pops out of the hatch again
  swoop: [3, 7], swoopFor: 12, // s between one swoop ending and the next starting low over the crop circle; how long one takes
  escortFor: 9, escortNear: 320, escortEvery: 14, // one flies alongside you this long when you're near, this often
  dome: 24,              // the glass dome's radius
  aliens: 3,
  dmg: 6, bumpEvery: 1,  // a knock on the hull: x1.5 enemy damage = 9 hull, at most once a second
};
// The hull's lathe profile, from the middle of the belly out to the rim and in again to the dome's foot: [radius, height].
const SAUCER_PROF = [[0.01, -16], [11, -16], [14, -13.5], [30, -10], [50, -5], [64, -1.6], [70, 0], [69, 2], [58, 5.5], [42, 9.5], [27, 12.5], [24, 12.6]];
const SAUCER_BOT = SAUCER_PROF.slice(0, 7), SAUCER_TOP = [[0, 12.6], ...SAUCER_PROF.slice(6).reverse()];
// The height of a profile (SAUCER_BOT or SAUCER_TOP) at radius r.
function saucerAt(P, r) {
  for (let i = 1; i < P.length; i++) if (r <= P[i][0]) { const [r0, y0] = P[i - 1], [r1, y1] = P[i]; return y0 + (y1 - y0) * (r - r0) / (r1 - r0 || 1); }
  return P[P.length - 1][1];
}
const SAUCER_LIGHTS = ['#ff4d6d', '#ffd23a', '#4dffd0', '#c77dff'];

// Blockland: a giant roller coaster built of toy blocks stands on the blocky ground, its bright track on stacked block
// supports. A train of four block carts clacks up the lift hill, hangs a beat at the top with a bell, then plunges,
// its block riders throwing their arms up and shouting "Wheee!", whips round a vertical loop and a banked turn, hops
// down the bunny hills and brakes into the station, where a queue of block people hops about waiting their turn.
// Fly through the loop for a bonus, and through it while the train's in it for a bigger one. The track, its supports,
// the station and the train are solid: a knock, and you're shoved clear.
export const COASTER = {
  near: 1150, far: 1300, drop: 1800, // it appears out in the haze, like the mothership
  tries: 10,             // spots tried every half second (Blockland's ground is wild: tame enough spots are rare)
  slope: 56,             // the most the ground may rise and fall under the track (the low bits stand on tall towers)
  stationSlope: 16,      // the station's ground at most this far under the highest ground (so it's not up on a tall plinth)
  miss: 6, slopeEasy: 80, stationEasy: 24, // after this many half seconds with no spot, wilder ground will do
  station: [[-11, -2.8, -94, -46]], // the station platform (local x0, x1, z0, z1), beside the track
  mid: [40, 27],         // the ride's middle (local x, z): it's put this far ahead of you
  rise: 6,               // the track's base sits this far over the highest ground under it
  loopR: 22,             // the vertical loop's radius
  gauge: 1.7, railR: 0.5, // half the gap between the rails; the rails' radius
  width: 4,              // the carts' width (and the ties')
  bank: 30, bankSmooth: 8, // how hard the track leans into its turns; over how many metres the lean eases in
  supportEvery: 9, blockH: 4, towerX: 11.5, chainGap: 2.5, // supports every 9 m, of 4 m blocks; the loop's towers; the chain
  queue: 6,              // block people waiting on the platform
  cars: 4, carLen: 5, carGap: 0.6,
  lift: 6, depart: 3, crest: 1.2, dwell: 4, brake: 4, // m/s up the chain, m/s out of the station; s at the top; s in the station; m/s braking in
  loss: 0.012,           // m of height lost to friction per m of track
  wave: 45,              // the riders wave when you're this close
  loopIn: 16,            // through the loop: cross its plane this close to its middle (clear of the rails)
  loopScore: 20, buddyScore: 30, buddyLead: 50, // +20 through the loop; +30 with the train in it (or within 50 m of it)
  collide: 330,          // within this of the ride's middle it's solid (and the loop counts)
  cartR: 3,              // a cart's size, for knocks
  hit: 2.4, dmg: 6, bumpEvery: 1, // a knock on the track (this far from its middle), a support, the station or a cart: 6 (x1.5), at most once a second
};
// The ride's shape (local: x across, y up from its base, z along), a closed loop the track runs round: the station,
// the lift hill, the drop, the vertical loop (drifting across so its way out passes beside its way in), a banked
// U-turn, the bunny hills back and a braking turn into the station.
const COASTER_PATH = (() => {
  const P = [[0, 4, -84], [0, 4, -66], [0, 4, -54], [0, 8, -44], [0, 36, -18], [0, 58, 2], [0, 64, 12], [0, 62, 20], [0, 50, 34], [0, 22, 54], [-2, 7, 72], [-4, 4, 90]];
  const R = COASTER.loopR, zc = 104;
  for (let k = 0; k <= 16; k++) { const a = (k / 16) * Math.PI * 2; P.push([-4 + 8 * k / 16, 4 + R - R * Math.cos(a), zc + R * Math.sin(a)]); }
  P.push([4, 4, 120], [5, 5, 138], [16, 7, 164], [42, 9, 175], [68, 7, 164], [79, 6, 138], [80, 8, 118], [80, 8, 96], [80, 20, 72], [80, 6, 56],
    [80, 16, 34], [80, 6, 12], [80, 5, -10], [80, 4, -50], [80, 4, -84], [68, 4, -112], [40, 4, -124], [12, 4, -112]);
  return P;
})();
const COASTER_COLORS = ['#e84a4a', '#ffc83a', '#3a8ae8', '#4ac76a', '#a05ae0'];

// Sky Islands: the Sky Gondola. A big floating island with a little town and a clock tower, three smaller islands
// bobbing round it, each tied to it by a pair of sagging cables, and cable cars full of waving riders running across
// the void between them nonstop (two to a span, passing mid-way). A wide waterfall pours off the hub's rim and fades
// into mist far below. Skim under each span for a bonus (a bigger one with a car overhead), all three for more, and fly
// through the waterfall for a shower. The islands, the buildings and the cars are solid; the cables only twang.
export const GONDOLA = {
  near: 1150, far: 1300, drop: 1800, // it appears out in the haze, like the mothership
  tries: 10,                // spots tried every half second
  hubR: 60, hubDepth: 80, hubBob: 1, hubBobT: 17, // the hub island: its radius, its rock underside's depth, its bob (m, s)
  // The satellites: angle round the hub (0 is toward you as you come), distance from the hub's middle, height of its
  // deck over the hub's, radius. No span points straight at you as you come.
  sats: [[0.5, 185, 22, 24], [2.6, 175, -12, 22], [4.7, 195, 34, 26]],
  satDepth: 1.7,            // a satellite's rock underside, this many radii deep
  bob: 4, bobT: [10, 12, 14], // the satellites bob this far (m) up and down, this often (s)
  station: 52, stationH: 12.8, line: 4, // hub stations this far out; the lines this high over the deck, this far each side of the span's middle
  mouth: 14,                // the lines run level this far out of each station (6 m past the rim), then sag between
  sag: [6, 12],             // a span's sag: tight with its island bobbed up, slack bobbed down
  segs: 24,                 // pieces each cable is drawn in
  speed: 6, dwell: 3, hang: 5, // a car's average m/s along its span; s in each station; m it hangs under its line
  swing: 0.35, swingW: 1.4, swingMax: 0.11, // how far a car swings back as it speeds up and slows down (about 6 degrees at most)
  wave: 45,                 // the riders wave when you're this close
  under: [13, 40], clear: 12, // under a span: 13 to 40 m below its cables (clear of the cars), 12 m clear of either island
  underScore: 15, waveScore: 30, waveNear: 25, tourScore: 25, // +15 under a span; +30 with a car within 25 m (the better counts); +25 all three
  fall: -0.45, fallW: 22, fallH: 200, showerH: 120, showerScore: 30, // the waterfall: where on the rim, how wide, how far it falls; through its top 120 m: +30 once
  collide: 420,             // within this of the hub's middle it's solid (and the bonuses count)
  carR: 3.5, cableR: 1.2,   // a car's size, for knocks; the cables twang within this
  dmg: 6, bumpEvery: 1,     // a knock on an island, a building or a car: 6 (x1.5), at most once a second
};
const GONDOLA_WALLS = ['#fff4e0', '#ffd8e8', '#d8f0ff', '#e8ffd8', '#fff0b0', '#f0e0ff'];
const GONDOLA_ROOFS = ['#e86a6a', '#6a8ae8', '#e8a24a', '#a06ad8', '#4ab89a'];
const GONDOLA_CARS = ['#e8524a', '#ffc83a', '#4a9ae8'];
const GONDOLA_SHIRTS = ['#e84a8a', '#4ac7e8', '#ffd23a', '#7ad84a', '#a05ae0', '#ff8a3a'];
const GONDOLA_SKINS = ['#f5c99a', '#c88a5a', '#8a5a3a', '#ffe0b8', '#e0a878'];
// A fixed hash in [0, 1) of a point (so the rock jitter matches where faces meet, and the layout's the same every time).
function ghash(x, y, z) { const s = Math.sin(x * 12.9898 + y * 78.233 + z * 37.719) * 43758.5453; return s - Math.floor(s); }

// Hollow Peaks: the Sleeping Giant. A colossal stone head grows out of a mound in the mountains, a forest for its hair,
// its shoulders sunk in the hills either side. It snores puffs of mist, birds nest on its mossy brows, a mossy
// beard hangs off its chin, and as you come near its heavy eyelids open and its eyes follow you. Its mouth breathes
// slowly open and shut, and its throat runs clean through the back of its head: fly in one end and out the other and
// it laughs. It never shuts on you. The head, the face, the shoulders and the mound are solid (a knock, never a
// crash); the beard, the mist and the birds aren't.
export const GIANT = {
  near: 1150, far: 1300, drop: 1800, collide: 400, // it appears out in the haze; solid (and the bonuses count) within 400 m
  tries: 10, relax: 12,      // spots tried every quarter second; after 3 s, wilder ground will do (after 6 s, the best yet)
  foot: 230, moundZ: -130,   // the mound under it: its radius, and how far its middle is behind the chin
  flare: 0.3,                // the scree under the mound's rim spreads out 0.3 m for every metre it falls
  poke: [60, 90],            // the ground under its head may rise this far over its base (the 60th percentile of the ground)
  front: [25, 15], back: 15, frontLen: 250, // the ground along the throat and 250 m out of the mouth, and 200 m out of the nape,
                             // this far under the throat's floor
  chinAt: [[0, 36], [0, 62], [0, 88], [-26, 62], [26, 62], [-40, 50], [40, 50]], chinClear: 20, // the ground under its chin stays 20 m over
                             // the base, under its beard
  lift: 60,                  // to make all that so, it may stand up to 60 m taller on its mound
  head: [0, 152, -30], headR: [95, 108, 80], // the head: its middle over the base, its half-widths
  throat: [30, 82, 137],     // the throat: half its width, its floor and its roof (the upper lip's underside)
  mouthW: 35, lipZ: 50, napeZ: -100, // the mouth's half-width; the lips and the nape, where you cross in and out
  cycle: 20, gaps: [30, 52], pass: 12, yawnGap: 40, // the jaw's 20 s: resting 30 m open, yawning to 52, shut; you can get through at 12
  mouthScore: 30, yawnScore: 40, beardScore: 20, snoreScore: 10, // through the mouth: +30, or +40 in the yawn (the better counts); the beard +20, a snore +10
  breath: 7, puff: [8, 22], puffLife: 4, puffSpeed: 6, // a breath every 7 s: snore puffs grow from 8 to 22 m over 4 s, drifting out at 6 m/s
  wake: 700, sleep: 900, track: 1.5, lid: [0.15, 0.85], // its eyes open within 700 m (shut again past 900) and follow you
  beardR: 48, beardZ: 10, beardA: 1.35, beardLen: 40, beardStrands: 30, // the beard: a U of mossy strands under the jaw, 48 m round, 77 degrees either side, up to 40 m long
  chin: 58,                  // the jaw's depth under the lower lip (the beard hangs off its underside)
  neckZ: -60,                // the neck at the back of the hollow behind the beard (60 m round), well back from the water
  laugh: 2.5,                // the laugh after a pass, s
  waitLen: 200,              // heading for its mouth within 200 m in front of its lips, it waits for you (or opens early)
  dmg: 6, bumpEvery: 1,      // a knock: 6 (x1.5), at most once a second
};
const GIANT_STONE = ['#c9a684', '#c09c78', '#cfae8c', '#c4a27f']; // warm sandstone
// The two holes in its solid head: the throat (out through the nape) and the mouth in front of it.
const GIANT_HOLES = [[-GIANT.throat[0], GIANT.throat[0], GIANT.throat[1], GIANT.throat[2], -260, GIANT.lipZ - 10], [-GIANT.mouthW, GIANT.mouthW, GIANT.throat[1], GIANT.throat[2], GIANT.lipZ - 20, 160]];

// Crystal Caverns: the Singing Geode. A colossal geode on a stone dais, split down the middle along the way you come.
// On a slow cycle its halves slide apart, rocking outward a little, to show their glowing crystal insides, and its heart
// crystal rises out of them, spinning, then sinks back as they close. Fly down the crystal canyon between the halves for
// a bonus. Round it stand six pastel crystal spires: skim past one and it lights up and hums its note, the hums building
// into a chord. Each lit spire opens the geode a little wider, and all six within 30 s make it bloom. It never closes
// on you: with you in it, or heading straight in, it holds open (or opens early).
export const GEODE = {
  near: 600, far: 950, side: 0.75, drop: 1250, // it appears out in the fog ahead, up to 75% of the way out to a side
  tries: 10,                 // spots tried every quarter second
  R: 34, Ri: 29, H: 20,      // the shell's outside and inside radius; its middle this high over the dais
  bed: -12,                  // the crystal floor inside each half (its middle is 0)
  hollow: 21,                // inside this (from a half's middle, over its floor) is open: the crystals' tips
  shut: 2, open: 12, perSpire: 0.8, bloom: 19, // each half's slide out from the middle (m): shut, open, more per lit spire, blooming
  tilt: 0.12,                // and how far it rocks outward when open (rad, more as it opens wider)
  cycle: 20, openFor: 12.5, rate: 1 / 3.5, call: 1 / 2.5, // its cycle (s): open for the first 12.5 s; opening speed, and when called
  hold: 9.5,                 // you in it or heading in: it holds open, then stays open 3 s after you've gone
  wait: 220,                 // heading straight for it from within 220 m in front (or behind), it opens for you
  heart: [5, 9], heartLow: -1, heartUp: 30, heartFree: 8.5, // the heart crystal's half-width and half-height; its height inside, and
                             // risen; it only rises once the halves are this far apart (so it never brushes them)
  dais: [54, 44],            // the stone dais: its half-length (along the split) and half-width; on rough floor it's the top
  rough: 65,                 // of a rocky outcrop, its sides falling up to 65 m to the floor; it stands over all the ground
                             // the halves can reach
  ring: 76,                  // the spires stand round it this far out
  spires: [[0.7, 48], [1.57, 44], [2.44, 40], [-2.44, 36], [-1.57, 32], [-0.7, 28]], // angle round (0 is toward you) and height
  notes: [262, 294, 330, 392, 440, 523], // a pentatonic scale, the tallest the lowest
  spireR: 4.5, chime: 14,    // a spire's radius; it rings when you pass within 14 m of it
  litFor: 30, songScore: 40, // all six lit within 30 s: it blooms, +40 once
  bloomFor: 6,               // how long it blooms (s)
  lane: [-16, 14],           // the canyon between the halves, low and high
  throughScore: 30,          // down the canyon from end to end: +30 once
  roof: [82, 72, 22],        // the cave roof at least this far over the dais by its middle and over the dais, and over a spire's tip
  collide: 280,              // within this of its middle it's solid (and the bonuses count)
  dmg: 6, bumpEvery: 1,      // a knock: 6 (x1.5), at most once a second
};
const GEODE_ROCK = ['#5e5470', '#564c68', '#665b7a', '#4e4660']; // slate violet
const GEODE_BANDS = [[29.8, '#f4eeff'], [30.9, '#c7b0f0'], [31.9, '#a8e6e0'], [32.9, '#eadfc4'], [34, '#7a6a90']]; // agate, inside out
const GEODE_CRYSTALS = ['#b98cff', '#a070ff', '#d9b8ff', '#c9a0ff', '#6ff0e0', '#ff9ad8'];
const GEODE_SPIRES = ['#ffb0c8', '#ffcfa0', '#fff2a0', '#b8f5c0', '#a8dcff', '#d8b8ff']; // rose, peach, lemon, mint, sky, lilac
const _gq = [0, 0]; // a point in one of the geode's halves

// Metropolis: the Grand Clockworks. An art-deco clock tower astride a crossing of two avenues, on four legs at the
// corners, so both avenues run on under it through its archways. Over them: a parade deck, four skeleton clock faces
// (their middles open on turning brass gears) whose minute hand goes round once a cycle, an open belfry with a great
// bell and four little ones, a stepped verdigris crown and a gold spire with a blinking beacon. On the hour (the
// minute hand on 12) it strikes: a chime and four bongs, its bells swinging, its doves scattering, and on every face
// little doors open and a parade of wind-up figurines rolls out along a ledge and back in. Under it (in by one archway,
// out by another) is +30 once; through the belfry rings its bells: +20, or +40 on the hour (the better counts, once).
export const CLOCK = {
  near: 600, far: 950, side: 0.75, drop: 1250, // it stands at a crossing out in the haze ahead
  dense: 0.45, tall: 120, around: 150, // a quieter district: no roof within 150 m of it over 120 m (or it's hidden)
  half: 24, leg: [16.2, 24.5], arch: 44, // the deck's half-width; a leg's inner and outer face; the archways' height
  deck: 62, ledge: 50, ledgeOut: 27.8, // the parade deck up to 62, its ledge's floor and outer edge
  door: [16, 2.5, 8],        // a door's middle (x), half-width and height
  face: [81, 14, 8], storey: [62, 100], // a clock face's middle height, outer and inner (open) radius; the clock storey
  cornice: [100, 106], belfry: [106, 140], pillar: 15, roof: [140, 146], // the belfry's floor and roof; its pillars inside 15
  bell: [124, 7, 14.6],      // the great bell: its mouth's height and radius, and its length down from its beam
  bells: 10.5, bellsLow: 134,  // the little bells: in the corners, hung down to 134 (well over the way through)
  crown: [[18, 146, 164], [12, 164, 178]], dome: [178, 8], spire: [186, 218, 2.6], beacon: [219.6, 1.6],
  cycle: 20, strikeFor: 8, grace: 1, // the minute hand goes round once a cycle; on 12 it strikes for 8 s (and 1 s grace)
  bongs: [2.25, 3.75, 5.25, 6.75], swing: 0.17, // four bongs as the great bell swings out (up to 0.17 rad, 10°)
  windUp: 17,                // from 17 s, the doors glow and its works whirr
  doors: [19, 0.8, 11.8, 0.8], // they open at 19 s, over 0.8 s, and close at 11.8 s (once the parade's back in)
  parade: [0.4, 6, 6],       // the parade sets out 0.4 s after the strike, at 6 m/s, one figure every 6 m
  path: [20, 25.6],          // a figure from 20 (inside) out to 25.6 along the ledge
  underScore: 30, ringScore: 20, hourScore: 40,
  doves: 20,
  collide: 300, dmg: 6, bumpEvery: 1, // within 300 m of it, it's solid (and its bonuses count)
};
const CLOCK_STONE = ['#e8d9b8', '#e2d1ae', '#ecdfc2', '#dccaa4'], CLOCK_TRIM = '#c9b48a', CLOCK_GOLD = '#ffc83a';
const CLOCK_GREEN = '#5fae9a', CLOCK_NAVY = '#24305e', CLOCK_CREAM = '#fff4d8', CLOCK_BRASS = ['#c8963a', '#d8a84a', '#b8862c'];
const CLOCK_CHIME = [523, 659, 784, 587]; // C E G D: an original little four-note call

// Meteor Belt: Cosmo's Comet Café. A chrome roadside diner on the flat top of a huge asteroid (about 250 m across), out
// among the drifting rocks. A giant frosted donut sign sways on its pole, its ring of bulbs chasing; party lights are
// strung from the diner to the pole; a giant coffee cup on the roof puffs steam rings that rise and turn to face you; a
// little rocket lifts off its pad, loops round the café and lands again; bubble cars drive round the rim road; seven
// moonlets (rocks with blinking beacons, and two tumbling mini donuts) orbit it; glowing crystals stud its flanks; a
// radar dish turns and a neon comet flickers over the door. Through the donut is +30 once; through a steam ring is +10,
// up to three. All of it is solid but the steam, and the belt's rocks bounce off it.
export const CAFE = {
  scale: 1.8,                 // everything below is in its own units, built and solid at this scale (so 140 m of rock is 252 m)
  near: 750, far: 1050, side: 0.3, drop: 1900, below: 78, // ahead in the haze (metres), its top 78 units under you (its donut at your height)
  rock: [70, 40, 10],         // the asteroid: its half-width, its half-height and how far its middle sits under its flat top
  rim: [61, 12],              // boulders and lamps round the top's rim: how far out, how many of each
  road: [50, 55, 10, 3],      // the rim road: inner and outer edge, its cars' speed (units/s) and how many
  moons: [100, 14, 0.1, 7],   // the moonlets orbiting it: how far out, how high, how fast (rad/s), how many
  diner: [-30, 6, -26, -12, 8, 7], // the diner car: x from/to, z from/to, its walls' height and its barrel roof's radius
  cup: [-8, -19, 13, 23, 5.6, 4.6], // the giant coffee cup on its roof: x, z, bottom, top, top and bottom radius
  dish: [-24, -19, 3.2],      // the radar dish on its roof: x, z and its radius
  pole: [34, -6, 53.6, 1.4],  // the donut sign's pole: x, z, its top and its radius
  donut: [78, 16, 6.5, 6.9],  // the donut: its middle's height, its ring's radius, the dough's and the frosting's thickness
  frame: [24.2, 0.8, 0.3, 14], // the ring of lights round it: radius, thickness; how far it sways (rad), and how slowly (s)
  pad: [-24, 22, 13, 1.2],    // the landing pad: x, z, radius and height
  ship: [3.2, 18, 125],       // the rocket: its radius and height, and its loop's height (round the café, through the pad's spot)
  shipCycle: [30, 9, 11, 15, 23, 27], // parked; fires up at 9 s; lifts off at 11, up by 15; round the loop until 23; down by 27
  ring: [3, 9, 7, 4, 2.5, 9, 0.14], // a steam ring every 3 s, lasting 9 s, rising 7 m/s (up to your height) and drifting 4 m/s your way, 2.5 to 9 m across its middle, its puff that thick
  rover: [-42, -4],           // the parked bubble car
  donutScore: 30, ringScore: 10, ringsMost: 3, moonScore: 5, // (+5 once through each little donut moonlet)
  minis: [6, 1.9],            // the little donut moonlets: ring radius and tube (a hole you can fly through)
  tip: 330, collide: 300, dmg: 6, bumpEvery: 1, // (tip and collide in its own units)
};
const CAFE_ROCK = ['#8a7a6c', '#7a6e64', '#968676', '#6e6560'], CAFE_DUST = ['#cbb89c', '#c4b294', '#d2c0a4'];
const CAFE_CHROME = '#dfe6ee', CAFE_TEAL = '#3cc8c8', CAFE_RED = '#e8434f', CAFE_PINK = '#ff7fb8', CAFE_DOUGH = '#e2a35a';
const CAFE_SPRINKLES = ['#fff27a', '#7ad8ff', '#ffffff', '#8aff8a', '#ff9a3a', '#c98aff'];
const CAFE_BLINK = ['#ff5a5a', '#5a1a1a', '#ffffff', '#2a8a6a'].map((c) => new THREE.Color(c)); // the cars' and beacons' lights, on and off
const CAFE_DING = [784, 988, 1175, 1568]; // G B D G: a bright little diner bell

// Grumbleglobe: the Grumble Bowl. A big stadium on a flat-topped rock, out in the sky to one side of the planet,
// packed with hundreds of little round star-folk who came to watch you take it on. Its horseshoe of bleachers opens
// toward the planet; the crowd bobs and does the wave; a scoreboard at the back shows the planet's frowning face and
// its health bar draining as you fight; four light towers sweep their lamps; a striped blimp trails a banner round
// over the stands; a giant golden trophy turns in the middle. Every gadget you break sets off fireworks, a cheer and a
// wave, and when the planet bursts the whole bowl goes wild. Buzz low over the crowd: +20 once (a cheer every time);
// fly under the scoreboard between its legs: +30 once (a fanfare every time). The rock, the stands, the board, the
// towers, the blimp and the trophy are solid.
export const BOWL = {
  off: 600, below: 70,        // with the planet up: 600 m out to its side, its top 70 m under the planet's middle
  near: 700, far: 1000, side: 0.3, drop: 1900, // with no planet: ahead of you in the haze, its top 70 m under you
  rock: [125, 60, 15],        // the rock: its half-width, its half-height and how far its middle sits under its flat top
  stand: [50, 8, 4, 2.6, 60], // the bleachers: inner radius, tiers, each tier's depth and rise; the open side's half-angle (°)
  wall: [1.5, 3],             // the back wall: its thickness, and how far it stands over the top tier
  fans: 3.6, sections: 12,    // a fan every 3.6 m along each tier; the stands in this many sections (they do the wave)
  board: [-97, 18, 40, 46, 24, 2.5], // the scoreboard: z, its legs' x (±), the board's bottom, width, height and depth
  towers: [100, 155, 98, 56], // the light towers: two angles from the open side's middle (° each side), how far out, how high
  blimp: [62, 72, 0.12, 13, 6.5], // the blimp: its loop's radius and height, speed (rad/s), half-length and radius
  trophy: 0.25,               // the trophy in the middle turns this fast (rad/s)
  mortars: [8, 92],           // firework mortars round the rim: how many, how far out
  crowdScore: 20, boardScore: 30, buzzCd: 6, waveEvery: 11,
  tip: 520, collide: 340, dmg: 6, bumpEvery: 1,
};
const BOWL_ROCK = ['#8a7f9a', '#7a7090', '#958aa6', '#6e6684'], BOWL_DUST = ['#c9bfd6', '#c2b8d0', '#d0c6dc'];
const BOWL_SEATS = ['#ff7fb8', '#3cc8c8', '#ffd23a', '#9a7aff', '#ff9a3a', '#5ad87a'];
const BOWL_FANS = ['#ff9ad0', '#7ad8ff', '#ffe27a', '#b89aff', '#8aff9a', '#ffb07a', '#ff7a7a', '#7affe0'];
const BOWL_GOLD = '#ffc83a', BOWL_PINK = '#ff7fb8', BOWL_WHITE = '#f4f2fa';
const BOWL_BLINK = ['#fff3b0', '#6a5a40', '#ff9ad0', '#5a3048'].map((c) => new THREE.Color(c)); // the board's bulbs, on and off
const BOWL_LIT = ['#7ad8ff', '#2a2a40', '#ff9a3a', '#7a7a92', '#ffffff', '#ffe9a0'].map((c) => new THREE.Color(c)); // the moon dots, the planet's icon and the lamps
const BOWL_FANFARE = [523, 659, 784, 1047]; // C E G C: ta-da
const BOWL_DUSTPUFF = { colors: ['#c9bfd6', '#b8afc8'], speed: 5, life: 0.8, size: 2.5, gravity: 0, drag: 0.6 }; // a rock bouncing off it
const BOWL_TRAIL = { colors: ['#fff2a0', '#ffb060'], speed: 3, life: 0.5, size: 1.6, gravity: -4, drag: 1 }; // a rising firework's sparks
const BOWL_POPS = [['#ff7fb8', '#ffffff', '#ffd23a'], ['#7ad8ff', '#ffffff', '#b89aff'], ['#ffd23a', '#ff9a3a', '#ffffff'], ['#8aff9a', '#7affe0', '#ffffff']];


// Planet Pebble: the Pebble Carousel. A giant merry-go-round on a stone plinth in the meadow, rising over the little
// planet's close horizon as you come. Under a striped canopy with a scalloped, bulb-lit valance, twenty-six big friendly
// riders (flying pigs, ducks, snails and frogs) go round on candy-striped poles, bobbing up and down; a pipe organ on
// the centre column puffs as it plays a little waltz; pennants fly round the rim, and a tiny copy of the planet turns on
// the crown. Fly under the canopy, between the riders, in one side and out the other: +30 once (a toot every time).
// A brass ring hangs from a post at its front, its hole facing the way you come: fly through it for +20 once (a chime
// every time; a new one a few seconds later), and on under the canopy. Bumping a pole, a rider or the ceiling under the
// canopy is a soft boing (no harm): the riders are friendly. The plinth, the deck, the column, the canopy, the poles, the riders, the crown, the lamp posts and the
// ring post are solid. Trees and props under its footprint are cleared away while it stands.
export const CAROUSEL = {
  near: 500, far: 800, side: 0.35, drop: 1400, wait: 15, // ahead of you once you've been flying 15 s (the runway's clear)
  miss: 16, level: 60, blend: 50, // after 16 tries (8 s) with no flat meadow, a dry spot this rough at most is levelled, blending out over 50 m
  slope: 10, base: 12,        // the ground may rise and fall this much under it; its plinth reaches this far down
  plinth: [62, 2.5, 59, 4],   // the stone plinth: radius and top, then its upper step's radius and top
  deck: [56, 5.5],            // the turning deck: radius and top
  core: 14,                   // the centre column (and its organ pipes) within this radius
  rings: [[44, 16, 1], [30, 10, 0.8]], // riders: how far out, how many, how big
  ride: [10, 15, 3.4],         // a rider's middle bobs between these heights, once every 3.4 s
  ceil: 32, rim: [60, 40], peak: 62, // the canopy: the bottom of its scallops, its rim's radius and height, its peak
  crown: [6, 58, 66], globe: [5, 75], // the crown's drum (radius, bottom, top); the little planet on top (radius, height)
  spin: 0.12,                 // the deck turns this fast (rad/s)
  ring: [0.4, 66, 27, 6, 0.8, 4, 8], // the brass ring: its angle off your side, how far out and how high, its radius and thickness; a new one after 4 s; its post this far beside it
  lamps: [70, 10],            // lamp posts round it: how far out, how many
  hide: 80,                   // props within this of its middle are cleared while it stands
  underScore: 30, ringScore: 20,
  tune: 0.34, hear: 450,      // the waltz: a note this often (s), heard within 450 m (in D, the planet's key)
  tip: 600, collide: 300, dmg: 6, bumpEvery: 1,
};
const CAR_STONE = ['#c9c2d6', '#bdb5cc', '#d4cde0'], CAR_GOLD = '#ffc83a', CAR_PINK = '#ff7fb8', CAR_CREAM = '#fff0c8';
const CAR_TEAL = '#3cc8c8', CAR_RED = '#e8484a', CAR_DARK = '#2a2236';
const CAR_BLINK = ['#fff3b0', '#6a5a40', '#ff9ad0', '#5a3048'].map((c) => new THREE.Color(c)); // the valance bulbs, on and off
// An original little waltz in C (0 is a rest), three notes a bar, with an oom-pah bass on each bar's first beat.
const CAR_TUNE = [392, 523, 659, 784, 659, 523, 587, 698, 880, 784, 0, 0, 698, 587, 494, 523, 659, 784, 698, 587, 494, 523, 0, 0].map((f) => f * 1.1225); // (up a tone: D, the planet's own key)
const CAR_BASS = [131, 131, 147, 196, 196, 131, 196, 131].map((f) => f * 1.1225);
const CAR_PUFF = { colors: ['#ffd6ec', '#d6f4ff', '#fff3b0'], speed: 2.5, life: 0.9, size: 1.4, gravity: 1.5, drag: 1 };
const CAR_TOOT = [523, 659, 784, 1047, 784, 1047];

// Ringworld: the Spinkeeper. The giant brass gyroscope that keeps the ring turning, on a stone pedestal in the meadow.
// A brass yoke turns on the pedestal's turntable; in it the outer ring tumbles on its pins, in that the middle ring, in
// that the inner one, each on its own axis at right angles to the last (a real gimbal: every part only ever sweeps its
// own shell, so nothing passes through anything). Chasing bulbs run round the rings, little planets ride them spinning
// in place, and the pedestal's gears tick as it goes. Every half a minute the bulbs count in, an arpeggio rises, the
// rings ease to a stop all lined up, their open middle facing you, and hold there with a chord: fly through the middle
// then for +40 once ("Spot on!", the chord every time). Get through the middle while it tumbles, touching nothing, for
// +25 once. The pedestal, yoke, rings and pins are solid (a knock); the little planets are a soft boing. It waits to
// spin up again while you're inside it, and for its first second spinning up a ring only boings. Brass orrery lamps
// stand round it on the grass. Trees and props under it are cleared away while it stands.
export const SPINKEEPER = {
  near: 500, far: 800, side: 0.35, drop: 1400, wait: 15, // ahead of you once you've been flying 15 s
  miss: 16, level: 40, blend: 40, // after 16 tries (8 s) with no flat meadow, a dry spot this rough at most is levelled, blending out over 40 m
  slope: 8, base: 10,          // the ground may rise and fall this much under it; its pedestal reaches this far down
  pedestal: [22, 5, 14, 7],    // the stone drum: radius and top; its brass-banded step: radius and top
  hub: [6, 8.5],               // the turntable the yoke turns on: radius and top
  centre: 44,                  // the gyroscope's middle, this high
  yoke: [36, 1.3],             // the yoke's arc: radius and thickness
  rings: [[31, 1.5], [24, 1.5], [17, 1.5]], // outer, middle and inner ring: radius and thickness
  spins: [0.15, 0.35, 0.5, 0.7], // yoke, outer, middle, inner: how fast they turn (rad/s)
  cycle: [18, 4, 6, 2],        // tumbling, easing into line (the count-in), lined up, spinning up again (s)
  first: 8,                    // the first tumble is this long, so it lines up soon after you see it
  hold: 3,                     // it holds on up to this much longer while you're inside it
  soft: 1,                     // for this long spinning up, a ring is only a boing
  pin: 0.8, planet: 2.3,       // the gimbal pins' thickness; the little planets' size
  lamps: [52, 8],              // orrery lamps round it: how far out, how many
  hide: 60,                    // props within this of its middle are cleared while it stands
  heart: 15,                   // its open middle: through this far from the centre (inside every ring) counts
  alignScore: 40, threadScore: 25,
  tick: 0.6, hear: 450,        // the gears tick this often, heard within 450 m
  tip: 600, collide: 300, dmg: 6, bumpEvery: 1.5,
};
const SPK_BRASS = '#d9a441', SPK_DARK = '#9a6a24', SPK_STONE = ['#cfc8b4', '#bfb7a2', '#ddd6c2'];
const SPK_ENAMEL = ['#3cc8c8', '#ff7fb8', '#9a7aff'];
const SPK_BLINK = ['#fff3b0', '#6a5a40', '#9fe8ff', '#3a5060'].map((c) => new THREE.Color(c)); // bulbs, on and off
const SPK_COUNT = [523, 659, 784];           // the count-in: C E G, rising
const SPK_CHORD = [523, 659, 784, 1047];     // lined up: a C chord
const SPK_THREAD = [587, 740, 880, 1175];    // threaded it while it tumbles
const _spkR = new THREE.Matrix4(), _spkP = new THREE.Vector3(), _spkV = new THREE.Vector3(), _spkN = new THREE.Matrix3();

const GUM_COLORS = ['#ff4d8d', '#ffd23a', '#4dc4ff', '#7aff7a', '#b07aff', '#ff8a3a', '#ffffff'];

const _Y = new THREE.Vector3(0, 1, 0), _qb = new THREE.Quaternion(), _qa = new THREE.Quaternion();
const CAPS = ['#ff4dc4', '#7aff5a', '#4de8ff', '#b07aff'];

const _local = new THREE.Vector3(), _col = new THREE.Color(), _col2 = new THREE.Color(), _white = new THREE.Color('#ffffff');
const _m4 = new THREE.Matrix4(), _dir = new THREE.Vector3(), _pos = new THREE.Vector3();
const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _q = new THREE.Vector3(), _Z = new THREE.Vector3(0, 0, 1);
const _cl = new THREE.Vector3(); // the coaster's: where you are, for its riders to wave at
const _eu = new THREE.Euler(0, 0, 0, 'YXZ'), _m4b = new THREE.Matrix4(), _s3 = new THREE.Vector3(); // the gondola's
const SPRAY = ['#ffffff', '#e8f6ff', '#bfe4ff'];
const FIRE = ['#ffd23a', '#ff8a1f', '#ff5a14'];
const SMOKE = ['#3a3030', '#4a4040', '#5a504c'];

export class SetPieces {
  constructor(G) {
    this.G = G;
    this.kind = null;
    this.list = [];
    this.meteors = [];
    this.arches = [];
    this.archT = 0;
    this.iceMats = null; // the ice arches' materials, made with the first arch
    this.whales = [];
    this.whaleT = 0;
    this.whaleSkin = new THREE.MeshLambertMaterial({ color: '#3f5f80', flatShading: true });
    this.whaleBelly = new THREE.MeshLambertMaterial({ color: '#d8e0e8', flatShading: true });
    this.whaleEye = new THREE.MeshBasicMaterial({ color: '#1d1d22' });
    this.whaleBody = new THREE.SphereGeometry(1, 12, 8);
    this.whaleTail = new THREE.ConeGeometry(1, 1, 8);
    this.whaleTail.rotateX(-Math.PI / 2); // points back along -z
    this.whaleFluke = new THREE.BoxGeometry(1, 1, 1);
    this.mill = null;
    this.millT = 0;
    this.millTip = false;
    this.millMats = null; // made with the first mill, so a run that never meets one never builds them
    this.trestle = null;
    this.trestleT = 0;
    this.trestleTip = false;
    this.trestleMats = null; // made with the first trestle, like the mill's
    this.gum = null;
    this.gumT = 0;
    this.gumTip = false;
    this.gumBumpTip = false;
    this.gumMats = null; // made with the first machine, like the mill's
    this.caravan = null;
    this.caravanT = 0;
    this.caravanTip = false;
    this.caravanMats = null; // made with the first caravan, like the mill's
    this.barn = null;
    this.barnT = 0;
    this.barnWait = 0;
    this.barnTip = false;
    this.barnMats = null; // made with the first barn, like the mill's
    this.can = null;
    this.canT = 0;
    this.canTip = false;
    this.canMats = null; // made with the first can, like the mill's
    this.flock = null;
    this.flockT = 0;
    this.flockParts = null; // the flamingo's shared parts and material, made with the first flock
    this.harp = null;
    this.harpT = 0;
    this.harpTip = false;
    this.harpBumpTip = false;
    this.harpMats = null; // made with the first harp, like the mill's
    this.station = null;
    this.stationT = 0;
    this.stationTip = false;
    this.stationBumpTip = false;
    this.stationMats = null; // made with the first station, like the mill's
    this.neon = null;
    this.neonT = 0;
    this.neonTip = false;
    this.neonBumpTip = false;
    this.neonMats = null; // made with the first gate, like the mill's
    this.balloon = null; this.balloonT = 0; this.balloonTip = false; this.balloonBumpTip = false; this.balloonBoingTip = false;
    this.balloonMats = null; // made with the first balloon
    this.jelly = null; this.jellyT = 0; this.jellyTip = false; this.jellyBoingTip = false; this.jellyStingTip = false;
    this.jellyMats = null; // made with the first jelly
    this.wreck = null; this.wreckT = 0; this.wreckTip = false;
    this.wreckMats = null; // made with the first wreck
    this.saucer = null; this.saucerT = 0; this.saucerTip = false; this.saucerBeamTip = false;
    this.saucerMats = null; // made with the first saucer
    this.coaster = null; this.coasterT = 0; this.coasterTip = false; this.coasterMiss = 0;
    this.coasterMats = null; this.coasterTrack = null; // made with the first coaster
    this.gondola = null; this.gondolaT = 0; this.gondolaTip = false;
    this.gondolaMats = null; // made with the first gondola
    this.giant = null; this.giantT = 0; this.giantTip = false; this.giantShutTip = false; this.giantMiss = 0; this.giantBest = null;
    this.giantMats = null; // made with the first giant
    this.geode = null; this.geodeT = 0; this.geodeMiss = 0; this.geodeTip = false;
    this.geodeMats = null; // made with the first geode
    this.clock = null; this.clockT = 0; this.clockMiss = 0; this.clockTip = false;
    this.clockMats = null; // made with the first clock tower
    this.cafe = null; this.cafeT = 0; this.cafeTip = false; this.cafeLandTip = false;
    this.cafeMats = null; // made with the first café
    this.bowl = null; this.bowlT = 0; this.bowlTip = false; this.bowlLandTip = false;
    this.bowlMats = null; // made with the first bowl
    this.carousel = null; this.carT = 0; this.carWait = 0; this.carouselTip = false; this.carMiss = 0;
    this.spinkeeper = null; this.spkT = 0; this.spkWait = 0; this.spinkeeperTip = false; this.spkMiss = 0; this.spkMats = null; // Ringworld's gyroscope
    this.carMats = null; // made with the first carousel
    this.shrooms = [];
    this.shroomT = 0;
    this.liftT = 0;
    this.stemGeo = new THREE.CylinderGeometry(0.75, 1, 1, 10);
    this.stemGeo.translate(0, 0.5, 0);
    this.capGeo = new THREE.SphereGeometry(1, 18, 8, 0, Math.PI * 2, 0, Math.PI / 2);
    this.gillGeo = new THREE.CircleGeometry(1, 18);
    this.gillGeo.rotateX(Math.PI / 2); // faces down
    this.spotGeo = new THREE.SphereGeometry(1, 6, 4);
    this.stemMat = new THREE.MeshLambertMaterial({ color: '#efe6d6', flatShading: true });
    this.gillMat = new THREE.MeshLambertMaterial({ color: '#c9b8c8', side: THREE.DoubleSide });
    this.spotMat = new THREE.MeshBasicMaterial({ color: '#fff6e8' });
    this.capMats = CAPS.map((c) => new THREE.MeshLambertMaterial({ color: c, flatShading: true, emissive: c, emissiveIntensity: 0.25 }));
    this.frothGeo = new THREE.CircleGeometry(0.85, 24);
    this.frothGeo.rotateX(-Math.PI / 2);
    this.whaleTip = false;
    this.shroomTip = false;
    this.meteorT = 0;
    this.meteorGeo = new THREE.DodecahedronGeometry(1, 0);
    this.meteorRock = new THREE.MeshLambertMaterial({ color: '#4a3a34', flatShading: true });
    this.meteorCore = new THREE.MeshBasicMaterial({ color: '#ff7a2a', transparent: true, opacity: 0.55, blending: THREE.AdditiveBlending, depthWrite: false });
    this.ringGeo = new THREE.RingGeometry(0.82, 1, 32);
    this.ringGeo.rotateX(-Math.PI / 2);
    this.tip = false;
    this.rock = new THREE.MeshLambertMaterial({ color: '#2e2426', flatShading: true });
    this.rock2 = new THREE.MeshLambertMaterial({ color: '#3c2e2c', flatShading: true });
    this.coneGeo = new THREE.ConeGeometry(16, 22, 7, 1, true);
    this.lipGeo = new THREE.CylinderGeometry(5.2, 7, 3, 7, 1, true);
    this.mouthGeo = new THREE.CircleGeometry(5, 10);
    this.bumpGeo = new THREE.DodecahedronGeometry(1, 0);
    // The fire jet: scaled by GEYSER.radius (what you see is about what scorches). It flares out a little as it rises,
    // and its vertex colours (flameColors, redrawn while any vent blows) fade it from white-hot at the crater to nothing
    // at the top, with flame tongues streaming up it, so it reads as a jet of flame rather than a lit tube. Vertex
    // colours, not a texture: a texture rolls Math.random for its id, which would shift every seeded roll after it.
    this.pillarGeo = new THREE.CylinderGeometry(1.2, 0.65, 1, 24, 12, true);
    this.pillarGeo.translate(0, 0.5, 0); // grows up from its base
    const pos = this.pillarGeo.attributes.position;
    this.flameAt = []; // per vertex: height 0..1 and angle round the jet
    for (let k = 0; k < pos.count; k++) this.flameAt.push(pos.getY(k), Math.atan2(pos.getZ(k), pos.getX(k)));
    this.pillarGeo.setAttribute('color', new THREE.Float32BufferAttribute(new Float32Array(pos.count * 3), 3));
    this.flameColors(0);
  }

  // Paint the fire jet's flame tongues for time t: bright streaks that wind upward, white-hot low, orange, then dark red
  // fading to nothing at the top. Additive, so dark is see-through.
  flameColors(t) {
    const col = this.pillarGeo.attributes.color, c = col.array, at = this.flameAt;
    for (let k = 0, n = col.count; k < n; k++) {
      const h = at[2 * k], a = at[2 * k + 1];
      const tongue = 0.5 + 0.3 * Math.sin(a * 5 + h * 7 - t * 9) + 0.2 * Math.sin(a * 3 - h * 11 - t * 13 + 1.7);
      const b = Math.pow(1 - h, 1.4) * (0.3 + 0.7 * tongue);
      c[3 * k] = Math.min(1, b * 1.5); c[3 * k + 1] = Math.min(1, b * b * 1.1); c[3 * k + 2] = 0.35 * b * b * b;
    }
    col.needsUpdate = true;
  }

  // The current zone's set piece (null removes them all). Every zone entry starts afresh: the land under the old vents
  // was just reseeded, even when it's the same zone again (developer menu).
  configure(kind) {
    this.kind = kind || null;
    while (this.list.length) this.remove(this.list.length - 1);
    this.dropCastle();
    this.siteT = 0;
    while (this.meteors.length) this.dropMeteor(0);
    this.meteorT = rand(...METEOR.first);
    while (this.arches.length) this.dropArch(0);
    this.archT = 0;
    while (this.whales.length) this.dropWhale(0);
    this.whaleT = rand(...WHALE.first);
    this.dropMill();
    this.millT = 0;
    this.dropTrestle();
    this.trestleT = 0;
    this.dropGumball();
    this.gumT = 0;
    this.dropCaravan();
    this.caravanT = 0;
    this.dropBarn();
    this.barnT = 0;
    this.barnWait = BARN.wait;
    this.dropCan();
    this.canT = 0;
    this.dropFlock();
    this.flockT = 0;
    this.dropHarp();
    this.harpT = 0;
    this.dropStation();
    this.stationT = 0;
    this.dropNeon();
    this.neonT = 0;
    this.dropBalloon();
    this.balloonT = 0;
    this.dropJelly();
    this.jellyT = 0;
    this.dropWreck();
    this.wreckT = 0;
    this.dropSaucer();
    this.saucerT = 0;
    this.dropCoaster();
    this.coasterT = 0; this.coasterMiss = 0;
    this.dropGondola();
    this.gondolaT = 0;
    this.dropGiant(); this.giantT = 0; this.giantMiss = 0; this.giantBest = null;
    this.dropGeode(); this.geodeT = 0; this.geodeMiss = 0;
    this.dropClock(); this.clockT = 0; this.clockMiss = 0;
    this.dropCafe(); this.cafeT = 0;
    this.dropBowl(); this.bowlT = 0;
    this.dropCarousel(); this.carT = 0; this.carWait = CAROUSEL.wait; this.carMiss = 0;
    this.dropSpinkeeper(); this.spkT = 0; this.spkWait = SPINKEEPER.wait; this.spkMiss = 0;
    while (this.shrooms.length) this.dropShroom(0);
    this.shroomT = 0;
    this.liftT = 0;
  }

  get geysers() { return this.kind === 'geysers' ? this.list : []; }

  // Dry rock high enough above the lava sea, or null.
  ground(x, z) {
    const h = this.G.terrain.surfaceHeight(x, z), sea = this.G.world.seaLevel;
    return h >= sea + GEYSER.dry ? h : null;
  }

  spawnGeyser(x, z, h) {
    const g = new THREE.Group();
    g.position.set(x, h - 4, z); // sunk a little so it sits on a slope
    const cone = new THREE.Mesh(this.coneGeo, this.rock);
    cone.position.y = 11;
    cone.scale.set(1, 1, 1);
    g.add(cone);
    const lip = new THREE.Mesh(this.lipGeo, this.rock2);
    lip.position.y = 21.5;
    g.add(lip);
    for (let k = 0; k < 5; k++) { // a few boulders round the foot
      const b = new THREE.Mesh(this.bumpGeo, k % 2 ? this.rock : this.rock2);
      const a = (k / 5) * Math.PI * 2 + rand(-0.3, 0.3), r = rand(12, 17);
      b.position.set(Math.cos(a) * r, rand(1, 3), Math.sin(a) * r);
      b.scale.setScalar(rand(2.5, 4.5));
      b.rotation.set(rand(0, 6), rand(0, 6), rand(0, 6));
      g.add(b);
    }
    // The crater: a dim orange glow that brightens while it rumbles.
    const glow = new THREE.MeshBasicMaterial({ color: '#ff5a14', transparent: true, opacity: 0.55, depthWrite: false });
    const mouth = new THREE.Mesh(this.mouthGeo, glow);
    mouth.rotation.x = -Math.PI / 2;
    mouth.position.y = 22.6;
    g.add(mouth);
    // The pillar: an additive jet of streaming flame under the particles, so the danger reads from far off.
    const fire = new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide });
    const pillar = new THREE.Mesh(this.pillarGeo, fire);
    pillar.position.y = 22.6;
    pillar.scale.set(GEYSER.radius, 0.01, GEYSER.radius);
    pillar.visible = false;
    g.add(pillar);
    g.rotation.y = rand(0, 6);
    this.G.scene.add(g);
    this.list.push({
      group: g, glow, fire, pillar, state: 'idle', t: rand(1, GEYSER.idle[1]), hit: false, close: false,
      mouth: new THREE.Vector3(x, h - 4 + 22.6, z),
    });
  }

  remove(i) {
    const v = this.list[i];
    this.G.scene.remove(v.group);
    v.glow.dispose(); v.fire.dispose();
    this.list.splice(i, 1);
  }

  // Top up the vents out of sight ahead, so the land always has a few on its slopes.
  topUp() {
    if (this.list.length >= GEYSER.count) return;
    const p = this.G.player;
    const f = p.forward.clone().setY(0);
    if (f.lengthSq() < 1e-6) f.set(0, 0, -1);
    f.normalize();
    const side = new THREE.Vector3(-f.z, 0, f.x);
    for (let tries = 0; tries < 6 && this.list.length < GEYSER.count; tries++) {
      const d = rand(GEYSER.near, GEYSER.far), s = rand(-0.8, 0.8) * d;
      const x = p.pos.x + f.x * d + side.x * s, z = p.pos.z + f.z * d + side.z * s;
      const h = this.ground(x, z);
      if (h === null) continue;
      if (this.list.some((v) => (v.mouth.x - x) ** 2 + (v.mouth.z - z) ** 2 < 140 ** 2)) continue; // keep them apart
      this.spawnGeyser(x, z, h);
    }
  }

  update(dt) {
    if (this.kind === 'castle') { this.updateCastle(dt); return; }
    if (this.kind === 'meteors') { this.updateMeteors(dt); return; }
    if (this.kind === 'arches') { this.updateArches(dt); return; }
    if (this.kind === 'whales') { this.updateWhales(dt); return; }
    if (this.kind === 'mushrooms') { this.updateShrooms(dt); return; }
    if (this.kind === 'windmill') { this.updateMill(dt); return; }
    if (this.kind === 'trestle') { this.updateTrestle(dt); return; }
    if (this.kind === 'gumball') { this.updateGumball(dt); return; }
    if (this.kind === 'caravan') { this.updateCaravan(dt); return; }
    if (this.kind === 'barn') { this.updateBarn(dt); return; }
    if (this.kind === 'can') { this.updateCan(dt); return; }
    if (this.kind === 'flock') { this.updateFlock(dt); return; }
    if (this.kind === 'harp') { this.updateHarp(dt); return; }
    if (this.kind === 'station') { this.updateStation(dt); return; }
    if (this.kind === 'neon') { this.updateNeon(dt); return; }
    if (this.kind === 'balloon') { this.updateBalloon(dt); return; }
    if (this.kind === 'jelly') { this.updateJelly(dt); return; }
    if (this.kind === 'wreck') { this.updateWreck(dt); return; }
    if (this.kind === 'saucer') { this.updateSaucer(dt); return; }
    if (this.kind === 'coaster') { this.updateCoaster(dt); return; }
    if (this.kind === 'gondola') { this.updateGondola(dt); return; }
    if (this.kind === 'giant') { this.updateGiant(dt); return; }
    if (this.kind === 'geode') { this.updateGeode(dt); return; }
    if (this.kind === 'clock') { this.updateClock(dt); return; }
    if (this.kind === 'cafe') { this.updateCafe(dt); return; }
    if (this.kind === 'bowl') { this.updateBowl(dt); return; }
    if (this.kind === 'carousel') { this.updateCarousel(dt); return; }
    if (this.kind === 'spinkeeper') { this.updateSpinkeeper(dt); return; }
    if (this.kind !== 'geysers') return;
    const G = this.G, p = G.player;
    if (!G.terrain.stale) this.topUp(); // not while a new land is still forming under the fog bank
    if (this.list.some((v) => v.state === 'blast')) this.flameColors(G.time); // the flame tongues stream up every jet
    for (let i = this.list.length - 1; i >= 0; i--) {
      const v = this.list[i];
      const dx = v.mouth.x - p.pos.x, dz = v.mouth.z - p.pos.z;
      if (dx * dx + dz * dz > GEYSER.drop ** 2) { this.remove(i); continue; }
      v.t -= dt;
      if (v.state === 'idle') {
        v.glow.opacity = 0.45 + 0.1 * Math.sin(G.time * 1.3 + i);
        if (v.t <= 0) { v.state = 'rumble'; v.t = GEYSER.rumble; }
      } else if (v.state === 'rumble') {
        const k = 1 - v.t / GEYSER.rumble;
        v.glow.opacity = 0.55 + 0.4 * k;
        // Particle counts are per second (emit rounds a fraction up by chance), so the density doesn't follow the frame rate.
        G.fx.emit(v.mouth, 15 * dt, { colors: SMOKE, speed: 4, up: 14, life: 1.6, size: 10, drag: 0.8 });
        G.fx.emit(v.mouth, 18 * k * dt, { colors: FIRE, speed: 10, up: 22, life: 0.7, size: 3, gravity: -30 });
        if (v.t <= 0) { v.state = 'blast'; v.t = GEYSER.blast; v.hit = false; v.close = false; v.pillar.visible = true; }
      } else if (v.state === 'blast') {
        const age = GEYSER.blast - v.t, grow = Math.min(1, age / 0.35), fade = Math.min(1, v.t / 0.5);
        const flick = Math.sin(G.time * 23 + i * 1.7), w = GEYSER.radius * (1 + 0.06 * Math.sin(G.time * 17 + i));
        v.pillar.scale.set(w, GEYSER.height * grow * (1 + 0.04 * flick), w);
        v.pillar.rotation.y += dt * 1.3;
        v.fire.opacity = (0.6 + 0.1 * flick) * fade;
        v.glow.opacity = 0.95;
        G.fx.emit(v.mouth, 90 * dt, { colors: FIRE, speed: 9, up: GEYSER.height * 0.75, life: 1.1, size: 8, drag: 0.5 });
        G.fx.emit(v.mouth, 12 * dt, { colors: SMOKE, speed: 6, up: GEYSER.height * 0.6, life: 1.8, size: 13, drag: 0.6 });
        this.touch(v, grow * fade);
        if (v.t <= 0) { v.state = 'idle'; v.t = rand(...GEYSER.idle); v.pillar.visible = false; v.fire.opacity = 0; }
      }
    }
  }

  // The player against one erupting pillar: inside it scorches (once per eruption), close beside it is a near miss.
  touch(v, strength) {
    const G = this.G, p = G.player;
    if (p.dead || strength < 0.3) return;
    const up = p.pos.y - v.mouth.y;
    if (up < -4 || up > GEYSER.height * strength + 6) return;
    const r = Math.hypot(p.pos.x - v.mouth.x, p.pos.z - v.mouth.z);
    if (r < GEYSER.radius + (p.sizeScale || 1)) {
      if (v.hit) return;
      v.hit = true;
      p.damage(GEYSER.dmg);
      G.fx.emit(p.pos, 20, { colors: FIRE, speed: 25, life: 0.6, size: 5 });
      if (!this.tip) { this.tip = true; G.ui.notify('Fire geysers scorch! Watch for a glowing, smoking crater and fly round it.', 'warn', 4, 1); }
    } else if (r < GEYSER.nearMiss && !v.close && !v.hit) {
      v.close = true;
      G.score += GEYSER.nearScore;
      G.fx.popText(p.pos.clone().setY(p.pos.y + 6), `+${GEYSER.nearScore} Toasty!`);
    }
  }

  // ---- Princess Kingdom: the castle ------------------------------------------------------------------------------
  // One huge fairy-tale castle at a time, out ahead of you: a square of pink curtain walls with a round tower at each
  // corner, a tall keep in the middle and a gate in the front wall. The stone is solid (a bump costs a little hull and
  // shoves you clear, it never wrecks the plane); flying in through the gate is a "Royal welcome!" bonus, once.

  get castleInfo() { return this.castle; }

  dropCastle() {
    const c = this.castle;
    if (!c) return;
    this.G.scene.remove(c.group);
    c.group.traverse((o) => { if (o.isMesh) o.geometry.dispose(); });
    for (const m of c.mats) m.dispose();
    this.castle = null;
  }

  placeCastle() {
    const p = this.G.player, f = p.forward.clone().setY(0);
    if (f.lengthSq() < 1e-6) f.set(0, 0, -1);
    f.normalize();
    for (let tries = 0; tries < 6; tries++) {
      const d = rand(CASTLE.near, CASTLE.far), s = rand(-0.5, 0.5) * d;
      const x = p.pos.x + f.x * d - f.z * s, z = p.pos.z + f.z * d + f.x * s;
      // The footprint's corners and middle: on dry ground, and not on a steep hillside.
      const hs = [[0, 0], [1, 1], [1, -1], [-1, 1], [-1, -1]].map(([a, b]) => this.G.terrain.surfaceHeight(x + a * CASTLE.half, z + b * CASTLE.half));
      const lo = Math.min(...hs), hi = Math.max(...hs);
      if (lo < this.G.world.seaLevel + 2 || hi - lo > CASTLE.slope) continue;
      // Face the gate back toward where you're coming from, so the way in is the first thing you see, and make sure
      // the ground in front of the gate is level with it (not burying the way in, nor leaving it on stilts).
      const y = (lo + hs[0]) / 2, yaw = Math.atan2(p.pos.x - x, p.pos.z - z), gz = CASTLE.half + 12;
      if (Math.abs(this.G.terrain.surfaceHeight(x + Math.sin(yaw) * gz, z + Math.cos(yaw) * gz) - y) > 6) continue;
      this.buildCastle(x, y, z, yaw);
      return;
    }
  }

  buildCastle(x, y, z, yaw) {
    const g = new THREE.Group(), mats = [];
    const mat = (color, o = {}) => { const m = o.basic ? new THREE.MeshBasicMaterial({ color, transparent: true, opacity: o.opacity ?? 1, side: o.side ?? THREE.FrontSide, depthWrite: !o.basic }) : new THREE.MeshLambertMaterial({ color, flatShading: true }); mats.push(m); return m; };
    const stone = mat('#f2d8e4'), stone2 = mat('#e6c2d4'), roof = mat('#d9649e'), roof2 = mat('#b84f86'), gold = mat('#f0c860');
    const glass = mat('#ffe6a8', { basic: true, opacity: 0.75 }), flagM = mat('#ff7fb8', { basic: true, side: THREE.DoubleSide });
    const add = (geo, m, px, py, pz, ry = 0) => { const o = new THREE.Mesh(geo, m); o.position.set(px, py, pz); o.rotation.y = ry; g.add(o); return o; };
    const C = CASTLE, H = C.half, W = C.wallH, T = C.wallT, B = C.base; // walls go down B below the ground, for slopes
    const solids = [], flags = [];
    const box = (cx, cz, sx, sz, top, bottom = -B) => solids.push({ box: true, x0: cx - sx / 2, x1: cx + sx / 2, z0: cz - sz / 2, z1: cz + sz / 2, y0: bottom, y1: top });
    const crenels = (len, px, pz, alongX, top) => { // little battlements along a wall top
      for (let t = -len / 2 + 3; t < len / 2 - 2; t += 7) add(new THREE.BoxGeometry(3.4, 3.4, T + 0.6), stone2, alongX ? px + t : px, top + 1.7, alongX ? pz : pz + t, alongX ? 0 : Math.PI / 2);
    };
    // Curtain walls. The front one (+z, the gate side) is two halves and a lintel over the gate.
    const gw = C.gateW, gh = C.gateH, side = (2 * H - gw) / 2;
    for (const sx of [-1, 1]) {
      const cx = sx * (gw / 2 + side / 2);
      add(new THREE.BoxGeometry(side, W + B, T), stone, cx, (W - B) / 2, H); box(cx, H, side, T, W);
    }
    add(new THREE.BoxGeometry(gw, W - gh, T), stone, 0, (W + gh) / 2, H); box(0, H, gw, T, W, gh);
    add(new THREE.BoxGeometry(gw + 6, 2.4, T + 1.6), gold, 0, gh + 1.2, H); // gilded arch line over the gate
    crenels(2 * H, 0, H, true, W);
    add(new THREE.BoxGeometry(2 * H, W + B, T), stone, 0, (W - B) / 2, -H); box(0, -H, 2 * H, T, W); crenels(2 * H, 0, -H, true, W);
    for (const sx of [-1, 1]) { add(new THREE.BoxGeometry(T, W + B, 2 * H), stone, sx * H, (W - B) / 2, 0); box(sx * H, 0, T, 2 * H, W); crenels(2 * H, sx * H, 0, false, W); }
    // Towers: round, with a pointed roof, a gold finial and a pennant.
    const tower = (tx, tz, r, h, rm) => {
      add(new THREE.CylinderGeometry(r, r * 1.08, h + B, 10), stone, tx, (h - B) / 2, tz);
      add(new THREE.CylinderGeometry(r * 1.18, r * 1.18, 3, 10), stone2, tx, h + 1.5, tz);
      add(new THREE.ConeGeometry(r * 1.3, r * 3.2, 10), rm, tx, h + 3 + r * 1.6, tz);
      add(new THREE.SphereGeometry(1.4, 6, 4), gold, tx, h + 3 + r * 3.2 + 0.8, tz);
      const pole = h + 3 + r * 3.2 + 1.6;
      add(new THREE.CylinderGeometry(0.25, 0.25, 7, 4), gold, tx, pole + 3.5, tz);
      const fl = add(new THREE.PlaneGeometry(7, 3.2), flagM, tx + 3.6, pole + 5.4, tz);
      flags.push({ mesh: fl, phase: rand(0, 6), x: tx });
      for (let k = 0; k < 3; k++) { // a ring of warm windows, faint
        const a = (k / 3) * Math.PI * 2 + 0.5, wy = h * (0.45 + 0.2 * k);
        add(new THREE.BoxGeometry(1.6, 3, 0.4), glass, tx + Math.sin(a) * (r + 0.1), wy, tz + Math.cos(a) * (r + 0.1), a);
      }
      solids.push({ x: tx, z: tz, r: r * 1.15, y0: -B, y1: h + 3 + r * 2.2 }); // the roof's lower half counts too
    };
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) tower(sx * H, sz * H, C.towerR, C.towerH, roof);
    for (const sx of [-1, 1]) tower(sx * (gw / 2 + 5), H + 1, 6, W + 12, roof2); // the gatehouse towers
    // The keep in the courtyard: a big block with its own tall tower.
    const K = C.keep;
    add(new THREE.BoxGeometry(K, C.keepH + B, K), stone2, 0, (C.keepH - B) / 2, H * C.keepZ); box(0, H * C.keepZ, K, K, C.keepH);
    crenels(K, 0, H * C.keepZ + K / 2, true, C.keepH);
    tower(0, H * C.keepZ, 10, C.keepH + 40, roof);
    g.position.set(x, y, z);
    g.rotation.y = yaw;
    this.G.scene.add(g);
    this.castle = { group: g, mats, solids, flags, pos: g.position, yaw, welcomed: false, bumpT: 0, inside: false, prevZ: null };
  }

  // The player in the castle's own frame (gate on +z).
  castleLocal(c, out) {
    const p = this.G.player.pos, dx = p.x - c.pos.x, dz = p.z - c.pos.z, cs = Math.cos(-c.yaw), sn = Math.sin(-c.yaw);
    out.set(dx * cs + dz * sn, p.y - c.pos.y, -dx * sn + dz * cs);
    return out;
  }

  updateCastle(dt) {
    const G = this.G, p = G.player;
    let c = this.castle;
    if (c && Math.hypot(c.pos.x - p.pos.x, c.pos.z - p.pos.z) > CASTLE.drop) { this.dropCastle(); c = null; }
    if (!c) { // look for a site twice a second, not every frame
      if (!G.terrain.stale && (this.siteT = (this.siteT || 0) - dt) <= 0) { this.siteT = 0.5; this.placeCastle(); }
      return;
    }
    for (const f of c.flags) f.mesh.rotation.y = 0.25 * Math.sin(G.time * 2.2 + f.phase); // a lazy flutter
    c.bumpT = Math.max(0, c.bumpT - dt);
    if (p.dead) { c.prevZ = null; return; }
    const L = this.castleLocal(c, _local), r = 2.5 * (p.sizeScale || 1);
    // The gate: crossing the front wall's line inside the opening, heading in.
    const C = CASTLE;
    if (c.prevZ !== null && c.prevZ > C.half && L.z <= C.half && Math.abs(L.x) < C.gateW / 2 && L.y < C.gateH && L.y > -2 && !c.welcomed) {
      c.welcomed = true;
      G.score += C.gateScore;
      G.fx.popText(p.pos.clone().setY(p.pos.y + 6), `+${C.gateScore} Royal welcome!`);
      G.fx.emit(p.pos, 40, { colors: ['#ff9ccf', '#ffffff', '#f0c860'], speed: 22, life: 1.2, size: 4, gravity: -8 });
    }
    c.prevZ = L.z;
    // Solid stone: push out of anything you're inside, with a small knock once a second.
    for (const s of c.solids) {
      if (L.y < s.y0 - r || L.y > s.y1 + r) continue;
      let px = 0, pz = 0;
      if (s.box) {
        if (L.x < s.x0 - r || L.x > s.x1 + r || L.z < s.z0 - r || L.z > s.z1 + r) continue;
        const outs = [[s.x0 - r - L.x, 0], [s.x1 + r - L.x, 0], [0, s.z0 - r - L.z], [0, s.z1 + r - L.z]];
        const top = s.y1 + r - L.y; // over the wall top is a way out too
        let best = outs[0];
        for (const o of outs) if (Math.abs(o[0] + o[1]) < Math.abs(best[0] + best[1])) best = o;
        if (top < Math.abs(best[0] + best[1])) { p.pos.y += top; this.castleLocal(c, L); this.bump(c); continue; }
        [px, pz] = best;
      } else {
        const dx = L.x - s.x, dz = L.z - s.z, d = Math.hypot(dx, dz), rr = s.r + r;
        if (d >= rr) continue;
        const k = d > 1e-3 ? (rr - d) / d : rr;
        px = d > 1e-3 ? dx * k : rr; pz = d > 1e-3 ? dz * k : 0;
      }
      // Back to the world's frame.
      const cs = Math.cos(c.yaw), sn = Math.sin(c.yaw);
      p.pos.x += px * cs + pz * sn; p.pos.z += -px * sn + pz * cs;
      this.castleLocal(c, L);
      this.bump(c);
    }
  }

  bump(c) {
    if (c.bumpT > 0) return;
    c.bumpT = CASTLE.bumpEvery;
    const G = this.G;
    G.player.damage(CASTLE.dmg);
    G.fx.emit(G.player.pos, 18, { colors: ['#f2d8e4', '#e6c2d4', '#ffffff'], speed: 20, life: 0.8, size: 4 });
    if (!this.castleTip) { this.castleTip = true; G.ui.notify('Castle walls are solid! Try the front gate instead.', 'warn', 4, 1); }
  }

  // ---- The Moon and Mars: meteors ---------------------------------------------------------------------------------
  get meteorList() { return this.meteors; }

  // target: where it will land (world x, z); defaults to a spot ahead of the player.
  spawnMeteor(tx, tz) {
    const G = this.G, p = G.player;
    if (tx === undefined) {
      const f = p.forward.clone().setY(0);
      if (f.lengthSq() < 1e-6) f.set(0, 0, -1);
      f.normalize();
      const d = rand(...METEOR.ahead), s = rand(-0.4, 0.4) * d;
      tx = p.pos.x + f.x * d - f.z * s; tz = p.pos.z + f.z * d + f.x * s;
    }
    const ty = G.terrain.surfaceHeight(tx, tz), target = new THREE.Vector3(tx, ty, tz);
    // It comes in at a slant from a random side, so the streak reads against the sky.
    const a = rand(0, Math.PI * 2), slant = 0.55;
    const from = target.clone().add(new THREE.Vector3(Math.cos(a) * METEOR.height * slant, METEOR.height, Math.sin(a) * METEOR.height * slant));
    const vel = target.clone().sub(from).normalize().multiplyScalar(METEOR.speed);
    const size = rand(...METEOR.size);
    const g = new THREE.Group();
    const rock = new THREE.Mesh(this.meteorGeo, this.meteorRock);
    rock.scale.set(size, size * 0.85, size * 1.1);
    g.add(rock);
    const core = new THREE.Mesh(this.meteorGeo, this.meteorCore); // a soft hot glow around it
    core.scale.setScalar(size * 1.35);
    g.add(core);
    g.position.copy(from);
    G.scene.add(g);
    const ringMat = new THREE.MeshBasicMaterial({ color: '#ff9a4a', transparent: true, opacity: 0, depthWrite: false });
    const ring = new THREE.Mesh(this.ringGeo, ringMat);
    ring.position.set(tx, ty + 0.6, tz);
    ring.scale.setScalar(METEOR.blast);
    G.scene.add(ring);
    const total = from.distanceTo(target) / METEOR.speed;
    this.meteors.push({ group: g, rock, pos: g.position, vel, target, size, hp: METEOR.hp, ring, ringMat, t: 0, total, trailAcc: 0 });
    return this.meteors.at(-1);
  }

  dropMeteor(i) {
    const m = this.meteors[i];
    this.G.scene.remove(m.group);
    this.G.scene.remove(m.ring);
    m.ringMat.dispose();
    this.meteors.splice(i, 1);
  }

  updateMeteors(dt) {
    const G = this.G, p = G.player;
    if (!G.terrain.stale && (this.meteorT -= dt) <= 0) {
      this.meteorT = rand(...METEOR.every);
      if (this.meteors.length < METEOR.max && !p.dead) this.spawnMeteor();
    }
    for (let i = this.meteors.length - 1; i >= 0; i--) {
      const m = this.meteors[i];
      m.t += dt;
      m.pos.addScaledVector(m.vel, dt);
      m.rock.rotation.x += 2.1 * dt; m.rock.rotation.z += 1.3 * dt;
      // The landing ring fades in as it comes down (faint, a hint rather than a siren).
      m.ringMat.opacity = 0.35 * Math.min(1, m.t / m.total);
      // A short warm trail, emitted per second.
      G.fx.emit(m.pos, 24 * dt, { colors: ['#ffd23a', '#ff8a1f', '#a05a3a'], speed: 3, life: 0.7, size: m.size * 0.7, drag: 1.5 });
      G.fx.emit(m.pos, 6 * dt, { colors: ['#5a4a44', '#6a5a50'], speed: 2, life: 1.4, size: m.size, drag: 1 });
      if (!p.dead && m.pos.distanceTo(p.pos) < m.size + 3 * (p.sizeScale || 1)) { // rammed
        p.damage(METEOR.dmg);
        G.fx.explosion(m.pos);
        this.dropMeteor(i);
        continue;
      }
      let shot = false;
      for (let b = p.bullets.length - 1; b >= 0; b--) {
        if (p.bullets[b].pos.distanceToSquared(m.pos) < (m.size + 2) ** 2) {
          m.hp -= p.bullets[b].dmg || 1;
          p.removeBullet(b);
          G.fx.sparkle(m.pos, '#ffb070');
          if (m.hp <= 0) { shot = true; break; }
        }
      }
      if (shot) {
        G.score += METEOR.score;
        G.fx.explosion(m.pos);
        G.fx.emit(m.pos, 30, { colors: ['#5a4a44', '#7a6a58', '#ff8a1f'], speed: 35, life: 1.4, size: 4, gravity: -20 });
        G.fx.popText(m.pos.clone(), `+${METEOR.score} Meteor smashed!`);
        G.achievements?.meteor();
        G.audio.explode?.();
        if (!this.meteorTip) { this.meteorTip = true; G.ui.notify('Nice shot! Meteors are worth points if you hit them before they land.', 'info', 4, 1); }
        this.dropMeteor(i);
        continue;
      }
      if (m.pos.y <= m.target.y + m.size * 0.3 || m.t >= m.total) this.impact(i);
    }
  }

  impact(i) {
    const G = this.G, p = G.player, m = this.meteors[i], at = m.target;
    G.terrain.deform(at.x, at.z, ...METEOR.crater);
    G.fx.explosion(at);
    G.fx.emit(at, 60, { colors: ['#8a7a6a', '#6a5a50', '#a89888'], speed: 40, life: 2, size: 9, up: 20, gravity: -15 });
    const d = p.pos.distanceTo(at);
    if (d < 260) { G.shake?.(0.6 * (1 - d / 260), 0.35); G.audio.explode?.(); }
    if (!p.dead && d < METEOR.blast) {
      p.damage(METEOR.dmg);
      if (!this.meteorHitTip) { this.meteorHitTip = true; G.ui.notify('Meteors leave craters! Shoot them down, or steer clear of the glowing rings.', 'warn', 4, 1); }
    }
    this.dropMeteor(i);
  }

  // ---- Frozen Peaks: ice arches -----------------------------------------------------------------------------------
  get archList() { return this.arches; }

  placeArch() {
    const G = this.G, p = G.player, f = p.forward.clone().setY(0);
    if (f.lengthSq() < 1e-6) f.set(0, 0, -1);
    f.normalize();
    for (let tries = 0; tries < 4; tries++) {
      const d = rand(ARCH.near, ARCH.far), s = rand(-0.5, 0.5) * d;
      const x = p.pos.x + f.x * d - f.z * s, z = p.pos.z + f.z * d + f.x * s;
      if (this.arches.some((a) => Math.hypot(a.pos.x - x, a.pos.z - z) < ARCH.apart)) continue;
      // Square on to the way you're flying, so the opening faces you.
      if (this.buildArch(x, z, Math.atan2(f.x, f.z), rand(...ARCH.span), rand(...ARCH.rise))) return;
    }
  }

  // The arches' shared materials, made with the first arch.
  get archMats() {
    if (this.iceMats) return this.iceMats;
    const lam = (color, o = {}) => new THREE.MeshLambertMaterial({ color, flatShading: true, ...o });
    const glow = (color, opacity) => new THREE.MeshBasicMaterial({ color, transparent: true, opacity, blending: THREE.AdditiveBlending, depthWrite: false });
    this.iceMats = {
      shell: lam('#cbeaff', { transparent: true, opacity: 0.72, emissive: '#1a3048' }),
      core: lam('#3a7ad0', { emissive: '#12305a' }),
      frost: lam('#e4f6ff', { emissive: '#203448' }),
      icicle: lam('#9fd4f4', { emissive: '#18405a' }),
      snow: lam('#ffffff', { emissive: '#3a4250' }),
      crystal: lam('#bff4ff', { emissive: '#2a90c8' }),
      fur: lam('#f4f8ff', { emissive: '#2a3040' }),
      face: lam('#7a9ec8'),
      dark: new THREE.MeshBasicMaterial({ color: '#16202e' }),
      white: new THREE.MeshBasicMaterial({ color: '#ffffff' }),
      glint: glow('#ffffff', 0),
      glow,
    };
    return this.iceMats;
  }

  // An arch centred on (x, z), its opening facing along yaw: legs at local x = +-(R + t), the curve's centre at local
  // height `spring` (above the higher leg's ground), radius R + t through the middle of the ice. Most of the ice is
  // merged into one mesh per material; the halo, the aurora, the frost heart, the glint and the yeti move.
  buildArch(x, z, yaw, span, rise) {
    const G = this.G, t = ARCH.thick, R = span / 2 + t, cs = Math.cos(yaw), sn = Math.sin(yaw);
    const legGround = [-1, 1].map((k) => G.terrain.surfaceHeight(x + k * R * cs, z - k * R * sn));
    const base = Math.min(...legGround), spring = Math.max(...legGround) + rise - base; // local heights from `base`
    if (G.terrain.surfaceHeight(x, z) - base > spring - 15) return null; // a hill in the way: the opening would be buried
    // The arch rolls its own dice: its ice, its snow, its yeti, and the ids Three.js gives every new mesh and material.
    // It takes from the world only the rolls the old nine-icicle arch took (ARCH_WORLD_ROLLS), and seeds its own dice
    // from them, so the rest of the world (a Daily Flight's sky, every later spawn) rolls just as it did before.
    let seed = 0;
    for (let k = 0; k < ARCH_WORLD_ROLLS; k++) seed = (Math.imul(seed, 31) + Math.floor(Math.random() * 2 ** 31)) >>> 0;
    const world = Math.random, rng = mulberry32(seed);
    Math.random = rng;
    try { return this.makeArch(x, z, yaw, R, spring, base, legGround, rng); } finally { Math.random = world; }
  }

  makeArch(x, z, yaw, R, spring, base, legGround, rng) {
    const G = this.G, t = ARCH.thick, M = this.archMats, rand = (a, b) => a + rng() * (b - a);
    const g = new THREE.Group(), geos = [], mats = [];
    const mesh = (geo, m, parent = g) => { geos.push(geo); const o = new THREE.Mesh(geo, m); parent.add(o); return o; };
    // Static ice, gathered per material and merged.
    const parts = { shell: [], core: [], frost: [], icicle: [], snow: [], crystal: [] };
    const _e = new THREE.Euler(), _qq = new THREE.Quaternion(), _s = new THREE.Vector3(), _p = new THREE.Vector3();
    const part = (key, geo, px, py, pz, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1) => {
      const gg = geo.index ? geo.toNonIndexed() : geo;
      if (gg !== geo) geo.dispose();
      gg.deleteAttribute('uv');
      gg.applyMatrix4(_m4.compose(_p.set(px, py, pz), _qq.setFromEuler(_e.set(rx, ry, rz)), _s.set(sx, sy, sz)));
      parts[key].push(gg);
    };
    const arcAt = (a, r) => [Math.cos(a) * r, spring + Math.sin(a) * r]; // a point on the curve, a from +x
    const lift = [-1, 1].map((k, i) => legGround[i] - base); // each foot's ground above `base`
    for (const [i, k] of [-1, 1].entries()) { // the legs, flaring out at the foot, a blue core inside
      const h = spring + 20;
      part('shell', new THREE.CylinderGeometry(t, t * 1.6, h, 8), k * R, spring - h / 2, 0);
      part('core', new THREE.CylinderGeometry(t * 0.55, t * 0.9, h, 6), k * R, spring - h / 2, 0);
      part('snow', new THREE.SphereGeometry(t * 2.2, 8, 4, 0, Math.PI * 2, 0, Math.PI / 2), k * R, lift[i] - 1, 0, 0, 0, 0, 1, 0.35, 1); // a drift round the foot
      for (let c = 0; c < 5; c++) { // a crystal cluster at the foot, leaning out
        const h2 = rand(10, 24), out = k * (R + t * rand(1.4, 2.4)), lean = k * rand(0.2, 0.6);
        part('crystal', new THREE.ConeGeometry(rand(1.6, 3.2), h2, 6), out, lift[i] + h2 * 0.4 - 2, rand(-t * 1.6, t * 1.6), rand(-0.3, 0.3), 0, -lean);
      }
    }
    part('shell', new THREE.TorusGeometry(R, t, 8, 36, Math.PI), 0, spring, 0); // the curve
    part('core', new THREE.TorusGeometry(R, t * 0.55, 6, 36, Math.PI), 0, spring, 0);
    // A snow cap on the crown.
    part('snow', new THREE.TorusGeometry(R + t * 0.3, t * 0.8, 6, 24, Math.PI * 0.64), 0, spring + t * 0.3, 0, 0, 0, Math.PI * 0.18, 1, 1, 1.15);
    for (let k = 0; k < 18; k++) { // frost crags along the outside of the span
      const a = rand(0.08, Math.PI - 0.08), [cx, cy] = arcAt(a, R + t * rand(0.5, 0.9)), s = rand(0.55, 1.1) * t;
      part('frost', new THREE.DodecahedronGeometry(1, 0), cx, cy, rand(-t * 0.7, t * 0.7), rand(0, 3), rand(0, 3), rand(0, 3), s, s * rand(0.6, 1), s * rand(0.6, 1));
    }
    for (const a0 of [0.3, 0.62, 0.98, Math.PI - 0.98, Math.PI - 0.62, Math.PI - 0.3]) { // glowing crystal spires on the crown (the yeti has the top)
      const a = a0 + rand(-0.06, 0.06), h2 = rand(14, 30), [cx, cy] = arcAt(a, R + t * 0.6 + h2 * 0.4);
      part('crystal', new THREE.ConeGeometry(rand(2, 3.6), h2, 6), cx, cy, rand(-t * 0.5, t * 0.5), rand(-0.25, 0.25), 0, a - Math.PI / 2 + rand(-0.2, 0.2));
    }
    for (let k = 0; k < 26; k++) { // icicles under the span
      const a = 0.18 + (k / 25) * (Math.PI - 0.36), len = rand(5, 16), [cx, cy] = arcAt(a, R - t * 0.9);
      part('icicle', new THREE.ConeGeometry(rand(0.9, 1.6), len, 5), cx, cy - len / 2, rand(-t * 0.6, t * 0.6), Math.PI);
    }
    for (const key in parts) { const geo = mergeGeometries(parts[key]); for (const b of parts[key]) b.dispose(); mesh(geo, M[key]); }
    // The halo: a faint frosty glow round the curve, pulsing.
    const haloMat = M.glow('#e8f8ff', 0.2); mats.push(haloMat);
    mesh(new THREE.TorusGeometry(R, t * 1.5, 6, 32, Math.PI), haloMat).position.y = spring;
    // The aurora: a ribbon over the crown, rippling and shimmering (vertex colours, additive: black = see-through).
    const AW = R * 2.6, AH = 30, cols = 40;
    const auroraGeo = new THREE.PlaneGeometry(AW, AH, cols, 2);
    auroraGeo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(auroraGeo.attributes.position.count * 3), 3));
    const auroraMat = new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.55, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide });
    mats.push(auroraMat);
    const aurora = mesh(auroraGeo, auroraMat);
    aurora.position.y = spring + R + t + 46;
    aurora.frustumCulled = false; // its vertices move every frame
    // The frost heart: a spinning snowflake ring of light in the middle of the opening. Harmless.
    const heartY = (spring + R - t) / 2, HR = ARCH.heartR, heartMat = M.glow('#9ff0ff', 0.85), heartSoft = M.glow('#6ad8ff', 0.1);
    mats.push(heartMat, heartSoft);
    const heart = new THREE.Group();
    heart.position.y = heartY;
    g.add(heart);
    const bits = [];
    const bit = (geo, px, py, rz) => { geo.applyMatrix4(_m4.compose(_p.set(px, py, 0), _qq.setFromEuler(_e.set(0, 0, rz)), _s.set(1, 1, 1))); bits.push(geo.index ? geo.toNonIndexed() : geo); if (bits.at(-1) !== geo) geo.dispose(); bits.at(-1).deleteAttribute('uv'); };
    bit(new THREE.TorusGeometry(HR, 1.8, 4, 6), 0, 0, 0);
    bit(new THREE.TorusGeometry(HR * 0.62, 1, 4, 6), 0, 0, Math.PI / 6);
    for (let k = 0; k < 6; k++) { // six crystal points round the ring, and a spoke into the middle
      const a = (k / 6) * Math.PI * 2, b = a + Math.PI / 6;
      bit(new THREE.ConeGeometry(2, 8, 4), Math.cos(a) * (HR + 4.5), Math.sin(a) * (HR + 4.5), a - Math.PI / 2);
      bit(new THREE.BoxGeometry(0.6, HR * 0.62, 0.6), Math.cos(b) * HR * 0.31, Math.sin(b) * HR * 0.31, b - Math.PI / 2);
    }
    mesh(mergeGeometries(bits), heartMat, heart); // one mesh for the whole snowflake
    for (const b of bits) b.dispose();
    mesh(new THREE.CircleGeometry(HR, 6), heartSoft, heart);
    // A glint that sweeps along the outside of the ice now and then.
    const glintMat = M.glint.clone(); mats.push(glintMat);
    const glint = mesh(new THREE.SphereGeometry(t * 1.15, 8, 6), glintMat);
    // The yeti on the crown.
    const yeti = this.makeYeti(g, geos, M, rand);
    yeti.root.position.set(0, spring + R + t * 0.75, 0);
    g.position.set(x, base, z);
    g.rotation.y = yaw;
    G.scene.add(g);
    this.arches.push({
      group: g, geos, mats, pos: g.position, yaw, R, spring, threaded: false, bumpT: 0, prevZ: null,
      rng, rand, heart, heartY, aurora, auroraW: AW, auroraH: AH, cols, halo: haloMat, auroraMat, heartMat, glint, glintMat, yeti,
      seed: rand(0, 100), flare: 0, glintT: rand(1, 4),
    });
    return this.arches.at(-1);
  }

  // A sitting yeti, about 13 m tall: white fur, a blue face, two black eyes, little horns, arms that wave.
  makeYeti(g, geos, M, rand) {
    const root = new THREE.Group(), body = new THREE.Group(), head = new THREE.Group();
    const mesh = (geo, m, parent, px = 0, py = 0, pz = 0, sx = 1, sy = 1, sz = 1) => {
      geos.push(geo); const o = new THREE.Mesh(geo, m); o.position.set(px, py, pz); o.scale.set(sx, sy, sz); parent.add(o); return o;
    };
    g.add(root); root.add(body);
    const ball = new THREE.SphereGeometry(1, 10, 7);
    geos.push(ball);
    const fur = (parent, px, py, pz, sx, sy, sz) => { const o = new THREE.Mesh(ball, M.fur); o.position.set(px, py, pz); o.scale.set(sx, sy, sz); parent.add(o); return o; };
    fur(body, 0, 4, 0, 4.2, 4.8, 3.8);   // body
    fur(body, -2.2, 0.8, 2.4, 1.8, 1.4, 2.6); fur(body, 2.2, 0.8, 2.4, 1.8, 1.4, 2.6); // legs, sitting
    fur(body, 0, 2.4, 3.2, 2.6, 2.4, 1); // tummy tuft
    head.position.set(0, 9.2, 0.4);
    body.add(head);
    fur(head, 0, 0, 0, 2.9, 2.7, 2.7);
    mesh(new THREE.SphereGeometry(1, 10, 6), M.face, head, 0, -0.3, 1.9, 2, 1.8, 1);
    for (const sd of [-1, 1]) {
      mesh(new THREE.SphereGeometry(0.42, 8, 6), M.white, head, sd * 0.8, 0.2, 2.75);
      mesh(new THREE.SphereGeometry(0.24, 6, 4), M.dark, head, sd * 0.8, 0.2, 3.1);
      const horn = mesh(new THREE.ConeGeometry(0.5, 1.8, 5), M.icicle, head, sd * 1.8, 2.3, 0);
      horn.rotation.z = -sd * 0.5;
    }
    mesh(new THREE.BoxGeometry(1.2, 0.22, 0.3), M.dark, head, 0, -1.1, 2.75); // a little grin
    const arms = [-1, 1].map((sd) => {
      const arm = new THREE.Group();
      arm.position.set(sd * 3.8, 6.2, 0.4);
      body.add(arm);
      fur(arm, 0, -2.6, 0, 1.3, 3, 1.3);
      fur(arm, 0, -5.4, 0.3, 1.4, 1.2, 1.4); // the paw
      arm.rotation.z = sd * 0.25;
      return arm;
    });
    return { root, body, head, arms, state: 'idle', stateT: 0, waveT: rand(3, 6) };
  }

  dropArch(i) {
    const a = this.arches[i];
    this.G.scene.remove(a.group);
    for (const geo of a.geos) geo.dispose();
    for (const m of a.mats) m.dispose();
    this.arches.splice(i, 1);
  }

  // The player in an arch's frame: x across the opening, y up from its base, z through it.
  archLocal(a, out) {
    const p = this.G.player.pos, dx = p.x - a.pos.x, dz = p.z - a.pos.z, cs = Math.cos(-a.yaw), sn = Math.sin(-a.yaw);
    return out.set(dx * cs + dz * sn, p.y - a.pos.y, -dx * sn + dz * cs);
  }

  // A point in an arch's frame, back in the world.
  archWorld(a, lx, ly, lz, out) {
    const cs = Math.cos(a.yaw), sn = Math.sin(a.yaw);
    return out.set(a.pos.x + lx * cs + lz * sn, a.pos.y + ly, a.pos.z - lx * sn + lz * cs);
  }

  // The moving parts: halo, aurora, heart, glint, yeti, swirling snow. Only near enough to see.
  animateArch(a, L, dt) {
    const G = this.G, T = G.time + a.seed, still = G.comfort?.reducedMotion, t = ARCH.thick;
    a.flare = Math.max(0, a.flare - dt * 0.5);
    a.halo.opacity = 0.16 + Math.sin(T * 1.6) * 0.06 + a.flare * 0.5;
    // The heart spins and bobs; it swells and brightens when threaded.
    a.heart.rotation.z += dt * (0.6 + a.flare * 4) * (still ? 0.3 : 1);
    a.heart.position.y = a.heartY + (still ? 0 : Math.sin(T * 0.9) * ARCH.heartBob);
    a.heart.scale.setScalar(1 + a.flare * 0.35 + Math.sin(T * 2.2) * 0.03);
    a.heartMat.opacity = 0.7 + Math.sin(T * 3) * 0.15 + a.flare * 0.3;
    // The aurora ripples: each column sways in and out and up and down, its colours drifting along the ribbon.
    const pos = a.aurora.geometry.attributes.position, col = a.aurora.geometry.attributes.color, n = a.cols + 1;
    const sway = still ? 0.15 : 1, bright = 0.75 + a.flare * 0.9;
    for (let i = 0; i < n; i++) {
      const u = i / a.cols, x = (u - 0.5) * a.auroraW;
      const zz = (Math.sin(x * 0.03 + T * 0.7) * 16 + Math.sin(x * 0.011 - T * 0.45) * 10) * sway;
      const y0 = (Math.sin(x * 0.05 + T * 1.1) * 4) * sway - a.auroraH / 2, hgt = a.auroraH * (0.85 + 0.35 * Math.sin(x * 0.04 - T * 0.8 * sway));
      const shimmer = (0.55 + 0.45 * Math.sin(x * 0.09 + T * 2.3)) * bright * Math.sin(Math.PI * u) ** 0.6; // fades at the ends
      for (let r = 0; r < 3; r++) {
        const k = r * n + i; // rows: top (0), middle (1), bottom (2)
        pos.setXYZ(k, x, y0 + hgt * (1 - r / 2), zz + (2 - r) * 3);
        _col.copy(AURORA[2 - r]).lerp(AURORA[r === 2 ? 1 : 0], 0.3 * (0.5 + 0.5 * Math.sin(x * 0.02 + T * 0.3 * sway))); // hues drift slowly along it
        const fade = r === 0 ? 0 : r === 1 ? shimmer : shimmer * 0.8;
        col.setXYZ(k, _col.r * fade, _col.g * fade, _col.b * fade);
      }
    }
    pos.needsUpdate = true; col.needsUpdate = true;
    a.auroraMat.opacity = 0.5 + a.flare * 0.4;
    // The glint: a gleam of light running over the curve from one foot to the other every few seconds.
    a.glintT -= dt;
    const run = 2.2, gk = -a.glintT / run;
    if (a.glintT <= -run) a.glintT = a.rand(2.5, 6);
    if (gk >= 0 && gk <= 1 && !still) {
      const ang = Math.PI * (1 - gk);
      a.glint.position.set(Math.cos(ang) * (a.R + t * 0.35), a.spring + Math.sin(ang) * (a.R + t * 0.35), t * 0.5);
      a.glintMat.opacity = Math.sin(Math.PI * gk) * 0.7;
    } else a.glintMat.opacity = 0;
    a.glint.visible = a.glintMat.opacity > 0.01;
    this.animateYeti(a, L, dt, still);
    // Snow swirling round the arch (when you're close enough to see the flakes).
    if (!still && L.lengthSq() < 700 * 700 && (a.snowAcc = (a.snowAcc || 0) + dt) > 0.07) {
      a.snowAcc = 0;
      const ang = a.rand(-0.2, Math.PI + 0.2), r = a.R + t + a.rand(4, 22);
      this.archWorld(a, Math.cos(ang) * r, Math.max(2, a.spring + Math.sin(ang) * r), a.rand(-16, 16), _q);
      G.fx.emit(_q, 1, { colors: ['#ffffff', '#e8f6ff', '#cbeaff'], speed: 6, life: 3, size: 2.6, gravity: -3, drag: 0.4, vx: Math.cos(a.yaw) * 4, vz: -Math.sin(a.yaw) * 4, rng: a.rng });
    }
  }

  // The yeti turns to watch you, waves now and then, cheers when you thread the arch and covers its eyes if you hit it.
  animateYeti(a, L, dt, still) {
    const y = a.yeti, G = this.G, T = G.time + a.seed;
    const dx = L.x - y.root.position.x, dz = L.z - y.root.position.z, dy = L.y - y.root.position.y - 9;
    const want = Math.atan2(dx, dz);
    let turn = want - y.body.rotation.y;
    turn = Math.atan2(Math.sin(turn), Math.cos(turn));
    y.body.rotation.y += turn * Math.min(1, dt * 1.5);
    y.head.rotation.y = Math.max(-0.6, Math.min(0.6, turn)); // the head leads the body round
    y.head.rotation.x = -Math.max(-0.5, Math.min(0.5, Math.atan2(dy, Math.hypot(dx, dz)) * 0.6));
    y.stateT -= dt;
    if (y.state !== 'idle' && y.stateT <= 0) y.state = 'idle';
    if (y.state === 'idle' && (y.waveT -= dt) <= 0) { y.waveT = a.rand(6, 10); y.state = 'wave'; y.stateT = 2.2; }
    const [lA, rA] = y.arms;
    let hop = 0, lz = -0.25, rz = 0.25, lx = 0, rx = 0;
    if (y.state === 'wave') { rz = 2.6 + Math.sin(T * 9) * 0.4; }
    else if (y.state === 'cheer') { hop = still ? 0 : Math.abs(Math.sin(T * 7)) * 3.5; lz = -2.8 - Math.sin(T * 14) * 0.2; rz = 2.8 + Math.sin(T * 14) * 0.2; }
    else if (y.state === 'peek') { lx = rx = -2.5; lz = 0.55; rz = -0.55; }
    else { lz = -0.25 - Math.sin(T * 1.3) * 0.05; rz = 0.25 + Math.sin(T * 1.3) * 0.05; } // breathing
    const k = Math.min(1, dt * 8);
    lA.rotation.z += (lz - lA.rotation.z) * k; rA.rotation.z += (rz - rA.rotation.z) * k;
    lA.rotation.x += (lx - lA.rotation.x) * k; rA.rotation.x += (rx - rA.rotation.x) * k;
    y.body.position.y += (hop - y.body.position.y) * Math.min(1, dt * 12);
  }

  yetiDoes(a, state, dur) { a.yeti.state = state; a.yeti.stateT = dur; }

  updateArches(dt) {
    const G = this.G, p = G.player;
    for (let i = this.arches.length - 1; i >= 0; i--) {
      if (Math.hypot(this.arches[i].pos.x - p.pos.x, this.arches[i].pos.z - p.pos.z) > ARCH.drop) this.dropArch(i);
    }
    if (this.arches.length < ARCH.count && !G.terrain.stale && (this.archT -= dt) <= 0) { this.archT = 0.5; this.placeArch(); }
    for (const a of this.arches) {
      const L = this.archLocal(a, _local);
      if (Math.hypot(L.x, L.z) < ARCH.animate) this.animateArch(a, L, dt);
      if (!this.archSeen && Math.hypot(L.x, L.z) < 500 && p.forward.x * (a.pos.x - p.pos.x) + p.forward.z * (a.pos.z - p.pos.z) > 0) { this.archSeen = true; G.ui.notify('Ice arch ahead! Thread it. The frost heart pays more.', 'info', 4, 1); }
    }
    if (p.dead) { for (const a of this.arches) a.prevZ = null; return; }
    const r = 2.5 * (p.sizeScale || 1), t = ARCH.thick;
    for (const a of this.arches) {
      a.bumpT = Math.max(0, a.bumpT - dt);
      const L = this.archLocal(a, _local);
      // Threading: crossing the arch's plane inside the opening (under the curve, between the legs).
      const inner = a.R - t - r, h = L.y - a.spring;
      const inside = Math.abs(L.x) < inner && (h < 0 ? L.y > 0 : Math.hypot(L.x, h) < inner);
      if (a.prevZ !== null && Math.sign(a.prevZ) !== Math.sign(L.z) && inside && !a.threaded) {
        a.threaded = true;
        const heart = Math.hypot(L.x, L.y - a.heart.position.y) < ARCH.heartR * a.heart.scale.x - r * 0.5;
        const pts = heart ? ARCH.heart : ARCH.score;
        a.heartHit = heart;
        G.score += pts;
        G.fx.popText(p.pos.clone().setY(p.pos.y + 6), heart ? `+${pts} Frost heart!` : `+${pts} Ice threader!`);
        G.fx.emit(p.pos, 40, { colors: ['#ffffff', '#cbeaff', '#9fd4f4'], speed: 20, life: 1.4, size: 4, gravity: -6 }); // the old arch's burst, rolled as it was
        if (heart) { // the heart's extra sparkle rolls the arch's own dice
          G.fx.emit(p.pos, 50, { colors: ['#ffffff', '#3affb0', '#9fd4f4'], speed: 32, life: 1.4, size: 4, gravity: -6, rng: a.rng });
          G.fx.emit(this.archWorld(a, 0, a.heart.position.y, 0, _q), 60, { colors: ['#9ff0ff', '#ffffff', '#b07aff'], speed: 26, life: 1.6, size: 5, ring: true, rng: a.rng });
          G.audio.sparkle();
        }
        else G.audio.ding(1.2);
        a.flare = heart ? 1 : 0.6;
        this.yetiDoes(a, 'cheer', 2.6);
        G.fx.emit(this.archWorld(a, a.yeti.root.position.x, a.yeti.root.position.y + 14, 0, _q), 40, { colors: ['#ffffff', '#e8f6ff'], speed: 24, life: 2, size: 5, gravity: -16, up: 18, rng: a.rng }); // snowball confetti
      }
      a.prevZ = L.z;
      if (Math.abs(L.z) > t + r) continue; // nowhere near the ice
      // The ice: the curve (a half ring) and the two legs below it.
      let px = 0, py = 0;
      if (h >= 0) {
        const d = Math.hypot(L.x, h), gap = Math.abs(d - a.R);
        if (gap >= t + r || d < 1e-3) continue;
        const push = (t + r - gap) * Math.sign(d - a.R || 1) / d; // straight out of the ring, in or out
        px = L.x * push; py = h * push;
      } else {
        const leg = Math.sign(L.x || 1) * a.R, gap = Math.abs(L.x - leg);
        if (gap >= t * 1.3 + r) continue;
        px = (t * 1.3 + r - gap) * Math.sign(L.x - leg || -Math.sign(L.x || 1));
      }
      const cs = Math.cos(a.yaw), sn = Math.sin(a.yaw);
      p.pos.x += px * cs; p.pos.z += -px * sn; p.pos.y += py;
      if (a.bumpT > 0) continue;
      a.bumpT = ARCH.bumpEvery;
      p.damage(ARCH.dmg);
      G.fx.emit(p.pos, 18, { colors: ['#ffffff', '#cbeaff'], speed: 18, life: 0.8, size: 4 });
      this.yetiDoes(a, 'peek', 2);
      if (!this.archTip) { this.archTip = true; G.ui.notify('Ice is hard! Thread the arch through the middle for points.', 'warn', 4, 1); }
    }
  }
  // ---- Tropical Archipelago: breaching whales ---------------------------------------------------------------------
  get whaleList() { return this.whales; }

  // A spot ahead with deep water for a whole jump, crossing your path side-on so you see it, or null.
  placeWhale() {
    const G = this.G, p = G.player, sea = G.world.seaLevel, f = p.forward.clone().setY(0);
    if (f.lengthSq() < 1e-6) f.set(0, 0, -1);
    f.normalize();
    for (let tries = 0; tries < 6; tries++) {
      const d = rand(...WHALE.ahead), s = rand(-0.4, 0.4) * d;
      const x = p.pos.x + f.x * d - f.z * s, z = p.pos.z + f.z * d + f.x * s;
      const yaw = Math.atan2(f.x, f.z) + (Math.random() < 0.5 ? 1 : -1) * Math.PI / 2 + rand(-0.6, 0.6);
      const run = 70; // about how far one jump carries it
      const deep = [0, 0.5, 1].every((k) => G.terrain.surfaceHeight(x + Math.sin(yaw) * run * k, z + Math.cos(yaw) * run * k) < sea - WHALE.deep);
      if (deep && !this.whales.some((w) => Math.hypot(w.x0 - x, w.z0 - z) < 120)) return this.spawnWhale(x, z, yaw);
    }
    return null;
  }

  // A whale that will come up at (x, z), heading along yaw. Its body runs along local +z (the nose).
  spawnWhale(x, z, yaw) {
    const G = this.G, sea = G.world.seaLevel, s = rand(...WHALE.size), g = new THREE.Group();
    const part = (geo, mat, px, py, pz, sx, sy, sz, rx = 0, ry = 0) => {
      const m = new THREE.Mesh(geo, mat);
      m.position.set(px, py, pz); m.scale.set(sx, sy, sz); m.rotation.set(rx, ry, 0);
      g.add(m);
    };
    part(this.whaleBody, this.whaleSkin, 0, 0, 0, 5, 4.6, 14);
    part(this.whaleBody, this.whaleBelly, 0, -1.2, 0.8, 4.6, 3.9, 13);
    part(this.whaleTail, this.whaleSkin, 0, 0.3, -18, 2.6, 2.2, 10);
    part(this.whaleFluke, this.whaleSkin, 3.6, 0.4, -23.5, 7, 0.7, 3, 0, 0.35);
    part(this.whaleFluke, this.whaleSkin, -3.6, 0.4, -23.5, 7, 0.7, 3, 0, -0.35);
    part(this.whaleFluke, this.whaleSkin, 5, -2.4, 4, 6, 0.6, 2.4, 0, -0.5); // flippers
    part(this.whaleFluke, this.whaleSkin, -5, -2.4, 4, 6, 0.6, 2.4, 0, 0.5);
    part(this.whaleBody, this.whaleEye, 4.2, 0.6, 9.5, 0.6, 0.6, 0.6);
    part(this.whaleBody, this.whaleEye, -4.2, 0.6, 9.5, 0.6, 0.6, 0.6);
    g.scale.setScalar(s);
    g.rotation.order = 'YXZ';
    g.visible = false;
    G.scene.add(g);
    const foamMat = new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0, depthWrite: false });
    const foam = new THREE.Mesh(this.ringGeo, foamMat);
    foam.position.set(x, sea + 0.4, z);
    foam.scale.setScalar(14 * s);
    const frothMat = new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0, depthWrite: false });
    foam.add(new THREE.Mesh(this.frothGeo, frothMat)); // a soft white patch inside the ring
    G.scene.add(foam);
    const rise = rand(...WHALE.height), sink = 12 * s; // it starts this far under the surface
    const vy = Math.sqrt(2 * WHALE.gravity * (rise + sink));
    const w = { group: g, pos: g.position, s, yaw, x0: x, z0: z, y0: sea - sink, vy, state: 'warn', t: WHALE.warn, foam, foamMat, frothMat, passed: false, hit: false, splashed: false, roll: rand(0.5, 1.1) * (Math.random() < 0.5 ? 1 : -1) };
    g.position.set(x, w.y0, z);
    this.whales.push(w);
    return w;
  }

  dropWhale(i) {
    const w = this.whales[i];
    this.G.scene.remove(w.group);
    this.G.scene.remove(w.foam);
    w.foamMat.dispose();
    w.frothMat.dispose();
    this.whales.splice(i, 1);
  }

  // How high in the air a whale is at time t of its jump, and its pitch (nose up positive).
  whalePose(w, t) {
    const vy = w.vy - WHALE.gravity * t;
    return { y: w.y0 + w.vy * t - 0.5 * WHALE.gravity * t * t, pitch: Math.atan2(vy, WHALE.speed) };
  }

  updateWhales(dt) {
    const G = this.G, p = G.player, sea = G.world.seaLevel;
    if (!G.terrain.stale && (this.whaleT -= dt) <= 0) {
      this.whaleT = 0.5; // try again soon if there's no deep water ahead
      if (this.whales.length < WHALE.max && !p.dead && this.placeWhale()) this.whaleT = rand(...WHALE.every);
    }
    for (let i = this.whales.length - 1; i >= 0; i--) {
      const w = this.whales[i], top = new THREE.Vector3(w.x0, sea + 0.5, w.z0);
      if (Math.hypot(w.x0 - p.pos.x, w.z0 - p.pos.z) > 1500) { this.dropWhale(i); continue; }
      if (w.state === 'warn') {
        w.t -= dt;
        const k = 1 - w.t / WHALE.warn;
        w.foamMat.opacity = 0.5 * k; // a faint white patch, a hint rather than a siren
        w.frothMat.opacity = 0.22 * k;
        G.fx.emit(top, 22 * k * dt, { colors: SPRAY, speed: 5, up: 4, life: 0.9, size: 3, gravity: -8 });
        if (w.t <= 0) {
          w.state = 'air'; w.t = 0; w.group.visible = true;
          G.fx.emit(top, 45, { colors: SPRAY, speed: 14, up: 26, life: 1.4, size: 5, gravity: -22 });
        }
        continue;
      }
      w.t += dt;
      const { y, pitch } = this.whalePose(w, w.t);
      w.pos.set(w.x0 + Math.sin(w.yaw) * WHALE.speed * w.t, y, w.z0 + Math.cos(w.yaw) * WHALE.speed * w.t);
      w.group.rotation.set(-pitch, w.yaw, w.roll * Math.min(1, w.t / 3));
      w.foamMat.opacity = Math.max(0, w.foamMat.opacity - dt * 0.25);
      w.frothMat.opacity = w.foamMat.opacity * 0.45;
      if (y > sea) G.fx.emit(w.pos, 16 * dt, { colors: SPRAY, speed: 4, life: 0.8, size: 3 * w.s, gravity: -18 }); // water streaming off it
      if (!w.splashed && w.t > 0.5 && y < sea + 2 && pitch < 0) { // back in: a big splash
        w.splashed = true;
        const at = w.pos.clone().setY(sea + 0.5);
        G.fx.emit(at, 70, { colors: SPRAY, speed: 22, up: 34, life: 1.8, size: 7 * w.s, gravity: -22 });
        w.foam.position.set(at.x, sea + 0.4, at.z); w.foamMat.opacity = 0.45;
        const d = p.pos.distanceTo(at);
        if (d < 200) G.shake?.(0.25 * (1 - d / 200), 0.3);
      }
      if (y < w.y0 - 6 * w.s) { this.dropWhale(i); continue; }
      if (p.dead || y < sea - 8 * w.s) continue;
      // Its body: a capsule along its length, tail stock to head.
      const ax = Math.sin(w.yaw) * Math.cos(pitch), ay = Math.sin(pitch), az = Math.cos(w.yaw) * Math.cos(pitch);
      _a.set(ax, ay, az).multiplyScalar(-20 * w.s).add(w.pos); // back to the flukes
      _b.set(ax, ay, az).multiplyScalar(10 * w.s).add(w.pos);
      const seg = _q.subVectors(_b, _a), k = Math.max(0, Math.min(1, _local.subVectors(p.pos, _a).dot(seg) / seg.lengthSq()));
      const near = _a.addScaledVector(seg, k), off = _local.subVectors(p.pos, near), d = off.length();
      const rad = WHALE.radius * w.s, r = 2.5 * (p.sizeScale || 1);
      if (d < rad + r) {
        if (d > 1e-3) p.pos.addScaledVector(off, (rad + r - d) / d); else p.pos.y += rad + r;
        if (!w.hit) {
          w.hit = true;
          p.damage(WHALE.dmg);
          G.fx.emit(p.pos, 24, { colors: SPRAY, speed: 18, life: 0.8, size: 4 });
          if (!this.whaleTip) { this.whaleTip = true; G.ui.notify('Whales are big! Watch for white froth on the sea and skim past instead.', 'warn', 4, 1); }
        }
      } else if (d < rad + WHALE.close && !w.passed && !w.hit) {
        w.passed = true;
        G.score += WHALE.score;
        G.fx.popText(p.pos.clone().setY(p.pos.y + 6), `+${WHALE.score} Whale watcher!`);
        G.fx.emit(p.pos, 20, { colors: SPRAY, speed: 10, life: 1, size: 3, gravity: -10 });
      }
    }
  }
  // ---- Mushroom Forest: giant bounce mushrooms --------------------------------------------------------------------
  get shroomList() { return this.shrooms; }

  placeShroom() {
    const G = this.G, p = G.player, f = p.forward.clone().setY(0);
    if (f.lengthSq() < 1e-6) f.set(0, 0, -1);
    f.normalize();
    for (let tries = 0; tries < 4; tries++) {
      const d = rand(SHROOM.near, SHROOM.far), s = rand(-0.6, 0.6) * d;
      const x = p.pos.x + f.x * d - f.z * s, z = p.pos.z + f.z * d + f.x * s;
      if (this.shrooms.some((m) => Math.hypot(m.pos.x - x, m.pos.z - z) < SHROOM.apart)) continue;
      const y = G.terrain.surfaceHeight(x, z);
      if (y < G.world.seaLevel + 2) continue; // never out of a pond
      return this.buildShroom(x, y, z, rand(...SHROOM.stem), rand(...SHROOM.cap));
    }
    return null;
  }

  // A mushroom standing at (x, y, z): its stalk `stem` m tall, a domed cap of radius R on top.
  buildShroom(x, y, z, stem, R) {
    const G = this.G, g = new THREE.Group(), H = R * SHROOM.capH, sr = R * 0.2;
    const add = (geo, mat, px, py, pz, sx, sy, sz) => { const m = new THREE.Mesh(geo, mat); m.position.set(px, py, pz); m.scale.set(sx, sy, sz); g.add(m); return m; };
    add(this.stemGeo, this.stemMat, 0, -4, 0, sr, stem + 6, sr); // sunk a little, so a slope never shows its foot
    const capMat = this.capMats[Math.floor(Math.random() * this.capMats.length)];
    const cap = add(this.capGeo, capMat, 0, stem, 0, R, H, R);
    add(this.gillGeo, this.gillMat, 0, stem + 0.2, 0, R * 0.97, 1, R * 0.97);
    for (let k = 0; k < 9; k++) { // pale spots on the dome
      const a = rand(0, Math.PI * 2), r = rand(0.15, 0.8), sz = R * rand(0.07, 0.12);
      add(this.spotGeo, this.spotMat, Math.cos(a) * r * R, stem + H * Math.sqrt(1 - r * r) - sz * 0.2, Math.sin(a) * r * R, sz, sz * 0.35, sz);
    }
    const haloMat = new THREE.MeshBasicMaterial({ color: capMat.color, transparent: true, opacity: 0.1, blending: THREE.AdditiveBlending, depthWrite: false });
    add(this.capGeo, haloMat, 0, stem - 0.5, 0, R * 1.12, H * 1.25, R * 1.12); // a faint glow round the cap
    g.position.set(x, y, z);
    G.scene.add(g);
    this.shrooms.push({ group: g, pos: g.position, stem, R, H, sr, cap, haloMat, glow: 0, t0: rand(0, 6), bumpT: 0, scored: false });
    return this.shrooms.at(-1);
  }

  dropShroom(i) {
    const m = this.shrooms[i];
    this.G.scene.remove(m.group);
    m.haloMat.dispose();
    this.shrooms.splice(i, 1);
  }

  // How high the cap's dome is at horizontal distance d from the stalk (null outside the cap).
  capTop(m, d) {
    return d < m.R ? m.pos.y + m.stem + m.H * Math.sqrt(1 - (d / m.R) ** 2) : null;
  }

  updateShrooms(dt) {
    const G = this.G, p = G.player;
    for (let i = this.shrooms.length - 1; i >= 0; i--) {
      if (Math.hypot(this.shrooms[i].pos.x - p.pos.x, this.shrooms[i].pos.z - p.pos.z) > SHROOM.drop) this.dropShroom(i);
    }
    if (this.shrooms.length < SHROOM.count && !G.terrain.stale && (this.shroomT -= dt) <= 0) { this.shroomT = 0.5; this.placeShroom(); }
    // A bounce in progress: up, and the nose lifted (not while landed or mid-stunt).
    if (this.liftT > 0) {
      this.liftT -= dt;
      if (!p.dead && !p.landed) {
        const k = Math.max(0, this.liftT / SHROOM.lift);
        p.pos.y += SHROOM.rise * k * dt;
        if (!p.maneuver && p.forward.y < SHROOM.noseMax) {
          _local.crossVectors(p.forward, _Y);
          if (_local.lengthSq() > 1e-4) { p.quat.premultiply(_qb.setFromAxisAngle(_local.normalize(), SHROOM.nose * dt)).normalize(); p.updateAxes(); }
        }
      }
    }
    const r = 2.5 * (p.sizeScale || 1);
    for (const m of this.shrooms) {
      m.bumpT = Math.max(0, m.bumpT - dt);
      m.glow = Math.max(0, m.glow - dt * 1.5);
      m.haloMat.opacity = 0.1 + 0.04 * Math.sin(G.time * 1.1 + m.t0) + 0.35 * m.glow; // a slow breathing glow, brighter after a boing
      m.cap.scale.y = m.H * (1 - 0.18 * m.glow * Math.sin(m.glow * 18)); // a wobble after a boing
      if (p.dead || p.landed) continue;
      const dx = p.pos.x - m.pos.x, dz = p.pos.z - m.pos.z, d = Math.hypot(dx, dz);
      if (d > m.R + r) continue;
      const top = this.capTop(m, Math.min(d, m.R - 0.01)), under = m.pos.y + m.stem;
      if (p.pos.y > under - r && p.pos.y < top + r) { // on (or in) the cap: boing
        p.pos.y = Math.max(p.pos.y, top + r);
        if (m.bumpT > 0) continue;
        m.bumpT = SHROOM.every;
        m.glow = 1;
        this.liftT = SHROOM.lift;
        G.fx.emit(p.pos, 26, { colors: ['#ffffff', '#c8ffd8', '#ff9ae0'], speed: 16, up: 10, life: 1, size: 4, gravity: -12 });
        if (!m.scored) {
          m.scored = true;
          G.score += SHROOM.score;
          G.fx.popText(p.pos.clone().setY(p.pos.y + 6), `+${SHROOM.score} Boing!`);
          if (!this.shroomTip) { this.shroomTip = true; G.ui.notify('Bouncy caps! Touch the giant mushrooms to boing up into the sky.', 'info', 4, 1); }
        }
      } else if (p.pos.y <= under - r && d < m.sr + r && d > 1e-3) { // the stalk: soft, it only nudges you aside
        const push = (m.sr + r - d) / d;
        p.pos.x += dx * push; p.pos.z += dz * push;
      }
    }
  }
  // ---- Autumn Woods: the great windmill ---------------------------------------------------------------------------
  get millInfo() { return this.mill; }

  dropMill() {
    if (!this.mill) return;
    this.G.scene.remove(this.mill.group);
    for (const geo of this.mill.geos) geo.dispose();
    this.mill = null;
  }

  // A flat-enough rise ahead (not in water): the mill's foundation is sunk into the lowest ground of its footprint,
  // so it never floats.
  placeMill() {
    const G = this.G, p = G.player, f = p.forward.clone().setY(0);
    if (f.lengthSq() < 1e-6) f.set(0, 0, -1);
    f.normalize();
    for (let tries = 0; tries < 4; tries++) {
      const d = rand(MILL.near, MILL.far), s = rand(-0.4, 0.4) * d;
      const x = p.pos.x + f.x * d - f.z * s, z = p.pos.z + f.z * d + f.x * s;
      const hs = [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1], [0.7, 0.7], [-0.7, 0.7], [0.7, -0.7], [-0.7, -0.7]].map(([a, b]) => G.terrain.surfaceHeight(x + a * MILL.foot, z + b * MILL.foot));
      const lo = Math.min(...hs), hi = Math.max(...hs);
      if (hi - lo > MILL.slope || lo < G.world.seaLevel + 2) continue;
      return this.buildMill(x, lo, z, Math.atan2(-f.x, -f.z)); // facing you: local +z points back along your path
    }
    return null;
  }

  // The tower's radius at local height y (null above the roof): foundation, tapering tower, conical roof.
  millRadius(y) {
    const B = MILL.base, H = B + MILL.towerH;
    if (y < B) return 16;
    if (y < H) return 13 - 5 * (y - B) / MILL.towerH;
    if (y < H + 14) return 10.5 * (1 - (y - H) / 14);
    return null;
  }

  buildMill(x, y, z, yaw) {
    const M = (this.millMats ||= {
      stone: new THREE.MeshLambertMaterial({ color: '#8a7e70', flatShading: true }),
      wall: new THREE.MeshLambertMaterial({ color: '#efe2c8', flatShading: true }),
      roof: new THREE.MeshLambertMaterial({ color: '#b5532e', flatShading: true }),
      wood: new THREE.MeshLambertMaterial({ color: '#6a4a30', flatShading: true }),
      canvas: new THREE.MeshLambertMaterial({ color: '#f3e6c8', flatShading: true, side: THREE.DoubleSide }),
      dark: new THREE.MeshLambertMaterial({ color: '#3a2a20' }),
    });
    const G = this.G, g = new THREE.Group(), geos = [], B = MILL.base, H = B + MILL.towerH;
    const mesh = (geo, mat, parent = g) => { geos.push(geo); const o = new THREE.Mesh(geo, mat); parent.add(o); return o; };
    mesh(new THREE.CylinderGeometry(16, 17, B + 8, 10), M.stone).position.y = (B - 8) / 2; // sunk 8 m
    mesh(new THREE.CylinderGeometry(8, 13, MILL.towerH, 8), M.wall).position.y = B + MILL.towerH / 2;
    for (const h of [0.3, 0.62]) { // timber bands
      const r = 13 - 5 * h;
      mesh(new THREE.CylinderGeometry(r + 0.4, r + 0.5, 1.4, 8), M.wood).position.y = B + MILL.towerH * h;
    }
    mesh(new THREE.ConeGeometry(10.5, 14, 8), M.roof).position.y = H + 7;
    const door = mesh(new THREE.BoxGeometry(5, 8, 1), M.dark);
    door.position.set(0, B + 4, 12.6);
    for (const [wx, wy] of [[-4, B + 22], [4, B + 38], [0, B + 50]]) { // little windows up the front
      const w = mesh(new THREE.BoxGeometry(2.4, 3.2, 1), M.dark);
      const r = 13 - 5 * (wy - B) / MILL.towerH;
      w.position.set(wx, wy, Math.sqrt(Math.max(0, r * r - wx * wx)) + 0.2);
    }
    const axle = mesh(new THREE.CylinderGeometry(1.2, 1.2, MILL.hubZ - 4, 6), M.wood);
    axle.rotation.x = Math.PI / 2;
    axle.position.set(0, H, 4 + (MILL.hubZ - 4) / 2);
    // The sails: a rotor at the hub, turning about the axle (local z). Each sail's arm runs along its +y, the canvas
    // to its +x side.
    const rotor = new THREE.Group();
    rotor.position.set(0, H, MILL.hubZ);
    g.add(rotor);
    mesh(new THREE.SphereGeometry(3.5, 8, 6), M.wood, rotor);
    const reach = 6 + MILL.sail * 0.82;
    for (let k = 0; k < 4; k++) {
      const sail = new THREE.Group();
      sail.rotation.z = k * Math.PI / 2;
      rotor.add(sail);
      mesh(new THREE.BoxGeometry(1.4, MILL.sail, 1.4), M.wood, sail).position.set(0, 3 + MILL.sail / 2, 0);
      const cloth = mesh(new THREE.BoxGeometry(MILL.sailW, reach - 6, 0.4), M.canvas, sail);
      cloth.position.set(MILL.sailW / 2 + 0.7, 6 + (reach - 6) / 2, 0.4);
      for (let j = 0; j <= 5; j++) { // the lattice
        const slat = mesh(new THREE.BoxGeometry(MILL.sailW + 0.6, 0.45, 0.8), M.wood, sail);
        slat.position.set(MILL.sailW / 2 + 0.7, 6 + (reach - 6) * j / 5, 0.5);
      }
    }
    g.position.set(x, y, z);
    g.rotation.y = yaw;
    G.scene.add(g);
    this.mill = { group: g, geos, rotor, pos: g.position, yaw, H, reach, angle: rand(0, Math.PI * 2), seed: rand(0, 10), threaded: false, bumpT: 0, prevZ: null, leafAcc: 0 };
    return this.mill;
  }

  // Is the point (x, y) in the sails' plane, relative to the hub, on a sail at the rotor's angle? r: the plane's size.
  onSail(m, x, y, r) {
    if (Math.hypot(x, y) < 3.5 + r) return true; // the hub
    for (let k = 0; k < 4; k++) {
      const a = -(m.angle + k * Math.PI / 2), cs = Math.cos(a), sn = Math.sin(a);
      const u = x * cs - y * sn, v = x * sn + y * cs; // into that sail's frame
      if (v > 3 && v < 3 + MILL.sail && Math.abs(u) < 0.7 + r) return true; // its arm
      if (v > 6 && v < m.reach && u > -0.7 - r && u < MILL.sailW + 0.7 + r) return true; // its canvas
    }
    return false;
  }

  updateMill(dt) {
    const G = this.G, p = G.player;
    if (this.mill && Math.hypot(this.mill.pos.x - p.pos.x, this.mill.pos.z - p.pos.z) > MILL.drop) this.dropMill();
    if (!this.mill && !G.terrain.stale && (this.millT -= dt) <= 0) { this.millT = 0.5; this.placeMill(); }
    const m = this.mill;
    if (!m) return;
    // The sails turn, faster in the gusts.
    m.angle += MILL.spin * (1 + MILL.gust * Math.max(0, Math.sin(G.time * 0.35 + m.seed))) * dt;
    m.rotor.rotation.z = m.angle;
    m.bumpT = Math.max(0, m.bumpT - dt);
    // Now and then a leaf blows off a sail tip (only when you're near enough to see it).
    if ((m.leafAcc += dt) > 0.4 && p.pos.distanceToSquared(m.pos) < 800 * 800) {
      m.leafAcc = 0;
      const a = m.angle + Math.floor(Math.random() * 4) * Math.PI / 2 + Math.PI / 2, cs = Math.cos(m.yaw), sn = Math.sin(m.yaw);
      const lx = Math.cos(a) * m.reach, ly = m.H + Math.sin(a) * m.reach;
      _q.set(m.pos.x + lx * cs + MILL.hubZ * sn, m.pos.y + ly, m.pos.z - lx * sn + MILL.hubZ * cs);
      G.fx.emit(_q, 1, { colors: ['#e8902a', '#d8602a', '#f0c040'], speed: 4, life: 2.5, size: 2, gravity: -4, drag: 0.6 });
    }
    if (p.dead) { m.prevZ = null; return; }
    const L = this.archLocal(m, _local), r = 2.5 * (p.sizeScale || 1), z = L.z - MILL.hubZ, hx = L.x, hy = L.y - m.H;
    const cs = Math.cos(m.yaw), sn = Math.sin(m.yaw);
    let hit = false;
    // The sails' plane (taxiing on the ground never reaches it; the tower below still stops you).
    if (p.landed) m.prevZ = null;
    else if (Math.abs(z) < MILL.thick + r && this.onSail(m, hx, hy, r)) {
      const side = Math.sign(m.prevZ ?? z) || 1, out = side * (MILL.thick + r) - z; // back out the way you came
      p.pos.x += out * sn; p.pos.z += out * cs;
      hit = true;
    } else if (m.prevZ !== null && Math.sign(m.prevZ) !== Math.sign(z) && !m.threaded && Math.hypot(hx, hy) < m.reach) {
      m.threaded = true;
      G.score += MILL.score;
      G.fx.popText(p.pos.clone().setY(p.pos.y + 6), `+${MILL.score} Through the sails!`);
      G.fx.emit(p.pos, 30, { colors: ['#e8902a', '#d8602a', '#f0c040', '#f3e6c8'], speed: 16, life: 1.4, size: 3, gravity: -5 });
    }
    if (!p.landed) m.prevZ = hit ? Math.sign(m.prevZ ?? z) || 1 : z;
    // The tower, foundation and roof.
    const tr = this.millRadius(L.y);
    const d = Math.hypot(L.x, L.z);
    if (tr !== null && d < tr + r) {
      const k = d > 1e-3 ? (tr + r - d) / d : 0, px = L.x * k, pz = d > 1e-3 ? L.z * k : tr + r;
      p.pos.x += px * cs + pz * sn; p.pos.z += -px * sn + pz * cs;
      hit = true;
    }
    if (hit && m.bumpT <= 0) {
      m.bumpT = MILL.bumpEvery;
      p.damage(MILL.dmg);
      G.fx.emit(p.pos, 18, { colors: ['#f3e6c8', '#6a4a30', '#e8902a'], speed: 18, life: 0.8, size: 4 });
      if (!this.millTip) { this.millTip = true; G.ui.notify('The windmill is solid! Slip between the turning sails for points.', 'warn', 4, 1); }
    }
  }
  // ---- Canyon Country: the railway trestle -------------------------------------------------------------------------
  get trestleInfo() { return this.trestle; }

  dropTrestle() {
    if (!this.trestle) return;
    this.G.scene.remove(this.trestle.group);
    for (const geo of this.trestle.geos) geo.dispose();
    this.trestle = null;
  }

  // A gorge ahead, across your way: high ground at both ends of the deck, a deep drop under its middle, all dry.
  placeTrestle() {
    const G = this.G, p = G.player, f = p.forward.clone().setY(0), L = TRESTLE.len, n = 12;
    if (f.lengthSq() < 1e-6) f.set(0, 0, -1);
    f.normalize();
    const hs = [];
    for (let tries = 0; tries < TRESTLE.tries; tries++) {
      const d = rand(TRESTLE.near, TRESTLE.far), s = rand(-0.35, 0.35) * d, yaw = Math.atan2(-f.x, -f.z) + rand(-0.5, 0.5);
      const x = p.pos.x + f.x * d - f.z * s, z = p.pos.z + f.z * d + f.x * s, cs = Math.cos(yaw), sn = Math.sin(yaw);
      for (let i = 0; i <= n; i++) { const l = (i / n - 0.5) * L; hs[i] = G.terrain.surfaceHeight(x + cs * l, z - sn * l); }
      if (Math.min(...hs) < G.world.seaLevel + 2) continue;
      const deck = Math.min(hs[0], hs[n]) + 2;
      if (Math.max(hs[0], hs[n]) > deck + 30 || Math.min(...hs) < deck - 70) continue; // the bents stay under ~70 m
      // The bluffs' footprints: solid ground under every corner (they reach 76 m down).
      let rock = true;
      for (const sx of [-1, 1]) for (const ex of [L / 2 - 1, L / 2 + 19]) for (const ez of [-15, 15]) {
        if (G.terrain.surfaceHeight(x + cs * sx * ex + sn * ez, z - sn * sx * ex + cs * ez) < deck - 70) rock = false;
      }
      if (!rock) continue;
      let ok = true;
      for (let i = 1; i < n && ok; i++) ok = hs[i] <= deck - (i >= 5 && i <= 7 ? TRESTLE.deep : 6);
      if (!ok) continue;
      return this.buildTrestle(x, deck, z, yaw);
    }
    return null;
  }

  // The ground under a point along the deck (local x, z), in the trestle's frame (y up from the deck top).
  trestleGround(t, lx, lz = 0) {
    const cs = Math.cos(t.yaw), sn = Math.sin(t.yaw);
    return this.G.terrain.surfaceHeight(t.pos.x + lx * cs + lz * sn, t.pos.z - lx * sn + lz * cs) - t.pos.y;
  }

  buildTrestle(x, y, z, yaw) {
    const M = (this.trestleMats ||= {
      timber: new THREE.MeshLambertMaterial({ color: '#7a5636', flatShading: true }),
      plank: new THREE.MeshLambertMaterial({ color: '#a8845a', flatShading: true }),
      rock: new THREE.MeshLambertMaterial({ color: '#b0643a', flatShading: true }),
      mouth: new THREE.MeshBasicMaterial({ color: '#120c08' }),
      black: new THREE.MeshLambertMaterial({ color: '#2a2622', flatShading: true }),
      red: new THREE.MeshLambertMaterial({ color: '#9a2a22', flatShading: true }),
      green: new THREE.MeshLambertMaterial({ color: '#2e5a3a', flatShading: true }),
      cream: new THREE.MeshLambertMaterial({ color: '#efe0bc', flatShading: true }),
      brass: new THREE.MeshLambertMaterial({ color: '#d8a83a', flatShading: true }),
      steel: new THREE.MeshLambertMaterial({ color: '#8a8e94', flatShading: true }),
      roof: new THREE.MeshLambertMaterial({ color: '#4a5a6a', flatShading: true }),
      glass: new THREE.MeshLambertMaterial({ color: '#2a3440' }),
      coal: new THREE.MeshLambertMaterial({ color: '#141414', flatShading: true }),
      lamp: new THREE.MeshBasicMaterial({ color: '#fff2a0' }),
    });
    const G = this.G, T = TRESTLE, L = T.len, g = new THREE.Group(), geos = [];
    g.position.set(x, y, z);
    g.rotation.y = yaw;
    const t = { group: g, geos, pos: g.position, yaw, bents: [], cars: [], wheels: [] };
    const mesh = (geo, mat, parent) => { geos.push(geo); const o = new THREE.Mesh(geo, mat); parent.add(o); return o; };
    const box = (w, h, l, mat, parent, bx = 0, by = 0, bz = 0) => { const o = mesh(new THREE.BoxGeometry(w, h, l), mat, parent); o.position.set(bx, by, bz); return o; };
    // Timber: every post, brace and tie is one instance of a unit beam, stretched from end to end.
    const beams = [], dummy = new THREE.Object3D();
    const beam = (ax, ay, az, bx, by, bz, w = 0.9) => {
      dummy.position.set((ax + bx) / 2, (ay + by) / 2, (az + bz) / 2);
      dummy.lookAt(bx, by, bz);
      dummy.scale.set(w, w, Math.hypot(bx - ax, by - ay, bz - az) + 0.3);
      dummy.updateMatrix();
      beams.push(dummy.matrix.clone());
    };
    // The bents: two splayed legs each, sunk into the ground, with an X brace and a tie every 14 m down.
    for (let bx = -L / 2 + T.bentEvery / 2; bx < L / 2; bx += T.bentEvery) {
      const w = (yy) => T.deckW / 2 + T.splay * -yy;
      let gy = Math.min(this.trestleGround(t, bx, -6), this.trestleGround(t, bx, 6));
      gy = Math.min(gy, this.trestleGround(t, bx, -w(gy - 3)), this.trestleGround(t, bx, w(gy - 3))); // where the splayed feet land
      if (gy > -4) continue; // the bluff carries the deck here
      const bottom = gy - 3;
      t.bents.push({ x: bx, bottom });
      for (const sz of [-1, 1]) beam(bx, -2.6, sz * w(-2.6), bx, bottom, sz * w(bottom), 1.2);
      let prev = -2.6;
      for (let yy = -2.6 - 14; yy > bottom + 2; yy -= 14) {
        beam(bx, prev, -w(prev), bx, yy, w(yy), 0.6);
        beam(bx, prev, w(prev), bx, yy, -w(yy), 0.6);
        beam(bx, yy, -w(yy), bx, yy, w(yy), 0.7);
        prev = yy;
      }
      beam(bx, -2.6, -w(-2.6) - 1, bx, -2.6, w(-2.6) + 1, 1); // the cap
    }
    // Stringers from bent to bent under the deck, and a handrail on posts along both sides.
    for (const sz of [-1, 1]) {
      beam(-L / 2, -2.2, sz * 3, L / 2, -2.2, sz * 3, 1.1);
      beam(-L / 2, 2.6, sz * (T.deckW / 2 - 0.3), L / 2, 2.6, sz * (T.deckW / 2 - 0.3), 0.35);
      for (let px = -L / 2 + 4; px < L / 2; px += 8) beam(px, 0, sz * (T.deckW / 2 - 0.3), px, 2.7, sz * (T.deckW / 2 - 0.3), 0.35);
    }
    const unit = new THREE.BoxGeometry(1, 1, 1);
    geos.push(unit);
    const timber = new THREE.InstancedMesh(unit, M.timber, beams.length);
    beams.forEach((m, i) => timber.setMatrixAt(i, m));
    g.add(timber);
    // The deck: planks, sleepers and the two rails.
    box(L, 1.2, T.deckW, M.plank, g, 0, -0.6, 0);
    const sleeperGeo = new THREE.BoxGeometry(1.2, 0.4, T.gauge + 2);
    geos.push(sleeperGeo);
    const ns = Math.floor(L / 3), sleepers = new THREE.InstancedMesh(sleeperGeo, M.timber, ns);
    for (let i = 0; i < ns; i++) { dummy.position.set(-L / 2 + 1.5 + i * 3, 0.2, 0); dummy.rotation.set(0, 0, 0); dummy.scale.set(1, 1, 1); dummy.updateMatrix(); sleepers.setMatrixAt(i, dummy.matrix); }
    g.add(sleepers);
    for (const sz of [-1, 1]) box(L + 40, 0.4, 0.35, M.steel, g, 0, 0.6, sz * T.gauge / 2);
    // A rocky bluff at each end, sunk deep into the ground, with a tunnel mouth facing the gorge.
    for (const sx of [-1, 1]) {
      const bl = box(20, 90, 30, M.rock, g, sx * (L / 2 + 9), -31, 0); // from 76 m down up to 14 m over the deck
      bl.rotation.set(0, sx * 0.05, 0);
      const cap = box(24, 4, 34, M.rock, g, sx * (L / 2 + 10), 15, 0);
      cap.rotation.y = -sx * 0.08;
      box(0.6, 10, 7, M.mouth, g, sx * (L / 2 - 1.2), 5, 0);
      const arch = mesh(new THREE.CylinderGeometry(3.5, 3.5, 0.6, 12), M.mouth, g); // the round top of the mouth
      arch.rotation.z = Math.PI / 2; arch.position.set(sx * (L / 2 - 1.2), 10, 0);
    }
    // The train: each car is a group built nose along +z, sitting on its wheels at y = 0.
    let off = 0;
    for (const c of T.cars) {
      const cg = new THREE.Group(), CL = c.len, W = T.width, wr = T.wheel;
      g.add(cg);
      const wheel = (wz, r = wr) => {
        for (const sx of [-1, 1]) {
          const geo = new THREE.CylinderGeometry(r, r, 0.6, 10); geo.rotateZ(Math.PI / 2); geos.push(geo);
          const w = new THREE.Mesh(geo, M.black); cg.add(w); w.position.set(sx * (T.gauge / 2), r, wz); t.wheels.push({ w, r });
          box(0.8, r * 1.6, 0.35, M.red, w); // a spoke (sticking out of both faces), so you can see it turn
        }
      };
      box(W, 1, CL, M.black, cg, 0, wr + 0.9, 0); // the frame
      if (c.kind === 'loco') {
        const boiler = mesh(new THREE.CylinderGeometry(2.1, 2.1, 10, 12), M.black, cg); boiler.rotation.x = Math.PI / 2; boiler.position.set(0, wr + 3.5, 2.5);
        for (const bz of [-1, 2.5, 6]) { const b = mesh(new THREE.CylinderGeometry(2.2, 2.2, 0.4, 12), M.brass, cg); b.rotation.x = Math.PI / 2; b.position.set(0, wr + 3.5, bz); }
        const face = mesh(new THREE.CylinderGeometry(2.25, 2.25, 0.6, 12), M.steel, cg); face.rotation.x = Math.PI / 2; face.position.set(0, wr + 3.5, 7.6);
        mesh(new THREE.CylinderGeometry(1.1, 0.7, 3.2, 10), M.black, cg).position.set(0, wr + 7, 5.4); // the chimney
        mesh(new THREE.CylinderGeometry(1.4, 1.1, 0.7, 10), M.brass, cg).position.set(0, wr + 8.8, 5.4);
        mesh(new THREE.SphereGeometry(1.1, 10, 6), M.brass, cg).position.set(0, wr + 5.6, 1.4); // the dome
        box(W, 5, 4.5, M.red, cg, 0, wr + 4.4, -5.2); // the cab
        box(W + 0.8, 0.5, 5.4, M.black, cg, 0, wr + 7.1, -5.2);
        box(W + 0.05, 1.6, 1.6, M.glass, cg, 0, wr + 5.4, -4.4);
        mesh(new THREE.SphereGeometry(0.7, 8, 6), M.lamp, cg).position.set(0, wr + 6, 7.9);
        const catcher = mesh(new THREE.ConeGeometry(2.6, 2.6, 4), M.red, cg); catcher.rotation.set(Math.PI / 2, Math.PI / 4, 0); catcher.scale.set(1, 0.5, 1); catcher.position.set(0, 1.1, 8.4);
        for (const wz of [-4.5, -0.5, 3.5]) wheel(wz, 1.5);
        for (const sx of [-1, 1]) box(0.2, 0.3, 8, M.steel, cg, sx * (T.gauge / 2 + 0.4), 1.5, -0.5); // coupling rods
      } else if (c.kind === 'tender') {
        box(W, 4, CL - 1, M.black, cg, 0, wr + 3.4, 0);
        box(W - 1, 1.2, CL - 2, M.coal, cg, 0, wr + 5.8, 0);
        box(W + 0.1, 0.6, CL - 0.8, M.brass, cg, 0, wr + 5.1, 0);
        for (const wz of [-3, 3]) wheel(wz);
      } else {
        box(W, 4.2, CL - 1, M.green, cg, 0, wr + 3.6, 0);
        box(W + 0.1, 1.2, CL - 1.4, M.cream, cg, 0, wr + 4.6, 0); // the window band
        for (let k = 0; k < 4; k++) box(W + 0.15, 1, 1.8, M.glass, cg, 0, wr + 4.6, -CL / 2 + 2.6 + k * ((CL - 5.2) / 3));
        const top = mesh(new THREE.CylinderGeometry(W * 0.62, W * 0.62, CL - 0.6, 10, 1, false, -Math.PI / 2, Math.PI), M.roof, cg);
        top.rotation.set(-Math.PI / 2, 0, 0); top.scale.set(1, 1, 0.4); top.position.set(0, wr + 5.6, 0);
        for (const wz of [-CL / 2 + 2.5, CL / 2 - 2.5]) wheel(wz);
      }
      t.cars.push({ ...c, group: cg, off: off + c.len / 2, x: 0 });
      off += c.len + T.gap;
    }
    t.trainLen = off;
    Object.assign(t, { dir: Math.random() < 0.5 ? 1 : -1, tx: 0, wait: rand(0, 2), under: false, raced: false, prevZ: null, bumpT: 0, smokeT: 0, steamT: rand(...T.steamEvery) });
    t.tx = -t.dir * (L / 2 + 6);
    G.scene.add(g);
    this.trestle = t;
    this.placeTrain();
    return t;
  }

  // The train along the deck: the engine's nose at tx, heading dir (+1 or -1 along the deck). Cars inside a tunnel
  // are hidden.
  placeTrain() {
    const t = this.trestle, edge = TRESTLE.len / 2 - 1;
    for (const c of t.cars) {
      c.x = t.tx - t.dir * c.off;
      c.group.position.set(c.x, 0.8, 0);
      c.group.rotation.y = t.dir * Math.PI / 2;
      c.group.visible = t.wait <= 0 && Math.abs(c.x) - c.len / 2 < edge; // shown as soon as its nose leaves the tunnel
    }
  }

  updateTrestle(dt) {
    const G = this.G, p = G.player, T = TRESTLE, L = T.len;
    if (this.trestle && Math.hypot(this.trestle.pos.x - p.pos.x, this.trestle.pos.z - p.pos.z) > T.drop) this.dropTrestle();
    if (!this.trestle && !G.terrain.stale && (this.trestleT -= dt) <= 0) { this.trestleT = 0.5; this.placeTrestle(); }
    const t = this.trestle;
    if (!t) return;
    // The train: out of one tunnel, across and into the other; a little later the next one comes out the first.
    if (t.wait > 0) {
      t.wait -= dt;
    } else {
      t.tx += t.dir * T.speed * dt;
      for (const { w, r } of t.wheels) w.rotation.x += (T.speed / r) * dt;
      if (t.dir * t.tx > L / 2 + t.trainLen + 4) { t.tx = -t.dir * (L / 2 + 6); t.wait = rand(...T.wait); }
    }
    this.placeTrain();
    t.bumpT = Math.max(0, t.bumpT - dt);
    const loco = t.cars[0], near = Math.hypot(t.pos.x - p.pos.x, t.pos.z - p.pos.z) < 900;
    // Smoke from the chimney while the engine is out in the open, and now and then a hiss of steam.
    if (near && loco.group.visible && (t.smokeT -= dt) <= 0) {
      t.smokeT = 0.14;
      t.group.updateMatrixWorld();
      G.fx.emit(loco.group.localToWorld(_q.set(0, T.wheel + 9.2, 5.4)), 2, { colors: ['#5a5652', '#8a8682', '#c8c4be'], speed: 3, life: 3, size: 6, gravity: 6, up: 6, drag: 0.5 });
    }
    if ((t.steamT -= dt) <= 0) {
      t.steamT = rand(...T.steamEvery);
      if (near && loco.group.visible) {
        t.group.updateMatrixWorld();
        for (const sx of [-1, 1]) G.fx.emit(loco.group.localToWorld(_q.set(sx * 3, 1.4, 4)), 14, { colors: ['#ffffff', '#e8eef2'], speed: 9, life: 1.4, size: 5, gravity: 3, drag: 1.4 });
      }
    }
    if (p.dead) { t.prevZ = null; return; }
    const P = this.archLocal(t, _local), r = 2.5 * (p.sizeScale || 1), cs = Math.cos(t.yaw), sn = Math.sin(t.yaw);
    let hit = false, ox = 0, oy = 0, oz = 0;
    // A box in the trestle's frame: if you're in it, out the shallowest way.
    const solid = (x0, x1, y0, y1, hz) => {
      if (P.x <= x0 - r || P.x >= x1 + r || P.y <= y0 - r || P.y >= y1 + r || Math.abs(P.z) >= hz + r) return;
      const dx = P.x - (x0 + x1) / 2 < 0 ? x0 - r - P.x : x1 + r - P.x, dy = P.y - (y0 + y1) / 2 < 0 ? y0 - r - P.y : y1 + r - P.y;
      const dz = (P.z < 0 ? -1 : 1) * (hz + r) - P.z;
      if (Math.abs(dy) <= Math.abs(dx) && Math.abs(dy) <= Math.abs(dz)) oy += dy; else if (Math.abs(dx) <= Math.abs(dz)) ox += dx; else oz += dz;
      hit = true;
    };
    solid(-L / 2, L / 2, -2.6, 0.6, T.deckW / 2); // the deck
    for (const b of t.bents) if (P.y < -2.6 && P.y > b.bottom - r) solid(b.x - 1.2, b.x + 1.2, b.bottom, -2.6, T.deckW / 2 + T.splay * Math.max(0, -P.y));
    for (const sx of [-1, 1]) solid(sx > 0 ? L / 2 - 1 : -L / 2 - 21, sx > 0 ? L / 2 + 21 : -L / 2 + 1, -80, 17, 17); // the bluffs
    for (const c of t.cars) if (c.group.visible) solid(c.x - c.len / 2, c.x + c.len / 2, 0.8, 0.8 + T.wheel + c.h, T.width / 2);
    if (hit) { p.pos.x += ox * cs + oz * sn; p.pos.y += oy; p.pos.z += -ox * sn + oz * cs; }
    // Under the deck, from one side to the other between the bluffs: a pass under the trestle.
    if (!hit && t.prevZ !== null && Math.sign(t.prevZ) !== Math.sign(P.z) && !t.under && P.y < -2.6 - r && Math.abs(P.x) < L / 2 - 2) {
      t.under = true;
      G.score += T.score;
      G.fx.popText(p.pos.clone().setY(p.pos.y + 6), `+${T.score} Under the trestle!`);
      G.fx.emit(p.pos, 30, { colors: ['#d8a83a', '#b0643a', '#efe0bc', '#ffffff'], speed: 16, life: 1.4, size: 3, gravity: -5 });
    }
    t.prevZ = hit ? t.prevZ : P.z;
    // Close past the engine out in the open: racing the train.
    if (!hit && !t.raced && !p.landed && loco.group.visible && Math.hypot(P.x - loco.x, P.y - 5, P.z) < T.close) {
      t.raced = true;
      G.score += T.score;
      G.fx.popText(p.pos.clone().setY(p.pos.y + 6), `+${T.score} Racing the train!`);
      G.fx.emit(p.pos, 30, { colors: ['#d8a83a', '#9a2a22', '#efe0bc', '#ffffff'], speed: 16, life: 1.4, size: 3, gravity: -5 });
    }
    if (hit && t.bumpT <= 0) {
      t.bumpT = T.bumpEvery;
      p.damage(T.dmg);
      G.fx.emit(p.pos, 18, { colors: ['#a8845a', '#7a5636', '#d8a83a'], speed: 18, life: 0.8, size: 4 });
      if (!this.trestleTip) { this.trestleTip = true; G.ui.notify('The trestle is solid! Fly under the deck between its legs for points.', 'warn', 4, 1); }
    }
  }
  // ---- Candy Kingdom: the gumball machine --------------------------------------------------------------------------
  get gumballInfo() { return this.gum; }
  get gumballList() { return this.gum ? this.gum.balls : []; }

  dropGumball() {
    const m = this.gum;
    if (!m) return;
    for (const b of m.balls) this.G.scene.remove(b.mesh);
    this.G.scene.remove(m.group);
    for (const geo of m.geos) geo.dispose();
    m.heap.dispose(); // its instance buffers (the gumball geometry itself is shared)
    this.gum = null;
  }

  // A flat-enough rise ahead (not in water), like the windmill's: the plinth is sunk into the lowest ground of its
  // footprint, so the machine never floats.
  placeGumball() {
    const G = this.G, p = G.player, f = p.forward.clone().setY(0);
    if (f.lengthSq() < 1e-6) f.set(0, 0, -1);
    f.normalize();
    for (let tries = 0; tries < 4; tries++) {
      const d = rand(GUMBALL.near, GUMBALL.far), s = rand(-0.4, 0.4) * d;
      const x = p.pos.x + f.x * d - f.z * s, z = p.pos.z + f.z * d + f.x * s;
      const hs = [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1], [0.7, 0.7], [-0.7, 0.7], [0.7, -0.7], [-0.7, -0.7]].map(([a, b]) => G.terrain.surfaceHeight(x + a * GUMBALL.foot, z + b * GUMBALL.foot));
      const lo = Math.min(...hs), hi = Math.max(...hs);
      if (hi - lo > GUMBALL.slope || lo < G.world.seaLevel + 2) continue;
      return this.buildGumball(x, lo, z, Math.atan2(-f.x, -f.z)); // facing you: local +z points back along your path
    }
    return null;
  }

  // The machine's radius at local height y (null above its lid): plinth, pedestal, collar, glass globe, lid.
  gumRadius(m, y) {
    const T = GUMBALL;
    if (y < 2) return T.baseR + 2.5;
    if (y < T.baseH) return T.baseR;
    let r = y < T.baseH + 3 ? 10 : null;
    const dy = y - m.C;
    if (Math.abs(dy) < T.globeR) r = Math.max(r ?? 0, Math.sqrt(T.globeR ** 2 - dy * dy));
    const ly = y - m.lidY;
    if (ly >= 0 && ly < 10) r = Math.max(r ?? 0, Math.sqrt(100 - ly * ly));
    return r;
  }

  buildGumball(x, y, z, yaw) {
    const T = GUMBALL;
    const M = (this.gumMats ||= {
      red: new THREE.MeshPhongMaterial({ color: '#d8202e', shininess: 60, flatShading: true }),
      gold: new THREE.MeshPhongMaterial({ color: '#f0c040', shininess: 90, flatShading: true }),
      steel: new THREE.MeshPhongMaterial({ color: '#d8dce4', shininess: 110, flatShading: true }),
      dark: new THREE.MeshLambertMaterial({ color: '#2a1a22' }),
      glass: new THREE.MeshPhongMaterial({ color: '#eaf8ff', specular: '#ffffff', shininess: 140, transparent: true, opacity: 0.2, depthWrite: false }),
      heap: new THREE.MeshPhongMaterial({ color: '#ffffff', shininess: 70 }), // tinted per gumball
      balls: GUM_COLORS.map((c) => new THREE.MeshPhongMaterial({ color: c, shininess: 70, emissive: c, emissiveIntensity: 0.08 })),
      ballGeo: new THREE.SphereGeometry(1, 14, 10),
    });
    const G = this.G, g = new THREE.Group(), geos = [], B = T.baseH, R = T.globeR, C = B + 2 + R * 0.9, lidY = C + Math.sqrt(R * R - 100);
    const mesh = (geo, mat, parent = g) => { geos.push(geo); const o = new THREE.Mesh(geo, mat); parent.add(o); return o; };
    const rAt = (h) => T.baseR - 1.5 * (h - 2) / (B - 2), face = Math.cos(Math.PI / 8); // the pedestal's radius, and its flat faces' share of it
    mesh(new THREE.CylinderGeometry(T.baseR + 2, T.baseR + 2.5, 10, 16), M.red).position.y = -3; // the plinth, sunk 8 m
    mesh(new THREE.CylinderGeometry(T.baseR + 2.2, T.baseR + 2.2, 0.8, 16), M.gold).position.y = 2.1;
    const ped = new THREE.CylinderGeometry(rAt(B), T.baseR, B - 2, 8);
    ped.rotateY(Math.PI / 8); // a flat face to the front
    mesh(ped, M.red).position.y = 2 + (B - 2) / 2;
    for (const h of [5, B - 1.5]) {
      const band = new THREE.CylinderGeometry(rAt(h) + 0.35, rAt(h) + 0.35, 1, 8);
      band.rotateY(Math.PI / 8);
      mesh(band, M.gold).position.y = h;
    }
    for (let k = 0; k < 8; k++) { // gold studs round the top band
      const a = k * Math.PI / 4, rr = rAt(B - 1.5) * face + 0.5;
      mesh(new THREE.SphereGeometry(0.6, 6, 4), M.gold).position.set(Math.sin(a) * rr, B - 1.5, Math.cos(a) * rr);
    }
    mesh(new THREE.CylinderGeometry(9, 10, 3, 16), M.steel).position.y = B + 1.5; // the collar
    const globe = mesh(new THREE.SphereGeometry(R, 28, 20), M.glass);
    globe.position.y = C;
    globe.renderOrder = 2;
    // The heap of gumballs inside, filling the globe to a little above its middle. It churns when the crank turns.
    const churn = new THREE.Group();
    churn.position.y = C;
    g.add(churn);
    const heap = new THREE.InstancedMesh(M.ballGeo, M.heap, 150), _m = new THREE.Matrix4(), _c = new THREE.Color(), _v = new THREE.Vector3();
    let n = 0;
    for (let k = 0; k < 900 && n < heap.count; k++) {
      _v.set(rand(-1, 1), rand(-1, 1), rand(-1, 1)).multiplyScalar(R - 2.6);
      if (_v.length() > R - 2.6 || _v.y > 5 + 2 * Math.cos(_v.x * 0.3) * Math.cos(_v.z * 0.3)) continue;
      _m.makeScale(2.3, 2.3, 2.3).setPosition(_v);
      heap.setMatrixAt(n, _m);
      heap.setColorAt(n, _c.set(GUM_COLORS[n % GUM_COLORS.length]));
      n++;
    }
    heap.count = n;
    churn.add(heap);
    // The lid: a red cap with a gold knob.
    mesh(new THREE.CylinderGeometry(10.6, 10.6, 2, 18), M.red).position.y = lidY;
    mesh(new THREE.SphereGeometry(10, 18, 8, 0, Math.PI * 2, 0, Math.PI / 2), M.red).position.y = lidY + 1;
    mesh(new THREE.CylinderGeometry(1.4, 2.4, 1.6, 10), M.gold).position.y = lidY + 11.6;
    mesh(new THREE.SphereGeometry(2.2, 10, 8), M.gold).position.y = lidY + 13.4;
    // The front: a steel plate with a coin slot, a price tag, the big crank and the chute with its flap.
    const py = B * 0.6, apo = rAt(py) * face;
    mesh(new THREE.BoxGeometry(9, 10, 0.6), M.steel).position.set(0, py, apo + 0.3);
    mesh(new THREE.BoxGeometry(0.8, 3, 0.4), M.dark).position.set(3, py + 3, apo + 0.7);
    mesh(new THREE.BoxGeometry(6, 2.2, 0.5), M.gold).position.set(0, py + 7.2, apo + 0.4);
    const crank = new THREE.Group();
    crank.position.set(0, py - 0.8, apo + 0.9);
    g.add(crank);
    mesh(new THREE.CylinderGeometry(3.2, 3.2, 0.8, 16), M.steel, crank).rotation.x = Math.PI / 2;
    mesh(new THREE.SphereGeometry(1, 8, 6), M.gold, crank).position.z = 0.6;
    mesh(new THREE.BoxGeometry(1, 4.4, 0.6), M.steel, crank).position.set(0, 2.2, 0.7);
    const grip = mesh(new THREE.CylinderGeometry(0.7, 0.7, 2.6, 8), M.red, crank);
    grip.rotation.x = Math.PI / 2;
    grip.position.set(0, 4.1, 1.9);
    const low = rAt(4.8) * face;
    mesh(new THREE.BoxGeometry(6, 5, 1), M.dark).position.set(0, 4.8, low + 0.1);
    const lip = mesh(new THREE.BoxGeometry(7, 0.8, 6), M.steel);
    lip.position.set(0, 2.4, low + 3);
    lip.rotation.x = 0.18; // sloping down and out
    for (const sx of [-3.5, 3.5]) mesh(new THREE.BoxGeometry(0.6, 1.8, 6), M.steel).position.set(sx, 3, low + 3);
    const flap = new THREE.Group();
    flap.position.set(0, 7.3, low + 0.7);
    g.add(flap);
    mesh(new THREE.BoxGeometry(5.6, 4.8, 0.4), M.gold, flap).position.y = -2.4;
    g.position.set(x, y, z);
    g.rotation.y = yaw;
    G.scene.add(g);
    this.gum = { group: g, geos, pos: g.position, yaw, C, lidY, crank, flap, churn, heap, chuteZ: low + 1, balls: [], wait: rand(1, 3), crankT: 0, spun: false, flapA: 0, bumpT: 0 };
    return this.gum;
  }

  // A gumball out of the chute's mouth, rolling off down the lip and away from the machine.
  spawnGumball(m = this.gum) {
    const T = GUMBALL, M = this.gumMats, cs = Math.cos(m.yaw), sn = Math.sin(m.yaw), ez = m.chuteZ, side = rand(-1.5, 1.5);
    const k = Math.floor(Math.random() * GUM_COLORS.length), mesh = new THREE.Mesh(M.ballGeo, M.balls[k]);
    mesh.scale.setScalar(T.ball);
    mesh.position.set(m.pos.x + ez * sn, m.pos.y + 2.4 + T.ball, m.pos.z + ez * cs);
    this.G.scene.add(mesh);
    const b = { mesh, pos: mesh.position, vel: new THREE.Vector3(T.push * sn + side * cs, 0, T.push * cs - side * sn), color: GUM_COLORS[k], t: 0, slow: 0 };
    m.balls.push(b);
    return b;
  }

  popGumball(i, many = 24) {
    const m = this.gum, b = m.balls[i];
    this.G.fx.emit(b.pos, many, { colors: [b.color, '#ffffff', '#ffd0ec'], speed: 14, life: 1, size: 2.5, gravity: -8 });
    this.G.scene.remove(b.mesh);
    m.balls.splice(i, 1);
  }

  updateGumball(dt) {
    const G = this.G, p = G.player, T = GUMBALL;
    if (this.gum && Math.hypot(this.gum.pos.x - p.pos.x, this.gum.pos.z - p.pos.z) > T.drop) this.dropGumball();
    if (!this.gum && !G.terrain.stale && (this.gumT -= dt) <= 0) { this.gumT = 0.5; this.placeGumball(); }
    const m = this.gum;
    if (!m) return;
    const near = p.pos.distanceToSquared(m.pos) < 1000 * 1000;
    // Every few seconds (while you're near enough to see it) the crank turns, the heap churns, and out pops a gumball.
    m.wait -= dt;
    if (m.crankT <= 0 && m.wait <= 0 && near && m.balls.length < T.max) { m.crankT = T.crank; m.spun = false; m.wait = rand(...T.every); }
    if (m.crankT > 0) {
      m.crankT = Math.max(0, m.crankT - dt);
      const k = 1 - m.crankT / T.crank;
      m.crank.rotation.z = -k * Math.PI * 2;
      m.churn.rotation.y += 1.2 * dt;
      m.churn.position.y = m.C + Math.abs(Math.sin(k * Math.PI * 5)) * 0.5;
      if (!m.spun && k >= 0.7) {
        m.spun = true;
        m.flapA = 1;
        const b = this.spawnGumball(m);
        G.fx.emit(b.pos, 12, { colors: ['#ffffff', '#ffd0ec', b.color], speed: 8, life: 0.8, size: 2, gravity: -4 });
      }
    } else m.churn.position.y = m.C;
    m.flapA = Math.max(0, m.flapA - dt * 1.2);
    m.flap.rotation.x = -1.1 * Math.min(1, m.flapA * 1.5);
    m.bumpT = Math.max(0, m.bumpT - dt);
    // The gumballs roll down the chute's lip and away down the hills (and bob along in water), spinning as they go.
    const h = (x, z) => G.terrain.surfaceHeight(x, z), sea = G.world.seaLevel, e = 2;
    for (let i = m.balls.length - 1; i >= 0; i--) {
      const b = m.balls[i], P = b.pos, V = b.vel;
      b.t += dt;
      const dx = P.x - m.pos.x, dz = P.z - m.pos.z, d = Math.hypot(dx, dz), keep = T.baseR + 2.5 + T.ball, chute = b.t < 0.7;
      const ground = h(P.x, P.z), wet = ground < sea;
      let floor = wet ? sea + T.ball * 0.4 + Math.sin(b.t * 2.5) * 0.3 : ground + T.ball;
      if (chute && d < keep) floor = Math.max(floor, m.pos.y + 2 + T.ball); // rolling off the lip over the plinth
      if (P.y - floor < 0.3 && !wet) {
        const gx = (h(P.x + e, P.z) - h(P.x - e, P.z)) / (2 * e), gz = (h(P.x, P.z + e) - h(P.x, P.z - e)) / (2 * e), k = T.gravity * 5 / 7 / (1 + gx * gx + gz * gz);
        V.x -= gx * k * dt; V.z -= gz * k * dt;
      }
      const drag = Math.exp(-(wet ? 1.5 : T.roll) * dt);
      V.x *= drag; V.z *= drag;
      V.y -= T.gravity * dt;
      P.x += V.x * dt; P.y += V.y * dt; P.z += V.z * dt;
      if (P.y <= floor) { P.y = floor; V.y = V.y < -6 ? -V.y * 0.35 : 0; } // a little bounce off a big drop
      // Never back into the machine (once it's off the lip).
      if (!chute && d < keep && P.y < m.pos.y + T.baseH + 5) {
        const nx = d > 1e-3 ? dx / d : Math.sin(m.yaw), nz = d > 1e-3 ? dz / d : Math.cos(m.yaw), vn = V.x * nx + V.z * nz;
        P.x = m.pos.x + nx * keep; P.z = m.pos.z + nz * keep;
        if (vn < 0) { V.x -= vn * nx * 1.3; V.z -= vn * nz * 1.3; }
      }
      const speed = Math.hypot(V.x, V.z);
      if (speed > 0.05) {
        _a.set(V.z, 0, -V.x).normalize();
        _qb.setFromAxisAngle(_a, speed * dt / T.ball);
        b.mesh.quaternion.premultiply(_qb);
      }
      if (speed > 3 && P.y - floor < 0.3 && p.pos.distanceToSquared(P) < 600 * 600) G.fx.emit(P, 4 * dt, { colors: ['#ffffff', b.color], speed: 2, life: 0.8, size: 1.2, drag: 1.5 }); // sugar dust
      b.slow = speed < 0.4 ? b.slow + dt : 0;
      if (b.t > T.life || b.slow > 4 || d > 600) { this.popGumball(i); continue; }
      // Shot: popped, for points.
      let shot = false;
      for (let j = p.bullets.length - 1; j >= 0; j--) {
        if (p.bullets[j].pos.distanceToSquared(P) < (T.ball + 2) ** 2) { p.removeBullet(j); shot = true; break; }
      }
      if (shot) {
        G.score += T.score;
        G.fx.popText(P.clone().setY(P.y + 5), `+${T.score} Gumball popped!`);
        G.audio.pop?.();
        if (!this.gumTip) { this.gumTip = true; G.ui.notify('Pop! Shoot the gumballs the machine rolls out for points.', 'info', 4, 1); }
        this.popGumball(i, 40);
        continue;
      }
      // Flown into: just a sticky splat, no harm done.
      if (!p.dead && p.pos.distanceTo(P) < T.ball + 2.5 * (p.sizeScale || 1)) {
        G.fx.popText(P.clone().setY(P.y + 5), 'Splat!');
        G.audio.pop?.();
        this.popGumball(i, 30);
      }
    }
    if (p.dead) return;
    // The machine itself: plinth, pedestal, globe and lid.
    const L = this.archLocal(m, _local), r = 2.5 * (p.sizeScale || 1), tr = this.gumRadius(m, L.y), d = Math.hypot(L.x, L.z);
    if (tr !== null && d < tr + r) {
      const cs = Math.cos(m.yaw), sn = Math.sin(m.yaw);
      const k = d > 1e-3 ? (tr + r - d) / d : 0, px = L.x * k, pz = d > 1e-3 ? L.z * k : tr + r;
      p.pos.x += px * cs + pz * sn; p.pos.z += -px * sn + pz * cs;
      if (m.bumpT <= 0) {
        m.bumpT = T.bumpEvery;
        p.damage(T.dmg);
        G.fx.emit(p.pos, 18, { colors: ['#d8202e', '#f0c040', '#ffffff'], speed: 18, life: 0.8, size: 4 });
        if (!this.gumBumpTip) { this.gumBumpTip = true; G.ui.notify('The gumball machine is solid! Shoot the gumballs it rolls out for points.', 'warn', 4, 1); }
      }
    }
  }
  // ---- Dune Sea: the camel caravan ---------------------------------------------------------------------------------
  get caravanInfo() { return this.caravan; }

  dropCaravan() {
    if (!this.caravan) return;
    this.G.scene.remove(this.caravan.group);
    for (const geo of this.caravan.geos) geo.dispose();
    this.caravan = null;
  }

  // A dry route ahead, roughly across your way: every point of it on sand above the sea.
  placeCaravan() {
    const G = this.G, p = G.player, f = p.forward.clone().setY(0), T = CARAVAN;
    if (f.lengthSq() < 1e-6) f.set(0, 0, -1);
    f.normalize();
    for (let tries = 0; tries < 6; tries++) {
      const d = rand(T.near, T.far), s = rand(-0.3, 0.3) * d, a = Math.atan2(-f.z, f.x) + Math.PI / 2 + rand(-0.5, 0.5) + (Math.random() < 0.5 ? 0 : Math.PI);
      const dx = Math.cos(a), dz = -Math.sin(a); // the way it walks
      const mx = p.pos.x + f.x * d - f.z * s, mz = p.pos.z + f.z * d + f.x * s;
      const x0 = mx - dx * T.route / 2, z0 = mz - dz * T.route / 2;
      let dry = true;
      for (let k = -2; k <= 10 && dry; k++) dry = G.terrain.surfaceHeight(x0 + dx * T.route * k / 8, z0 + dz * T.route * k / 8) > G.world.seaLevel + 2;
      if (!dry) continue;
      return this.buildCaravan(x0, z0, Math.atan2(dx, dz));
    }
    return null;
  }

  // One camel (its local +z is forward), on its own group so it can follow the ground. lead: with a rider.
  buildCamel(M, mesh, k, lead) {
    const c = new THREE.Group(), body = new THREE.Group();
    c.add(body);
    const ball = (sx, sy, sz, mat, x, y, z, parent = body) => { const o = mesh(new THREE.SphereGeometry(1, 10, 8), mat, parent); o.scale.set(sx, sy, sz); o.position.set(x, y, z); return o; };
    const box = (w, h, d, mat, x, y, z, parent = body) => { const o = mesh(new THREE.BoxGeometry(w, h, d), mat, parent); o.position.set(x, y, z); return o; };
    ball(1.35, 1.1, 2.5, M.camel, 0, 4.3, 0);
    ball(1.05, 1.0, 1.3, M.camel, 0, 5.4, -0.4); // the hump
    // Legs: hips at the corners, swinging from there; knobbly knees, dark hooves.
    const legs = [], hooves = [];
    for (const [lx, lz] of [[-0.8, 1.6], [0.8, 1.6], [-0.8, -1.7], [0.8, -1.7]]) {
      const hip = new THREE.Group();
      hip.position.set(lx, 3.9, lz);
      body.add(hip);
      box(0.55, 2.1, 0.6, M.camel, 0, -1, 0, hip);
      ball(0.36, 0.36, 0.36, M.camel, 0, -2.1, 0, hip);
      box(0.42, 1.8, 0.45, M.camel, 0, -3, 0, hip);
      hooves.push(box(0.7, 0.3, 0.8, M.hoof, 0, -3.8, 0.1, hip));
      legs.push(hip);
    }
    // The long neck curving up and forward to the head; it nods as it walks.
    const neck = new THREE.Group();
    neck.position.set(0, 4.6, 2.2);
    body.add(neck);
    const n1 = box(0.8, 2.6, 0.9, M.camel, 0, 1.0, 0.6, neck);
    n1.rotation.x = 0.7;
    const head = new THREE.Group();
    head.position.set(0, 2.2, 1.6);
    neck.add(head);
    box(0.8, 0.85, 1.7, M.camel, 0, 0, 0.5, head);
    box(0.62, 0.55, 0.5, M.hoof, 0, -0.15, 1.35, head); // the muzzle
    for (const ex of [-0.42, 0.42]) { box(0.12, 0.22, 0.22, M.dark, ex, 0.18, 0.7, head); box(0.18, 0.4, 0.18, M.camel, ex * 0.7, 0.55, -0.1, head); } // eyes, ears
    box(0.3, 1.1, 0.3, M.camel, 0, 3.9, -2.6).rotation.x = 0.35; // the tail
    // Tack: a striped rug over the hump; packs on the followers; the lead carries its rider.
    const rug = M.rugs[k % M.rugs.length];
    box(2.9, 0.25, 2.2, rug, 0, 5.75, 0.9);
    for (const sx of [-1, 1]) box(0.25, 1.4, 2.2, rug, sx * 1.45, 5.0, 0.9);
    box(3.0, 0.3, 0.3, M.gold, 0, 5.95, 2.05);
    if (lead) {
      const rider = new THREE.Group();
      rider.position.set(0, 6, 0.9);
      body.add(rider);
      mesh(new THREE.ConeGeometry(0.9, 2.8, 10), M.robe, rider).position.y = 1.2;
      ball(0.5, 0.55, 0.5, M.skin, 0, 2.9, 0, rider);
      ball(0.62, 0.42, 0.62, M.indigo, 0, 3.25, 0, rider); // the turban
      box(0.9, 0.9, 0.12, M.indigo, 0, 2.7, 0.45, rider); // the face veil
      for (const sx of [-1, 1]) box(0.3, 0.3, 1.6, M.robe, sx * 0.55, 2.1, 0.6, rider).rotation.x = 0.5; // arms on the reins
      box(0.06, 0.06, 3.2, M.dark, 0, 1.6, 1.8, rider).rotation.x = 0.35; // the reins
    } else {
      for (const sx of [-1, 1]) {
        box(0.9, 1.6, 1.6, M.pack, sx * 1.85, 4.4, -0.5);
        box(0.95, 0.2, 1.7, M.dark, sx * 1.85, 4.9, -0.5);
      }
      mesh(new THREE.CylinderGeometry(0.5, 0.5, 2.6, 8), M.rugs[(k + 1) % M.rugs.length], body).rotation.z = Math.PI / 2; // a rolled rug
      body.children[body.children.length - 1].position.set(0, 6.2, -0.9);
    }
    return { group: c, body, legs, hooves, lead, x: 0, z: 0, s: 0, ds: 0, neck, head, phase: rand(0, 6), walking: false, dustT: rand(0, 0.3) };
  }

  buildCaravan(x0, z0, yaw) {
    const T = CARAVAN;
    const M = (this.caravanMats ||= {
      camel: new THREE.MeshLambertMaterial({ color: '#c8965a', flatShading: true }),
      hoof: new THREE.MeshLambertMaterial({ color: '#6a4a30', flatShading: true }),
      dark: new THREE.MeshLambertMaterial({ color: '#2a1e18' }),
      robe: new THREE.MeshLambertMaterial({ color: '#f2ece0', flatShading: true }),
      indigo: new THREE.MeshLambertMaterial({ color: '#2e3f8a', flatShading: true }),
      skin: new THREE.MeshLambertMaterial({ color: '#a8704a', flatShading: true }),
      gold: new THREE.MeshLambertMaterial({ color: '#e8b830', flatShading: true }),
      pack: new THREE.MeshLambertMaterial({ color: '#8a6a44', flatShading: true }),
      rugs: ['#c0302a', '#2a6ab0', '#d88a20', '#7a2a7a'].map((c) => new THREE.MeshLambertMaterial({ color: c, flatShading: true })),
    });
    const G = this.G, g = new THREE.Group(), geos = [];
    const mesh = (geo, mat, parent) => { geos.push(geo); const o = new THREE.Mesh(geo, mat); parent.add(o); return o; };
    const camels = [];
    for (let k = 0; k < T.camels; k++) {
      const c = this.buildCamel(M, mesh, k, k === 0);
      g.add(c.group);
      camels.push(c);
    }
    G.scene.add(g);
    this.caravan = { group: g, geos, camels, x0, z0, yaw, dx: Math.sin(yaw), dz: Math.cos(yaw), s: T.spacing * (T.camels - 1), buzzed: false, bumpT: 0 };
    this.placeCamels(0);
    return this.caravan;
  }

  // Walk the caravan on by dt and set every camel on the ground underfoot, tilted to the slope.
  placeCamels(dt) {
    const t = this.caravan, T = CARAVAN, G = this.G, h = (x, z) => G.terrain.surfaceHeight(x, z);
    t.s = Math.min(T.route, t.s + T.speed * dt);
    t.camels.forEach((c, k) => {
      const s = Math.max(0, t.s - k * T.spacing);
      c.walking = dt > 0 && s > c.s + 1e-6;
      c.ds = s - c.s;
      c.s = s;
      c.x = t.x0 + t.dx * s; c.z = t.z0 + t.dz * s;
      const L = 2.5 * T.scale, W = 1.2 * T.scale, y = h(c.x, c.z), yf = h(c.x + t.dx * L, c.z + t.dz * L), yb = h(c.x - t.dx * L, c.z - t.dz * L);
      const yr = h(c.x + t.dz * W, c.z - t.dx * W), yl = h(c.x - t.dz * W, c.z + t.dx * W); // its right (+x) and left
      c.group.position.set(c.x, y, c.z);
      c.group.rotation.set(0, t.yaw, 0);
      c.group.scale.setScalar(T.scale);
      c.body.rotation.x = -Math.atan2(yf - yb, 2 * L); // nose up a rising dune
      c.roll = Math.atan2(yr - yl, 2 * W); // and leaning with the slope across it
    });
  }

  updateCaravan(dt) {
    const G = this.G, p = G.player, T = CARAVAN;
    const lead0 = this.caravan?.camels[0];
    if (lead0 && Math.hypot(lead0.x - p.pos.x, lead0.z - p.pos.z) > T.drop) this.dropCaravan();
    if (!this.caravan && !G.terrain.stale && (this.caravanT -= dt) <= 0) { this.caravanT = 0.5; this.placeCaravan(); }
    const t = this.caravan;
    if (!t) return;
    this.placeCamels(dt);
    const near = p.pos.distanceToSquared(t.camels[0].group.position) < 800 * 800;
    for (const c of t.camels) {
      // Legs swing in diagonal pairs, the neck nods, the body sways; at rest they stand and look about.
      if (c.walking) c.phase += c.ds / (T.swing * T.leg * T.scale); // a stance hoof moves back as fast as the ground goes by
      const w = c.walking ? 1 : 0, sw = Math.sin(c.phase) * T.swing * w;
      c.body.position.y = -T.leg * (1 - Math.cos(sw)); // dips as the legs swing out, so the hooves stay on the sand
      c.legs[0].rotation.x = sw; c.legs[3].rotation.x = sw;
      c.legs[1].rotation.x = -sw; c.legs[2].rotation.x = -sw;
      c.neck.rotation.x = c.walking ? Math.sin(c.phase * 2) * 0.12 : Math.sin(G.time * 0.6 + c.phase) * 0.08;
      c.head.rotation.y = c.walking ? 0 : Math.sin(G.time * 0.4 + c.phase) * 0.5;
      c.body.rotation.z = (c.roll || 0) + Math.sin(c.phase) * 0.04 * w;
      // Each leg reaches down (or folds up) to the sand under its own hoof, so none floats or sinks on a rough dune.
      if (near) {
        for (let pass = 0; pass < 2; pass++) { // twice: a tilted leg reaches a little less far than it stretches
          c.group.updateMatrixWorld(true);
          c.hooves.forEach((hf, i) => {
            hf.getWorldPosition(_q);
            const gap = _q.y - (G.terrain.surfaceHeight(_q.x, _q.z) + 0.2 * T.scale), leg = c.legs[i];
            leg.scale.y = Math.min(1.7, Math.max(0.5, leg.scale.y + gap / (T.leg * T.scale))); // too high: a longer leg
          });
        }
      }
      if (c.walking && near && (c.dustT -= dt) <= 0) {
        c.dustT = 0.35;
        G.fx.emit(c.group.position, 2, { colors: ['#e8c890', '#d8b070', '#f0dcb0'], speed: 3, life: 1.3, size: 2.5, gravity: 1, drag: 1.2 });
      }
    }
    t.bumpT = Math.max(0, t.bumpT - dt);
    if (p.dead) return;
    const r = 2.5 * (p.sizeScale || 1), cs = Math.cos(t.yaw), sn = Math.sin(t.yaw);
    let hit = false;
    for (const c of t.camels) {
      // Into the camel's own frame: x across, y up from its feet, z forward.
      const q = c.group.position, k = T.scale, dx = (p.pos.x - q.x) / k, dz = (p.pos.z - q.z) / k, rr = r / k;
      const lx = dx * cs - dz * sn, lz = dx * sn + dz * cs, ly = (p.pos.y - q.y) / k; // in the unscaled camel's metres
      const hx = (c.lead ? 1.6 : 2.4) + rr, z0 = -3.4 - rr, z1 = (ly > 4 ? 6.2 : 3.2) + rr, y1 = 6.6 + (c === t.camels[0] ? 3.5 : 0) + rr;
      if (Math.abs(lx) >= hx || lz <= z0 || lz >= z1 || ly >= y1 || ly <= -rr) continue;
      // Out along the shallowest way: sideways, ahead or behind, or up.
      const ox = (lx >= 0 ? hx : -hx) - lx, oz = (lz >= 0 ? z1 : z0) - lz, oy = y1 - ly;
      const m = Math.min(Math.abs(ox), Math.abs(oz), oy);
      let mx = 0, mz = 0;
      if (m === Math.abs(ox)) mx = ox * k; else if (m === Math.abs(oz)) mz = oz * k; else p.pos.y += oy * k;
      p.pos.x += mx * cs + mz * sn; p.pos.z += -mx * sn + mz * cs;
      hit = true;
    }
    // Low past the lead camel: buzzing the caravan.
    const lead = t.camels[0].group.position;
    if (!hit && !t.buzzed && !p.landed && Math.hypot(p.pos.x - lead.x, p.pos.y - lead.y - 4 * T.scale, p.pos.z - lead.z) < T.close) {
      t.buzzed = true;
      G.score += T.score;
      G.fx.popText(p.pos.clone().setY(p.pos.y + 6), `+${T.score} Buzzing the caravan!`);
      G.fx.emit(p.pos, 30, { colors: ['#e8c890', '#c0302a', '#2a6ab0', '#e8b830'], speed: 16, life: 1.4, size: 3, gravity: -5 });
    }
    if (hit && t.bumpT <= 0) {
      t.bumpT = T.bumpEvery;
      p.damage(T.dmg);
      G.fx.emit(p.pos, 18, { colors: ['#c8965a', '#e8c890', '#f2ece0'], speed: 18, life: 0.8, size: 4 });
      if (!this.caravanTip) { this.caravanTip = true; G.ui.notify('Camels are solid! Buzz low past the lead camel for points.', 'warn', 4, 1); }
    }
  }
  // ---- Meadowlands: the big red barn -------------------------------------------------------------------------------
  // One barn at a time, out ahead of you with a doorway facing your way: red plank walls with white trim, open doors at
  // both ends, a gambrel roof with a cupola and a rooster weathervane, a silo standing off one side, a stack of round
  // hay bales and a few chickens pecking about. In one door and out the other is "Barnstormer!", once per barn. Walls,
  // roof, silo and bales are solid (a little knock, shoved clear, never a wreck); the chickens just scatter.
  get barnInfo() { return this.barn; }

  dropBarn() {
    if (!this.barn) return;
    this.G.scene.remove(this.barn.group);
    for (const geo of new Set(this.barn.geos)) geo.dispose();
    this.barn = null;
  }

  // The ground at a point in a barn's frame (lx across, lz along the doors' line) for a barn at (x, z) facing yaw.
  barnGround(x, z, yaw, lx, lz) {
    const cs = Math.cos(yaw), sn = Math.sin(yaw);
    return this.G.terrain.surfaceHeight(x + lx * cs + lz * sn, z - lx * sn + lz * cs);
  }

  // Gently rolling dry ground ahead, with nothing rising into either doorway.
  placeBarn() {
    const G = this.G, p = G.player, f = p.forward.clone().setY(0), B = BARN, W = B.wid / 2, L = B.len / 2;
    if (f.lengthSq() < 1e-6) f.set(0, 0, -1);
    f.normalize();
    // The meadow rolls a lot, so look at a couple of dozen spots, each turned four ways, and take the first that fits.
    let x = 0, z = 0;
    for (let tries = 0; tries < 24 * 4; tries++) {
      if (tries % 4 === 0) { const d = rand(B.near, B.far), s = rand(-0.35, 0.35) * d; x = p.pos.x + f.x * d - f.z * s; z = p.pos.z + f.z * d + f.x * s; }
      // First with the doors' line pointing back at you (you see straight through), then turned along the hillside.
      const yaw = Math.atan2(p.pos.x - x, p.pos.z - z) + (tries % 4) * Math.PI / 4;
      const hs = [];
      for (const lx of [-W, 0, W]) for (const lz of [-L, -L / 2, 0, L / 2, L]) hs.push(this.barnGround(x, z, yaw, lx, lz));
      const lo = Math.min(...hs), hi = Math.max(...hs), sea = G.world.seaLevel;
      if (hi - lo > B.slope || lo < sea + 2) continue;
      // The floor sits on the highest ground of the footprint (walls and floor reach down into the rest), so no grass
      // pokes up inside; out of each door the meadow must not rise into the doorway.
      let open = true;
      for (const e of [-1, 1]) for (const k of [0.4, 1]) for (const lx of [-B.doorW / 2, 0, B.doorW / 2]) {
        const g = this.barnGround(x, z, yaw, lx, e * (L + B.apron * k));
        if (g > hi + 1 || g < sea + 1) open = false;
      }
      const silo = this.barnGround(x, z, yaw, W + B.siloGap + B.siloR, -L / 3);
      if (!open || silo < sea + 1 || silo < hi - B.base + 1) continue;
      return this.buildBarn(x, hi, z, yaw);
    }
    return null;
  }

  // The top of the roof at |x| = ax across the barn (above the floor): steep below the break, shallow above it. The
  // roof overhangs the walls by 1 m.
  barnRoof(ax) {
    const B = BARN;
    if (ax <= B.brkX) return B.ridge - (B.ridge - B.brk) * ax / B.brkX;
    return B.brk - (B.brk - B.eave) * (Math.min(ax, B.wid / 2 + 1) - B.brkX) / (B.wid / 2 - B.brkX);
  }

  // A chicken (local +z is forward, 2x size), on its own group so it can hop about.
  buildHen(M, mesh, brown) {
    const c = new THREE.Group(), feather = brown ? M.hen2 : M.hen;
    const ball = (sx, sy, sz, mat, x, y, z, parent = c) => { const o = mesh(new THREE.SphereGeometry(1, 8, 6), mat, parent); o.scale.set(sx, sy, sz); o.position.set(x, y, z); return o; };
    const box = (w, h, d, mat, x, y, z, parent = c) => { const o = mesh(new THREE.BoxGeometry(w, h, d), mat, parent); o.position.set(x, y, z); return o; };
    ball(0.42, 0.38, 0.55, feather, 0, 0.75, 0);
    ball(0.2, 0.34, 0.26, feather, 0, 1.02, -0.5).rotation.x = -0.5; // the tail
    const head = new THREE.Group();
    head.position.set(0, 1.08, 0.42);
    c.add(head);
    ball(0.2, 0.22, 0.22, feather, 0, 0.1, 0.06, head);
    const beak = mesh(new THREE.ConeGeometry(0.07, 0.2, 4), M.beak, head);
    beak.rotation.x = Math.PI / 2; beak.position.set(0, 0.07, 0.32);
    box(0.06, 0.14, 0.22, M.comb, 0, 0.34, 0.06, head);
    box(0.06, 0.12, 0.06, M.comb, 0, -0.06, 0.24, head); // the wattle
    const wings = [-1, 1].map((sx) => {
      const w = new THREE.Group();
      w.position.set(sx * 0.4, 0.88, 0);
      c.add(w);
      box(0.08, 0.32, 0.6, feather, sx * 0.04, -0.12, 0, w);
      return w;
    });
    for (const sx of [-1, 1]) box(0.05, 0.4, 0.05, M.beak, sx * 0.14, 0.2, 0);
    c.scale.setScalar(2);
    return { group: c, head, wings };
  }

  buildBarn(x, y, z, yaw) {
    const M = (this.barnMats ||= {
      red: new THREE.MeshLambertMaterial({ color: '#b3362c', flatShading: true }),
      red2: new THREE.MeshLambertMaterial({ color: '#8e2a24', flatShading: true }),
      trim: new THREE.MeshLambertMaterial({ color: '#f3eee4', flatShading: true }),
      roof: new THREE.MeshLambertMaterial({ color: '#4d4446', flatShading: true }),
      dark: new THREE.MeshLambertMaterial({ color: '#2a1e1a' }),
      floor: new THREE.MeshLambertMaterial({ color: '#8a6a44', flatShading: true }),
      stone: new THREE.MeshLambertMaterial({ color: '#8d877c', flatShading: true }),
      straw: new THREE.MeshLambertMaterial({ color: '#e6c25a', flatShading: true }),
      metal: new THREE.MeshLambertMaterial({ color: '#c3c8cc', flatShading: true }),
      metal2: new THREE.MeshLambertMaterial({ color: '#9aa2a8', flatShading: true }),
      iron: new THREE.MeshLambertMaterial({ color: '#2b2b2e', flatShading: true }),
      hen: new THREE.MeshLambertMaterial({ color: '#f4efe6', flatShading: true }),
      hen2: new THREE.MeshLambertMaterial({ color: '#c8884a', flatShading: true }),
      comb: new THREE.MeshLambertMaterial({ color: '#d8302a', flatShading: true }),
      beak: new THREE.MeshLambertMaterial({ color: '#f0b030', flatShading: true }),
    });
    const B = BARN, G = this.G, g = new THREE.Group(), geos = [], W = B.wid / 2, L = B.len / 2, T = B.wall;
    const mesh = (geo, mat, parent = g) => { geos.push(geo); const o = new THREE.Mesh(geo, mat); parent.add(o); return o; };
    const box = (w, h, d, mat, px, py, pz, parent = g) => { const o = mesh(new THREE.BoxGeometry(w, h, d), mat, parent); o.position.set(px, py, pz); return o; };
    const boxes = []; // the solid ones, in the barn's frame
    const solid = (x0, x1, z0, z1, y0, y1, o = {}) => boxes.push({ x0, x1, z0, z1, y0, y1, ...o });
    // Floor: planks sunk into the meadow, with straw strewn down the middle.
    box(B.wid, B.base, B.len, M.floor, 0, -B.base / 2, 0);
    box(B.wid + T + 0.8, B.base, B.len + T + 0.8, M.stone, 0, -B.base / 2 - 0.05, 0); // the fieldstone footing, on a slope
    solid(-W, W, -L, L, -B.base, 0, { floor: true });
    box(B.wid - 6, 0.3, B.len - 4, M.straw, 0, 0.15, 0);
    // The long walls: red boards with darker battens, white corner trim and white-framed windows.
    for (const sx of [-1, 1]) {
      const out = sx * (W + T / 2);
      box(T, B.eave + B.base, B.len, M.red, sx * W, (B.eave - B.base) / 2, 0);
      solid(W - T / 2, W + T / 2, -L, L, -B.base, B.eave, { mirror: sx });
      for (let k = -L + 5; k < L - 2; k += 5) box(0.3, B.eave - 1, 0.5, M.red2, out + sx * 0.12, B.eave / 2, k);
      for (const e of [-1, 1]) box(0.6, B.eave, 1.2, M.trim, out + sx * 0.2, B.eave / 2, e * (L - 0.4));
      box(0.6, 1, B.len, M.trim, out + sx * 0.2, B.eave - 0.5, 0);
      for (const k of [-L / 2, 0, L / 2]) {
        box(0.6, 4.6, 4.6, M.trim, out + sx * 0.2, 11, k);
        box(0.7, 3.8, 3.8, M.dark, out + sx * 0.25, 11, k);
        box(0.8, 3.8, 0.35, M.trim, out + sx * 0.3, 11, k);
        box(0.8, 0.35, 3.8, M.trim, out + sx * 0.3, 11, k);
      }
    }
    // The end walls: the gambrel gable with the big doorway cut out of it.
    const gable = new THREE.Shape();
    gable.moveTo(-W - T / 2, -B.base); gable.lineTo(W + T / 2, -B.base); gable.lineTo(W + T / 2, B.eave);
    gable.lineTo(B.brkX, B.brk); gable.lineTo(0, B.ridge); gable.lineTo(-B.brkX, B.brk); gable.lineTo(-W - T / 2, B.eave);
    gable.closePath();
    const hole = new THREE.Path();
    hole.moveTo(-B.doorW / 2, 0); hole.lineTo(-B.doorW / 2, B.doorH); hole.lineTo(B.doorW / 2, B.doorH); hole.lineTo(B.doorW / 2, 0);
    hole.closePath();
    gable.holes.push(hole);
    const endGeo = new THREE.ExtrudeGeometry(gable, { depth: T, bevelEnabled: false });
    endGeo.translate(0, 0, -T / 2);
    const leafW = B.doorW / 2, leafH = B.doorH, diag = Math.hypot(leafW - 1, leafH - 1), tilt = Math.atan2(leafH - 1, leafW - 1);
    for (const e of [-1, 1]) {
      mesh(endGeo, M.red).position.z = e * L;
      const fz = e * (L + T / 2 + 0.3);
      for (const sx of [-1, 1]) box(1, B.doorH + 1, 0.6, M.trim, sx * (B.doorW / 2 + 0.5), B.doorH / 2, fz);
      box(B.doorW + 2, 1, 0.6, M.trim, 0, B.doorH + 0.5, fz);
      box(B.doorW + 6, 0.5, 0.7, M.iron, 0, B.doorH + 1.6, e * (L + T / 2 + 0.5)); // the hinge rail
      // The doors, swung wide open: red, framed and crossed in white.
      for (const sx of [-1, 1]) {
        const hinge = new THREE.Group();
        hinge.position.set(sx * (B.doorW / 2 + 0.2), 0, e * (L + T / 2 + 0.6));
        hinge.rotation.y = -e * sx * 0.45; // open about 155 degrees: the far edge stands off the wall
        g.add(hinge);
        const lx = sx * leafW / 2;
        box(leafW, leafH, 0.5, M.red, lx, leafH / 2, 0, hinge);
        for (const yy of [0.4, leafH - 0.4]) box(leafW, 0.8, 0.7, M.trim, lx, yy, 0, hinge);
        for (const xx of [0.4, leafW - 0.4]) box(0.8, leafH, 0.7, M.trim, sx * xx, leafH / 2, 0, hinge);
        for (const s of [-1, 1]) box(diag, 0.7, 0.7, M.trim, lx, leafH / 2, 0, hinge).rotation.z = s * tilt;
      }
      // The hayloft door up in the gable, with its hoist beam.
      box(6.6, 6.6, 0.5, M.trim, 0, 21.5, fz);
      box(5.4, 5.4, 0.6, M.red2, 0, 21.5, fz + e * 0.05);
      for (const s of [-1, 1]) box(7, 0.5, 0.7, M.trim, 0, 21.5, fz + e * 0.1).rotation.z = s * Math.PI / 4;
      box(1, 1, 4, M.floor, 0, 27, e * (L + 2));
    }
    // The roof: four long panels (steep below the break, shallow above it), white boards along the gable edges, a
    // ridge cap, and a little cupola with the weathervane on top.
    const prof = [[W + 1, this.barnRoof(W + 1)], [B.brkX, B.brk], [0, B.ridge]];
    for (let i = 0; i < 2; i++) {
      const [x1, y1] = prof[i], [x2, y2] = prof[i + 1], len = Math.hypot(x1 - x2, y1 - y2), a = Math.atan2(y1 - y2, x1 - x2);
      const nx = -Math.sin(a), ny = Math.cos(a); // the panel's outward normal (on the +x side)
      for (const sx of [-1, 1]) {
        const px = sx * ((x1 + x2) / 2 + nx * 0.4), py = (y1 + y2) / 2 + ny * 0.4;
        box(len + 0.6, 0.8, B.len + 3, M.roof, px, py, 0).rotation.z = sx * a;
        for (const e of [-1, 1]) box(len + 0.6, 1, 0.5, M.trim, sx * ((x1 + x2) / 2 + nx * 0.9), (y1 + y2) / 2 + ny * 0.9, e * (L + 1.6)).rotation.z = sx * a;
      }
    }
    box(1.6, 0.8, B.len + 3, M.roof, 0, B.ridge + 0.7, 0);
    box(4, 3.6, 4, M.red, 0, B.ridge + 2.4, 0);
    for (const k of [-1, 1]) { box(4.2, 0.4, 4.2, M.trim, 0, B.ridge + 0.8 + k * 1.6 + 1.6, 0); }
    box(4.1, 1.6, 3.2, M.dark, 0, B.ridge + 2.4, 0); box(3.2, 1.6, 4.1, M.dark, 0, B.ridge + 2.4, 0); // the vents
    const cap = mesh(new THREE.ConeGeometry(3.6, 2.6, 4), M.roof);
    cap.position.y = B.ridge + 5.5; cap.rotation.y = Math.PI / 4;
    box(0.25, 4, 0.25, M.iron, 0, B.ridge + 8.5, 0);
    for (const a of [0, Math.PI / 2]) box(3, 0.15, 0.15, M.iron, 0, B.ridge + 8, 0).rotation.y = a; // the compass arms
    const vane = new THREE.Group();
    vane.position.y = B.ridge + 9.6;
    g.add(vane);
    box(0.18, 0.18, 4.2, M.iron, 0, 0, 0, vane); // the arrow: its point into the wind (local +z), the fin behind
    const tipC = mesh(new THREE.ConeGeometry(0.35, 0.8, 4), M.iron, vane);
    tipC.rotation.x = Math.PI / 2; tipC.position.z = 2.4;
    box(0.12, 0.9, 1, M.iron, 0, 0.2, -2, vane);
    box(0.14, 1.1, 1.7, M.iron, 0, 1.1, 0.1, vane); // the rooster: body, tail, neck and head, comb
    box(0.14, 1.4, 0.6, M.iron, 0, 1.5, -0.9, vane);
    box(0.14, 0.9, 0.5, M.iron, 0, 2, 0.8, vane);
    box(0.14, 0.4, 0.5, M.comb, 0, 2.6, 0.85, vane);
    box(0.14, 0.6, 0.12, M.iron, 0, 0.45, 0.2, vane);
    // The silo off the +x side: banded, with a domed cap and a ladder.
    const so = { x: W + B.siloGap + B.siloR, z: -L / 3 }, R = B.siloR, H = B.siloH;
    mesh(new THREE.CylinderGeometry(R, R, H + B.base, 14), M.metal).position.set(so.x, (H - B.base) / 2, so.z);
    for (let h = 4; h < H; h += 6) mesh(new THREE.CylinderGeometry(R + 0.15, R + 0.15, 0.5, 14), M.metal2).position.set(so.x, h, so.z);
    mesh(new THREE.SphereGeometry(R, 14, 7, 0, Math.PI * 2, 0, Math.PI / 2), M.metal2).position.set(so.x, H, so.z);
    box(1.2, 1, 1.2, M.metal2, so.x, H + R + 0.3, so.z);
    for (const sx of [-0.6, 0.6]) box(0.15, H, 0.15, M.iron, so.x - R - 0.3, H / 2, so.z + sx);
    for (let h = 1; h < H; h += 1.2) box(0.12, 0.12, 1.3, M.iron, so.x - R - 0.3, h, so.z);
    // Round hay bales stacked against the +x wall, nearer the doors you came in by.
    const bz = L / 3, bx = W + T / 2 + 2.5, br = 2.4;
    const bg = this.barnGround(x, z, yaw, bx, bz) - y; // they sit on the meadow there, not on the floor's level
    const bales = [[bz - 5, 0], [bz, 0], [bz + 5, 0], [bz - 2.5, 1], [bz + 2.5, 1]];
    for (const [zz, row] of bales) {
      const by = bg + br - 0.3 + row * (br * 1.7);
      const bale = mesh(new THREE.CylinderGeometry(br, br, 4.6, 12), M.straw);
      bale.rotation.z = Math.PI / 2; bale.position.set(bx, by, zz);
      for (const s of [-1, 1]) {
        const band = mesh(new THREE.CylinderGeometry(br + 0.05, br + 0.05, 0.25, 12), M.floor);
        band.rotation.z = Math.PI / 2; band.position.set(bx + s * 1.2, by, zz);
      }
    }
    solid(W + T / 2, bx + 2.3, bz - 7.4, bz + 7.4, -B.base, bg + br * 2.7 + br - 0.3);
    // Chickens, pecking about on the -x side, out of both doorways.
    const hens = [];
    for (let k = 0; k < B.chickens; k++) {
      const h = this.buildHen(M, mesh, k % 3 === 2);
      h.lx = -(W + rand(5, 16)); h.lz = rand(-L / 2.5, L / 2.5);
      h.y = this.barnGround(x, z, yaw, h.lx, h.lz) - y;
      h.group.position.set(h.lx, h.y, h.lz);
      h.group.rotation.y = rand(0, Math.PI * 2);
      h.state = 'peck'; h.t = 0; h.phase = rand(0, 6); h.from = [0, 0]; h.to = [0, 0];
      g.add(h.group);
      hens.push(h);
    }
    this.mergeStatic(g, [vane, ...hens.map((h) => h.group)], geos);
    g.position.set(x, y, z);
    g.rotation.y = yaw;
    G.scene.add(g);
    this.barn = { group: g, geos, vane, hens, boxes, silo: so, pos: g.position, yaw, heading: rand(0, Math.PI * 2), seed: rand(0, 10), stormed: false, inside: 0, bumpT: 0, prevZ: null };
    return this.barn;
  }

  // A barn is a couple of hundred little boxes: draw everything that never moves as one mesh per material. keep: the
  // groups that move (left as they are).
  mergeStatic(g, keep, geos) {
    g.updateMatrixWorld(true);
    const skip = new Set(), by = new Map(), gone = [];
    for (const k of keep) k.traverse((o) => skip.add(o));
    g.traverse((o) => {
      if (!o.isMesh || skip.has(o)) return;
      const geo = o.geometry.index ? o.geometry.toNonIndexed() : o.geometry.clone();
      geo.applyMatrix4(o.matrixWorld);
      for (const k of Object.keys(geo.attributes)) if (k !== 'position' && k !== 'normal') geo.deleteAttribute(k);
      if (!by.has(o.material)) by.set(o.material, []);
      by.get(o.material).push(geo);
      gone.push(o);
    });
    for (const o of gone) { o.parent.remove(o); o.geometry.dispose(); }
    for (const [mat, list] of by) {
      const merged = mergeGeometries(list);
      for (const geo of list) geo.dispose();
      g.add(new THREE.Mesh(merged, mat));
      geos.push(merged);
    }
  }

  updateBarn(dt) {
    const G = this.G, p = G.player, B = BARN;
    if (this.barn && Math.hypot(this.barn.pos.x - p.pos.x, this.barn.pos.z - p.pos.z) > B.drop) this.dropBarn();
    if (!p.landed && !p.dead) this.barnWait -= dt;
    if (!this.barn && this.barnWait <= 0 && !G.terrain.stale && (this.barnT -= dt) <= 0) { this.barnT = 0.5; this.placeBarn(); }
    const b = this.barn;
    if (!b) return;
    const t = G.time;
    // The weathervane: a lazy meadow breeze that wanders and drops away now and then (the vane holds still then),
    // or the game's own wind when there is one. A little wobble in the stronger puffs.
    const air = _a.copy(p.wind).add(p.gust);
    let target, strength;
    if (air.lengthSq() > 1) { target = Math.atan2(-air.x, -air.z); strength = 1; }
    else {
      target = b.seed + 0.9 * Math.sin(t * 0.031 + b.seed) + 0.5 * Math.sin(t * 0.077);
      strength = Math.max(0, Math.sin(t * 0.13 + b.seed) * 0.6 + 0.5);
    }
    let da = (target - b.heading) % (Math.PI * 2);
    if (da > Math.PI) da -= Math.PI * 2; else if (da < -Math.PI) da += Math.PI * 2;
    b.heading += da * Math.min(1, dt * 0.8 * strength);
    b.vane.rotation.y = b.heading - b.yaw + 0.18 * strength * Math.sin(t * 2.3 + b.seed) * Math.sin(t * 0.7);
    this.updateHens(b, dt);
    b.bumpT = Math.max(0, b.bumpT - dt);
    if (p.dead) { b.prevZ = null; b.inside = 0; return; }
    const L = this.archLocal(b, _local), r = 2.5 * (p.sizeScale || 1), W = B.wid / 2, Lz = B.len / 2, T = B.wall;
    // Barnstorming: in through one doorway, out through the other.
    if (Math.abs(L.x) > W + 2) b.inside = 0;
    if (b.prevZ !== null && Math.abs(L.x) < B.doorW / 2 && L.y > -2 && L.y < B.doorH) {
      for (const e of [-1, 1]) {
        const wall = e * Lz;
        if (Math.sign(b.prevZ - wall) === Math.sign(L.z - wall)) continue;
        if (Math.abs(L.z) < Math.abs(b.prevZ)) { b.inside = e; continue; } // in through the e end
        if (b.inside === -e && !b.stormed) {
          b.stormed = true;
          G.score += B.score;
          G.fx.popText(p.pos.clone().setY(p.pos.y + 6), `+${B.score} Barnstormer!`);
          const cs = Math.cos(b.yaw), sn = Math.sin(b.yaw), oz = e * (Lz + 4);
          _b.set(b.pos.x + oz * sn, b.pos.y + 5, b.pos.z + oz * cs); // a puff of straw blown out after you
          G.fx.emit(_b, 36, { colors: ['#e6c25a', '#f2dc8a', '#c8a040'], speed: 14, up: 4, life: 1.6, size: 3, gravity: -4, drag: 0.5 });
        }
        b.inside = 0;
      }
    }
    b.prevZ = L.z;
    // Solid wood, tin and hay: push out of anything you're in, with a small knock once a second.
    let hit = false;
    const push = (mx, my, mz) => {
      const cs = Math.cos(b.yaw), sn = Math.sin(b.yaw);
      p.pos.x += mx * cs + mz * sn; p.pos.z += -mx * sn + mz * cs; p.pos.y += my;
      this.archLocal(b, L);
      hit = true;
    };
    const sgn = (v) => (v < 0 ? -1 : 1);
    const least = (opts) => opts.reduce((a, o) => (Math.abs(o[0]) + Math.abs(o[1]) + Math.abs(o[2]) < Math.abs(a[0]) + Math.abs(a[1]) + Math.abs(a[2]) ? o : a));
    for (const s of b.boxes) {
      if (s.floor && p.landed) continue; // taxiing goes by the meadow under the wheels
      const x0 = s.mirror === -1 ? -s.x1 : s.x0, x1 = s.mirror === -1 ? -s.x0 : s.x1;
      if (L.x < x0 - r || L.x > x1 + r || L.z < s.z0 - r || L.z > s.z1 + r || L.y < s.y0 - r || L.y > s.y1 + r) continue;
      const was = hit;
      push(...least([[x0 - r - L.x, 0, 0], [x1 + r - L.x, 0, 0], [0, 0, s.z0 - r - L.z], [0, 0, s.z1 + r - L.z], [0, s.y1 + r - L.y, 0]]));
      if (s.floor) hit = was; // skimming the planks only lifts you: flying low through the barn is the fun of it
    }
    // The end walls (the doorway cut out), and the roof over it all.
    for (const e of [-1, 1]) {
      const wall = e * Lz, ax = Math.abs(L.x);
      if (Math.abs(L.z - wall) >= T / 2 + r || ax >= W + T / 2 + r || L.y < -B.base || L.y > this.barnRoof(Math.min(ax, W)) + r) continue;
      if (ax < B.doorW / 2 - r && L.y < B.doorH - r) continue; // clean through the doorway
      const side = Math.sign((b.prevZ ?? L.z) - wall) || e, opts = [[0, 0, wall + side * (T / 2 + r) - L.z]];
      if (L.y < B.doorH - r) opts.push([sgn(L.x) * (B.doorW / 2 - r) - L.x, 0, 0]); // a jamb: nudged into the doorway
      if (ax < B.doorW / 2 - r) opts.push([0, B.doorH - r - L.y, 0]); // the lintel: nudged down into it
      push(...least(opts));
    }
    {
      const ax = Math.abs(L.x), top = this.barnRoof(ax);
      if (ax < W + 1 + r && Math.abs(L.z) < Lz + 1.6 + r && L.y > B.eave - r && L.y < top + r) {
        const opts = [[0, top + r - L.y, 0], [sgn(L.x) * (W + 1 + r) - L.x, 0, 0], [0, 0, sgn(L.z) * (Lz + 1.6 + r) - L.z]];
        if (ax < W - T / 2 && Math.abs(L.z) < Lz) opts.push([0, B.eave - r - L.y, 0]); // inside: under the rafters
        push(...least(opts));
      }
    }
    // The silo: a tin drum with a dome.
    {
      const dx = L.x - b.silo.x, dz = L.z - b.silo.z, R = B.siloR, H = B.siloH, d = Math.hypot(dx, dz);
      if (L.y > H) {
        const up = L.y - H, d3 = Math.hypot(dx, up, dz);
        if (d3 < R + r) { const k = d3 > 1e-3 ? (R + r - d3) / d3 : 0; push(dx * k, d3 > 1e-3 ? up * k : R + r, dz * k); }
      } else if (L.y > -B.base && d < R + r) {
        const k = d > 1e-3 ? (R + r - d) / d : 0;
        push(d > 1e-3 ? dx * k : R + r, 0, dz * k);
      }
    }
    if (hit && b.bumpT <= 0) {
      b.bumpT = B.bumpEvery;
      p.damage(B.dmg);
      G.fx.emit(p.pos, 18, { colors: ['#b3362c', '#f3eee4', '#e6c25a'], speed: 18, life: 0.8, size: 4 });
      if (!this.barnTip) { this.barnTip = true; G.ui.notify('Barns are sturdier than they look! Fly in one door and out the other.', 'warn', 4, 1); }
    }
  }

  // The chickens peck about; fly by low and close and they scatter in a flap of feathers, then settle and peck again.
  updateHens(b, dt) {
    const G = this.G, p = G.player, B = BARN, t = G.time, cs = Math.cos(b.yaw), sn = Math.sin(b.yaw);
    const world = (lx, lz) => _q.set(b.pos.x + lx * cs + lz * sn, 0, b.pos.z - lx * sn + lz * cs);
    const L = this.archLocal(b, _local);
    for (const h of b.hens) {
      h.t += dt;
      const near = !p.dead && h.state !== 'flee' && Math.hypot(L.x - h.lx, L.z - h.lz) < B.scare && L.y - h.y < B.scareUp;
      if (near) {
        const ax = h.lx - L.x, az = h.lz - L.z, a = Math.hypot(ax, az) || 1;
        h.from = [h.lx, h.lz]; h.to = [Math.min(h.lx + (ax / a) * B.flee, -(B.wid / 2 + B.wall + 1)), h.lz + (az / a) * B.flee]; // never into the barn
        h.state = 'flee'; h.t = 0;
        h.group.rotation.y = Math.atan2(ax, az);
        _b.copy(world(h.lx, h.lz)).setY(b.pos.y + h.y + 1.5);
        G.fx.emit(_b, 2, { colors: ['#ffffff', '#f4efe6', '#c8884a'], speed: 5, up: 3, life: 1.5, size: 1.5, gravity: -1.5, drag: 1.2 });
      }
      if (h.state === 'flee') {
        const k = Math.min(1, h.t / 0.9);
        h.lx = h.from[0] + (h.to[0] - h.from[0]) * k; h.lz = h.from[1] + (h.to[1] - h.from[1]) * k;
        const w = world(h.lx, h.lz);
        h.y = G.terrain.surfaceHeight(w.x, w.z) - b.pos.y;
        h.group.position.set(h.lx, h.y + B.hop * 4 * k * (1 - k), h.lz);
        const flap = 0.4 + 0.9 * Math.abs(Math.sin(h.t * 28));
        h.wings[0].rotation.z = -flap; h.wings[1].rotation.z = flap;
        h.head.rotation.x = -0.3;
        if (k >= 1) { h.state = 'settle'; h.t = 0; h.wings[0].rotation.z = h.wings[1].rotation.z = 0; }
      } else if (h.state === 'settle') {
        h.head.rotation.x = -0.15 + 0.1 * Math.sin(h.t * 9); // a startled look around
        h.group.position.y = h.y;
        if (h.t > B.settle) { h.state = 'peck'; h.t = 0; }
      } else { // pecking: a quick dip now and then
        h.head.rotation.x = 1.1 * Math.max(0, Math.sin(t * 2.6 + h.phase)) ** 6;
        h.group.position.y = h.y;
      }
    }
  }

  // Giant's Garden: the watering can.
  get canInfo() { return this.can; }

  dropCan() {
    if (!this.can) return;
    this.G.scene.remove(this.can.group);
    for (const geo of new Set(this.can.geos)) geo.dispose();
    for (const m of this.can.rippleMats) m.dispose();
    this.can = null;
  }

  // Fairly level ground ahead for the can's foot, and dry ground under its spout for the water to land on.
  placeCan() {
    const G = this.G, p = G.player, f = p.forward.clone().setY(0), C = CAN, R = C.R, sea = G.world.seaLevel;
    if (f.lengthSq() < 1e-6) f.set(0, 0, -1);
    f.normalize();
    let x = 0, z = 0;
    for (let tries = 0; tries < 24 * 4; tries++) {
      if (tries % 4 === 0) { const d = rand(C.near, C.far), s = rand(-0.35, 0.35) * d; x = p.pos.x + f.x * d - f.z * s; z = p.pos.z + f.z * d + f.x * s; }
      // First with the handle's gap facing you (you fly straight through), then turned a quarter at a time.
      const yaw = Math.atan2(p.pos.x - x, p.pos.z - z) + (tries % 4) * Math.PI / 2;
      const hs = [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1], [0.7, 0.7], [-0.7, 0.7], [0.7, -0.7], [-0.7, -0.7]].map(([a, b]) => this.barnGround(x, z, yaw, a * R, b * R));
      const lo = Math.min(...hs), hi = Math.max(...hs);
      if (hi - lo > C.slope || lo < sea + 2) continue;
      const fx = R + C.spoutLen + 2.5, fs = [[0, 0], [6, 0], [-6, 0], [0, 6], [0, -6]].map(([a, b]) => this.barnGround(x, z, yaw, fx + a, b));
      const foot = Math.max(...fs);
      if (Math.min(...fs) < sea + 1 || foot - Math.min(...fs) > 1.5 || foot > lo + 12) continue; // a flat, dry spot for the puddle
      return this.buildCan(x, lo, z, yaw, foot - lo);
    }
    return null;
  }

  buildCan(x, y, z, yaw, footY) {
    const M = (this.canMats ||= {
      paint: new THREE.MeshLambertMaterial({ color: '#2f9e8f', flatShading: true }),
      paint2: new THREE.MeshLambertMaterial({ color: '#237a6f', flatShading: true }),
      brass: new THREE.MeshLambertMaterial({ color: '#d9b45a', flatShading: true }),
      tin: new THREE.MeshLambertMaterial({ color: '#b9c3c8', flatShading: true }),
      dark: new THREE.MeshLambertMaterial({ color: '#28323a' }),
      water: new THREE.MeshLambertMaterial({ color: '#7cc8f0', transparent: true, opacity: 0.75 }),
      drop: new THREE.MeshLambertMaterial({ color: '#a8dcff', transparent: true, opacity: 0.8 }),
      petal: new THREE.MeshLambertMaterial({ color: '#fff6f0', flatShading: true }),
      petal2: new THREE.MeshLambertMaterial({ color: '#ffb3c8', flatShading: true }),
      heart: new THREE.MeshLambertMaterial({ color: '#ffd23a', flatShading: true }),
      leaf: new THREE.MeshLambertMaterial({ color: '#4c9a3a', flatShading: true }),
    });
    const C = CAN, g = new THREE.Group(), geos = [], R = C.R, H = C.H;
    const mesh = (geo, mat, parent = g) => { geos.push(geo); const o = new THREE.Mesh(geo, mat); parent.add(o); return o; };
    // The can: a painted drum sunk a little into the bed, with brass bands, a rolled rim and water inside.
    mesh(new THREE.CylinderGeometry(R, R * 1.04, H + 4, 32), M.paint).position.y = H / 2 - 2;
    for (const [yy, rr] of [[1.2, R * 1.04], [H * 0.45, R + 0.1], [H - 1.4, R + 0.1]]) {
      const band = mesh(new THREE.TorusGeometry(rr, 0.55, 6, 32), M.brass);
      band.rotation.x = Math.PI / 2; band.position.y = yy;
    }
    const rim = mesh(new THREE.TorusGeometry(R, 0.9, 8, 32), M.tin);
    rim.rotation.x = Math.PI / 2; rim.position.y = H;
    const water = mesh(new THREE.CircleGeometry(R - 0.6, 28), M.water);
    water.rotation.x = -Math.PI / 2; water.position.y = H - 2.5;
    mesh(new THREE.CylinderGeometry(R - 0.7, R - 0.7, 1, 28, 1, true), M.paint2).position.y = H - 0.6; // the inside of the rim
    // Painted daisies around the sides.
    for (const [ang, yy, sc, pm] of [[0.25, 11, 1, M.petal], [-0.55, 17, 0.8, M.petal2], [1.1, 7, 0.9, M.petal2], [2.6, 13, 1, M.petal], [-1.9, 9, 0.85, M.petal], [3.6, 18, 0.75, M.petal2]]) {
      const fl = new THREE.Group();
      const rr = R * 1.04 - R * 0.04 * (yy + 4) / (H + 4) + 0.3; // on the drum, which flares a little toward the foot
      fl.position.set(Math.sin(ang) * rr, yy, Math.cos(ang) * rr);
      fl.rotation.y = ang;
      fl.scale.setScalar(sc);
      g.add(fl);
      for (let k = 0; k < 6; k++) {
        const a = k * Math.PI / 3, pt = mesh(new THREE.SphereGeometry(1, 7, 5), pm, fl);
        pt.scale.set(0.9, 2, 0.25); pt.position.set(Math.cos(a) * 2, Math.sin(a) * 2, 0); pt.rotation.z = a - Math.PI / 2;
      }
      mesh(new THREE.SphereGeometry(1.1, 8, 6), M.heart, fl).scale.set(1, 1, 0.45);
      const leaf = mesh(new THREE.SphereGeometry(1, 6, 4), M.leaf, fl);
      leaf.scale.set(0.8, 2.2, 0.2); leaf.position.set(1.6, -4.4, 0); leaf.rotation.z = -0.7;
      const stem = mesh(new THREE.BoxGeometry(0.4, 4.5, 0.2), M.leaf, fl);
      stem.position.set(0, -4, 0);
    }
    // The top handle: an arch over the mouth, from the back to the spout side, with brass sockets.
    const handle = mesh(new THREE.TorusGeometry(C.handleR, C.tube, 10, 32, Math.PI), M.paint2);
    handle.position.y = H;
    for (const sx of [-1, 1]) mesh(new THREE.CylinderGeometry(2.2, 2.6, 2, 12), M.brass).position.set(sx * C.handleR, H + 0.4, 0);
    // The back handle, bowed out the far side.
    const back = mesh(new THREE.TorusGeometry(C.backR, C.tube * 0.9, 8, 24, Math.PI), M.paint2);
    back.rotation.z = Math.PI / 2; back.position.set(-R, H * 0.55, 0);
    // The spout: a long tapering tin pipe out of the low side, up to a brass rose that drips.
    const a = new THREE.Vector3(R - 1, 5, 0), tip = new THREE.Vector3(R + C.spoutLen, C.spoutTip, 0), dir = tip.clone().sub(a);
    const len = dir.length();
    dir.normalize();
    const spout = mesh(new THREE.CylinderGeometry(1.9, 3.4, len, 16), M.paint);
    spout.quaternion.setFromUnitVectors(_Y, dir); spout.position.copy(a).addScaledVector(dir, len / 2);
    const collar = mesh(new THREE.CylinderGeometry(4.2, 4.2, 2.4, 16), M.brass);
    collar.quaternion.copy(spout.quaternion); collar.position.copy(a).addScaledVector(dir, 2.5);
    const rose = mesh(new THREE.CylinderGeometry(C.roseR, 2.2, 3.4, 18), M.brass);
    rose.quaternion.copy(spout.quaternion); rose.position.copy(tip).addScaledVector(dir, 1.6);
    const face = new THREE.Group(); // the rose's holes
    face.quaternion.copy(spout.quaternion); face.position.copy(tip).addScaledVector(dir, 3.35);
    g.add(face);
    for (let k = 0; k < 13; k++) {
      const r = k === 0 ? 0 : k < 7 ? 1.8 : 3.5, ang = k < 7 ? k * Math.PI / 3 : k * Math.PI / 3 + 0.5;
      mesh(new THREE.CylinderGeometry(0.42, 0.42, 0.2, 6), M.dark, face).position.set(Math.cos(ang) * r, 0, Math.sin(ang) * r);
    }
    const roseC = tip.clone().addScaledVector(dir, 1.6);
    // The puddle under the rose, and its ripples.
    const sx = roseC.x + 1.5;
    const pud = mesh(new THREE.CircleGeometry(10, 24), M.water);
    pud.rotation.x = -Math.PI / 2; pud.position.set(sx, footY + 0.3, 0);
    const rippleMats = [0, 1].map(() => M.drop.clone()); // each fades as it spreads
    const ripples = rippleMats.map((mat) => {
      const rp = mesh(new THREE.TorusGeometry(4, 0.25, 4, 24), mat);
      rp.rotation.x = Math.PI / 2; rp.position.set(sx, footY + 0.5, 0);
      return rp;
    });
    // The drops, falling from the rose to the puddle.
    const drops = new THREE.Group();
    g.add(drops);
    const dropGeo = new THREE.SphereGeometry(0.55, 6, 4);
    geos.push(dropGeo);
    const list = [];
    for (let k = 0; k < C.drops; k++) {
      const o = new THREE.Mesh(dropGeo, M.drop);
      o.scale.set(1, 2.4, 1);
      drops.add(o);
      const ang = rand(0, Math.PI * 2), r = Math.sqrt(rand(0, 1)) * (C.streamR - 1);
      list.push({ o, x: sx + Math.cos(ang) * r, z: Math.sin(ang) * r, ph: rand(0, 1) });
    }
    this.mergeStatic(g, [drops, ...ripples], geos);
    g.position.set(x, y, z);
    g.rotation.y = yaw;
    this.G.scene.add(g);
    this.can = { group: g, geos, rippleMats, drops: list, ripples, pos: g.position, yaw, top: roseC.y - 2.2, // drops start at the rose's lip
      foot: footY, sx, spoutA: a, spoutB: tip, rose: roseC,
      threaded: false, splashed: false, splashT: 0, bumpT: 0, prevZ: null };
    return this.can;
  }

  updateCan(dt) {
    const G = this.G, p = G.player, C = CAN;
    if (this.can && Math.hypot(this.can.pos.x - p.pos.x, this.can.pos.z - p.pos.z) > C.drop) this.dropCan();
    if (!this.can && !G.terrain.stale && (this.canT -= dt) <= 0) { this.canT = 0.5; this.placeCan(); }
    const c = this.can;
    if (!c) return;
    const t = G.time, fall = c.top - c.foot;
    for (const d of c.drops) {
      const k = (t * 0.9 + d.ph) % 1;
      d.o.position.set(d.x, c.top - k * k * fall, d.z); // speeding up as they fall
    }
    c.ripples.forEach((rp, i) => { const k = (t * 0.6 + i * 0.5) % 1; rp.scale.setScalar(0.4 + 1.6 * k); c.rippleMats[i].opacity = 0.8 * (1 - k); });
    c.bumpT = Math.max(0, c.bumpT - dt);
    c.splashT = Math.max(0, c.splashT - dt);
    if (p.dead) { c.prevZ = null; return; }
    const L = this.archLocal(c, _local), r = 2.5 * (p.sizeScale || 1), R = C.R, H = C.H;
    // Through the handle: across its plane, under the arch, above the rim.
    const q = Math.hypot(L.x, L.y - H);
    if (c.prevZ !== null && Math.sign(c.prevZ) !== Math.sign(L.z) && L.y > H + 1 && q < C.handleR - C.tube && !c.threaded) {
      c.threaded = true;
      G.score += C.score;
      G.fx.popText(p.pos.clone().setY(p.pos.y + 6), `+${C.score} Through the handle!`);
      G.fx.emit(p.pos, 24, { colors: ['#ffd23a', '#fff6f0', '#ffb3c8'], speed: 12, up: 3, life: 1.2, size: 2.5, gravity: -3, drag: 0.6 });
    }
    c.prevZ = L.z;
    // The dripping water: a gentle push down and a splash, never a knock.
    if (Math.hypot(L.x - c.sx, L.z) < C.streamR + r && L.y < c.top && L.y > c.foot) {
      p.pos.y -= C.streamPush * Math.min(1, Math.max(0, (L.y - c.foot - 2) / C.streamEase)) * dt;
      if (c.splashT <= 0) { c.splashT = 0.15; G.fx.emit(p.pos, 6, { colors: ['#a8dcff', '#ffffff'], speed: 9, up: 2, life: 0.8, size: 1.8, gravity: -6, drag: 0.8 }); }
      if (!c.splashed) { c.splashed = true; G.score += C.splash; G.fx.popText(p.pos.clone().setY(p.pos.y + 6), `+${C.splash} Splash!`); }
    }
    // Solid tin.
    let hit = false;
    const push = (mx, my, mz) => {
      const cs = Math.cos(c.yaw), sn = Math.sin(c.yaw);
      p.pos.x += mx * cs + mz * sn; p.pos.z += -mx * sn + mz * cs; p.pos.y += my;
      this.archLocal(c, L);
      hit = true;
    };
    // The drum: out the side, or up out of the mouth.
    {
      const d = Math.hypot(L.x, L.z), Ro = R + 0.9;
      if (d < Ro + r && L.y < H + 0.9 + r && L.y > -4) {
        const side = Ro + r - d, up = H + 0.9 + r - L.y;
        if (side < up) { const k = d > 1e-3 ? side / d : 0; push(d > 1e-3 ? L.x * k : Ro + r, 0, L.z * k); } else push(0, up, 0);
      }
    }
    // The handles: a ring of tube along an arc. Pushed straight out from the nearest point on it.
    const arc = (cx, cy, rad, tube, a0, a1) => {
      let ang = Math.atan2(L.y - cy, L.x - cx);
      if (a1 > Math.PI && ang < 0) ang += Math.PI * 2;
      ang = Math.min(a1, Math.max(a0, ang));
      const ax = cx + Math.cos(ang) * rad, ay = cy + Math.sin(ang) * rad, dx = L.x - ax, dy = L.y - ay, dz = L.z, d = Math.hypot(dx, dy, dz);
      if (d < tube + r) { const k = d > 1e-3 ? (tube + r - d) / d : 0; push(dx * k, d > 1e-3 ? dy * k : tube + r, dz * k); }
    };
    arc(0, H, C.handleR, C.tube, 0, Math.PI);
    arc(-R, H * 0.55, C.backR, C.tube * 0.9, Math.PI / 2, Math.PI * 1.5);
    // The spout, a pipe from the drum to the rose, and the rose itself.
    {
      const A = c.spoutA, B = c.spoutB, ux = B.x - A.x, uy = B.y - A.y, l2 = ux * ux + uy * uy;
      const k = Math.min(1, Math.max(0, ((L.x - A.x) * ux + (L.y - A.y) * uy) / l2));
      const dx = L.x - (A.x + ux * k), dy = L.y - (A.y + uy * k), dz = L.z, d = Math.hypot(dx, dy, dz), rad = 3.4 - 1.5 * k;
      if (d < rad + r) { const m = d > 1e-3 ? (rad + r - d) / d : 0; push(dx * m, d > 1e-3 ? dy * m : rad + r, dz * m); }
      const ex = L.x - c.rose.x, ey = L.y - c.rose.y, e = Math.hypot(ex, ey, L.z);
      if (e < C.roseR + r) { const m = e > 1e-3 ? (C.roseR + r - e) / e : 0; push(ex * m, e > 1e-3 ? ey * m : C.roseR + r, L.z * m); }
    }
    if (hit && c.bumpT <= 0) {
      c.bumpT = C.bumpEvery;
      p.damage(C.dmg);
      G.fx.emit(p.pos, 18, { colors: ['#2f9e8f', '#d9b45a', '#b9c3c8'], speed: 18, life: 0.8, size: 4 });
      if (!this.canTip) { this.canTip = true; G.ui.notify('That watering can is solid tin! Fly under its handle instead.', 'warn', 4, 1); }
    }
  }

  // Salt Mirror: the flamingo flock. Each body part is one instanced mesh for the whole flock (seven draw calls), posed
  // per bird every frame from a small skeleton that is never added to the scene.
  get flockInfo() { return this.flock; }

  dropFlock() {
    if (!this.flock) return;
    this.G.scene.remove(this.flock.group);
    for (const m of this.flock.meshes) m.dispose(); // the instance buffers; the shared parts stay in flockParts
    this.flock = null;
  }

  // The flamingo's parts, built once and shared by every flock: body, neck (with head and beak), each wing and the
  // legs, coloured per vertex so each part is a single mesh. Bird space: feet at the origin, facing +z, about 1.5 tall.
  flockKit() {
    if (this.flockParts) return this.flockParts;
    const PINK = '#ff8fb1', DEEP = '#ff5c8a', PALE = '#ffc2d4', BLACK = '#1d1418', BEAK = '#f4e8e0', LEG = '#e8718e';
    const bits = [], col = new THREE.Color(), m4 = new THREE.Matrix4(), qq = new THREE.Quaternion(), ee = new THREE.Euler();
    const add = (geo, c, pos, scl = [1, 1, 1], rot = [0, 0, 0], q) => {
      const g = geo.index ? geo.toNonIndexed() : geo;
      if (g !== geo) geo.dispose();
      g.deleteAttribute('uv');
      m4.compose(new THREE.Vector3(...pos), q || qq.setFromEuler(ee.set(...rot)), new THREE.Vector3(...scl));
      g.applyMatrix4(m4);
      col.set(c);
      const n = g.attributes.position.count, a = new Float32Array(n * 3);
      for (let i = 0; i < n; i++) { a[i * 3] = col.r; a[i * 3 + 1] = col.g; a[i * 3 + 2] = col.b; }
      g.setAttribute('color', new THREE.BufferAttribute(a, 3));
      bits.push(g);
    };
    // A thin round bone from a to b.
    const seg = (a, b, r0, r1, c) => {
      const A = new THREE.Vector3(...a), B = new THREE.Vector3(...b), d = B.clone().sub(A), len = d.length();
      add(new THREE.CylinderGeometry(r1, r0, len, 6), c, A.addScaledVector(d, 0.5).toArray(), [1, 1, 1], null, new THREE.Quaternion().setFromUnitVectors(_Y, d.normalize()));
    };
    const done = () => { const g = mergeGeometries(bits); for (const b of bits) b.dispose(); bits.length = 0; return g; };
    const ball = (w = 14, h = 10) => new THREE.SphereGeometry(1, w, h);
    // The body: a plump oval, deeper pink on the back, a pale tail.
    add(ball(), PINK, [0, 1.12, 0], [0.24, 0.25, 0.46]);
    add(ball(), DEEP, [0, 1.24, -0.06], [0.2, 0.12, 0.36]);
    add(new THREE.ConeGeometry(0.12, 0.3, 8), PALE, [0, 1.16, -0.5], [1, 1, 1], [-Math.PI / 2 - 0.2, 0, 0]);
    const body = done();
    // The neck, an S-curve from the pivot on the front of the body, the head and the bent, black-tipped beak.
    const curve = new THREE.CatmullRomCurve3([[0, 0, 0], [0, 0.22, 0.1], [0, 0.42, 0], [0, 0.6, 0.02], [0, 0.72, 0.14]].map((v) => new THREE.Vector3(...v)));
    add(new THREE.TubeGeometry(curve, 24, 0.045, 6), PINK, [0, 0, 0]);
    add(ball(8, 6), PINK, [0, 0, 0], [0.09, 0.09, 0.09]);
    const neck = done();
    // The head, on its own pivot at the top of the neck, so it can stay level in flight.
    add(ball(10, 8), PINK, [0, 0, 0], [0.075, 0.075, 0.09]);
    add(new THREE.ConeGeometry(0.045, 0.14, 8), BEAK, [0, -0.01, 0.12], [1, 1, 1], [Math.PI / 2 + 0.5, 0, 0]);
    add(new THREE.ConeGeometry(0.03, 0.09, 8), BLACK, [0, -0.055, 0.19], [1, 1, 1], [Math.PI / 2 + 1.1, 0, 0]);
    for (const sx of [-1, 1]) add(ball(6, 4), BLACK, [sx * 0.06, 0.03, 0.04], [0.016, 0.016, 0.016]);
    const head = done();
    // A wing from its shoulder, spread along x: pink coverts, black flight feathers at the tip and the trailing edge.
    const wing = (sx) => {
      add(ball(), DEEP, [sx * 0.4, 0, 0], [0.42, 0.03, 0.2]);
      add(ball(), PINK, [sx * 0.25, 0.01, 0.03], [0.3, 0.035, 0.15]);
      add(ball(), BLACK, [sx * 0.85, 0, -0.03], [0.3, 0.025, 0.13]);
      add(ball(), BLACK, [sx * 0.45, -0.005, -0.16], [0.36, 0.02, 0.07]);
      return done();
    };
    const wingR = wing(1), wingL = wing(-1);
    // The legs from the hip: one straight down to a webbed foot, the other tucked up under the body.
    seg([0.05, 0, 0], [0.05, -0.47, 0.01], 0.03, 0.026, LEG);
    add(ball(6, 4), LEG, [0.05, -0.47, 0.01], [0.035, 0.035, 0.035]);
    seg([0.05, -0.47, 0.01], [0.05, -0.94, 0], 0.024, 0.02, LEG);
    add(new THREE.BoxGeometry(0.09, 0.02, 0.16), LEG, [0.05, -0.94, 0.05]);
    seg([-0.05, 0, 0], [-0.05, -0.3, 0.06], 0.03, 0.026, LEG);
    add(ball(6, 4), LEG, [-0.05, -0.3, 0.06], [0.035, 0.035, 0.035]);
    seg([-0.05, -0.3, 0.06], [-0.05, -0.1, -0.32], 0.024, 0.02, LEG);
    const legs = done();
    const ring = new THREE.TorusGeometry(1, 0.05, 4, 24);
    ring.rotateX(Math.PI / 2);
    this.flockParts = {
      body, neck, head, wingR, wingL, legs, ring,
      dummy: new THREE.Object3D(), // poses the ripples (made here, not at load: an Object3D rolls a random id)
      mat: new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true }),
      ringMat: new THREE.MeshBasicMaterial({ color: '#d8ecff', transparent: true, opacity: 0.7, blending: THREE.AdditiveBlending, depthWrite: false }),
    };
    return this.flockParts;
  }

  // Shallow water or wet salt ahead, wide enough for the whole flock to stand in.
  placeFlock() {
    const G = this.G, p = G.player, F = FLOCK, sea = G.world.seaLevel, f = p.forward.clone().setY(0);
    if (f.lengthSq() < 1e-6) f.set(0, 0, -1);
    f.normalize();
    const wet = (x, z) => { const h = G.terrain.surfaceHeight(x, z) - sea; return h >= F.wade[0] && h <= F.wade[1]; };
    for (let tries = 0; tries < 24; tries++) {
      const d = rand(F.near, F.far), s = rand(-0.35, 0.35) * d, x = p.pos.x + f.x * d - f.z * s, z = p.pos.z + f.z * d + f.x * s;
      let ok = wet(x, z);
      for (let k = 0; ok && k < 8; k++) ok = wet(x + Math.cos(k * Math.PI / 4) * F.spread, z + Math.sin(k * Math.PI / 4) * F.spread);
      if (!ok) continue;
      const homes = [];
      for (let k = 0; k < F.birds * 5 && homes.length < F.birds; k++) {
        const a = rand(0, Math.PI * 2), r = Math.sqrt(rand(0, 1)) * F.spread, hx = x + Math.cos(a) * r, hz = z + Math.sin(a) * r;
        if (!wet(hx, hz) || homes.some((h) => Math.hypot(h.x - hx, h.z - hz) < F.gap)) continue;
        homes.push({ x: hx, z: hz, y: G.terrain.surfaceHeight(hx, hz) });
      }
      if (homes.length >= F.birds - 4) return this.buildFlock(x, z, homes);
    }
    return null;
  }

  buildFlock(x, z, homes) {
    const K = this.flockKit(), F = FLOCK, n = homes.length, g = new THREE.Group(), sea = this.G.world.seaLevel;
    g.position.set(x, 0, z);
    const inst = (geo, mat, count = n) => {
      const m = new THREE.InstancedMesh(geo, mat, count);
      m.frustumCulled = false; // the flock flies far from where it was built
      m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      g.add(m);
      return m;
    };
    const meshes = [inst(K.body, K.mat), inst(K.neck, K.mat), inst(K.head, K.mat), inst(K.wingR, K.mat), inst(K.wingL, K.mat), inst(K.legs, K.mat), inst(K.ring, K.ringMat, n * 2)];
    for (let i = 0; i < n * 2; i++) meshes[6].setColorAt(i, new THREE.Color(0, 0, 0));
    const birds = homes.map((h, i) => {
      const root = new THREE.Object3D();
      root.rotation.order = 'YXZ';
      const pivot = (px, py, pz) => { const o = new THREE.Object3D(); o.position.set(px, py, pz); root.add(o); return o; };
      const neck = pivot(0, 1.2, 0.3), head = new THREE.Object3D();
      head.position.set(0, 0.74, 0.18);
      neck.add(head);
      const b = { hx: h.x, hz: h.z, hy: h.y, x: h.x, y: h.y, z: h.z, yaw: rand(0, Math.PI * 2), yawRate: 0, root,
        neck, head, wingR: pivot(0.17, 1.22, 0.08), wingL: pivot(-0.17, 1.22, 0.08), legs: pivot(0, 0.95, -0.02),
        feed: i % 3 ? 1 : 0, feedTo: i % 3 ? 1 : 0, feedT: rand(1, 8), ph: rand(0, 10), puffT: 0, wet: h.y < sea - 0.05,
        rank: Math.ceil(i / 2), side: (i % 2 ? 1 : -1) * Math.ceil(i / 2), delay: i * 0.07 };
      b.wingR.rotation.order = b.wingL.rotation.order = 'YXZ'; // fold back, then hang down the flank
      return b;
    });
    this.G.scene.add(g);
    this.flock = { group: g, meshes, birds, pos: g.position, mid: { x, z }, water: sea, state: 'feed', t: 0, restT: 0,
      T: (Math.PI * 2 * F.loop) / F.speed, u: [0, 1], nn: [1, 0], startled: false, joined: false, withT: 0 };
    this.poseFlock(0);
    return this.flock;
  }

  // Where a bird of the flying flock wants to be at time t into the flight: its place in the V behind the leader, who
  // flies one loop out from the flock's spot and back.
  flockTarget(f, b, t, out) {
    const F = FLOCK, ph = (Math.PI * 2 * t) / f.T, [ux, uz] = f.u, [nx, nz] = f.nn;
    const cx = f.mid.x + nx * F.loop, cz = f.mid.z + nz * F.loop, cs = Math.cos(ph), sn = Math.sin(ph);
    const tx = nx * sn + ux * cs, tz = nz * sn + uz * cs; // the leader's heading
    return out.set(
      cx - nx * F.loop * cs + ux * F.loop * sn - tx * b.rank * F.rank[0] + tz * b.side * F.rank[1],
      f.water + F.alt - b.rank * 0.5 + 0.6 * Math.sin(t * 1.3 + b.ph),
      cz - nz * F.loop * cs + uz * F.loop * sn - tz * b.rank * F.rank[0] - tx * b.side * F.rank[1]);
  }

  poseFlock(dt) {
    const G = this.G, F = FLOCK, f = this.flock, t = G.time, S = F.size, sm = (k) => { k = Math.min(1, Math.max(0, k)); return k * k * (3 - 2 * k); };
    const [body, neck, head, wingR, wingL, legs, rings] = f.meshes, _dummy = this.flockParts.dummy;
    const flying = f.state === 'fly', ft = f.t;
    f.birds.forEach((b, i) => {
      // How far into the air: kh along the ground, kv up, kw the wings (spread first, folded last).
      let kh = 0, kv = 0, kw = 0;
      if (flying) {
        const a = ft - b.delay, e = f.T - ft;
        kh = Math.min(sm(a / F.takeoff), sm(e / F.landing));
        kv = Math.min(sm((a - 0.9) / (F.takeoff - 0.9)), sm((e - 1) / (F.landing - 1)));
        kw = Math.min(sm(a / 1), sm(e / 1.2));
      }
      const px = b.x, py = b.y, pz = b.z;
      if (kh > 0) {
        this.flockTarget(f, b, ft, _b);
        b.x = b.hx + (_b.x - b.hx) * kh; b.z = b.hz + (_b.z - b.hz) * kh; b.y = b.hy + (_b.y - b.hy) * kv;
      } else { b.x = b.hx; b.z = b.hz; b.y = b.hy; }
      // Face the way it's going (a little nose up while climbing, banked into the turn).
      let pitch = 0;
      if (dt > 0) {
        const vx = (b.x - px) / dt, vy = (b.y - py) / dt, vz = (b.z - pz) / dt, vh = Math.hypot(vx, vz);
        if (vh > 2) {
          let dy = Math.atan2(vx, vz) - b.yaw;
          dy = Math.atan2(Math.sin(dy), Math.cos(dy));
          const turn = dy * Math.min(1, dt * 6);
          b.yaw += turn; b.yawRate = turn / dt;
          pitch = Math.max(-0.4, Math.min(0.4, -Math.atan2(vy, vh) * 0.5));
        } else b.yawRate = 0;
        // On the ground: some feed, head down and sweeping, some stand up tall, and they swap now and then.
        if ((b.feedT -= dt) <= 0) { b.feedTo = 1 - b.feedTo; b.feedT = rand(3, 8); }
        b.feed += Math.max(-dt * 1.2, Math.min(dt * 1.2, b.feedTo - b.feed));
        b.puffT = Math.max(0, b.puffT - dt);
        // The run: their feet splash across the water as they go.
        if (flying && kh > 0.02 && b.wet && b.y - f.water < 0.5) G.fx.emit(_b.set(b.x, f.water + 0.3, b.z), 22 * dt, { colors: ['#ffffff', '#e8f6ff', '#ffd6e2'], speed: 4, up: 5, life: 0.7, size: 1.4, gravity: -8, drag: 0.6 });
      }
      const r = b.root;
      r.position.set(b.x - f.pos.x, b.y, b.z - f.pos.z);
      r.rotation.set(pitch * kv + 0.3 * b.feed * (1 - kw), b.yaw, Math.max(-0.5, Math.min(0.5, -b.yawRate * 1.2)) * kv);
      r.scale.setScalar(S);
      const bob = 0.04 * Math.sin(t * 1.1 + b.ph), feedNeck = 2.5 + 0.12 * Math.sin(t * 2 + b.ph);
      b.neck.rotation.set((0.1 + bob + (feedNeck - 0.1) * b.feed) * (1 - kw) + 1.3 * kw, 0.35 * b.feed * Math.sin(t * 0.8 + b.ph) * (1 - kw), 0);
      const flap = 0.6 * kw * (0.25 + 0.75 * sm((f.T - ft - F.landing * 0.6) / 1.5)) * Math.sin(t * Math.PI * 2 * 2.6 + b.ph);
      for (let sx = 1; sx >= -1; sx -= 2) {
        const w = sx > 0 ? b.wingR : b.wingL;
        w.rotation.set(1.2 * (1 - kw), sx * (1 - kw) * Math.PI / 2 * 0.93, sx * flap); // folded, they hang down the flanks
        w.scale.set(0.55 + 0.45 * kw, 1, 1);
      }
      b.head.rotation.x = -1.5 * kw; // level in flight, the beak pointing ahead
      const run = flying && kh > 0.02 && kv < 0.5 ? 1 - kv * 2 : 0; // the run: legs pumping, body bobbing
      b.legs.rotation.x = 1.45 * kv + 0.3 * run * Math.sin(t * 25 + b.ph);
      r.position.y += 0.15 * S * run * Math.abs(Math.sin(t * 25 + b.ph));
      r.updateMatrixWorld(true);
      body.setMatrixAt(i, r.matrixWorld);
      neck.setMatrixAt(i, b.neck.matrixWorld);
      head.setMatrixAt(i, b.head.matrixWorld);
      wingR.setMatrixAt(i, b.wingR.matrixWorld);
      wingL.setMatrixAt(i, b.wingL.matrixWorld);
      legs.setMatrixAt(i, b.legs.matrixWorld);
      // Ripples spread round the legs of the birds standing in water, two at a time, fading as they go.
      for (let j = 0; j < 2; j++) {
        const k = (t * 0.35 + b.ph + j * 0.5) % 1, on = b.wet && kv < 0.02, rad = on ? 0.8 + 3.5 * k : 0;
        _dummy.position.set(b.x - f.pos.x, f.water + 0.06, b.z - f.pos.z);
        _dummy.rotation.set(0, 0, 0);
        _dummy.scale.set(rad, 1, rad);
        _dummy.updateMatrix();
        rings.setMatrixAt(i * 2 + j, _dummy.matrix);
        rings.setColorAt(i * 2 + j, _col.setScalar(0.7 * (1 - k)));
      }
    });
    for (const m of f.meshes) m.instanceMatrix.needsUpdate = true;
    rings.instanceColor.needsUpdate = true;
  }

  updateFlock(dt) {
    const G = this.G, p = G.player, F = FLOCK;
    if (this.flock && Math.hypot(this.flock.mid.x - p.pos.x, this.flock.mid.z - p.pos.z) > F.drop) this.dropFlock();
    if (!this.flock && !G.terrain.stale && (this.flockT -= dt) <= 0) { this.flockT = 0.5; this.placeFlock(); }
    const f = this.flock;
    if (!f) return;
    f.restT = Math.max(0, f.restT - dt);
    const dx = p.pos.x - f.mid.x, dz = p.pos.z - f.mid.z;
    if (f.state === 'feed' && f.restT <= 0 && !p.dead && Math.hypot(dx, dz) < F.scare && p.pos.y - f.water < F.scareUp) {
      // Up they go: away from you first, then round in one big loop.
      f.state = 'fly'; f.t = 0;
      let ux = -dx, uz = -dz, l = Math.hypot(ux, uz);
      if (l < 1) { ux = p.forward.x; uz = p.forward.z; l = Math.hypot(ux, uz) || 1; }
      ux /= l; uz /= l;
      const sd = rand(0, 1) < 0.5 ? 1 : -1;
      f.u = [ux, uz]; f.nn = [-uz * sd, ux * sd];
      for (const b of f.birds) G.fx.emit(_b.set(b.x, Math.max(b.y, f.water) + 0.5, b.z), 4, { colors: ['#ffffff', '#ffd6e2', '#ff8fb1'], speed: 6, up: 6, life: 1, size: 1.6, gravity: -6, drag: 0.8 });
      if (!f.startled) {
        f.startled = true;
        G.score += F.startle;
        G.fx.popText(p.pos.clone().setY(p.pos.y + 6), `+${F.startle} Up they go!`);
        G.ui.notify('The flamingos are up! Fly along with the flock for a bonus.', 'info', 4, 1);
      }
    }
    if (f.state === 'fly') {
      f.t += dt;
      if (f.t >= f.T) { f.state = 'feed'; f.t = 0; f.restT = F.rest; }
    }
    this.poseFlock(dt);
    if (p.dead) return;
    // Flying with the flock: close to any of its birds while it's up in the air.
    const lead = f.birds[0], up = F.size * 1.1, r = 2.5 * (p.sizeScale || 1);
    if (f.state === 'fly' && lead.y - lead.hy > F.alt * 0.6 && !f.joined) {
      if (f.birds.some((b) => Math.hypot(p.pos.x - b.x, p.pos.y - b.y - up, p.pos.z - b.z) < F.with)) {
        if (f.withT === 0) G.fx.popText(p.pos.clone().setY(p.pos.y + 6), 'Keep with them!');
        f.withT += dt;
        G.fx.emit(p.pos, 12 * dt, { colors: ['#ff8fb1', '#ffc2d4', '#ffffff'], speed: 3, life: 1.2, size: 1.6, gravity: -1, drag: 1 });
      }
      if (f.withT >= F.withT) {
        f.joined = true;
        G.score += F.score;
        G.fx.popText(p.pos.clone().setY(p.pos.y + 6), `+${F.score} Flying with the flamingos!`);
        G.fx.emit(p.pos, 30, { colors: ['#ff8fb1', '#ffc2d4', '#ffffff', '#ff5c8a'], speed: 12, up: 3, life: 1.4, size: 2.4, gravity: -2, drag: 0.6 });
      }
    }
    // Brushing a bird only ruffles its feathers.
    for (const b of f.birds) {
      if (b.puffT > 0 || Math.hypot(p.pos.x - b.x, p.pos.y - b.y - up, p.pos.z - b.z) > F.brush + r) continue;
      b.puffT = 1;
      G.fx.emit(_b.set(b.x, b.y + up, b.z), 8, { colors: ['#ff8fb1', '#ffc2d4', '#ffffff'], speed: 6, life: 1.2, size: 1.6, gravity: -2, drag: 1 });
    }
  }

  // Cloud Kingdom: the golden harp.
  get harpInfo() { return this.harp; }

  dropHarp() {
    if (!this.harp) return;
    this.G.scene.remove(this.harp.group);
    for (const geo of new Set(this.harp.geos)) geo.dispose();
    this.harp.strings.dispose(); // its instance buffers
    this.harp = null;
  }

  // Fairly level cloud ahead for the pedestal (it sinks into the high side).
  placeHarp() {
    const G = this.G, p = G.player, f = p.forward.clone().setY(0), H = HARP, w = H.padW / 2, d = H.padD / 2;
    if (f.lengthSq() < 1e-6) f.set(0, 0, -1);
    f.normalize();
    for (let tries = 0; tries < 24 * 4; tries++) {
      const k = Math.floor(tries / 4);
      if (tries % 4 === 0) this._harpSpot = [rand(H.near, H.far), rand(-0.35, 0.35)];
      const [dd, ss] = this._harpSpot, s = ss * dd, x = p.pos.x + f.x * dd - f.z * s, z = p.pos.z + f.z * dd + f.x * s;
      // The strings face you first (fly straight through and you pluck one), then turned a little at a time.
      const yaw = Math.atan2(p.pos.x - x, p.pos.z - z) + (tries % 4) * 0.35 * (k % 2 ? 1 : -1);
      const hs = [[0, 0], [w, d], [-w, d], [w, -d], [-w, -d], [w, 0], [-w, 0]].map(([a, b]) => this.barnGround(x, z, yaw, H.padX + a, b));
      const lo = Math.min(...hs), hi = Math.max(...hs);
      if (hi - lo > H.slope || lo < G.world.seaLevel + 2) continue;
      // No cloud hill may poke up through the soundboard or the strings over the open side.
      if ([0, 12, 24].some((sx) => this.barnGround(x, z, yaw, sx, 0) > lo + this.harpBoardY(sx) - 3)) continue;
      return this.buildHarp(x, lo, z, yaw);
    }
    return null;
  }

  // The neck's height above local x, read off the curve (it runs from the pillar's top down to the scroll).
  harpNeckY(pts, x) {
    for (let i = 1; i < pts.length; i++) {
      const a = pts[i - 1], b = pts[i];
      if (x >= a.x && x <= b.x) return a.y + (b.y - a.y) * ((x - a.x) / (b.x - a.x || 1));
    }
    return pts[pts.length - 1].y;
  }

  harpBoardY(x) { const [[ax, ay], [bx, by]] = HARP.board; return ay + (by - ay) * ((x - ax) / (bx - ax)); }

  buildHarp(x, y, z, yaw) {
    const M = (this.harpMats ||= {
      gold: new THREE.MeshLambertMaterial({ color: '#e8b84a', emissive: '#5a3a08', emissiveIntensity: 0.35, flatShading: true }),
      gold2: new THREE.MeshLambertMaterial({ color: '#c8922e', emissive: '#3a2404', emissiveIntensity: 0.3, flatShading: true }),
      ivory: new THREE.MeshLambertMaterial({ color: '#fbf3e4', flatShading: true }),
      marble: new THREE.MeshLambertMaterial({ color: '#f2eee8', flatShading: true }),
      cloud: new THREE.MeshLambertMaterial({ color: '#ffffff', emissive: '#ffffff', emissiveIntensity: 0.15 }),
      halo: new THREE.MeshBasicMaterial({ color: '#fff2b0', transparent: true, opacity: 0.5, blending: THREE.AdditiveBlending, depthWrite: false }),
      string: new THREE.MeshBasicMaterial({ color: '#ffffff' }),
    });
    const H = HARP, g = new THREE.Group(), geos = [], P = H.P;
    const mesh = (geo, mat, parent = g) => { geos.push(geo); const o = new THREE.Mesh(geo, mat); parent.add(o); return o; };
    const along = (o, a, b) => { const dir = b.clone().sub(a), len = dir.length(); o.quaternion.setFromUnitVectors(_Y, dir.normalize()); o.position.copy(a).addScaledVector(dir, len / 2); return o; };
    // The pedestal: white marble with gold bands, sunk into the cloud, puffs of cloud piled round its foot.
    mesh(new THREE.BoxGeometry(H.padW, P + H.base, H.padD), M.marble).position.set(H.padX, (P - H.base) / 2, 0);
    for (const yy of [P - 0.4, 0.6]) mesh(new THREE.BoxGeometry(H.padW + 0.6, 0.8, H.padD + 0.6), M.gold2).position.set(H.padX, yy, 0);
    mesh(new THREE.BoxGeometry(H.padW - 3, 1.2, H.padD - 2), M.gold).position.set(H.padX, P + 0.6, 0);
    for (let k = 0; k < 12; k++) {
      const a = k / 12 * Math.PI * 2, px = H.padX + Math.cos(a) * (H.padW / 2 + 1), pz = Math.sin(a) * (H.padD / 2 + 1);
      const gy = this.barnGround(x, z, yaw, px, pz) - y, puff = mesh(new THREE.SphereGeometry(1, 10, 7), M.cloud);
      const s = 2.5 + (k % 3) * 1.2;
      puff.scale.set(s * 1.4, s * 0.8, s * 1.2); puff.position.set(px, gy + s * 0.2, pz);
    }
    // The pillar: a fluted gold column with a crowned capital, a pair of carved wings and a halo.
    const px = H.pillarX, top = H.top;
    mesh(new THREE.BoxGeometry(6, 4, 6), M.gold2).position.set(px, P + 2, 0);
    mesh(new THREE.CylinderGeometry(2.0, 2.6, top - P - 4, 16), M.gold).position.set(px, (top + P + 4) / 2, 0);
    for (let k = 0; k < 8; k++) {
      const a = k / 8 * Math.PI * 2, fl = mesh(new THREE.BoxGeometry(0.5, top - P - 10, 0.5), M.gold2);
      fl.position.set(px + Math.cos(a) * 2.25, (top + P + 4) / 2, Math.sin(a) * 2.25);
    }
    for (const yy of [P + 5, (top + P) / 2, top - 3]) { const rg = mesh(new THREE.TorusGeometry(2.6, 0.5, 6, 16), M.gold2); rg.rotation.x = Math.PI / 2; rg.position.set(px, yy, 0); }
    mesh(new THREE.CylinderGeometry(3.3, 2.4, 3, 16), M.gold).position.set(px, top, 0);
    for (let k = 0; k < 8; k++) { const a = k / 8 * Math.PI * 2, sp = mesh(new THREE.ConeGeometry(0.5, 1.8, 6), M.gold2); sp.position.set(px + Math.cos(a) * 2.8, top + 2.4, Math.sin(a) * 2.8); }
    mesh(new THREE.SphereGeometry(1.3, 10, 8), M.gold).position.set(px, top + 3, 0);
    for (const sz of [-1, 1]) {
      const wing = mesh(new THREE.SphereGeometry(1, 12, 8), M.gold);
      wing.scale.set(1.2, 2.8, 5); wing.rotation.x = sz * 0.55; wing.position.set(px - 0.6, top - 1, sz * 4.2);
      const tip = mesh(new THREE.SphereGeometry(1, 10, 6), M.gold2);
      tip.scale.set(0.9, 1.6, 3); tip.rotation.x = sz * 0.9; tip.position.set(px - 0.6, top - 4.2, sz * 6.6);
    }
    const halo = mesh(new THREE.TorusGeometry(3, 0.35, 6, 24), M.halo);
    halo.rotation.x = Math.PI / 2; halo.position.set(px, top + 6.5, 0);
    // The soundboard: an ivory board widening toward its foot, gold-trimmed, with a gold eyelet for every string.
    const [[ax, ay], [bx, by]] = H.board, A = new THREE.Vector3(ax, ay, 0), B = new THREE.Vector3(bx, by, 0);
    const board = along(mesh(new THREE.CylinderGeometry(H.boardR[1], H.boardR[0], A.distanceTo(B), 12), M.ivory), A, B);
    board.scale.z = 0.8;
    const trim = along(mesh(new THREE.CylinderGeometry(H.boardR[1] + 0.25, H.boardR[0] + 0.25, A.distanceTo(B) * 0.98, 12, 1, true), M.gold2), A, B);
    trim.scale.set(1, 1, 0.35);
    mesh(new THREE.BoxGeometry(6, ay - P + 1, 6), M.gold2).position.set(ax, (ay + P) / 2, 0);
    // The neck: a gold S-curve from the capital down to a scroll over the soundboard's top.
    const curve = new THREE.CatmullRomCurve3(H.neck.map(([nx, ny]) => new THREE.Vector3(nx, ny, 0)));
    mesh(new THREE.TubeGeometry(curve, 48, H.neckR, 10), M.gold);
    const scroll = mesh(new THREE.TorusGeometry(2.4, 0.9, 8, 16, Math.PI * 1.5), M.gold);
    scroll.position.set(bx + 1.5, by + 2, 0); scroll.rotation.z = -Math.PI / 2;
    const pts = curve.getSpacedPoints(120);
    // The strings, one instanced mesh, each drawn as two halves so its middle can swing when it's plucked. Real harps
    // colour their Cs red and their Fs blue so you can find your place; this one plays a five-note scale, so its Cs are
    // red and its Gs blue. The rest are pale gold, so they still show against the white clouds.
    const list = [];
    for (let i = 0; i < H.strings; i++) {
      const sx = H.x0 + i * H.dx, lo = this.harpBoardY(sx), hi = this.harpNeckY(pts, sx) - H.neckR * 0.6;
      const pin = mesh(new THREE.SphereGeometry(0.45, 6, 4), M.gold2);
      pin.position.set(sx, hi + H.neckR * 0.7, 0);
      for (const sz of [-1, 1]) mesh(new THREE.SphereGeometry(0.4, 6, 4), M.gold2).position.set(sx, lo + 0.3, sz * H.boardR[0] * 0.55);
      const semis = [0, 2, 4, 7, 9][i % 5] + 12 * Math.floor(i / 5);
      const base = new THREE.Color(semis % 12 === 0 ? '#e0404a' : semis % 12 === 7 ? '#3a5ad8' : '#ffd98a');
      list.push({ x: sx, lo, hi, amp: 0, cd: 0, at: -99, base, freq: 130.81 * 2 ** (semis / 12) });
    }
    const unit = new THREE.CylinderGeometry(1, 1, 1, 6);
    geos.push(unit);
    const strings = new THREE.InstancedMesh(unit, M.string, H.strings * 2);
    strings.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    g.add(strings);
    this.mergeStatic(g, [strings], geos);
    g.position.set(x, y, z);
    g.rotation.y = yaw;
    this.G.scene.add(g);
    this.harp = { group: g, geos, strings, list, pos: g.position, yaw, neck: pts.filter((_, k) => k % 10 === 0),
      plucked: 0, gliss: false, bumpT: 0, ghostT: rand(...H.ghost) };
    this.poseStrings(0);
    return this.harp;
  }

  // Each string's two halves, its middle swung out of the plane while it rings; it glows as it sounds.
  poseStrings(t) {
    const h = this.harp, H = HARP, m4 = _m4, q = _qb, mid = _a, lo = _b, hi = _q, sc = _local;
    h.list.forEach((s, i) => {
      const len = s.hi - s.lo, swing = s.amp * 0.9 * Math.min(1, len / 30) * Math.sin(t * (30 + 3 * i) + i * 1.7);
      lo.set(s.x, s.lo, 0); hi.set(s.x, s.hi, 0); mid.set(s.x, (s.lo + s.hi) / 2, swing);
      for (let k = 0; k < 2; k++) {
        const a = k ? mid : lo, b = k ? hi : mid, dir = _dir.copy(b).sub(a), l = dir.length();
        q.setFromUnitVectors(_Y, dir.normalize());
        m4.compose(_pos.copy(a).addScaledVector(dir, l / 2), q, sc.set(H.sR, l, H.sR));
        h.strings.setMatrixAt(i * 2 + k, m4);
        const glow = Math.min(1, s.amp);
        h.strings.setColorAt(i * 2 + k, _col.copy(s.base).lerp(_white, glow * 0.8));
      }
    });
    h.strings.instanceMatrix.needsUpdate = true;
    h.strings.instanceColor.needsUpdate = true;
  }

  pluckHarp(s, v, detune = 1) {
    s.amp = Math.max(s.amp, v);
    const A = this.G.audio;
    A?.tone?.(s.freq * detune, 1.4, { type: 'triangle', vol: 0.12 * v });
    // The octave above, unless a sweep is already ringing lots of strings at once.
    if (this.harpRinging() < 4) A?.tone?.(s.freq * 2 * detune, 0.8, { type: 'sine', vol: 0.04 * v });
  }

  // How many strings were plucked within the last `within` seconds.
  harpRinging(within = 0.5) {
    const h = this.harp, t = this.G.time;
    let n = 0;
    if (h) for (const s of h.list) if (t - s.at < within) n++;
    return n;
  }

  updateHarp(dt) {
    const G = this.G, p = G.player, H = HARP;
    if (this.harp && Math.hypot(this.harp.pos.x - p.pos.x, this.harp.pos.z - p.pos.z) > H.drop) this.dropHarp();
    if (!this.harp && !G.terrain.stale && (this.harpT -= dt) <= 0) { this.harpT = 0.5; this.placeHarp(); }
    const h = this.harp;
    if (!h) return;
    const t = G.time;
    for (const s of h.list) { s.amp *= Math.exp(-2.2 * dt); s.cd = Math.max(0, s.cd - dt); }
    this.harpMats.halo.opacity = 0.35 + 0.2 * Math.sin(t * 2);
    h.bumpT = Math.max(0, h.bumpT - dt);
    const dist = Math.hypot(h.pos.x - p.pos.x, h.pos.z - p.pos.z);
    // Nobody tunes it: now and then a string rings on its own, a little sharp, when you're near enough to hear.
    if (dist < H.ghostNear && (h.ghostT -= dt) <= 0) {
      h.ghostT = rand(...H.ghost);
      this.pluckHarp(h.list[Math.floor(rand(0, h.list.length))], 0.5 * (1 - dist / H.ghostNear), 1.018);
    }
    // A few gold motes drift up round the strings.
    if (dist < 900) {
      const sx = rand(H.x0, H.x0 + H.dx * (H.strings - 1)), sy = rand(this.harpBoardY(sx), 60), cs = Math.cos(h.yaw), sn = Math.sin(h.yaw);
      G.fx.emit(_pos.set(h.pos.x + sx * cs, h.pos.y + sy, h.pos.z - sx * sn), 4 * dt, { colors: ['#fff2b0', '#ffd23a', '#ffffff'], speed: 1, up: 3, life: 2.5, size: 1.4, gravity: 0, drag: 0.5 });
    }
    if (!p.dead) {
      const L = this.archLocal(h, _local), r = 2.5 * (p.sizeScale || 1);
      // Plucking: fly through a string (it never hurts) and it sounds.
      for (const s of h.list) {
        if (s.cd > 0) continue;
        const cy = Math.min(s.hi, Math.max(s.lo, L.y));
        if (Math.hypot(L.x - s.x, L.y - cy, L.z) > r + H.reach) continue;
        s.cd = 0.4; s.at = t;
        this.pluckHarp(s, 1);
        h.plucked++;
        const cs = Math.cos(h.yaw), sn = Math.sin(h.yaw);
        G.fx.emit(_pos.set(h.pos.x + s.x * cs, h.pos.y + cy, h.pos.z - s.x * sn), 5, { colors: ['#fff2b0', '#ffd23a', '#ffffff'], speed: 6, up: 2, life: 0.9, size: 1.6, gravity: -1, drag: 0.8 });
        if (!this.harpTip) { this.harpTip = true; G.ui.notify('The golden harp plays as you fly through it! Skim along its strings for a glissando.', 'info', 4, 1); }
      }
      // A glissando: enough different strings in one sweep.
      if (!h.gliss && this.harpRinging(H.glissT) >= H.gliss) {
        h.gliss = true;
        G.score += H.score;
        G.fx.popText(p.pos.clone().setY(p.pos.y + 6), `+${H.score} Glissando!`);
        G.fx.emit(p.pos, 30, { colors: ['#fff2b0', '#ffd23a', '#ffffff', '#e0404a', '#3a5ad8'], speed: 12, up: 3, life: 1.4, size: 2.4, gravity: -2, drag: 0.6 });
        G.audio?.sparkle?.();
      }
      // The gold frame and the pedestal are solid.
      let hit = false;
      const push = (mx, my, mz) => {
        const cs = Math.cos(h.yaw), sn = Math.sin(h.yaw);
        p.pos.x += mx * cs + mz * sn; p.pos.z += -mx * sn + mz * cs; p.pos.y += my;
        this.archLocal(h, L);
        hit = true;
      };
      const bar = (ax, ay, bx, by, ra, rb) => { // a round bar in the harp's plane, from a to b, radius ra to rb
        const ux = bx - ax, uy = by - ay, k = Math.min(1, Math.max(0, ((L.x - ax) * ux + (L.y - ay) * uy) / (ux * ux + uy * uy)));
        const dx = L.x - (ax + ux * k), dy = L.y - (ay + uy * k), d = Math.hypot(dx, dy, L.z), rad = ra + (rb - ra) * k;
        if (d < rad + r) { const m = d > 1e-3 ? (rad + r - d) / d : 0; push(dx * m, d > 1e-3 ? dy * m : rad + r, L.z * m); }
      };
      {
        const w = H.padW / 2 + r, d = H.padD / 2 + r, ox = w - Math.abs(L.x - H.padX), oz = d - Math.abs(L.z), oy = H.P + r - L.y;
        if (ox > 0 && oz > 0 && oy > 0 && L.y > -H.base) { const m = Math.min(ox, oz, oy); if (m === oy) push(0, oy, 0); else if (m === ox) push(Math.sign(L.x - H.padX) * ox, 0, 0); else push(0, 0, Math.sign(L.z) * oz); }
      }
      bar(H.pillarX, H.P, H.pillarX, H.top - 2, 2.6, 2.6);
      bar(H.pillarX, H.top - 2, H.pillarX, H.top + 3, 3.4, 3.4); // the capital
      const [[ax, ay], [bx, by]] = H.board;
      bar(ax, ay, bx, by, H.boardR[0], H.boardR[1]);
      for (let k = 1; k < h.neck.length; k++) bar(h.neck[k - 1].x, h.neck[k - 1].y, h.neck[k].x, h.neck[k].y, H.neckR, H.neckR);
      if (hit && h.bumpT <= 0) {
        h.bumpT = H.bumpEvery;
        p.damage(H.dmg);
        G.fx.emit(p.pos, 18, { colors: ['#e8b84a', '#fff2b0', '#ffffff'], speed: 18, life: 0.8, size: 4 });
        if (!this.harpBumpTip) { this.harpBumpTip = true; G.ui.notify('The harp\'s frame is solid gold! Fly through its strings instead.', 'warn', 4, 1); }
      }
    }
    this.poseStrings(t);
  }

  // Low Orbit: the space station.
  get stationInfo() { return this.station; }

  dropStation() {
    if (!this.station) return;
    this.G.scene.remove(this.station.group);
    for (const geo of new Set(this.station.geos)) geo.dispose();
    this.station.cars.dispose(); this.station.carLit.dispose(); // their instance buffers
    this.station = null;
  }

  // Ahead of you at about your height, its wheel facing you, with room under it for its solar wings.
  placeStation() {
    const G = this.G, p = G.player, f = p.forward.clone().setY(0), S = STATION, span = S.R + S.tube + S.wing[0] + S.wing[1];
    if (f.lengthSq() < 1e-6) f.set(0, 0, -1);
    f.normalize();
    for (let tries = 0; tries < 24; tries++) {
      const dd = rand(S.near, S.far), s = rand(-0.3, 0.3) * dd, x = p.pos.x + f.x * dd - f.z * s, z = p.pos.z + f.z * dd + f.x * s;
      const y = p.pos.y + rand(-12, 12);
      if (G.terrain.surfaceHeight(x, z) > y - span - 20) continue;
      return this.buildStation(x, y, z, Math.atan2(p.pos.x - x, p.pos.z - z));
    }
    return null;
  }

  buildStation(x, y, z, yaw) {
    const M = (this.stationMats ||= {
      hull: new THREE.MeshLambertMaterial({ color: '#e6eaef', flatShading: true }),
      dark: new THREE.MeshLambertMaterial({ color: '#59636f', flatShading: true }),
      gold: new THREE.MeshLambertMaterial({ color: '#d9a93e', emissive: '#4a3206', emissiveIntensity: 0.4, flatShading: true }),
      panel: new THREE.MeshLambertMaterial({ color: '#1f3f96', emissive: '#0b1a4a', emissiveIntensity: 0.5, flatShading: true }),
      cell: new THREE.MeshLambertMaterial({ color: '#7f9ee8', emissive: '#203a80', emissiveIntensity: 0.4 }),
      window: new THREE.MeshBasicMaterial({ color: '#ffe7a0' }),
      dish: new THREE.MeshLambertMaterial({ color: '#dfe4ea', side: THREE.DoubleSide, flatShading: true }),
      red: new THREE.MeshBasicMaterial({ color: '#ff3a3a', transparent: true }),
      green: new THREE.MeshBasicMaterial({ color: '#3aff6a', transparent: true }),
      beacon: new THREE.MeshBasicMaterial({ color: '#ff5040', transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }),
      suit: new THREE.MeshLambertMaterial({ color: '#f6f6f2', flatShading: true }),
      visor: new THREE.MeshLambertMaterial({ color: '#ffbf3a', emissive: '#a86a00', emissiveIntensity: 0.6 }),
      tether: new THREE.LineBasicMaterial({ color: '#f0f0f0' }),
    });
    const S = STATION, g = new THREE.Group(), geos = [], R = S.R, T = S.tube;
    const mesh = (geo, mat, parent) => { geos.push(geo); const o = new THREE.Mesh(geo, mat); parent.add(o); return o; };
    // The wheel: a white ring with gold-foil bands, its modules and lit windows, four spokes and the two solar wings.
    const wheel = new THREE.Group();
    g.add(wheel);
    mesh(new THREE.TorusGeometry(R, T, 12, 72), M.hull, wheel);
    for (const s of [-1, 1]) mesh(new THREE.TorusGeometry(R, 0.5, 6, 72), M.gold, wheel).position.z = s * (T - 0.3);
    mesh(new THREE.TorusGeometry(R + T - 0.4, 0.7, 6, 72), M.dark, wheel);
    for (let k = 0; k < 8; k++) { // the habitat modules, between the spokes
      const a = (k + 0.5) / 8 * Math.PI * 2, mod = mesh(new THREE.CylinderGeometry(T + 1.4, T + 1.4, 13, 14), M.hull, wheel);
      mod.position.set(Math.cos(a) * R, Math.sin(a) * R, 0); mod.rotation.z = a;
      for (const e of [-1, 1]) {
        const band = mesh(new THREE.CylinderGeometry(T + 1.7, T + 1.7, 1.4, 14), M.gold, wheel);
        band.position.set(Math.cos(a) * R - Math.sin(a) * e * 5.5, Math.sin(a) * R + Math.cos(a) * e * 5.5, 0); band.rotation.z = a;
      }
    }
    for (let k = 0; k < 64; k++) { // windows on both faces of the rim
      const a = k / 64 * Math.PI * 2;
      for (const s of [-1, 1]) {
        const w = mesh(new THREE.BoxGeometry(1.7, 1.1, 0.4), M.window, wheel);
        w.position.set(Math.cos(a) * (R - 1), Math.sin(a) * (R - 1), s * (T + (k % 8 === 4 ? 1.35 : 0.05))); w.rotation.z = a + Math.PI / 2;
      }
    }
    for (let k = 0; k < S.spokes; k++) {
      const a = k / S.spokes * Math.PI * 2, len = R - T - S.hubR, sp = mesh(new THREE.CylinderGeometry(1.4, 1.4, len, 10), M.dark, wheel);
      sp.position.set(Math.cos(a) * (S.hubR + len / 2), Math.sin(a) * (S.hubR + len / 2), 0); sp.rotation.z = a - Math.PI / 2;
      for (const rr of [0.25, 0.75]) { const rg = mesh(new THREE.CylinderGeometry(1.9, 1.9, 0.8, 10), M.gold, wheel); rg.position.set(Math.cos(a) * (S.hubR + len * rr), Math.sin(a) * (S.hubR + len * rr), 0); rg.rotation.z = a - Math.PI / 2; }
      const nav = mesh(new THREE.SphereGeometry(1.1, 8, 6), k % 2 ? M.green : M.red, wheel); // nav lights on the rim's outer edge
      nav.position.set(Math.cos(a) * (R + T + 0.8), Math.sin(a) * (R + T + 0.8), 0);
    }
    const [w0, wl, ww] = S.wing;
    for (const s of [-1, 1]) { // the solar wings, past the rim at 45 and 225 degrees
      const a = Math.PI / 4 + (s > 0 ? 0 : Math.PI), dx = Math.cos(a), dy = Math.sin(a), r0 = R + T;
      const strut = mesh(new THREE.CylinderGeometry(0.9, 0.9, w0 + 2, 8), M.dark, wheel);
      strut.position.set(dx * (r0 + w0 / 2), dy * (r0 + w0 / 2), 0); strut.rotation.z = a - Math.PI / 2;
      for (let j = 0; j < 3; j++) {
        const seg = wl / 3, rc = r0 + w0 + seg * (j + 0.5);
        const pn = mesh(new THREE.BoxGeometry(seg - 1.2, ww, 0.5), M.panel, wheel);
        pn.position.set(dx * rc, dy * rc, 0); pn.rotation.z = a;
        for (const c of [-1, 0, 1]) { // the cell lines, front and back
          const ln = mesh(new THREE.BoxGeometry(seg - 1.6, 0.35, 0.62), M.cell, wheel);
          ln.position.set(dx * rc - dy * c * ww / 4, dy * rc + dx * c * ww / 4, 0); ln.rotation.z = a;
        }
        const fr = mesh(new THREE.BoxGeometry(0.6, ww + 0.6, 0.8), M.gold, wheel);
        fr.position.set(dx * (rc + seg / 2 - 0.3), dy * (rc + seg / 2 - 0.3), 0); fr.rotation.z = a;
      }
      const spine = mesh(new THREE.BoxGeometry(wl, 0.8, 0.9), M.gold, wheel);
      spine.position.set(dx * (r0 + w0 + wl / 2), dy * (r0 + w0 + wl / 2), 0); spine.rotation.z = a;
    }
    // The lift cars that ride up and down the spokes.
    const carGeo = new THREE.BoxGeometry(3.6, 4.2, 3.6), litGeo = new THREE.BoxGeometry(2.4, 1.2, 3.8);
    geos.push(carGeo, litGeo);
    const cars = new THREE.InstancedMesh(carGeo, M.hull, S.spokes), carLit = new THREE.InstancedMesh(litGeo, M.window, S.spokes);
    for (const im of [cars, carLit]) { im.instanceMatrix.setUsage(THREE.DynamicDrawUsage); wheel.add(im); }
    this.mergeStatic(wheel, [cars, carLit], geos);
    // The hub stays still on its bearing: a drum with a docking ring, a dish and an antenna with a blinking beacon.
    const hub = new THREE.Group();
    g.add(hub);
    const HL = S.hubL;
    mesh(new THREE.CylinderGeometry(S.hubR, S.hubR, HL, 20), M.hull, hub).rotation.x = Math.PI / 2;
    for (const zz of [-HL / 2 + 1.5, 0, HL / 2 - 1.5]) mesh(new THREE.TorusGeometry(S.hubR + 0.2, 0.6, 6, 24), M.gold, hub).position.z = zz;
    for (let k = 0; k < 10; k++) { const a = k / 10 * Math.PI * 2, w = mesh(new THREE.BoxGeometry(1.4, 1.4, 0.4), M.window, hub); w.position.set(Math.cos(a) * (S.hubR - 2.5), Math.sin(a) * (S.hubR - 2.5), HL / 2 + 0.1); }
    mesh(new THREE.TorusGeometry(3.4, 0.9, 8, 20), M.dark, hub).position.z = HL / 2 + 0.6; // the docking port
    const back = mesh(new THREE.CylinderGeometry(5, 7, 6, 16), M.dark, hub);
    back.rotation.x = Math.PI / 2; back.position.z = -HL / 2 - 3;
    // The dish, on a short mast off the hub's front face, its hollow side tipped out and up.
    const mast = mesh(new THREE.CylinderGeometry(0.5, 0.5, 3, 6), M.dark, hub);
    mast.rotation.x = Math.PI / 2; mast.position.set(5, 5, HL / 2 + 1.5);
    const dish = mesh(new THREE.SphereGeometry(5, 16, 8, 0, Math.PI * 2, 0, 0.9), M.dish, hub);
    dish.rotation.set(-Math.PI / 2 + 0.35, 0.35, 0); dish.position.set(5, 5, HL / 2 + 3).addScaledVector(_q.set(0, 1, 0).applyEuler(dish.rotation), -5);
    const horn = mesh(new THREE.ConeGeometry(0.5, 2.2, 6), M.dark, hub); // its feed horn, at the focus, facing the dish
    horn.rotation.copy(dish.rotation); horn.position.set(5, 5, HL / 2 + 3).addScaledVector(_q.set(0, 1, 0).applyEuler(dish.rotation), -2.6);
    const ant = mesh(new THREE.CylinderGeometry(0.35, 0.35, 12, 6), M.dark, hub);
    ant.rotation.x = Math.PI / 2; ant.position.set(-3, 4, HL / 2 + 6);
    const beacon = mesh(new THREE.SphereGeometry(1.2, 10, 8), M.beacon, hub);
    beacon.position.set(-3, 4, HL / 2 + 12.4);
    this.mergeStatic(hub, [], geos);
    // The astronaut, on a tether from the docking port: white suit, gold visor, backpack, one arm free to wave.
    const astro = new THREE.Group();
    const torso = mesh(new THREE.CylinderGeometry(0.34, 0.3, 0.75, 10), M.suit, astro);
    torso.position.y = 0.05;
    mesh(new THREE.SphereGeometry(0.3, 12, 9), M.suit, astro).position.y = 0.62;
    const visor = mesh(new THREE.SphereGeometry(0.22, 12, 8), M.visor, astro);
    visor.scale.set(1, 0.75, 0.55); visor.position.set(0, 0.64, 0.17);
    mesh(new THREE.BoxGeometry(0.5, 0.62, 0.26), M.suit, astro).position.set(0, 0.12, -0.3);
    mesh(new THREE.BoxGeometry(0.3, 0.16, 0.06), M.gold, astro).position.set(0, 0.22, 0.31); // the chest pack
    for (const s of [-1, 1]) {
      const leg = mesh(new THREE.CylinderGeometry(0.12, 0.11, 0.62, 8), M.suit, astro);
      leg.position.set(s * 0.14, -0.6, 0); leg.rotation.z = s * 0.12;
      mesh(new THREE.BoxGeometry(0.16, 0.12, 0.26), M.dark, astro).position.set(s * 0.18, -0.92, 0.04);
    }
    const arms = [-1, 1].map((s) => {
      const pivot = new THREE.Group();
      pivot.position.set(s * 0.4, 0.3, 0);
      astro.add(pivot);
      mesh(new THREE.CylinderGeometry(0.09, 0.08, 0.55, 8), M.suit, pivot).position.y = -0.27;
      mesh(new THREE.SphereGeometry(0.1, 8, 6), M.dark, pivot).position.y = -0.58; // the glove
      return pivot;
    });
    this.mergeStatic(astro, arms, geos);
    astro.scale.setScalar(2.6);
    g.add(astro);
    const tetherGeo = new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(new Float32Array(16 * 3), 3));
    geos.push(tetherGeo);
    const tether = new THREE.Line(tetherGeo, M.tether);
    tether.frustumCulled = false;
    g.add(tether);
    g.position.set(x, y, z);
    g.rotation.y = yaw;
    this.G.scene.add(g);
    this.station = { group: g, geos, wheel, cars, carLit, astro, arms, tether, pos: g.position, yaw, spin: 0,
      threads: 0, threadT: -99, prevZ: null, waved: false, waveT: 0, tumbleT: 0, flashT: 0, bumpT: 0, puffT: 1, seen: false };
    this.poseStation(0);
    return this.station;
  }

  // Where the astronaut floats (in the station's frame), drifting slowly round in front of the hub.
  astroAt(t, out) {
    const S = STATION;
    return out.set(5 + Math.sin(t * 0.21) * 4, 3 + Math.cos(t * 0.17) * 5, S.hubL / 2 + S.tether - 2 + Math.sin(t * 0.13) * 2);
  }

  // How far out along spoke k its lift car is at time t.
  stationCar(t, k) {
    const S = STATION, len = S.R - S.tube - S.hubR;
    return S.hubR + 5 + (len - 10) * (0.5 + 0.5 * Math.sin(t * 0.35 + k * 1.9));
  }

  poseStation(t) {
    const h = this.station, S = STATION, m4 = _m4, q = _qb, sc = _q.set(1, 1, 1);
    h.wheel.rotation.z = h.spin;
    const len = S.R - S.tube - S.hubR;
    for (let k = 0; k < S.spokes; k++) {
      const a = k / S.spokes * Math.PI * 2, rr = this.stationCar(t, k);
      q.setFromAxisAngle(_Z, a - Math.PI / 2);
      m4.compose(_pos.set(Math.cos(a) * rr, Math.sin(a) * rr, 0), q, sc);
      h.cars.setMatrixAt(k, m4);
      m4.compose(_pos.set(Math.cos(a) * (rr + 0.6), Math.sin(a) * (rr + 0.6), 0), q, sc);
      h.carLit.setMatrixAt(k, m4);
    }
    h.cars.instanceMatrix.needsUpdate = true;
    h.carLit.instanceMatrix.needsUpdate = true;
    // The astronaut: drifting, turning a little, his free arm waving hello (harder once you're close).
    const A = this.astroAt(t, h.astro.position), close = h.waveT > 0;
    const spun = h.tumbleT > 0 ? (2 - h.tumbleT) * Math.PI * 2 : 0; // a full somersault when you fly right through him
    h.astro.rotation.set(0.25 * Math.sin(t * 0.3) + spun, 0.4 * Math.sin(t * 0.11), 0.2 * Math.sin(t * 0.23));
    h.arms[1].rotation.z = 2.5 + (close ? 0.5 : 0.25) * Math.sin(t * (close ? 9 : 4));
    h.arms[0].rotation.z = -0.35 - 0.15 * Math.sin(t * 0.7);
    // The tether: a lazy curve from the docking port to his backpack.
    const pos = h.tether.geometry.attributes.position, sx = 0, sy = 0, sz = S.hubL / 2 + 0.6;
    for (let i = 0; i < 16; i++) {
      const u = i / 15, sag = Math.sin(u * Math.PI);
      pos.setXYZ(i, sx + (A.x - sx) * u + sag * 2.5 * Math.sin(t * 0.4), sy + (A.y - sy) * u - sag * 2, sz + (A.z - 0.8 - sz) * u);
    }
    pos.needsUpdate = true;
  }

  updateStation(dt) {
    const G = this.G, p = G.player, S = STATION;
    if (this.station && Math.hypot(this.station.pos.x - p.pos.x, this.station.pos.z - p.pos.z) > S.drop) this.dropStation();
    if (!this.station && !G.terrain.stale && (this.stationT -= dt) <= 0) { this.stationT = 0.5; this.placeStation(); }
    const h = this.station;
    if (!h) return;
    const t = G.time, M = this.stationMats;
    h.spin = (h.spin + S.spin * dt) % (Math.PI * 2);
    h.bumpT = Math.max(0, h.bumpT - dt);
    h.waveT = Math.max(0, h.waveT - dt);
    h.tumbleT = Math.max(0, h.tumbleT - dt);
    h.flashT = Math.max(0, h.flashT - dt);
    M.window.color.set(h.flashT > 0 && (h.flashT * 6) % 1 < 0.5 ? '#ffffff' : '#ffe7a0'); // the windows flash for a hat-trick
    const blink = (t % 1.4) < 0.18;
    M.red.opacity = M.green.opacity = blink ? 1 : 0.25;
    M.beacon.opacity = (t + 0.7) % 1.4 < 0.25 ? 1 : 0.15;
    const dist = Math.hypot(h.pos.x - p.pos.x, h.pos.z - p.pos.z), cs = Math.cos(h.yaw), sn = Math.sin(h.yaw);
    // Now and then a thruster on a module puffs to keep the wheel true.
    if (dist < 1200 && (h.puffT -= dt) <= 0) {
      h.puffT = rand(0.8, 2.2);
      const a = h.spin + (Math.floor(rand(0, 8)) + 0.5) / 8 * Math.PI * 2, lx = Math.cos(a) * (S.R + S.tube + 1.5), ly = Math.sin(a) * (S.R + S.tube + 1.5);
      G.fx.emit(_pos.set(h.pos.x + lx * cs, h.pos.y + ly, h.pos.z - lx * sn), 8, { colors: ['#ffffff', '#dfe8ff'], speed: 7, life: 0.9, size: 2.2, gravity: 0, drag: 0.6 });
    }
    // Tumbling rocks don't drift through the station: they bounce off it with a puff of dust.
    const rocks = G.zones?.asteroids?.list;
    if (rocks && dist < 1200) for (const a of rocks) {
      const dx = a.pos.x - h.pos.x, dz = a.pos.z - h.pos.z, lx = dx * cs - dz * sn, ly = a.pos.y - h.pos.y, lz = dx * sn + dz * cs;
      const rr = Math.hypot(lx, ly), near = rr < S.hubR + a.size + 2;
      if (rr > S.R + S.tube + a.size) continue;
      const z0 = near ? -S.hubL / 2 - 6 - a.size : -S.tube - a.size, z1 = near ? S.hubL / 2 + 14 + a.size : S.tube + a.size;
      if (lz <= z0 || lz >= z1) continue;
      const out = z1 - lz < lz - z0 ? z1 - lz : z0 - lz, ax = Math.sin(h.yaw), az = Math.cos(h.yaw); // the station's axis, in the world
      a.pos.x += ax * out; a.pos.z += az * out;
      const vn = a.vel.x * ax + a.vel.z * az;
      if (vn * out < 0) { a.vel.x -= 2 * vn * ax; a.vel.z -= 2 * vn * az; }
      G.fx.emit(a.pos, 6, { colors: ['#b8b0a4', '#e6eaef'], speed: 5, life: 0.8, size: 2.5, gravity: 0, drag: 0.6 });
    }
    if (!h.seen && dist < 350) {
      h.seen = true;
      if (!this.stationTip) { this.stationTip = true; G.ui.notify('A space station! Thread through its turning wheel, between the spokes.', 'info', 4, 1); }
    }
    if (!p.dead) {
      const L = this.archLocal(h, _local), r = 2.5 * (p.sizeScale || 1);
      // Waving back: fly close past the astronaut.
      const A = this.astroAt(t, _a);
      const dA = Math.hypot(L.x - A.x, L.y - A.y, L.z - A.z);
      if (dA < 4 + r && h.tumbleT <= 0) h.tumbleT = 2; // right through him: a harmless somersault on his tether
      if (dA < S.wave + r) {
        h.waveT = 3;
        if (!h.waved) {
          h.waved = true;
          G.score += S.waveScore;
          G.fx.popText(p.pos.clone().setY(p.pos.y + 6), `+${S.waveScore} The astronaut waves back!`);
        }
      }
      // The hull is solid: the rim, the spokes, the hub with its dish and antenna, and the solar wings.
      let hit = false;
      const push = (mx, my, mz) => {
        p.pos.x += mx * cs + mz * sn; p.pos.z += -mx * sn + mz * cs; p.pos.y += my;
        this.archLocal(h, L);
        hit = true;
      };
      const seg = (ax, ay, az, bx, by, bz, rad) => { // a round bar from a to b in the station's frame
        const ux = bx - ax, uy = by - ay, uz = bz - az, uu = ux * ux + uy * uy + uz * uz || 1;
        const k = Math.min(1, Math.max(0, ((L.x - ax) * ux + (L.y - ay) * uy + (L.z - az) * uz) / uu));
        const dx = L.x - (ax + ux * k), dy = L.y - (ay + uy * k), dz = L.z - (az + uz * k), d = Math.hypot(dx, dy, dz);
        if (d < rad + r) { const m = d > 1e-3 ? (rad + r - d) / d : 0; push(dx * m, d > 1e-3 ? dy * m : rad + r, dz * m); }
      };
      { // the rim, its modules bulging out
        const rr = Math.hypot(L.x, L.y), dr = rr - S.R, d = Math.hypot(dr, L.z);
        const ang = ((Math.atan2(L.y, L.x) - h.spin) / (Math.PI * 2) * 8 % 1 + 1) % 1; // where round the rim, in module widths
        const rad = Math.abs(ang - 0.5) * (Math.PI * 2 / 8) * S.R < 6.5 + r ? S.tube + 1.4 : S.tube;
        if (d < rad + r && rr > 1e-3) { const m = d > 1e-3 ? (rad + r - d) / d : 0; push(L.x / rr * dr * m, L.y / rr * dr * m, d > 1e-3 ? L.z * m : rad + r); }
      }
      for (let k = 0; k < S.spokes; k++) {
        const a = h.spin + k / S.spokes * Math.PI * 2, c = Math.cos(a), s = Math.sin(a);
        seg(c * S.hubR, s * S.hubR, 0, c * (S.R - S.tube), s * (S.R - S.tube), 0, S.spokeR);
        const cr = this.stationCar(t, k);
        seg(c * cr, s * cr, -0.6, c * cr, s * cr, 0.6, 2.4); // its lift car
      }
      { // the hub: a drum from its back cap to the docking port
        const rr = Math.hypot(L.x, L.y), z0 = -S.hubL / 2 - 6 - r, z1 = S.hubL / 2 + 1.5 + r, orad = S.hubR + r - rr;
        if (orad > 0 && L.z > z0 && L.z < z1) {
          const oz = Math.min(z1 - L.z, L.z - z0);
          if (oz < orad) push(0, 0, z1 - L.z < L.z - z0 ? oz : -oz);
          else if (rr > 1e-3) push(L.x / rr * orad, L.y / rr * orad, 0); else push(0, orad, 0);
        }
      }
      seg(5, 5, S.hubL / 2 + 2, 5, 5, S.hubL / 2 + 5, 3.8); // the dish
      seg(-3, 4, S.hubL / 2, -3, 4, S.hubL / 2 + 13, 1.4); // the antenna
      { // the solar wings: flat in the wheel's plane, past the rim
        const [w0, wl, ww] = S.wing;
        for (const off of [0, Math.PI]) {
          const a = h.spin + Math.PI / 4 + off, u = L.x * Math.cos(a) + L.y * Math.sin(a), v = -L.x * Math.sin(a) + L.y * Math.cos(a);
          const r0 = S.R + S.tube + w0;
          if (u > r0 - r && u < r0 + wl + r && Math.abs(v) < ww / 2 + r && Math.abs(L.z) < 0.5 + r) push(0, 0, Math.sign(L.z || 1) * (0.5 + r - Math.abs(L.z)));
          else if (u > S.R + S.tube && u < r0 && Math.abs(v) < 0.9 + r && Math.abs(L.z) < 0.9 + r) push(0, 0, Math.sign(L.z || 1) * (0.9 + r - Math.abs(L.z))); // its strut
        }
      }
      // Threading the wheel: crossing its plane between the hub and the rim.
      if (!hit && h.prevZ !== null && (L.z > 0) !== (h.prevZ > 0) && Math.abs(L.z - h.prevZ) < 40 && Math.hypot(L.x, L.y) > S.hubR + r && Math.hypot(L.x, L.y) < S.R - S.tube - 1.4 - r) {
        if (h.threads < S.most && t - h.threadT >= S.every) {
          h.threads++; h.threadT = t;
          G.score += S.score;
          G.fx.popText(p.pos.clone().setY(p.pos.y + 6), h.threads === 1 ? `+${S.score} Threaded the station!` : h.threads < S.most ? `+${S.score} Threaded it again!` : `+${S.score} Hat-trick! The crew cheers`);
          G.fx.emit(p.pos, 26, { colors: ['#ffe7a0', '#3aff6a', '#ff3a3a', '#ffffff'], speed: 12, life: 1.2, size: 2.2, gravity: 0, drag: 0.6 });
          G.audio?.sparkle?.();
          if (h.threads === S.most) h.flashT = 2;
        }
      }
      h.prevZ = L.z;
      if (hit && h.bumpT <= 0) {
        h.bumpT = S.bumpEvery;
        p.damage(S.dmg);
        G.fx.emit(p.pos, 18, { colors: ['#e6eaef', '#ffe7a0', '#ffffff'], speed: 18, life: 0.8, size: 4 });
        if (!this.stationBumpTip) { this.stationBumpTip = true; G.ui.notify('Mind the hull! Thread between the spokes instead.', 'warn', 4, 1); }
      }
    }
    if (dist < 1400) this.poseStation(t);
  }

  // Neon Grid: the neon gate.
  get neonInfo() { return this.neon; }

  dropNeon() {
    if (!this.neon) return;
    this.G.scene.remove(this.neon.group);
    for (const geo of new Set(this.neon.geos)) geo.dispose();
    this.neon.tubes.dispose(); this.neon.glow.dispose(); // their instance buffers
    this.neon = null;
  }

  // Ahead of you, facing you, its base over the highest ground under it and its legs not too long.
  placeNeon() {
    const G = this.G, p = G.player, f = p.forward.clone().setY(0), N = NEON;
    if (f.lengthSq() < 1e-6) f.set(0, 0, -1);
    f.normalize();
    for (let tries = 0; tries < 24 * 3; tries++) {
      const k = Math.floor(tries / 3);
      if (tries % 3 === 0) this._neonSpot = [rand(N.near, N.far), rand(-0.35, 0.35)];
      const [dd, ss] = this._neonSpot, s = ss * dd, x = p.pos.x + f.x * dd - f.z * s, z = p.pos.z + f.z * dd + f.x * s;
      const yaw = Math.atan2(p.pos.x - x, p.pos.z - z) + (tries % 3) * 0.3 * (k % 2 ? 1 : -1);
      const hs = [];
      for (let i = -6; i <= 6; i++) for (const lz of [-3, 3]) hs.push(this.barnGround(x, z, yaw, i * N.W / 6, lz));
      const legs = [-1, 1].map((sx) => Math.min(...[-3, 0, 3].map((lz) => this.barnGround(x, z, yaw, sx * N.W, lz))));
      const y = Math.max(...hs) + N.lift;
      if (y - Math.min(...legs) > N.legMax || Math.min(...hs) < G.world.seaLevel + 1) continue;
      return this.buildNeon(x, y, z, yaw, legs);
    }
    return null;
  }

  // The laser's height over the base at sweep time u (s).
  neonLaserY(u) {
    const N = NEON, top = N.H * N.high;
    return N.low + (top - N.low) * (0.5 - 0.5 * Math.cos(u / N.sweep * Math.PI * 2));
  }

  // Half the opening's width at height y over the base (to the tubes' middles).
  neonHalf(y) { return NEON.W * (1 - y / NEON.H); }

  buildNeon(x, y, z, yaw, legs) {
    const M = (this.neonMats ||= {
      tube: new THREE.MeshBasicMaterial({ color: '#ffffff' }),
      glow: new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.28, blending: THREE.AdditiveBlending, depthWrite: false }),
      chrome: new THREE.MeshLambertMaterial({ color: '#c9cfe0', emissive: '#2a1840', emissiveIntensity: 0.5, flatShading: true }),
      dark: new THREE.MeshLambertMaterial({ color: '#2a2440', flatShading: true }),
      pink: new THREE.MeshBasicMaterial({ color: '#ff3fa4' }),
      cyan: new THREE.MeshBasicMaterial({ color: '#3ff2ff' }),
      frond: new THREE.MeshBasicMaterial({ color: '#3ff2ff', side: THREE.DoubleSide }),
      frond2: new THREE.MeshBasicMaterial({ color: '#b04cff', side: THREE.DoubleSide }),
      laser: new THREE.MeshBasicMaterial({ color: '#ff2a5a' }),
      laserGlow: new THREE.MeshBasicMaterial({ color: '#ff2a5a', transparent: true, opacity: 0.35, blending: THREE.AdditiveBlending, depthWrite: false }),
    });
    const N = NEON, g = new THREE.Group(), geos = [], W = N.W, H = N.H, T = N.tube;
    const mesh = (geo, mat, parent = g) => { geos.push(geo); const o = new THREE.Mesh(geo, mat); parent.add(o); return o; };
    // The glowing tubes: one instanced mesh of segments (and a soft halo round them), the colour running along them.
    const corners = [[-W, 0], [W, 0], [0, H]], sides = [[0, 1], [1, 2], [2, 0]], n = sides.length * N.seg;
    const unit = new THREE.CylinderGeometry(1, 1, 1, 10);
    geos.push(unit);
    const tubes = new THREE.InstancedMesh(unit, M.tube, n), glow = new THREE.InstancedMesh(unit, M.glow, n);
    let i = 0;
    for (const [a, b] of sides) {
      const [ax, ay] = corners[a], [bx, by] = corners[b];
      for (let k = 0; k < N.seg; k++, i++) {
        const u0 = k / N.seg, u1 = (k + 1) / N.seg, len = Math.hypot(bx - ax, by - ay) / N.seg;
        _a.set(ax + (bx - ax) * u0, ay + (by - ay) * u0, 0); _b.set(ax + (bx - ax) * u1, ay + (by - ay) * u1, 0);
        _qb.setFromUnitVectors(_Y, _dir.copy(_b).sub(_a).normalize());
        _pos.copy(_a).add(_b).multiplyScalar(0.5);
        tubes.setMatrixAt(i, _m4.compose(_pos, _qb, _q.set(T, len * 1.02, T)));
        glow.setMatrixAt(i, _m4.compose(_pos, _qb, _q.set(T * 2.4, len * 1.02, T * 2.4)));
        tubes.setColorAt(i, _col.set('#ff3fa4')); glow.setColorAt(i, _col);
      }
    }
    g.add(tubes, glow);
    for (const [cx, cy] of corners) { mesh(new THREE.SphereGeometry(T * 1.5, 12, 8), M.pink).position.set(cx, cy, 0); mesh(new THREE.TorusGeometry(T * 2.2, 0.4, 6, 16), M.chrome).position.set(cx, cy, 0); }
    // A neon star on the apex, turning.
    const star = new THREE.Group();
    star.position.set(0, H + 6, 0);
    g.add(star);
    for (let k = 0; k < 4; k++) { const sp = mesh(new THREE.ConeGeometry(0.9, 6, 4), M.cyan, star); sp.rotation.z = k * Math.PI / 2; sp.position.set(-Math.sin(k * Math.PI / 2) * 3, Math.cos(k * Math.PI / 2) * 3, 0); }
    mesh(new THREE.OctahedronGeometry(1.6), M.pink, star);
    // The legs: chrome pylons down to the grid, with glowing rings and a dark foot.
    legs.forEach((gy, li) => {
      const sx = li ? 1 : -1, bot = gy - y - 2, len = -bot;
      mesh(new THREE.BoxGeometry(4.6, len, 4.6), M.chrome).position.set(sx * W, bot / 2 - T, 0);
      mesh(new THREE.BoxGeometry(8, 3, 8), M.dark).position.set(sx * W, bot + 1.5, 0);
      for (let k = 1; -T - k * 7 > bot + 5; k++) mesh(new THREE.BoxGeometry(5.2, 0.6, 5.2), k % 2 ? M.pink : M.cyan).position.set(sx * W, -T - k * 7, 0); // rings above the foot
    });
    // The laser: a beam between two emitters that ride the slanted sides.
    const beam = mesh(new THREE.BoxGeometry(1, 0.5, 0.5), M.laser), beamGlow = mesh(new THREE.BoxGeometry(1, 2.4, 2.4), M.laserGlow);
    const emit = [-1, 1].map(() => mesh(new THREE.BoxGeometry(3, 3, 3.4), M.dark));
    const emitLit = [-1, 1].map(() => mesh(new THREE.BoxGeometry(1.2, 1.2, 3.6), M.cyan));
    // The palm trees: chrome trunks ringed with pink, neon fronds that sway, standing on the grid either side.
    const crowns = [];
    for (const sx of [-1, 1]) {
      // Each tree and crown is built detached at the origin and merged there, then placed (mergeStatic bakes world matrices).
      const px = sx * N.palm, pz = 6, gy = this.barnGround(x, z, yaw, px, pz) - y, tree = new THREE.Group();
      let tx = 0, ty = 0;
      const segs = 8, sh = N.palmH / segs;
      for (let k = 0; k < segs; k++) {
        const lean = sx * 0.06 * k, nx = tx + Math.sin(lean) * sh, ny = ty + Math.cos(lean) * sh;
        const tr = mesh(new THREE.CylinderGeometry(1.1 - k * 0.06, 1.25 - k * 0.06, sh * 1.04, 8), M.chrome, tree);
        tr.position.set((tx + nx) / 2, (ty + ny) / 2, 0); tr.rotation.z = -lean;
        if (k % 2) { const rg = mesh(new THREE.TorusGeometry(1.3 - k * 0.06, 0.25, 6, 12), M.pink, tree); rg.position.set(nx, ny, 0); rg.quaternion.copy(tr.quaternion); rg.rotateX(Math.PI / 2); }
        tx = nx; ty = ny;
      }
      this.mergeStatic(tree, [], geos);
      const crown = new THREE.Group();
      for (let k = 0; k < 9; k++) {
        const a = k / 9 * Math.PI * 2, arm = new THREE.Group();
        arm.rotation.y = a;
        crown.add(arm);
        const fr = mesh(new THREE.ConeGeometry(1.6, 13, 4), k % 3 === 1 ? M.frond2 : M.frond, arm);
        fr.scale.z = 0.22; fr.rotation.z = -Math.PI / 2 - 0.3 - (k % 2) * 0.25; fr.position.set(6, -2 - (k % 2), 0); // drooping fronds
      }
      mesh(new THREE.SphereGeometry(1.2, 8, 6), M.pink, crown).position.y = -0.4; // coconuts, glowing
      this.mergeStatic(crown, [], geos);
      crown.position.set(tx, ty, 0);
      tree.add(crown);
      tree.position.set(px, gy, pz);
      g.add(tree);
      crowns.push(crown);
    }
    this.mergeStatic(g, [tubes, glow, star, beam, beamGlow, ...emit, ...emitLit, ...crowns, ...g.children.filter((o) => o.isGroup && o !== star)], geos);
    g.position.set(x, y, z);
    g.rotation.y = yaw;
    this.G.scene.add(g);
    this.neon = { group: g, geos, tubes, glow, star, beam, beamGlow, emit, emitLit, crowns, pos: g.position, yaw, legs: legs.map((gy) => gy - y), palmY: crowns.map((c) => c.parent.position.y),
      lt: rand(0, N.sweep), prevZ: null, clean: false, zaps: 0, passes: 0, bumpT: 0, zapT: 0, seen: false };
    this.poseNeon(0);
    return this.neon;
  }

  poseNeon(t) {
    const h = this.neon, N = NEON, ly = this.neonLaserY(h.lt), hw = this.neonHalf(ly) - N.tube * 1.2;
    // The colour runs along the tubes, pink to violet to cyan; a zap flashes it all white.
    const n = h.tubes.count;
    for (let i = 0; i < n; i++) {
      const u = 0.5 + 0.5 * Math.sin(t * 2.4 - i * 0.45);
      _col.setRGB(1 - 0.75 * u, 0.25 + 0.7 * u, 0.64 + 0.36 * u);
      if (h.zapT > 0) _col.lerp(_white, Math.min(1, h.zapT * 3));
      h.tubes.setColorAt(i, _col); h.glow.setColorAt(i, _col);
    }
    h.tubes.instanceColor.needsUpdate = true; h.glow.instanceColor.needsUpdate = true;
    h.beam.position.set(0, ly, 0); h.beam.scale.x = hw * 2;
    h.beamGlow.position.set(0, ly, 0); h.beamGlow.scale.x = hw * 2;
    this.neonMats.laserGlow.opacity = 0.3 + 0.06 * Math.sin(t * 8); // a slow, gentle shimmer
    h.emit.forEach((e, k) => { const sx = k ? 1 : -1; e.position.set(sx * (hw + 0.6), ly, 0); h.emitLit[k].position.copy(e.position); });
    h.star.rotation.y = t * 1.2;
    h.crowns.forEach((c, k) => { c.rotation.z = 0.06 * Math.sin(t * 0.9 + k * 2); c.rotation.x = 0.05 * Math.sin(t * 0.7 + k); });
  }

  updateNeon(dt) {
    const G = this.G, p = G.player, N = NEON;
    if (this.neon && Math.hypot(this.neon.pos.x - p.pos.x, this.neon.pos.z - p.pos.z) > N.drop) this.dropNeon();
    if (!this.neon && !G.terrain.stale && (this.neonT -= dt) <= 0) { this.neonT = 0.5; this.placeNeon(); }
    const h = this.neon;
    if (!h) return;
    const t = G.time;
    h.lt = (h.lt + dt) % N.sweep;
    h.bumpT = Math.max(0, h.bumpT - dt);
    h.zapT = Math.max(0, h.zapT - dt);
    const dist = Math.hypot(h.pos.x - p.pos.x, h.pos.z - p.pos.z);
    if (!h.seen && dist < 350) {
      h.seen = true;
      if (!this.neonTip) { this.neonTip = true; G.ui.notify('A neon gate! Fly through it while the laser is out of your way.', 'info', 4, 1); }
    }
    if (!p.dead) {
      const L = this.archLocal(h, _local), r = 2.5 * (p.sizeScale || 1);
      // The tubes, legs and palm trunks are solid.
      let hit = false;
      const push = (mx, my, mz) => {
        const cs = Math.cos(h.yaw), sn = Math.sin(h.yaw);
        p.pos.x += mx * cs + mz * sn; p.pos.z += -mx * sn + mz * cs; p.pos.y += my;
        this.archLocal(h, L);
        hit = true;
      };
      const seg = (ax, ay, az, bx, by, bz, rad) => { // a round bar from a to b in the gate's frame
        const ux = bx - ax, uy = by - ay, uz = bz - az, uu = ux * ux + uy * uy + uz * uz || 1;
        const k = Math.min(1, Math.max(0, ((L.x - ax) * ux + (L.y - ay) * uy + (L.z - az) * uz) / uu));
        const dx = L.x - (ax + ux * k), dy = L.y - (ay + uy * k), dz = L.z - (az + uz * k), d = Math.hypot(dx, dy, dz);
        if (d < rad + r) { const m = d > 1e-3 ? (rad + r - d) / d : 0; push(dx * m, d > 1e-3 ? dy * m : rad + r, dz * m); }
      };
      seg(-N.W, 0, 0, N.W, 0, 0, N.tube);
      seg(-N.W, 0, 0, 0, N.H, 0, N.tube);
      seg(N.W, 0, 0, 0, N.H, 0, N.tube);
      seg(0, N.H + 2, 0, 0, N.H + 10, 0, 3); // the star
      h.legs.forEach((gy, k) => seg((k ? 1 : -1) * N.W, gy, 0, (k ? 1 : -1) * N.W, -N.tube, 0, 2.8));
      h.palmY.forEach((gy, k) => { const sx = k ? 1 : -1; seg(sx * N.palm, gy, 6, sx * (N.palm + N.palmH * 0.2), gy + N.palmH, 6, 1.4); });
      // Through the gate: a clean run is +30 (once); meet the laser and it zaps you instead (harmless).
      if (!hit && h.prevZ !== null && (L.z > 0) !== (h.prevZ > 0) && Math.abs(L.z - h.prevZ) < 40
        && L.y > N.tube + r && (this.neonHalf(L.y) - Math.abs(L.x)) * (N.H / Math.hypot(N.W, N.H)) > N.tube + r) {
        h.passes++;
        if (Math.abs(L.y - this.neonLaserY(h.lt)) < N.zap + r) {
          h.zaps++; h.zapT = 0.6;
          G.fx.popText(p.pos.clone().setY(p.pos.y + 6), 'Zapped!');
          G.fx.emit(p.pos, 24, { colors: ['#ff2a5a', '#ffffff', '#ff3fa4'], speed: 16, life: 0.6, size: 2, gravity: 0, drag: 0.8 });
          G.audio?.tone?.(90, 0.3, { type: 'sawtooth', vol: 0.08 });
        } else if (!h.clean) {
          h.clean = true;
          G.score += N.score;
          G.fx.popText(p.pos.clone().setY(p.pos.y + 6), `+${N.score} Clean run!`);
          G.fx.emit(p.pos, 30, { colors: ['#ff3fa4', '#3ff2ff', '#b04cff', '#ffffff'], speed: 12, life: 1.2, size: 2.4, gravity: 0, drag: 0.6 });
          G.audio?.sparkle?.();
        }
      }
      h.prevZ = L.z;
      if (hit && h.bumpT <= 0) {
        h.bumpT = N.bumpEvery;
        p.damage(N.dmg);
        G.fx.emit(p.pos, 18, { colors: ['#ff3fa4', '#3ff2ff', '#ffffff'], speed: 18, life: 0.8, size: 4 });
        if (!this.neonBumpTip) { this.neonBumpTip = true; G.ui.notify('The neon tubes are solid! Fly through the middle of the gate.', 'warn', 4, 1); }
      }
    }
    if (dist < 1400) this.poseNeon(t);
  }

  // Stratosphere: the research balloon.
  get balloonInfo() { return this.balloon; }

  dropBalloon() {
    if (!this.balloon) return;
    this.G.scene.remove(this.balloon.group);
    for (const geo of new Set(this.balloon.geos)) geo.dispose();
    this.balloon = null;
  }

  // Ahead of you, its rigging at about your height, high over the clouds and the floating islands.
  placeBalloon() {
    const G = this.G, p = G.player, f = p.forward.clone().setY(0), B = BALLOON;
    if (f.lengthSq() < 1e-6) f.set(0, 0, -1);
    f.normalize();
    for (let tries = 0; tries < 24; tries++) {
      const dd = rand(B.near, B.far), s = rand(-0.3, 0.3) * dd, x = p.pos.x + f.x * dd - f.z * s, z = p.pos.z + f.z * dd + f.x * s;
      const y = Math.max(p.pos.y - (B.gondola[1] + B.spreadY) / 2 + rand(-6, 6), G.world.seaLevel + 470);
      if (G.terrain.surfaceHeight(x, z) > y - 30) continue;
      return this.buildBalloon(x, y, z, Math.atan2(p.pos.x - x, p.pos.z - z));
    }
    return null;
  }

  // The envelope's radius at height y (in the balloon's frame): a teardrop, pointed at the bottom, full and round on top.
  balloonR(y) {
    const [y0, y1, R] = BALLOON.env, u = (y - y0) / (y1 - y0);
    return u <= 0 || u >= 1 ? 0 : R * Math.pow(Math.sin(Math.PI * Math.pow(u, 1.6)), 0.75);
  }

  // Half the rigging's width at height y: from the gondola's corners out to the spreader's.
  balloonW(y) {
    const B = BALLOON, [gw, gh] = B.gondola;
    return gw + (B.spread - gw) * Math.min(1, Math.max(0, (y - gh) / (B.spreadY - gh)));
  }

  buildBalloon(x, y, z, yaw) {
    const M = (this.balloonMats ||= {
      env: new THREE.MeshLambertMaterial({ vertexColors: true, emissive: '#2a2838', emissiveIntensity: 0.35, flatShading: true }),
      tape: new THREE.MeshLambertMaterial({ color: '#c4c0d6', flatShading: true }),
      band: new THREE.MeshLambertMaterial({ color: '#ff7a2a', emissive: '#5a2006', emissiveIntensity: 0.35, flatShading: true }),
      foil: new THREE.MeshLambertMaterial({ color: '#e0b84a', emissive: '#5a3a06', emissiveIntensity: 0.45, flatShading: true }),
      frame: new THREE.MeshLambertMaterial({ color: '#f4f4f0', flatShading: true }),
      dark: new THREE.MeshLambertMaterial({ color: '#4a4f5a', flatShading: true }),
      panel: new THREE.MeshLambertMaterial({ color: '#1f3f96', emissive: '#0b1a4a', emissiveIntensity: 0.5, flatShading: true }),
      cell: new THREE.MeshLambertMaterial({ color: '#86a6ee', emissive: '#203a80', emissiveIntensity: 0.4 }),
      orange: new THREE.MeshLambertMaterial({ color: '#ff7a2a', emissive: '#5a2006', emissiveIntensity: 0.3, side: THREE.DoubleSide, flatShading: true }),
      white: new THREE.MeshLambertMaterial({ color: '#fbfaf6', side: THREE.DoubleSide, flatShading: true }),
      line: new THREE.MeshLambertMaterial({ color: '#ece8dc' }),
      pad: new THREE.MeshLambertMaterial({ color: '#c9a878', flatShading: true }),
      lens: new THREE.MeshBasicMaterial({ color: '#7fe8ff' }),
      beacon: new THREE.MeshBasicMaterial({ color: '#ff4030', transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }),
      strobe: new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }),
      flash: new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false }),
    });
    const B = BALLOON, g = new THREE.Group(), geos = [], [gw, gh, gd] = B.gondola, S = B.spread, SY = B.spreadY, [y0, y1] = B.env;
    const mesh = (geo, mat, parent = g) => { geos.push(geo); const o = new THREE.Mesh(geo, mat); parent.add(o); return o; };
    const rod = (ax, ay, az, bx, by, bz, rad, mat, parent = g) => { // a round bar from a to b
      const d = _dir.set(bx - ax, by - ay, bz - az), len = d.length();
      const o = mesh(new THREE.CylinderGeometry(rad, rad, len, 6), mat, parent);
      o.position.set((ax + bx) / 2, (ay + by) / 2, (az + bz) / 2);
      o.quaternion.setFromUnitVectors(_Y, d.normalize());
      return o;
    };
    // The envelope: pearly gores with a faint rainbow sheen, load tapes running up it, an orange band, a valve on top.
    const env = new THREE.Group(); // built at the origin and merged there, then placed
    const prof = [];
    for (let i = 0; i <= 40; i++) { const yy = y0 + (y1 - y0) * i / 40; prof.push(new THREE.Vector2(Math.max(0.01, this.balloonR(yy)), yy - y0)); }
    prof[0].x = 0.6;
    const eg = new THREE.LatheGeometry(prof, 28), ep = eg.attributes.position, ec = new Float32Array(ep.count * 3);
    for (let i = 0; i < ep.count; i++) {
      const u = ep.getY(i) / (y1 - y0), a = Math.atan2(ep.getZ(i), ep.getX(i));
      _col.setHSL(0.62 + 0.12 * Math.sin(a * 3 + u * 4), 0.3, 0.84 + 0.1 * u);
      ec[i * 3] = _col.r; ec[i * 3 + 1] = _col.g; ec[i * 3 + 2] = _col.b;
    }
    eg.setAttribute('color', new THREE.BufferAttribute(ec, 3));
    const envSkin = mesh(eg, M.env, env);
    for (let k = 0; k < 14; k++) { // the load tapes
      const a = k / 14 * Math.PI * 2, pts = [];
      for (let i = 0; i <= 24; i++) { const yy = y0 + (y1 - y0) * i / 24, rr = this.balloonR(yy) + 0.3; pts.push(new THREE.Vector3(Math.cos(a) * rr, yy - y0, Math.sin(a) * rr)); }
      mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 40, 0.35, 4), M.tape, env);
    }
    const band = [];
    for (let i = 0; i <= 4; i++) { const yy = y0 + (y1 - y0) * (0.6 + 0.03 * i / 4); band.push(new THREE.Vector2(this.balloonR(yy) + 0.2, yy - y0)); }
    mesh(new THREE.LatheGeometry(band, 28), M.band, env);
    mesh(new THREE.CylinderGeometry(5, 6, 1.6, 12), M.frame, env).position.y = y1 - y0 - 0.4; // the valve on top
    mesh(new THREE.SphereGeometry(2.2, 10, 6, 0, Math.PI * 2, 0, Math.PI / 2), M.dark, env).position.y = y1 - y0 + 0.4;
    const strobe = mesh(new THREE.SphereGeometry(1, 8, 6), M.strobe, env);
    strobe.position.y = y1 - y0 + 3;
    mesh(new THREE.CylinderGeometry(0.8, 2.2, 3, 8), M.dark, env).position.y = -1; // the fitting at its foot
    this.mergeStatic(env, [envSkin, strobe], geos); // the vertex colours stay on the skin
    env.position.y = y0;
    g.add(env);
    // The flight train: load ring, cable, the folded parachute in orange and white with streamers, and the hook.
    mesh(new THREE.TorusGeometry(2.4, 0.5, 6, 14), M.dark).position.y = B.ringY;
    rod(0, B.ringY - 0.5, 0, 0, B.chute[1], 0, 0.3, M.line);
    const [c0, c1, cr] = B.chute;
    for (let k = 0; k < 4; k++) { // the canopy, packed down into a striped cone
      const a = c1 - (c1 - c0) * k / 4, b = c1 - (c1 - c0) * (k + 1) / 4, ra = 1.5 + (cr - 1.5) * k / 4, rb = 1.5 + (cr - 1.5) * (k + 1) / 4;
      mesh(new THREE.CylinderGeometry(ra, rb, a - b, 14, 1, true), k % 2 ? M.white : M.orange).position.y = (a + b) / 2;
    }
    const cap = mesh(new THREE.CircleGeometry(cr, 14), M.white); // its packed underside
    cap.rotation.x = Math.PI / 2; cap.position.y = c0;
    for (let k = 0; k < 10; k++) { const a = k / 10 * Math.PI * 2; rod(Math.cos(a) * cr, c0, Math.sin(a) * cr, 0, c0 - 4, 0, 0.1, M.line); } // its shroud lines
    const streamers = new THREE.Group();
    streamers.position.y = c0;
    g.add(streamers);
    for (let k = 0; k < 3; k++) {
      const a = (k / 3 + 0.1) * Math.PI * 2, s = new THREE.Group();
      s.position.set(Math.cos(a) * cr, 0, Math.sin(a) * cr);
      s.rotation.y = -a;
      streamers.add(s);
      mesh(new THREE.PlaneGeometry(0.9, 8), k % 2 ? M.white : M.orange, s).position.y = -4;
    }
    rod(0, c0 - 4, 0, 0, B.hookY + 1.2, 0, 0.3, M.line);
    mesh(new THREE.TorusGeometry(1.2, 0.35, 6, 12), M.dark).position.y = B.hookY;
    // The spreader: a white square frame with orange corner balls, hung from the hook on four lines.
    const corners = [[-1, -1], [1, -1], [1, 1], [-1, 1]];
    corners.forEach(([a, b], k) => {
      const [c, d] = corners[(k + 1) % 4];
      rod(a * S, SY, b * S, c * S, SY, d * S, 0.7, M.frame);
      mesh(new THREE.SphereGeometry(1.2, 10, 8), M.orange).position.set(a * S, SY, b * S);
    });
    // The rigging: four lines up to the hook, four down to the gondola. They're kept apart so they can twang.
    // Each is two halves meeting in the middle: a twang plucks the middle and the ends stay on their anchors.
    const lines = [], lineGeo = new THREE.CylinderGeometry(0.18, 0.18, 1, 6);
    geos.push(lineGeo);
    const line = (ax, ay, az, bx, by, bz) => {
      const halves = [0, 1].map(() => { const o = new THREE.Mesh(lineGeo, M.line); g.add(o); return o; }), perp = new THREE.Vector3(bz - az, 0, -(bx - ax));
      if (perp.lengthSq() < 1e-6) perp.set(1, 0, 0);
      lines.push({ halves, a: [ax, ay, az], b: [bx, by, bz], perp: perp.normalize(), tw: 0 });
    };
    for (const [a, b] of corners) line(0, B.hookY - 1, 0, a * S, SY + 0.7, b * S);
    for (const [a, b] of corners) line(a * S, SY - 0.7, b * S, a * gw, gh, b * gd);
    // The gondola: a box wrapped in crinkled gold foil in a white frame, on crush pads, with a ballast hopper.
    const box = new THREE.BoxGeometry(gw * 2, gh * 2, gd * 2, 4, 3, 4), bp = box.attributes.position;
    const bn = box.attributes.normal;
    for (let i = 0; i < bp.count; i++) { // crinkle the foil: dents inside each face, its edges left straight (so no cracks)
      const vx = bp.getX(i), vy = bp.getY(i), vz = bp.getZ(i);
      const out = (Math.abs(vx) > gw - 0.01) + (Math.abs(vy) > gh - 0.01) + (Math.abs(vz) > gd - 0.01);
      if (out > 1) continue;
      const n = Math.sin(vx * 12.9898 + vy * 78.233 + vz * 37.719) * 43758.5453, j = 0.1 + (n - Math.floor(n)) * 0.15;
      bp.setXYZ(i, vx - bn.getX(i) * j, vy - bn.getY(i) * j, vz - bn.getZ(i) * j);
    }
    box.computeVertexNormals();
    mesh(box, M.foil);
    for (const [a, b] of corners) rod(a * (gw + 0.1), -gh, b * (gd + 0.1), a * (gw + 0.1), gh, b * (gd + 0.1), 0.45, M.frame);
    corners.forEach(([a, b], k) => {
      const [c, d] = corners[(k + 1) % 4];
      for (const yy of [-gh, gh]) rod(a * (gw + 0.1), yy, b * (gd + 0.1), c * (gw + 0.1), yy, d * (gd + 0.1), 0.4, M.frame);
      mesh(new THREE.BoxGeometry(3.4, 2, 3.4), M.pad).position.set(a * 2.6, -gh - 1, b * 2.6);
    });
    mesh(new THREE.CylinderGeometry(1.8, 0.4, 2.5, 8), M.dark).position.y = -gh - 1.25;
    // Its solar wings, tilted out and down on struts.
    for (const sx of [-1, 1]) {
      const wing = new THREE.Group();
      wing.position.set(sx * gw, 1.5, 0);
      wing.rotation.z = -sx * 0.45;
      g.add(wing);
      mesh(new THREE.BoxGeometry(9, 0.3, 7), M.panel, wing).position.x = sx * 4.6;
      for (let i = 0; i < 3; i++) for (let j = 0; j < 2; j++) mesh(new THREE.BoxGeometry(2.6, 0.12, 3), M.cell, wing).position.set(sx * (1.6 + i * 3), 0.2, -1.6 + j * 3.2);
      rod(sx * gw, -2.5, 0, sx * (gw + 4.5 * Math.cos(0.45)), 1.5 - 4.5 * Math.sin(0.45) - 0.2, 0, 0.18, M.frame);
    }
    // Out behind, clear of the rigging: a boom with a spinning wind gauge and a red beacon; under it, a whip aerial.
    const bz = -gd - 6, by = -2;
    rod(0, by, -gd, 0, by, bz, 0.25, M.frame);
    rod(0, by, bz, 0, -0.4, bz, 0.25, M.frame);
    const anemo = new THREE.Group();
    anemo.position.set(0, 0, bz);
    g.add(anemo);
    mesh(new THREE.CylinderGeometry(0.35, 0.35, 0.8, 8), M.dark, anemo);
    for (let k = 0; k < 3; k++) {
      const a = k / 3 * Math.PI * 2, arm = new THREE.Group();
      arm.rotation.y = a;
      anemo.add(arm);
      rod(0, 0, 0, 2.2, 0, 0, 0.08, M.frame, arm);
      const cup = mesh(new THREE.SphereGeometry(0.7, 8, 6, 0, Math.PI * 2, 0, Math.PI / 2), M.orange, arm);
      cup.position.set(2.2, 0, 0); cup.rotation.x = Math.PI / 2;
    }
    const beacon = mesh(new THREE.SphereGeometry(0.6, 8, 6), M.beacon);
    beacon.position.set(0, 0.9, bz);
    rod(gw - 0.4, -gh, -gd + 0.4, gw - 0.4, -gh - 9, -gd + 0.4, 0.12, M.dark);
    mesh(new THREE.SphereGeometry(0.35, 6, 4), M.dark).position.set(gw - 0.4, -gh - 9, -gd + 0.4);
    // The camera on its boom, on the face toward you: it turns to follow you, and flashes when it snaps you.
    rod(0, 0.5, gd, 0, 0.5, gd + 2.8, 0.3, M.frame);
    const head = new THREE.Group();
    head.position.set(0, 0.5, gd + 2.8);
    head.rotation.order = 'YXZ';
    g.add(head);
    mesh(new THREE.BoxGeometry(2, 1.6, 2.4), M.dark, head);
    const barrel = mesh(new THREE.CylinderGeometry(0.6, 0.6, 0.8, 10), M.dark, head);
    barrel.rotation.x = Math.PI / 2; barrel.position.z = 1.5;
    const glass = mesh(new THREE.CircleGeometry(0.45, 10), M.lens, head);
    glass.position.z = 1.92;
    const flash = mesh(new THREE.SphereGeometry(1.6, 8, 6), M.flash, head);
    flash.position.z = 2.2;
    this.mergeStatic(g, [env, streamers, anemo, beacon, head, ...lines.flatMap((l) => l.halves)], geos);
    g.position.set(x, y, z);
    g.rotation.y = yaw;
    this.G.scene.add(g);
    this.balloon = { group: g, geos, env, streamers, anemo, head, lines, pos: g.position, yaw, baseY: y, prevZ: null,
      through: false, snapped: false, twangs: 0, twangT: -99, boings: 0, passes: 0, prevX: null, kick: new THREE.Vector3(), kickT: 0,
      bumpT: 0, boingT: 0, squashT: 0, flashT: 0, ballastT: rand(2, 5), seen: false };
    this.poseBalloon(0);
    return this.balloon;
  }

  poseBalloon(t) {
    const h = this.balloon, [, , gd] = BALLOON.gondola;
    h.env.rotation.y = t * 0.03; // turning slowly on its train
    const sq = h.squashT > 0 ? Math.sin((1.5 - h.squashT) * Math.PI * 2 * 1.2) * 0.025 * (h.squashT / 1.5) : 0, br = 0.006 * Math.sin(t * 0.5);
    h.env.scale.set(1 + br + sq, 1 - sq * 0.6, 1 + br + sq); // breathing, and a slow ripple after a bounce
    h.streamers.children.forEach((s, k) => { s.rotation.x = 0.25 * Math.sin(t * 2.1 + k * 1.7); s.rotation.z = 0.15 * Math.sin(t * 1.6 + k); });
    h.anemo.rotation.y = t * 6;
    const L = this.archLocal(h, _a), dx = L.x, dz = L.z - (gd + 2.8); // the camera follows you
    h.head.rotation.set(-Math.max(-0.6, Math.min(1.1, Math.atan2(L.y - 0.5, Math.hypot(dx, dz)))), Math.max(-1.2, Math.min(1.2, Math.atan2(dx, dz))), 0);
    for (const l of h.lines) { // pluck the middle; each half re-aims from its anchor to it
      const [ax, ay, az] = l.a, [bx, by, bz] = l.b, w = l.tw > 0 ? 0.3 * l.tw * Math.sin(t * 31) : 0;
      const mx = (ax + bx) / 2 + l.perp.x * w, my = (ay + by) / 2, mz = (az + bz) / 2 + l.perp.z * w;
      this.balloonRod(l.halves[0], ax, ay, az, mx, my, mz);
      this.balloonRod(l.halves[1], mx, my, mz, bx, by, bz);
    }
  }

  // Stretch a unit-tall rod mesh from a to b.
  balloonRod(o, ax, ay, az, bx, by, bz) {
    const d = _dir.set(bx - ax, by - ay, bz - az), len = d.length();
    o.position.set((ax + bx) / 2, (ay + by) / 2, (az + bz) / 2);
    o.quaternion.setFromUnitVectors(_Y, d.multiplyScalar(1 / (len || 1)));
    o.scale.set(1, len, 1);
  }

  updateBalloon(dt) {
    const G = this.G, p = G.player, B = BALLOON;
    if (this.balloon && Math.hypot(this.balloon.pos.x - p.pos.x, this.balloon.pos.z - p.pos.z) > B.drop) this.dropBalloon();
    if (!this.balloon && !G.terrain.stale && (this.balloonT -= dt) <= 0) { this.balloonT = 0.5; this.placeBalloon(); }
    const h = this.balloon;
    if (!h) return;
    const t = G.time, M = this.balloonMats, [gw, gh, gd] = B.gondola, S = B.spread, SY = B.spreadY;
    h.pos.y = h.baseY + B.bob[0] * Math.sin(t * Math.PI * 2 * B.bob[1]);
    const wind = G.sky?.clouds?.wind; // it drifts with the clouds
    if (wind) { h.pos.x += wind.x * dt; h.pos.z += wind.z * dt; }
    h.bumpT = Math.max(0, h.bumpT - dt);
    h.boingT = Math.max(0, h.boingT - dt);
    h.squashT = Math.max(0, h.squashT - dt);
    h.flashT = Math.max(0, h.flashT - dt);
    for (const l of h.lines) l.tw = Math.max(0, l.tw - dt * 1.5);
    M.beacon.opacity = 0.2 + 0.8 * Math.max(0, Math.sin(t * Math.PI * 2 / 1.6)) ** 4; // soft pulses
    M.strobe.opacity = 0.1 + 0.9 * Math.max(0, Math.sin((t + 0.8) * Math.PI * 2 / 2.4)) ** 8;
    M.flash.opacity = h.flashT > 0 ? h.flashT / 0.35 : 0;
    const dist = Math.hypot(h.pos.x - p.pos.x, h.pos.z - p.pos.z), cs = Math.cos(h.yaw), sn = Math.sin(h.yaw);
    // Now and then a trickle of ballast dust drifts down from the hopper.
    if (dist < 1000 && (h.ballastT -= dt) <= 0) {
      h.ballastT = rand(3, 6);
      G.fx.emit(_pos.set(h.pos.x, h.pos.y - gh - 3, h.pos.z), 14, { colors: ['#ffffff', '#e8ecf4'], speed: 2, life: 2.2, size: 1.6, gravity: -6, drag: 0.4 });
    }
    if (!h.seen && dist < 380) {
      h.seen = true;
      if (!this.balloonTip) { this.balloonTip = true; G.ui.notify('A giant research balloon! Fly through its rigging, between the gondola and the frame above it.', 'info', 4, 1); }
    }
    if (!p.dead) {
      const L = this.archLocal(h, _local), r = 2.5 * (p.sizeScale || 1);
      // The gondola, its wings, mast and camera boom, the spreader and the train are solid.
      let hit = false;
      const push = (mx, my, mz) => {
        p.pos.x += mx * cs + mz * sn; p.pos.z += -mx * sn + mz * cs; p.pos.y += my;
        this.archLocal(h, L);
        hit = true;
      };
      const seg = (ax, ay, az, bx, by, bz, rad) => { // a round bar from a to b in the balloon's frame
        const ux = bx - ax, uy = by - ay, uz = bz - az, uu = ux * ux + uy * uy + uz * uz || 1;
        const k = Math.min(1, Math.max(0, ((L.x - ax) * ux + (L.y - ay) * uy + (L.z - az) * uz) / uu));
        const dx = L.x - (ax + ux * k), dy = L.y - (ay + uy * k), dz = L.z - (az + uz * k), d = Math.hypot(dx, dy, dz);
        if (d < rad + r) { const m = d > 1e-3 ? (rad + r - d) / d : 0; push(dx * m, d > 1e-3 ? dy * m : rad + r, dz * m); }
        return d;
      };
      { // the gondola, down to its crush pads
        const dx = L.x, dy = L.y + 1, dz = L.z, ox = gw + r - Math.abs(dx), oy = gh + 1 + r - Math.abs(dy), oz = gd + r - Math.abs(dz);
        if (ox > 0 && oy > 0 && oz > 0) {
          if (ox <= oy && ox <= oz) push(Math.sign(dx || 1) * ox, 0, 0);
          else if (oy <= oz) push(0, Math.sign(dy || 1) * oy, 0);
          else push(0, 0, Math.sign(dz || 1) * oz);
        }
      }
      for (const sx of [-1, 1]) { // the solar wings: thin panels, tilted out and down
        const th = -sx * 0.45, px = L.x - sx * gw, py = L.y - 1.5, u = px * Math.cos(th) + py * Math.sin(th), v = -px * Math.sin(th) + py * Math.cos(th);
        if (sx * u > -r && sx * u < 9.1 + r && Math.abs(L.z) < 3.5 + r && Math.abs(v) < 0.15 + r) {
          const dv = Math.sign(v || 1) * (0.15 + r - Math.abs(v));
          push(-dv * Math.sin(th), dv * Math.cos(th), 0);
        }
      }
      seg(0, -2, -gd, 0, -2, -gd - 6, 0.8); // the boom out behind
      seg(0, -0.4, -gd - 6, 0, 0.9, -gd - 6, 2.6); // its wind gauge and beacon
      seg(gw - 0.4, -gh, -gd + 0.4, gw - 0.4, -gh - 9, -gd + 0.4, 0.5); // the aerial, hanging under
      seg(0, 0.5, gd, 0, 0.5, gd + 3.8, 1.4); // the camera on its boom
      const corners = [[-1, -1], [1, -1], [1, 1], [-1, 1]];
      corners.forEach(([a, b], k) => { const [c, d] = corners[(k + 1) % 4]; seg(a * S, SY, b * S, c * S, SY, d * S, 1.2); });
      seg(0, B.hookY - 1.2, 0, 0, B.chute[0], 0, 1.3); // the hook and the cable
      const cm = (B.chute[0] + B.chute[1]) / 2; // the packed parachute, narrowing up its cone
      seg(0, B.chute[0], 0, 0, cm, 0, B.chute[2] - 0.6);
      seg(0, cm, 0, 0, B.chute[1], 0, 2.3);
      seg(0, B.chute[1], 0, 0, B.env[0], 0, 1); // up to the load ring
      seg(0, B.ringY - 0.5, 0, 0, B.ringY + 0.5, 0, 2.9); // the ring
      // The lines only twang as you brush them (no knock), but a twang costs you the bonus on that pass.
      h.lines.forEach((l, k) => {
        const [ax, ay, az] = l.a, [bx, by, bz] = l.b, ux = bx - ax, uy = by - ay, uz = bz - az, uu = ux * ux + uy * uy + uz * uz;
        const q = Math.min(1, Math.max(0, ((L.x - ax) * ux + (L.y - ay) * uy + (L.z - az) * uz) / uu));
        if (Math.hypot(L.x - ax - ux * q, L.y - ay - uy * q, L.z - az - uz * q) < B.twang + r) {
          if (l.tw < 0.5) { h.twangs++; G.audio?.tone?.(150 + k * 23, 0.6, { type: 'triangle', vol: 0.08, slide: -15 }); }
          l.tw = 1; h.twangT = t;
        }
      });
      if (h.kickT > 0) { // the bounce off the envelope, fading out
        const v = 25 * (h.kickT / 0.5) * dt;
        p.pos.x += (h.kick.x * cs + h.kick.z * sn) * v; p.pos.z += (-h.kick.x * sn + h.kick.z * cs) * v; p.pos.y += h.kick.y * v;
        h.kickT = Math.max(0, h.kickT - dt);
        this.archLocal(h, L);
      }
      { // The envelope is soft: it bounces you off with a boing and a wobble, no harm done.
        const d = Math.hypot(L.x, L.z), ER = this.balloonR(L.y), top = B.env[1] + r - L.y, mid = (B.env[0] + B.env[1]) / 2;
        if (L.y > B.env[0] && L.y < B.env[1] + r && d < ER + r) {
          if (L.y > mid && top < ER + r - d) { p.pos.y += top + 0.5; }
          else { const m = (ER + r + 0.5 - d) / (d || 1), mx = (d > 1e-3 ? L.x : 0) * m, mz = (d > 1e-3 ? L.z : ER + r + 0.5) * (d > 1e-3 ? m : 1); p.pos.x += mx * cs + mz * sn; p.pos.z += -mx * sn + mz * cs; }
          this.archLocal(h, L);
          if (h.boingT <= 0) { // a real bounce: pushed away for half a second
            const kd = Math.hypot(L.x, L.z), up = L.y > mid && top < ER + r - d;
            h.kick.set(up ? 0 : L.x / (kd || 1), up ? 1 : 0, up ? 0 : (kd > 1e-3 ? L.z / kd : 1));
            h.kickT = 0.5;
            h.boingT = 0.6; h.squashT = 1.5; h.boings++;
            G.audio?.tone?.(200, 0.35, { type: 'sine', vol: 0.14, slide: 260 });
            G.fx.emit(p.pos, 14, { colors: ['#ffffff', '#e6e2f6'], speed: 8, life: 0.8, size: 3, gravity: 0, drag: 0.8 });
            if (!this.balloonBoingTip) { this.balloonBoingTip = true; G.ui.notify('Boing! The envelope is soft. It bounces you off.', 'info', 3, 1); }
          }
        }
      }
      // Through the rigging: crossing between the gondola and the spreader, clear of the lines. +30 once.
      const inY = L.y > gh + r && L.y < SY - 0.7 - r, wy = this.balloonW(L.y) - 0.2;
      const acrossZ = h.prevZ !== null && (L.z > 0) !== (h.prevZ > 0) && Math.abs(L.z - h.prevZ) < 40 && Math.abs(L.x) < wy;
      const acrossX = h.prevX !== null && (L.x > 0) !== (h.prevX > 0) && Math.abs(L.x - h.prevX) < 40 && Math.abs(L.z) < wy;
      if (!hit && inY && (acrossZ || acrossX)) {
        h.passes++;
        if (t - h.twangT < 1.2) { if (!h.through) G.fx.popText(p.pos.clone().setY(p.pos.y + 6), 'Twang! Miss the lines for the bonus'); }
        else if (!h.through) {
          h.through = true;
          G.score += B.score;
          G.fx.popText(p.pos.clone().setY(p.pos.y + 6), `+${B.score} Through the rigging!`);
          G.fx.emit(p.pos, 28, { colors: ['#ff7a2a', '#e0b84a', '#ffffff', '#86a6ee'], speed: 12, life: 1.2, size: 2.2, gravity: 0, drag: 0.6 });
          G.audio?.sparkle?.();
        }
      }
      h.prevZ = L.z; h.prevX = L.x;
      // Close past the camera: it snaps you, +10 once.
      if (!h.snapped && L.z > gd && Math.hypot(L.x, L.y - 0.5, L.z - gd - 2.8) < B.snap + r) {
        h.snapped = true; h.flashT = 0.35;
        G.score += B.snapScore;
        G.fx.popText(p.pos.clone().setY(p.pos.y + 9), `+${B.snapScore} Say cheese! The camera snapped you`);
        G.audio?.tone?.(2200, 0.05, { type: 'square', vol: 0.05 }); G.audio?.tone?.(1400, 0.06, { type: 'square', vol: 0.04, delay: 0.06 });
      }
      if (hit && h.bumpT <= 0) {
        h.bumpT = B.bumpEvery;
        p.damage(B.dmg);
        G.fx.emit(p.pos, 18, { colors: ['#e0b84a', '#f4f4f0', '#ffffff'], speed: 18, life: 0.8, size: 4 });
        if (!this.balloonBumpTip) { this.balloonBumpTip = true; G.ui.notify('The gondola and its frame are solid! Fly through the rigging instead.', 'warn', 4, 1); }
      }
    }
    if (dist < 1800) this.poseBalloon(t);
  }

  // Gas Giant: the sky jellyfish.
  get jellyInfo() { return this.jelly; }

  dropJelly() {
    if (!this.jelly) return;
    this.G.scene.remove(this.jelly.group);
    for (const geo of new Set(this.jelly.geos)) geo.dispose();
    this.jelly.tents.dispose(); this.jelly.beads.dispose(); this.jelly.frills.dispose(); // their instance buffers
    this.jelly = null;
  }

  // Ahead of you, its bell a little above you so you meet it under the bell, among the tentacles.
  placeJelly() {
    const G = this.G, p = G.player, f = p.forward.clone().setY(0), J = JELLY;
    if (f.lengthSq() < 1e-6) f.set(0, 0, -1);
    f.normalize();
    for (let tries = 0; tries < 24; tries++) {
      const dd = rand(J.near, J.far), s = rand(-0.3, 0.3) * dd, x = p.pos.x + f.x * dd - f.z * s, z = p.pos.z + f.z * dd + f.x * s;
      const y = p.pos.y + 22 + rand(-6, 6);
      if (G.terrain.surfaceHeight(x, z) > y - J.tentL - 20) continue;
      return this.buildJelly(x, y, z, Math.atan2(p.pos.x - x, p.pos.z - z));
    }
    return null;
  }

  // The bell's beat at time u into it: how far it has swum up, and how squeezed it is (0 relaxed, 1 fully squeezed).
  jellyBeat(u) {
    const J = JELLY, k = (u % J.pulse) / J.pulse, sm = (v) => v * v * (3 - 2 * v);
    const squeeze = k < 0.25 ? sm(k / 0.25) : 1 - sm(Math.min(1, (k - 0.25) / 0.45));
    const lift = k < 0.3 ? sm(k / 0.3) : 1 - sm((k - 0.3) / 0.7);
    return { squeeze, lift: lift * J.swim, sx: 1 - 0.16 * squeeze, sy: 1 + 0.12 * squeeze };
  }

  // Where joint k of tentacle i is (k = 0 at the rim), in the jelly's frame, at wave time w.
  jellyJoint(h, i, k, out) {
    const J = JELLY, a = (i / J.tent) * Math.PI * 2 + 0.13, A = J.wave * Math.pow(k / J.tentN, 1.4), rr = J.tentR * h.sx;
    return out.set(Math.cos(a) * rr + A * Math.sin(h.wt * 0.9 + i * 1.7 - k * 0.35), -2 - k * J.tentL / J.tentN - (k / J.tentN) * h.lift * 0.5, Math.sin(a) * rr + A * Math.cos(h.wt * 0.7 + i * 2.3 - k * 0.3)); // the tips trail the swim
  }

  // Where joint k of arm i is.
  jellyArmJoint(h, i, k, out) {
    const J = JELLY, a = (i / J.arms) * Math.PI * 2 + Math.PI / 4, A = 3 * Math.pow(k / J.armN, 1.2);
    return out.set(Math.cos(a) * 3 + A * Math.sin(h.wt * 1.1 + i * 2 - k * 0.5), -4 - k * J.armL / J.armN, Math.sin(a) * 3 + A * Math.cos(h.wt * 0.8 + i * 1.3 - k * 0.45));
  }

  // Where baby k bobs, circling its mother.
  jellyBaby(h, k, out) {
    const J = JELLY, a = h.wt * 0.12 + (k / J.babies) * Math.PI * 2;
    const rr = J.R + 30 + 6 * Math.sin(h.wt * 0.3 + k) + (h.babies?.[k]?.drift || 0); // a booped one drifts off
    return out.set(Math.cos(a) * rr, -8 + 8 * Math.sin(h.wt * 0.5 + k * 2), Math.sin(a) * rr);
  }

  buildJelly(x, y, z, yaw) {
    const M = (this.jellyMats ||= {
      bell: new THREE.MeshLambertMaterial({ color: '#ffb88a', emissive: '#ff6a3a', emissiveIntensity: 0.35, transparent: true, opacity: 0.5, side: THREE.DoubleSide, depthWrite: false, flatShading: true }),
      core: new THREE.MeshBasicMaterial({ color: '#ffd9a0', transparent: true, opacity: 0.22, blending: THREE.AdditiveBlending, depthWrite: false }),
      canal: new THREE.MeshBasicMaterial({ color: '#ff8ac0', transparent: true, opacity: 0.8, depthWrite: false }),
      sub: new THREE.MeshLambertMaterial({ color: '#ffa0b8', emissive: '#c04a70', emissiveIntensity: 0.3, transparent: true, opacity: 0.35, side: THREE.DoubleSide, depthWrite: false }),
      rim: new THREE.MeshBasicMaterial({ color: '#ffe0a0', transparent: true, opacity: 0.5, blending: THREE.AdditiveBlending, depthWrite: false }),
      tent: new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.85, depthWrite: false }),
      bead: new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.7, blending: THREE.AdditiveBlending, depthWrite: false }),
      frill: new THREE.MeshLambertMaterial({ color: '#ff9ad0', emissive: '#a02a60', emissiveIntensity: 0.5, transparent: true, opacity: 0.8, side: THREE.DoubleSide, depthWrite: false }),
    });
    const J = JELLY, g = new THREE.Group(), geos = [];
    const mesh = (geo, mat, parent) => { geos.push(geo); const o = new THREE.Mesh(geo, mat); parent.add(o); return o; };
    // The bell: a glassy dome with a flared rim, a glowing core, pink canals running down it and a ring of light round
    // the rim. Built at the origin and merged there, then placed; it squeezes as it beats.
    const bellProf = (s) => {
      const pts = [new THREE.Vector2(J.R * 1.06 * s, -2.5 * s), new THREE.Vector2(J.R * 1.02 * s, -0.8 * s)];
      for (let i = 0; i <= 16; i++) { const v = i / 16; pts.push(new THREE.Vector2(Math.max(0.01, J.R * Math.sqrt(1 - v * v) * s), J.H * v * s)); }
      return pts;
    };
    const bell = new THREE.Group();
    mesh(new THREE.LatheGeometry(bellProf(1), 32), M.bell, bell);
    mesh(new THREE.LatheGeometry(bellProf(0.6), 20), M.core, bell).position.y = 3;
    for (let k = 0; k < 8; k++) { // the radial canals
      const a = (k / 8) * Math.PI * 2, pts = [];
      for (let i = 0; i <= 12; i++) { const v = i / 12, rr = J.R * Math.sqrt(1 - v * v) * 0.98; pts.push(new THREE.Vector3(Math.cos(a) * rr, J.H * v * 0.98, Math.sin(a) * rr)); }
      mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 24, 0.45, 4), M.canal, bell);
    }
    const rim = mesh(new THREE.TorusGeometry(J.R * 1.04, 0.9, 6, 48), M.rim, bell);
    rim.rotation.x = Math.PI / 2; rim.position.y = -1.6;
    // Its underside: a soft pink skin closing the bell, and the short stalk in the middle the arms hang from.
    const sub = mesh(new THREE.CircleGeometry(J.R * 1.02, 32), M.sub, bell);
    sub.rotation.x = -Math.PI / 2; sub.position.y = -1.5;
    mesh(new THREE.CylinderGeometry(2.2, 4.5, 4, 10, 1, true), M.sub, bell).position.y = -3.5;
    this.mergeStatic(bell, [], geos);
    g.add(bell);
    // The tentacles and arms: instanced segments, posed every frame; light runs down them after each beat.
    const segGeo = new THREE.CylinderGeometry(1, 1, 1, 6), beadGeo = new THREE.SphereGeometry(1, 6, 4), frillGeo = new THREE.BoxGeometry(1, 1, 1);
    geos.push(segGeo, beadGeo, frillGeo);
    const tents = new THREE.InstancedMesh(segGeo, M.tent, J.tent * J.tentN), beads = new THREE.InstancedMesh(beadGeo, M.bead, J.tent * J.tentN);
    const frills = new THREE.InstancedMesh(frillGeo, M.frill, J.arms * J.armN);
    for (const im of [tents, beads, frills]) { im.frustumCulled = false; im.instanceMatrix.setUsage(THREE.DynamicDrawUsage); g.add(im); }
    for (let i = 0; i < J.tent * J.tentN; i++) { tents.setColorAt(i, _col.set('#ff9a5a')); beads.setColorAt(i, _col); }
    // The babies: little bells with short tentacles, sharing the big bell's shape.
    const babies = [];
    for (let k = 0; k < J.babies; k++) {
      const b = new THREE.Group(), body = new THREE.Group();
      b.add(body);
      const bg = new THREE.LatheGeometry(bellProf(0.13), 16), o = new THREE.Mesh(bg, M.bell); geos.push(bg); body.add(o);
      const c = new THREE.Mesh(new THREE.SphereGeometry(2.2, 10, 6, 0, Math.PI * 2, 0, Math.PI / 2), M.core); geos.push(c.geometry); body.add(c);
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2, tg = new THREE.CylinderGeometry(0.15, 0.06, 7, 4), tt = new THREE.Mesh(tg, M.canal);
        geos.push(tg);
        tt.position.set(Math.cos(a) * 4, -3.8, Math.sin(a) * 4);
        body.add(tt);
      }
      this.mergeStatic(body, [], geos);
      g.add(b);
      babies.push({ group: b, body, booped: false, spinT: 0, drift: 0, phase: k * 1.3 });
    }
    g.position.set(x, y, z);
    g.rotation.y = yaw;
    this.G.scene.add(g);
    this.jelly = { group: g, geos, bell, tents, beads, frills, babies, pos: g.position, yaw, baseY: y, wt: 0, pt: rand(0, J.pulse),
      sx: 1, sy: 1, lift: 0, glow: 0, inside: false, stungIn: false, stungAt: -9, through: false, boings: 0, stings: 0, boops: 0,
      kick: new THREE.Vector3(), kickT: 0, stingT: 0, boingT: 0, wobT: 0, seen: false };
    this.poseJelly(0);
    return this.jelly;
  }

  poseJelly(t) {
    const h = this.jelly, J = JELLY, m4 = _m4, q = _qb, sc = _q;
    const beat = this.jellyBeat(h.pt), wob = h.wobT > 0 ? Math.sin((1.2 - h.wobT) * Math.PI * 2 * 1.4) * 0.04 * (h.wobT / 1.2) : 0;
    h.bell.scale.set(h.sx + wob, h.sy - wob, h.sx + wob);
    this.jellyMats.rim.opacity = 0.3 + 0.3 * beat.squeeze + 0.1 * h.glow;
    this.jellyMats.bell.emissiveIntensity = 0.25 + 0.15 * beat.squeeze + 0.15 * h.glow; // it brightens as you come close
    const wave = (h.pt % J.pulse) / J.pulse * 1.6; // how far down the light has run since the beat
    // Tentacles: each segment from joint k to k+1, tapering; a bead of light at each joint.
    let n = 0;
    for (let i = 0; i < J.tent; i++) {
      this.jellyJoint(h, i, 0, _a);
      for (let k = 0; k < J.tentN; k++, n++) {
        this.jellyJoint(h, i, k + 1, _b);
        const d = _dir.subVectors(_b, _a), len = d.length(), w = J.tentW * (1 - 0.7 * k / J.tentN);
        q.setFromUnitVectors(_Y, d.multiplyScalar(1 / (len || 1)));
        m4.compose(_pos.addVectors(_a, _b).multiplyScalar(0.5), q, sc.set(w, len, w));
        h.tents.setMatrixAt(n, m4);
        m4.compose(_a, q, sc.setScalar(w * 1.3));
        h.beads.setMatrixAt(n, m4);
        const u = k / J.tentN, lit = Math.max(0, 1 - Math.abs(u - wave) * 6);
        _col.setRGB(1, 0.6 - 0.35 * u, 0.35 + 0.5 * u).lerp(_white, lit * 0.6);
        h.tents.setColorAt(n, _col); h.beads.setColorAt(n, _col);
        _a.copy(_b);
      }
    }
    for (const im of [h.tents, h.beads]) { im.instanceMatrix.needsUpdate = true; im.instanceColor.needsUpdate = true; }
    // Arms: frilly ribbons, twisting as they wave.
    n = 0;
    for (let i = 0; i < J.arms; i++) {
      this.jellyArmJoint(h, i, 0, _a);
      for (let k = 0; k < J.armN; k++, n++) {
        this.jellyArmJoint(h, i, k + 1, _b);
        const d = _dir.subVectors(_b, _a), len = d.length();
        q.setFromUnitVectors(_Y, d.multiplyScalar(1 / (len || 1)));
        _qa.setFromAxisAngle(_Y, i + k * 0.9 + Math.sin(h.wt * 1.3 + k) * 0.4);
        q.multiply(_qa);
        m4.compose(_pos.addVectors(_a, _b).multiplyScalar(0.5), q, sc.set(4.2 - k * 0.35, len * 1.05, 0.35));
        h.frills.setMatrixAt(n, m4);
        _a.copy(_b);
      }
    }
    h.frills.instanceMatrix.needsUpdate = true;
    // Babies: bobbing round, beating fast; a booped one spins.
    h.babies.forEach((b, k) => {
      this.jellyBaby(h, k, b.group.position);
      const bb = this.jellyBeat(h.pt * 1.7 + b.phase);
      b.body.scale.set(bb.sx, bb.sy, bb.sx);
      b.body.rotation.y = b.spinT > 0 ? (1.5 - b.spinT) * Math.PI * 4 : 0;
    });
  }

  updateJelly(dt) {
    const G = this.G, p = G.player, J = JELLY;
    if (this.jelly && Math.hypot(this.jelly.pos.x - p.pos.x, this.jelly.pos.z - p.pos.z) > J.drop) this.dropJelly();
    if (!this.jelly && !G.terrain.stale && (this.jellyT -= dt) <= 0) { this.jellyT = 0.5; this.placeJelly(); }
    const h = this.jelly;
    if (!h) return;
    const t = G.time;
    h.wt += dt; h.pt += dt;
    const beat = this.jellyBeat(h.pt);
    h.sx = beat.sx; h.sy = beat.sy; h.lift = beat.lift;
    h.pos.y = h.baseY + beat.lift;
    const wind = G.sky?.clouds?.wind; // it drifts with the haze
    if (wind) { h.pos.x += wind.x * 0.6 * dt; h.pos.z += wind.z * 0.6 * dt; }
    h.stingT = Math.max(0, h.stingT - dt);
    h.boingT = Math.max(0, h.boingT - dt);
    h.wobT = Math.max(0, h.wobT - dt);
    for (const b of h.babies) { b.spinT = Math.max(0, b.spinT - dt); if (b.booped) b.drift = Math.min(15, b.drift + dt * 10); }
    const dist = Math.hypot(h.pos.x - p.pos.x, h.pos.z - p.pos.z), cs = Math.cos(h.yaw), sn = Math.sin(h.yaw);
    h.glow += ((dist < 160 ? 1 : 0) - h.glow) * Math.min(1, dt * 1.5);
    if (!h.seen && dist < 380) {
      h.seen = true;
      if (!this.jellyTip) { this.jellyTip = true; G.ui.notify('A sky jellyfish! Slip in under its bell, between the tentacles, and out the other side.', 'info', 4, 1); }
    }
    if (!p.dead) {
      const L = this.archLocal(h, _local), r = 2.5 * (p.sizeScale || 1), rho = Math.hypot(L.x, L.z);
      const move = (mx, my, mz) => { p.pos.x += mx * cs + mz * sn; p.pos.z += -mx * sn + mz * cs; p.pos.y += my; this.archLocal(h, L); };
      if (h.kickT > 0) { // the bounce off the bell, fading out
        const v = 25 * (h.kickT / 0.5) * dt;
        move(h.kick.x * v, h.kick.y * v, h.kick.z * v);
        h.kickT = Math.max(0, h.kickT - dt);
      }
      // The bell is soft: a boing, a wobble and a bounce, no harm done.
      {
        const top = J.H * h.sy, Rr = J.R * h.sx, v = L.y / top, rr = Math.hypot(L.x, L.z);
        const bellR = v >= 1 ? 0 : Rr * Math.sqrt(1 - Math.max(0, v) * Math.max(0, v));
        if (L.y > -2.5 && L.y < top + r && rr < bellR + r) {
          const upPen = top + r - L.y, sidePen = bellR + r - rr, up = L.y > 0 && upPen < sidePen;
          if (up) move(0, upPen + 0.5, 0);
          else if (rr > 1e-3 && L.y >= 0) move(L.x / rr * (sidePen + 0.5), 0, L.z / rr * (sidePen + 0.5));
          else move(0, -(L.y + 2.5 + r + 0.5), 0); // from below, into the hollow: bounced back down
          if (h.boingT <= 0) {
            const rn = Math.hypot(L.x, L.z) || 1, below = L.y < 0;
            h.kick.set(up || below ? 0 : L.x / rn, up ? 1 : below ? -1 : 0, up || below ? 0 : L.z / rn);
            h.kickT = 0.5; h.boingT = 0.6; h.wobT = 1.2; h.boings++;
            G.audio?.tone?.(170, 0.4, { type: 'sine', vol: 0.14, slide: 200 });
            G.fx.emit(p.pos, 14, { colors: ['#ffd9a0', '#ff9ad0', '#ffffff'], speed: 8, life: 0.8, size: 3, gravity: 0, drag: 0.8 });
            if (!this.jellyBoingTip) { this.jellyBoingTip = true; G.ui.notify('Boing! The bell is soft. It bounces you off.', 'info', 3, 1); }
          }
        }
      }
      // Tentacles and arms sting a little (no push: they're soft).
      let stung = false;
      if (rho < J.tentR + 12 && L.y < 2 && L.y > -J.tentL - 8) {
        const near = (ax, ay, az, bx, by, bz, rad) => {
          const ux = bx - ax, uy = by - ay, uz = bz - az, uu = ux * ux + uy * uy + uz * uz || 1;
          const k = Math.min(1, Math.max(0, ((L.x - ax) * ux + (L.y - ay) * uy + (L.z - az) * uz) / uu));
          return Math.hypot(L.x - ax - ux * k, L.y - ay - uy * k, L.z - az - uz * k) < rad + r - J.brush;
        };
        for (let i = 0; i < J.tent && !stung; i++) {
          this.jellyJoint(h, i, 0, _a);
          for (let k = 0; k < J.tentN && !stung; k++) {
            this.jellyJoint(h, i, k + 1, _b);
            if (near(_a.x, _a.y, _a.z, _b.x, _b.y, _b.z, J.tentW * (1 - 0.7 * k / J.tentN))) stung = true;
            _a.copy(_b);
          }
        }
        for (let i = 0; i < J.arms && !stung; i++) {
          this.jellyArmJoint(h, i, 0, _a);
          for (let k = 0; k < J.armN && !stung; k++) {
            this.jellyArmJoint(h, i, k + 1, _b);
            if (near(_a.x, _a.y, _a.z, _b.x, _b.y, _b.z, 1.4)) stung = true;
            _a.copy(_b);
          }
        }
      }
      if (stung) {
        h.stungAt = h.wt;
        if (h.inside) h.stungIn = true;
        if (h.stingT <= 0) {
          h.stingT = J.stingEvery; h.stings++;
          p.damage(J.sting);
          G.fx.emit(p.pos, 16, { colors: ['#ff8ac0', '#ffe0a0', '#ffffff'], speed: 14, life: 0.6, size: 2, gravity: 0, drag: 0.8 });
          G.audio?.tone?.(520, 0.18, { type: 'sawtooth', vol: 0.05, slide: -300 });
          if (!this.jellyStingTip) { this.jellyStingTip = true; G.ui.notify('Ouch! The tentacles sting a little. Slip between them.', 'warn', 4, 1); }
        }
      }
      // Under the bell, inside the ring of tentacles, and out again with no sting: +30 once.
      const under = rho < J.tentR * 0.8 && L.y < -3 && L.y > -J.tentL * 0.8;
      if (under && !h.inside) { h.inside = true; h.stungIn = h.wt - h.stungAt < 2; } // a sting on the way in counts too
      else if (h.inside && (rho > J.tentR + 4 || L.y > 2 || L.y < -J.tentL - 4)) {
        h.inside = false;
        if (!h.stungIn && !h.through && rho > J.tentR + 4) {
          h.through = true;
          G.score += J.score;
          G.fx.popText(p.pos.clone().setY(p.pos.y + 6), `+${J.score} Through the jelly!`);
          G.fx.emit(p.pos, 28, { colors: ['#ffd9a0', '#ff9ad0', '#ff8ac0', '#ffffff'], speed: 12, life: 1.2, size: 2.2, gravity: 0, drag: 0.6 });
          G.audio?.sparkle?.();
        }
      }
      // Boop a baby: +5 each, once, and it spins away happily.
      h.babies.forEach((b, k) => {
        if (b.booped) return;
        this.jellyBaby(h, k, _b);
        if (Math.hypot(L.x - _b.x, L.y - _b.y, L.z - _b.z) < J.babyR + r) {
          b.booped = true; b.spinT = 1.5; h.boops++;
          G.score += J.boop;
          G.fx.popText(p.pos.clone().setY(p.pos.y + 6), `+${J.boop} Boop!`);
          G.audio?.tone?.(880, 0.15, { type: 'sine', vol: 0.1, slide: 440 });
        }
      });
    }
    if (dist < 1800) this.poseJelly(t);
  }

  // Sunken Reef: the shipwreck.
  get wreckInfo() { return this.wreck; }

  dropWreck() {
    if (!this.wreck) return;
    this.G.scene.remove(this.wreck.group);
    for (const geo of new Set(this.wreck.geos)) geo.dispose();
    for (const im of [this.wreck.fishes, this.wreck.weeds, this.wreck.octo.beads, this.wreck.octo.suckers]) im.dispose(); // their instance buffers
    this.wreck = null;
  }

  // Its two halves' hull stations, from the bow tip to the stern: where (z), how wide (w, of W), how deep the keel
  // goes (k) and how far the rail rises above H (s, the sheer at bow and stern).
  wreckHalves() {
    const g2 = WRECK.gap / 2, bz = -g2 - WRECK.bowL, sz = g2 + WRECK.sternL;
    return [
      { z0: bz, z1: -g2, broken: 'last', st: [[bz, 0.08, 7, 3.5], [bz + 2, 0.35, 3, 3], [bz + 6, 0.62, -2, 2], [bz + 12, 0.85, -6, 1], [bz + 20, 0.97, -8, 0.5], [-g2 - 12, 1, -8, 0], [-g2, 1, -8, 0]] },
      { z0: g2, z1: sz, broken: 'first', st: [[g2, 1, -8, 0], [g2 + 14, 1, -8, 0], [g2 + 28, 0.95, -8, 0.5], [g2 + 36, 0.86, -6, 1.5], [sz, 0.78, -4, 2]] },
    ];
  }

  // A half's station at z (lerped), and the hull's half width at height y there.
  wreckSt(half, z) {
    const st = half.st;
    if (z <= st[0][0]) return { w: st[0][1], k: st[0][2], s: st[0][3] };
    for (let i = 1; i < st.length; i++) {
      if (z <= st[i][0]) { const a = st[i - 1], b = st[i], u = (z - a[0]) / (b[0] - a[0]); return { w: a[1] + (b[1] - a[1]) * u, k: a[2] + (b[2] - a[2]) * u, s: a[3] + (b[3] - a[3]) * u }; }
    }
    const l = st[st.length - 1];
    return { w: l[1], k: l[2], s: l[3] };
  }

  wreckHalfW(s, y) {
    const H = WRECK.H, py = (y - s.k) / (H + s.s - s.k);
    if (py <= 0) return 0;
    if (py >= 1) return WRECK.W * s.w;
    for (let i = WRECK_PROF.length - 1; i > 0; i--) {
      const a = WRECK_PROF[i], b = WRECK_PROF[i - 1];
      if (py <= b[1]) return WRECK.W * s.w * (a[0] + (b[0] - a[0]) * (py - a[1]) / (b[1] - a[1]));
    }
    return WRECK.W * s.w;
  }

  // A hull half, lofted through its stations: planked outside (each strake its own tone, weed low down), dark inside,
  // a rail along the top; capped at the stern and the bow, open at the break.
  wreckLoft(half) {
    const W = WRECK.W, H = WRECK.H, T = 0.8, pos = [], col = [];
    const prof = [...WRECK_PROF.map(([x, y]) => [-x, y]), ...WRECK_PROF.slice(0, -1).reverse()];
    const P = (st, j, inner) => { const [px, py] = prof[j], top = H + st[3], k = st[2] + (inner ? T : 0); return [px * Math.max(0, W * st[1] - (inner ? T : 0)), k + (top - k) * py, st[0]]; };
    const quad = (a, b, c, d, hex) => { _col.set(hex); for (const v of [a, b, c, a, c, d]) { pos.push(...v); col.push(_col.r, _col.g, _col.b); } };
    const tones = ['#6e4629', '#5a391f', '#664024', '#523319'], st = half.st, n = prof.length;
    for (let i = 0; i + 1 < st.length; i++) {
      for (let j = 0; j + 1 < n; j++) {
        const row = Math.min(j, n - 2 - j);
        let hex = row === 0 ? '#8a5c36' : row >= 5 ? '#4a4732' : tones[row % 4];
        if (Math.random() < 0.14) hex = row >= 4 ? '#3f5a44' : '#5e5a3a'; // weed and silt patches
        quad(P(st[i], j), P(st[i + 1], j), P(st[i + 1], j + 1), P(st[i], j + 1), hex);
        quad(P(st[i], j, 1), P(st[i + 1], j, 1), P(st[i + 1], j + 1, 1), P(st[i], j + 1, 1), j % 2 ? '#38230f' : '#2f1d0c');
      }
      for (const j of [0, n - 1]) quad(P(st[i], j), P(st[i + 1], j), P(st[i + 1], j, 1), P(st[i], j, 1), '#9a6a40'); // the rail
    }
    for (const c of half.broken === 'last' ? [0] : [st.length - 1]) { // the transom, and the bow's stem
      const s = st[c], mid = [0, (s[2] + H + s[3]) / 2, s[0]];
      for (let j = 0; j + 1 < n; j++) quad(mid, P(s, j), P(s, j + 1), P(s, j + 1), '#5c3b22');
      quad(P(s, 0), P(s, n - 1), mid, mid, '#5c3b22');
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    geo.computeVertexNormals();
    return geo;
  }

  // Ahead of you on the seabed, broadside on, so you look straight into the gap. Everything about it is in its own
  // units, WRECK.scale times smaller than it shows.
  placeWreck() {
    const G = this.G, p = G.player, f = p.forward.clone().setY(0), R = WRECK, S = R.scale, sea = G.world.seaLevel;
    if (f.lengthSq() < 1e-6) f.set(0, 0, -1);
    f.normalize();
    const halves = this.wreckHalves();
    for (let tries = 0; tries < 24; tries++) {
      const d = rand(R.near, R.far), s = rand(-0.3, 0.3) * d, x = p.pos.x + f.x * d - f.z * s, z = p.pos.z + f.z * d + f.x * s;
      const yaw = Math.atan2(p.pos.x - x, p.pos.z - z) + Math.PI / 2, cs = Math.cos(yaw), sn = Math.sin(yaw);
      const ground = (lx, lz) => G.terrain.surfaceHeight(x + (lx * cs + lz * sn) * S, z + (-lx * sn + lz * cs) * S);
      const hs = [];
      for (const hf of halves) for (const lz of [hf.z0 + 4, (hf.z0 + hf.z1) / 2, hf.z1 - 2]) for (const lx of [-R.W, 0, R.W]) hs.push(ground(lx, lz));
      const gc = ground(0, 0), lo = Math.min(...hs, gc), hi = Math.max(...hs, gc);
      if (hi - lo > R.slope) continue;
      const y = hi - 4;
      if (y + (R.H + R.mast + 6) * S > sea - 8) continue; // the masthead stays under the surface
      return this.buildWreck(x, y, z, yaw, (lx, lz) => (ground(lx, lz) - y) / S);
    }
    return null;
  }

  buildWreck(x, y, z, yaw, ground) {
    const M = (this.wreckMats ||= {
      hull: new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide, flatShading: true }),
      wood: new THREE.MeshLambertMaterial({ color: '#6b4428', flatShading: true }),
      dark: new THREE.MeshLambertMaterial({ color: '#2e1d10', flatShading: true }),
      deck: new THREE.MeshLambertMaterial({ color: '#8a6a44', flatShading: true }),
      iron: new THREE.MeshLambertMaterial({ color: '#3a3d44', flatShading: true }),
      sand: new THREE.MeshLambertMaterial({ color: '#cdb98e', flatShading: true }),
      coral: new THREE.MeshLambertMaterial({ color: '#ff7a8a', emissive: '#5a1020', emissiveIntensity: 0.25, flatShading: true }),
      coral2: new THREE.MeshLambertMaterial({ color: '#ffb04d', emissive: '#5a3010', emissiveIntensity: 0.2, flatShading: true }),
      shell: new THREE.MeshLambertMaterial({ color: '#d8d0b8', flatShading: true }),
      sail: new THREE.MeshLambertMaterial({ color: '#d9ceac', transparent: true, opacity: 0.88, side: THREE.DoubleSide, flatShading: true }),
      glow: new THREE.MeshBasicMaterial({ color: '#ffb44d', transparent: true, opacity: 0.8 }),
      halo: new THREE.MeshBasicMaterial({ color: '#ffc870', transparent: true, opacity: 0.09, blending: THREE.AdditiveBlending, depthWrite: false }),
      gold: new THREE.MeshLambertMaterial({ color: '#ffcc33', emissive: '#a06a00', emissiveIntensity: 0.6, flatShading: true }),
      bubble: new THREE.MeshBasicMaterial({ color: '#dff6ff', transparent: true, opacity: 0.28, depthWrite: false }),
      fish: new THREE.MeshLambertMaterial({ color: '#ffffff', flatShading: true }),
      weed: new THREE.MeshLambertMaterial({ color: '#ffffff', side: THREE.DoubleSide }),
      rope: new THREE.MeshLambertMaterial({ color: '#3b2a18', flatShading: true }),
      octo: new THREE.MeshLambertMaterial({ vertexColors: true, emissive: '#3a0c08', emissiveIntensity: 0.35 }),
      arm: new THREE.MeshLambertMaterial({ color: '#ffffff', emissive: '#3a0c08', emissiveIntensity: 0.35 }),
      sucker: new THREE.MeshLambertMaterial({ color: '#f3cdb2', emissive: '#40201a', emissiveIntensity: 0.3 }),
      eye: new THREE.MeshLambertMaterial({ color: '#f2c24a', emissive: '#6a4300', emissiveIntensity: 0.45 }),
      pupil: new THREE.MeshBasicMaterial({ color: '#140808' }),
      ray: new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.13, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, fog: false }), // faded by hand: fog would add its colour
    });
    const R = WRECK, W = R.W, H = R.H, g2 = R.gap / 2, g = new THREE.Group(), geos = [], keep = [];
    const mesh = (geo, mat, parent = g) => { geos.push(geo); const o = new THREE.Mesh(geo, mat); parent.add(o); return o; };
    const box = (w, h, d, mat, px, py, pz, ry = 0, rx = 0, rz = 0) => { const o = mesh(new THREE.BoxGeometry(w, h, d), mat); o.position.set(px, py, pz); o.rotation.set(rx, ry, rz); return o; };
    const cyl = (r0, r1, h, mat, px, py, pz, rx = 0, rz = 0, seg = 8) => { const o = mesh(new THREE.CylinderGeometry(r0, r1, h, seg), mat); o.position.set(px, py, pz); o.rotation.set(rx, 0, rz); return o; };
    const halves = this.wreckHalves();
    // The sand drifted against each half (an ellipsoid round its keel): how high it piles at (lx, lz), or the seabed.
    const sandTop = (lx, lz) => {
      let top = ground(lx, lz);
      for (const hf of halves) {
        const u = lx / (W * 1.5), v = (lz - (hf.z0 + hf.z1) / 2) / ((hf.z1 - hf.z0) * 0.62), d = 1 - u * u - v * v;
        if (d > 0) top = Math.max(top, -7 + 10 * Math.sqrt(d));
      }
      return top;
    };
    for (const hf of halves) {
      const hull = mesh(this.wreckLoft(hf), M.hull);
      keep.push(hull); // its strake colours are vertex colours, which a merge would drop
      // Half buried: a long drift of sand along each side and a mound under the keel.
      const mid = (hf.z0 + hf.z1) / 2, len = hf.z1 - hf.z0;
      mesh(new THREE.SphereGeometry(1, 16, 8), M.sand).scale.set(W * 1.5, 10, len * 0.62);
      g.children.at(-1).position.set(0, -7, mid);
      // The deck, its planks running out ragged at the break; a hatch and a capstan.
      const dz0 = hf.broken === 'last' ? hf.z0 + 19 : hf.z0, dz1 = hf.broken === 'last' ? hf.z1 : hf.z1 - 12; // clear of the narrowing bow; the cabin covers the stern
      box(W * 1.9, 0.6, dz1 - dz0 - 4, M.deck, 0, H - 1.6, (dz0 + dz1) / 2 + (hf.broken === 'last' ? -2 : 2));
      const bz = hf.broken === 'last' ? hf.z1 : hf.z0, dir = hf.broken === 'last' ? 1 : -1;
      for (let k = 0; k < 7; k++) { const lx = -W * 0.85 + k * W * 0.28, l = 2 + ((k * 37) % 5) * 1.3; box(W * 0.24, 0.5, l, M.deck, lx, H - 1.3 + (k % 2) * 0.2, bz - dir * (2 + l / 2) + dir * l * 0.6, 0, (k % 3 - 1) * 0.08); }
      box(5, 0.8, 4, M.dark, 0, H - 1.1, mid + dir * -4);
      // Ribs bared at the break, ragged, reaching out of the planking.
      for (let k = 0; k < 4; k++) {
        const s = this.wreckSt(hf, bz - dir * k * 1.0), top = 0.55 + ((k * 3) % 4) * 0.13, pts = [];
        for (let side = -1; side <= 1; side += 2) for (const [px, py] of (side < 0 ? WRECK_PROF : WRECK_PROF.slice(0, -1).reverse())) if (py <= top) pts.push(new THREE.Vector3(side * px * (W * s.w - 0.4), s.k + 0.6 + (H + s.s - s.k) * py, bz + dir * (0.6 + k * 1.0)));
        if (pts.length > 2) mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 20, 0.45, 5), M.wood);
      }
      // Gun ports down each side, two cannon still poking out; barnacles and coral on the planks.
      for (let lz = hf.z0 + 8; lz < hf.z1 - 4; lz += 8) for (const sx of [-1, 1]) {
        const s = this.wreckSt(hf, lz), hw = this.wreckHalfW(s, H * 0.6);
        box(0.4, 2.2, 2.6, M.dark, sx * (hw + 0.05), H * 0.6, lz);
        if ((Math.round(lz) + sx) % 3 === 0) cyl(0.55, 0.7, 3.4, M.iron, sx * (hw + 1.2), H * 0.6, lz, 0, -sx * (Math.PI / 2 - 0.25)); // muzzle out
      }
      for (let k = 0; k < 9; k++) {
        const lz = hf.z0 + 5 + ((k * 53) % 100) / 100 * (len - 10), sx = k % 2 ? 1 : -1, s = this.wreckSt(hf, lz), py = 0.15 + ((k * 31) % 50) / 100;
        const hy = s.k + (H + s.s - s.k) * py, hw = this.wreckHalfW(s, hy);
        const o = mesh(new THREE.IcosahedronGeometry(1.2 + (k % 3) * 0.5, 0), k % 3 === 0 ? M.coral2 : k % 3 === 1 ? M.coral : M.shell);
        o.position.set(sx * hw, hy, lz); o.scale.set(0.7, 1, 1);
      }
    }
    // The stern cabin: a raised deckhouse, lamplight in its windows.
    const sz = g2 + R.sternL, cab = { z0: sz - 13, z1: sz - 0.5, w: W * 0.8, y0: H - 1.5, y1: H + 7.5 };
    box(cab.w * 2, cab.y1 - cab.y0, cab.z1 - cab.z0, M.wood, 0, (cab.y0 + cab.y1) / 2, (cab.z0 + cab.z1) / 2);
    box(cab.w * 2 + 1.2, 0.7, cab.z1 - cab.z0 + 1.2, M.deck, 0, cab.y1 + 0.3, (cab.z0 + cab.z1) / 2);
    const lamps = new THREE.Group();
    for (const lx of [-5.5, 0, 5.5]) { const o = new THREE.Mesh(new THREE.PlaneGeometry(2.6, 2.4), M.glow); geos.push(o.geometry); o.position.set(lx, H + 3, cab.z1 + 0.06); lamps.add(o); }
    for (const sx of [-1, 1]) for (const lz of [cab.z0 + 3.5, cab.z0 + 8.5]) { const o = new THREE.Mesh(new THREE.PlaneGeometry(2.2, 2), M.glow); geos.push(o.geometry); o.position.set(sx * (cab.w + 0.06), H + 3, lz); o.rotation.y = sx * Math.PI / 2; lamps.add(o); }
    const halo = new THREE.Mesh(new THREE.SphereGeometry(9, 12, 8), M.halo); geos.push(halo.geometry); halo.position.set(0, H + 3, cab.z1 + 2); lamps.add(halo);
    g.add(lamps); keep.push(lamps);
    // The masts: the mainmast leans but stands, crow's nest and yards still on it; the foremast snapped off, its top
    // lying in the sand by the bow; the bowsprit juts up out over it.
    const mz = g2 + 22, tl = R.tilt, mtop = (h) => new THREE.Vector3(Math.sin(tl) * h, H - 1.5 + Math.cos(tl) * h, mz);
    const mast = cyl(0.9, 1.3, R.mast, M.wood, mtop(R.mast / 2).x, mtop(R.mast / 2).y, mz, 0, -tl);
    const nest = mtop(R.mast - 1.5);
    cyl(2.6, 2, 2.2, M.wood, nest.x, nest.y, mz, 0, -tl, 10);
    const yards = [[26, 22], [R.mast - 4, 15]].map(([h, len], k) => { const c = mtop(h); box(len, 0.8, 0.8, M.wood, c.x, c.y, mz, 0.18 - k * 0.3, 0, -tl - 0.06 + k * 0.1); return { c, len, ry: 0.18 - k * 0.3, rz: -tl - 0.06 + k * 0.1 }; });
    const fz = -g2 - 16, stump = 13;
    const fm = cyl(0.9, 1.2, stump, M.wood, 0, H - 1.5 + stump / 2, fz);
    for (let k = 0; k < 5; k++) { const a = k * 1.3; box(0.5, 1.6 + (k % 3) * 0.7, 0.5, M.wood, Math.cos(a) * 0.55, H - 1.5 + stump + 0.4, fz + Math.sin(a) * 0.55, a, 0.2, 0.15); } // its splintered top
    const fall = { a: new THREE.Vector3(W + 5, sandTop(W + 5, -g2 - 8) + 0.5, -g2 - 8), b: new THREE.Vector3(W + 15, sandTop(W + 15, -g2 - 36) + 0.5, -g2 - 36) };
    { const m = fall.a.clone().add(fall.b).multiplyScalar(0.5), d = fall.b.clone().sub(fall.a), o = cyl(0.9, 0.7, d.length(), M.wood, m.x, m.y, m.z); o.quaternion.setFromUnitVectors(_Y, d.normalize()); }
    const bow = { a: new THREE.Vector3(0, H + 3, -g2 - R.bowL + 1), b: new THREE.Vector3(0, H + 11, -g2 - R.bowL - 13) };
    { const m = bow.a.clone().add(bow.b).multiplyScalar(0.5), d = bow.b.clone().sub(bow.a), o = cyl(0.5, 0.8, d.length(), M.wood, m.x, m.y, m.z); o.quaternion.setFromUnitVectors(_Y, d.normalize()); }
    // The treasure chest in the gap, half in the sand, its lid on a hinge.
    const cy = Math.max(-6, Math.min(4, ground(0, 0))) - 0.5;
    mesh(new THREE.SphereGeometry(1, 12, 6), M.sand).scale.set(7.5, 5, 6.5);
    g.children.at(-1).position.set(0, cy - 3.2, 0);
    box(4.4, 2.6, 3, M.wood, 0, cy + 1.3, 0);
    for (const lx of [-1.6, 1.6]) box(0.35, 2.7, 3.1, M.gold, lx, cy + 1.3, 0);
    box(3.6, 0.5, 2.4, M.gold, 0, cy + 2.55, 0); // the coins heaped inside
    const lid = new THREE.Group();
    lid.position.set(0, cy + 2.6, -1.5);
    { const o = new THREE.Mesh(new THREE.CylinderGeometry(1.5, 1.5, 4.4, 10, 1, false, 0, Math.PI), M.wood); geos.push(o.geometry); o.rotation.z = Math.PI / 2; o.position.z = 1.5; lid.add(o); }
    { const o = new THREE.Mesh(new THREE.BoxGeometry(0.6, 0.8, 0.3), M.gold); geos.push(o.geometry); o.position.set(0, 0, 3.05); lid.add(o); }
    { const o = new THREE.Mesh(new THREE.BoxGeometry(4.4, 0.2, 3), M.dark); geos.push(o.geometry); o.position.set(0, 0.1, 1.5); lid.add(o); } // its underside
    g.add(lid); keep.push(lid);
    // The sails: tattered, hung from the yards, bellied and swaying in the current.
    const sails = yards.map((yd, k) => {
      const sw = yd.len * 0.88, sh = k ? 11 : 16, geo = new THREE.PlaneGeometry(sw, sh, 6, 6);
      geo.translate(0, -sh / 2, 0);
      geos.push(geo);
      const o = new THREE.Mesh(geo, M.sail), base = Float32Array.from(geo.attributes.position.array);
      const rag = []; for (let i = 0; i < 7; i++) rag.push(Math.random() * (k ? 2.5 : 4)); // a ragged hem
      o.position.copy(yd.c).add(new THREE.Vector3(0, -0.6, 0.6)); o.rotation.set(0, yd.ry, yd.rz);
      g.add(o); keep.push(o);
      return { mesh: o, base, rag, sh, phase: k * 1.7 };
    });
    // A school of fish circling the mast, and weed along the keel: posed every frame.
    const body = new THREE.ConeGeometry(0.55, 2.2, 6).rotateX(Math.PI / 2), tail = new THREE.ConeGeometry(0.8, 1, 4).rotateX(-Math.PI / 2).scale(0.15, 1, 1).translate(0, 0, -1.5);
    const fishGeo = mergeGeometries([body, tail]); body.dispose(); tail.dispose(); geos.push(fishGeo);
    const fishes = new THREE.InstancedMesh(fishGeo, M.fish, R.fish);
    const fc = ['#ffd23a', '#4dc4ff', '#ffd23a', '#ff8a3a'];
    for (let i = 0; i < R.fish; i++) fishes.setColorAt(i, _col.set(fc[i % 4]));
    const weedGeo = new THREE.BoxGeometry(0.7, 2.4, 0.12).translate(0, 1.2, 0); geos.push(weedGeo);
    const weedList = [];
    for (const hf of halves) for (let k = 0; k < 7; k++) {
      const lz = hf.z0 + 4 + k * (hf.z1 - hf.z0 - 8) / 6, sx = k % 2 ? 1 : -1, lx = sx * (W * this.wreckSt(hf, lz).w + 3 + (k % 3) * 2);
      weedList.push({ x: lx, y: sandTop(lx, lz) - 0.5, z: lz, n: 4 + (k % 3), ph: k * 0.9 + hf.z0 });
    }
    const weeds = new THREE.InstancedMesh(weedGeo, M.weed, weedList.reduce((a, w) => a + w.n, 0));
    { let n = 0; for (const w of weedList) for (let k = 0; k < w.n; k++, n++) weeds.setColorAt(n, _col.set(k % 2 ? '#3aa860' : '#2f8c50').lerp(_white, k * 0.04)); }
    for (const im of [fishes, weeds]) { im.frustumCulled = false; im.instanceMatrix.setUsage(THREE.DynamicDrawUsage); g.add(im); keep.push(im); }
    // The coins, each in its bubble: a small pool, risen from the chest each time it opens.
    const coinGeo = new THREE.CylinderGeometry(0.9, 0.9, 0.2, 12), bubGeo = new THREE.SphereGeometry(1.6, 10, 8); geos.push(coinGeo, bubGeo);
    const coins = [];
    for (let k = 0; k < R.coins; k++) {
      const c = new THREE.Group(), coin = new THREE.Mesh(coinGeo, M.gold), bub = new THREE.Mesh(bubGeo, M.bubble);
      coin.rotation.x = Math.PI / 2; c.add(coin, bub); c.visible = false; g.add(c); keep.push(c);
      coins.push({ group: c, coin, age: 0, delay: 0, x: 0, z: 0, ph: k * 1.3 });
    }
    // Rigging: shrouds from the mainmast down to the rails, one snapped and hanging slack; the mizzen a splintered stump
    // on the cabin roof; a lantern still lit over the stern; the anchor half buried by the bow, its chain run out.
    const rope = (pts, rad = 0.16) => mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 12, rad, 4), M.rope);
    for (const sx of [-1, 1]) for (const dz of [-3.5, 0, 3.5]) {
      const top = mtop(30 + dz), foot = new THREE.Vector3(sx * (W - 0.3), H + 0.4, mz + dz * 1.6);
      if (sx > 0 && dz > 0) rope([top, top.clone().lerp(foot, 0.5).add(new THREE.Vector3(1.5, -6, 0)), foot.clone().set(top.x + 3, top.y - 16, top.z + 1)]); // snapped
      else rope([top, foot]);
    }
    for (const sx of [-1, 1]) rope([mtop(R.mast - 2), mtop(R.mast - 2).lerp(new THREE.Vector3(sx * 4, cab.y1 + 0.6, cab.z1 - 1), 0.5).add(new THREE.Vector3(0, -2.5, 0)), new THREE.Vector3(sx * 4, cab.y1 + 0.6, cab.z1 - 1)]);
    const miz = (cab.z0 + cab.z1) / 2 + 1;
    cyl(0.7, 0.9, 7, M.wood, 0, cab.y1 + 4, miz);
    for (let k = 0; k < 5; k++) { const a = k * 1.25 + 0.4; box(0.4, 1.3 + (k % 3) * 0.6, 0.4, M.wood, Math.cos(a) * 0.45, cab.y1 + 7.7, miz + Math.sin(a) * 0.45, a, -0.2, 0.18); }
    { const lz = cab.z1 - 0.6, ly = cab.y1 + 0.65; // standing on the cabin roof: a base, four bars and a cap round the light
      box(1.6, 0.3, 1.6, M.iron, 0, ly + 0.15, lz);
      for (const [bx, bz] of [[-0.7, -0.7], [0.7, -0.7], [-0.7, 0.7], [0.7, 0.7]]) box(0.16, 2.1, 0.16, M.iron, bx, ly + 1.35, lz + bz);
      box(1.7, 0.35, 1.7, M.iron, 0, ly + 2.55, lz);
      cyl(0.25, 0.6, 0.5, M.iron, 0, ly + 2.95, lz);
      const o = new THREE.Mesh(new THREE.BoxGeometry(1.2, 2, 1.2), M.glow); geos.push(o.geometry); o.position.set(0, ly + 1.3, lz); lamps.add(o); }
    { const ax = -W - 7, az = -g2 - R.bowL + 6, ay = sandTop(ax, az) + 0.4, an = new THREE.Group();
      an.position.set(ax, ay, az); an.rotation.set(0.25, 0.6, 1.15); g.add(an);
      const part = (geo, px, py, pz, rz = 0) => { geos.push(geo); const o = new THREE.Mesh(geo, M.iron); o.position.set(px, py, pz); o.rotation.z = rz; an.add(o); };
      part(new THREE.CylinderGeometry(0.45, 0.45, 8, 8), 0, 0, 0);
      part(new THREE.BoxGeometry(5, 0.5, 0.5), 0, 3.2, 0);
      for (const sx of [-1, 1]) part(new THREE.BoxGeometry(0.6, 3.2, 0.5), sx * 1.4, -3.4, 0, sx * 0.75);
      part(new THREE.TorusGeometry(0.8, 0.22, 6, 12), 0, 4.6, 0);
      an.updateMatrixWorld(true);
      const ring = new THREE.Vector3(0, 4.6, 0).applyMatrix4(an.matrixWorld), haw = new THREE.Vector3(-W * 0.35, H - 2.5, -g2 - R.bowL + 4);
      rope([haw, haw.clone().lerp(ring, 0.45).setY(sandTop(-W - 3, az - 2) + 0.4), ring], 0.3);
    }
    // The octopus, sprawled over the stern half: head and mantle mottled red, gold eyes with bar pupils that follow you.
    const octo = new THREE.Group();
    const skin = (geo, dark = 0) => {
      const a = geo.attributes.position, col = [];
      for (let i = 0; i < a.count; i++) {
        const y = a.getY(i), n = Math.sin(a.getX(i) * 3.1 + a.getZ(i) * 2.3) * Math.sin(a.getY(i) * 2.7 + a.getX(i) * 1.3);
        _col.set(y < -0.35 ? '#e48a64' : n > 0.55 ? '#7e2219' : n < -0.6 ? '#d4643f' : '#b33b29');
        if (dark) _col.multiplyScalar(0.85);
        col.push(_col.r, _col.g, _col.b);
      }
      geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
      return geo;
    };
    const head = { c: new THREE.Vector3(0, H + 2.1, 20), m: new THREE.Vector3(0, H + 5.4, 27) }, skins = [];
    const blob = (geo) => skins.push(geo); // merged into one mesh below
    blob(skin(new THREE.SphereGeometry(1, 22, 16)).scale(4.6, 3.8, 4.2).translate(head.c.x, head.c.y, head.c.z));
    const mant = new THREE.Matrix4().makeRotationX(0.5).multiply(new THREE.Matrix4().makeScale(5.4, 5.8, 7)).setPosition(head.m); // reclining back
    blob(skin(new THREE.SphereGeometry(1, 22, 16)).applyMatrix4(mant));
    for (let k = 0; k < 14; k++) { const a = k * 2.4, b = 0.3 + (k % 5) * 0.22; _pos.set(Math.cos(a) * Math.cos(b), Math.sin(b), Math.sin(a) * Math.cos(b)).multiplyScalar(0.96).applyMatrix4(mant); blob(skin(new THREE.SphereGeometry(0.5 + (k % 3) * 0.2, 7, 5), 1).translate(_pos.x, _pos.y, _pos.z)); } // warts
    const eyes = [];
    for (const sx of [-1, 1]) {
      const c = new THREE.Vector3(sx * 3.6, H + 3.7, 18), rest = new THREE.Vector3(sx, 0.25, -0.4).normalize();
      blob(skin(new THREE.SphereGeometry(1.45, 12, 9), 1).translate(c.x, c.y, c.z)); // the socket, seen when it blinks
      blob(skin(new THREE.SphereGeometry(1, 10, 6), 1).scale(1.9, 0.6, 1.3).rotateZ(-sx * 0.35).translate(c.x - sx * 0.2, c.y + 1.45, c.z + 0.2)); // the brow
      const eg = new THREE.Group(); eg.position.copy(c); octo.add(eg);
      const ball = new THREE.Mesh(new THREE.SphereGeometry(1.5, 16, 12), M.eye), pup = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.42, 0.5), M.pupil);
      pup.position.z = 1.3; geos.push(ball.geometry, pup.geometry); eg.add(ball, pup);
      eyes.push({ g: eg, c, rest, look: rest.clone() });
    }
    { const geo = mergeGeometries(skins); for (const k of skins) k.dispose(); geos.push(geo); octo.add(new THREE.Mesh(geo, M.octo)); }
    g.add(octo); keep.push(octo);
    // Its arms: chains of beads, thick at the root, fine at the tip, suckers underneath. Four wrapped over the rails
    // and down the hull, one coiled up the mainmast, one round the chest, two reaching up into the water.
    const st = halves[1], root = new THREE.Vector3(0, H + 0.4, 21.5), arms = [];
    const wrap = (sx, zz) => {
      const s = this.wreckSt(st, zz), sandY = (lx) => sandTop(lx, zz + 4) + 1;
      return [root.clone().add(new THREE.Vector3(sx * 2.4, 0, (zz - 21.5) * 0.35)), new THREE.Vector3(sx * (W * s.w - 1.5), H + 0.9, zz),
        new THREE.Vector3(sx * (W * s.w + 0.9), H + 0.4 + s.s, zz + 0.5), new THREE.Vector3(sx * (this.wreckHalfW(s, H * 0.62) + 1), H * 0.62, zz + 1.5),
        new THREE.Vector3(sx * (this.wreckHalfW(s, H * 0.25) + 1.3), H * 0.25, zz + 2.5), new THREE.Vector3(sx * (W + 4), sandY(sx * (W + 4)), zz + 4),
        new THREE.Vector3(sx * (W + 8.5), sandY(sx * (W + 8.5)) + 0.4, zz + 3)];
    };
    for (const [sx, zz] of [[-1, 16.5], [-1, 25.5], [1, 17.5], [1, 27]]) arms.push({ kind: 'wrap', sx, n: R.armN, len: 1, r0: 1.35, curve: new THREE.CatmullRomCurve3(wrap(sx, zz)) });
    { const pts = [root.clone().add(new THREE.Vector3(1.5, 0, 3)), new THREE.Vector3(1.8, H - 0.4, 30), new THREE.Vector3(2.4, H - 0.2, 33.6)];
      for (let i = 0; i < 10; i++) { const a = -Math.PI / 2 + i * 0.75, c = mtop(2 + i * 1.5); pts.push(c.add(new THREE.Vector3(Math.cos(a) * 2.4, 0, Math.sin(a) * 2.4))); }
      arms.push({ kind: 'coil', sx: 1, n: 30, r0: 1.2, curve: new THREE.CatmullRomCurve3(pts) }); }
    arms.push({ kind: 'chest', sx: -1, n: R.armN, r0: 1.3, curve: new THREE.CatmullRomCurve3([root.clone().add(new THREE.Vector3(-1.5, 0, -2.5)), new THREE.Vector3(-3.4, H + 0.2, 11.2),
      new THREE.Vector3(-4.4, H * 0.55, 11.0), new THREE.Vector3(-4.8, Math.max(cy + 2.6, sandTop(-4.8, 9) + 1), 9), new THREE.Vector3(-4.6, Math.max(cy + 1, sandTop(-4.6, 4) + 0.9), 4), new THREE.Vector3(-3.3, cy + 1.1, 2.6),
      new THREE.Vector3(-1.4, cy + 1.2, 2.5), new THREE.Vector3(0.4, cy + 2.2, 2.8)]) });
    for (const sx of [-1, 1]) arms.push({ kind: 'reach', sx, n: 24, r0: 1.5, len: 30, base: root.clone().add(new THREE.Vector3(sx * 2.2, 1, 2.5)), ph: sx > 0 ? 2.1 : 0, pts: [] });
    arms.forEach((a, i) => { a.pts = Array.from({ length: a.n }, () => new THREE.Vector3()); a.ph ??= i * 1.37; a.free = a.kind === 'coil' ? 0.9 : a.kind === 'chest' ? 0.8 : 0.72; });
    const nBeads = arms.reduce((t, a) => t + a.n, 0), beadGeo = new THREE.IcosahedronGeometry(1, 1), suckGeo = new THREE.SphereGeometry(1, 6, 4);
    geos.push(beadGeo, suckGeo);
    const beads = new THREE.InstancedMesh(beadGeo, M.arm, nBeads), suckers = new THREE.InstancedMesh(suckGeo, M.sucker, nBeads);
    { let n = 0; for (const a of arms) for (let k = 0; k < a.n; k++, n++) beads.setColorAt(n, _col.set(k % 3 === 1 ? '#a8362a' : '#b9412e').lerp(_col2.set('#e7946f'), (k / (a.n - 1)) ** 1.5 * 0.7)); }
    for (const im of [beads, suckers]) { im.frustumCulled = false; im.instanceMatrix.setUsage(THREE.DynamicDrawUsage); g.add(im); keep.push(im); }
    // Shafts of light down from the surface, faint, swaying.
    const top = (this.G.world.seaLevel - y) / R.scale, rays = []; // up to the surface
    for (const [lx, lz, rb, k] of [[-14, -36, 7, 0.8], [6, -4, 9, 1], [-5, 24, 8, 0.9], [17, 44, 7, 0.7], [-21, 60, 6, 0.6]]) {
      const ht = top + 12, geo = new THREE.CylinderGeometry(rb * 0.35, rb, ht, 14, 4, true), a = geo.attributes.position, col = [];
      for (let i = 0; i < a.count; i++) { const v = ((a.getY(i) + ht / 2) / ht) ** 1.6 * k; col.push(0.62 * v, 0.86 * v, v); }
      geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
      geos.push(geo);
      const o = new THREE.Mesh(geo, M.ray); o.position.set(lx, ht / 2 - 12, lz); // down into the sand o.rotation.set(0.05, 0, 0.12); o.renderOrder = 2;
      g.add(o); keep.push(o); rays.push({ mesh: o, ph: lx * 0.3 + lz * 0.1 });
    }
    this.mergeStatic(g, keep, geos);
    g.position.set(x, y, z);
    g.rotation.y = yaw;
    g.scale.setScalar(R.scale);
    this.G.scene.add(g);
    this.wreck = { group: g, geos, halves, cab, lamps, lid, sails, fishes, weeds, weedList, coins, chestY: cy, mz, fz, stump, yards, fall, bow,
      pos: g.position, yaw, wt: 0, lidT: rand(2, R.open), lidA: 0, bumpT: 0, prevX: null, through: false, knocks: 0, knockT: -99, caught: 0, seen: false, spook: 0,
      octo: { head, eyes, arms, beads, suckers, blink: 0, blinkT: rand(2, 5), flush: 0 }, rays };
    this.poseWreck(0);
    return this.wreck;
  }

  // Lift the chest's lid and let the coins float up.
  wreckOpen(h) {
    const R = WRECK;
    h.lidT = -R.openFor;
    h.coins.forEach((c, k) => { c.age = 0; c.delay = k * 0.8; c.x = (k - 2) * 3.5; c.z = ((k * 7) % 5 - 2) * 0.8; c.group.visible = true; });
    this.G.audio?.tone?.(110, 0.8, { type: 'triangle', vol: 0.07, slide: -20 }); // a deep creak
  }

  // Where coin k is in the wreck's frame.
  wreckCoin(h, c, out) {
    const R = WRECK, u = Math.max(0, c.age - c.delay); // each one leaves the chest a moment after the last
    return out.set(c.x + Math.sin(u * 1.7 + c.ph) * 1.2, h.chestY + 3 + u * R.coinRise, c.z + Math.cos(u * 1.3 + c.ph) * 1.2);
  }

  poseWreck(dt, dist = 0) {
    const h = this.wreck, R = WRECK, t = h.wt, m4 = _m4, q = _qb, sc = _q;
    // The lamps glow softly, now brighter, now dimmer.
    this.wreckMats.glow.opacity = 0.65 + 0.15 * Math.sin(t * 1.3) + 0.05 * Math.sin(t * 3.7);
    this.wreckMats.halo.opacity = 0.08 + 0.03 * Math.sin(t * 1.3);
    // The lid swings up while open, and closes with a thump.
    const want = h.lidT < 0 ? 1 : 0;
    h.lidA += (want - h.lidA) * Math.min(1, dt * (want ? 2.5 : 6));
    h.lid.rotation.x = -1.25 * h.lidA;
    // Sails: bellied by the current, rippling more toward the ragged hem.
    for (const s of h.sails) {
      const a = s.mesh.geometry.attributes.position, b = s.base;
      for (let i = 0; i < a.count; i++) {
        const x = b[i * 3], y = b[i * 3 + 1], v = -y / s.sh, col = i % 7;
        const hem = i >= a.count - 7 ? s.rag[col] : 0;
        a.setXYZ(i, x + Math.sin(t * 0.7 + y * 0.2 + s.phase) * 0.4 * v, y + hem, v * (2.4 + Math.sin(t * 0.9 + x * 0.25 + v * 2 + s.phase) * 1.3));
      }
      a.needsUpdate = true;
      s.mesh.geometry.computeVertexNormals();
    }
    // Fish: a loose school circling the mast; they spread out when you swim through them.
    const cx = Math.sin(R.tilt) * 20, cy = R.H + 16;
    for (let i = 0; i < R.fish; i++) {
      const a = t * 0.32 + i * 0.075 + Math.sin(i * 2.1) * 0.08, rr = 22 + 5 * Math.sin(i * 1.7) + h.spook * (6 + (i % 5) * 2);
      const px = cx + Math.cos(a) * rr, pz = h.mz + Math.sin(a) * rr, py = cy + 5 * Math.sin(i * 0.9 + t * 0.4) + (i % 3) * 2;
      q.setFromAxisAngle(_Y, Math.atan2(-Math.sin(a), Math.cos(a)) + Math.sin(t * 9 + i) * 0.18);
      m4.compose(_pos.set(px, py, pz), q, sc.setScalar((0.9 + (i % 4) * 0.12) * 0.6));
      h.fishes.setMatrixAt(i, m4);
    }
    h.fishes.instanceMatrix.needsUpdate = true;
    // Weed: each strand a chain of blades swaying, more at the tip.
    let n = 0;
    for (const w of h.weedList) {
      _a.set(w.x, w.y, w.z);
      let ang = 0;
      for (let k = 0; k < w.n; k++, n++) {
        ang += 0.12 * Math.sin(t * 0.8 + w.ph + k * 0.6);
        q.setFromAxisAngle(_Z, ang);
        _qa.setFromAxisAngle(_Y, w.ph);
        q.premultiply(_qa);
        m4.compose(_a, q, sc.set(1 - k * 0.1, 1, 1));
        h.weeds.setMatrixAt(n, m4);
        _a.add(_dir.set(0, 2.3, 0).applyQuaternion(q));
      }
    }
    h.weeds.instanceMatrix.needsUpdate = true;
    // Coins rise in their bubbles, wobbling, the coin turning inside.
    for (const c of h.coins) {
      if (!c.group.visible) continue;
      this.wreckCoin(h, c, c.group.position);
      c.coin.rotation.z = t * 2.5 + c.ph;
    }
    // The light shafts sway and shimmer, faintly.
    const fog = this.G.scene.fog, far = fog ? fog.far : 1e9, fade = Math.min(1, Math.max(0, (far - dist) / 300)); // fading out into the murk
    this.wreckMats.ray.opacity = (0.11 + 0.035 * Math.sin(t * 0.6) + 0.015 * Math.sin(t * 1.7)) * fade;
    for (const r of h.rays) { r.mesh.rotation.z = 0.12 + 0.03 * Math.sin(t * 0.25 + r.ph); r.mesh.scale.x = r.mesh.scale.z = 1 + 0.08 * Math.sin(t * 0.4 + r.ph * 2); }
    if (dist < far + 100) this.poseOcto(h, dt); // no writhing out of sight
  }

  // The octopus: its skin shimmers, and flushes dark when you buzz it; it blinks, its eyes follow you, and its arms
  // writhe: the tips of those on the hull curl and uncurl, the two in the water reach and coil, and the one round the
  // chest lifts its tip while the lid is open.
  poseOcto(h, dt) {
    const o = h.octo, R = WRECK, t = h.wt, fl = o.flush, M = this.wreckMats, m4 = _m4, q = _qb, sc = _q;
    const sh = 0.5 + 0.5 * Math.sin(t * 1.7);
    _col.setRGB(1 - 0.05 * sh, 1 - 0.09 * sh, 1 - 0.07 * sh).lerp(_col2.setRGB(0.6, 0.24, 0.32), fl * 0.8);
    M.octo.color.copy(_col); M.arm.color.copy(_col);
    if ((o.blinkT -= dt) <= 0) { o.blinkT = rand(2.5, 6); o.blink = 0.26; }
    o.blink = Math.max(0, o.blink - dt);
    const lid = o.blink > 0 ? 0.08 + 0.92 * Math.abs(o.blink / 0.13 - 1) : 1;
    const L = this.archLocal(h, _b).divideScalar(R.scale);
    for (const e of o.eyes) {
      _dir.subVectors(L, e.c);
      if (_dir.lengthSq() > 300 * 300) _dir.copy(e.rest); else _dir.normalize();
      if (_dir.dot(e.rest) < 0.15) _dir.copy(e.rest); // it can't look back through its own head
      e.look.lerp(_dir, Math.min(1, dt * 3)).normalize();
      m4.lookAt(e.look, _pos.set(0, 0, 0), _Y);
      e.g.quaternion.setFromRotationMatrix(m4);
      e.g.scale.set(1, lid, 1);
    }
    let n = 0;
    for (const a of o.arms) {
      const P = a.pts, N = a.n;
      if (a.kind === 'reach') {
        const th0 = 0.35 + 0.12 * Math.sin(t * 0.45 + a.ph), curl = 1.3 + 0.9 * Math.sin(t * 0.55 + a.ph) + fl * 1.6, seg = a.len / (N - 1);
        P[0].copy(a.base);
        for (let k = 1; k < N; k++) {
          const u = k / (N - 1), th = th0 + u * 0.6 + curl * Math.max(0, u - 0.55) ** 2 * 4, sw = Math.sin(t * 0.7 + a.ph + u * 2.2) * 0.55 * u;
          P[k].set(a.sx * Math.sin(th) * Math.cos(sw), Math.cos(th) * Math.cos(sw), Math.sin(sw)).multiplyScalar(seg).add(P[k - 1]);
        }
      } else {
        for (let k = 0; k < N; k++) {
          const u = k / (N - 1), w = Math.max(0, (u - a.free) / (1 - a.free)), lift = a.kind === 'chest' ? h.lidA : 0;
          a.curve.getPoint(u, P[k]);
          if (w > 0) P[k].add(_a.set(a.sx * Math.sin(t * 0.9 + a.ph) * 1.4 * w + lift * 0.4 * w, ((0.6 + Math.sin(t * 1.3 + a.ph)) * 1.4 + fl * 1.5) * w * w + lift * 3 * w, Math.cos(t * 0.8 + a.ph) * 1.6 * w * w + lift * 1.2 * w));
        }
      }
      for (let k = 0; k < N; k++, n++) {
        const u = k / (N - 1), r = 0.14 + a.r0 * (1 - u) ** 0.9, A = P[Math.max(0, k - 1)], B = P[Math.min(N - 1, k + 1)];
        _dir.subVectors(B, A);
        const len = _dir.length() / (k > 0 && k < N - 1 ? 2 : 1) || 1;
        _dir.normalize();
        q.setFromUnitVectors(_Z, _dir);
        m4.compose(P[k], q, sc.set(r, r, Math.max(r, len * 0.62)));
        o.beads.setMatrixAt(n, m4);
        // Suckers on the inside of each bend (toward the hull, the mast, the sand when it's straight).
        _a.copy(A).add(B).sub(P[k]).sub(P[k]).multiplyScalar(30);
        if (a.kind === 'wrap') _a.x -= a.sx;
        _a.y -= 0.6;
        _a.addScaledVector(_dir, -_a.dot(_dir));
        if (_a.lengthSq() < 1e-6) _a.set(0, -1, 0); else _a.normalize();
        m4.compose(_pos.copy(P[k]).addScaledVector(_a, r * 0.78), q, sc.setScalar(r * 0.42));
        o.suckers.setMatrixAt(n, m4);
      }
    }
    o.beads.instanceMatrix.needsUpdate = true;
    o.suckers.instanceMatrix.needsUpdate = true;
  }

  updateWreck(dt) {
    const G = this.G, p = G.player, R = WRECK, S = R.scale;
    if (this.wreck && Math.hypot(this.wreck.pos.x - p.pos.x, this.wreck.pos.z - p.pos.z) > R.drop) this.dropWreck();
    if (!this.wreck && !G.terrain.stale && (this.wreckT -= dt) <= 0) { this.wreckT = 0.5; this.placeWreck(); }
    const h = this.wreck;
    if (!h) return;
    const t = G.time;
    h.wt += dt;
    h.bumpT = Math.max(0, h.bumpT - dt);
    if ((h.lidT += dt) >= R.open - R.openFor) this.wreckOpen(h); // open for openFor, shut for the rest of each open s
    for (const c of h.coins) if (c.group.visible && (c.age += dt) > c.delay + R.coinLife) c.group.visible = false;
    const dist = Math.hypot(h.pos.x - p.pos.x, h.pos.z - p.pos.z), cs = Math.cos(h.yaw), sn = Math.sin(h.yaw);
    if (!h.seen && dist < 520) {
      h.seen = true;
      if (!this.wreckTip) { this.wreckTip = true; G.ui.notify('A giant sunken galleon, broken in two, and something lives in it! Swim through the gap between its halves.', 'info', 4, 1); }
    }
    if (Math.random() < dt * 1.2) { // bubbles from the broken hull
      _pos.set(rand(-6, 6), R.H * 0.5, rand(-3, 3) + (Math.random() < 0.5 ? -1 : 1) * R.gap / 2).multiplyScalar(S);
      G.fx.emit(_pos.set(h.pos.x + _pos.x * cs + _pos.z * sn, h.pos.y + _pos.y, h.pos.z - _pos.x * sn + _pos.z * cs), 4, { colors: ['#e8f8ff', '#bfe8ff'], speed: 1.5, life: 3, size: 1, gravity: 3, drag: 0.5 });
    }
    if (!p.dead) {
      // All in its own units: you, and each shove, WRECK.scale times smaller.
      const L = this.archLocal(h, _local).divideScalar(S), r = 2.5 * (p.sizeScale || 1) / S;
      let hit = false;
      const push = (mx, my, mz) => { p.pos.x += (mx * cs + mz * sn) * S; p.pos.z += (-mx * sn + mz * cs) * S; p.pos.y += my * S; this.archLocal(h, L).divideScalar(S); hit = true; };
      const seg = (a, b, rad) => {
        const ux = b.x - a.x, uy = b.y - a.y, uz = b.z - a.z, uu = ux * ux + uy * uy + uz * uz || 1;
        const k = Math.min(1, Math.max(0, ((L.x - a.x) * ux + (L.y - a.y) * uy + (L.z - a.z) * uz) / uu));
        const dx = L.x - (a.x + ux * k), dy = L.y - (a.y + uy * k), dz = L.z - (a.z + uz * k), d = Math.hypot(dx, dy, dz);
        if (d < rad + r) { const m = d > 1e-3 ? (rad + r - d) / d : 0; push(dx * m, d > 1e-3 ? dy * m : rad + r, dz * m); }
      };
      const boxIn = (x0, x1, y0, y1, z0, z1) => {
        const ox = Math.min(L.x - x0, x1 - L.x) + r, oy = Math.min(L.y - y0, y1 - L.y) + r, oz = Math.min(L.z - z0, z1 - L.z) + r;
        if (ox <= 0 || oy <= 0 || oz <= 0) return;
        if (ox <= oy && ox <= oz) push(L.x - x0 < x1 - L.x ? -ox : ox, 0, 0);
        else if (oy <= oz) push(0, L.y - y0 < y1 - L.y ? -oy : oy, 0);
        else push(0, 0, L.z - z0 < z1 - L.z ? -oz : oz);
      };
      // The hull halves, following their curve: shoved out the side, over the rail or back out of the break.
      for (const hf of h.halves) {
        if (L.z < hf.z0 - r || L.z > hf.z1 + r) continue;
        const s = this.wreckSt(hf, Math.min(hf.z1, Math.max(hf.z0, L.z))), top = R.H + s.s;
        if (L.y > top + r || L.y < s.k) continue;
        const hw = this.wreckHalfW(s, Math.min(L.y, top));
        if (Math.abs(L.x) > hw + r) continue;
        const ox = hw + r - Math.abs(L.x), oy = top + r - L.y;
        const oz = hf.broken === 'last' ? hf.z1 + r - L.z : L.z - (hf.z0 - r);
        if (oz <= ox && oz <= oy) push(0, 0, hf.broken === 'last' ? oz : -oz);
        else if (ox <= oy) push(Math.sign(L.x || 1) * ox, 0, 0);
        else push(0, oy, 0);
      }
      const c = h.cab; boxIn(-c.w, c.w, c.y0, c.y1 + 0.7, c.z0, c.z1);
      const tl = R.tilt, mb = _a.set(0, R.H - 1.5, h.mz), mt = _b.set(Math.sin(tl) * R.mast, R.H - 1.5 + Math.cos(tl) * R.mast, h.mz);
      seg(mb, mt, 1.3);
      for (const yd of h.yards) { // each yard, a bar across the mast
        const hx = Math.cos(yd.ry) * Math.cos(yd.rz) * yd.len / 2, hy = Math.sin(yd.rz) * yd.len / 2, hz = -Math.sin(yd.ry) * yd.len / 2;
        seg(_a.set(yd.c.x - hx, yd.c.y - hy, yd.c.z - hz), _b.set(yd.c.x + hx, yd.c.y + hy, yd.c.z + hz), 0.6);
      }
      seg(_a.set(0, R.H - 1.5, h.fz), _b.set(0, R.H - 1.5 + h.stump + 1, h.fz), 1.2);
      seg(h.fall.a, h.fall.b, 0.9);
      seg(h.bow.a, h.bow.b, 0.8);
      boxIn(-2.2, 2.2, h.chestY - 2, h.chestY + 2.8, -1.5, 1.5);
      // The octopus: its head and mantle, and the two arms reaching up into the water. Knock it and it inks.
      const o = h.octo, wood = hit;
      seg(o.head.c, o.head.m, R.octoR);
      for (const a of o.arms) if (a.kind === 'reach') for (let k = 0; k + 2 < a.n; k += 2) seg(a.pts[k], a.pts[k + 2], 0.14 + a.r0 * (1 - k / (a.n - 1)) ** 0.9);
      if (hit && !wood) {
        o.flush = 1;
        if (h.bumpT <= 0) for (let k = 0; k < 3; k++) { // a cloud of ink: dark puffs swelling and fading
          const puff = new THREE.Mesh(new THREE.SphereGeometry(1, 10, 8), new THREE.MeshBasicMaterial({ color: k ? '#1f1428' : '#140c1c', transparent: true, opacity: 0.6, depthWrite: false }));
          puff.position.copy(p.pos).add(_dir.set(rand(-4, 4), rand(-2, 4), rand(-4, 4)));
          G.fx.addTimed?.(puff, 2 + k * 0.5, (o, f) => { o.scale.setScalar(3 + (1 - f) * 7); o.material.opacity = 0.6 * f; });
        }
      }
      const nearHead = Math.hypot(L.x - o.head.c.x, L.y - o.head.c.y, L.z - o.head.c.z) < R.flush;
      o.flush += ((nearHead ? 1 : 0) - o.flush) * Math.min(1, dt * (nearHead ? 3 : 0.5));
      if (hit && h.bumpT <= 0) {
        h.bumpT = R.bumpEvery; h.knocks++; h.knockT = t;
        p.damage(R.dmg);
        G.audio?.tone?.(90, 0.3, { type: 'triangle', vol: 0.14, slide: -30 });
        G.fx.emit(p.pos, 14, { colors: wood ? ['#8a5c36', '#5a391f', '#e8f8ff'] : ['#e8f8ff', '#bfe8ff'], speed: 10, life: 0.9, size: 1.6, gravity: -2, drag: 0.7 });
      }
      // Through the gap between the halves, side to side, under the rails: +30 once, unless you knocked the wood.
      const inGap = Math.abs(L.z) < R.gap / 2 - r && L.y > h.chestY && L.y < R.H + 6;
      if (h.prevX !== null && (L.x > 0) !== (h.prevX > 0) && Math.abs(L.x - h.prevX) < 40 && inGap && !h.through) {
        if (t - h.knockT < 1.5) G.fx.popText(p.pos.clone().setY(p.pos.y + 6), 'Clunk! Miss the wood for the bonus');
        else {
          h.through = true;
          G.score += R.score;
          G.fx.popText(p.pos.clone().setY(p.pos.y + 6), `+${R.score} Through the wreck!`);
          G.fx.emit(p.pos, 28, { colors: ['#ffcc33', '#e8f8ff', '#4dc4ff', '#ffffff'], speed: 12, life: 1.2, size: 2.2, gravity: 2, drag: 0.6 });
          G.audio?.sparkle?.();
        }
      }
      h.prevX = L.x;
      // Catch a coin in its bubble: +3 each.
      for (const cn of h.coins) {
        if (!cn.group.visible) continue;
        this.wreckCoin(h, cn, _pos);
        if (Math.hypot(L.x - _pos.x, L.y - _pos.y, L.z - _pos.z) < R.coinR + r) {
          cn.group.visible = false; h.caught++;
          G.score += R.coinScore;
          G.fx.popText(p.pos.clone().setY(p.pos.y + 5), `+${R.coinScore} Gold!`);
          G.fx.emit(p.pos, 10, { colors: ['#ffcc33', '#fff0a0', '#e8f8ff'], speed: 6, life: 0.7, size: 1.4, gravity: 2, drag: 0.8 });
          G.audio?.tone?.(1180, 0.12, { type: 'sine', vol: 0.09, slide: 300 });
        }
      }
      // The fish spread out as you swim through the school.
      const near = Math.hypot(L.x - Math.sin(R.tilt) * 20, L.y - R.H - 18, L.z - h.mz) < 34;
      h.spook += ((near ? 1 : 0) - h.spook) * Math.min(1, dt * (near ? 2 : 0.4));
    }
    if (dist < R.drop) this.poseWreck(dt, dist);
  }

  // Alien World: the mothership.
  get saucerInfo() { return this.saucer; }

  dropSaucer() {
    if (!this.saucer) return;
    this.G.scene.remove(this.saucer.group, this.saucer.farm, ...this.saucer.scouts.map((sc) => sc.group));
    for (const geo of new Set(this.saucer.geos)) geo.dispose();
    this.saucer.lights.dispose(); // its instance buffers
    this.saucer = null;
  }

  // Ahead of you, over ground flat enough for a crop circle, high enough that its rim clears the hills round it.
  placeSaucer() {
    const G = this.G, p = G.player, f = p.forward.clone().setY(0), U = SAUCER, sea = G.world.seaLevel;
    if (f.lengthSq() < 1e-6) f.set(0, 0, -1);
    f.normalize();
    for (let tries = 0; tries < 24; tries++) {
      const d = rand(U.near, U.far), s = rand(-0.3, 0.3) * d, x = p.pos.x + f.x * d - f.z * s, z = p.pos.z + f.z * d + f.x * s;
      const yaw = Math.atan2(p.pos.x - x, p.pos.z - z), cs = Math.cos(yaw), sn = Math.sin(yaw);
      const ground = (lx, lz) => G.terrain.surfaceHeight(x + lx * cs + lz * sn, z - lx * sn + lz * cs);
      const gc = ground(0, 0);
      let lo = gc, hi = gc, rim = -Infinity;
      for (let k = 0; k < 16; k++) { // the crop circle and the beam's sweep: dry and fairly level, no spike in it
        const a = (k / 16) * Math.PI * 2, c = Math.cos(a), n = Math.sin(a);
        for (const r of [9, 18, 27, 36, 45]) { const g = ground(c * r, n * r); lo = Math.min(lo, g); hi = Math.max(hi, g); }
      }
      if (hi - lo > U.slope || lo < sea + 2) continue;
      rim = hi;
      for (let k = 0; k < 24; k++) { // and the ground under the rest of the hull as it drifts, for the rim to clear
        const a = (k / 24) * Math.PI * 2, c = Math.cos(a), n = Math.sin(a);
        for (const r of [45, 58, U.R, U.R + U.drift * 0.5, U.R + U.drift]) rim = Math.max(rim, ground(c * r, n * r));
      }
      const y = Math.max(gc + U.hover + U.belly, rim + U.clear);
      if (y - U.belly - gc > U.hover + 70) continue; // a spike under the rim would leave the beam too long
      return this.buildSaucer(x, y, z, yaw, gc, (lx, lz) => ground(lx, lz) - gc);
    }
    return null;
  }

  // A purple alien cow (a farm cow's shape, with a glowing feeler): body, a head that can nod, four legs that swing.
  saucerCow(M, geos) {
    const box = (w, hh, d, mat, par, x, y, z) => { const geo = new THREE.BoxGeometry(w, hh, d); geos.push(geo); const o = new THREE.Mesh(geo, mat); o.position.set(x, y, z); par.add(o); return o; };
    const part = (geo, mat, par, x, y, z) => { geos.push(geo); const o = new THREE.Mesh(geo, mat); o.position.set(x, y, z); par.add(o); return o; };
    const group = new THREE.Group(), body = new THREE.Group(), head = new THREE.Group();
    box(3, 2.4, 5, M.cow, body, 0, 3.4, 0);
    box(1.4, 1.2, 1.6, M.cow2, body, 0.9, 4.25, 0.6); // patches
    box(1.6, 1, 1.2, M.cow2, body, -0.8, 3, -1.4);
    box(1.2, 1.3, 1.4, M.cow2, body, -0.5, 4.1, 1.6);
    box(1.2, 0.6, 1.2, M.muzzle, body, 0, 2, -0.8); // udder
    box(0.25, 2, 0.25, M.cow2, body, 0, 3.7, -2.6).rotation.x = 0.25; // tail
    this.mergeStatic(body, [], geos);
    box(1.8, 1.8, 2, M.cow, head, 0, 0, 0.8);
    box(1.9, 0.8, 0.8, M.muzzle, head, 0, -0.6, 1.9);
    for (const sx of [-1, 1]) {
      part(new THREE.SphereGeometry(0.3, 8, 6), M.vent, head, sx * 0.55, 0.3, 1.82); // glowing green eyes
      part(new THREE.ConeGeometry(0.25, 1, 5), M.horn, head, sx * 0.75, 1.1, 0.4).rotation.z = -sx * 0.4;
    }
    part(new THREE.CylinderGeometry(0.08, 0.08, 1.4, 4), M.cow2, head, 0, 1.6, 0.2);
    part(new THREE.SphereGeometry(0.38, 8, 6), M.vent, head, 0, 2.4, 0.2);
    this.mergeStatic(head, [], geos);
    head.position.set(0, 4.4, 2.4);
    group.add(body, head);
    const legs = [];
    for (const [x, z] of [[1.1, 1.8], [-1.1, 1.8], [1.1, -1.8], [-1.1, -1.8]]) {
      const leg = new THREE.Mesh(this.saucerLeg, M.cow);
      leg.add(new THREE.Mesh(this.saucerHoof, M.hoof));
      leg.position.set(x, 2.3, z);
      group.add(leg);
      legs.push(leg);
    }
    return { group, head, legs };
  }

  // A little green alien: big head, big black eyes, two feelers, arms that wave (or shake a fist).
  saucerAlien(M, geos) {
    const part = (geo, mat, par, x, y, z) => { geos.push(geo); const o = new THREE.Mesh(geo, mat); o.position.set(x, y, z); par.add(o); return o; };
    const group = new THREE.Group(), body = new THREE.Group();
    part(new THREE.CylinderGeometry(1.3, 1.9, 4, 10), M.alien, body, 0, 2, 0);
    part(new THREE.SphereGeometry(2.5, 14, 10), M.alien, body, 0, 6.4, 0).scale.set(1, 1.12, 1);
    for (const sx of [-1, 1]) {
      const eye = part(new THREE.SphereGeometry(1, 10, 8), M.eye, body, sx * 1.05, 6.7, 1.95);
      eye.scale.set(0.7, 1.15, 0.45); eye.rotation.set(0.2, sx * 0.35, -sx * 0.35);
      part(new THREE.CylinderGeometry(0.1, 0.13, 2.2, 5), M.alien, body, sx * 0.9, 9.3, 0).rotation.z = -sx * 0.35;
      part(new THREE.SphereGeometry(0.5, 8, 6), M.vent, body, sx * 1.3, 10.4, 0);
    }
    this.mergeStatic(body, [], geos);
    group.add(body);
    const arms = [];
    for (const sx of [-1, 1]) {
      const arm = new THREE.Group();
      part(new THREE.CylinderGeometry(0.34, 0.28, 3, 6), M.alien, arm, 0, -1.5, 0);
      part(new THREE.SphereGeometry(0.6, 8, 6), M.alien, arm, 0, -3.1, 0);
      arm.position.set(sx * 1.6, 3.7, 0);
      group.add(arm);
      arms.push(arm);
    }
    group.scale.setScalar(1.25);
    return { group, arms, side: [-1, 1] };
  }

  // A little scout saucer (the mothership in miniature): a spinning hull with a ring of blinking lights, a glass bubble
  // with one alien peering out, a glowing hatch, and a small beam it shines down when it swoops over the field.
  saucerScout(M, geos, parts) {
    const group = new THREE.Group(), hull = new THREE.Group();
    for (const [geo, mat] of parts) hull.add(new THREE.Mesh(geo, mat));
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2, o = new THREE.Mesh(parts.light, M.slight);
      o.position.set(Math.cos(a) * (SAUCER.scoutR + 0.2), 0, Math.sin(a) * (SAUCER.scoutR + 0.2));
      hull.add(o);
    }
    group.add(hull);
    const pilot = this.saucerAlien(M, geos);
    pilot.group.scale.setScalar(0.17);
    pilot.group.position.y = 1.2;
    group.add(pilot.group);
    const beam = new THREE.Mesh(parts.beam, M.sbeam);
    beam.visible = false;
    group.add(beam);
    group.rotation.order = 'YXZ';
    return { group, hull, pilot, beam, pos: group.position, vel: new THREE.Vector3(), tp: new THREE.Vector3(), mode: 'dock', t: 0, a: 0, dir: 1,
      ro: 0, yo: 0, hp: SAUCER.scoutHp, zapped: false, heading: 0, bank: 0, beamK: 0, fresh: true };
  }

  buildSaucer(x, y, z, yaw, gc, ground) {
    const M = (this.saucerMats ||= {
      hull: new THREE.MeshPhongMaterial({ color: '#c4ccd6', specular: '#ffffff', shininess: 70, flatShading: true, side: THREE.DoubleSide }),
      belly: new THREE.MeshPhongMaterial({ color: '#6a7480', specular: '#a0ffd0', shininess: 40, flatShading: true, side: THREE.DoubleSide }),
      trim: new THREE.MeshLambertMaterial({ color: '#4a525c', flatShading: true }),
      window: new THREE.MeshBasicMaterial({ color: '#ffe07a' }),
      vent: new THREE.MeshBasicMaterial({ color: '#7aff9a', transparent: true, opacity: 0.85 }),
      light: new THREE.MeshBasicMaterial({ color: '#ffffff' }),
      tip: new THREE.MeshBasicMaterial({ color: '#ff4d6d' }),
      glass: new THREE.MeshPhongMaterial({ color: '#9effe6', specular: '#ffffff', shininess: 100, transparent: true, opacity: 0.26, side: THREE.DoubleSide, depthWrite: false }),
      floor: new THREE.MeshLambertMaterial({ color: '#8e98a4', flatShading: true }),
      screen: new THREE.MeshBasicMaterial({ color: '#4dffd0' }),
      alien: new THREE.MeshLambertMaterial({ color: '#6ee05a', emissive: '#1a5a10', emissiveIntensity: 0.5, flatShading: true }),
      eye: new THREE.MeshPhongMaterial({ color: '#08080c', specular: '#ffffff', shininess: 120 }),
      // The beam glows through the haze: no fog on it, it fades out by hand with distance instead.
      beam: new THREE.MeshBasicMaterial({ color: '#b6ffcf', transparent: true, opacity: 0.14, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, fog: false }),
      core: new THREE.MeshBasicMaterial({ color: '#e8fff0', transparent: true, opacity: 0.16, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, fog: false }),
      ring: new THREE.MeshBasicMaterial({ color: '#dfffe8', transparent: true, opacity: 0.35, blending: THREE.AdditiveBlending, depthWrite: false, fog: false }),
      crop: new THREE.MeshBasicMaterial({ color: '#e4ff9c', transparent: true, opacity: 0.5, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 }),
      cow: new THREE.MeshLambertMaterial({ color: '#b892e6', flatShading: true }),
      cow2: new THREE.MeshLambertMaterial({ color: '#5a2a8a', flatShading: true }),
      muzzle: new THREE.MeshLambertMaterial({ color: '#ff9ad0', flatShading: true }),
      horn: new THREE.MeshLambertMaterial({ color: '#f0f0ff', flatShading: true }),
      hoof: new THREE.MeshLambertMaterial({ color: '#2a1a3a', flatShading: true }),
      slight: new THREE.MeshBasicMaterial({ color: '#ffffff' }), // the scouts' rim lights, blinking together
      // The scouts are lilac, not silver: friendly little runabouts, not the enemy UFOs.
      shull: new THREE.MeshPhongMaterial({ color: '#c9a6ff', specular: '#ffffff', shininess: 70, flatShading: true, side: THREE.DoubleSide }),
      sbelly: new THREE.MeshPhongMaterial({ color: '#7a5aa8', specular: '#a0ffd0', shininess: 40, flatShading: true, side: THREE.DoubleSide }),
      sbeam: new THREE.MeshBasicMaterial({ color: '#b6ffcf', transparent: true, opacity: 0.2, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, fog: false }),
    });
    const U = SAUCER, g = new THREE.Group(), geos = [];
    const mesh = (geo, mat, parent) => { geos.push(geo); const o = new THREE.Mesh(geo, mat); parent.add(o); return o; };
    const lathe = (P, mat, parent) => mesh(new THREE.LatheGeometry(P.map(([r, yy]) => new THREE.Vector2(r, yy)), 64), mat, parent);
    const disc = (r, h, mat, parent, px, py, pz, nx, ny, nz) => { // a flat round piece set into the hull, facing (nx, ny, nz)
      const o = mesh(new THREE.CylinderGeometry(r, r, h, 16), mat, parent);
      o.position.set(px, py, pz);
      o.quaternion.setFromUnitVectors(_Y, _dir.set(nx, ny, nz).normalize());
      return o;
    };
    // The hull, which turns slowly: a shiny upper saucer, a darker belly, a heavy rim with its lights, portholes round
    // the top, glowing vents under the belly, and a glowing ring round the hatch the beam pours from.
    const hull = new THREE.Group();
    lathe(SAUCER_BOT, M.belly, hull);
    lathe(SAUCER_PROF.slice(6), M.hull, hull);
    const rim = mesh(new THREE.TorusGeometry(U.R, 1.8, 8, 96), M.trim, hull);
    rim.rotation.x = Math.PI / 2;
    for (const [r, yy, tube] of [[42, 9.5, 0.4], [58, 5.5, 0.4], [30, -10, 0.6], [50, -5, 0.6]]) { // panel seams
      const s = mesh(new THREE.TorusGeometry(r, tube, 5, 80), M.trim, hull);
      s.rotation.x = Math.PI / 2; s.position.y = yy;
    }
    for (let k = 0; k < 20; k++) { // portholes, warm yellow, on the top's slope
      const a = (k / 20) * Math.PI * 2, c = Math.cos(a), n = Math.sin(a);
      disc(1.7, 0.6, M.window, hull, c * 50, saucerAt(SAUCER_TOP, 50) + 0.05, n * 50, c * 0.243, 0.97, n * 0.243);
    }
    for (let k = 0; k < 10; k++) { // vents under the belly
      const a = ((k + 0.5) / 10) * Math.PI * 2, c = Math.cos(a), n = Math.sin(a);
      disc(3.6, 0.8, M.vent, hull, c * 40, saucerAt(SAUCER_BOT, 40) - 0.05, n * 40, c * 0.243, -0.97, n * 0.243);
    }
    const ring = mesh(new THREE.TorusGeometry(14, 1, 6, 48), M.vent, hull);
    ring.rotation.x = Math.PI / 2; ring.position.y = -13.6;
    const hatch = mesh(new THREE.CircleGeometry(U.hatchR, 32), M.vent, hull);
    hatch.rotation.x = Math.PI / 2; hatch.position.y = -16.05;
    const lightGeo = new THREE.SphereGeometry(1.5, 8, 6);
    geos.push(lightGeo);
    const lights = new THREE.InstancedMesh(lightGeo, M.light, U.lights);
    for (let i = 0; i < U.lights; i++) {
      const a = (i / U.lights) * Math.PI * 2;
      _m4.makeTranslation(Math.cos(a) * (U.R + 1.6), 0, Math.sin(a) * (U.R + 1.6));
      lights.setMatrixAt(i, _m4);
      lights.setColorAt(i, _col.set(SAUCER_LIGHTS[i % 4]));
    }
    hull.add(lights);
    this.mergeStatic(hull, [lights], geos);
    g.add(hull);
    // The glass dome on top (it doesn't turn): a floor, a console with a glowing screen, the aliens, and an antenna
    // with a blinking tip.
    const top = new THREE.Group();
    mesh(new THREE.SphereGeometry(U.dome, 36, 14, 0, Math.PI * 2, 0, Math.PI / 2), M.glass, top).position.y = 12.6;
    const lip = mesh(new THREE.TorusGeometry(U.dome, 1.1, 6, 48), M.trim, top);
    lip.rotation.x = Math.PI / 2; lip.position.y = 12.8;
    mesh(new THREE.CylinderGeometry(U.dome - 0.4, U.dome - 0.4, 0.6, 36), M.floor, top).position.y = 12.9;
    mesh(new THREE.CylinderGeometry(3.4, 4.4, 3, 12), M.trim, top).position.y = 14.7;
    const scr = mesh(new THREE.TorusGeometry(3.5, 0.45, 5, 24), M.screen, top);
    scr.rotation.x = Math.PI / 2; scr.position.y = 16.3;
    mesh(new THREE.CylinderGeometry(0.35, 0.6, 15, 6), M.trim, top).position.y = 12.6 + U.dome + 7.5;
    const dish = mesh(new THREE.TorusGeometry(2, 0.25, 4, 16), M.trim, top);
    dish.rotation.x = Math.PI / 2; dish.position.y = 12.6 + U.dome + 10.5;
    mesh(new THREE.SphereGeometry(1.5, 10, 8), M.tip, top).position.y = 12.6 + U.dome + 15.5;
    this.mergeStatic(top, [], geos);
    g.add(top);
    const aliens = [];
    for (let k = 0; k < U.aliens; k++) {
      const a = this.saucerAlien(M, geos), ang = (k / U.aliens) * Math.PI * 2 + 0.4;
      a.x = Math.cos(ang) * 11; a.z = Math.sin(ang) * 11; a.yaw = rand(0, 6); a.ph = k * 1.7;
      a.group.position.set(a.x, 13.2, a.z);
      g.add(a.group);
      aliens.push(a);
    }
    // The tractor beam: two soft cones, the hatch down to the ground, and rings of light rising up them.
    const cone = (r0, r1, mat) => { const geo = new THREE.CylinderGeometry(r0, r1, 1, 48, 1, true); geo.translate(0, -0.5, 0); const o = mesh(geo, mat, g); o.position.y = -U.belly; return o; };
    const beam = [cone(U.hatchR, U.beamR, M.beam), cone(U.hatchR * 0.6, U.beamR * 0.55, M.core)];
    const rings = [];
    const ringGeo = new THREE.TorusGeometry(1, 0.035, 5, 48);
    ringGeo.rotateX(Math.PI / 2);
    geos.push(ringGeo);
    for (let k = 0; k < 5; k++) { const o = new THREE.Mesh(ringGeo, M.ring); g.add(o); rings.push(o); }
    g.position.set(x, y, z);
    g.rotation.order = 'YXZ'; // it leans into its drift in its own frame
    g.rotation.y = yaw;
    // On the ground: the crop circle, its rings following the lie of the land, and the cows grazing in it.
    const farm = new THREE.Group(), crop = [];
    const flat = (geo) => { // laid flat on the ground, just above it
      geo.rotateX(-Math.PI / 2);
      const a = geo.attributes.position;
      for (let i = 0; i < a.count; i++) a.setY(i, ground(a.getX(i), a.getZ(i)) + 0.5);
      for (const k of Object.keys(geo.attributes)) if (k !== 'position') geo.deleteAttribute(k);
      crop.push(geo.index ? geo.toNonIndexed() : geo);
      if (geo.index) geo.dispose();
    };
    for (const [r0, r1] of [[30, 32.5], [21, 22.5], [12, 13]]) flat(new THREE.RingGeometry(r0, r1, 72, 2));
    flat(new THREE.CircleGeometry(5, 24));
    for (let k = 0; k < 6; k++) { // dots round the middle ring, and three little circles outside the big one
      const a = (k / 6) * Math.PI * 2, geo = new THREE.CircleGeometry(2.4, 14);
      geo.translate(Math.cos(a) * 17, Math.sin(a) * 17, 0);
      flat(geo);
      if (k % 2) continue;
      const g2 = new THREE.RingGeometry(3.5, 5, 24, 1);
      g2.translate(Math.cos(a + 0.5) * 42, Math.sin(a + 0.5) * 42, 0);
      flat(g2);
    }
    const cropGeo = mergeGeometries(crop);
    for (const geo of crop) geo.dispose();
    cropGeo.computeVertexNormals();
    mesh(cropGeo, M.crop, farm);
    this.saucerLeg ||= new THREE.BoxGeometry(0.7, 2.3, 0.7).translate(0, -1.15, 0); // shared by every cow
    this.saucerHoof ||= new THREE.BoxGeometry(0.8, 0.5, 0.8).translate(0, -2.05, 0);
    const cows = [];
    for (let k = 0; k < U.cows; k++) {
      const c = this.saucerCow(M, geos), a = (k / U.cows) * Math.PI * 2 + rand(-0.4, 0.4), rr = rand(16, 28);
      Object.assign(c, { state: 'graze', x: Math.cos(a) * rr, z: Math.sin(a) * rr, y: 0, yaw: rand(0, 6), t: 0, pop: 1, shrink: 1, spin: 0, gait: 0,
        walking: false, walkT: rand(0, 3), turn: 0, vx: 0, vy: 0, vz: 0, saved: false, ph: rand(0, 6), x0: 0, y0: 0, z0: 0 });
      c.y = ground(c.x, c.z);
      c.group.scale.setScalar(U.cowS);
      farm.add(c.group);
      cows.push(c);
    }
    farm.position.set(x, gc, z);
    farm.rotation.y = yaw;
    // The scout saucers, flying free in the world: the mothership's own profile, a tenth the size.
    const ss = U.scoutR / U.R, sp = (P) => P.map(([r, yy]) => new THREE.Vector2(r * ss, yy * ss));
    const sparts = [[new THREE.LatheGeometry(sp(SAUCER_BOT), 24), M.sbelly], [new THREE.LatheGeometry(sp(SAUCER_PROF.slice(6)), 24), M.shull],
      [new THREE.SphereGeometry(U.dome * ss * 1.15, 14, 8, 0, Math.PI * 2, 0, Math.PI / 2).translate(0, 12.6 * ss, 0), M.glass],
      [new THREE.CircleGeometry(U.hatchR * ss * 1.3, 16).rotateX(Math.PI / 2).translate(0, -16 * ss - 0.05, 0), M.vent]];
    sparts.light = new THREE.SphereGeometry(0.45, 6, 4);
    sparts.beam = new THREE.CylinderGeometry(1.1, 7, 18, 20, 1, true).translate(0, -16 * ss - 9, 0);
    geos.push(...sparts.map(([geo]) => geo), sparts.light, sparts.beam);
    const scouts = [];
    for (let k = 0; k < U.scouts; k++) {
      const sc = this.saucerScout(M, geos, sparts);
      Object.assign(sc, { a: (k / U.scouts) * Math.PI * 2, dir: k % 2 ? -1 : 1, ro: 105 + k * 22, yo: -10 + k * 14, mode: 'orbit' });
      sc.pos.set(x + Math.cos(sc.a) * sc.ro, y + sc.yo, z + Math.sin(sc.a) * sc.ro);
      this.G.scene.add(sc.group);
      scouts.push(sc);
    }
    this.G.scene.add(g, farm);
    this.saucer = { group: g, farm, geos, hull, lights, aliens, beam, rings, cows, ground, scouts, pos: g.position, yaw, baseY: y, gc, wt: 0,
      cx: x, cz: z, da: rand(0, Math.PI * 2), off: { x: 0, z: 0, foot: 0 }, swoopT: rand(3, 6), escortT: 4, zaps: 0,
      liftT: rand(2, 4), bumpT: 0, angryT: 0, angry: 0, humT: 0, beamT: 0, beamed: false, glow: 0, lifted: 0, knocks: 0, saved: 0, seen: false };
    this.saucerDrift(0);
    this.poseSaucer(0, 0);
    return this.saucer;
  }

  // Where a cow's body is, in the hull's frame across (it drifts off the crop circle's middle) and the farm's frame up.
  saucerCowAt(h, c, out) { return out.set(c.x - h.off.x, c.y + 3.4 * SAUCER.cowS * (c.state === 'graze' ? 1 : c.shrink), c.z - h.off.z); }

  // The mothership's slow drift round the crop circle: where it is off the circle's middle (in the farm's frame), and
  // the ground under its beam.
  saucerDrift(dt) {
    const h = this.saucer, U = SAUCER, cs = Math.cos(h.yaw), sn = Math.sin(h.yaw);
    h.da += U.driftSpin * dt;
    const rr = U.drift * (0.75 + 0.25 * Math.sin(h.wt * 0.23));
    h.off.x = Math.cos(h.da) * rr; h.off.z = Math.sin(h.da) * rr;
    h.off.foot = h.ground(h.off.x, h.off.z);
    h.pos.x = h.cx + h.off.x * cs + h.off.z * sn;
    h.pos.z = h.cz - h.off.x * sn + h.off.z * cs;
  }

  poseSaucer(dt, dist = 0) {
    const h = this.saucer, U = SAUCER, M = this.saucerMats, t = h.wt;
    h.hull.rotation.y += U.spin * dt;
    h.group.rotation.x = Math.sin(t * 0.37) * 0.02 - Math.sin(h.da) * U.lean; // a gentle wobble, leaning into its drift
    h.group.rotation.z = Math.sin(t * 0.29 + 1) * 0.02 + Math.cos(h.da) * U.lean;
    const fog = this.G.scene.fog, far = fog ? fog.far : 1e9, f0 = fog ? fog.near : far;
    const fv = Math.min(1, Math.max(0, (dist - f0) / Math.max(1, far - f0))), fade = 1 - fv * fv * (3 - 2 * fv); // the beam hazes over like the hull
    const near = dist < far + 200; // no animating what's lost in the haze
    if (near) {
      const step = Math.floor(t * 10); // the rim's lights chase round
      for (let i = 0; i < U.lights; i++) {
        const k = (i + step) % 8;
        _col.set(SAUCER_LIGHTS[i % 4]).multiplyScalar(k < 2 ? 1 : 0.32);
        if (k === 0) _col.lerp(_white, 0.5);
        h.lights.setColorAt(i, _col);
      }
      h.lights.instanceColor.needsUpdate = true;
    }
    M.vent.opacity = 0.7 + 0.2 * Math.sin(t * 2.4);
    M.tip.color.set(Math.sin(t * 4) > 0 ? '#ff4d6d' : '#5a1020');
    M.screen.color.setHSL((0.45 + 0.05 * Math.sin(t * 1.3)) % 1, 1, 0.6);
    M.crop.opacity = 0.42 + 0.1 * Math.sin(t * 1.5);
    // The beam reaches the ground, shimmers, and brightens while you're in it.
    const len = h.pos.y - U.belly - h.gc - h.off.foot;
    for (const b of h.beam) b.scale.y = len;
    M.beam.opacity = (0.12 + 0.03 * Math.sin(t * 3) + 0.08 * h.glow) * fade;
    M.core.opacity = (0.14 + 0.05 * Math.sin(t * 5 + 1) + 0.06 * h.glow) * fade;
    M.ring.opacity = 0.35 * fade;
    h.rings.forEach((o, k) => {
      const f = (t * 0.22 + k / h.rings.length) % 1, rr = (U.beamR + (U.hatchR - U.beamR) * f) * 0.97; // f: 0 on the ground, 1 at the hatch
      o.position.y = -U.belly - len * (1 - f);
      o.scale.setScalar(rr);
    });
    // The scouts: their hulls spin, their lights blink together, and the swooping one shines its little beam.
    M.slight.color.set(SAUCER_LIGHTS[Math.floor(t * 3) % 4]);
    M.sbeam.opacity = (0.16 + 0.06 * Math.sin(t * 9)) * fade;
    for (const sc of h.scouts) {
      sc.group.visible = sc.mode !== 'dock';
      if (!sc.group.visible || !near) continue;
      sc.hull.rotation.y += (sc.mode === 'shot' ? 9 : 3) * dt;
      sc.group.rotation.set(sc.mode === 'shot' ? sc.bank * 0.5 : 0, sc.heading, sc.bank);
      sc.beam.visible = sc.beamK > 0.05;
      sc.beam.scale.set(sc.beamK, 0.4 + 0.6 * sc.beamK, sc.beamK);
      sc.pilot.group.rotation.y = Math.sin(t * 1.7 + sc.a) * 1.2; // the pilot looks about
      const wave = sc.mode === 'escort'; // and waves at you when it's alongside
      sc.pilot.arms.forEach((arm, k) => { arm.rotation.z = sc.pilot.side[k] * (wave && k === 1 ? 2.3 + 0.5 * Math.sin(t * 8) : 0.15); });
      if (wave) sc.pilot.group.rotation.y = Math.atan2(this.G.player.pos.x - sc.pos.x, this.G.player.pos.z - sc.pos.z) - sc.heading;
    }
    if (!near) return;
    // The aliens turn to watch you, wave when you're close, and hop and shake their fists when you spoil the fun.
    const L = this.archLocal(h, _local), wrap = (v) => Math.atan2(Math.sin(v), Math.cos(v));
    h.angry += ((h.angryT > 0 ? 1 : 0) - h.angry) * Math.min(1, dt * 4);
    M.alien.emissive.copy(_col.set('#1a5a10').lerp(_col2.set('#c02020'), h.angry));
    for (const a of h.aliens) {
      a.yaw += wrap(Math.atan2(L.x - a.x, L.z - a.z) - a.yaw) * Math.min(1, dt * 3);
      a.group.rotation.y = a.yaw;
      const mad = h.angryT > 0;
      a.group.position.y = 13.2 + (mad ? Math.abs(Math.sin(t * 11 + a.ph)) * 1.6 : Math.abs(Math.sin(t * 2 + a.ph)) * 0.25);
      a.arms.forEach((arm, s) => {
        const sx = a.side[s];
        let ang = 0.15 + 0.08 * Math.sin(t * 1.5 + a.ph + s);
        if (mad) ang = 2.7 + 0.3 * Math.sin(t * 18 + a.ph + s * 2);
        else if (dist < 300 && s === 1) ang = 2.3 + 0.5 * Math.sin(t * 7 + a.ph); // a friendly wave
        arm.rotation.z = sx * ang;
      });
    }
    // The cows: grazing (nodding at the grass, ambling), floating up the beam paddling their legs, or drifting back down.
    for (const c of h.cows) {
      c.group.visible = c.state !== 'gone';
      if (!c.group.visible) continue;
      const s = U.cowS * (c.state === 'graze' ? c.pop : c.shrink);
      c.group.position.set(c.x, c.y, c.z);
      c.group.scale.setScalar(Math.max(0.01, s));
      const air = c.state !== 'graze', tumble = c.state === 'rise' ? Math.min(1, c.t / 2) : c.state === 'fall' ? Math.max(0, c.vy / -9) * 0.6 : 0;
      c.group.rotation.set(Math.sin(t * 1.3 + c.ph) * 0.35 * tumble, c.yaw + c.spin, Math.sin(t * 1.7 + c.ph) * 0.45 * tumble);
      const swing = air ? Math.sin(c.gait) * 0.9 : c.walking ? Math.sin(c.gait) * 0.35 : 0;
      c.legs.forEach((leg, k) => { leg.rotation.x = swing * ((k === 0 || k === 3) ? 1 : -1); });
      c.head.rotation.x = air ? -0.45 + 0.2 * Math.sin(t * 6 + c.ph) : c.walking ? 0.1 : 0.55 + 0.15 * Math.sin(t * 2 + c.ph);
    }
  }

  updateSaucer(dt) {
    const G = this.G, p = G.player, U = SAUCER;
    if (this.saucer && Math.hypot(this.saucer.pos.x - p.pos.x, this.saucer.pos.z - p.pos.z) > U.drop) this.dropSaucer();
    if (!this.saucer && !G.terrain.stale && (this.saucerT -= dt) <= 0) { this.saucerT = 0.5; this.placeSaucer(); }
    const h = this.saucer;
    if (!h) return;
    h.wt += dt;
    h.bumpT = Math.max(0, h.bumpT - dt);
    h.angryT = Math.max(0, h.angryT - dt);
    h.pos.y = h.baseY + Math.sin(h.wt * 0.5) * 2.2; // it bobs, gently
    this.saucerDrift(dt); // and drifts round the field
    const dist = Math.hypot(h.pos.x - p.pos.x, h.pos.z - p.pos.z), cs = Math.cos(h.yaw), sn = Math.sin(h.yaw);
    const belly = h.pos.y - U.belly - h.gc; // the hatch, over the crop circle's middle (in the farm's frame)
    if (!h.seen && dist < 650) {
      h.seen = true;
      if (!this.saucerTip) { this.saucerTip = true; G.ui.notify('A giant alien mothership is beaming up cows! Fly into its beam for a lift, and knock a rising cow free.', 'info', 4, 1); }
    }
    if (dist < 320 && (h.humT -= dt) <= 0) { h.humT = 3.2; G.audio?.tone?.(58, 2.4, { type: 'sine', vol: 0.05, slide: 6 }); } // a low hum
    // Every so often a grazing cow starts to float up the beam.
    if ((h.liftT -= dt) <= 0) {
      h.liftT = rand(...U.every);
      const ok = h.cows.filter((c) => c.state === 'graze' && c.pop >= 1);
      if (ok.length && !h.cows.some((c) => c.state === 'rise')) { // the beam takes the cow nearest it
        const c = ok.reduce((a, b) => (Math.hypot(a.x - h.off.x, a.z - h.off.z) <= Math.hypot(b.x - h.off.x, b.z - h.off.z) ? a : b));
        Object.assign(c, { state: 'rise', t: 0, x0: c.x, y0: c.y, z0: c.z, walking: false });
      }
    }
    for (const c of h.cows) {
      if (c.state === 'graze') {
        c.pop = Math.min(1, c.pop + dt * 1.6);
        if ((c.walkT -= dt) <= 0) { c.walkT = rand(2, 5); c.walking = rand(0, 1) < 0.5; c.turn = rand(-0.8, 0.8); }
        const rr = Math.hypot(c.x, c.z), bx = c.x - h.off.x, bz = c.z - h.off.z, br = Math.hypot(bx, bz);
        c.fleeT = Math.max(0, (c.fleeT || 0) - dt);
        if (!c.flee && br < 13 && rr < 31) { c.flee = true; c.fleeT = 1.2; } // the sweeping beam comes near: trot out of its way
        else if (c.flee && ((br > 19 && c.fleeT <= 0) || rr >= 33)) c.flee = false;
        if (c.flee) {
          const want = Math.atan2(bx, bz);
          c.yaw += Math.atan2(Math.sin(want - c.yaw), Math.cos(want - c.yaw)) * Math.min(1, dt * 4);
          c.walking = true; c.walkT = Math.max(c.walkT, 1);
        } else if (rr > 29 || rr < 14) { // keep in the circle, out of its middle
          const want = rr > 29 ? Math.atan2(-c.x, -c.z) : Math.atan2(c.x, c.z);
          c.yaw += Math.atan2(Math.sin(want - c.yaw), Math.cos(want - c.yaw)) * Math.min(1, dt * 1.5);
        } else c.yaw += c.turn * dt * 0.4;
        if (c.walking) { const v = c.flee ? 4.5 : 1.4; c.x += Math.sin(c.yaw) * v * dt; c.z += Math.cos(c.yaw) * v * dt; c.gait += dt * (c.flee ? 13 : 6); }
        if (rr > 33) { c.x *= 33 / rr; c.z *= 33 / rr; }
        c.y = h.ground(c.x, c.z);
      } else if (c.state === 'rise') {
        c.t += dt;
        const u = Math.min(1, c.t / U.rise), e = u * u * (3 - 2 * u);
        c.x = c.x0 + (h.off.x - c.x0) * e; c.z = c.z0 + (h.off.z - c.z0) * e; // drawn in to the beam's middle as it narrows
        c.y = c.y0 + (belly - c.y0) * e;
        c.shrink = u > 0.85 ? (1 - u) / 0.15 : 1; // and swallowed by the hatch
        c.spin += dt * (0.6 + e); c.gait += dt * 12;
        if (u >= 1) {
          c.state = 'gone'; c.t = U.away;
          if (dist < 700) G.fx.emit(_pos.set(h.pos.x, h.pos.y - U.belly - 2, h.pos.z), 14, { colors: ['#7aff9a', '#e8fff0', '#c77dff'], speed: 8, life: 0.9, size: 2.5, drag: 1 });
        }
      } else if (c.state === 'gone') {
        if ((c.t -= dt) <= 0) { // beamed back down, a bit puzzled
          const a = rand(0, Math.PI * 2), rr = rand(16, 28);
          Object.assign(c, { state: 'graze', x: Math.cos(a) * rr, z: Math.sin(a) * rr, pop: 0, shrink: 1, spin: 0, walkT: rand(1, 3) });
          c.y = h.ground(c.x, c.z);
          if (dist < 700) G.fx.emit(_pos.set(c.x * cs + c.z * sn + h.cx, h.gc + c.y + 4, -c.x * sn + c.z * cs + h.cz), 16, { colors: ['#7aff9a', '#e8fff0'], speed: 6, life: 1, size: 2, gravity: 4, drag: 1 });
        }
      } else if (c.state === 'fall') { // let down softly by the beam
        c.vy = Math.max(-9, c.vy - 12 * dt);
        c.x += c.vx * dt; c.y += c.vy * dt; c.z += c.vz * dt;
        c.spin += dt * 0.5; c.gait += dt * 10; c.shrink = Math.min(1, c.shrink + dt * 2);
        const gy = h.ground(c.x, c.z);
        if (c.y <= gy) {
          Object.assign(c, { state: 'graze', y: gy, walkT: 0, vx: 0, vy: 0, vz: 0, shrink: 1 });
          if (dist < 700) G.fx.emit(_pos.set(c.x * cs + c.z * sn + h.cx, h.gc + gy + 1, -c.x * sn + c.z * cs + h.cz), 10, { colors: ['#c77dff', '#e4ff9c'], speed: 6, life: 0.8, size: 2.2, gravity: -6, drag: 1 });
        }
      }
    }
    if (!p.dead) {
      const L = this.archLocal(h, _local), r = 2.5 * (p.sizeScale || 1);
      let rho = Math.hypot(L.x, L.z);
      // The beam: it lifts you, easing off well under the belly so you hover there; stay in it a moment for +25 once.
      const lo = h.gc + h.off.foot - h.pos.y, topY = -U.belly;
      let inBeam = false;
      if (!p.landed && L.y < topY - 2 && L.y > lo) inBeam = rho < U.hatchR + (U.beamR - U.hatchR) * (topY - L.y) / (topY - lo);
      h.glow += ((inBeam ? 1 : 0) - h.glow) * Math.min(1, dt * 3);
      if (inBeam) {
        const k = Math.min(1, Math.max(0, (topY - 6 - L.y) / 24)), up = U.lift * k * dt;
        p.pos.y += up; h.lifted += up; L.y += up;
        h.beamT += dt;
        G.fx.emit(p.pos, 10 * dt, { colors: ['#b6ffcf', '#e8fff0', '#7aff9a'], speed: 3, life: 1.2, size: 1.6, gravity: 8, drag: 1 });
        if (!this.saucerBeamTip) { this.saucerBeamTip = true; G.ui.notify('Wheee! The tractor beam lifts you up. Stay in it a moment.', 'info', 3, 1); }
        if (!h.beamed && h.beamT >= U.beamFor) {
          h.beamed = true;
          G.score += U.beamScore;
          G.fx.popText(p.pos.clone().setY(p.pos.y + 6), `+${U.beamScore} Beamed up!`);
          G.fx.emit(p.pos, 28, { colors: ['#7aff9a', '#e8fff0', '#c77dff', '#ffd23a'], speed: 12, life: 1.2, size: 2.2, gravity: 2, drag: 0.6 });
          G.audio?.sparkle?.();
        }
      } else h.beamT = 0;
      // Knock a rising cow out of the beam: it floats back down, and the aliens are cross. +5, once per cow.
      const fy = h.pos.y - h.gc;
      for (const c of h.cows) {
        if (c.state !== 'rise') continue;
        this.saucerCowAt(h, c, _pos);
        if (Math.hypot(L.x - _pos.x, L.y + fy - _pos.y, L.z - _pos.z) > U.cowR + r) continue;
        const dx = _pos.x - L.x, dz = _pos.z - L.z, dn = Math.hypot(dx, dz) || 1;
        Object.assign(c, { state: 'fall', vx: dx / dn * 3, vy: 2, vz: dz / dn * 3 }); // a cow nearly in the hatch grows back as it drops
        h.angryT = 2.5;
        G.audio?.tone?.(150, 0.7, { type: 'sawtooth', vol: 0.06, slide: -50 }); // moo
        if (!c.saved) {
          c.saved = true; h.saved++;
          G.score += U.cowScore;
          G.fx.popText(p.pos.clone().setY(p.pos.y + 6), `+${U.cowScore} Cow saved!`);
        } else G.fx.popText(p.pos.clone().setY(p.pos.y + 6), 'Moo!');
        G.fx.emit(p.pos, 16, { colors: ['#c77dff', '#ffffff', '#7aff9a'], speed: 9, life: 0.8, size: 1.8, drag: 0.8 });
      }
      // The hull, the dome and the antenna are solid: a knock, and you're shoved clear.
      let hit = false;
      const push = (mx, my, mz) => { p.pos.x += mx * cs + mz * sn; p.pos.z += -mx * sn + mz * cs; p.pos.y += my; this.archLocal(h, L); rho = Math.hypot(L.x, L.z); hit = true; };
      if (rho < U.R + r) {
        const rr = Math.min(rho, U.R), bot = saucerAt(SAUCER_BOT, rr), top = saucerAt(SAUCER_TOP, rr);
        if (L.y > bot - r && L.y < top + r) {
          const up = top + r - L.y, down = L.y - bot + r, out = U.R + r - rho, ux = rho > 1e-3 ? L.x / rho : 1, uz = rho > 1e-3 ? L.z / rho : 0;
          if (out < up && out < down) push(ux * out, 0, uz * out);
          else if (up < down) push(0, up, 0);
          else push(0, -down, 0);
        }
      }
      const dy = L.y - 12.6, dd = Math.hypot(L.x, dy, L.z);
      if (dy > -1 && dd < U.dome + r) { const m = (U.dome + r - dd) / (dd || 1); push(L.x * m, dd > 1e-3 ? dy * m : U.dome + r, L.z * m); }
      const ay = Math.min(12.6 + U.dome + 16, Math.max(12.6 + U.dome, L.y)), ad = Math.hypot(L.x, L.y - ay, L.z);
      if (ad < 1.2 + r) { const m = (1.2 + r - ad) / (ad || 1); push(L.x * m, (L.y - ay) * m, L.z * m); }
      if (hit && h.bumpT <= 0) {
        h.bumpT = U.bumpEvery; h.knocks++;
        p.damage(U.dmg);
        G.audio?.tone?.(120, 0.3, { type: 'square', vol: 0.06, slide: -40 });
        G.fx.emit(p.pos, 14, { colors: ['#c4ccd6', '#7aff9a', '#ffffff'], speed: 10, life: 0.7, size: 1.6, drag: 0.8 });
      }
    }
    // Crop bits and dust swirl up the beam from where it touches the field.
    if (dist < 700) {
      const a = rand(0, Math.PI * 2), rr = rand(0, U.beamR * 0.8), fx = h.off.x + Math.cos(a) * rr, fz = h.off.z + Math.sin(a) * rr;
      _pos.set(fx * cs + fz * sn + h.cx, h.gc + h.ground(fx, fz) + 1, -fx * sn + fz * cs + h.cz);
      G.fx.emit(_pos, 16 * dt, { colors: ['#e4ff9c', '#b6ffcf', '#c77dff', '#f0ffd8'], speed: 2.5, up: 7, life: 3.5, size: 1.4, gravity: 2.5, drag: 0.4 });
    }
    this.updateScouts(dt, dist);
    if (dist < U.drop) this.poseSaucer(dt, dist);
  }

  // The scout saucers. Each follows a moving point, springing after it (so it banks and swings round smoothly):
  // round and round the mothership; now and then a figure of eight low over the crop circle, beam on; now and then
  // alongside you for a look; out of the hatch and back in. Shot (twice), it spins away smoking and docks again.
  updateScouts(dt, dist) {
    const G = this.G, p = G.player, h = this.saucer, U = SAUCER, cs = Math.cos(h.yaw), sn = Math.sin(h.yaw);
    const hatchY = h.pos.y - U.belly;
    h.swoopT -= dt; h.escortT -= dt;
    const free = h.scouts.filter((sc) => sc.mode === 'orbit');
    if (h.swoopT <= 0 && free.length && !h.scouts.some((sc) => sc.mode === 'swoop')) { // one at a time
      h.swoopT = U.swoopFor + rand(...U.swoop);
      const sc = free[Math.floor(rand(0, free.length)) % free.length];
      Object.assign(sc, { mode: 'swoop', t: 0 });
    }
    const pd = Math.hypot(h.pos.x - p.pos.x, h.pos.z - p.pos.z);
    if (h.escortT <= 0 && !p.dead && !p.landed && pd < U.escortNear && free.length && !h.scouts.some((sc) => sc.mode === 'escort')) {
      h.escortT = U.escortEvery;
      const sc = free.reduce((a, b) => (a.pos.distanceToSquared(p.pos) <= b.pos.distanceToSquared(p.pos) ? a : b));
      Object.assign(sc, { mode: 'escort', t: 0, side: rand(0, 1) < 0.5 ? -1 : 1 });
      G.audio?.tone?.(880, 0.12, { type: 'sine', vol: 0.05, slide: 500 }); // a friendly chirp
      if (!this.saucerScoutTip) { this.saucerScoutTip = true; G.ui.notify("A scout saucer's popped over for a look at you. Friendly!", 'info', 3, 1); }
    }
    for (const sc of h.scouts) {
      sc.t += dt;
      let beamOn = 0;
      if (sc.mode === 'dock') {
        if (sc.t < 0) continue;
        Object.assign(sc, { mode: 'launch', t: 0, hp: U.scoutHp, fresh: true });
        sc.pos.set(h.pos.x, hatchY - 9, h.pos.z); sc.vel.set(0, -12, 0); // just out of the hatch
        if (dist < 700) G.fx.emit(sc.pos, 14, { colors: ['#7aff9a', '#e8fff0', '#c77dff'], speed: 8, life: 0.9, size: 2.2, drag: 1 });
      }
      if (sc.mode === 'shot') { // spinning down, smoking, then home to the hatch
        sc.vel.y -= 14 * dt; sc.vel.multiplyScalar(Math.exp(-dt * 0.6));
        sc.pos.addScaledVector(sc.vel, dt);
        sc.bank += dt * 2;
        if (dist < 900) G.fx.emit(sc.pos, 30 * dt, { colors: ['#3a3a44', '#5a5a66', '#7aff9a'], speed: 2, life: 1.4, size: 2.6, gravity: 3, drag: 1 });
        if (sc.t > 2.2 || sc.pos.y < G.terrain.surfaceHeight(sc.pos.x, sc.pos.z) + 4) {
          if (dist < 900) G.fx.emit(sc.pos, 22, { colors: ['#ffd23a', '#ff8a1f', '#7aff9a', '#ffffff'], speed: 14, life: 0.8, size: 2.4, drag: 0.8 });
          Object.assign(sc, { mode: 'dock', t: -U.scoutBack, beamK: 0 }); // the mothership beams it home to mend
        }
        continue;
      }
      // Where it's heading this frame.
      _b.copy(sc.tp);
      if (sc.mode === 'launch') {
        const u = Math.min(1, sc.t / 2.5);
        sc.a = Math.atan2(sc.pos.z - h.pos.z, sc.pos.x - h.pos.x);
        sc.tp.set(h.pos.x + Math.cos(sc.a) * 20 * u, hatchY - 14 - 18 * u, h.pos.z + Math.sin(sc.a) * 20 * u);
        if (u >= 1) { sc.mode = 'orbit'; sc.a = rand(0, Math.PI * 2); }
      } else if (sc.mode === 'orbit') {
        sc.a += sc.dir * U.scoutSpeed / sc.ro * dt;
        sc.tp.set(h.pos.x + Math.cos(sc.a) * sc.ro, h.pos.y + sc.yo + 9 * Math.sin(sc.a * 1.7), h.pos.z + Math.sin(sc.a) * sc.ro);
      } else if (sc.mode === 'swoop') { // a figure of eight low over the crop circle, beam on
        const u = sc.t / U.swoopFor, w = u * Math.PI * 2, fx = Math.sin(w) * 44, fz = Math.sin(w * 2) * 24;
        const low = Math.sin(Math.min(1, u) * Math.PI); // down, then back up
        const gy = h.gc + h.ground(fx, fz);
        sc.tp.set(fx * cs + fz * sn + h.cx, hatchY - 12 + (gy + 24 - hatchY + 12) * low, -fx * sn + fz * cs + h.cz);
        beamOn = low > 0.75 ? 1 : 0;
        if (u >= 1) { sc.mode = 'orbit'; sc.a = Math.atan2(sc.pos.z - h.pos.z, sc.pos.x - h.pos.x); }
      } else if (sc.mode === 'escort') { // alongside you, a little ahead, having a good look; then off home
        const f = p.forward;
        _a.set(-f.z, 0, f.x).normalize().multiplyScalar(sc.side * 18);
        sc.tp.copy(p.pos).add(_a).addScaledVector(f, 6); sc.tp.y += 5;
        if (sc.t > U.escortFor || p.dead || p.landed) { sc.mode = 'orbit'; sc.a = Math.atan2(sc.pos.z - h.pos.z, sc.pos.x - h.pos.x); }
      }
      // Close under (or over) the mothership, it stays under (or over) until it's out past the rim: no climbing through.
      {
        const rho = Math.hypot(sc.pos.x - h.pos.x, sc.pos.z - h.pos.z);
        if (rho < U.R + 12 && sc.mode !== 'launch') {
          if (sc.pos.y < h.pos.y) sc.tp.y = Math.min(sc.tp.y, hatchY - 14);
          else sc.tp.y = Math.max(sc.tp.y, h.pos.y + 12.6 + U.dome + 12);
        }
      }
      // Spring after the point, matching its speed.
      if (sc.fresh || sc.was !== sc.mode) { _b.copy(sc.tp); sc.fresh = false; sc.was = sc.mode; } // a new path: no leap
      _a.subVectors(sc.tp, _b).divideScalar(Math.max(dt, 1e-4)); // the point's velocity
      if (_a.lengthSq() > 120 * 120) _a.setLength(120);
      const w = 1.8;
      _q.set(w * w * (sc.tp.x - sc.pos.x) + 2 * w * (_a.x - sc.vel.x), w * w * (sc.tp.y - sc.pos.y) + 2 * w * (_a.y - sc.vel.y), w * w * (sc.tp.z - sc.pos.z) + 2 * w * (_a.z - sc.vel.z));
      if (_q.lengthSq() > 70 * 70) _q.setLength(70); // brisk, never a jolt
      const ax = _q.x, az = _q.z;
      sc.vel.addScaledVector(_q, dt);
      if (sc.vel.lengthSq() > 110 * 110) sc.vel.setLength(110);
      sc.pos.addScaledVector(sc.vel, dt);
      const floor = G.terrain.surfaceHeight(sc.pos.x, sc.pos.z) + 10; // never into the ground
      if (sc.pos.y < floor) { sc.pos.y = floor; sc.vel.y = Math.max(0, sc.vel.y); }
      // Nor through the mothership: slip under its belly, over its top, or out past its rim, whichever is nearest.
      const lx = sc.pos.x - h.pos.x, lz = sc.pos.z - h.pos.z, rho = Math.hypot(lx, lz), dy = sc.pos.y - h.pos.y;
      if (rho < U.R + 8) {
        const rr = Math.min(rho, U.R), bot = saucerAt(SAUCER_BOT, rr) - 8, top = (rho < U.dome + 8 ? 12.6 + U.dome : saucerAt(SAUCER_TOP, rr)) + 8;
        if (dy > bot && dy < top) {
          const down = dy - bot, up = top - dy, out = U.R + 8 - rho;
          // A soft shove clear (the target already keeps it out; this only catches a scout cutting a corner).
          const k = Math.min(1, dt * 8);
          if (out < down && out < up && rho > 1e-3) { sc.pos.x += lx / rho * out * k; sc.pos.z += lz / rho * out * k; sc.vel.x += lx / rho * 40 * dt; sc.vel.z += lz / rho * 40 * dt; }
          else if (down <= up) { sc.pos.y -= down * k; sc.vel.y -= 40 * dt; }
          else { sc.pos.y += up * k; sc.vel.y += 40 * dt; }
        }
      }
      // Bank into the turn and face the way it flies.
      const sp = Math.hypot(sc.vel.x, sc.vel.z);
      if (sp > 2) sc.heading = Math.atan2(sc.vel.x, sc.vel.z);
      const lat = sp > 2 ? (ax * sc.vel.z - az * sc.vel.x) / sp : 0;
      sc.bank += (Math.max(-0.7, Math.min(0.7, -lat * 0.025)) - sc.bank) * Math.min(1, dt * 4);
      sc.beamK += (beamOn - sc.beamK) * Math.min(1, dt * 3);
      if (dist < 700) G.fx.emit(sc.pos, 8 * dt, { colors: ['#7aff9a', '#c77dff', '#e8fff0'], speed: 1, life: 0.8, size: 1.2, drag: 1 });
      // Shot: twice and it's zapped, +10 once per scout, and the aliens are cross.
      let zap = false;
      for (let b = p.bullets.length - 1; b >= 0; b--) {
        if (p.bullets[b].pos.distanceToSquared(sc.pos) >= U.scoutHit * U.scoutHit) continue;
        sc.hp -= p.bullets[b].dmg || 1;
        p.removeBullet(b);
        G.fx.sparkle?.(sc.pos, '#7aff9a');
        if (sc.hp <= 0) { zap = true; break; }
      }
      if (zap) {
        Object.assign(sc, { mode: 'shot', t: 0, beamK: 0 });
        sc.vel.y = Math.max(sc.vel.y, 6);
        h.angryT = 2.5; h.zaps++;
        G.fx.emit(sc.pos, 26, { colors: ['#7aff9a', '#ffffff', '#c77dff', '#ffd23a'], speed: 16, life: 0.9, size: 2.2, drag: 0.7 });
        G.audio?.tone?.(900, 0.5, { type: 'square', vol: 0.05, slide: -800 });
        if (!sc.zapped) {
          sc.zapped = true;
          G.score += U.scoutScore;
          G.fx.popText(sc.pos.clone().setY(sc.pos.y + 5), `+${U.scoutScore} Scout zapped!`);
        } else G.fx.popText(sc.pos.clone().setY(sc.pos.y + 5), 'Zap!');
        if (!this.saucerZapTip) { this.saucerZapTip = true; G.ui.notify('Zapped! The scout saucer spins off home to the mothership to be mended.', 'info', 3, 1); }
      }
    }
  }

  // ---------- Blockland: the Block Coaster ----------

  get coasterInfo() { return this.coaster; }

  dropCoaster() {
    if (!this.coaster) return;
    this.G.scene.remove(this.coaster.group);
    for (const geo of new Set(this.coaster.geos)) geo.dispose();
    this.coaster.chain.dispose(); // its instance buffers
    this.coaster = null;
  }

  // The track, worked out once (it's the same ride wherever it stands): points about a metre apart round the closed
  // curve, each with its heading (T), its up (U, carried along without twisting, so it turns over through the loop, then
  // leant into the turns) and its side (B), and where the station, the lift hill, its crest, the loop and the brakes are.
  coasterPath() {
    if (this.coasterTrack) return this.coasterTrack;
    const C = COASTER;
    const curve = new THREE.CatmullRomCurve3(COASTER_PATH.map(([x, y, z]) => new THREE.Vector3(x, y, z)), true, 'centripetal');
    const L = curve.getLength(), P = curve.getSpacedPoints(Math.round(L));
    P.pop(); // the curve is closed: its last point is its first
    const n = P.length, ds = L / n;
    const T = P.map((q, i) => P[(i + 1) % n].clone().sub(P[(i + n - 1) % n]).normalize());
    const U = [_Y.clone().addScaledVector(T[0], -T[0].y).normalize()], qq = new THREE.Quaternion();
    for (let i = 1; i < n; i++) {
      const u = U[i - 1].clone().applyQuaternion(qq.setFromUnitVectors(T[i - 1], T[i]));
      U.push(u.addScaledVector(T[i], -u.dot(T[i])).normalize());
    }
    // Round the whole ride the up drifts a little (the loop leans across): share the mismatch out along the track.
    const ue = U[n - 1].clone().applyQuaternion(qq.setFromUnitVectors(T[n - 1], T[0]));
    const twist = Math.atan2(_a.crossVectors(ue, U[0]).dot(T[0]), ue.dot(U[0]));
    for (let i = 0; i < n; i++) U[i].applyAxisAngle(T[i], (twist * i) / n);
    // Lean into the turns (where the track's fairly level): up tips toward the middle of the turn, at most 45 degrees.
    const lean = P.map((q, i) => {
      const k = _b.subVectors(T[(i + 1) % n], T[(i + n - 1) % n]).setY(0).multiplyScalar(C.bank / (2 * ds));
      const flat = Math.max(0, 1 - Math.abs(T[i].y) * 2.5);
      return k.multiplyScalar(flat).clone();
    });
    for (let i = 0; i < n; i++) {
      const w = _a.set(0, 0, 0);
      for (let j = -C.bankSmooth; j <= C.bankSmooth; j++) w.add(lean[(i + j + n) % n]);
      w.multiplyScalar(1 / (2 * C.bankSmooth + 1));
      if (w.length() > 1) w.normalize();
      U[i].add(w).addScaledVector(T[i], -U[i].dot(T[i])).normalize();
    }
    const B = U.map((u, i) => new THREE.Vector3().crossVectors(u, T[i]));
    const at = (fx, fz, from = 0) => { // the point nearest (fx, fz) on the flat, from point `from` on
      let best = from, bd = Infinity;
      for (let i = from; i < n; i++) { const d = Math.hypot(P[i].x - fx, P[i].z - fz) + (P[i].y > 6 ? 99 : 0); if (d < bd) { bd = d; best = i; } }
      return best;
    };
    const iStation = at(0, -58), iLift = P.findIndex((q, i) => i > iStation && q.y > 4.6);
    let iCrest = iLift;
    for (let i = iLift; i < n / 2; i++) if (P[i].y > P[iCrest].y) iCrest = i;
    const inLoop = P.map((q) => Math.abs(q.x) < 6.5 && q.z > 104 - C.loopR - 4 && q.z < 104 + C.loopR + 4 && q.y > 8);
    const iLoop0 = inLoop.indexOf(true), iLoop1 = inLoop.lastIndexOf(true);
    const iBrake = at(80, -50, iLoop1);
    return (this.coasterTrack = { P, T, U, B, n, ds, L, inLoop, sStation: iStation * ds, sLift: iLift * ds, sCrest: iCrest * ds,
      yCrest: P[iCrest].y, sLoop0: iLoop0 * ds, sLoop1: iLoop1 * ds, sBrake: iBrake * ds, loopZ: 104, loopY: 4 + C.loopR });
  }

  // Where along the track distance s is: its point (into out), and its heading, up and side (into _a, _b, _dir).
  coasterAt(s, out) {
    const K = this.coasterPath(), f = ((s / K.ds) % K.n + K.n) % K.n, i = Math.floor(f), j = (i + 1) % K.n, u = f - i;
    out.lerpVectors(K.P[i], K.P[j], u);
    _a.lerpVectors(K.T[i], K.T[j], u).normalize();
    _b.lerpVectors(K.U[i], K.U[j], u).normalize();
    _dir.crossVectors(_b, _a);
    return out;
  }

  // Ahead of you, where the ground's not too wild under the whole ride, its station not too far up off the ground. It
  // stands side on to you, so you see its loop face on as you come.
  placeCoaster() {
    const G = this.G, p = G.player, f = p.forward.clone().setY(0), C = COASTER, sea = G.world.seaLevel, K = this.coasterPath();
    if (f.lengthSq() < 1e-6) f.set(0, 0, -1);
    f.normalize();
    const easy = (this.coasterMiss || 0) >= C.miss; // no luck for a while: settle for wilder ground
    const slope = easy ? C.slopeEasy : C.slope, stationSlope = easy ? C.stationEasy : C.stationSlope;
    for (let tries = 0; tries < C.tries; tries++) {
      const d = rand(C.near, C.far), sd = rand(-0.3, 0.3) * d, mx = p.pos.x + f.x * d - f.z * sd, mz = p.pos.z + f.z * d + f.x * sd;
      const yaw = Math.atan2(p.pos.z - mz, -(p.pos.x - mx)), cs = Math.cos(yaw), sn = Math.sin(yaw); // its -x faces you
      const x = mx - (C.mid[0] * cs + C.mid[1] * sn), z = mz - (-C.mid[0] * sn + C.mid[1] * cs);
      const ground = (lx, lz) => G.terrain.surfaceHeight(x + lx * cs + lz * sn, z - lx * sn + lz * cs);
      let lo = Infinity, hi = -Infinity, st = -Infinity, stLo = Infinity, ok = true;
      for (const [sx0, sx1, sz0, sz1] of C.station) for (let lx = sx0; lx <= sx1 + 0.1; lx += (sx1 - sx0) / 2) for (let lz = sz0; lz <= sz1 + 0.1; lz += (sz1 - sz0) / 4) {
        const g = ground(lx, lz); st = Math.max(st, g); stLo = Math.min(stLo, g); lo = Math.min(lo, g); hi = Math.max(hi, g);
      }
      if (st - stLo > stationSlope || stLo < sea + 2) continue;
      for (let i = 0; i < K.n && ok; i += 8) for (const o of [-5, 0, 5]) {
        const g = ground(K.P[i].x + K.B[i].x * o, K.P[i].z + K.B[i].z * o);
        lo = Math.min(lo, g); hi = Math.max(hi, g);
        if (hi - lo > slope || lo < sea + 2 || hi - stLo > stationSlope) { ok = false; break; }
      }
      if (!ok) continue;
      const y = hi + C.rise;
      this.coasterMiss = 0;
      return this.buildCoaster(x, y, z, yaw, (lx, lz) => ground(lx, lz) - y);
    }
    this.coasterMiss = (this.coasterMiss || 0) + 1;
    return null;
  }

  // A block person: a body, a square head (with a hat or hair block), and two arms that swing from the shoulders.
  coasterPerson(M, geos, k) {
    const g = new THREE.Group(), box = (w, hh, d, mat, par, x, y, z) => { const geo = new THREE.BoxGeometry(w, hh, d); geos.push(geo); const o = new THREE.Mesh(geo, mat); o.position.set(x, y, z); par.add(o); return o; };
    const shirt = M.blocks[k % M.blocks.length], skin = M.skins[(k * 3 + 1) % M.skins.length];
    const body = new THREE.Group();
    g.add(body);
    box(1.3, 1.1, 0.8, M.trim, body, 0, 0.55, 0); // legs (seated riders' are hidden in the cart)
    box(1.4, 1.5, 0.9, shirt, body, 0, 1.85, 0);
    box(1.1, 1.1, 1.1, skin, body, 0, 3.15, 0);
    box(0.22, 0.22, 0.05, M.eye, body, -0.26, 3.3, 0.56); box(0.22, 0.22, 0.05, M.eye, body, 0.26, 3.3, 0.56);
    box(0.5, 0.12, 0.05, M.eye, body, 0, 2.88, 0.56); // a smile
    box(1.2, 0.35, 1.2, M.blocks[(k + 2) % M.blocks.length], body, 0, 3.85, 0); // a hat block
    this.mergeStatic(body, [], geos);
    const arms = [-1, 1].map((sx) => {
      const a = new THREE.Group();
      a.position.set(sx * 0.95, 2.45, 0);
      box(0.45, 1.7, 0.5, shirt, a, 0, -0.75, 0);
      g.add(a);
      return a;
    });
    return { group: g, body, arms, ph: rand(0, Math.PI * 2) };
  }

  buildCoaster(x, y, z, yaw, ground) {
    const lam = (c) => new THREE.MeshLambertMaterial({ color: c, flatShading: true });
    const M = (this.coasterMats ||= {
      blocks: COASTER_COLORS.map(lam),
      rail: new THREE.MeshPhongMaterial({ color: '#ff4a3a', specular: '#ffffff', shininess: 60, flatShading: true }),
      spine: new THREE.MeshPhongMaterial({ color: '#ffc83a', specular: '#ffffff', shininess: 40, flatShading: true }),
      tie: lam('#3a8ae8'),
      trim: lam('#2a2a3a'),
      white: lam('#f4f4f4'),
      eye: new THREE.MeshBasicMaterial({ color: '#101018' }),
      chain: lam('#4a4a5a'),
      lamp: new THREE.MeshBasicMaterial({ color: '#ffe07a' }),
      flag: new THREE.MeshLambertMaterial({ color: '#ffc83a', side: THREE.DoubleSide, flatShading: true }),
      skins: ['#f5c99a', '#c88a5a', '#8a5a3a', '#ffe0b8', '#e0a878'].map(lam),
    });
    const C = COASTER, K = this.coasterPath(), g = new THREE.Group(), geos = [], parts = new Map();
    const put = (mat, geo) => { geo.deleteAttribute('uv'); if (!parts.has(mat)) parts.set(mat, []); parts.get(mat).push(geo); };
    const boxAt = (mat, w, hh, d, px, py, pz, bx, by, bz) => { // a block centred at (px, py, pz), its axes (bx, by, bz) or upright
      const geo = new THREE.BoxGeometry(w, hh, d);
      if (bx) geo.applyMatrix4(_m4.makeBasis(bx, by, bz).setPosition(px, py, pz)); else geo.translate(px, py, pz);
      put(mat, geo);
    };
    const beam = (mat, w, a, b) => { // a square bar from a to b
      const len = a.distanceTo(b), geo = new THREE.BoxGeometry(w, len, w);
      geo.applyMatrix4(_m4.compose(_pos.addVectors(a, b).multiplyScalar(0.5), new THREE.Quaternion().setFromUnitVectors(_Y, _dir.subVectors(b, a).normalize()), _q.set(1, 1, 1)));
      put(mat, geo);
    };
    // The rails and the spine under them: tubes following the track all the way round.
    const tube = (mat, ox, oy, r, sides) => {
      const pos = new Float32Array(K.n * sides * 3), nor = new Float32Array(K.n * sides * 3), idx = [];
      for (let i = 0; i < K.n; i++) {
        for (let k = 0; k < sides; k++) {
          const a = (k / sides) * Math.PI * 2, c = Math.cos(a), sa = Math.sin(a), o = (i * sides + k) * 3;
          for (let e = 0; e < 3; e++) {
            const comp = ['x', 'y', 'z'][e], nv = K.B[i][comp] * c + K.U[i][comp] * sa;
            nor[o + e] = nv;
            pos[o + e] = K.P[i][comp] + K.B[i][comp] * ox + K.U[i][comp] * oy + nv * r;
          }
          const i2 = (i + 1) % K.n, k2 = (k + 1) % sides;
          idx.push(i * sides + k, i * sides + k2, i2 * sides + k, i * sides + k2, i2 * sides + k2, i2 * sides + k);
        }
      }
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      geo.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
      geo.setIndex(idx);
      put(mat, geo);
    };
    tube(M.rail, -C.gauge, 0, C.railR, 6);
    tube(M.rail, C.gauge, 0, C.railR, 6);
    tube(M.spine, 0, -1.1, 1.1, 8);
    // Blue ties across the rails every couple of metres.
    for (let i = 0; i < K.n; i += 2) {
      _pos.copy(K.P[i]).addScaledVector(K.U[i], -0.45);
      boxAt(M.tie, C.width + 0.6, 0.3, 0.6, _pos.x, _pos.y, _pos.z, K.B[i], K.U[i], K.T[i]);
    }
    // The supports: towers of toy blocks from the ground up to the track, in stripes of colour, wherever the track runs
    // right way up (not under the loop, and never through another bit of track below).
    const cols = [], boxes = [], bars = [];
    let ci = 0;
    for (let i = 0; i < K.n; i += C.supportEvery) {
      const q = K.P[i];
      if (K.U[i].y < 0.3 || K.inLoop[i]) continue; // under the slopes and the banked turns too
      const top = q.y - 1.6, gl = ground(q.x, q.z);
      if (top - gl < 1.5) continue;
      let clear = true;
      for (let j = 0; j < K.n && clear; j++) {
        if (Math.abs(j - i) < 24 || Math.abs(j - i) > K.n - 24) continue;
        if (K.P[j].y < top && Math.hypot(K.P[j].x - q.x, K.P[j].z - q.z) < 4.5) clear = false;
      }
      if (!clear) continue;
      ci++;
      const tw = Math.min(3.2, 1.8 + (top - gl) / 40); // tall towers are stouter
      for (let yy = gl, k = 0; yy < top; yy += C.blockH, k++) {
        const hh = Math.min(C.blockH, top - yy);
        boxAt(M.blocks[(ci + k) % M.blocks.length], tw, hh, tw, q.x, yy + hh / 2, q.z);
      }
      boxAt(M.blocks[ci % M.blocks.length], tw + 0.6, 1, tw + 0.6, q.x, gl + 0.5, q.z); // a wider foot block
      _a.copy(K.B[i]).setY(0).normalize();
      boxAt(M.trim, C.width + 1, 0.8, 1.4, q.x, top + 0.2, q.z, _a, _Y, _b.crossVectors(_a, _Y));
      cols.push({ x: q.x, z: q.z, y0: gl, y1: top + 0.6, hw: tw / 2 + 0.3, support: true });
    }
    // The loop stands between four block towers, just off its front and back (its middle stays clear to fly through),
    // each with a strut in to the loop's side.
    const lz = K.loopZ, ly = K.loopY;
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
      const tx = sx * C.towerX, tz = lz + sz * (C.loopR + 3), gl = ground(tx, tz), top = ly + 2;
      for (let yy = gl, k = 0; yy < top; yy += C.blockH, k++) {
        const hh = Math.min(C.blockH, top - yy);
        boxAt(M.blocks[(k + (sx > 0 ? 2 : 0) + (sz > 0 ? 1 : 0)) % M.blocks.length], 3, hh, 3, tx, yy + hh / 2, tz);
      }
      boxAt(M.lamp, 1.2, 1.2, 1.2, tx, top + 0.6, tz);
      cols.push({ x: tx, z: tz, y0: gl, y1: top + 1.2, hw: 1.5 });
      let best = 0, bd = Infinity; // the loop's side, at the towers' height
      for (let i = 0; i < K.n; i++) if (K.inLoop[i]) { const d = Math.hypot(K.P[i].y - ly, K.P[i].z - (lz + sz * C.loopR)); if (d < bd) { bd = d; best = i; } }
      const a = new THREE.Vector3(tx, ly, tz), b = K.P[best].clone().addScaledVector(K.U[best], -1.1); // just outside the loop
      b.x += sx * 1.2;
      beam(M.trim, 1, a, b);
      bars.push({ a, b, r: 0.8 });
    }
    // The station: a block platform beside the track, up on a plinth of blocks, under a striped roof with a flag on top.
    const [px0, px1, pz0, pz1] = C.station[0], platY = 3.4;
    let gS = Infinity;
    for (let lx = px0; lx <= px1 + 0.1; lx += (px1 - px0) / 2) for (let lz2 = pz0; lz2 <= pz1 + 0.1; lz2 += (pz1 - pz0) / 4) gS = Math.min(gS, ground(lx, lz2));
    for (let yy = gS - 2, k = 0; yy < platY; yy += C.blockH, k++) {
      const hh = Math.min(C.blockH, platY - yy);
      boxAt(M.blocks[k % M.blocks.length], px1 - px0, hh, pz1 - pz0, (px0 + px1) / 2, yy + hh / 2, (pz0 + pz1) / 2);
    }
    boxAt(M.white, px1 - px0 + 0.4, 0.4, pz1 - pz0 + 0.4, (px0 + px1) / 2, platY + 0.2, (pz0 + pz1) / 2);
    boxes.push({ x0: px0, x1: px1, y0: gS - 2, y1: platY + 0.4, z0: pz0, z1: pz1 });
    const steps = Math.ceil((platY - gS) / 1.5); // block steps down off the far end of the platform
    for (let k = 1; k <= steps; k++) {
      const sx = px0 + 1.6, sz = pz0 - 0.8 - (k - 0.5) * 1.6, top = platY - k * 1.5, bot = Math.min(gS - 2, ground(sx, sz) - 1);
      boxAt(M.blocks[(k + 1) % M.blocks.length], 3.2, top - bot, 1.6, sx, (top + bot) / 2, sz);
      boxes.push({ x0: sx - 1.6, x1: sx + 1.6, y0: bot, y1: top, z0: sz - 0.8, z1: sz + 0.8 });
    }
    const roofY = 11.5, rx0 = px0 - 1, rx1 = 5.2;
    for (const rx of [px0 + 0.6, rx1 - 0.6]) for (const rz of rx < 0 ? [pz0 + 1, (pz0 + pz1) / 2, pz1 - 1] : [-80, -63, pz1 - 1]) {
      const yb = rx < 0 ? platY : ground(rx, rz) + 0.5;
      boxAt(M.trim, 0.8, roofY - yb, 0.8, rx, (roofY + yb) / 2, rz);
      cols.push({ x: rx, z: rz, y0: yb, y1: roofY, hw: 0.4 });
    }
    for (let k = 0; k < 6; k++) { // a striped roof: six blocks of colour
      const zz = pz0 - 1 + ((pz1 - pz0 + 2) / 6) * (k + 0.5);
      boxAt(M.blocks[k % 2 ? 0 : 1], rx1 - rx0, 1, (pz1 - pz0 + 2) / 6, (rx0 + rx1) / 2, roofY + 0.5, zz);
    }
    boxAt(M.blocks[2], 6, 2, 10, (rx0 + rx1) / 2, roofY + 2, (pz0 + pz1) / 2);
    boxes.push({ x0: rx0, x1: rx1, y0: roofY, y1: roofY + 3, z0: pz0 - 1, z1: pz1 + 1 });
    boxAt(M.trim, 0.3, 8, 0.3, (rx0 + rx1) / 2, roofY + 7, (pz0 + pz1) / 2);
    // Little lamps along the lift hill, the loop and the station roof's edge.
    for (let i = 0; i < K.n; i += 6) if ((K.P[i].y > 8 && i * K.ds < K.sCrest) || K.inLoop[i]) {
      _pos.copy(K.P[i]).addScaledVector(K.B[i], -(C.gauge + 0.9)).addScaledVector(K.U[i], -0.4);
      boxAt(M.lamp, 0.5, 0.5, 0.5, _pos.x, _pos.y, _pos.z, K.B[i], K.U[i], K.T[i]);
    }
    for (const [mat, list] of parts) {
      const merged = mergeGeometries(list);
      for (const geo of list) geo.dispose();
      g.add(new THREE.Mesh(merged, mat));
      geos.push(merged);
    }
    // The flag on the station roof, which flaps.
    const flagGeo = new THREE.PlaneGeometry(5, 3, 8, 2);
    geos.push(flagGeo);
    const flag = new THREE.Mesh(flagGeo, M.flag);
    flag.position.set((rx0 + rx1) / 2, roofY + 9.5, (pz0 + pz1) / 2 + 2.6);
    flag.rotation.y = Math.PI / 2;
    flag.userData.rest = Float32Array.from(flagGeo.attributes.position.array);
    g.add(flag);
    // The lift hill's chain: dogs running up between the rails, always on the go.
    const chainN = Math.floor((K.sCrest - K.sLift) / C.chainGap), chainGeo = new THREE.BoxGeometry(0.6, 0.4, 0.9);
    geos.push(chainGeo);
    const chain = new THREE.InstancedMesh(chainGeo, M.chain, chainN);
    g.add(chain);
    // The train: four block carts, the front one with a face, two block riders in each.
    const carts = [];
    for (let k = 0; k < C.cars; k++) {
      const cg = new THREE.Group(), mat = M.blocks[k % M.blocks.length];
      const box = (w, hh, d, m, px, py, pz) => { const geo = new THREE.BoxGeometry(w, hh, d); geos.push(geo); const o = new THREE.Mesh(geo, m); o.position.set(px, py, pz); cg.add(o); return o; };
      box(C.width, 1.3, C.carLen, mat, 0, 1.1, 0);
      box(C.width + 0.2, 0.3, C.carLen + 0.2, M.trim, 0, 0.35, 0);
      box(C.width, 1.6, 0.5, mat, 0, 2.2, -C.carLen / 2 + 0.25); // the seat back
      box(C.width - 0.4, 0.25, 0.25, M.trim, 0, 2.4, C.carLen / 2 - 1.2); // the lap bar
      for (const sx of [-1, 1]) for (const sz of [-1, 1]) box(0.5, 0.8, 0.8, M.trim, sx * (C.gauge - 0.2), 0, sz * (C.carLen / 2 - 0.8)); // wheels
      if (k === 0) { // the front cart's face
        box(C.width, 1.8, 0.6, M.blocks[(k + 1) % M.blocks.length], 0, 1.5, C.carLen / 2 + 0.2);
        for (const sx of [-1, 1]) { box(0.8, 0.8, 0.1, M.white, sx * 0.9, 1.8, C.carLen / 2 + 0.55); box(0.4, 0.4, 0.1, M.eye, sx * 0.9, 1.75, C.carLen / 2 + 0.62); }
        box(1.6, 0.25, 0.1, M.eye, 0, 0.95, C.carLen / 2 + 0.55);
      }
      const riders = [-1, 1].map((sx, r) => {
        const pp = this.coasterPerson(M, geos, k * 2 + r);
        pp.group.position.set(sx * 0.95, 0.6, 0.1);
        pp.group.scale.setScalar(0.85);
        cg.add(pp.group);
        return pp;
      });
      this.mergeStatic(cg, riders.flatMap((r) => r.arms), geos); // the riders sit still: only their arms move
      g.add(cg);
      carts.push({ group: cg, riders, pos: new THREE.Vector3() });
    }
    // The queue: block people on the platform, hopping about waiting their turn.
    const queue = [];
    for (let k = 0; k < C.queue; k++) {
      const pp = this.coasterPerson(M, geos, k + 3);
      pp.group.position.set(rand(px0 + 2.5, px1 - 1.5), platY + 0.4, pz0 + 4 + ((pz1 - pz0 - 8) * k) / (C.queue - 1));
      pp.group.rotation.y = Math.PI / 2 + rand(-0.4, 0.4);
      g.add(pp.group);
      queue.push(pp);
    }
    g.position.set(x, y, z);
    g.rotation.y = yaw;
    this.G.scene.add(g);
    this.coaster = { group: g, geos, chain, carts, queue, flag, ground, cols, boxes, bars, pos: g.position, yaw, wt: 0,
      s: K.sStation, v: 0, phase: 'dwell', t: C.dwell, laps: 0, chainOff: 0, clackT: 0, rumbleT: 0, bumpT: 0, knocks: 0,
      prevX: null, looped: false, buddied: false, seen: false, whee: false, topT: 0 };
    this.poseCoaster(0, 0);
    return this.coaster;
  }

  // The train along the track: in the station; easing out; clacking up the lift hill; a beat at the top with a bell;
  // then free, as fast as its height lets it (minus a little lost on the way); and braking back into the station.
  coasterRun(dt) {
    const h = this.coaster, C = COASTER, K = this.coasterPath(), len = C.cars * (C.carLen + C.carGap);
    const lap = h.s - K.sStation; // how far round from the station
    if (h.phase === 'dwell') {
      h.v = 0;
      if ((h.t -= dt) <= 0) h.phase = 'depart';
    } else if (h.phase === 'depart') {
      h.v = Math.min(C.depart, h.v + 2 * dt);
      if (h.s >= K.sLift) h.phase = 'lift';
    } else if (h.phase === 'lift') {
      h.v = Math.min(C.lift, h.v + 2 * dt);
      if (h.s >= K.sCrest) { h.s = K.sCrest; h.v = 0; h.phase = 'crest'; h.t = C.crest; return 'bell'; }
    } else if (h.phase === 'crest') {
      if ((h.t -= dt) <= 0) { h.phase = 'ride'; h.whee = false; return 'drop'; }
    } else {
      const sm = h.s - len / 2, ym = this.coasterAt(sm, _pos).y, gone = Math.max(0, sm - (K.sCrest - len / 2));
      const free = Math.sqrt(Math.max(16, 2 * 9.8 * (K.yCrest + 1 - ym - C.loss * gone)));
      if (h.phase === 'ride') { h.v = Math.min(free, h.v + 12 * dt); if (h.s >= K.sBrake) h.phase = 'brake'; } // eased off the top
      if (h.phase === 'brake') {
        const rem = Math.max(0, K.sStation + K.L - h.s), slow = rem > 8 ? Math.sqrt(C.brake ** 2 + 4 * (rem - 8)) : Math.max(0.6, Math.sqrt(2 * rem));
        h.v = Math.min(free, slow); // slowing steadily, to come to a stop at the platform
        if (rem <= h.v * dt) { h.s = K.sStation; h.v = 0; h.phase = 'dwell'; h.t = C.dwell; h.laps++; return 'home'; }
      }
    }
    h.s += h.v * dt;
    return null;
  }

  poseCoaster(dt, dist) {
    const h = this.coaster, C = COASTER, K = this.coasterPath(), t = h.wt, p = this.G.player;
    const near = dist < C.wave * 4, L = near ? _cl.copy(this.archLocal(h, _local)) : null;
    // The carts, each at its own place on the track, sitting on it and turning with it.
    this.coasterAt(h.s, _q);
    const up = h.phase === 'ride' && (h.v > 15 || _a.y < -0.2); // arms up, going fast or going down
    h.carts.forEach((c, k) => {
      this.coasterAt(h.s - C.carLen / 2 - k * (C.carLen + C.carGap), c.pos);
      _m4.makeBasis(_dir, _b, _a);
      c.group.quaternion.setFromRotationMatrix(_m4);
      c.group.position.copy(c.pos).addScaledVector(_b, 0.55);
      for (const r of c.riders) {
        const waveNow = !up && L && c.pos.distanceTo(L) < C.wave;
        r.arms.forEach((a, s) => {
          const want = up ? -2.9 : waveNow && s === 1 ? -2.6 + Math.sin(t * 9 + r.ph) * 0.4 : -0.5;
          a.rotation.x += (want - a.rotation.x) * Math.min(1, dt * 8);
          a.rotation.z = up ? (s ? -0.3 : 0.3) : waveNow && s === 1 ? -0.4 + Math.sin(t * 9 + r.ph) * 0.5 : 0;
        });
      }
    });
    // The queue hops about; when the train comes in, they cheer.
    const cheer = h.phase === 'dwell';
    for (const q of h.queue) {
      const hop = Math.max(0, Math.sin(t * (cheer ? 7 : 3) + q.ph));
      q.body.position.y = hop * (cheer ? 0.9 : 0.35);
      for (const [s, a] of q.arms.entries()) { a.position.y = 2.45 + q.body.position.y; a.rotation.x = cheer ? -2.8 + Math.sin(t * 8 + q.ph + s) * 0.3 : -0.2 + Math.sin(t * 2 + q.ph + s * 2) * 0.25; }
    }
    if (dist > C.near * 0.9) return; // far off, the rest is too small to see move
    // The flag flaps; the chain runs.
    const fp = h.flag.geometry.attributes.position, rest = h.flag.userData.rest;
    for (let i = 0; i < fp.count; i++) {
      const fx = rest[i * 3] + 2.5;
      fp.setZ(i, Math.sin(t * 6 - fx * 1.3) * fx * 0.18);
    }
    fp.needsUpdate = true;
    for (let i = 0; i < h.chain.count; i++) {
      this.coasterAt(K.sLift + ((i * C.chainGap + h.chainOff) % (h.chain.count * C.chainGap)), _pos);
      _pos.addScaledVector(_b, -0.3);
      _m4.makeBasis(_dir, _b, _a).setPosition(_pos);
      h.chain.setMatrixAt(i, _m4);
    }
    h.chain.instanceMatrix.needsUpdate = true;
  }

  updateCoaster(dt) {
    const G = this.G, p = G.player, C = COASTER;
    if (this.coaster && Math.hypot(this.coaster.pos.x - p.pos.x, this.coaster.pos.z - p.pos.z) > C.drop) this.dropCoaster();
    if (!this.coaster && !G.terrain.stale && (this.coasterT -= dt) <= 0) { this.coasterT = 0.5; this.placeCoaster(); }
    const h = this.coaster;
    if (!h) return;
    const K = this.coasterPath();
    h.wt += dt;
    h.bumpT = Math.max(0, h.bumpT - dt);
    h.chainOff += C.lift * dt;
    const cs = Math.cos(h.yaw), sn = Math.sin(h.yaw);
    const world = (v, out) => out.set(h.pos.x + v.x * cs + v.z * sn, h.pos.y + v.y, h.pos.z - v.x * sn + v.z * cs);
    const mid = _q.set(C.mid[0], 30, C.mid[1]), dist = Math.hypot(h.pos.x + mid.x * cs + mid.z * sn - p.pos.x, h.pos.z - mid.x * sn + mid.z * cs - p.pos.z);
    if (!h.seen && dist < 650) {
      h.seen = true;
      if (!this.coasterTip) { this.coasterTip = true; G.ui.notify("A giant block roller coaster! Fly through its loop for a bonus, and through it with the train in it for a bigger one.", 'info', 4, 1); }
    }
    const ev = this.coasterRun(dt), hear = dist < 350;
    if (hear) {
      if (h.phase === 'lift' && (h.clackT -= dt) <= 0) { // the chain clacks, faster near the top
        const u = (h.s - K.sLift) / (K.sCrest - K.sLift);
        h.clackT = 0.34 - 0.2 * u;
        G.audio?.tone?.(1300, 0.03, { type: 'square', vol: 0.03 });
      }
      if (h.v > 18 && (h.rumbleT -= dt) <= 0) { h.rumbleT = 0.5; G.audio?.tone?.(62, 0.55, { type: 'sawtooth', vol: 0.03, slide: h.v * 0.6 }); }
    }
    if (ev === 'bell' && dist < 900) { // the bell at the top rings out far: the train's about to drop, get to the loop
      const k = dist < 350 ? 1 : 0.5;
      G.audio?.tone?.(1046, 0.8, { type: 'triangle', vol: 0.06 * k }); G.audio?.tone?.(1318, 0.8, { type: 'triangle', vol: 0.04 * k });
    }
    if ((h.s >= K.sLoop0 - 10) !== (h.s0 >= K.sLoop0 - 10) && h.phase === 'ride' && dist < 500) { // into the loop
      this.coasterAt(h.s, _pos);
      const at = world(_pos, new THREE.Vector3());
      G.fx.popText(at.setY(at.y + 6), 'Wheee!');
    }
    h.s0 = h.s;
    if (ev === 'drop' && dist < 300) { // over the top, and they all throw their arms up
      this.coasterAt(h.s, _pos);
      const at = world(_pos, new THREE.Vector3());
      G.fx.popText(at.setY(at.y + 6), 'Wheee!');
    }
    // As the train goes over the top of the loop, a puff of confetti.
    this.coasterAt(h.s - C.carLen, _pos);
    const atTop = _b.y < -0.8 && h.phase === 'ride';
    if (atTop && !h.topT && dist < 450) { h.topT = 1; G.fx.emit(world(_pos, _b), 14, { colors: ['#e84a4a', '#ffc83a', '#3a8ae8', '#4ac76a', '#a05ae0'], speed: 7, life: 1.4, size: 1.4, gravity: -5, drag: 1 }); }
    if (!atTop) h.topT = 0;
    if (!p.dead && dist < C.collide) {
      const L = this.archLocal(h, _local), r = 2.5 * (p.sizeScale || 1);
      // Through the loop: across its middle, between its rails. +20 once, +30 more if the train's in it with you.
      const lx = L.x;
      if (h.prevX != null && Math.sign(lx) !== Math.sign(h.prevX) && Math.hypot(L.z - K.loopZ, L.y - K.loopY) < C.loopIn) {
        const pop = p.pos.clone().setY(p.pos.y + 6);
        if (!h.looped) {
          h.looped = true;
          G.score += C.loopScore;
          G.fx.popText(pop, `+${C.loopScore} Through the loop!`);
          G.fx.emit(p.pos, 20, { colors: ['#e84a4a', '#ffc83a', '#3a8ae8', '#4ac76a'], speed: 10, life: 1, size: 1.8, drag: 0.7 });
          G.audio?.sparkle?.();
        }
        const back = h.s - C.cars * (C.carLen + C.carGap);
        if (!h.buddied && h.phase === 'ride' && h.s > K.sLoop0 - C.buddyLead && back < K.sLoop1) {
          h.buddied = true;
          G.score += C.buddyScore;
          G.fx.popText(pop.setY(pop.y + 4), `+${C.buddyScore} Loop buddies!`);
          G.fx.emit(p.pos, 30, { colors: ['#e84a4a', '#ffc83a', '#3a8ae8', '#4ac76a', '#a05ae0', '#ffffff'], speed: 14, life: 1.3, size: 2.2, drag: 0.6 });
          G.audio?.sparkle?.();
        }
      }
      h.prevX = lx;
      // The track, the supports, the station and the carts are solid: a knock, and you're shoved clear.
      let hit = false;
      const push = (mx, my, mz) => { p.pos.x += mx * cs + mz * sn; p.pos.z += -mx * sn + mz * cs; p.pos.y += my; L.x += mx; L.y += my; L.z += mz; hit = true; };
      const ball = (cx, cy, cz, rad) => { // push out of a ball
        const dx = L.x - cx, dy = L.y - cy, dz = L.z - cz, d = Math.hypot(dx, dy, dz);
        if (d >= rad) return;
        const m = (rad - d) / (d || 1);
        push(d > 1e-3 ? dx * m : 0, d > 1e-3 ? dy * m : rad, d > 1e-3 ? dz * m : 0);
      };
      if (L.x > -30 && L.x < 110 && L.z > -150 && L.z < 210 && L.y < K.yCrest + 10) {
        let best = -1, bd = Infinity;
        for (let i = 0; i < K.n; i++) { const q = K.P[i], d = (q.x - L.x) ** 2 + (q.y - L.y) ** 2 + (q.z - L.z) ** 2; if (d < bd) { bd = d; best = i; } }
        if (best >= 0) { const q = K.P[best]; _pos.copy(q).addScaledVector(K.U[best], -0.4); ball(_pos.x, _pos.y, _pos.z, C.hit + r); }
        for (const c of h.cols) {
          if (L.y < c.y0 - r || L.y > c.y1 + r) continue;
          const dx = L.x - c.x, dz = L.z - c.z, ex = c.hw + r - Math.abs(dx), ez = c.hw + r - Math.abs(dz);
          if (ex <= 0 || ez <= 0) continue;
          const ey = c.y1 + r - L.y;
          if (ey < ex && ey < ez) push(0, ey, 0); else if (ex < ez) push(Math.sign(dx || 1) * ex, 0, 0); else push(0, 0, Math.sign(dz || 1) * ez);
        }
        for (const b of h.boxes) { // out of the nearest face
          const e0 = L.x - (b.x0 - r), e1 = b.x1 + r - L.x, e2 = L.y - (b.y0 - r), e3 = b.y1 + r - L.y, e4 = L.z - (b.z0 - r), e5 = b.z1 + r - L.z;
          let m = e0, ax = 0, sg = -1;
          if (e1 < m) { m = e1; sg = 1; }
          if (e2 < m) { m = e2; ax = 1; sg = -1; }
          if (e3 < m) { m = e3; ax = 1; sg = 1; }
          if (e4 < m) { m = e4; ax = 2; sg = -1; }
          if (e5 < m) { m = e5; ax = 2; sg = 1; }
          if (m <= 0) continue;
          push(ax === 0 ? sg * m : 0, ax === 1 ? sg * m : 0, ax === 2 ? sg * m : 0);
        }
        for (const b of h.bars) {
          _dir.subVectors(b.b, b.a);
          const u = Math.max(0, Math.min(1, _pos.subVectors(L, b.a).dot(_dir) / _dir.lengthSq()));
          _pos.copy(b.a).addScaledVector(_dir, u);
          ball(_pos.x, _pos.y, _pos.z, b.r + r);
        }
        for (const c of h.carts) { const o = c.group.position; ball(o.x, o.y, o.z, C.cartR + r); }
      }
      if (hit && h.bumpT <= 0) {
        h.bumpT = C.bumpEvery; h.knocks++;
        p.damage(C.dmg);
        G.audio?.tone?.(140, 0.3, { type: 'square', vol: 0.06, slide: -40 });
        G.fx.emit(p.pos, 14, { colors: ['#e84a4a', '#ffc83a', '#ffffff'], speed: 10, life: 0.7, size: 1.6, drag: 0.8 });
      }
    } else h.prevX = null;
    if (dist < C.drop) this.poseCoaster(dt, dist);
  }

  // ---------- Sky Islands: the Sky Gondola ----------
  get gondolaInfo() { return this.gondola; }

  dropGondola() {
    if (!this.gondola) return;
    this.G.scene.remove(this.gondola.group);
    for (const geo of new Set(this.gondola.geos)) geo.dispose();
    for (const im of this.gondola.insts) im.dispose(); // their instance buffers
    this.gondola = null;
  }

  // Ahead of you, its hub's deck a little under your height, side on, high over the void (nothing under it for miles).
  placeGondola() {
    const G = this.G, p = G.player, f = p.forward.clone().setY(0), C = GONDOLA;
    if (f.lengthSq() < 1e-6) f.set(0, 0, -1);
    f.normalize();
    for (let tries = 0; tries < C.tries; tries++) {
      const d = rand(C.near, C.far), sd = rand(-0.3, 0.3) * d, x = p.pos.x + f.x * d - f.z * sd, z = p.pos.z + f.z * d + f.x * sd;
      const yaw = Math.atan2(p.pos.x - x, p.pos.z - z), cs = Math.cos(yaw), sn = Math.sin(yaw); // its +z faces you
      const y = Math.max(p.pos.y - 25 + rand(-8, 8), G.world.seaLevel + 200);
      const low = (lx, lz) => G.terrain.surfaceHeight(x + lx * cs + lz * sn, z - lx * sn + lz * cs);
      let ok = low(0, 0) < y - C.hubDepth - 60;
      for (const [a, D, dy, r] of C.sats) if (ok && low(Math.sin(a) * D, Math.cos(a) * D) > y + dy - r * C.satDepth - 60) ok = false;
      if (ok) return this.buildGondola(x, y, z, yaw);
    }
    return null;
  }

  buildGondola(x, y, z, yaw) {
    const C = GONDOLA, lam = (c, o = {}) => new THREE.MeshLambertMaterial({ color: c, flatShading: true, ...o });
    const M = (this.gondolaMats ||= {
      paint: lam('#ffffff', { vertexColors: true }), // nearly everything: one mesh per island and per car, coloured per piece
      glow: new THREE.MeshBasicMaterial({ vertexColors: true }), // lit windows, the lighthouse lamp, the foam at the lip
      glass: new THREE.MeshBasicMaterial({ color: '#cfeeff', transparent: true, opacity: 0.32, depthWrite: false }),
      cable: lam('#3a3a4a'),
      bell: new THREE.MeshPhongMaterial({ color: '#f2c23a', specular: '#fff6c0', shininess: 70, flatShading: true }),
      fall: new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false, side: THREE.DoubleSide }),
      foam: new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.45, depthWrite: false }),
      mist: new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.14, depthWrite: false }),
      flag: lam('#ffffff', { vertexColors: true, side: THREE.DoubleSide }),
    });
    const g = new THREE.Group(), hub = new THREE.Group(), geos = [], insts = [], boxes = [], chimneys = [];
    g.position.set(x, y, z);
    g.rotation.y = yaw;
    g.add(hub);
    // A piece: non-indexed, coloured, moved into place, ready to merge with the rest of its mesh.
    const part = (list, geo, color, m) => {
      const q = geo.index ? geo.toNonIndexed() : geo;
      if (q !== geo) geo.dispose();
      if (q.attributes.uv) q.deleteAttribute('uv');
      if (m) q.applyMatrix4(m);
      _col.set(color);
      const n = q.attributes.position.count, c = new Float32Array(n * 3);
      for (let i = 0; i < n; i++) { c[i * 3] = _col.r; c[i * 3 + 1] = _col.g; c[i * 3 + 2] = _col.b; }
      q.setAttribute('color', new THREE.BufferAttribute(c, 3));
      list.push(q);
      return q;
    };
    const mat = (px, py, pz, ry = 0, rx = 0, rz = 0) => { _eu.set(rx, ry, rz); return _m4.makeRotationFromEuler(_eu).setPosition(px, py, pz); };
    const box = (L, c, w, hh, d, px, py, pz, ry = 0) => part(L, new THREE.BoxGeometry(w, hh, d), c, mat(px, py, pz, ry));
    const pyr = (L, c, w, d, hh, px, py, pz, ry = 0) => // a square roof w by d at its eaves, its eaves at py
      part(L, new THREE.ConeGeometry(1, hh, 4).rotateY(Math.PI / 4).scale(w / 2 / 0.7071, 1, d / 2 / 0.7071), c, mat(px, py + hh / 2, pz, ry));
    const cyl = (L, c, r0, r1, hh, segs, px, py, pz, ry = 0, rx = 0, rz = 0) => part(L, new THREE.CylinderGeometry(r0, r1, hh, segs), c, mat(px, py, pz, ry, rx, rz));
    const ball = (L, c, rr, px, py, pz) => part(L, new THREE.IcosahedronGeometry(rr, 0), c, mat(px, py, pz));
    const merged = (list, material, parent) => {
      if (!list.length) return null;
      const geo = mergeGeometries(list);
      for (const q of list) q.dispose();
      if (!geo) return null; // (can't happen: every piece is made the same way)
      geos.push(geo);
      const m = new THREE.Mesh(geo, material);
      parent.add(m);
      return m;
    };
    const moved = (L, sub, px, pz, ry) => { _eu.set(0, ry, 0); _m4b.makeRotationFromEuler(_eu).setPosition(px, 0, pz); for (const q of sub) L.push(q.applyMatrix4(_m4b)); };
    // An island: a grass top, a band of earth, a jagged lilac rock cone under it with smaller cones, boulders and roots.
    const island = (L, R, depth, rocks) => {
      cyl(L, '#8fdc7a', R, R * 0.985, 2.4, 32, 0, -1.2, 0);
      cyl(L, '#c89a7a', R * 0.985, R * 0.93, 4.2, 32, 0, -4.5, 0);
      const cone = (rr, hh, segs, cx, cz, top, c) => {
        const q = new THREE.ConeGeometry(rr, hh, segs, 5, true).toNonIndexed(), P = q.attributes.position;
        for (let i = 0; i < P.count; i++) { // jitter it, keyed on where each corner is, so the faces still meet
          const px = P.getX(i), py = P.getY(i), pz = P.getZ(i);
          if (py < -hh / 2 + 0.01) continue; // the rim stays put, flush with the earth
          const kx = Math.round(px * 100) / 100, ky = Math.round(py * 100) / 100, kz = Math.round(pz * 100) / 100, k = 1 + (ghash(kx, ky, kz) - 0.5) * 0.34 * Math.min(1, (py + hh / 2) / hh * 3);
          P.setXYZ(i, px * k, py + (ghash(kz, kx, ky) - 0.5) * hh * 0.05, pz * k);
        }
        q.rotateX(Math.PI); // point down
        part(L, q, c, mat(cx, top - hh / 2, cz));
      };
      cone(R * 0.93, depth, 22, 0, 0, -6.6, '#b8a8c8');
      for (let k = 0; k < rocks; k++) {
        const a = k * 2.1 + 0.4;
        cone(R * (0.3 + 0.08 * (k % 2)), depth * (0.45 + 0.1 * (k % 3)), 8, Math.sin(a) * R * 0.52, Math.cos(a) * R * 0.52, -6, k % 2 ? '#9d8fb4' : '#a99bc0');
      }
      for (let k = 0, n = Math.round(R / 5); k < n; k++) { // roots dangling off the rim, and boulders on its flanks
        const a = k * 2.399, rr = R * (0.82 + 0.1 * ghash(k, R, 1)), l = 6 + 8 * ghash(R, k, 2);
        part(L, new THREE.ConeGeometry(0.35 + R * 0.006, l, 4).rotateX(Math.PI), '#8a6a5a', mat(Math.sin(a) * rr, -6.4 - l / 2, Math.cos(a) * rr, 0, 0.15 * Math.sin(a * 3), 0.15 * Math.cos(a * 3)));
        ball(L, '#9d8fb4', R * 0.05 + 0.6, Math.sin(a + 1) * R * 0.88, -7.6, Math.cos(a + 1) * R * 0.88);
      }
    };
    const tree = (L, px, pz, s = 1) => {
      cyl(L, '#8a6a4a', 0.4 * s, 0.6 * s, 3 * s, 6, px, 1.5 * s, pz);
      ball(L, '#6fcf7a', 2.6 * s, px, 4.6 * s, pz);
      ball(L, '#a8e88a', 1.7 * s, px + 0.7 * s, 6.2 * s, pz - 0.4 * s);
    };
    // A station house: a platform the cars dock over, posts, a back wall, a roof, and the cables running round to its
    // bull wheel. Its open end (+z) faces along the span.
    const station = (L, px, pz, ry, isl, roof) => {
      const sub = [];
      box(sub, '#d8c8b8', 16, 5, 13, 0, 2.5, 0);
      box(sub, '#b8a898', 16.4, 0.5, 13.4, 0, 5.1, 0);
      for (const sx of [-1, 1]) for (const sz of [-1, 1]) box(sub, '#8a5a4a', 1, 10.5, 1, sx * 7.6, 10.6, sz * 6.1);
      box(sub, '#fff0dc', 16, 10.5, 0.8, 0, 10.6, -6.3);
      box(sub, roof, 17.4, 0.8, 14.6, 0, 16.1, 0);
      pyr(sub, roof, 17.4, 14.6, 3.6, 0, 16.5, 0);
      for (const sx of [-1, 1]) cyl(sub, '#3a3a4a', 0.22, 0.22, 2.2, 5, sx * C.line, C.stationH, -1, 0, Math.PI / 2);
      moved(L, sub, px, pz, ry);
      boxes.push({ isl, x: px, z: pz, ry, hx: 8.7, hz: 7.3, y0: -6, y1: 20 });
    };
    // A little house, its door facing the plaza: lit windows, a roof, maybe a chimney (which smokes).
    const house = (L, GL, px, pz, ry, w, hh, d, k) => {
      const sub = [], gsub = [], rh = 3.6 + w * 0.12;
      box(sub, GONDOLA_WALLS[k % GONDOLA_WALLS.length], w, hh, d, 0, hh / 2, 0);
      box(sub, '#c8b8a8', w + 0.6, 0.6, d + 0.6, 0, 0.3, 0);
      pyr(sub, GONDOLA_ROOFS[k % GONDOLA_ROOFS.length], w + 1.2, d + 1.2, rh, 0, hh, 0);
      box(sub, '#6a4a3a', 1.5, 2.6, 0.3, 0, 1.3, d / 2 + 0.1);
      for (const sx of [-1, 1]) for (const sz of [-1, 1]) box(gsub, '#ffe9a0', 1.2, 1.2, 0.25, sx * w * 0.28, hh * 0.62, sz * (d / 2 + 0.1));
      if (k % 2) {
        box(sub, '#b06a5a', 1.1, 3, 1.1, w * 0.25, hh + 2.4, -d * 0.15);
        const cs = Math.cos(ry), sn = Math.sin(ry), lx = w * 0.25, lz = -d * 0.15;
        chimneys.push(new THREE.Vector3(px + lx * cs + lz * sn, hh + 4.2, pz - lx * sn + lz * cs));
      }
      moved(L, sub, px, pz, ry);
      moved(GL, gsub, px, pz, ry);
      boxes.push({ isl: 0, x: px, z: pz, ry, hx: w / 2 + 0.6, hz: d / 2 + 0.6, y0: -6, y1: hh + rh });
    };

    // ---- the hub ----
    const HL = [], HG = [], R = C.hubR, tz = -4;
    island(HL, R, C.hubDepth, 5);
    cyl(HL, '#e8dcc8', 12, 12, 0.3, 24, 0, 0.1, tz); // the plaza round the tower
    // The clock tower: a plinth, a tall shaft with two bands, a clock on each face, an open belfry and a blue spire.
    box(HL, '#d8c8b8', 11, 2, 11, 0, 1, tz);
    box(HL, '#fff0dc', 9, 24, 9, 0, 14, tz);
    box(HL, '#e8a24a', 9.6, 0.8, 9.6, 0, 14, tz);
    box(HL, '#e8a24a', 9.6, 0.8, 9.6, 0, 26.4, tz);
    const faces = [];
    for (let k = 0; k < 4; k++) {
      const ry = k * Math.PI / 2, nx = Math.sin(ry), nz = Math.cos(ry);
      cyl(HL, '#4a5a8a', 3.6, 3.6, 0.4, 24, nx * 4.6, 20, tz + nz * 4.6, ry, Math.PI / 2);
      cyl(HL, '#fffaf0', 3.1, 3.1, 0.4, 24, nx * 4.85, 20, tz + nz * 4.85, ry, Math.PI / 2);
      faces.push({ ry, x: nx * 5.1, z: tz + nz * 5.1 });
    }
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) box(HL, '#fff0dc', 1.4, 7, 1.4, sx * 3.8, 30.3, tz + sz * 3.8);
    box(HL, '#e8a24a', 10, 1, 10, 0, 34.3, tz);
    pyr(HL, '#6a8ae8', 10.4, 10.4, 10, 0, 34.8, tz);
    ball(HL, '#f2c23a', 0.8, 0, 45.4, tz);
    cyl(HL, '#f2c23a', 0.12, 0.12, 3, 4, 0, 47, tz);
    boxes.push({ isl: 0, x: 0, z: tz, ry: 0, hx: 5.5, hz: 5.5, y0: -6, y1: 45 });
    // The bell, which swings when a car docks.
    const bell = new THREE.Group();
    bell.position.set(0, 33.4, tz);
    hub.add(bell);
    const BL = [];
    cyl(BL, '#ffffff', 0.9, 2.1, 2.4, 12, 0, -1.9, 0);
    ball(BL, '#ffffff', 0.95, 0, -0.75, 0);
    merged(BL, M.bell, bell);
    // The clock's hands (one set per face).
    const handGeo = part([], new THREE.BoxGeometry(0.45, 1, 0.25).translate(0, 0.5, 0), '#2a2a3a');
    geos.push(handGeo);
    const hands = new THREE.InstancedMesh(handGeo, M.paint, 8);
    hands.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    hub.add(hands);
    insts.push(hands);
    // The stream from the pond to the rim, and the waterfall it pours over.
    const fa = C.fall, wx = Math.sin(fa) * (R - 1), wz = Math.cos(fa) * (R - 1), px0 = -16, pz0 = 20;
    cyl(HL, '#e8dcb0', 8.4, 8.4, 0.2, 18, px0, 0.06, pz0);
    cyl(HL, '#7fc8ee', 7, 7, 0.3, 18, px0, 0.14, pz0);
    {
      const dx = wx - px0, dz = wz - pz0, len = Math.hypot(dx, dz), ry = Math.atan2(dx, dz);
      box(HL, '#e8dcb0', 8, 0.2, len, px0 + dx / 2, 0.06, pz0 + dz / 2, ry);
      box(HL, '#7fc8ee', 6, 0.3, len, px0 + dx / 2, 0.14, pz0 + dz / 2, ry);
    }
    { // the stream widens into a basin as wide as the waterfall at the lip
      const bx = Math.sin(fa) * (R - 6.5), bz = Math.cos(fa) * (R - 6.5);
      box(HL, '#e8dcb0', C.fallW + 2, 0.2, 12, bx, 0.06, bz, fa);
      box(HL, '#7fc8ee', C.fallW, 0.3, 11, bx, 0.14, bz, fa);
      for (const sx of [-1, 1]) part(HL, new THREE.ConeGeometry(1, 8, 3).rotateY(sx * 0.3), '#7fc8ee', mat(bx + Math.cos(fa) * sx * 6, 0.14, bz - Math.sin(fa) * sx * 6, fa, Math.PI / 2)); // (flared in)
    }
    box(HG, '#f4fbff', C.fallW + 2, 0.7, 3, wx, 0.25, wz, fa); // foam at the lip
    // The stations, one for each span, at the rim.
    const spans = C.sats.map(([a, D, dy, r], k) => {
      const dx = Math.sin(a), dz = Math.cos(a), hx = dx * C.station, hz = dz * C.station, off = r - 8;
      station(HL, hx, hz, a, 0, GONDOLA_ROOFS[k + 1]);
      return { k, a, D, dy, r, dx, dz, nx: dz, nz: -dx, hx, hz, cx: dx * D, cz: dz * D, sx: dx * (D - off), sz: dz * (D - off), len: D - off - C.station,
        satY: dy, ay: C.stationH, by: dy + C.stationH, sag: (C.sag[0] + C.sag[1]) / 2, got: 0, prev: null, sat: null, flag: null };
    });
    // The town: houses round the plaza, clear of the tower, the stations and the stream, and trees between.
    const clearOf = (px, pz, gap) => {
      if (Math.hypot(px, pz - tz) < 13 + gap) return false;
      if (Math.hypot(px, pz) > R - 9 - gap * 0.5) return false;
      for (const s of spans) if (Math.hypot(px - s.hx, pz - s.hz) < 15 + gap) return false;
      const dx = wx - px0, dz = wz - pz0, u = Math.max(0, Math.min(1, ((px - px0) * dx + (pz - pz0) * dz) / (dx * dx + dz * dz)));
      if (Math.hypot(px - px0 - dx * u, pz - pz0 - dz * u) < 9 + gap) return false;
      return true;
    };
    const homes = [];
    for (let k = 0; k < 80 && homes.length < 10; k++) {
      const a = k * 2.399 + 0.7, rr = 18 + ((k * 7.3) % 30), px = Math.sin(a) * rr, pz = Math.cos(a) * rr;
      if (!clearOf(px, pz, 0) || homes.some((q) => Math.hypot(q[0] - px, q[1] - pz) < 12)) continue;
      homes.push([px, pz]);
      const w = 6 + 2 * ghash(k, 1, 3), d = 6 + 2 * ghash(k, 2, 3), hh = 5 + 2.5 * ghash(k, 3, 3);
      house(HL, HG, px, pz, Math.atan2(-px, -(pz - tz)), w, hh, d, homes.length);
    }
    for (let k = 0, n = 0; k < 120 && n < 14; k++) {
      const a = k * 1.7 + 0.2, rr = 14 + ((k * 11.7) % 40), px = Math.sin(a) * rr, pz = Math.cos(a) * rr;
      if (!clearOf(px, pz, -3) || homes.some((q) => Math.hypot(q[0] - px, q[1] - pz) < 8)) continue;
      tree(HL, px, pz, 0.9 + 0.4 * ghash(k, 5, 5));
      n++;
    }
    merged(HL, M.paint, hub);
    merged(HG, M.glow, hub);

    // ---- the waterfall: a wide sheet arcing off the lip and falling 200 m, fading into mist ----
    const fall = new THREE.Group();
    fall.position.set(wx, -0.3, wz);
    fall.rotation.y = fa;
    hub.add(fall);
    const sheet = new THREE.PlaneGeometry(1, 1, 6, 30), SP = sheet.attributes.position, cols = new Float32Array(SP.count * 4);
    for (let i = 0; i < SP.count; i++) {
      const cx = SP.getX(i), d = 0.5 - SP.getY(i), w = this.gondolaFallW(d);
      SP.setXYZ(i, cx * w * 2, -d * C.fallH, this.gondolaFallZ(d) + Math.sin(cx * 13) * 0.4);
      _col.set('#bfe6fa').lerp(_white, Math.min(1, d * 1.6));
      cols.set([_col.r, _col.g, _col.b, 0.72 * Math.min(1, Math.max(0, (1 - d) / 0.45))], i * 4);
    }
    sheet.setAttribute('color', new THREE.BufferAttribute(cols, 4));
    sheet.deleteAttribute('uv');
    geos.push(sheet);
    fall.add(new THREE.Mesh(sheet, M.fall));
    const bandGeo = new THREE.BoxGeometry(1, 2.2, 0.4), mistGeo = new THREE.IcosahedronGeometry(1, 1);
    geos.push(bandGeo, mistGeo);
    const bands = new THREE.InstancedMesh(bandGeo, M.foam, 14), mist = new THREE.InstancedMesh(mistGeo, M.mist, 7);
    for (const im of [bands, mist]) { im.frustumCulled = false; im.instanceMatrix.setUsage(THREE.DynamicDrawUsage); fall.add(im); insts.push(im); }

    // ---- the satellites ----
    for (const s of spans) {
      const L = [], GL = [], sat = new THREE.Group(), k = s.k, r = s.r, ox = s.dx, oz = s.dz, qx = s.nx, qz = s.nz;
      sat.position.set(s.cx, s.dy, s.cz);
      g.add(sat);
      s.sat = sat;
      island(L, r, r * C.satDepth, 3);
      const off = r - 8;
      station(L, -ox * off, -oz * off, s.a + Math.PI, k + 1, GONDOLA_ROOFS[k + 2]);
      const at = (u, v) => [ox * u + qx * v, oz * u + qz * v]; // u out from the hub, v across
      for (const [u, v] of [[6, -11], [-2, 13], [12, 6]]) tree(L, ...at(u, v), 0.9);
      if (k === 0) { // a windmill, its sails turning
        const [px, pz] = at(5, 3);
        cyl(L, '#fff4e0', 2.4, 3.4, 10, 8, px, 5, pz);
        part(L, new THREE.ConeGeometry(3, 3.5, 8), '#e86a6a', mat(px, 11.75, pz));
        boxes.push({ isl: k + 1, x: px, z: pz, ry: 0, hx: 3.4, hz: 3.4, y0: -6, y1: 13.5 });
        const sails = new THREE.Group(), SL = [];
        sails.position.set(px + ox * 3.4, 9, pz + oz * 3.4);
        sails.rotation.y = s.a;
        for (let b = 0; b < 4; b++) {
          const q = new THREE.BoxGeometry(1.4, 7.5, 0.2).translate(0, 4.4, 0).rotateZ(b * Math.PI / 2);
          part(SL, q, '#fffaf0');
          part(SL, new THREE.BoxGeometry(0.3, 8, 0.3).translate(0, 4, 0).rotateZ(b * Math.PI / 2), '#8a5a4a');
        }
        cyl(SL, '#8a5a4a', 0.6, 0.6, 0.8, 8, 0, 0, 0, 0, Math.PI / 2);
        const sm = merged(SL, M.paint, sails);
        sat.add(sails);
        s.sails = sm;
      } else if (k === 1) { // a little cafe under striped umbrellas
        for (const [u, v, c] of [[4, -3, '#e86a6a'], [9, 2, '#6a8ae8'], [3, 5, '#ffc83a']]) {
          const [px, pz] = at(u, v);
          cyl(L, '#f4f4f4', 0.12, 0.12, 3.2, 4, px, 1.6, pz);
          part(L, new THREE.ConeGeometry(2.4, 1.1, 8), c, mat(px, 3.5, pz));
          cyl(L, '#fffaf0', 1.1, 1.1, 0.15, 10, px, 1.1, pz);
        }
      } else { // a striped lighthouse with a lit lamp
        const [px, pz] = at(7, -2);
        cyl(L, '#fffaf0', 2.2, 2.8, 6, 10, px, 3, pz);
        cyl(L, '#e8524a', 1.9, 2.2, 6, 10, px, 9, pz);
        cyl(L, '#fffaf0', 1.7, 1.9, 4, 10, px, 14, pz);
        cyl(L, '#3a3a4a', 2.7, 2.7, 0.4, 12, px, 16.2, pz);
        cyl(GL, '#fff2a0', 1.5, 1.5, 2.4, 10, px, 17.6, pz);
        part(L, new THREE.ConeGeometry(2.2, 2.5, 10), '#e8524a', mat(px, 20, pz));
        boxes.push({ isl: k + 1, x: px, z: pz, ry: 0, hx: 2.8, hz: 2.8, y0: -6, y1: 21.5 });
      }
      { // a flag on a pole
        const [px, pz] = at(-4, -10);
        cyl(L, '#f4f4f4', 0.15, 0.15, 9, 5, px, 4.5, pz);
        const fg = part([], new THREE.PlaneGeometry(3.4, 2, 3, 1).translate(1.7, 0, 0), GONDOLA_CARS[k]);
        geos.push(fg);
        const flag = new THREE.Mesh(fg, M.flag);
        flag.position.set(px, 8, pz);
        sat.add(flag);
        s.flag = flag;
      }
      merged(L, M.paint, sat);
      merged(GL, M.glow, sat);
    }

    // ---- the bull wheels, the cables and the cars ----
    const WL = [];
    cyl(WL, '#5a5a6a', C.line + 0.3, C.line + 0.3, 0.6, 14, 0, 0, 0);
    for (let b = 0; b < 2; b++) box(WL, '#e8a24a', 2 * C.line + 0.4, 0.35, 0.7, 0, 0.35, 0, b * Math.PI / 2);
    const wheelGeo = mergeGeometries(WL);
    for (const q of WL) q.dispose();
    geos.push(wheelGeo);
    const wheels = new THREE.InstancedMesh(wheelGeo, M.paint, spans.length * 2);
    const cableGeo = new THREE.CylinderGeometry(0.35, 0.35, 1, 5);
    geos.push(cableGeo);
    const cables = new THREE.InstancedMesh(cableGeo, M.cable, spans.length * 2 * C.segs);
    const armGeo = part([], new THREE.BoxGeometry(0.26, 1.05, 0.26).translate(0, 0.5, 0), '#ffffff');
    geos.push(armGeo);
    const arms = new THREE.InstancedMesh(armGeo, M.paint, spans.length * 2 * 3);
    for (const im of [wheels, cables, arms]) { im.frustumCulled = false; im.instanceMatrix.setUsage(THREE.DynamicDrawUsage); g.add(im); insts.push(im); }
    const glassGeo = new THREE.BoxGeometry(3.5, 1.75, 4.5).translate(0, -4.45, 0);
    geos.push(glassGeo);
    const cars = [];
    let ai = 0;
    for (const s of spans) for (let j = 0; j < 2; j++) {
      const k = s.k, group = new THREE.Group(), swing = new THREE.Group(), L = [], paint = GONDOLA_CARS[(k + j) % GONDOLA_CARS.length];
      group.add(swing);
      g.add(group);
      box(L, '#3a3a4a', 1, 0.7, 2.2, 0, 0, 0); // the grip on the cable, its wheels, the hanger
      for (const sz of [-1, 1]) cyl(L, '#5a5a6a', 0.4, 0.4, 0.5, 8, 0, 0.3, sz * 0.7, 0, 0, Math.PI / 2);
      box(L, '#5a5a6a', 0.35, 3.2, 0.35, 0, -1.7, 0);
      box(L, paint, 3.9, 0.45, 4.9, 0, -3.4, 0); // the roof
      pyr(L, paint, 3.6, 4.6, 0.8, 0, -3.18, 0);
      box(L, '#5a5a6a', 3.7, 0.35, 4.7, 0, -6.7, 0); // the floor
      for (const sz of [-1, 1]) box(L, paint, 3.7, 1.25, 0.2, 0, -5.95, sz * 2.25);
      for (const sx of [-1, 1]) box(L, paint, 0.2, 1.25, 4.5, sx * 1.75, -5.95, 0);
      for (const sx of [-1, 1]) for (const sz of [-1, 1]) box(L, '#f4f4f4', 0.25, 3, 0.25, sx * 1.75, -5, sz * 2.25);
      const riders = [];
      for (const [rx, rz] of [[-0.9, 1.1], [0.8, 0.2], [-0.4, -1.2]]) { // the riders, each with an arm to wave
        const q = ai + riders.length, shirt = GONDOLA_SHIRTS[q % GONDOLA_SHIRTS.length];
        cyl(L, shirt, 0.42, 0.5, 1.5, 6, rx, -5.75, rz);
        ball(L, GONDOLA_SKINS[(q * 3 + 1) % GONDOLA_SKINS.length], 0.45, rx, -4.62, rz);
        if (q % 3 === 0) cyl(L, GONDOLA_ROOFS[q % GONDOLA_ROOFS.length], 0.48, 0.48, 0.25, 8, rx, -4.22, rz);
        arms.setColorAt(q, _col.set(shirt));
        riders.push({ x: rx, y: -5.15, z: rz, ph: ghash(q, 7, 7) * 6.28, a: -2.94 });
      }
      ai += riders.length;
      merged(L, M.paint, swing);
      swing.add(new THREE.Mesh(glassGeo, M.glass));
      const P = 2 * (s.len / C.speed + C.dwell);
      cars.push({ k, j, group, swing, riders, ph: k * 7 + j * P / 2, u: j, u0: j, acc: 0, th: 0, thv: 0, cheer: 0, cab: new THREE.Vector3() });
    }
    arms.instanceColor.needsUpdate = true;
    this.G.scene.add(g);
    this.gondola = { group: g, hub, geos, insts, boxes, chimneys, spans, cars, bell, hands, faces, fall, bands, mist, wheels, cables, arms,
      pos: g.position, yaw, wt: 0, hubY: 0, bumpT: 0, twangT: 0, bellK: 0, knocks: 0, twangs: 0, docks: 0, showers: 0,
      toured: false, showered: false, seen: false, fallPrev: null };
    this.gondolaFrame(this.gondola);
    for (const c of cars) this.gondolaCar(this.gondola, c);
    this.poseGondola(0, 0);
    return this.gondola;
  }

  // The waterfall's half width and how far out it has arced, d of the way down (0 at the lip, 1 at the bottom).
  gondolaFallW(d) { return GONDOLA.fallW / 2 * (1 + 0.6 * d); }
  gondolaFallZ(d) { return 1 + 19 * Math.sqrt(Math.max(0, d)); }

  // Where everything is now: the hub's and each satellite's bob, and each span's ends and sag (tight with its island
  // bobbed up, slack bobbed down).
  gondolaFrame(h) {
    const C = GONDOLA, t = h.wt;
    h.hubY = C.hubBob * Math.sin(t * 2 * Math.PI / C.hubBobT);
    h.hub.position.y = h.hubY;
    for (const s of h.spans) {
      const b = C.bob * Math.sin(t * 2 * Math.PI / C.bobT[s.k] + s.k * 2.1);
      s.satY = s.dy + b;
      s.sat.position.y = s.satY;
      s.sag = C.sag[1] + (C.sag[0] - C.sag[1]) * (b / C.bob + 1) / 2;
      s.ay = h.hubY + C.stationH;
      s.by = s.satY + C.stationH;
    }
  }

  // A point on line j (0 or 1) of a span, u of the way from the hub's station to the satellite's (the gondola's frame).
  gondolaLine(s, j, u, out) {
    const o = (j ? -1 : 1) * GONDOLA.line;
    return out.set(s.hx + (s.sx - s.hx) * u + s.nx * o, this.gondolaY(s, u), s.hz + (s.sz - s.hz) * u + s.nz * o);
  }

  // A span's cable height u of the way along: level out of each station's mouth, sagging between the two.
  gondolaY(s, u) {
    const m = GONDOLA.mouth, x = u * s.len, run = s.len - 2 * m;
    if (x <= m) return s.ay;
    if (x >= s.len - m) return s.by;
    const v = (x - m) / run;
    return s.ay + (s.by - s.ay) * v - s.sag * 4 * v * (1 - v);
  }

  // Where a car is along its span (0 docked at the hub, 1 at the satellite) and how hard it's speeding up along it. The
  // two cars on a span run opposite ways: when one leaves the hub, the other leaves the satellite.
  gondolaCar(h, c) {
    const C = GONDOLA, s = h.spans[c.k], T = s.len / C.speed, D = C.dwell, P = 2 * (T + D), k = Math.PI * Math.PI * s.len / (2 * T * T);
    let tau = ((h.wt + c.ph) % P + P) % P;
    if (tau < D) { c.u = 0; c.acc = 0; return; }
    tau -= D;
    if (tau < T) { const x = tau / T; c.u = 0.5 - 0.5 * Math.cos(Math.PI * x); c.acc = k * Math.cos(Math.PI * x); return; }
    tau -= T;
    if (tau < D) { c.u = 1; c.acc = 0; return; }
    const x = (tau - D) / T;
    c.u = 0.5 + 0.5 * Math.cos(Math.PI * x);
    c.acc = -k * Math.cos(Math.PI * x);
  }

  poseGondola(dt, dist) {
    const h = this.gondola, C = GONDOLA, t = h.wt;
    // The cables: each line a sagging curve in pieces, from station to station (drawn thicker far off, so they read).
    let ci = 0;
    const thick = Math.min(4, Math.max(1, dist / 250));
    for (const s of h.spans) for (let j = 0; j < 2; j++) {
      this.gondolaLine(s, j, 0, _a);
      for (let i = 1; i <= C.segs; i++) {
        this.gondolaLine(s, j, i / C.segs, _b);
        _dir.subVectors(_b, _a);
        const len = _dir.length();
        _qa.setFromUnitVectors(_Y, _dir.divideScalar(len || 1));
        _pos.addVectors(_a, _b).multiplyScalar(0.5);
        h.cables.setMatrixAt(ci++, _m4.compose(_pos, _qa, _s3.set(thick, len, thick)));
        _a.copy(_b);
      }
    }
    h.cables.instanceMatrix.needsUpdate = true;
    // The cars hang off their lines, swinging; the bull wheels turn as they go.
    for (const c of h.cars) {
      const s = h.spans[c.k];
      this.gondolaLine(s, c.j, c.u, c.group.position);
      c.group.rotation.y = s.a;
      c.swing.rotation.x = c.th;
      c.swing.rotation.z = 0.025 * Math.sin(t * 0.9 + c.ph);
    }
    for (let k = 0; k < h.spans.length; k++) {
      const s = h.spans[k], turn = h.cars[k * 2].u * s.len / (C.line + 0.3);
      _qa.setFromAxisAngle(_Y, turn);
      _pos.set(s.hx - s.dx * 2, s.ay, s.hz - s.dz * 2);
      h.wheels.setMatrixAt(k * 2, _m4.compose(_pos, _qa, _s3.set(1, 1, 1)));
      _qa.setFromAxisAngle(_Y, -turn);
      _pos.set(s.sx + s.dx * 2, s.by, s.sz + s.dz * 2);
      h.wheels.setMatrixAt(k * 2 + 1, _m4.compose(_pos, _qa, _s3));
    }
    h.wheels.instanceMatrix.needsUpdate = true;
    // The bell swings after a car docks.
    h.bell.rotation.z = Math.sin(t * 5.5) * 0.4 * h.bellK;
    h.bell.rotation.x = Math.sin(t * 4.1) * 0.12 * h.bellK;
    if (dist > C.near * 0.9) return; // far off, the rest is too small to see move
    // The riders wave at you when you're close, and at the other car as they pass it; they cheer when you go under.
    const L = this.archLocal(h, _local);
    let ai = 0;
    for (const c of h.cars) {
      const other = h.cars[c.k * 2 + 1 - c.j], meet = Math.abs(other.u - c.u) * h.spans[c.k].len < 20 && c.u > 0 && c.u < 1;
      const near = c.cab.distanceTo(L) < C.wave;
      c.group.updateMatrix();
      c.swing.updateMatrix();
      const sg = (L.x - c.cab.x) * h.spans[c.k].nx + (L.z - c.cab.z) * h.spans[c.k].nz < 0 ? -1 : 1; // which side of the car you're on
      for (const r of c.riders) {
        const want = c.cheer > 0 ? -0.25 + Math.sin(t * 11 + r.ph) * 0.3 : near || meet ? -0.55 + Math.sin(t * 8 + r.ph) * 0.45 : -2.94;
        r.a += (want - r.a) * Math.min(1, dt * 7);
        _m4.multiplyMatrices(c.group.matrix, c.swing.matrix);
        _m4b.makeRotationZ(r.a * sg).setPosition(r.x + 0.5 * sg, r.y, r.z); // the arm on your side
        h.arms.setMatrixAt(ai++, _m4.multiply(_m4b));
      }
    }
    h.arms.instanceMatrix.needsUpdate = true;
    // The clock keeps (fast) time: the minute hand goes round once a minute.
    for (let k = 0; k < h.faces.length; k++) {
      const f = h.faces[k];
      for (let n = 0; n < 2; n++) {
        const ang = n ? t * Math.PI * 2 / 60 : t * Math.PI * 2 / 720 + 1.3, len = n ? 2.6 : 1.7;
        _eu.set(0, f.ry, -ang);
        _m4.makeRotationFromEuler(_eu).scale(_s3.set(1, len, 1)).setPosition(f.x, 20, f.z);
        h.hands.setMatrixAt(k * 2 + n, _m4);
      }
    }
    h.hands.instanceMatrix.needsUpdate = true;
    // The flags flap; the windmill turns.
    for (const s of h.spans) {
      s.flag.rotation.y = Math.sin(t * 5 + s.k) * 0.35;
      if (s.sails) s.sails.rotation.z = -t * 0.8;
    }
    // Foam bands slide down the waterfall, widening as it falls; mist billows at its foot.
    for (let i = 0; i < h.bands.count; i++) {
      const d = ((t * 0.18 + i / h.bands.count + ghash(i, 1, 1) * 0.05) % 1) * 0.7;
      const ox = (ghash(i, 3, 3) - 0.5) * this.gondolaFallW(d) * 0.6, w = Math.min(this.gondolaFallW(d) * 2 - 2 * Math.abs(ox), this.gondolaFallW(d) * 2 * (0.55 + 0.4 * ghash(i, 2, 2))) * (1 - d / 0.8);
      _pos.set(ox, -d * C.fallH, this.gondolaFallZ(d) + 0.3);
      h.bands.setMatrixAt(i, _m4.compose(_pos, _qb.identity(), _s3.set(w, 1 + 3 * d, 1)));
    }
    h.bands.instanceMatrix.needsUpdate = true;
    for (let i = 0; i < h.mist.count; i++) {
      const a = i * 2.4 + t * 0.07, sc = 13 + 6 * Math.sin(t * 0.5 + i * 1.7);
      _pos.set(Math.sin(a) * 14, -C.fallH * (0.62 + 0.05 * (i % 3)) + Math.sin(t * 0.3 + i) * 3, this.gondolaFallZ(0.65) + Math.cos(a) * 8);
      h.mist.setMatrixAt(i, _m4.compose(_pos, _qb.identity(), _s3.set(sc, sc * 0.6, sc)));
    }
    h.mist.instanceMatrix.needsUpdate = true;
  }

  updateGondola(dt) {
    const G = this.G, p = G.player, C = GONDOLA;
    if (this.gondola && Math.hypot(this.gondola.pos.x - p.pos.x, this.gondola.pos.z - p.pos.z) > C.drop) this.dropGondola();
    if (!this.gondola && !G.terrain.stale && (this.gondolaT -= dt) <= 0) { this.gondolaT = 0.5; this.placeGondola(); }
    const h = this.gondola;
    if (!h) return;
    h.wt += dt;
    h.bumpT = Math.max(0, h.bumpT - dt);
    h.twangT = Math.max(0, h.twangT - dt);
    h.bellK = Math.max(0, h.bellK - dt * 0.35);
    const cs = Math.cos(h.yaw), sn = Math.sin(h.yaw);
    const world = (v, out) => out.set(h.pos.x + v.x * cs + v.z * sn, h.pos.y + v.y, h.pos.z - v.x * sn + v.z * cs);
    const dist = Math.hypot(h.pos.x - p.pos.x, h.pos.z - p.pos.z);
    if (!h.seen && dist < 650) {
      h.seen = true;
      if (!this.gondolaTip) { this.gondolaTip = true; G.ui.notify('The Sky Gondola! Skim under its cables (more with a cable car overhead) and fly through the waterfall.', 'info', 4, 1); }
    }
    this.gondolaFrame(h);
    // The cars: along their spans, swinging back as they speed up and forward as they slow down, swaying on after.
    for (const c of h.cars) {
      c.u0 = c.u;
      this.gondolaCar(h, c);
      c.cheer = Math.max(0, c.cheer - dt);
      const want = Math.max(-C.swingMax, Math.min(C.swingMax, c.acc / 9.8 * C.swing));
      c.thv += (C.swingW * C.swingW * (want - c.th) - 0.3 * C.swingW * c.thv) * dt;
      c.th += c.thv * dt;
      const s = h.spans[c.k];
      this.gondolaLine(s, c.j, c.u, c.cab);
      c.cab.x += s.dx * -5 * Math.sin(c.th);
      c.cab.z += s.dz * -5 * Math.sin(c.th);
      c.cab.y -= 5 * Math.cos(c.th);
      if (c.u === 0 && c.u0 > 0) { // docked at the hub: the bell rings
        h.docks++;
        h.bellK = 1;
        if (dist < 900) { const k = dist < 350 ? 1 : 0.45; G.audio?.tone?.(784, 1.1, { type: 'triangle', vol: 0.05 * k }); G.audio?.tone?.(988, 1.1, { type: 'triangle', vol: 0.03 * k }); }
      } else if (c.u === 1 && c.u0 < 1 && dist < 350) G.audio?.tone?.(1175, 0.5, { type: 'triangle', vol: 0.03 }); // and a ding at the far end
      else if (c.u0 === 0 && c.u > 0 && dist < 250) G.audio?.tone?.(220, 0.25, { type: 'square', vol: 0.025, slide: 60 }); // off it goes, with a clunk
    }
    // Smoke from the chimneys and spray at the waterfall's foot, when you're close enough to see them.
    if (dist < 500) {
      if (Math.random() < dt * 1.5) {
        const ch = h.chimneys[Math.floor(Math.random() * h.chimneys.length)];
        if (ch) G.fx.emit(world(_pos.set(ch.x, ch.y + h.hubY, ch.z), new THREE.Vector3()), 2, { colors: ['#f4f4f8', '#e0e0ea'], speed: 1.5, life: 2.5, size: 2.4, gravity: -2, drag: 1 });
      }
      if (Math.random() < dt * 2) {
        h.fall.updateWorldMatrix(true, false);
        G.fx.emit(h.fall.localToWorld(new THREE.Vector3(rand(-14, 14), -C.fallH * 0.55, this.gondolaFallZ(0.55))), 3, { colors: ['#ffffff', '#e8f6ff'], speed: 4, life: 1.6, size: 4, gravity: -1, drag: 1 });
      }
    }
    if (!p.dead && dist < C.collide) {
      const L = this.archLocal(h, _local), r = 2.5 * (p.sizeScale || 1);
      // Under a span: across it, 10 to 40 m under its cables, clear of both islands. +15 once, or +30 with a car near.
      for (const s of h.spans) {
        const ex = L.x - s.hx, ez = L.z - s.hz, u = (ex * s.dx + ez * s.dz) / s.len, side = ex * s.nx + ez * s.nz;
        if (s.prev != null && Math.sign(side) !== Math.sign(s.prev) && u > 0 && u < 1) {
          const below = this.gondolaY(s, u) - L.y;
          if (below >= C.under[0] && below <= C.under[1] && Math.hypot(L.x, L.z) > C.hubR + C.clear && Math.hypot(L.x - s.cx, L.z - s.cz) > s.r + C.clear) {
            const near = h.cars.filter((c) => c.k === s.k && Math.abs(c.u - u) * s.len < C.waveNear), want = near.length ? C.waveScore : C.underScore;
            const pop = p.pos.clone().setY(p.pos.y + 6);
            if (want > s.got) {
              G.score += want - s.got;
              G.fx.popText(pop, near.length ? `+${want - s.got} Wave to the riders!` : `+${want} Under the line!`);
              G.fx.emit(p.pos, 18, { colors: ['#ffffff', '#ffe9a0', '#bfe6fa'], speed: 9, life: 1, size: 1.6, drag: 0.7 });
              G.audio?.sparkle?.();
              s.got = want;
            }
            for (const c of near) c.cheer = 2.5;
            if (!h.toured && h.spans.every((q) => q.got > 0)) {
              h.toured = true;
              G.score += C.tourScore;
              G.fx.popText(pop.setY(pop.y + 4), `+${C.tourScore} Full line!`);
              G.fx.emit(p.pos, 30, { colors: GONDOLA_CARS.concat(['#ffffff']), speed: 14, life: 1.3, size: 2.2, drag: 0.6 });
              G.audio?.sparkle?.();
            }
          }
        }
        s.prev = side;
      }
      // Through the waterfall (its top 120 m): a shower. +30 once; a splash every time.
      {
        const fa = C.fall, cf = Math.cos(fa), sf = Math.sin(fa), fx = L.x - h.fall.position.x, fz = L.z - h.fall.position.z;
        const lx = fx * cf - fz * sf, lz = fx * sf + fz * cf, ly = L.y - h.hubY - h.fall.position.y, d = -ly / C.fallH;
        if (d > 0 && -ly < C.showerH && Math.abs(lx) < this.gondolaFallW(d) + r) {
          const side = lz - this.gondolaFallZ(d);
          if (h.fallPrev != null && Math.sign(side) !== Math.sign(h.fallPrev)) {
            h.showers++;
            G.fx.emit(p.pos, 40, { colors: ['#ffffff', '#e8f6ff', '#bfe6fa'], speed: 14, life: 1, size: 2.4, gravity: -8, drag: 0.6 });
            G.ui.flash?.('#d8f2ff', 0.25);
            G.audio?.tone?.(500, 0.6, { type: 'sine', vol: 0.04, slide: -320 });
            if (!h.showered) {
              h.showered = true;
              G.score += C.showerScore;
              G.fx.popText(p.pos.clone().setY(p.pos.y + 6), `+${C.showerScore} Shower!`);
              G.audio?.sparkle?.();
            }
          }
          h.fallPrev = side;
        } else h.fallPrev = null;
      }
      // The cables aren't solid: touch one and it twangs.
      for (const s of h.spans) {
        const ex = L.x - s.hx, ez = L.z - s.hz, u = (ex * s.dx + ez * s.dz) / s.len, side = ex * s.nx + ez * s.nz;
        if (u <= 0 || u >= 1 || Math.abs(side) > C.line + C.cableR + r) continue;
        const cy = this.gondolaY(s, u);
        for (let j = 0; j < 2; j++) {
          const o = j ? -C.line : C.line;
          if (Math.hypot(side - o, L.y - cy) < C.cableR + r && h.twangT <= 0) {
            h.twangT = 0.6; h.twangs++;
            G.audio?.tone?.(196, 0.6, { type: 'triangle', vol: 0.05, slide: 70 });
            G.fx.emit(p.pos, 8, { colors: ['#ffffff', '#e8e8f0'], speed: 6, life: 0.4, size: 1, drag: 1 });
          }
        }
      }
      // The islands, the buildings and the cars are solid: a knock, and you're shoved clear.
      let hit = false;
      const push = (mx, my, mz) => { p.pos.x += mx * cs + mz * sn; p.pos.z += -mx * sn + mz * cs; p.pos.y += my; L.x += mx; L.y += my; L.z += mz; hit = true; };
      const isle = (cx, cy, cz, R, depth) => { // a grass top and earth band, then a rock cone tapering to a point
        const dx = L.x - cx, dz = L.z - cz, rho = Math.hypot(dx, dz), yy = L.y - cy;
        if (yy > r || yy < -6.6 - depth - r || rho > R * 1.1 + r) return;
        const rr = yy > -6.6 ? R : R * 0.93 * 1.1 * Math.max(0, 1 - (-6.6 - yy) / depth);
        if (rho > rr + r) return;
        const up = r - yy, out = rr + r - rho;
        if (yy > -6.6 && up < out) push(0, up, 0); // up onto the deck
        else if (rho > 1e-3) push(dx / rho * out, 0, dz / rho * out); // or out the side of the rock
        else push(out, 0, 0);
      };
      isle(0, h.hubY, 0, C.hubR, C.hubDepth);
      for (const s of h.spans) isle(s.cx, s.satY, s.cz, s.r, s.r * C.satDepth);
      for (const b of h.boxes) {
        const s = b.isl ? h.spans[b.isl - 1] : null, iy = s ? s.satY : h.hubY, yy = L.y - iy;
        if (yy < b.y0 - r || yy > b.y1 + r) continue;
        const dx = L.x - (s ? s.cx : 0) - b.x, dz = L.z - (s ? s.cz : 0) - b.z, c = Math.cos(b.ry), sb = Math.sin(b.ry);
        const bx = dx * c - dz * sb, bz = dx * sb + dz * c; // into the box's own frame
        const ex = b.hx + r - Math.abs(bx), ez = b.hz + r - Math.abs(bz), ey = b.y1 + r - yy;
        if (ex <= 0 || ez <= 0) continue;
        if (ey < ex && ey < ez) push(0, ey, 0);
        else if (ex < ez) { const m = Math.sign(bx || 1) * ex; push(m * c, 0, -m * sb); }
        else { const m = Math.sign(bz || 1) * ez; push(m * sb, 0, m * c); }
      }
      for (const c of h.cars) {
        const dx = L.x - c.cab.x, dy = L.y - c.cab.y, dz = L.z - c.cab.z, d = Math.hypot(dx, dy, dz), rad = C.carR + r;
        if (d >= rad) continue;
        const m = (rad - d) / (d || 1);
        push(d > 1e-3 ? dx * m : 0, d > 1e-3 ? dy * m : rad, d > 1e-3 ? dz * m : 0);
      }
      if (hit && h.bumpT <= 0) {
        h.bumpT = C.bumpEvery; h.knocks++;
        p.damage(C.dmg);
        G.audio?.tone?.(140, 0.3, { type: 'square', vol: 0.06, slide: -40 });
        G.fx.emit(p.pos, 14, { colors: ['#c8b8d8', '#8fdc7a', '#ffffff'], speed: 10, life: 0.7, size: 1.6, drag: 0.8 });
      }
    } else {
      for (const s of h.spans) s.prev = null;
      h.fallPrev = null;
    }
    if (dist < C.drop) this.poseGondola(dt, dist);
  }
  // ---- Hollow Peaks: the Sleeping Giant -----------------------------------------------------------------------------
  get giantInfo() { return this.giant; }

  dropGiant() {
    if (!this.giant) return;
    this.G.scene.remove(this.giant.group);
    for (const geo of new Set(this.giant.geos)) geo.dispose();
    for (const im of this.giant.insts) im.dispose(); // their instance buffers
    for (const m of this.giant.mats) m.dispose(); // the snore puffs' own materials
    this.giant = null;
  }

  // The jaw's opening (m) at time t in its cycle: resting, a yawn, shut, open again.
  giantGap(t) {
    const C = GIANT, [rest, yawn] = C.gaps, e = (a, b, u) => a + (b - a) * u * u * (3 - 2 * u);
    t = ((t % C.cycle) + C.cycle) % C.cycle;
    if (t < 9) return rest;
    if (t < 11.5) return e(rest, yawn, (t - 9) / 2.5);
    if (t < 14) return yawn;
    if (t < 17) return e(yawn, 0, (t - 14) / 3);
    if (t < 18.5) return 0;
    return e(0, rest, (t - 18.5) / 1.5);
  }

  // The mound's top at (x, z) over the base: a dome round its middle, falling to 70 m under the base at its rim.
  giantMound(x, z) {
    const C = GIANT, q = 1 - (x * x + (z - C.moundZ) ** 2) / (C.foot * C.foot);
    return q > 0 ? -70 + 110 * Math.sqrt(q) : -70;
  }

  // Ahead of you, facing you, on a mountainside: the ground under its mound rises no more than a little over its base,
  // and there's open air in front of its mouth and behind its nape.
  placeGiant() {
    const G = this.G, p = G.player, f = p.forward.clone().setY(0), C = GIANT;
    if (f.lengthSq() < 1e-6) f.set(0, 0, -1);
    f.normalize();
    // The peaks are rough, so only the ground under its head has to sit low; the hills may bury its shoulders and
    // the rim of its mound. Each quarter second it tries a few spots and keeps the best yet; past "relax" tries
    // it takes rougher ground, and past twice that the best spot it's seen (with its way through still clear),
    // if that's still ahead of you.
    const miss = this.giantMiss || 0, relaxed = miss >= C.relax, poke = C.poke[relaxed ? 1 : 0], front = C.front[relaxed ? 1 : 0];
    const inn = new Array(12), hs = new Array(27);
    const spot = (x, z) => {
      const yaw = Math.atan2(p.pos.x - x, p.pos.z - z), cs = Math.cos(yaw), sn = Math.sin(yaw); // its +z faces you
      const ground = (lx, lz) => G.terrain.surfaceHeight(x + lx * cs + lz * sn, z - lx * sn + lz * cs);
      inn[0] = ground(0, C.moundZ); inn[1] = ground(0, 40); inn[2] = ground(-90, 20); inn[3] = ground(90, 20);
      for (let k = 0; k < 8; k++) inn[4 + k] = ground(Math.sin(k * 0.785) * C.foot * 0.5, C.moundZ + Math.cos(k * 0.785) * C.foot * 0.5);
      for (let k = 0; k < 12; k++) hs[k] = inn[k];
      for (let k = 0; k < 15; k++) hs[12 + k] = ground(Math.sin(k * 0.419) * C.foot, C.moundZ + Math.cos(k * 0.419) * C.foot);
      hs.sort((a, b) => a - b);
      let y = hs[16];
      let top = -1e9; for (let k = 0; k < 12; k++) top = Math.max(top, inn[k]);
      for (let gx = -90; gx <= 90; gx += 45) for (let gz = -100; gz <= 35; gz += 45) top = Math.max(top, ground(gx, gz)); // no spire through its head
      let fr = -1e9; for (let lz = C.napeZ - 10; lz <= C.frontLen; lz += 10) for (const lx of [-30, 0, 30]) fr = Math.max(fr, ground(lx, lz));
      let bk = -1e9; for (let lz = -110; lz >= -300; lz -= 10) bk = Math.max(bk, ground(0, lz));
      let ch = -1e9; for (const [lx, lz] of C.chinAt) ch = Math.max(ch, ground(lx, lz)); // under its chin, where its beard falls
      // A rise in front of its mouth or behind its nape lifts the whole head (on a taller mound) rather than block it.
      y += Math.min(C.lift, Math.max(0, fr - (y + C.throat[1] - front), bk - (y + C.throat[1] - C.back), ch - (y + C.chinClear)));
      if (y < G.world.seaLevel + 15 || y + 260 > 1000) return null;
      // How far each part pokes over its limit (0 = fine): the best spot is the one that pokes least.
      // The way through must always be clear; only the ground round its head may be rougher on a spot kept as the best.
      const way = Math.max(0, fr - (y + C.throat[1] - front)) + Math.max(0, bk - (y + C.throat[1] - C.back)) + Math.max(0, ch - (y + C.chinClear));
      const over = Math.max(0, top - y - poke) + way;
      // From where you are, its face should show over the ridges (a little hidden is fine on a spot kept as the best).
      let hid = 0;
      for (let u = 0.3; u < 0.96; u += 0.08) {
        const fx = x + 60 * sn, fz = z + 60 * cs, gy = G.terrain.surfaceHeight(p.pos.x + (fx - p.pos.x) * u, p.pos.z + (fz - p.pos.z) * u);
        hid = Math.max(hid, gy - (p.pos.y + (y + 170 - p.pos.y) * u));
      }
      let tun = false;
      if (!relaxed) { // clear of the land's own tunnels under its head (they'd come out through its face)
        const cx = x + C.moundZ * sn, cz = z + C.moundZ * cs;
        for (const t of tunnelsNear(cx, cz, C.foot + 400)) if (Math.hypot(cx - t.ox, cz - t.oz) < t.r + C.foot * 0.5 + 20) { tun = true; break; }
      }
      return { x, y, z, yaw, low: hs[0] - y, ground, way, over: over + (tun ? 1 : 0) + (hid > 0 ? 1 + hid / 100 : 0) };
    };
    let best = this.giantBest;
    for (let tries = 0; tries < C.tries; tries++) {
      const d = rand(C.near, C.far), sd = rand(-0.25, 0.25) * d;
      const s = spot(p.pos.x + f.x * d - f.z * sd, p.pos.z + f.z * d + f.x * sd);
      if (!s) continue;
      if (s.over === 0) { this.giantMiss = 0; this.giantBest = null; return this.buildGiant(s.x, s.y, s.z, s.yaw, s.low, s.ground); }
      if (s.way === 0 && (!best || s.over < best.over)) best = { over: s.over, x: s.x, z: s.z }; // kept as a place, not a promise
    }
    this.giantBest = best;
    this.giantMiss = miss + 1;
    if (this.giantMiss >= 2 * C.relax && best) {
      this.giantBest = null;
      const dx = best.x - p.pos.x, dz = best.z - p.pos.z, d = Math.hypot(dx, dz);
      const s = d > C.near - 150 && d < C.far + 150 && dx * f.x + dz * f.z > 0.8 * d ? spot(best.x, best.z) : null;
      if (s && s.way === 0) { this.giantMiss = 0; return this.buildGiant(s.x, s.y, s.z, s.yaw, s.low, s.ground); }
    }
    return null;
  }

  buildGiant(x, y, z, yaw, low, ground) {
    const C = GIANT, lam = (c, o = {}) => new THREE.MeshLambertMaterial({ color: c, flatShading: true, ...o });
    const M = (this.giantMats ||= {
      paint: lam('#ffffff', { vertexColors: true }), // the stone, the moss, the pines: one mesh, coloured per piece
      glow: new THREE.MeshBasicMaterial({ vertexColors: true }), // the glow-worms in its throat
      bird: lam('#f4f2ec'),
      wing: lam('#d8d4ca', { side: THREE.DoubleSide }),
    });
    const g = new THREE.Group(), geos = [], insts = [], mats = [], pines = [];
    g.position.set(x, y, z);
    g.rotation.y = yaw;
    const S = [], E = [], J = [], GL = [], LID = [[], []], LOW = [[], []], NOS = [];
    // A piece: non-indexed, coloured, moved into place, ready to merge with the rest of its mesh.
    const part = (list, geo, color, m) => {
      const q = geo.index ? geo.toNonIndexed() : geo;
      if (q !== geo) geo.dispose();
      if (q.attributes.uv) q.deleteAttribute('uv');
      if (q.attributes.normal) q.deleteAttribute('normal');
      if (m) q.applyMatrix4(m);
      _col.set(color);
      const n = q.attributes.position.count, c = new Float32Array(n * 3);
      for (let i = 0; i < n; i++) { c[i * 3] = _col.r; c[i * 3 + 1] = _col.g; c[i * 3 + 2] = _col.b; }
      q.setAttribute('color', new THREE.BufferAttribute(c, 3));
      list.push(q);
      return q;
    };
    const mat = (px, py, pz, ry = 0, rx = 0, rz = 0, sx = 1, sy = 1, sz = 1) => { _eu.set(rx, ry, rz); return _m4.makeRotationFromEuler(_eu).scale(_s3.set(sx, sy, sz)).setPosition(px, py, pz); };
    // Rock: a blob, jittered by a fixed hash of where each corner is (so the faces still meet), shaded a little per face.
    const rock = (L, colors, rx, ry, rz, px, py, pz, detail = 2, j = 0.12, moss = 0) => {
      const q = new THREE.IcosahedronGeometry(1, detail), P = q.attributes.position; // (already non-indexed)
      for (let i = 0; i < P.count; i++) {
        const a = P.getX(i), b = P.getY(i), c = P.getZ(i), k = 1 + (ghash(Math.round(a * 1e3), Math.round(b * 1e3), Math.round(c * 1e3) + rx) - 0.5) * j;
        P.setXYZ(i, a * k * rx + px, b * k * ry + py, c * k * rz + pz);
      }
      const g2 = part(L, q, colors[0]), col = g2.attributes.color, Q = g2.attributes.position;
      for (let i = 0; i < Q.count; i += 3) { // per face: a stone shade, or moss where it faces up
        const cy = (Q.getY(i) + Q.getY(i + 1) + Q.getY(i + 2)) / 3 - py, h = ghash(i, rx, ry);
        _col.set(moss && cy > ry * (0.55 - 0.3 * h) ? (h > 0.5 ? '#5f8a3a' : '#7aa04a') : colors[Math.floor(h * colors.length) % colors.length]);
        for (let k = 0; k < 3; k++) col.setXYZ(i + k, _col.r, _col.g, _col.b);
      }
      return g2;
    };
    const box = (L, c, w, hh, d, px, py, pz, ry = 0, rx = 0) => part(L, new THREE.BoxGeometry(w, hh, d), c, mat(px, py, pz, ry, rx));
    const cyl = (L, c, r0, r1, hh, segs, px, py, pz, ry = 0, rx = 0, rz = 0) => part(L, new THREE.CylinderGeometry(r0, r1, hh, segs), c, mat(px, py, pz, ry, rx, rz));
    const pine = (px, py, pz, hh, solid) => {
      cyl(S, '#6a4a30', hh * 0.05, hh * 0.07, hh * 0.3, 5, px, py + hh * 0.12, pz);
      cyl(S, '#3f6a3a', 0, hh * 0.3, hh * 0.55, 7, px, py + hh * 0.5, pz);
      cyl(S, '#4f7d44', 0, hh * 0.22, hh * 0.4, 7, px, py + hh * 0.75, pz);
      if (solid) pines.push({ x: px, y: py, z: pz, h: hh, r: hh * 0.3 });
    };
    const merged = (list, material, parent) => {
      if (!list.length) return null;
      const geo = mergeGeometries(list);
      for (const q of list) q.dispose();
      if (!geo) return null; // (can't happen: every piece is made the same way)
      geo.computeVertexNormals();
      geos.push(geo);
      const m = new THREE.Mesh(geo, material);
      parent.add(m);
      return m;
    };
    const [hx, hy, hz] = C.head, [ax, ay, az] = C.headR, [tw, tf, tr] = C.throat;
    // The head: a big jittered egg of stone, the throat and the mouth cut out of it, mossy on top, a forest for hair.
    {
      const q0 = new THREE.SphereGeometry(1, 72, 48), q = q0.toNonIndexed(), P = q.attributes.position, keep = [];
      q0.dispose();
      for (let i = 0; i < P.count; i++) {
        const a = P.getX(i), b = P.getY(i), c = P.getZ(i), k = 1 + (ghash(Math.round(a * 1e3), Math.round(b * 1e3), Math.round(c * 1e3)) - 0.5) * 0.05;
        P.setXYZ(i, hx + a * ax * k, hy + b * ay * k, hz + c * az * k);
      }
      for (let i = 0; i < P.count; i += 3) { // drop the faces in the throat's way, front and back
        const cx = (P.getX(i) + P.getX(i + 1) + P.getX(i + 2)) / 3, cy = (P.getY(i) + P.getY(i + 1) + P.getY(i + 2)) / 3, cz = (P.getZ(i) + P.getZ(i + 1) + P.getZ(i + 2)) / 3;
        if (cy > tf - 2 && cy < tr + 2 && Math.abs(cx) < (cz > 0 ? C.mouthW : tw) + 1) continue;
        for (let k = 0; k < 3; k++) keep.push(P.getX(i + k), P.getY(i + k), P.getZ(i + k));
      }
      const head = new THREE.BufferGeometry();
      head.setAttribute('position', new THREE.Float32BufferAttribute(keep, 3));
      q.dispose();
      const col = part(S, head, GIANT_STONE[0]).attributes.color, Q = head.attributes.position;
      for (let i = 0; i < Q.count; i += 3) {
        const cy = (Q.getY(i) + Q.getY(i + 1) + Q.getY(i + 2)) / 3, h = ghash(i, 7, 3);
        _col.set(cy > hy + ay * 0.72 ? (h > 0.5 ? '#6f9a3f' : '#5f8a3a') : cy > hy + ay * (0.55 + 0.12 * h) && h > 0.6 ? '#7aa04a' : GIANT_STONE[Math.floor(h * 4)]);
        for (let k = 0; k < 3; k++) col.setXYZ(i + k, _col.r, _col.g, _col.b);
      }
    }
    // Its hair: pines over the crown (a golden spiral round its top), sunk a little into the moss.
    for (let k = 0; k < 40; k++) {
      const u = 0.12 + 0.62 * (k + 0.5) / 40, a = k * 2.399, sy = Math.cos(u), sr = Math.sin(u);
      const px = hx + Math.sin(a) * sr * ax, pz = hz + Math.cos(a) * sr * az, py = hy + sy * ay - 2;
      pine(px, py, pz, 10 + 12 * ghash(k, 1, 9), true);
    }
    // The face, kindly: soft arched brows (mossy, nests on them), round rosy cheeks, a button nose, ears, a smile and
    // two big front teeth.
    const blob = (L, c, px, py, pz, sx2, sy2, sz2, rz = 0) => part(L, new THREE.IcosahedronGeometry(1, 2), c, mat(px, py, pz, 0, 0, rz, sx2, sy2, sz2));
    for (const sx of [-1, 1]) {
      part(S, new THREE.TorusGeometry(40, 4.5, 6, 14, Math.PI * 0.45), GIANT_STONE[1], mat(sx * 40, 177, 40, 0, 0, Math.PI * 0.275, 1, 1, 2.4)); // a brow, a soft arch
      part(S, new THREE.TorusGeometry(41.5, 2.5, 4, 14, Math.PI * 0.4), '#6f9a3f', mat(sx * 40, 177, 41, 0, 0, Math.PI * 0.3, 1, 1, 3.6)); // moss along its top
      rock(S, GIANT_STONE, 30, 26, 20, sx * 60, 146, 28, 2, 0.06); // a round cheek
      blob(S, '#e3a08c', sx * 64, 148, 45, 17, 11, 4); // and its blush
      rock(S, GIANT_STONE, 12, 30, 20, sx * 96, 165, -20, 2, 0.12);
      rock(S, ['#a8826a'], 7, 18, 10, sx * 100, 165, -16, 1, 0.1); // the ear's hollow
    }
    blob(S, '#d6a48a', 0, 166, 64, 22, 20, 20); // a round button nose
    rock(S, ['#c4806e'], 40, 6, 8, 0, tr + 5, C.lipZ - 1, 2, 0.05); // the upper lip
    for (const sx of [-1, 1]) {
      blob(S, '#c4806e', sx * 41, tr - 2, C.lipZ - 3, 8, 6, 7, sx * 0.6); // the corners of its smile, turned up
      blob(S, '#c4a27f', sx * 50, tr + 4, C.lipZ - 4, 9, 7, 6); // and the dimples' rise beside them
      box(S, '#fbf6ea', 10, 6, 4, sx * 6, tr - 3, C.lipZ + 1); // a big front tooth
    }
    rock(NOS, ['#7a4a3c'], 5, 4, 3, -8, 0, 0, 1, 0.1);
    rock(NOS, ['#7a4a3c'], 5, 4, 3, 8, 0, 0, 1, 0.1);
    // The throat: a tunnel through the head, its floor a tongue, glow-worms on its roof; boulders round the nape's mouth.
    {
      const z0 = C.napeZ - 16, z1 = C.lipZ - 6, len = z1 - z0, zc = (z0 + z1) / 2;
      // Its floor stops just behind the jaw (the jaw, and the tongue riding on it, are the mouth's floor from there),
      // with the gullet's wall going down under its edge, so nothing still and nothing moving ever cut through each other.
      const fz1 = -7, flen = fz1 - z0;
      box(S, '#9a5a50', tw * 2, 4, flen, 0, tf - 2, (z0 + fz1) / 2);
      box(S, '#7a4a42', tw * 2, 40, 4, 0, tf - 20, fz1 - 2);
      rock(S, ['#b86e62'], tw * 0.6, 3.5, flen * 0.4, 0, tf + 0.5, (z0 + fz1) / 2, 1, 0.03); // the back of its tongue
      box(S, '#4a4038', tw * 2 + 8, 4, len, 0, tr + 2, zc);
      for (const sx of [-1, 1]) box(S, '#4a4038', 4, tr - tf + 8, len, sx * (tw + 2), (tf + tr) / 2, zc);
      for (let k = 0; k < 34; k++) part(GL, new THREE.IcosahedronGeometry(0.5 + 0.4 * ghash(k, 2, 1), 0), k % 3 ? '#bff7c8' : '#e8ffb0', mat((ghash(k, 5, 5) - 0.5) * tw * 1.8, tr - 0.5, z0 + 6 + (len - 12) * ghash(k, 8, 1)));
      for (let k = 0; k < 14; k++) { // the rim of the cave mouth at the back of its head
        const u = k / 14, px = u < 0.5 ? -tw - 3 + (tw * 2 + 6) * (u * 2) : (u < 0.75 ? tw + 3 : -tw - 3), py = u < 0.5 ? tr + 4 : tf - 4 + (tr - tf + 8) * ((u % 0.25) * 4);
        rock(S, GIANT_STONE, 7 + 3 * ghash(k, 3, 3), 6, 6, px, py, C.napeZ - 6 - 4 * ghash(k, 1, 4), 1, 0.25);
      }
    }
    // Its shoulders, sunk in the hills either side, and the mound it all grows out of (a rock skirt under it), pines
    // over them (none in front of its face).
    for (const sx of [-1, 1]) {
      rock(S, GIANT_STONE, 80, 80, 70, sx * 150, 30, -60, 3, 0.1, 1);
      for (let k = 0; k < 6; k++) {
        const a = k * 1.05 + sx, rr = 18 + 40 * ghash(k, sx, 2), px = sx * 150 + Math.sin(a) * rr, pz = -60 + Math.cos(a) * rr * 0.8;
        pine(px, 30 + 80 * Math.sqrt(Math.max(0.05, 1 - (rr / 80) ** 2)) - 3, pz, 12 + 10 * ghash(k, sx, 7), false);
      }
    }
    {
      const q0 = new THREE.SphereGeometry(1, 48, 16, 0, Math.PI * 2, 0, Math.PI / 2), q = q0.toNonIndexed(), P = q.attributes.position;
      q0.dispose();
      for (let i = 0; i < P.count; i++) {
        const a = P.getX(i), b = P.getY(i), c = P.getZ(i), k = 1 + (ghash(Math.round(a * 1e3), Math.round(b * 1e3), Math.round(c * 1e3) + 5) - 0.5) * 0.06 * Math.min(1, b * 4);
        P.setXYZ(i, a * C.foot * k, -70 + b * 110 * (b > 0.01 ? k : 1), C.moundZ + c * C.foot * k);
      }
      const col = part(S, q, '#7a9a4a').attributes.color;
      for (let i = 0; i < P.count; i += 3) {
        const cy = (P.getY(i) + P.getY(i + 1) + P.getY(i + 2)) / 3, h = ghash(i, 4, 4);
        _col.set(cy > -40 + 30 * h ? (h > 0.5 ? '#7a9a4a' : '#6a8a40') : h > 0.5 ? '#b8956f' : '#a8875f');
        for (let k = 0; k < 3; k++) col.setXYZ(i + k, _col.r, _col.g, _col.b);
      }
      const skirt = Math.max(10, -70 - (low - 70));
      { // a scree slope, flaring out as it falls, stone with patches of moss
        const q = part(S, new THREE.CylinderGeometry(C.foot, C.foot + C.flare * skirt, skirt, 48, 4, true), '#a8875f', mat(0, -70 - skirt / 2, C.moundZ));
        const P = q.attributes.position, cl = q.attributes.color;
        for (let i = 0; i < P.count; i++) {
          const px = P.getX(i), py = P.getY(i), pz = P.getZ(i), j = 1 + 0.06 * (ghash(Math.round(px), Math.round(py), Math.round(pz)) - 0.5);
          if (py < -71) P.setXYZ(i, px * j, py, C.moundZ + (pz - C.moundZ) * j);
        }
        for (let i = 0; i < P.count; i += 3) {
          _col.set(GIANT_STONE[Math.floor(ghash(i, 7, 3) * 4) % 4]);
          if ((P.getY(i) + P.getY(i + 1) + P.getY(i + 2)) / 3 > -95 && ghash(i, 3, 1) > 0.5) _col.set('#6a8a40');
          for (let k = 0; k < 3; k++) cl.setXYZ(i + k, _col.r, _col.g, _col.b);
        }
      }
      for (let k = 0; k < 34; k++) {
        const a = k * 2.399, rr = C.foot * (0.45 + 0.5 * ghash(k, 3, 8)), px = Math.sin(a) * rr, pz = C.moundZ + Math.cos(a) * rr;
        if (Math.abs(px) < 75 && pz > -60) continue; // keep its face and the way in clear
        if (Math.hypot(Math.abs(px) - 150, pz + 60) < 75) continue; // and its shoulders
        pine(px, this.giantMound(px, pz) - 2, pz, 12 + 12 * ghash(k, 6, 1), false);
      }
      for (let k = 0; k < 12; k++) { // boulders strewn round its foot
        const a = k * 2.1 + 0.5, rr = C.foot * (0.7 + 0.25 * ghash(k, 9, 9)), px = Math.sin(a) * rr, pz = C.moundZ + Math.cos(a) * rr;
        rock(S, GIANT_STONE, 8 + 8 * ghash(k, 1, 1), 6 + 5 * ghash(k, 2, 2), 8 + 6 * ghash(k, 3, 3), px, this.giantMound(px, pz) + 2, pz, 1, 0.3, 1);
      }
      // The neck, where the beard hollow ends.
      cyl(S, '#b8946f', 56, 62, tf + 70, 16, 0, (tf - 70) / 2, C.neckZ);
    }
    // The floor under its chin (the highest ground there), with a little flower meadow round it.
    let poolY = -Infinity;
    for (const [px, pz] of [[0, 62], [26, 62], [-26, 62], [0, 36], [0, 88]]) poolY = Math.max(poolY, this.giantMound(px, pz), ground(px, pz) - y);
    poolY += 1;
    for (let k = 0; k < 14; k++) {
      const a = -1.6 + 3.2 * k / 13, rr = 40 + 14 * ghash(k, 4, 4), px = Math.sin(a) * rr, pz = C.beardZ + Math.cos(a) * rr;
      const fy = Math.max(this.giantMound(px, pz), ground(px, pz) - y);
      rock(S, ['#5f8a3a', '#6f9a3f'], 12, 7, 12, px, fy + 3, pz, 1, 0.25);
      rock(S, [['#f4a6c0', '#ffd34d', '#ffffff', '#c9a0f0'][k & 3]], 6, 3, 6, px, fy + 9, pz, 1, 0.3);
    }
    // The jaw: the chin, the lower lip and its teeth, built with the lip's top at 0; it rides up and down.
    rock(J, GIANT_STONE, 48, 29, 32, 0, -29, 28, 2, 0.08);
    rock(J, ['#c09c78', '#b8946f'], 40, 10, 14, 0, -50, 44, 2, 0.1, 1); // the chin's point, mossy underneath
    rock(J, ['#c4806e'], 40, 7, 8, 0, -6, C.lipZ + 1, 2, 0.06); // the lower lip, curving up at its ends into the smile
    for (const sx of [-1, 1]) blob(J, '#c4806e', sx * 33, -1, C.lipZ, 10, 6, 7, sx * 0.45);
    // Its tongue, lying along the top of the jaw (so it moves with it): four soft pink pads, each set on the jaw's curve
    // and tilted with it, no higher than its lower lip.
    for (const [tz, tsx, tsy, tsz] of [[8, 14, 2.2, 6], [16, 16, 2.5, 6], [25, 17, 2.5, 6], [34, 15, 2, 6]]) {
      const u = (tz - 28) / 32, rt = Math.sqrt(1 - u * u);
      part(J, new THREE.IcosahedronGeometry(1, 2), '#cf7a6c', mat(0, -29 + 29 * rt + 0.4 * tsy, tz, 0, Math.atan(29 * u / (32 * rt)), 0, tsx, tsy, tsz));
    }
    // The back of the mouth rides with the jaw too: a dark tray with a back wall and sides behind its rock, so when it
    // drops you look down into the mouth, never through the head. It stays half a metre clear of the throat's floor.
    box(J, '#7a4a42', 56, 23, 1, 0, -23.5, -6);
    for (const sx of [-1, 1]) box(J, '#7a4a42', 1, 25, 16.5, sx * 28.5, -22.5, 1.75);
    box(J, '#7a4a42', 56, 1, 16.5, 0, -34, 1.75);
    for (let k = 0; k < 10; k++) part(J, new THREE.ConeGeometry(1.2, 6 + 6 * ghash(k, 4, 2), 4).rotateX(Math.PI), '#5f8a3a', mat(-36 + k * 8, -56, 50 + 6 * ghash(k, 2, 7))); // moss dangling off it
    // The eyes: whites, blue irises and pupils, in their own frame so they can look about; heavy stone lids.
    const eyes = [];
    for (let s = 0; s < 2; s++) {
      const sx = s ? 1 : -1, EB = [];
      part(EB, new THREE.SphereGeometry(14, 16, 12), '#f0ece0');
      part(EB, new THREE.SphereGeometry(14.15, 20, 4, 0, Math.PI * 2, 0, 0.6), '#5a8fb8', mat(0, 0, 0, 0, Math.PI / 2)); // the iris, a cap on the eyeball
      part(EB, new THREE.SphereGeometry(14.3, 16, 3, 0, Math.PI * 2, 0, 0.3), '#20242c', mat(0, 0, 0, 0, Math.PI / 2)); // the pupil
      part(EB, new THREE.SphereGeometry(1.9, 8, 6), '#ffffff', mat(2.6, 2.8, 14.1)); // a glint
      part(EB, new THREE.SphereGeometry(0.9, 6, 4), '#ffffff', mat(-2.4, -2, 14.3)); // and a little one
      part(LID[s], new THREE.SphereGeometry(15.6, 18, 8, 0, Math.PI * 2, 0, Math.PI / 2), '#c9a684');
      part(LID[s], new THREE.TorusGeometry(15.6, 1.1, 4, 18), '#8a6a50', mat(0, 0, 0, 0, Math.PI / 2)); // its lashes' line
      part(LOW[s], new THREE.SphereGeometry(15.4, 18, 4, 0, Math.PI * 2, Math.PI * 0.72, Math.PI * 0.28), '#c9a684');
      const eg = new THREE.Group(), ball = new THREE.Group(), lid = new THREE.Group(), lowl = new THREE.Group();
      eg.position.set(sx * 40, 190, 36);
      eg.add(ball, lid, lowl);
      g.add(eg);
      merged(EB, M.paint, ball);
      merged(LID[s], M.paint, lid);
      merged(LOW[s], M.paint, lowl);
      eyes.push({ eg, ball, lid, lowl, sx, yaw: 0, pitch: 0 });
    }
    const nests = [[-40, 224, 40], [40, 224, 40], [0, 187, 66]];
    for (const [nx, ny, nz] of nests) part(S, new THREE.TorusGeometry(3.2, 1.2, 4, 10), '#8a6a3a', mat(nx, ny, nz, 0, Math.PI / 2));
    merged(S, M.paint, g);
    merged(GL, M.glow, g);
    const jaw = new THREE.Group();
    g.add(jaw);
    merged(J, M.paint, jaw);
    const nose = new THREE.Group();
    nose.position.set(0, 152, 75);
    g.add(nose);
    merged(NOS, M.paint, nose);
    // The beard: a U of mossy green strands round the chin, two layers deep, ragged at the ends with a flower or two;
    // each strand hangs off the jaw and sways. Built once (colours, widths, lengths); posed every frame.
    const BC = GIANT.beardStrands, BR = 6, NS = BC * 2, beardBottom = new Float32Array(NS), strands = [];
    const bp = new Float32Array(NS * (BR + 1) * 2 * 3), bcl = new Float32Array(NS * (BR + 1) * 2 * 3), bi = [];
    const mossTop = new THREE.Color('#3f6a2a'), mossTip = new THREE.Color('#86b84e'), bloom = ['#f4a6c0', '#ffd34d', '#ffffff', '#c9a0f0'].map((c) => new THREE.Color(c));
    for (let n = 0; n < NS; n++) {
      const layer = n >= BC ? 1 : 0, i = n % BC, a = -C.beardA + 2 * C.beardA * (i + 0.5 * layer + 0.25) / BC;
      const rr = C.beardR - 5 * layer, px = Math.sin(a) * rr, pz = C.beardZ + Math.cos(a) * rr;
      beardBottom[n] = Math.max(this.giantMound(px, pz), ground(px, pz) - y, poolY) + 1;
      const len = C.beardLen * (0.55 + 0.45 * ghash(n, 7, 3)) * (layer ? 0.8 : 1), w = 3.2 + 1.6 * ghash(n, 2, 8);
      const flower = ghash(n, 5, 1) < 0.35 ? bloom[n & 3] : null;
      // Where it hangs from: the underside of the jaw's rock (or its chin's point) over it, tucked 3 m in.
      const kj = (px / 48) ** 2 + ((pz - 28) / 32) ** 2, kc = (px / 40) ** 2 + ((pz - 44) / 14) ** 2;
      let att = -29 - 29 * Math.sqrt(Math.max(0, 1 - kj));
      if (kc < 1) att = Math.min(att, -50 - 10 * Math.sqrt(1 - kc));
      strands.push({ px, pz, ca: Math.cos(a), sa: Math.sin(a), len, w, att: att + 3, ph: ghash(n, 9, 2) * 6.3 });
      for (let j = 0; j <= BR; j++) {
        const u = j / BR, c = flower && j === BR ? flower : mossTop.clone().lerp(mossTip, u).multiplyScalar(0.85 + 0.3 * ghash(n, j, 4));
        for (let e = 0; e < 2; e++) bcl.set([c.r, c.g, c.b], ((n * (BR + 1) + j) * 2 + e) * 3);
      }
      for (let j = 0; j < BR; j++) { const v = (n * (BR + 1) + j) * 2; bi.push(v, v + 2, v + 1, v + 1, v + 2, v + 3); }
    }
    const beardGeo = new THREE.BufferGeometry();
    beardGeo.setAttribute('position', new THREE.BufferAttribute(bp, 3).setUsage(THREE.DynamicDrawUsage));
    beardGeo.setAttribute('color', new THREE.BufferAttribute(bcl, 3));
    beardGeo.setIndex(bi);
    geos.push(beardGeo);
    const beardMat = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide, flatShading: true });
    mats.push(beardMat);
    const beard = new THREE.Mesh(beardGeo, beardMat);
    beard.frustumCulled = false;
    g.add(beard);
    // Snore puffs: a few soft balls of mist, each its own fading material.
    const puffGeo = new THREE.IcosahedronGeometry(1, 1);
    geos.push(puffGeo);
    const puffs = [];
    for (let k = 0; k < 4; k++) {
      const m = new THREE.MeshBasicMaterial({ color: '#f4f8ff', transparent: true, opacity: 0, depthWrite: false });
      mats.push(m);
      const o = new THREE.Mesh(puffGeo, m);
      o.visible = false;
      g.add(o);
      puffs.push({ o, m, t: 9, x: 0, y: 0, z: 0 });
    }
    // Birds: six of them, two to a nest (one on each brow, one on the bridge of its nose).
    const bodyGeo = new THREE.ConeGeometry(0.8, 2.6, 5).rotateX(Math.PI / 2), wingGeo = new THREE.BoxGeometry(1.8, 0.12, 1).translate(0.9, 0, 0);
    geos.push(bodyGeo, wingGeo);
    const bodies = new THREE.InstancedMesh(bodyGeo, M.bird, 6), wings = new THREE.InstancedMesh(wingGeo, M.wing, 12);
    for (const im of [bodies, wings]) { im.frustumCulled = false; im.instanceMatrix.setUsage(THREE.DynamicDrawUsage); g.add(im); insts.push(im); }
    const birds = [];
    for (let k = 0; k < 6; k++) birds.push({ nest: nests[k >> 1], off: (k & 1) ? 2.2 : -2.2, b: 0, fly: 0, a: k * 1.05, ph: k * 1.7, x: 0, y: 0, z: 0, yaw: 0 });
    this.G.scene.add(g);
    this.giant = {
      group: g, geos, insts, mats, pos: g.position, yaw, pines, eyes, jaw, nose, low, beard, beardBottom, strands, BR, poolY, puffs, bodies, wings, birds,
      jt: 0, gap: C.gaps[0], gapBase: C.gaps[0], holding: false, hic: false, mm: false, lidF: C.lid[0], awake: false, blinkT: rand(5, 9), blink: 0, wideT: 0,
      laughT: 0, hoT: [], breathT: 0, puffK: 0, bumpT: 0, ruffleT: 0, blessT: 0,
      state: null, entryGap: 0, mz: null, beardPrev: null,
      got: 0, washed: false, blessed: false, seen: false, swallows: 0, opens: 0, laughs: 0, splashes: 0, knocks: 0, holds: 0, hics: 0,
    };
    this.poseGiant(0, 0);
    return this.giant;
  }

  // Everything that moves, posed once a frame while you're within sight of it.
  poseGiant(dt, dist) {
    const h = this.giant, C = GIANT, G = this.G, t = G.time || 0;
    h.jaw.position.y = C.throat[2] - h.gap;
    // The beard: each strand hangs off the jaw (tucked a little into it), narrowing to its tip, and sways in the
    // breeze; a ruffle (you, flying through) sets it swinging harder for a moment.
    if (dist < 1400) {
      const P = h.beard.geometry.attributes.position.array, BR = h.BR, gust = 1 + 2.5 * h.ruffleT;
      for (let n = 0; n < h.strands.length; n++) {
        const q = h.strands[n], bot = h.beardBottom[n], top = h.jaw.position.y + q.att;
        for (let j = 0; j <= BR; j++) {
          const u = j / BR, yy = Math.max(bot, top - q.len * u), sw = u * u * gust * (2.2 * Math.sin(t * 1.3 + q.ph) + 0.8 * Math.sin(t * 3.1 + q.ph * 2));
          const cx = q.px + q.sa * sw, cz = q.pz + q.ca * sw, hw = q.w * (1 - 0.55 * u), v = (n * (BR + 1) + j) * 6;
          P[v] = cx - q.ca * hw; P[v + 1] = yy; P[v + 2] = cz + q.sa * hw;
          P[v + 3] = cx + q.ca * hw; P[v + 4] = yy; P[v + 5] = cz - q.sa * hw;
        }
      }
      h.beard.geometry.attributes.position.needsUpdate = true;
    }
    // The nostrils flare on the in-breath.
    const bt = (h.breathT % C.breath), fl = bt < 4 ? 1 + 0.15 * Math.sin(Math.PI * bt / 4) : 1;
    h.nose.scale.set(fl, fl, fl);
    // The eyes: the lids by how awake it is (wide when knocked, squeezed into happy crescents when it laughs, a blink
    // now and then), the eyeballs turned toward you (crossed when you're in its mouth).
    const laughing = h.laughT > 0;
    let f = h.lidF;
    if (h.wideT > 0) f = 1;
    else if (laughing) f = 0.3;
    else if (h.jt >= 14 && h.jt < 18.5) f *= 0.55; // drowsy as it shuts
    if (h.blink > 0) f = 0;
    for (const e of h.eyes) {
      e.lid.rotation.x = Math.PI / 2 - f * (Math.PI / 2 + 0.4); // shut at 0; wide awake, its edge well above the pupil
      e.lowl.rotation.x = laughing ? -0.55 : 0;
      e.ball.rotation.set(-e.pitch, e.yaw, 0, 'YXZ');
    }
    // Snore puffs grow, drift out and fade.
    for (const q of h.puffs) {
      if (q.t >= C.puffLife) { q.o.visible = false; continue; }
      const u = q.t / C.puffLife, rr = C.puff[0] + (C.puff[1] - C.puff[0]) * u;
      q.o.visible = true;
      q.o.position.set(q.x, q.y + 3 * u, q.z + C.puffSpeed * q.t);
      q.o.scale.set(rr, rr * 0.8, rr);
      q.m.opacity = 0.35 * (1 - u);
    }
    // The birds: on their nests, bobbing and pecking, or wheeling round its brow.
    for (let k = 0; k < h.birds.length; k++) {
      const b = h.birds[k], [nx, ny, nz] = b.nest, sit = b.b < 1;
      b.a += dt * (0.25 + 0.03 * k);
      const cx = Math.sin(b.a) * (40 + 4 * k), cz = 40 + Math.cos(b.a) * (40 + 4 * k), cy = 228 + 6 * Math.sin(b.a * 2 + k);
      const sx = nx + b.off, sy = ny + 1.2 + (b.b < 0.01 ? 0.25 * Math.max(0, Math.sin(t * 3 + b.ph)) : 0), sz = nz;
      const e = b.b * b.b * (3 - 2 * b.b), nxp = sx + (cx - sx) * e, nyp = sy + (cy - sy) * e, nzp = sz + (cz - sz) * e;
      if (e > 0.01) b.yaw = Math.atan2(nxp - b.x, nzp - b.z) || b.yaw; else b.yaw = b.off > 0 ? 0.6 : -0.6;
      b.x = nxp; b.y = nyp; b.z = nzp;
      const peck = b.b < 0.01 ? 0.5 * Math.max(0, Math.sin(t * 2.2 + b.ph * 3)) ** 8 : 0;
      _eu.set(peck, b.yaw, 0);
      _qa.setFromEuler(_eu);
      h.bodies.setMatrixAt(k, _m4.compose(_pos.set(b.x, b.y, b.z), _qa, _s3.set(1, 1, 1)));
      const flap = sit && b.b < 0.01 ? 0.15 : 0.7 * Math.sin(t * 14 + b.ph);
      for (let w = 0; w < 2; w++) {
        _eu.set(0, b.yaw + (w ? Math.PI : 0), flap, 'YXZ');
        _qa.setFromEuler(_eu);
        h.wings.setMatrixAt(k * 2 + w, _m4.compose(_pos.set(b.x, b.y + 0.2, b.z), _qa, _s3.set(1, 1, 1)));
      }
      _eu.set(0, 0, 0, 'YXZ');
    }
    h.bodies.instanceMatrix.needsUpdate = true;
    h.wings.instanceMatrix.needsUpdate = true;
  }

  updateGiant(dt) {
    const G = this.G, p = G.player, C = GIANT;
    if (this.giant && Math.hypot(this.giant.pos.x - p.pos.x, this.giant.pos.z - p.pos.z) > C.drop) this.dropGiant();
    if (!this.giant && !G.terrain.stale && (this.giantT -= dt) <= 0) { this.giantT = 0.25; this.placeGiant(); }
    const h = this.giant;
    if (!h) return;
    const cs = Math.cos(h.yaw), sn = Math.sin(h.yaw), [tw, tf, tr] = C.throat;
    const world = (lx, ly, lz, out) => out.set(h.pos.x + lx * cs + lz * sn, h.pos.y + ly, h.pos.z - lx * sn + lz * cs);
    const dist = Math.hypot(h.pos.x - p.pos.x, h.pos.z - p.pos.z), near = !p.dead && dist < C.collide;
    const L = this.archLocal(h, _local), r = 2.5 * (p.sizeScale || 1);
    h.bumpT = Math.max(0, h.bumpT - dt);
    h.wideT = Math.max(0, h.wideT - dt);
    if (!h.seen && dist < 650) {
      h.seen = true;
      if (!this.giantTip) { this.giantTip = true; G.ui.notify('A sleeping stone giant! Fly through its mouth while it\'s open.', 'info', 4, 1); }
    }
    // The jaw: round its cycle, except that it never shuts on you. With you at its lips or in its throat it holds
    // (and eyes you); come back down its throat to a shut mouth and it opens early, with a hic.
    const zone = near && Math.abs(L.x) < 45 && L.y > tf - 7 && L.y < tr + 8 && L.z > C.napeZ - 5 && L.z < C.lipZ + 20;
    const inThroat = zone && Math.abs(L.x) < tw && L.y > tf && L.y < tr && L.z < C.lipZ - 10;
    // Heading in for its mouth from in front (within 200 m, lined up with it): it waits for you too, or opens early.
    const fz = p.forward.x * sn + p.forward.z * cs;
    const coming = near && !zone && fz < -0.6 && L.z > C.lipZ && L.z < C.lipZ + C.waitLen && Math.abs(L.x) < 60 && L.y > tf - 20 && L.y < tr + 30;
    if (h.laughT > 0) {
      h.laughT = Math.max(0, h.laughT - dt);
      h.jt = 0; // it rests through its laugh
      while (h.hoT.length && h.hoT[0] <= C.laugh - h.laughT) {
        h.hoT.shift();
        G.audio?.tone?.([110, 98, 82][2 - h.hoT.length], 0.35, { type: 'triangle', vol: 0.12 * (dist < 300 ? 1 : 0.5) });
      }
    } else {
      const next = this.giantGap(h.jt + dt);
      h.holding = (zone || coming) && h.gapBase >= C.pass && next < h.gapBase;
      if (h.holding) {
        if (!h.mm && zone) { h.mm = true; h.holds++; G.fx.popText(world(0, tr + 20, C.lipZ + 10, new THREE.Vector3()), 'Mm?'); }
      } else h.jt = (h.jt + dt) % C.cycle;
      if (!zone) h.mm = false;
      if (inThroat && h.gapBase < C.pass && h.jt >= 14 && h.jt < 18.5) {
        h.jt = 18.5; h.hics++;
        G.fx.popText(world(0, tr + 20, C.lipZ + 10, new THREE.Vector3()), 'Hic!');
        G.audio?.tone?.(330, 0.18, { type: 'square', vol: 0.05, slide: 220 });
      } else if (coming && h.gapBase < C.pass && h.jt >= 14 && h.jt < 18.5) { h.jt = 18.5; h.opens++; } // shut as you come: it opens for you
      if (h.laughT <= 0 && dist < 600 && h.jt >= 14 && h.jt - dt < 14 && !h.holding) { // about to shut: a sleepy "mm", its lids droop
        G.audio?.tone?.(140, 0.6, { type: 'sine', vol: 0.05, slide: -30 });
      }
    }
    const was = h.gapBase;
    h.gapBase = h.laughT > 0 ? C.gaps[0] : this.giantGap(h.jt);
    h.gap = h.laughT > 0 ? C.gaps[0] + 10 * Math.abs(Math.sin(Math.PI * 3 * (1 - h.laughT / C.laugh))) : h.gapBase;
    if (dist < 600) { // a groan as it yawns, a clack as it shuts
      if (was <= C.gaps[0] && h.gapBase > C.gaps[0] + 0.5 && h.laughT <= 0) G.audio?.tone?.(70, 2.4, { type: 'sawtooth', vol: 0.035, slide: 40 });
      if (was > 0 && h.gapBase === 0) G.audio?.tone?.(90, 0.25, { type: 'square', vol: 0.05, slide: -30 });
    }
    // Breathing: in for 4 s (a snore), out for 3 (a puff of mist from each nostril, a soft whistle).
    const b0 = h.breathT % C.breath;
    h.breathT += dt;
    const b1 = h.breathT % C.breath;
    if (b1 < b0 && dist < 500) G.audio?.tone?.(55, 3.2, { type: 'sawtooth', vol: 0.04 * (1 - dist / 500), slide: 18 });
    if (b0 < 4 && b1 >= 4) {
      for (const sx of [-1, 1]) { const q = h.puffs[h.puffK++ % h.puffs.length]; q.t = 0; q.x = sx * 8; q.y = 150; q.z = 79; }
      if (dist < 500) G.audio?.tone?.(900, 1.4, { type: 'sine', vol: 0.015, slide: -300 });
    }
    for (const q of h.puffs) q.t += dt;
    // Its eyes: open as you come near, shut again once you're gone; following you, blinking now and then.
    if (dist < C.wake) h.awake = true; else if (dist > C.sleep) h.awake = false;
    h.lidF += ((h.awake ? C.lid[1] : C.lid[0]) - h.lidF) * (1 - Math.exp(-dt * 1.2));
    if ((h.blinkT -= dt) <= 0) { h.blinkT = rand(5, 9); h.blink = 0.25; }
    h.blink = Math.max(0, h.blink - dt);
    for (const e of h.eyes) {
      const dx = L.x - e.sx * 40, dy = L.y - 190, dz = L.z - 36;
      let yw = Math.max(-0.5, Math.min(0.5, Math.atan2(dx, dz))), pt = Math.max(-0.35, Math.min(0.35, Math.atan2(dy, Math.hypot(dx, dz))));
      if (dz < 0) { yw = 0; pt = -0.2; } // behind it: back to dozing ahead
      if (h.holding || inThroat) { yw = -e.sx * 0.4; pt = -0.3; } // cross-eyed at you in its mouth
      const k = 1 - Math.exp(-dt * C.track);
      e.yaw += (yw - e.yaw) * k; e.pitch += (pt - e.pitch) * k;
    }
    // The birds take off when you come close or it laughs, wheel round its brow for a while and settle again.
    for (const bd of h.birds) {
      const [nx, ny, nz] = bd.nest;
      if (bd.fly <= 0 && near && Math.hypot(L.x - nx, L.y - ny, L.z - nz) < 90) bd.fly = rand(6, 8);
      bd.fly = Math.max(0, bd.fly - dt);
      bd.b = bd.fly > 0 ? Math.min(1, bd.b + dt) : Math.max(0, bd.b - dt / 2);
    }
    if (h.ruffleT > 0) h.ruffleT = Math.max(0, h.ruffleT - dt);
    if (h.blessT > 0) { h.blessT = Math.max(0, h.blessT - dt); p.pos.x += 6 * sn * dt; p.pos.z += 6 * cs * dt; }
    if (dist < 500 && Math.random() < dt * 0.6) { // now and then a leaf drifts off its beard
      const a = rand(-C.beardA, C.beardA);
      G.fx.emit(world(Math.sin(a) * C.beardR, tr - h.gap - C.chin - C.beardLen * 0.6, C.beardZ + Math.cos(a) * C.beardR, new THREE.Vector3()), 1, { colors: ['#86b84e', '#6f9a3f'], speed: 2, life: 3, size: 2, gravity: -1.5, drag: 1 });
    }
    if (near) {
      // Through its mouth: across the lips inside the opening, then out across the nape inside the throat (or the
      // other way). +30, or +40 if you went in on a yawn; the better counts, once. Then it laughs.
      const lo = tr - h.gap, mz = h.mz;
      const inMouth = Math.abs(L.x) < C.mouthW && L.y > lo && L.y < tr, inPipe = Math.abs(L.x) < tw && L.y > tf && L.y < tr;
      if (mz !== null && !p.landed) {
        if (mz > C.lipZ && L.z <= C.lipZ && inMouth) { h.state = 'front'; h.entryGap = h.gap; }
        else if (mz < C.napeZ && L.z >= C.napeZ && inPipe) { h.state = 'back'; h.entryGap = h.gap; }
        if (h.state && !(Math.abs(L.x) < 40 && L.y > tf - 4 && L.y < tr + 4 && L.z > C.napeZ - 15 && L.z < C.lipZ + 15)) h.state = null;
        if ((h.state === 'front' && L.z < C.napeZ) || (h.state === 'back' && L.z > C.lipZ)) {
          const yawn = h.entryGap >= C.yawnGap, want = yawn ? C.yawnScore : C.mouthScore;
          h.state = null; h.swallows++;
          if (want > h.got) {
            G.score += want - h.got;
            G.fx.popText(p.pos.clone().setY(p.pos.y + 6), yawn ? `+${want - h.got} Big yawn!` : `+${want} Down the hatch!`);
            G.audio?.sparkle?.();
            h.got = want;
          }
          G.fx.emit(p.pos, 26, { colors: ['#e8e2d0', '#bff7c8', '#ffffff'], speed: 14, life: 1.2, size: 2, drag: 0.6 });
          h.laughT = C.laugh; h.hoT = [0, 0.45, 0.9]; h.laughs++;
          for (const bd of h.birds) bd.fly = rand(6, 8);
          if (dist < 300) G.shake?.(0.2, 0.4);
          for (const sx of [-1, 1]) G.fx.emit(world(sx * 40, 214, 44, new THREE.Vector3()), 10, { colors: ['#d8bc98', '#c9a684', '#7aa04a'], speed: 6, life: 1.6, size: 2.4, gravity: -6 });
        }
      }
      // The beard: through its hanging strands, a rustle of leaves every time; +20 once.
      {
        const bx = L.x, bz = L.z - C.beardZ, side = Math.hypot(bx, bz) - C.beardR, a = Math.atan2(bx, bz), topY = tr - h.gap - C.chin;
        if (Math.abs(a) < C.beardA && L.y < topY + 20 && L.y > Math.max(h.poolY - 2, topY - C.beardLen)) {
          if (h.beardPrev !== null && Math.sign(side) !== Math.sign(h.beardPrev)) {
            h.splashes++; h.ruffleT = 1.2;
            G.fx.emit(p.pos, 30, { colors: ['#86b84e', '#6f9a3f', '#f4a6c0', '#ffd34d'], speed: 10, life: 1.6, size: 2.2, gravity: -3, drag: 0.8 });
            G.ui.flash?.('#e8ffd8', 0.15);
            G.audio?.tone?.(900, 0.25, { type: 'triangle', vol: 0.03, slide: 300 });
            if (!h.washed) {
              h.washed = true;
              G.score += C.beardScore;
              G.fx.popText(p.pos.clone().setY(p.pos.y + 6), `+${C.beardScore} Beard tickle!`);
              G.audio?.sparkle?.();
            }
          }
          h.beardPrev = side;
        } else h.beardPrev = null;
      }
      // A snore puff: harmless, a gentle push along its drift; +10 once.
      for (const q of h.puffs) {
        if (q.t >= C.puffLife) continue;
        const u = q.t / C.puffLife, rr = (C.puff[0] + (C.puff[1] - C.puff[0]) * u) * 0.8;
        if (Math.hypot(L.x - q.x, L.y - q.y - 3 * u, L.z - q.z - C.puffSpeed * q.t) < rr + r) {
          h.blessT = 0.5;
          if (!h.blessed) {
            h.blessed = true;
            G.score += C.snoreScore;
            G.fx.popText(p.pos.clone().setY(p.pos.y + 6), `+${C.snoreScore} Bless you!`);
            G.audio?.sparkle?.();
          }
        }
      }
      // Solid: the head (but not its throat or mouth), the jaw, the lips and teeth, its features, the shoulders, the
      // mound, the neck and the pines of its hair. A knock, and you're shoved clear. Behind the beard
      // (in its hollow, under the chin) it only nudges you: that's a place to explore, not a wall.
      const soft = Math.hypot(L.x, L.z - C.beardZ) < C.beardR + 4 && L.y < tr - h.gap - C.chin + 4;
      let hit = false;
      const push = (mx, my, mz2) => { p.pos.x += mx * cs + mz2 * sn; p.pos.z += -mx * sn + mz2 * cs; p.pos.y += my; L.x += mx; L.y += my; L.z += mz2; hit = true; };
      const ell = (cx, cy, cz, ex, ey, ez) => { // out of an egg: scaled out along the line from its middle
        const dx = L.x - cx, dy = L.y - cy, dz = L.z - cz, k = Math.hypot(dx / (ex + r), dy / (ey + r), dz / (ez + r));
        if (k >= 1) return null;
        if (k < 1e-4) return [0, ey + r, 0];
        const m = 1 / k - 1;
        return [dx * m, dy * m, dz * m];
      };
      const boxOut = (x0, x1, y0, y1, z0, z1) => { // out of a box the shortest way
        if (L.x <= x0 - r || L.x >= x1 + r || L.y <= y0 - r || L.y >= y1 + r || L.z <= z0 - r || L.z >= z1 + r) return null;
        const c = [[x0 - r - L.x, 0, 0], [x1 + r - L.x, 0, 0], [0, y0 - r - L.y, 0], [0, y1 + r - L.y, 0], [0, 0, z0 - r - L.z], [0, 0, z1 + r - L.z]];
        let best = c[0], bl = Infinity;
        for (const v of c) { const l = Math.abs(v[0] + v[1] + v[2]); if (l < bl) { bl = l; best = v; } }
        return best;
      };
      const into = (x0, x1, y0, y1, z0, z1) => [Math.max(x0 + r, Math.min(x1 - r, L.x)) - L.x, Math.max(y0 + r, Math.min(y1 - r, L.y)) - L.y, Math.max(z0 + r, Math.min(z1 - r, L.z)) - L.z];
      const len = (v) => Math.hypot(v[0], v[1], v[2]);
      const pv = (v) => { if (v) push(v[0], v[1], v[2]); };
      {
        const e = ell(C.head[0], C.head[1], C.head[2], C.headR[0], C.headR[1], C.headR[2]);
        const holes = GIANT_HOLES;
        if (e && !holes.some(([x0, x1, y0, y1, z0, z1]) => L.x > x0 + r && L.x < x1 - r && L.y > y0 + r && L.y < y1 - r && L.z > z0 && L.z < z1)) {
          let best = e;
          for (const [x0, x1, y0, y1, z0, z1] of holes) {
            if (L.z < z0 || L.z > z1 || Math.abs(L.x) > x1 + 30 || L.y < y0 - 30 || L.y > y1 + 30) continue;
            const v = into(x0, x1, y0, y1, z0, z1);
            if (len(v) < len(best)) best = v;
          }
          pv(best);
        }
      }
      pv(ell(0, lo - 29, 28, 48, 29, 32)); pv(ell(0, lo - 50, 44, 40, 10, 14)); pv(ell(0, lo - 6, C.lipZ + 1, 40, 7, 8)); // the jaw, its point, the lower lip
      pv(boxOut(-40, 40, tr, tr + 12, C.lipZ - 7, C.lipZ + 7)); // the upper lip
      for (const sx of [-1, 1]) {
        pv(boxOut(sx * 6 - 5, sx * 6 + 5, tr - 6, tr, C.lipZ - 1, C.lipZ + 3)); // a front tooth
        pv(ell(sx * 40, 213, 40, 27, 9, 11)); pv(ell(sx * 60, 146, 28, 30, 26, 20)); pv(ell(sx * 96, 165, -20, 12, 30, 20)); pv(ell(sx * 40, 190, 36, 15.6, 15.6, 15.6));
        pv(ell(sx * 150, 30, -60, 80, 80, 70));
      }
      pv(ell(0, 166, 64, 22, 20, 20));
      if (L.y > -70 - r) pv(ell(0, -70, C.moundZ, C.foot, 110, C.foot));
      else if (L.y > h.low - 70) { // the scree under its rim: out the shortest way, off the slope or up over the rim
        const dx = L.x, dz = L.z - C.moundZ, d = Math.hypot(dx, dz), R = C.foot + C.flare * (-70 - L.y) + r;
        if (d < R) { const up = -70 + r - L.y, out = (R - d) / Math.hypot(1, C.flare); if (up < out) push(0, up, 0); else push(dx / (d || 1) * out, 0, dz / (d || 1) * out); }
      }
      { const dx = L.x, dz = L.z - C.neckZ, d = Math.hypot(dx, dz); if (L.y < tf + r && d < 60 + r) { const up = tf + r - L.y, out = 60 + r - d; if (up < out) push(0, up, 0); else push(dx / (d || 1) * out, 0, dz / (d || 1) * out); } }
      if (L.y > 220) for (const q of h.pines) {
        const yy = L.y - q.y;
        if (yy < 0 || yy > q.h + r) continue;
        const dx = L.x - q.x, dz = L.z - q.z, d = Math.hypot(dx, dz), rr = q.r * Math.max(0.15, 1 - yy / q.h) + r;
        if (d < rr) { const m = (rr - d) / (d || 1); push(d > 1e-3 ? dx * m : rr, 0, d > 1e-3 ? dz * m : 0); }
      }
      if (hit) {
        const atLips = Math.abs(L.x) < 45 && L.z > C.lipZ - 14 && L.z < C.lipZ + 30 && L.y > tf - 10 && L.y < tr + 10;
        h.state = null;
        if (h.bumpT <= 0 && !soft) {
          h.bumpT = C.bumpEvery; h.knocks++;
          p.damage(C.dmg);
          G.audio?.tone?.(70, 0.35, { type: 'square', vol: 0.06, slide: -20 });
          G.fx.emit(p.pos, 14, { colors: ['#d8bc98', '#c9a684', '#7aa04a'], speed: 10, life: 0.7, size: 1.6, drag: 0.8 });
          if (atLips && h.gap < C.pass) {
            h.wideT = 1;
            G.fx.popText(p.pos.clone().setY(p.pos.y + 6), 'Mmf!');
            if (!this.giantShutTip) { this.giantShutTip = true; G.ui.notify('Mmf! Its mouth is shut. It opens again in a moment.', 'warn', 4, 1); }
          }
        }
      }
      h.mz = p.landed ? null : L.z;
    } else { h.mz = null; h.state = null; h.beardPrev = null; }
    if (dist < C.drop) this.poseGiant(dt, dist);
  }

  // ---------- the Crystal Caverns' singing geode ----------

  get geodeInfo() { return this.geode; }

  dropGeode() {
    if (!this.geode) return;
    this.G.scene.remove(this.geode.group);
    for (const geo of new Set(this.geode.geos)) geo.dispose();
    for (const im of this.geode.insts) im.dispose(); // the heart's motes
    for (const m of this.geode.mats) m.dispose(); // its own glow, its heart's and the spires'
    this.geode = null;
  }

  // A point in the geode's frame, in one half's own frame (sx: -1 the left half, 1 the right): into out (z is the same).
  // A half slides out sx * s from the middle and rocks outward on the outer edge of its foot.
  geodeHalf(h, sx, lx, ly, out) {
    const C = GEODE, a = sx * h.tilt, c = Math.cos(a), s = Math.sin(a), qx = lx - sx * (h.s + h.F), qy = ly + C.H;
    out[0] = qx * c - qy * s + sx * h.F;
    out[1] = qx * s + qy * c - C.H;
    return out;
  }

  // Ahead of you, its face toward you, out in the fog: on fairly even, dry floor (its dais stands just over the highest
  // of all the ground its halves can reach), the cave roof well over its heart, its shell and each spire's tip, and its
  // canyon's way in and out clear of the floor.
  placeGeode() {
    const G = this.G, p = G.player, C = GEODE, f = p.forward.clone().setY(0), sea = G.world.seaLevel, [ra, rb] = C.dais;
    if (f.lengthSq() < 1e-6) f.set(0, 0, -1);
    f.normalize();
    const L = Math.min(1, this.geodeMiss / 8); // after 2 s with nowhere to stand, it settles for rougher ground and a lower roof
    const rough = C.rough + 30 * L, r0 = C.roof[0] - 12 * L, r1 = C.roof[1] - 12 * L, r2 = C.roof[2] - 4 * L, spread = 14 + 8 * L;
    for (let tries = 0; tries < C.tries; tries++) {
      const d = rand(C.near, C.far), sd = rand(-C.side, C.side) * d, x = p.pos.x + f.x * d - f.z * sd, z = p.pos.z + f.z * d + f.x * sd;
      const yaw = Math.atan2(p.pos.x - x, p.pos.z - z), cs = Math.cos(yaw), sn = Math.sin(yaw); // its +z faces you
      // The rendered ground and roof are flat between the points of an 8 m grid, so their highest and lowest points
      // are always grid points: check those. Visit the grid points in a box round (cx, cz) in its frame; stop at a no.
      const grid = (cx, cz, hw, hd, fn) => {
        const wx = x + cx * cs + cz * sn, wz = z - cx * sn + cz * cs, ex = Math.abs(cs) * hw + Math.abs(sn) * hd, ez = Math.abs(sn) * hw + Math.abs(cs) * hd;
        for (let X = Math.ceil((wx - ex) / 8) * 8; X <= wx + ex; X += 8) for (let Z = Math.ceil((wz - ez) / 8) * 8; Z <= wz + ez; Z += 8) {
          const dx = X - x, dz = Z - z, lx = dx * cs - dz * sn, lz = dx * sn + dz * cs;
          if (Math.abs(lx - cx) <= hw && Math.abs(lz - cz) <= hd && fn(X, Z, lx, lz) === false) return false;
        }
        return true;
      };
      // Under the dais and everywhere the halves can reach: its top stands over all of it, its rock skirt down to the
      // lowest of it.
      let hi = -Infinity, lo = Infinity;
      if (!grid(0, 0, ra + 6, rb + 6, (X, Z) => { const gh = G.terrain.surfaceHeight(X, Z); hi = Math.max(hi, gh); lo = Math.min(lo, gh); return hi - lo <= rough; })) continue;
      if (!Number.isFinite(hi)) continue;
      const gy = Math.max(hi + 0.5, sea + 3), y = gy + C.H; // (it may rise out of the glowing water)
      // The cave roof well over it (most of all over its middle, where its heart rises).
      let ok = grid(0, 0, ra + 6, rb + 6, (X, Z, lx, lz) => G.terrain.ceilingHeight(X, Z) >= gy + (Math.hypot(lx, lz) < 46 ? r0 : r1));
      const spires = [];
      for (let k = 0; ok && k < C.spires.length; k++) {
        const [a, hh] = C.spires[k], lx = Math.sin(a) * C.ring, lz = Math.cos(a) * C.ring;
        let lo2 = Infinity, hi2 = -Infinity, top = Infinity;
        grid(lx, lz, C.spireR + 4, C.spireR + 4, (X, Z) => { const gh = G.terrain.surfaceHeight(X, Z); lo2 = Math.min(lo2, gh); hi2 = Math.max(hi2, gh); top = Math.min(top, G.terrain.ceilingHeight(X, Z)); });
        // Standing in the glowing water, it grows tall enough to stand well out of it (or you couldn't ring it).
        const base = lo2 - 2, tall = Math.max(hh, sea + 0.75 * hh - base);
        if (!(hi2 - lo2 <= spread) || Math.abs(lo2 - gy) > rough || tall > hh + 45 || top < base + tall + r2) ok = false;
        else spires.push({ k, a, x: lx, z: lz, base: base - y, h: tall, note: C.notes[k] });
      }
      // Its canyon clear out in front and behind: no rock rising into the way through, the roof well over it.
      const far = C.R + 130, mid = (C.R + 8 + far) / 2, len = (far - C.R - 8) / 2;
      for (const sz of [1, -1]) if (ok) ok = grid(0, sz * mid, 16, len, (X, Z) => G.terrain.surfaceHeight(X, Z) <= gy + 18 && G.terrain.ceilingHeight(X, Z) >= gy + 50);
      if (ok) { this.geodeMiss = 0; return this.buildGeode(x, y, z, yaw, gy, lo, spires); }
    }
    this.geodeMiss++;
    return null;
  }

  buildGeode(x, y, z, yaw, gy, lo, spires) {
    const G = this.G, C = GEODE, lam = (c, o = {}) => new THREE.MeshLambertMaterial({ color: c, flatShading: true, ...o });
    const M = (this.geodeMats ||= {
      paint: lam('#ffffff', { vertexColors: true }), // the rock, the agate, the dais, the spires' feet: coloured per piece
    });
    const glow = new THREE.MeshBasicMaterial({ vertexColors: true }); // every crystal; it pulses, so it's this geode's own
    const heartMat = new THREE.MeshBasicMaterial({ vertexColors: true }); // the heart: it pulses too
    const g = new THREE.Group(), geos = [], insts = [], mats = [glow, heartMat], boulders = [];
    g.position.set(x, y, z);
    g.rotation.y = yaw;
    const cs = Math.cos(yaw), sn = Math.sin(yaw), ground = (lx, lz) => G.terrain.surfaceHeight(x + lx * cs + lz * sn, z - lx * sn + lz * cs) - y;
    // A piece: non-indexed, coloured, moved into place, ready to merge with the rest of its mesh.
    const part = (list, geo, color, m) => {
      const q = geo.index ? geo.toNonIndexed() : geo;
      if (q !== geo) geo.dispose();
      if (q.attributes.uv) q.deleteAttribute('uv');
      if (q.attributes.normal) q.deleteAttribute('normal');
      if (m) q.applyMatrix4(m);
      _col.set(color);
      const n = q.attributes.position.count, c = new Float32Array(n * 3);
      for (let i = 0; i < n; i++) { c[i * 3] = _col.r; c[i * 3 + 1] = _col.g; c[i * 3 + 2] = _col.b; }
      q.setAttribute('color', new THREE.BufferAttribute(c, 3));
      list.push(q);
      return q;
    };
    const mat = (px, py, pz, ry = 0, rx = 0, rz = 0, sx = 1, sy = 1, sz = 1) => { _eu.set(rx, ry, rz); return _m4.makeRotationFromEuler(_eu).scale(_s3.set(sx, sy, sz)).setPosition(px, py, pz); };
    const flip = (q) => { // inside out: each triangle wound the other way
      const P = q.attributes.position;
      for (let i = 0; i < P.count; i += 3) {
        const ax = P.getX(i + 1), ay = P.getY(i + 1), az = P.getZ(i + 1);
        P.setXYZ(i + 1, P.getX(i + 2), P.getY(i + 2), P.getZ(i + 2));
        P.setXYZ(i + 2, ax, ay, az);
      }
      return q;
    };
    // Unlit glass still looks cut: each face a little lighter or darker by which way it faces.
    const facet = (q) => {
      const P = q.attributes.position, Q = q.attributes.color;
      for (let i = 0; i < P.count; i += 3) {
        _a.set(P.getX(i), P.getY(i), P.getZ(i));
        _b.set(P.getX(i + 1), P.getY(i + 1), P.getZ(i + 1)).sub(_a);
        _q.set(P.getX(i + 2), P.getY(i + 2), P.getZ(i + 2)).sub(_a);
        _b.cross(_q).normalize();
        const k = 0.74 + 0.3 * Math.max(0, _b.x * 0.38 + _b.y * 0.8 + _b.z * 0.46);
        for (let v = i; v < i + 3; v++) Q.setXYZ(v, Q.getX(v) * k, Q.getY(v) * k, Q.getZ(v) * k);
      }
      return q;
    };
    const shade = (q, colors, j = 0) => { // a colour per face, from a few shades
      const Q = q.attributes.color;
      for (let i = 0; i < Q.count; i += 3) {
        _col.set(colors[Math.floor(ghash(i, j, colors.length) * colors.length) % colors.length]);
        for (let v = i; v < i + 3; v++) Q.setXYZ(v, _col.r, _col.g, _col.b);
      }
      return q;
    };
    // A crystal: a hexagonal prism and its point, from (px, py, pz) along (dx, dy, dz), its tip paler.
    const crystal = (L, c, px, py, pz, dx, dy, dz, len, rad) => {
      _dir.set(dx, dy, dz).normalize();
      _qa.setFromUnitVectors(_Y, _dir);
      _m4b.compose(_pos.set(px, py, pz), _qa, _s3.set(1, 1, 1));
      facet(part(L, new THREE.CylinderGeometry(rad * 0.8, rad, len * 0.7, 6).translate(0, len * 0.35, 0), c, _m4b));
      _col2.set(c).lerp(_white, 0.45);
      facet(part(L, new THREE.ConeGeometry(rad * 0.8, len * 0.3, 6).translate(0, len * 0.85, 0), '#' + _col2.getHexString(), _m4b));
    };
    const rock = (L, colors, rx, ry, rz, px, py, pz, j = 0.22) => {
      const q = new THREE.IcosahedronGeometry(1, 1), P = q.attributes.position;
      for (let i = 0; i < P.count; i++) {
        const a = P.getX(i), b = P.getY(i), c = P.getZ(i), k = 1 + (ghash(Math.round(a * 1e3), Math.round(b * 1e3), Math.round(c * 1e3) + rx) - 0.5) * j;
        P.setXYZ(i, a * k * rx + px, b * k * ry + py, c * k * rz + pz);
      }
      return shade(part(L, q, colors[0]), colors, rx);
    };
    const merged = (list, material, parent) => {
      if (!list.length) return null;
      const geo = mergeGeometries(list);
      for (const q of list) q.dispose();
      if (!geo) return null; // (can't happen: every piece is made the same way)
      geo.computeVertexNormals();
      geos.push(geo);
      const m = new THREE.Mesh(geo, material);
      parent.add(m);
      return m;
    };
    // Where the halves can ever reach (slid out to their widest, rocked out a little): nothing still stands in it.
    const clear = (px, py, pz, rr) => {
      for (const s of [C.shut, (C.shut + C.bloom) / 2, C.bloom]) for (const sx of [-1, 1]) {
        if (py + rr < -C.H) continue;
        if (sx * (px - sx * s) > -rr - 4 && Math.hypot(px - sx * s, Math.max(py, -C.H), pz) < C.R + rr + 4) return false;
      }
      return true;
    };
    const F = Math.sqrt(C.R * C.R - C.H * C.H), cb = Math.sqrt(C.Ri * C.Ri - C.bed * C.bed);
    // ----- the two halves -----
    const halves = [];
    for (const sx of [-1, 1]) {
      const piv = new THREE.Group(), half = new THREE.Group(), S = [], GL = [];
      piv.position.set(sx * (C.shut + F), -C.H, 0); // its pivot: the outer edge of its foot, on the dais
      half.position.set(-sx * F, C.H, 0);
      piv.add(half);
      g.add(piv);
      const ph = sx < 0 ? -Math.PI / 2 : Math.PI / 2; // this side's half of a sphere
      // The shell: rough slate-violet rock, jittered by where each corner is (but not at its rims), cut flat at the
      // dais. Darker and greener low down, with a few pale flecks.
      {
        const q = new THREE.SphereGeometry(C.R, 40, 24, ph, Math.PI, 0, Math.acos(-C.H / C.R)).toNonIndexed(), P = q.attributes.position;
        for (let i = 0; i < P.count; i++) {
          const a = P.getX(i), b = P.getY(i), c = P.getZ(i), ramp = Math.max(0, Math.min(1, Math.abs(a) / 6, (b + C.H) / 6));
          const k = 1 + (ghash(Math.round(a * 100), Math.round(b * 100), Math.round(c * 100)) - 0.5) * 0.06 * ramp;
          P.setXYZ(i, a * k, b * k, c * k);
        }
        const g2 = part(S, q, GEODE_ROCK[0]), Q = g2.attributes.color, Pq = g2.attributes.position;
        for (let i = 0; i < Q.count; i += 3) {
          const cy = (Pq.getY(i) + Pq.getY(i + 1) + Pq.getY(i + 2)) / 3, hh = ghash(i, sx, 3);
          _col.set(cy < -C.H + 5 ? (hh > 0.5 ? '#3f565c' : '#465e60') : hh > 0.93 ? '#8a7ca2' : GEODE_ROCK[Math.floor(hh * 4) % 4]);
          for (let v = i; v < i + 3; v++) Q.setXYZ(v, _col.r, _col.g, _col.b);
        }
      }
      // Its foot, flat on the dais (seen when it rocks out).
      part(S, new THREE.CircleGeometry(F, 32, sx < 0 ? Math.PI / 2 : -Math.PI / 2, Math.PI).rotateX(Math.PI / 2).translate(0, -C.H, 0), '#3a3448');
      // The cut face: agate bands round the hollow, inside out, and pale quartz under its crystal floor.
      {
        const arc = (s, r, a0, a1, n, first) => {
          for (let k = 0; k <= n; k++) { const a = a0 + (a1 - a0) * k / n; if (first && !k) s.moveTo(Math.cos(a) * r, Math.sin(a) * r); else s.lineTo(Math.cos(a) * r, Math.sin(a) * r); }
        };
        const face = (geo, c) => part(S, geo.rotateY(-sx * Math.PI / 2), c);
        let r0 = C.Ri;
        for (const [r1, c] of GEODE_BANDS) {
          const s = new THREE.Shape(), A1 = Math.asin(-C.H / r1), A0 = Math.asin(-C.H / r0);
          arc(s, r1, A1, Math.PI - A1, 48, true);
          arc(s, r0, Math.PI - A0, A0, 48, false);
          face(new THREE.ShapeGeometry(s), c);
          r0 = r1;
        }
        const s = new THREE.Shape(), Ab = Math.asin(C.bed / C.Ri), Ah = Math.asin(-C.H / C.Ri);
        arc(s, C.Ri, Math.PI - Ab, Math.PI - Ah, 10, true);
        arc(s, C.Ri, Ah, Ab, 10, false);
        face(new THREE.ShapeGeometry(s), '#e4dcf4');
      }
      // The hollow: its lining (dark, so the crystals glow) and its crystal floor.
      shade(part(S, flip(new THREE.SphereGeometry(C.Ri, 36, 20, ph, Math.PI, 0, Math.acos(C.bed / C.Ri)).toNonIndexed()), '#3a2c58'), ['#3a2c58', '#42326a', '#34284e'], sx);
      shade(part(S, new THREE.CircleGeometry(cb, 24, sx < 0 ? Math.PI / 2 : -Math.PI / 2, Math.PI).rotateX(-Math.PI / 2).translate(0, C.bed, 0), '#4a3a6a'), ['#4a3a6a', '#54447a'], sx + 5);
      // Crystals: clusters all over the lining, pointing in; a bed of them on its floor; small points along its rim
      // (so the shut seam glitters); and a few out on the shell, with patches of glowing lichen.
      for (let k = 0, n = 0; k < 150 && n < 70; k++) {
        const v = 1 - 2 * (k + 0.5) / 150, rr = Math.sqrt(1 - v * v), a = k * 2.39996, dx = Math.cos(a) * rr, dy = v, dz = Math.sin(a) * rr;
        if (sx * dx < 0.18 || C.Ri * dy < C.bed + 3) continue;
        n++;
        const m = 1 + Math.floor(ghash(k, sx, 1) * 3);
        for (let j = 0; j < m; j++) {
          const hh = ghash(k, j, sx * 7), len = 4 + 4.5 * hh, rad = 0.8 + 0.9 * ghash(j, k, 2);
          const ox = (ghash(k, j, 3) - 0.5) * 0.5, oy = (ghash(k, j, 4) - 0.5) * 0.5, oz = (ghash(k, j, 5) - 0.5) * 0.5;
          const c = GEODE_CRYSTALS[Math.floor(ghash(k, j, 6) * GEODE_CRYSTALS.length) % GEODE_CRYSTALS.length];
          crystal(GL, c, sx * Math.abs(dx) * (C.Ri - 0.4) + ox * 3, dy * (C.Ri - 0.4) + oy * 3, dz * (C.Ri - 0.4) + oz * 3, -dx + ox, -dy + oy, -dz + oz, len, rad);
        }
      }
      for (let k = 0; k < 22; k++) {
        const u = ghash(k, sx, 11), w = ghash(k, sx, 12), px = sx * (8 + 18 * u), half2 = Math.sqrt(Math.max(0, cb * cb - px * px)) - 3;
        const pz = (w - 0.5) * 2 * half2, c = GEODE_CRYSTALS[k % GEODE_CRYSTALS.length];
        crystal(GL, c, px, C.bed - 0.5, pz, sx * 0.3 * (ghash(k, 1, 13) - 0.3), 1, (ghash(k, 2, 13) - 0.5) * 0.7, 3 + 3 * ghash(k, 3, 13), 0.8 + 0.6 * ghash(k, 4, 13));
      }
      for (let k = 0; k < 18; k++) {
        const a = Math.asin(C.bed / C.Ri) + (Math.PI - 2 * Math.asin(C.bed / C.Ri)) * (k + 0.5) / 18, rr = C.Ri + 0.6;
        crystal(GL, k % 3 ? '#e8d8ff' : '#a8f4ec', 0, Math.sin(a) * rr, Math.cos(a) * rr, -sx * 0.35, -Math.sin(a), -Math.cos(a), 2.4 + ghash(k, sx, 21), 0.5);
      }
      for (let k = 0; k < 40; k++) {
        const v = -0.45 + 1.3 * ghash(k, sx, 31), rr = Math.sqrt(Math.max(0, 1 - v * v)), a = (ghash(k, sx, 32) - 0.5) * Math.PI * 0.95;
        const dx = sx * Math.cos(a) * rr, dz = Math.sin(a) * rr, dy = v;
        if (dy * C.R < -C.H + 6) continue;
        if (k < 8) crystal(GL, GEODE_CRYSTALS[k % 3], dx * (C.R - 1), dy * (C.R - 1), dz * (C.R - 1), dx + 0.3 * dz, dy + 0.4, dz, 4 + 3 * ghash(k, 1, 33), 1.1);
        else { // a patch of lichen, flat on the rock
          _qa.setFromUnitVectors(_Y, _dir.set(dx, dy, dz));
          const s2 = 1.4 + 1.6 * ghash(k, 2, 33);
          part(GL, new THREE.IcosahedronGeometry(1, 0), k % 4 ? '#7ff5d8' : '#c8ffb0', _m4b.compose(_pos.set(dx * C.R, dy * C.R, dz * C.R), _qa, _s3.set(s2, 1.1, s2)));
        }
      }
      merged(S, M.paint, half);
      merged(GL, glow, half);
      halves.push({ sx, piv, half });
    }
    // ----- the dais it sits on, and what grows round it -----
    const D = [], DG = [], [ra, rb] = C.dais;
    {
      // Its top: flagstones in rings, flat at the halves' feet.
      const P = [], CL = [], rings = 6, segs = 48;
      for (let i = 0; i < rings; i++) for (let k = 0; k < segs; k++) {
        const r0 = i / rings, r1 = (i + 1) / rings, a0 = k / segs * Math.PI * 2, a1 = (k + 1) / segs * Math.PI * 2;
        const pt = (rr, a) => [Math.sin(a) * rr * ra, -C.H, Math.cos(a) * rr * rb];
        const A = pt(r0, a0), B = pt(r1, a0), Cc = pt(r1, a1), Dd = pt(r0, a1);
        P.push(...A, ...B, ...Cc, ...A, ...Cc, ...Dd);
        _col.set(['#4a4258', '#524a62', '#463e54', '#5a5068'][Math.floor(ghash(i, k, 41) * 4)]);
        for (let v = 0; v < 6; v++) CL.push(_col.r, _col.g, _col.b);
      }
      const q = new THREE.BufferGeometry();
      q.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
      q.setAttribute('color', new THREE.Float32BufferAttribute(CL, 3));
      D.push(q);
      // Its sides: rough rock flaring down to the floor (or into the water), more the further they fall.
      const depth = -C.H - (Math.min(lo, G.world.seaLevel) - y) + 4, sk = new THREE.CylinderGeometry(1, 1.12 + depth * 0.006, depth, 48, 4, true).toNonIndexed(), Q = sk.attributes.position;
      for (let i = 0; i < Q.count; i++) {
        const a = Q.getX(i), b = Q.getY(i), c = Q.getZ(i), top = b > depth / 2 - 0.01, k = top ? 1 : 1 + (ghash(Math.round(a * 1e3), Math.round(b * 10), Math.round(c * 1e3)) - 0.5) * 0.12;
        Q.setXYZ(i, a * k * ra, b - depth / 2 - C.H, c * k * rb);
      }
      shade(part(D, sk, GEODE_ROCK[0]), GEODE_ROCK, 9);
    }
    // Boulders round its rim, glowing mushrooms and crystal clusters on the floor round it, clear of the halves' reach
    // and of the canyon's ends.
    for (let k = 0, n = 0; k < 60 && n < 18; k++) {
      const rr = 2.5 + 3 * ghash(k, 2, 51), a = k * 2.39996 + 0.3, s = 1 - rr * 0.4 / rb, px = Math.sin(a) * ra * s, pz = Math.cos(a) * rb * s;
      if (Math.abs(px) < 16 || !clear(px, -C.H, pz, rr)) continue;
      const py = -C.H + rr * 0.25;
      n++;
      rock(D, GEODE_ROCK, rr, rr * 0.7, rr * 0.9, px, py, pz);
      boulders.push([px, py, pz, rr, rr * 0.7, rr * 0.9]);
    }
    for (let k = 0, n = 0; k < 80 && n < 16; k++) {
      const a = k * 2.39996 + 1.1, s = 0.86 + 0.5 * ghash(k, 1, 61), px = Math.sin(a) * ra * s, pz = Math.cos(a) * rb * s;
      if (Math.abs(px) < 12 || !clear(px, -C.H, pz, 4)) continue;
      const py = s <= 1 ? -C.H : ground(px, pz);
      if (py > -C.H + 8 || py < -C.H - 16) continue;
      n++;
      const hh = 2.5 + 3 * ghash(k, 2, 61), cap = 1.6 + 1.8 * ghash(k, 3, 61);
      part(D, new THREE.CylinderGeometry(0.35 * cap, 0.45 * cap, hh, 6), '#e8e0d0', mat(px, py + hh / 2, pz));
      part(DG, new THREE.SphereGeometry(cap, 10, 5, 0, Math.PI * 2, 0, Math.PI / 2), k % 3 ? '#7ff5d8' : '#ff9ad8', mat(px, py + hh - 0.2, pz, 0, 0, 0, 1, 0.7, 1));
    }
    for (let k = 0, n = 0; k < 80 && n < 10; k++) {
      const a = k * 2.39996 + 2.2, s = 1.08 + 0.4 * ghash(k, 1, 71), px = Math.sin(a) * ra * s, pz = Math.cos(a) * rb * s;
      if (Math.abs(px) < 18 || !clear(px, -C.H, pz, 8)) continue;
      const py = ground(px, pz);
      if (py > -C.H + 8 || py < -C.H - 16) continue;
      n++;
      for (let j = 0; j < 4; j++) {
        const la = j * 1.7 + k, lean = j ? 0.45 : 0.1;
        crystal(DG, GEODE_CRYSTALS[(k + j) % GEODE_CRYSTALS.length], px + Math.sin(la) * 1.2, py - 0.8, pz + Math.cos(la) * 1.2, Math.sin(la) * lean, 1, Math.cos(la) * lean, j ? 4 + 3 * ghash(k, j, 72) : 9, j ? 1 : 1.6);
      }
    }
    // ----- the spires -----
    for (const sp of spires) {
      const body = new THREE.MeshBasicMaterial({ vertexColors: true }), tip = new THREE.MeshBasicMaterial({ vertexColors: true });
      mats.push(body, tip);
      const B = [], T = [], col = GEODE_SPIRES[sp.k], hh = sp.h, grp = new THREE.Group();
      grp.position.set(sp.x, sp.base, sp.z);
      grp.rotation.y = sp.a; // a face toward the geode
      g.add(grp);
      facet(part(B, new THREE.CylinderGeometry(C.spireR * 0.82, C.spireR, hh - 8, 6), col, mat(0, (hh - 8) / 2, 0)));
      _col2.set(col).lerp(_white, 0.5);
      facet(part(T, new THREE.ConeGeometry(C.spireR * 0.82, 8, 6), '#' + _col2.getHexString(), mat(0, hh - 4, 0)));
      for (let j = 0; j < 3; j++) { // smaller crystals leaning off its foot
        const la = j * 2.1 + sp.k;
        crystal(B, col, Math.sin(la) * 4.2, 0.5, Math.cos(la) * 4.2, Math.sin(la) * 0.5, 1, Math.cos(la) * 0.5, 8 + 5 * ghash(sp.k, j, 81), 1.6);
      }
      const F2 = [];
      for (let j = 0; j < 5; j++) { const la = j * 1.26 + 0.4; rock(F2, GEODE_ROCK, 2.2 + ghash(j, sp.k, 82), 1.6, 2.4, Math.sin(la) * 6, 1, Math.cos(la) * 6); }
      merged(B, body, grp);
      merged(T, tip, grp);
      merged(F2, M.paint, grp);
      sp.body = body; sp.tip = tip; sp.col = new THREE.Color(col); sp.litAt = null; sp.flash = 0; sp.humT = 0; sp.inside = false; sp.rung = 0;
    }
    merged(D, M.paint, g);
    merged(DG, glow, g);
    // ----- the heart, and the little crystals that circle it -----
    const heart = new THREE.Group(), HL = [];
    {
      const q = part(HL, new THREE.OctahedronGeometry(1, 0), '#ffc2e6', mat(0, 0, 0, 0, 0, 0, C.heart[0], C.heart[1], C.heart[0]));
      shade(q, ['#ffc2e6', '#ffa8d8', '#ffd6ee', '#f4b4ff']);
      facet(q);
      const q2 = part(HL, new THREE.OctahedronGeometry(1, 0), '#fff2c8', mat(0, 0, 0, Math.PI / 4, 0, 0, C.heart[0] * 0.55, C.heart[1] * 1.12, C.heart[0] * 0.55));
      facet(q2);
    }
    merged(HL, heartMat, heart);
    heart.position.y = C.heartLow;
    g.add(heart);
    const moteL = [];
    facet(part(moteL, new THREE.OctahedronGeometry(1, 0), '#fff0b8', mat(0, 0, 0, 0, 0, 0, 1.1, 1.8, 1.1)));
    const moteGeo = moteL[0];
    geos.push(moteGeo);
    const motes = new THREE.InstancedMesh(moteGeo, heartMat, 8);
    motes.frustumCulled = false;
    motes.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    heart.add(motes);
    insts.push(motes);
    G.scene.add(g);
    this.geode = {
      group: g, geos, insts, mats, glow, heartMat, pos: g.position, yaw, gy, F, halves, heart, motes, spires, boulders,
      ct: 0, u: 0, s: C.shut, tilt: 0, hv: 0, heartY: C.heartLow, bloomT: 0, bloomE: 0, clock: 0, flashT: 0, spin: 0,
      lit: 0, bumpT: 0, state: null, mz: null, seen: false,
      got: 0, sang: false, throughs: 0, songs: 0, chimes: 0, knocks: 0, holds: 0, opens: 0,
    };
    this.poseGeode(0);
    return this.geode;
  }

  // Everything that moves, posed once a frame while you're within sight of it.
  poseGeode(dt) {
    const h = this.geode, C = GEODE, t = this.G.time || 0;
    for (const hf of h.halves) { hf.piv.position.x = hf.sx * (h.s + h.F); hf.piv.rotation.z = -hf.sx * h.tilt; }
    // The heart: risen, it bobs and spins (faster as it blooms) and its little crystals swing out round it; sunk, they
    // tuck in close and small.
    h.spin = (h.spin + dt * (0.5 + 2 * h.bloomE)) % (Math.PI * 10); // (10π: the motes turn 1.6 times as fast, so they wrap smoothly too)
    const sc = 1 + 0.2 * h.bloomE + 0.08 * h.flashT;
    h.heart.position.y = h.heartY + 1.2 * Math.sin(t * 1.4) * h.hv;
    h.heart.rotation.y = h.spin;
    h.heart.scale.setScalar(sc);
    for (let k = 0; k < 8; k++) {
      const a = -h.spin * 1.6 + k * Math.PI / 4, rr = (3 + 10 * h.hv) / sc, ms = Math.max(0.01, h.hv);
      _eu.set(0, -a * 2, 0);
      _qa.setFromEuler(_eu);
      h.motes.setMatrixAt(k, _m4.compose(_pos.set(Math.cos(a) * rr, (3 * Math.sin(t * 1.3 + k * 1.7)) * h.hv, Math.sin(a) * rr), _qa, _s3.set(ms, ms, ms)));
    }
    h.motes.instanceMatrix.needsUpdate = true;
    // Its glow: a slow pulse, brighter open, much brighter as it blooms.
    h.glow.color.setScalar(0.82 + 0.12 * Math.sin(t * 1.7) + 0.12 * h.u + 0.4 * h.bloomE);
    h.heartMat.color.setScalar(0.85 + 0.15 * Math.sin(t * 2.3) + 0.5 * h.bloomE + 0.3 * h.flashT);
    // The spires: softly lit; brighter once rung (until their 30 s are up), flashing as they ring.
    for (const sp of h.spires) {
      const lv = 0.42 + (sp.litAt !== null ? 0.33 : 0) + 0.55 * sp.flash + 0.35 * h.bloomE + 0.04 * Math.sin(t * 2 + sp.k);
      sp.body.color.setScalar(lv);
      sp.tip.color.setScalar(Math.min(1.5, lv + 0.3));
    }
  }

  updateGeode(dt) {
    const G = this.G, p = G.player, C = GEODE;
    if (this.geode && Math.hypot(this.geode.pos.x - p.pos.x, this.geode.pos.z - p.pos.z) > C.drop) this.dropGeode();
    if (!this.geode && !G.terrain.stale && (this.geodeT -= dt) <= 0) { this.geodeT = 0.25; this.placeGeode(); }
    const h = this.geode;
    if (!h) return;
    const cs = Math.cos(h.yaw), sn = Math.sin(h.yaw), world = (lx, ly, lz, out) => out.set(h.pos.x + lx * cs + lz * sn, h.pos.y + ly, h.pos.z - lx * sn + lz * cs);
    const dist = Math.hypot(h.pos.x - p.pos.x, h.pos.z - p.pos.z), near = !p.dead && dist < C.collide;
    const L = this.archLocal(h, _local), r = 2.5 * (p.sizeScale || 1);
    h.clock += dt;
    h.bumpT = Math.max(0, h.bumpT - dt);
    h.flashT = Math.max(0, h.flashT - dt);
    if (!h.seen && dist < 400) {
      h.seen = true;
      if (!this.geodeTip) { this.geodeTip = true; G.ui.notify('A singing geode! Fly down its crystal canyon, then skim past all six spires to make it bloom.', 'info', 4, 1); }
    }
    // Its spires' 30 s: one rung longer ago than that goes dark again.
    let lit = 0;
    for (const sp of h.spires) {
      sp.flash = Math.max(0, sp.flash - dt * 0.8);
      if (sp.litAt !== null && h.clock - sp.litAt > C.litFor) sp.litAt = null;
      if (sp.litAt !== null) {
        lit++;
        if ((sp.humT -= dt) <= 0) { sp.humT = 4; if (dist < 400) G.audio?.tone?.(sp.note, 4.6, { type: 'sine', vol: 0.02 }); } // its hum goes on
      }
    }
    // Open and shut: open for the first part of its cycle. With you in it, or heading straight in from in front or
    // behind, it holds open, or opens early (and faster); it stays open 3 s after you've gone.
    const inZone = near && Math.abs(L.x) < h.s + 14 && Math.abs(L.z) < C.R + 12 && L.y > -C.H - 5 && L.y < C.R + 25;
    const fz = p.forward.x * sn + p.forward.z * cs; // your heading along its canyon (+ out of its front)
    const lined = near && !inZone && Math.abs(L.x) < 45 && L.y > C.lane[0] - 10 && L.y < C.lane[1] + 25;
    const coming = lined && ((L.z > C.R && L.z < C.R + C.wait && fz < -0.6) || (L.z < -C.R && L.z > -C.R - C.wait && fz > 0.6));
    const called = inZone || coming;
    if (called) {
      if (h.ct > C.hold) { if (h.u < 1) h.opens++; else h.holds++; }
      h.ct = Math.min(h.ct, C.hold);
    } else if (h.bloomT > 0) h.ct = Math.min(h.ct, C.hold);
    else h.ct = (h.ct + dt) % C.cycle;
    const want = called || h.bloomT > 0 || h.ct < C.openFor, was = h.u;
    h.u = want ? Math.min(1, h.u + dt * (called ? C.call : C.rate)) : Math.max(0, h.u - dt * C.rate);
    if (dist < 500) { // a soft stone rumble and a tinkle as it opens; a rumble as it closes
      if (was === 0 && h.u > 0) { G.audio?.tone?.(58, 2.6, { type: 'sawtooth', vol: 0.03, slide: 22 }); G.audio?.tone?.(1760, 0.7, { type: 'sine', vol: 0.02, delay: 0.4 }); G.audio?.tone?.(2350, 0.6, { type: 'sine', vol: 0.015, delay: 0.7 }); }
      if (was === 1 && h.u < 1) G.audio?.tone?.(66, 2.6, { type: 'sawtooth', vol: 0.03, slide: -18 });
    }
    // Blooming: wide open, its heart blazing, for a few seconds.
    if (h.bloomT > 0) h.bloomT = Math.max(0, h.bloomT - dt);
    const bt = C.bloomFor - h.bloomT;
    h.bloomE = h.bloomT > 0 ? Math.min(1, bt / 0.8, h.bloomT / 1.2) : 0;
    const e = h.u * h.u * (3 - 2 * h.u), wide = C.open + C.perSpire * lit;
    let s = C.shut + (wide - C.shut) * e;
    s += (C.bloom - s) * h.bloomE;
    h.s = s;
    h.tilt = C.tilt * Math.min(1.25, (s - C.shut) / (C.open - C.shut));
    // The heart rises only once the halves are well apart, and is back inside before they come close.
    const hv = Math.max(0, Math.min(1, (s - C.heartFree) / (C.open - C.heartFree)));
    h.hv = hv * hv * (3 - 2 * hv);
    h.heartY = C.heartLow + (C.heartUp - C.heartLow) * h.hv;
    if (near) {
      // A spire: skim past it and it rings (once each time you come by), lights up and hums its note. All six lit
      // within 30 s and the geode blooms: +40 once.
      for (const sp of h.spires) {
        const dh = Math.hypot(L.x - sp.x, L.z - sp.z), by = L.y < sp.base + sp.h + 10 && L.y > sp.base - 5 && dh < C.spireR + C.chime + r;
        if (by && !sp.inside) {
          const first = sp.litAt === null;
          sp.litAt = h.clock; sp.flash = 1; sp.humT = 4; sp.rung++; h.chimes++;
          G.audio?.tone?.(sp.note, 4.2, { type: 'sine', vol: 0.06 });
          G.audio?.tone?.(sp.note * 2, 2.4, { type: 'sine', vol: 0.02 });
          G.audio?.tone?.(sp.note * 3, 1.2, { type: 'sine', vol: 0.008 });
          const tp = world(sp.x, sp.base + sp.h - 3, sp.z, new THREE.Vector3());
          G.fx.emit(tp, 16, { colors: [GEODE_SPIRES[sp.k], '#ffffff'], speed: 6, life: 1.4, size: 1.8, gravity: 2, drag: 0.8 });
          if (first) { lit++; if (lit < C.spires.length) G.fx.popText(tp.setY(tp.y + 8), `${lit} of ${C.spires.length}`); }
        }
        sp.inside = by;
      }
      if (lit >= C.spires.length && h.spires.length >= C.spires.length) {
        h.bloomT = C.bloomFor; h.songs++;
        for (const sp of h.spires) { sp.litAt = null; sp.flash = 1; }
        lit = 0;
        for (let k = 0; k < C.notes.length; k++) G.audio?.tone?.(C.notes[k], 3.4, { type: 'triangle', vol: 0.05, delay: k * 0.13 });
        G.audio?.tone?.(C.notes[0] / 2, 4, { type: 'sine', vol: 0.06, delay: 0.8 });
        G.audio?.sparkle?.();
        const hp = world(0, C.heartUp, 0, new THREE.Vector3());
        G.fx.emit(hp, 60, { colors: GEODE_CRYSTALS.concat(GEODE_SPIRES), speed: 22, life: 2, size: 2.6, drag: 0.5 });
        G.ui.flash?.('#f0e0ff', 0.2);
        if (!h.sang) {
          h.sang = true;
          G.score += C.songScore;
          G.fx.popText(p.pos.clone().setY(p.pos.y + 6), `+${C.songScore} Crystal song!`);
        } else G.fx.popText(p.pos.clone().setY(p.pos.y + 6), 'Crystal song!');
      }
      // Down the canyon between its halves, end to end (either way): +30 once; a glittering chime every time.
      const E = C.R + 2, mz = h.mz, inLane = Math.abs(L.x) < h.s + 3 && L.y > C.lane[0] && L.y < C.lane[1];
      if (mz !== null && !p.landed) {
        if (mz > E && L.z <= E && inLane) h.state = 'front';
        else if (mz < -E && L.z >= -E && inLane) h.state = 'back';
        if (h.state && !(Math.abs(L.x) < h.s + 12 && L.y > -C.H - 5 && L.y < C.R + 10 && Math.abs(L.z) < E + 12)) h.state = null;
        if ((h.state === 'front' && L.z < -E) || (h.state === 'back' && L.z > E)) {
          h.state = null; h.throughs++; h.flashT = 1;
          if (!h.got) {
            h.got = C.throughScore;
            G.score += C.throughScore;
            G.fx.popText(p.pos.clone().setY(p.pos.y + 6), `+${C.throughScore} Through the geode!`);
          }
          G.audio?.sparkle?.();
          for (const k of [0, 2, 4]) G.audio?.tone?.(C.notes[k] * 2, 1.6, { type: 'sine', vol: 0.03, delay: k * 0.05 });
          G.fx.emit(p.pos, 30, { colors: GEODE_CRYSTALS, speed: 14, life: 1.3, size: 2, drag: 0.6 });
        }
      }
      // Solid: the halves (but not their hollows), the heart, the dais, the spires and the boulders. A knock, a
      // glassy tonk, and you're pushed clear.
      let hit = false;
      const push = (mx, my, mz2) => { p.pos.x += mx * cs + mz2 * sn; p.pos.z += -mx * sn + mz2 * cs; p.pos.y += my; L.x += mx; L.y += my; L.z += mz2; hit = true; };
      const ell = (cx, cy, cz, ex, ey, ez) => { // out of an egg: scaled out along the line from its middle
        const dx = L.x - cx, dy = L.y - cy, dz = L.z - cz, k = Math.hypot(dx / (ex + r), dy / (ey + r), dz / (ez + r));
        if (k >= 1) return null;
        if (k < 1e-4) return [0, ey + r, 0];
        const m = 1 / k - 1;
        return [dx * m, dy * m, dz * m];
      };
      const pv = (v) => { if (v) push(v[0], v[1], v[2]); };
      for (const hf of h.halves) {
        const sx = hf.sx, [hx, hy] = this.geodeHalf(h, sx, L.x, L.y, _gq), hz = L.z, d = Math.hypot(hx, hy, hz);
        if (sx * hx < -r || hy < -C.H - r || d > C.R + r) continue;
        if (d < C.hollow - r && hy > C.bed + 3 + r) continue; // in its crystal hollow
        let best = null, bl = Infinity;
        const cand = (vx, vy, vz) => { const l = Math.hypot(vx, vy, vz); if (l < bl) { bl = l; best = [vx, vy, vz]; } };
        const k0 = (C.R + r - d) / (d || 1);
        cand(hx * k0, hy * k0, hz * k0); // off its outside
        cand(-sx * r - hx, 0, 0); // out of its cut face
        if (hy > C.bed + 3 + r && d > C.hollow - r) { const k1 = (C.hollow - r - d) / d; cand(hx * k1, hy * k1, hz * k1); } // into its hollow
        if (d < C.hollow - r) cand(0, C.bed + 3 + r - hy, 0); // up onto its crystal floor
        const a = -sx * h.tilt, c = Math.cos(a), s2 = Math.sin(a); // back into the geode's frame
        push(best[0] * c - best[1] * s2, best[0] * s2 + best[1] * c, best[2]);
      }
      const sc = h.heart.scale.x;
      pv(ell(0, h.heart.position.y, 0, C.heart[0] * sc, C.heart[1] * sc, C.heart[0] * sc));
      const [ra, rb] = C.dais;
      if (L.y < -C.H + r && L.y > -C.H - 30 && (L.x / (ra * 1.1)) ** 2 + (L.z / (rb * 1.1)) ** 2 < 1) push(0, -C.H + r - L.y, 0);
      for (const sp of h.spires) {
        const top = sp.base + sp.h, yy = L.y - sp.base;
        if (yy < -10 || L.y > top + r) continue;
        const dx = L.x - sp.x, dz = L.z - sp.z, d = Math.hypot(dx, dz), rr = (L.y > top - 8 ? C.spireR * 0.82 * Math.max(0.1, (top - L.y) / 8) : C.spireR) + r;
        if (d < rr) { const m = (rr - d) / (d || 1); push(d > 1e-3 ? dx * m : rr, 0, d > 1e-3 ? dz * m : 0); }
      }
      for (const b of h.boulders) pv(ell(...b));
      if (hit) {
        h.state = null;
        if (h.bumpT <= 0) {
          h.bumpT = C.bumpEvery; h.knocks++;
          p.damage(C.dmg);
          G.audio?.tone?.(1180, 0.14, { type: 'sine', vol: 0.06, slide: -420 });
          G.audio?.tone?.(590, 0.2, { type: 'triangle', vol: 0.03, slide: -200 });
          G.fx.emit(p.pos, 14, { colors: ['#d9b8ff', '#a8f4ec', '#ffffff'], speed: 10, life: 0.7, size: 1.6, drag: 0.8 });
        }
      }
      h.mz = p.landed ? null : L.z;
    } else {
      h.mz = null; h.state = null;
      for (const sp of h.spires) sp.inside = false;
    }
    h.lit = lit;
    if (dist < C.drop) this.poseGeode(dt);
  }

  // ---------- Metropolis' Grand Clockworks ----------
  get clockInfo() { return this.clock; }

  dropClock() {
    if (!this.clock) return;
    this.G.scene.remove(this.clock.group);
    for (const geo of new Set(this.clock.geos)) geo.dispose();
    for (const im of this.clock.insts) im.dispose(); // its figurines and doves
    for (const m of this.clock.mats) m.dispose(); // its doors' and beacon's own
    this.clock = null;
  }

  // An avenue crossing out ahead, flat, dry and clear, in a district low enough for the tower to stand out.
  placeClock() {
    const G = this.G, p = G.player, C = CLOCK, B = G.world.city, sea = G.world.seaLevel, f = p.forward.clone().setY(0);
    if (!B) return null;
    if (f.lengthSq() < 1e-6) f.set(0, 0, -1);
    f.normalize();
    const L = Math.min(1, this.clockMiss / 8); // after 2 s with no crossing to stand on, it settles for a wider look
    const near = C.near - 150 * L, far = C.far + 200 * L, side = C.side + 0.5 * L, dense = C.dense + 0.3 * L, tall = C.tall + 20 * L;
    const S = 4 * B, mid = CITY_AVENUE / 2; // an avenue on every 4th line; a crossing's middle 20 m in from both
    const cands = [];
    for (let I = Math.floor((p.pos.x - far) / S); I <= Math.ceil((p.pos.x + far) / S); I++) {
      for (let J = Math.floor((p.pos.z - far) / S); J <= Math.ceil((p.pos.z + far) / S); J++) {
        const x = I * S + mid, z = J * S + mid, dx = x - p.pos.x, dz = z - p.pos.z, d = dx * f.x + dz * f.z, sd = dz * f.x - dx * f.z;
        if (d < near || Math.hypot(dx, dz) > far || Math.abs(sd) > side * d) continue; // (never so far it's dropped at once)
        cands.push({ x, z, k: Math.abs(sd) + 0.3 * Math.abs(d - (near + far) / 2) });
      }
    }
    cands.sort((a, b) => a.k - b.k);
    // The rendered ground and roofs are flat between the points of an 8 m grid (and roofs are sheer): check those.
    const grid = (x, z, hw, fn) => {
      for (let X = Math.ceil((x - hw) / 8) * 8; X <= x + hw; X += 8) for (let Z = Math.ceil((z - hw) / 8) * 8; Z <= z + hw; Z += 8) if (fn(X, Z) === false) return false;
      return true;
    };
    for (const c of cands) {
      if (cityDensity(c.x, c.z) > dense) continue;
      let hi = -Infinity, lo = Infinity;
      if (!grid(c.x, c.z, C.leg[1] + 1.5, (X, Z) => { const gh = G.terrain.surfaceHeight(X, Z); hi = Math.max(hi, gh); lo = Math.min(lo, gh); return hi - lo <= 3; })) continue;
      if (!Number.isFinite(hi) || lo < sea + 2) continue; // not on the quay, not in the harbour
      let roof = -Infinity;
      if (!grid(c.x, c.z, C.around, (X, Z) => { const gh = G.terrain.surfaceHeight(X, Z) - hi; roof = Math.max(roof, gh); return gh <= tall; })) continue;
      this.clockMiss = 0;
      return this.buildClock(c.x, hi, c.z, lo, Math.max(0, roof));
    }
    this.clockMiss++;
    return null;
  }

  buildClock(x, y, z, lo, roof) {
    const G = this.G, C = CLOCK, lam = (o = {}) => new THREE.MeshLambertMaterial({ color: '#ffffff', flatShading: true, vertexColors: true, ...o });
    const M = (this.clockMats ||= {
      paint: lam(), // stone, gold, verdigris, the figurines: coloured per piece
      lit: new THREE.MeshBasicMaterial({ vertexColors: true }), // the clock faces, lit at golden hour
      bronze: lam({ side: THREE.DoubleSide }), // the bells (you can see up into them)
      dove: lam(), // the doves' bodies and wings
    });
    const doorMat = lam({ emissive: '#ff8a3a', emissiveIntensity: 0 }); // the doors glow as it winds up
    const beaconMat = new THREE.MeshBasicMaterial({ color: '#ff5a4a' });
    const g = new THREE.Group(), geos = [], insts = [], mats = [doorMat, beaconMat];
    g.position.set(x, y, z);
    const part = (list, geo, color, m) => {
      const q = geo.index ? geo.toNonIndexed() : geo;
      if (q !== geo) geo.dispose();
      if (q.attributes.uv) q.deleteAttribute('uv');
      if (q.attributes.normal) q.deleteAttribute('normal');
      if (m) q.applyMatrix4(m);
      _col.set(color);
      const n = q.attributes.position.count, c = new Float32Array(n * 3);
      for (let i = 0; i < n; i++) { c[i * 3] = _col.r; c[i * 3 + 1] = _col.g; c[i * 3 + 2] = _col.b; }
      q.setAttribute('color', new THREE.BufferAttribute(c, 3));
      list.push(q);
      return q;
    };
    const mat = (px, py, pz, ry = 0, rx = 0, rz = 0, sx = 1, sy = 1, sz = 1) => { _eu.set(rx, ry, rz); return _m4.makeRotationFromEuler(_eu).scale(_s3.set(sx, sy, sz)).setPosition(px, py, pz); };
    const box = (list, color, x0, x1, y0, y1, z0, z1) => part(list, new THREE.BoxGeometry(x1 - x0, y1 - y0, z1 - z0), color, mat((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2));
    const stone = (k) => CLOCK_STONE[k % CLOCK_STONE.length];
    const merged = (list, material, parent) => {
      if (!list.length) return null;
      const geo = mergeGeometries(list);
      for (const q of list) q.dispose();
      if (!geo) return null;
      geo.computeVertexNormals();
      geos.push(geo);
      const m = new THREE.Mesh(geo, material);
      parent.add(m);
      return m;
    };
    // A face's pieces are made facing +z, then turned to face k (0 +z, 1 +x, 2 -z, 3 -x).
    const faceRot = (k) => new THREE.Matrix4().makeRotationY(k * Math.PI / 2);
    const onFaces = (list, fn) => { for (let k = 0; k < 4; k++) { const F = []; fn(F, k); const R = faceRot(k); for (const q of F) { q.applyMatrix4(R); list.push(q); } } };
    const S = [], LT = []; // the stone (and gold) and the lit clock faces
    // ----- the legs: four stone piers on sunk plinths, the avenues running on between them -----
    const [l0, l1] = C.leg, A = C.arch, base = lo - y - 2;
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
      const xa = Math.min(sx * l0, sx * l1), xb = Math.max(sx * l0, sx * l1), za = Math.min(sz * l0, sz * l1), zb = Math.max(sz * l0, sz * l1);
      const ox = (v) => (v > 0 ? 0.6 : -0.6); // (out to its outer sides only: never into the lanes)
      box(S, '#b8a888', sx > 0 ? xa : xa + ox(sx), sx > 0 ? xb + ox(sx) : xb, base, 1.6, sz > 0 ? za : za + ox(sz), sz > 0 ? zb + ox(sz) : zb); // its plinth, sunk 2 m under the street
      box(S, stone(sx + sz + 2), xa, xb, 1.6, A, za, zb);
      box(S, CLOCK_TRIM, xa - 0.5, xb + 0.5, A - 5, A - 3.6, za - 0.5, zb + 0.5); // a band near its top
      for (const t of [0.3, 0.7]) { // gold stripes up its two outer faces
        const gx = xa + (xb - xa) * t, gz = za + (zb - za) * t;
        box(S, CLOCK_GOLD, gx - 0.35, gx + 0.35, 4, A - 6, sz > 0 ? zb : za - 0.25, sz > 0 ? zb + 0.25 : za);
        box(S, CLOCK_GOLD, sx > 0 ? xb : xa - 0.25, sx > 0 ? xb + 0.25 : xa, 4, A - 6, gz - 0.35, gz + 0.35);
      }
    }
    // ----- the parade deck, its ledge and doorways -----
    const H = C.half;
    box(S, stone(1), -H, H, A, C.deck, -H, H);
    onFaces(S, (F, k) => {
      box(F, CLOCK_GOLD, -H - 0.4, H + 0.4, A, A + 1.4, H, H + 0.4); // a gold band over the archway
      for (let s = 0; s < 4; s++) box(F, s % 2 ? CLOCK_TRIM : stone(s), -12 + s * 3, 12 - s * 3, A + 1.4 + s * 0.9, A + 2.3 + s * 0.9, H, H + 0.5); // a stepped deco crest over it
      box(F, CLOCK_TRIM, -H + 1, H - 1, C.ledge - 0.8, C.ledge, H, C.ledgeOut); // the ledge
      for (let px = -22; px <= 22; px += 4) box(F, CLOCK_GOLD, px - 0.15, px + 0.15, C.ledge, C.ledge + 1.4, C.ledgeOut - 0.4, C.ledgeOut - 0.1); // its rail's posts
      box(F, CLOCK_GOLD, -H + 1, H - 1, C.ledge + 1.4, C.ledge + 1.7, C.ledgeOut - 0.45, C.ledgeOut - 0.05);
      const [dx, dw, dh] = C.door;
      for (const s of [-1, 1]) { // a dark doorway each end, framed in gold
        box(F, '#1c1a24', s * dx - dw, s * dx + dw, C.ledge, C.ledge + dh, H, H + 0.05);
        box(F, CLOCK_GOLD, s * dx - dw - 0.5, s * dx + dw + 0.5, C.ledge + dh, C.ledge + dh + 0.6, H, H + 0.2);
        for (const e of [-1, 1]) box(F, CLOCK_GOLD, s * dx + e * (dw + 0.25) - 0.25, s * dx + e * (dw + 0.25) + 0.25, C.ledge, C.ledge + dh, H, H + 0.2);
      }
      for (let px = -9; px <= 9; px += 4.5) box(F, CLOCK_TRIM, px - 0.4, px + 0.4, C.ledge + 2, C.deck - 1, H, H + 0.3); // fluting
    });
    // ----- the clock storey: a stone core, and on each face a facade round a square window behind its open dial -----
    const [s0, s1] = C.storey, [fy, fR, fr] = C.face, W = 9.5;
    box(S, stone(2), -21, 21, s0, s1, -21, 21);
    onFaces(S, (F, k) => {
      const w = k % 2 ? 21 : 23; // (the ±z facades run out to the corners; the ±x ones in between them)
      box(F, stone(k), -w, -W, s0, s1, 21, 23);
      box(F, stone(k + 1), W, w, s0, s1, 21, 23);
      box(F, stone(k + 2), -W, W, s0, fy - W, 21, 23);
      box(F, stone(k + 3), -W, W, fy + W, s1, 21, 23);
      for (const s of [-1, 1]) for (const e of [0, 1]) box(F, e ? CLOCK_GOLD : CLOCK_TRIM, s * (17 + e * 2.2) - 0.45, s * (17 + e * 2.2) + 0.45, s0 + 3, s1 - 3 - e * 6, 23, 23.35); // fins
      box(F, '#1c1a24', -W, W, fy - W, fy + W, 21, 21.05); // the back of the window
      part(F, new THREE.CylinderGeometry(fr + 0.3, fr + 0.3, 0.3, 32), '#1c2244', mat(0, fy, 21.2, 0, Math.PI / 2)); // the dark plate behind the gears
      // The dial: a ring of numerals with its middle open, gold-rimmed, lit.
      part(F, new THREE.TorusGeometry(fR, 0.7, 6, 40), CLOCK_GOLD, mat(0, fy, 23.9));
      part(F, new THREE.TorusGeometry(fr, 0.4, 6, 32), CLOCK_GOLD, mat(0, fy, 23.95));
      for (let n = 0; n < 12; n++) { // the hours: bars, gold on the quarters
        const a = n * Math.PI / 6, big = n % 3 === 0, hw = big ? 0.75 : 0.45, hh = big ? 1.9 : 1.3, rr = (fR + fr) / 2;
        part(F, new THREE.BoxGeometry(hw * 2, hh * 2, 0.3), big ? CLOCK_GOLD : CLOCK_NAVY, mat(Math.sin(a) * rr, fy + Math.cos(a) * rr, 24.1, 0, 0, -a));
      }
      part(F, new THREE.CylinderGeometry(0.9, 0.9, 1.2, 12), CLOCK_GOLD, mat(0, fy, 24.4, 0, Math.PI / 2)); // the hands' boss
    });
    onFaces(LT, (F) => { // the dial's ring itself, cream and lit (its middle open on the gears)
      const ring = new THREE.Shape();
      ring.absarc(0, 0, fR, 0, Math.PI * 2, false);
      const hole = new THREE.Path();
      hole.absarc(0, 0, fr, 0, Math.PI * 2, true);
      ring.holes.push(hole);
      part(F, new THREE.ExtrudeGeometry(ring, { depth: 0.8, bevelEnabled: false, curveSegments: 40 }), CLOCK_CREAM, mat(0, fy, 23.2));
    });
    // ----- the cornice, the belfry's pillars and roof, the crown and spire -----
    box(S, CLOCK_TRIM, -H - 0.5, H + 0.5, C.cornice[0], C.cornice[0] + 1.5, -H - 0.5, H + 0.5);
    box(S, stone(3), -H - 0.5, H + 0.5, C.cornice[0] + 1.5, C.cornice[1], -H - 0.5, H + 0.5);
    box(S, CLOCK_GOLD, -H - 0.7, H + 0.7, C.cornice[1] - 0.6, C.cornice[1], -H - 0.7, H + 0.7);
    const [b0, b1] = C.belfry, P = C.pillar;
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
      const xa = Math.min(sx * P, sx * (H - 0.5)), xb = Math.max(sx * P, sx * (H - 0.5)), za = Math.min(sz * P, sz * (H - 0.5)), zb = Math.max(sz * P, sz * (H - 0.5));
      box(S, stone(sx - sz + 2), xa, xb, b0, b1, za, zb);
      box(S, CLOCK_GOLD, (xa + xb) / 2 - 0.4, (xa + xb) / 2 + 0.4, b0 + 3, b1 - 3, sz > 0 ? zb : za - 0.3, sz > 0 ? zb + 0.3 : za);
      box(S, CLOCK_GOLD, sx > 0 ? xb : xa - 0.3, sx > 0 ? xb + 0.3 : xa, b0 + 3, b1 - 3, (za + zb) / 2 - 0.4, (za + zb) / 2 + 0.4);
    }
    onFaces(S, (F) => { for (let s = 0; s < 3; s++) box(F, s % 2 ? CLOCK_GOLD : CLOCK_TRIM, -P + s * 1.2, P - s * 1.2, b1 - 1.6 - s * 1.1, b1 - 0.5 - s * 1.1, H - 1, H - 0.5); }); // the openings' stepped heads
    box(S, '#6a5038', -P, P, b1 - 1.4, b1, -0.7, 0.7); // the great bell's beam
    box(S, CLOCK_GREEN, -H - 0.5, H + 0.5, C.roof[0], C.roof[1], -H - 0.5, H + 0.5);
    box(S, CLOCK_GOLD, -H - 0.7, H + 0.7, C.roof[1] - 0.8, C.roof[1], -H - 0.7, H + 0.7);
    C.crown.forEach(([w, c0, c1], i) => {
      box(S, i ? CLOCK_GREEN : stone(i), -w, w, c0, c1, -w, w);
      box(S, CLOCK_GOLD, -w - 0.4, w + 0.4, c1 - 0.8, c1, -w - 0.4, w + 0.4);
      onFaces(S, (F) => { // a sunburst of gold fins, tallest in the middle
        const n = i ? 3 : 5;
        for (let j = 0; j < n; j++) { const fx = (j - (n - 1) / 2) * (w * 1.4 / n), up = (c1 - c0 - 3) * (1 - 0.35 * Math.abs(j - (n - 1) / 2) / ((n - 1) / 2 || 1)); box(F, CLOCK_GOLD, fx - 0.4, fx + 0.4, c0 + 1, c0 + 1 + up, w, w + 0.4); }
      });
    });
    const [dy, dr] = C.dome, [sp0, sp1, spr] = C.spire;
    part(S, new THREE.SphereGeometry(dr, 16, 8, 0, Math.PI * 2, 0, Math.PI / 2), CLOCK_GOLD, mat(0, dy, 0));
    part(S, new THREE.CylinderGeometry(spr * 0.6, spr * 1.2, sp0 - dy - dr + 1, 8), CLOCK_TRIM, mat(0, (dy + dr - 1 + sp0) / 2, 0));
    part(S, new THREE.ConeGeometry(spr, sp1 - sp0, 8), CLOCK_GOLD, mat(0, (sp0 + sp1) / 2, 0));
    for (let s = 0; s < 3; s++) { const hy = sp0 + 4 + s * 7; part(S, new THREE.TorusGeometry(spr * (1 - (hy - sp0) / (sp1 - sp0)) + 0.1, 0.3, 4, 16), CLOCK_GOLD, mat(0, hy, 0, 0, Math.PI / 2)); } // rings up the spire
    merged(S, M.paint, g);
    merged(LT, M.lit, g);
    const beacon = new THREE.Mesh(new THREE.SphereGeometry(C.beacon[1], 12, 8), beaconMat);
    geos.push(beacon.geometry);
    beacon.position.y = C.beacon[0];
    g.add(beacon);
    // ----- what moves on each face: the gears, the hands, the doors -----
    const gearGeo = (R, n, color) => {
      const L2 = [];
      part(L2, new THREE.CylinderGeometry(R * 0.84, R * 0.84, 0.5, 24), color, mat(0, 0, 0, 0, Math.PI / 2));
      for (let t = 0; t < n; t++) { const a = t * Math.PI * 2 / n; part(L2, new THREE.BoxGeometry(R * 0.32, R * 0.24, 0.5), color, mat(Math.sin(a) * R * 0.9, Math.cos(a) * R * 0.9, 0, 0, 0, -a)); }
      for (let t = 0; t < 4; t++) { const a = t * Math.PI / 2 + 0.4; part(L2, new THREE.BoxGeometry(R * 0.2, R * 0.9, 0.56), '#7a5a24', mat(Math.sin(a) * R * 0.4, Math.cos(a) * R * 0.4, 0, 0, 0, -a)); } // spokes
      part(L2, new THREE.CylinderGeometry(R * 0.18, R * 0.18, 0.8, 10), '#ffe08a', mat(0, 0, 0, 0, Math.PI / 2));
      const q = mergeGeometries(L2); for (const e of L2) e.dispose(); q.computeVertexNormals(); geos.push(q); return q;
    };
    // Three gears in mesh, on two planes (the middle one behind, the others a step in front): 1.5 m behind the dial.
    const GEARS = [[-2.2, 0.8, 21.8, 4.6, 16, 0], [3.4, -1.8, 22.35, 3, 11, 1], [-3.2, -4.4, 22.35, 2, 8, 2]];
    const gearGeos = GEARS.map(([, , , R, n, c]) => gearGeo(R, n, CLOCK_BRASS[c]));
    const handGeo = (len, w, color) => {
      const L2 = [];
      part(L2, new THREE.BoxGeometry(w, len, 0.2), color, mat(0, len / 2 - 1.2, 0));
      part(L2, new THREE.ConeGeometry(w * 1.1, 2, 4), color, mat(0, len - 0.2, 0, 0, 0, 0, 1, 1, 0.08)); // a flat arrowhead, no deeper than the hand
      part(L2, new THREE.BoxGeometry(w * 1.8, 2.4, 0.2), color, mat(0, -1.6, 0)); // its counterweight
      const q = mergeGeometries(L2); for (const e of L2) e.dispose(); q.computeVertexNormals(); geos.push(q); return q;
    };
    const minGeo = handGeo(12.2, 0.8, '#ffd36a'), hourGeo = handGeo(8, 1.2, '#ffc83a');
    const doorGeo = (() => { // a red door with a gold panel, from its outer edge at x = 0 (it slides aside on the facade)
      const [, dw, dh] = C.door, L2 = [];
      part(L2, new THREE.BoxGeometry(dw * 2, dh, 0.3), '#d8463a', mat(dw, dh / 2, 0.15));
      part(L2, new THREE.BoxGeometry(dw * 1.2, dh * 0.6, 0.12), CLOCK_GOLD, mat(dw, dh / 2, 0.36));
      part(L2, new THREE.SphereGeometry(0.3, 6, 4), CLOCK_GOLD, mat(dw * 1.8, dh * 0.45, 0.5));
      const q = mergeGeometries(L2); for (const e of L2) e.dispose(); q.computeVertexNormals(); geos.push(q); return q;
    })();
    const faces = [];
    for (let k = 0; k < 4; k++) {
      const fg = new THREE.Group();
      fg.rotation.y = k * Math.PI / 2;
      g.add(fg);
      const gears = GEARS.map(([gx, gy2, gz, R], i) => { const m = new THREE.Mesh(gearGeos[i], M.paint); m.position.set(gx, fy + gy2, gz); fg.add(m); return { m, R }; });
      const min = new THREE.Mesh(minGeo, M.paint), hr = new THREE.Mesh(hourGeo, M.paint);
      hr.position.set(0, fy, 24.47); min.position.set(0, fy, 24.75); // (each clear of the gold ring it sweeps over, and of each other)
      fg.add(min, hr);
      const doors = [-1, 1].map((s) => { const d = new THREE.Mesh(doorGeo, doorMat); d.position.set(s * (C.door[0] + C.door[1]), C.ledge, H + 0.25); d.scale.x = -s; fg.add(d); return d; });
      faces.push({ k, gears, min, hr, doors });
    }
    // ----- the bells -----
    const bellProfile = [[0.01, 0], [0.24, 0], [0.27, -0.12], [0.3, -0.4], [0.36, -0.7], [0.46, -0.9], [0.5, -1], [0.46, -1]].map(([a, b]) => new THREE.Vector2(a * 14, b * CLOCK.bell[2]));
    const bellGeo = (() => {
      const L2 = [];
      part(L2, new THREE.LatheGeometry(bellProfile, 20), '#d9a441');
      part(L2, new THREE.TorusGeometry(6.6, 0.35, 4, 20), '#ffd36a', mat(0, -0.95 * C.bell[2], 0, 0, Math.PI / 2)); // a gold lip
      part(L2, new THREE.CylinderGeometry(0.25, 0.25, 11, 6), '#6a5038', mat(0, -6.5, 0)); // the clapper's rod
      part(L2, new THREE.SphereGeometry(1.3, 8, 6), '#8a6a3a', mat(0, -12.2, 0)); // and its ball
      part(L2, new THREE.BoxGeometry(4.6, 1.2, 1.6), '#6a5038', mat(0, 0.4, 0)); // its yoke
      const q = mergeGeometries(L2); for (const e of L2) e.dispose(); q.computeVertexNormals(); geos.push(q); return q;
    })();
    const bell = new THREE.Mesh(bellGeo, M.bronze);
    bell.position.y = b1 - 1.4;
    g.add(bell);
    const small = [];
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
      const sb = new THREE.Mesh(bellGeo, M.bronze), sc = (b1 - C.bellsLow) / C.bell[2];
      sb.position.set(sx * C.bells, b1, sz * C.bells);
      sb.scale.setScalar(sc);
      g.add(sb);
      small.push({ m: sb, sx, sz, ph: small.length * 1.3 });
    }
    // ----- the figurines: five wind-up figures, one of each on every face -----
    const FIG = [];
    const fig = (fn) => { const L2 = []; fn(L2); const q = mergeGeometries(L2); for (const e of L2) e.dispose(); q.computeVertexNormals(); geos.push(q); FIG.push(q); };
    const skin = '#f2c8a0', P2 = (L2, geo, c, ...m) => part(L2, geo, c, mat(...m));
    fig((L2) => { // a drummer in a red coat and a tall black busby
      P2(L2, new THREE.BoxGeometry(0.5, 1.6, 0.5), '#ffffff', -0.35, 0.8, 0); P2(L2, new THREE.BoxGeometry(0.5, 1.6, 0.5), '#ffffff', 0.35, 0.8, 0);
      P2(L2, new THREE.CylinderGeometry(0.8, 0.95, 1.8, 8), '#e04848', 0, 2.5, 0);
      P2(L2, new THREE.SphereGeometry(0.62, 8, 6), skin, 0, 3.8, 0);
      P2(L2, new THREE.CylinderGeometry(0.55, 0.62, 1.5, 8), '#1c1c24', 0, 4.9, 0);
      P2(L2, new THREE.CylinderGeometry(0.85, 0.85, 0.9, 12), '#ffffff', 0, 2.1, 0.95, 0, Math.PI / 2);
      P2(L2, new THREE.TorusGeometry(0.85, 0.08, 4, 12), CLOCK_GOLD, 0, 2.1, 1.4);
    });
    fig((L2) => { // a trumpeter in blue, horn raised
      P2(L2, new THREE.BoxGeometry(0.5, 1.6, 0.5), '#24305e', -0.35, 0.8, 0); P2(L2, new THREE.BoxGeometry(0.5, 1.6, 0.5), '#24305e', 0.35, 0.8, 0);
      P2(L2, new THREE.CylinderGeometry(0.8, 0.95, 1.8, 8), '#3d6fd1', 0, 2.5, 0);
      P2(L2, new THREE.SphereGeometry(0.62, 8, 6), skin, 0, 3.8, 0);
      P2(L2, new THREE.CylinderGeometry(0.66, 0.66, 0.4, 10), '#ffc83a', 0, 4.4, 0);
      P2(L2, new THREE.CylinderGeometry(0.5, 0.08, 1.3, 8), CLOCK_GOLD, 0, 3.7, 0.95, 0, Math.PI / 2 - 0.3);
    });
    fig((L2) => { // a dancing pair, arm in arm
      P2(L2, new THREE.ConeGeometry(1, 2.4, 10), '#ff7ab8', -0.7, 1.2, 0); P2(L2, new THREE.CylinderGeometry(0.42, 0.5, 1, 8), '#ff7ab8', -0.7, 2.7, 0);
      P2(L2, new THREE.SphereGeometry(0.5, 8, 6), skin, -0.7, 3.5, 0); P2(L2, new THREE.SphereGeometry(0.4, 6, 4), '#8a4a2a', -0.7, 3.8, -0.2);
      P2(L2, new THREE.BoxGeometry(0.4, 1.5, 0.4), '#5a3a8a', 0.45, 0.75, 0); P2(L2, new THREE.BoxGeometry(0.4, 1.5, 0.4), '#5a3a8a', 1.05, 0.75, 0);
      P2(L2, new THREE.CylinderGeometry(0.5, 0.55, 1.6, 8), '#7a4ad0', 0.75, 2.3, 0);
      P2(L2, new THREE.SphereGeometry(0.52, 8, 6), skin, 0.75, 3.5, 0); P2(L2, new THREE.CylinderGeometry(0.45, 0.5, 0.6, 8), '#1c1c24', 0.75, 4.1, 0);
      P2(L2, new THREE.BoxGeometry(1.2, 0.3, 0.3), skin, 0, 2.6, 0.3);
    });
    fig((L2) => { // a little yellow plane on a stand
      P2(L2, new THREE.CylinderGeometry(0.16, 0.3, 2.2, 6), '#6a6a72', 0, 1.25, 0);
      P2(L2, new THREE.CylinderGeometry(0.55, 0.4, 2.2, 8), '#ffd23a', 0, 2.8, 0, 0, Math.PI / 2);
      P2(L2, new THREE.BoxGeometry(4, 0.18, 1), '#e04848', 0, 2.9, 0.3);
      P2(L2, new THREE.BoxGeometry(1.4, 0.14, 0.5), '#e04848', 0, 2.9, -0.8);
      P2(L2, new THREE.BoxGeometry(0.14, 0.9, 0.5), '#e04848', 0, 3.3, -0.8);
      P2(L2, new THREE.BoxGeometry(1.6, 0.16, 0.1), '#3a3a40', 0, 2.8, 1.2);
    });
    fig((L2) => { // a baker in white with a pink cake held high
      P2(L2, new THREE.BoxGeometry(0.5, 1.6, 0.5), '#8a8a96', -0.35, 0.8, 0); P2(L2, new THREE.BoxGeometry(0.5, 1.6, 0.5), '#8a8a96', 0.35, 0.8, 0);
      P2(L2, new THREE.CylinderGeometry(0.85, 1, 1.8, 8), '#f8f4ec', 0, 2.5, 0);
      P2(L2, new THREE.SphereGeometry(0.62, 8, 6), skin, 0, 3.8, 0);
      P2(L2, new THREE.CylinderGeometry(0.7, 0.5, 1.3, 8), '#ffffff', 0, 4.8, 0);
      P2(L2, new THREE.CylinderGeometry(0.9, 0.9, 0.7, 12), '#ff9ac8', 0, 5.0, 0.9); P2(L2, new THREE.SphereGeometry(0.22, 6, 4), '#e02a3a', 0, 5.5, 0.9);
    });
    const figs = FIG.map((geo) => {
      const im = new THREE.InstancedMesh(geo, M.paint, 4);
      im.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      im.frustumCulled = false;
      g.add(im);
      insts.push(im);
      return im;
    });
    // ----- the doves that circle over the rooftops round it -----
    const doveGeo = (() => {
      const L2 = [];
      part(L2, new THREE.BoxGeometry(0.5, 0.5, 1.6), '#f4f2ea', mat(0, 0, 0));
      part(L2, new THREE.SphereGeometry(0.34, 6, 4), '#ffffff', mat(0, 0.2, 0.9));
      part(L2, new THREE.ConeGeometry(0.1, 0.3, 4), '#ffb03a', mat(0, 0.18, 1.3, 0, Math.PI / 2));
      const q = mergeGeometries(L2); for (const e of L2) e.dispose(); q.computeVertexNormals(); geos.push(q); return q;
    })();
    const wingGeo = (() => { // a wing, from its root at x = 0 out along +x
      const L2 = [];
      part(L2, new THREE.BoxGeometry(1.8, 0.08, 0.8), '#ecebe4', mat(0.9, 0, 0));
      const q = mergeGeometries(L2); for (const e of L2) e.dispose(); q.computeVertexNormals(); geos.push(q); return q;
    })();
    const doves = new THREE.InstancedMesh(doveGeo, M.dove, C.doves), doveWings = new THREE.InstancedMesh(wingGeo, M.dove, C.doves * 2);
    for (const im of [doves, doveWings]) { im.instanceMatrix.setUsage(THREE.DynamicDrawUsage); im.frustumCulled = false; g.add(im); insts.push(im); }
    const flyY = Math.max(C.roof[1] + 6, roof + 22); // over every roof round it
    const doveList = Array.from({ length: C.doves }, (_, i) => ({ r: 32 + 24 * ghash(i, 1, 91), y: flyY + 34 * ghash(i, 2, 91), a: i * 2.39996, w: (0.25 + 0.15 * ghash(i, 3, 91)) * (i % 3 ? 1 : -1), ph: i * 1.7 }));
    G.scene.add(g);
    this.clock = {
      group: g, geos, insts, mats, pos: g.position, yaw: 0, gy: y, lo, roof, faces, bell, small, figs, doves, doveWings, doveList, beacon, beaconMat, doorMat,
      ct: C.cycle - 6, hour: Math.floor(ghash(x, z, 5) * 12), bellA: 0, kickT: 0, door: 0, scatter: 0, tickT: 0, gearA: 0, bumpT: 0,
      seen: false, inArch: false, inBel: false, got: 0, bellGot: 0, unders: 0, rings: 0, hours: 0, strikes: 0, knocks: 0,
    };
    this.poseClock(0);
    return this.clock;
  }

  // A figure on its way round: where it is on face k's ledge path (s m along it), in the face's frame, and its heading.
  clockFigure(s, out) {
    const C = CLOCK, [z0, z1] = C.path, dx = C.door[0], o = z1 - z0, across = 2 * dx;
    // (facing out as they come, a little turned the way they roll as they cross, turning round to go back in)
    if (s < o) { out[0] = -dx; out[1] = z0 + s; out[2] = 0.35 * Math.max(0, s - o + 1); } // (turning once it's out)
    else if (s < o + across) { out[0] = -dx + (s - o); out[1] = z1; out[2] = 0.35; }
    else { const u = s - o - across; out[0] = dx; out[1] = z1 - u; out[2] = 0.35 + (Math.PI - 0.35) * Math.min(1, u / 1.5); }
    return out;
  }

  // The great bell's swing (rad, about x): out on the strike's bongs, and a smaller ring when you fly through.
  clockBell(h) {
    const C = CLOCK, t = h.ct, b = C.bongs[0] - 0.75;
    const e = t > b && t < C.strikeFor ? Math.min(1, (t - b) / 0.75, (C.strikeFor - t) / 1.5) : 0;
    return C.swing * e * Math.sin(Math.PI * (t - b) / 1.5) + 0.1 * h.kickT * Math.sin(h.kickT * 9);
  }

  // Everything that moves, posed once a frame while you're within sight of it.
  poseClock(dt) {
    const h = this.clock, C = CLOCK, t = this.G.time || 0, ct = h.ct;
    const striking = ct < C.strikeFor, winding = ct > C.windUp;
    // The hands: the minute hand once round a cycle (12 at the strike), the hour hand on one hour a cycle.
    const mA = -Math.PI * 2 * ct / C.cycle, hA = -Math.PI * 2 * (h.hour + ct / C.cycle) / 12;
    h.gearA = (h.gearA + dt * (0.35 + (striking || winding ? 1.4 : 0))) % (Math.PI * 2 * 60);
    for (const f of h.faces) {
      f.min.rotation.z = mA; f.hr.rotation.z = hA;
      for (const [i, gr] of f.gears.entries()) gr.m.rotation.z = (i ? -1 : 1) * h.gearA * 4.6 / gr.R + (i === 2 ? 0.2 : 0);
      for (const [i, d] of f.doors.entries()) d.position.x = (i ? 1 : -1) * (C.door[0] + C.door[1] + 2 * C.door[1] * h.door); // slid aside, flat on the facade
    }
    h.doorMat.emissiveIntensity = winding ? 0.25 + 0.25 * Math.sin(t * 8) : striking ? 0.15 : 0;
    // The parade: each figure out along its ledge path in turn, bobbing as it rolls; the dancers twirl.
    const [p0, v, gap] = C.parade, Sx = 2 * (C.path[1] - C.path[0]) + 2 * C.door[0];
    const fq = [0, 0, 0];
    for (let j = 0; j < h.figs.length; j++) {
      const s = v * (ct - p0) - j * gap, out = s > 0 && s < Sx;
      for (const f of h.faces) {
        if (!out) { h.figs[j].setMatrixAt(f.k, _m4.makeScale(0.001, 0.001, 0.001).setPosition(0, C.ledge, 0)); continue; }
        this.clockFigure(s, fq);
        const yaw = f.k * Math.PI / 2, cs = Math.cos(yaw), sn = Math.sin(yaw), bob = 0.3 * Math.abs(Math.sin(s * 1.1));
        _eu.set(0, yaw + (j === 2 && fq[2] < 0.36 ? 0.4 * Math.sin(s * 0.9) : fq[2]), j === 3 ? 0.08 * Math.sin(s * 0.9) : 0.06 * Math.sin(s * 2.2)); // (the dancers face out and sway)
        _qa.setFromEuler(_eu);
        h.figs[j].setMatrixAt(f.k, _m4.compose(_pos.set(fq[0] * cs + fq[1] * sn, C.ledge + bob, -fq[0] * sn + fq[1] * cs), _qa, _s3.set(1, 1, 1)));
      }
      h.figs[j].instanceMatrix.needsUpdate = true;
    }
    // The bells.
    h.bellA = this.clockBell(h);
    h.bell.rotation.x = h.bellA;
    for (const b of h.small) { const a = (striking ? 0.18 * Math.min(1, ct, (C.strikeFor - ct) / 1.5) : 0) * Math.sin(ct * 5 + b.ph) + 0.08 * h.kickT * Math.sin(h.kickT * 12 + b.ph); b.m.rotation.set(b.sz * a, 0, -b.sx * a); }
    // The beacon blinks, once a second.
    h.beaconMat.color.set(Math.sin(t * Math.PI * 2) > 0 ? '#ff5a4a' : '#6a2620');
    // The doves: lazy circles over the roofs, flung wide and fast when the bells ring.
    for (let i = 0; i < h.doveList.length; i++) {
      const d = h.doveList[i];
      d.a += dt * d.w * (1 + 1.6 * h.scatter);
      const rr = d.r * (1 + 0.9 * h.scatter), yy = d.y + 12 * h.scatter * Math.sin(d.ph) + 2 * Math.sin(t * 0.7 + d.ph);
      const flap = Math.sin(t * (7 + 6 * h.scatter) + d.ph);
      _eu.set(0, d.a + (d.w > 0 ? Math.PI : 0), (d.w > 0 ? -0.35 : 0.35)); // (along its circle, banked in)
      _qa.setFromEuler(_eu);
      _pos.set(Math.cos(d.a) * rr, yy, -Math.sin(d.a) * rr);
      h.doves.setMatrixAt(i, _m4.compose(_pos, _qa, _s3.set(1.7, 1.7, 1.7)));
      for (let w = 0; w < 2; w++) { // each wing beats up and down at its root, on the shoulder
        const sd = w ? -1 : 1;
        _qb.setFromEuler(_eu.set(0, w ? Math.PI : 0, 0.15 + 0.6 * flap));
        _qb.premultiply(_qa);
        _a.set(sd * 0.25, 0.2, 0).multiplyScalar(1.7).applyQuaternion(_qa).add(_pos);
        h.doveWings.setMatrixAt(i * 2 + w, _m4.compose(_a, _qb, _s3));
      }
    }
    h.doves.instanceMatrix.needsUpdate = true; h.doveWings.instanceMatrix.needsUpdate = true;
  }

  updateClock(dt) {
    if (!Number.isFinite(dt)) dt = 0;
    const G = this.G, p = G.player, C = CLOCK;
    if (this.clock && Math.hypot(this.clock.pos.x - p.pos.x, this.clock.pos.z - p.pos.z) > C.drop) this.dropClock();
    if (!this.clock && !G.terrain.stale && (this.clockT -= dt) <= 0) { this.clockT = 0.25; this.placeClock(); }
    const h = this.clock;
    if (!h) return;
    const dist = Math.hypot(h.pos.x - p.pos.x, h.pos.z - p.pos.z), near = !p.dead && dist < C.collide;
    const L = this.archLocal(h, _local), r = 2.5 * (p.sizeScale || 1);
    h.bumpT = Math.max(0, h.bumpT - dt);
    h.kickT = Math.max(0, h.kickT - dt);
    h.scatter = Math.max(0, h.scatter - dt / 6);
    if (!h.seen && dist < 600) {
      h.seen = true;
      if (!this.clockTip) { this.clockTip = true; G.ui.notify('The Grand Clockworks! Fly under its arches for a chime, and through its belfry on the hour for a big BONG.', 'info', 4, 1); }
    }
    // The cycle, and what it sets off: the whirr as it winds up, the doors, the chime and the four bongs on the hour.
    const was = h.ct, vol = Math.max(0.25, 1 - dist / 1100), heard = dist < 1100;
    h.ct += dt;
    if (h.ct >= C.cycle) { h.ct -= C.cycle; h.strikes++; h.hour = (h.hour + 1) % 12; h.scatter = 1; }
    const ct = h.ct, crossed = (at) => (was < at && ct >= at) || (ct < was && (at > was || ct >= at));
    if (heard) {
      if (crossed(C.windUp)) G.audio?.tone?.(160, 3, { type: 'sawtooth', vol: 0.012 * vol, slide: 260 });
      if (crossed(0.001)) for (let k = 0; k < 4; k++) G.audio?.tone?.(CLOCK_CHIME[k], 0.9, { type: 'triangle', vol: 0.04 * vol, delay: k * 0.32 });
      for (const b of C.bongs) if (crossed(b)) { G.audio?.tone?.(98, 3.6, { type: 'sine', vol: 0.09 * vol }); G.audio?.tone?.(196, 2.4, { type: 'triangle', vol: 0.03 * vol }); G.audio?.tone?.(294, 1.4, { type: 'sine', vol: 0.012 * vol }); }
      if (dist < 260 && (h.tickT -= dt) <= 0) { h.tickT = 1; h.tock = !h.tock; G.audio?.tone?.(h.tock ? 1800 : 2400, 0.04, { type: 'square', vol: 0.008 }); }
    }
    const [d0, dOpen, d1, dShut] = C.doors;
    h.door = ct >= d0 ? Math.min(1, (ct - d0) / dOpen) : ct < d1 ? 1 : Math.max(0, 1 - (ct - d1) / dShut);
    if (near) {
      const ax = Math.abs(L.x), az = Math.abs(L.z), [l0, l1] = C.leg;
      // Under it, in by one archway and out by another (or back out the way you came: you still went under): +30 once.
      if (ax < l0 && az < l0 && L.y < C.arch - 1 && L.y > -10 && !p.landed) h.inArch = true;
      else if (h.inArch && (ax > l1 + 1 || az > l1 + 1)) {
        h.inArch = false; h.unders++;
        G.audio?.sparkle?.();
        for (let k = 0; k < 3; k++) G.audio?.tone?.(CLOCK_CHIME[k] * 2, 0.7, { type: 'sine', vol: 0.03, delay: k * 0.09 });
        if (!h.got) { h.got = C.underScore; G.score += C.underScore; G.fx.popText(p.pos.clone().setY(p.pos.y + 6), `+${C.underScore} Under the clock!`); }
        G.fx.emit(p.pos, 24, { colors: [CLOCK_GOLD, '#ffffff', '#ffe08a'], speed: 12, life: 1.1, size: 1.8, drag: 0.6 });
      } else if (h.inArch && L.y > C.arch + 2) h.inArch = false;
      // Through the belfry: its bells ring every time. +20, or +40 on the hour (the minute hand on 12): the better, once.
      const [b0, b1] = C.belfry, P = C.pillar;
      if (ax < P && az < P && L.y > b0 && L.y < b1) {
        if (!h.inBel) {
          h.inBel = true; h.rings++; h.kickT = 2; h.scatter = Math.max(h.scatter, 0.7);
          const onHour = ct < C.strikeFor + C.grace, want = onHour ? C.hourScore : C.ringScore;
          if (onHour) h.hours++;
          G.audio?.tone?.(98, 3.2, { type: 'sine', vol: 0.1 }); G.audio?.tone?.(196, 2, { type: 'triangle', vol: 0.04 });
          for (let k = 0; k < 4; k++) G.audio?.tone?.(CLOCK_CHIME[3 - k] * 2, 0.6, { type: 'sine', vol: 0.025, delay: 0.15 + k * 0.12 });
          G.fx.emit(p.pos, 30, { colors: [CLOCK_GOLD, '#d9a441', '#ffffff'], speed: 14, life: 1.3, size: 2, drag: 0.6 });
          G.ui.flash?.('#ffe8b0', 0.15);
          const name = onHour ? 'Right on the hour!' : 'Bell ringer!';
          if (want > h.bellGot) { G.score += want - h.bellGot; G.fx.popText(p.pos.clone().setY(p.pos.y + 6), `+${want - h.bellGot} ${name}`); h.bellGot = want; }
          else G.fx.popText(p.pos.clone().setY(p.pos.y + 6), onHour ? name : 'BONG!');
        }
      } else if (h.inBel && (ax > C.half + 1 || az > C.half + 1 || L.y < b0 - 2 || L.y > b1 + 2)) h.inBel = false;
      // Solid: its legs, its body, the belfry's pillars and roof, its bells, crown and spire. A knock, a stony thud,
      // and you're pushed clear.
      if (Math.max(ax, az) < C.half + 8 && L.y < C.beacon[0] + 6) {
        let hit = false;
        const push = (mx, my, mz) => { p.pos.x += mx; p.pos.y += my; p.pos.z += mz; L.x += mx; L.y += my; L.z += mz; hit = true; };
        const box = (x0, x1, y0, y1, z0, z1, down = true) => { // out of a box, by the shortest way
          if (L.x <= x0 - r || L.x >= x1 + r || L.y <= y0 - r || L.y >= y1 + r || L.z <= z0 - r || L.z >= z1 + r) return;
          const c = [[x0 - r - L.x, 0, 0], [x1 + r - L.x, 0, 0], [0, y1 + r - L.y, 0], [0, 0, z0 - r - L.z], [0, 0, z1 + r - L.z]];
          if (down) c.push([0, y0 - r - L.y, 0]);
          let best = c[0], bl = Infinity;
          for (const v2 of c) { const l = Math.abs(v2[0] + v2[1] + v2[2]); if (l < bl) { bl = l; best = v2; } }
          push(best[0], best[1], best[2]);
        };
        const post = (cx, cz, rr, y0, y1) => { // out of an upright post
          if (L.y < y0 - r || L.y > y1 + r) return;
          const dx = L.x - cx, dz = L.z - cz, d = Math.hypot(dx, dz), R = rr + r;
          if (d >= R) return;
          if (L.y > y1 && L.y - y1 < R - d) { push(0, y1 + r - L.y, 0); return; }
          const m = (R - d) / (d || 1); push(d > 1e-3 ? dx * m : R, 0, d > 1e-3 ? dz * m : 0);
        };
        for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
          box(Math.min(sx * l0, sx * l1), Math.max(sx * l0, sx * l1), -60, C.arch, Math.min(sz * l0, sz * l1), Math.max(sz * l0, sz * l1), false);
          box(Math.min(sx * C.pillar, sx * C.half), Math.max(sx * C.pillar, sx * C.half), C.belfry[0], C.belfry[1], Math.min(sz * C.pillar, sz * C.half), Math.max(sz * C.pillar, sz * C.half));
        }
        box(-C.half - 1, C.half + 1, C.arch, C.cornice[1], -C.half - 1, C.half + 1); // the deck, the dials, the cornice
        for (const [sx, sz] of [[0, 1], [1, 0], [0, -1], [-1, 0]]) { // the ledges
          const w = C.half - 1, o = C.ledgeOut;
          box(sz ? -w : sx > 0 ? C.half : -o, sz ? w : sx > 0 ? o : -C.half, C.ledge - 1, C.ledge + 1.8, sx ? -w : sz > 0 ? C.half : -o, sx ? w : sz > 0 ? o : -C.half);
        }
        box(-C.half - 0.7, C.half + 0.7, C.roof[0] - 1.4, C.roof[1], -C.half - 0.7, C.half + 0.7);
        for (const s of [-1, 1]) { box(-C.pillar, C.pillar, C.roof[0] - 4, C.roof[0], s > 0 ? C.half - 1 : -C.half + 0.5, s > 0 ? C.half - 0.5 : -C.half + 1); box(s > 0 ? C.half - 1 : -C.half + 0.5, s > 0 ? C.half - 0.5 : -C.half + 1, C.roof[0] - 4, C.roof[0], -C.pillar, C.pillar); } // the openings' heads
        for (const [w, c0, c1] of C.crown) box(-w - 0.4, w + 0.4, c0, c1, -w - 0.4, w + 0.4);
        post(0, 0, C.dome[1], C.dome[0], C.dome[0] + C.dome[1]);
        post(0, 0, C.spire[2], C.dome[0], C.spire[1]);
        post(0, 0, C.beacon[1], C.beacon[0] - C.beacon[1], C.beacon[0] + C.beacon[1]);
        // The great bell, as it hangs now: out of the cone round its swung axis.
        h.bellA = this.clockBell(h);
        {
          const top = C.belfry[1] - 1.4, a = h.bellA, ux = 0, uy = -Math.cos(a), uz = -Math.sin(a);
          const dx = L.x, dy = L.y - top, dz = L.z, s = dx * ux + dy * uy + dz * uz;
          if (s > -r && s < C.bell[2] + r) {
            const R = 3.4 + (C.bell[1] - 3.4) * Math.max(0, Math.min(1, s / C.bell[2])) ** 1.6 + r;
            const qx = dx - ux * s, qy = dy - uy * s, qz = dz - uz * s, d = Math.hypot(qx, qy, qz);
            if (d < R) {
              const below = C.bell[2] + r - s; // under its mouth: down and out, whichever's shorter
              if (s > C.bell[2] - 2 && below < R - d) push(-ux * below, -uy * below, -uz * below);
              else { const m = (R - d) / (d || 1); if (d > 1e-3) push(qx * m, qy * m, qz * m); else push(R, 0, 0); }
            }
          }
        }
        for (const b of h.small) post(b.sx * C.bells, b.sz * C.bells, (C.bell[1] * (C.belfry[1] - C.bellsLow) / C.bell[2]) + 0.3, C.bellsLow, C.belfry[1]);
        if (hit) {
          h.inArch = false;
          if (h.bumpT <= 0) {
            h.bumpT = C.bumpEvery; h.knocks++;
            p.damage(C.dmg);
            G.audio?.tone?.(140, 0.22, { type: 'triangle', vol: 0.07, slide: -60 });
            G.audio?.tone?.(70, 0.3, { type: 'sine', vol: 0.05 });
            G.fx.emit(p.pos, 14, { colors: ['#e8d9b8', '#c9b48a', '#ffffff'], speed: 10, life: 0.7, size: 1.6, drag: 0.8 });
          }
        }
      }
    } else { h.inArch = false; h.inBel = false; }
    if (dist < C.drop) this.poseClock(dt);
  }

  // ----- Meteor Belt: Cosmo's Comet Café -----
  get cafeInfo() { return this.cafe; }

  dropCafe() {
    if (!this.cafe) return;
    this.G.scene.remove(this.cafe.group);
    for (const geo of new Set(this.cafe.geos)) geo.dispose();
    for (const m of this.cafe.mats) m.dispose(); // its blinking lights' and flame's own
    this.cafe = null;
  }

  // Ahead of you in the haze, its front (and its donut) facing you, its top well under you.
  placeCafe() {
    const G = this.G, p = G.player, C = CAFE, f = p.forward.clone().setY(0), [A, B, c] = C.rock;
    if (f.lengthSq() < 1e-6) f.set(0, 0, -1);
    f.normalize();
    for (let tries = 0; tries < 12; tries++) {
      const dd = rand(C.near, C.far), s = rand(-C.side, C.side) * dd, x = p.pos.x + f.x * dd - f.z * s, z = p.pos.z + f.z * dd + f.x * s;
      const y = p.pos.y - (C.below + rand(-6, 6)) * C.scale;
      if (!Number.isFinite(x + y + z) || G.terrain.surfaceHeight(x, z) > y - (B + c + 40) * C.scale) continue;
      return this.buildCafe(x, y, z, Math.atan2(p.pos.x - x, p.pos.z - z));
    }
    return null;
  }

  buildCafe(x, y, z, yaw) {
    const G = this.G, C = CAFE, lam = (o = {}) => new THREE.MeshLambertMaterial({ color: '#ffffff', flatShading: true, vertexColors: true, ...o });
    const M = (this.cafeMats ||= {
      paint: lam(), // rock, chrome, frosting and all: coloured per piece
      lit: new THREE.MeshBasicMaterial({ vertexColors: true }), // its windows and portholes, lit
      dish: lam({ side: THREE.DoubleSide }), // the radar dish (you can see into it)
      steam: new THREE.MeshLambertMaterial({ color: '#fffaf2', emissive: '#6a5a50', emissiveIntensity: 0.35, flatShading: true }),
    });
    const basic = (color) => new THREE.MeshBasicMaterial({ color });
    const bulbA = basic('#fff3b0'), bulbB = basic('#ff9ad0'), padMat = basic('#3aff8a'), lampMat = basic('#ffb84a'), flameMat = basic('#ff8a2a'), coreMat = basic('#fff2a0');
    const neon = [basic(CAFE_PINK), basic('#5ae8ff'), basic('#fff27a')], headMat = basic('#ffffff');
    const g = new THREE.Group(), geos = [], mats = [bulbA, bulbB, padMat, lampMat, flameMat, coreMat, ...neon, headMat];
    g.position.set(x, y, z);
    g.rotation.y = yaw;
    g.scale.setScalar(C.scale);
    const part = (list, geo, color, m) => {
      const q = geo.index ? geo.toNonIndexed() : geo;
      if (q !== geo) geo.dispose();
      if (q.attributes.uv) q.deleteAttribute('uv');
      if (q.attributes.normal) q.deleteAttribute('normal');
      if (m) q.applyMatrix4(m);
      _col.set(color);
      const n = q.attributes.position.count, c = new Float32Array(n * 3);
      for (let i = 0; i < n; i++) { c[i * 3] = _col.r; c[i * 3 + 1] = _col.g; c[i * 3 + 2] = _col.b; }
      q.setAttribute('color', new THREE.BufferAttribute(c, 3));
      list.push(q);
      return q;
    };
    const mat = (px, py, pz, ry = 0, rx = 0, rz = 0, sx = 1, sy = 1, sz = 1) => { _eu.set(rx, ry, rz); return _m4.makeRotationFromEuler(_eu).scale(_s3.set(sx, sy, sz)).setPosition(px, py, pz); };
    const box = (list, color, x0, x1, y0, y1, z0, z1) => part(list, new THREE.BoxGeometry(x1 - x0, y1 - y0, z1 - z0), color, mat((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2));
    const merged = (list, material, parent) => {
      if (!list.length) return null;
      const geo = mergeGeometries(list);
      for (const q of list) q.dispose();
      if (!geo) return null;
      geo.computeVertexNormals();
      geos.push(geo);
      const m = new THREE.Mesh(geo, material);
      parent.add(m);
      return m;
    };
    const S = [], LT = [];
    // ----- the asteroid: an egg of stone, dented with craters, its top sliced flat and dusty -----
    {
      const [A, B, c] = C.rock, geo = new THREE.IcosahedronGeometry(1, 4), P = geo.attributes.position;
      if (geo.attributes.uv) geo.deleteAttribute('uv');
      if (geo.attributes.normal) geo.deleteAttribute('normal');
      const craters = [[0.9, -0.3, 0.3], [-0.6, -0.5, 0.62], [0.2, -0.8, -0.56], [-0.8, -0.1, -0.6], [0.35, -0.35, 0.87], [0.6, -0.7, -0.4]].map((v) => new THREE.Vector3(...v).normalize());
      const n = P.count, col = new Float32Array(n * 3), dent = new Float32Array(n);
      for (let i = 0; i < n; i++) {
        _a.fromBufferAttribute(P, i);
        let k = 1 - 0.05 * (0.5 + 0.5 * Math.sin(_a.x * 5.1 + _a.z * 3.7) * Math.cos(_a.y * 4.3 - _a.x * 2.2)) - 0.02 * (0.5 + 0.5 * Math.sin(_a.x * 13 + _a.y * 11 - _a.z * 9));
        let d = 0;
        for (const cv of craters) { const ang = Math.acos(Math.min(1, _a.dot(cv))); if (ang < 0.24) { const u = ang / 0.24; d = Math.max(d, u < 0.75 ? 1 - u / 0.75 * 0.35 : 0.2); k -= (u < 0.75 ? 0.05 * (1 - (u / 0.75) ** 2) : 0) ; } }
        dent[i] = d;
        P.setXYZ(i, _a.x * A * k, Math.min(0, _a.y * B * k - c), _a.z * A * k); // (the cap over the top, flattened onto it)
      }
      for (let t = 0; t < n; t += 3) {
        const top = P.getY(t) === 0 && P.getY(t + 1) === 0 && P.getY(t + 2) === 0, hsh = ghash(P.getX(t), P.getZ(t), 7);
        _col.set(top ? CAFE_DUST[Math.floor(hsh * CAFE_DUST.length)] : CAFE_ROCK[Math.floor(hsh * CAFE_ROCK.length)]);
        const dk = Math.max(dent[t], dent[t + 1], dent[t + 2]);
        if (!top && dk > 0) _col.multiplyScalar(1 - 0.35 * dk);
        for (let j = 0; j < 3; j++) { col[(t + j) * 3] = _col.r; col[(t + j) * 3 + 1] = _col.g; col[(t + j) * 3 + 2] = _col.b; }
      }
      geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
      S.push(geo);
      // the top's dressing: little craters, and stepping stones from the pad to the door
      for (const [cx, cz, cr] of [[18, 34, 4], [-8, 43, 3], [38, 20, 3.5], [4, 20, 2.5]]) part(S, new THREE.TorusGeometry(cr, 0.6, 5, 18), '#b6a488', mat(cx, 0, cz, 0, Math.PI / 2));
      const [px, pz] = C.pad, ex = -12, ez = C.diner[3] + 2.5;
      const sd = Math.hypot(ex - px, ez - pz), sx = px + (ex - px) / sd * (C.pad[2] + 1.5), sz = pz + (ez - pz) / sd * (C.pad[2] + 1.5);
      for (let k = 0; k < 7; k++) { const u = (k + 0.5) / 7; part(S, new THREE.CylinderGeometry(1.4, 1.5, 0.24, 9), '#e8dcc4', mat(sx + (ex - sx) * u, 0, sz + (ez - sz) * u, k)); }
    }
    // ----- the diner car: chrome, a teal skirt and a red stripe, a cream barrel roof with red ribs -----
    const [x0, x1, z0, z1, wh, rr] = C.diner, zc = (z0 + z1) / 2;
    box(S, CAFE_CHROME, x0, x1, 0, wh, z0, z1);
    box(S, CAFE_TEAL, x0 - 0.15, x1 + 0.15, 0, 1.8, z0 - 0.15, z1 + 0.15);
    box(S, CAFE_RED, x0 - 0.2, x1 + 0.2, 6, 6.6, z0 - 0.2, z1 + 0.2);
    part(S, new THREE.CylinderGeometry(rr, rr, x1 - x0 + 0.4, 28), '#f3ede2', mat((x0 + x1) / 2, wh, zc, 0, 0, Math.PI / 2));
    for (let k = 0; k < 6; k++) part(S, new THREE.TorusGeometry(rr + 0.1, 0.28, 5, 24, Math.PI), CAFE_RED, mat(x0 + 2 + k * (x1 - x0 - 4) / 5, wh, zc, Math.PI / 2));
    for (let xw = x0 + 3; xw <= x1 - 2.5; xw += 4) {
      if (Math.abs(xw + 12) < 3) continue; // the door
      box(LT, '#ffe3a0', xw - 1.4, xw + 1.4, 3.1, 5.6, z1, z1 + 0.12); // its windows, front and back, warm and lit
      box(LT, '#ffe3a0', xw - 1.4, xw + 1.4, 3.1, 5.6, z0 - 0.12, z0);
      box(S, '#9aa4b2', xw - 1.6, xw + 1.6, 2.9, 3.1, z1, z1 + 0.25); // their sills
      box(S, '#9aa4b2', xw - 1.6, xw + 1.6, 2.9, 3.1, z0 - 0.25, z0);
    }
    for (const ex of [x0, x1]) { const s = ex === x0 ? -1 : 1; part(LT, new THREE.CylinderGeometry(1.5, 1.5, 0.2, 16), '#ffe3a0', mat(ex + s * 0.1, 4.4, zc, 0, 0, Math.PI / 2)); part(S, new THREE.TorusGeometry(1.6, 0.25, 5, 16), CAFE_CHROME, mat(ex + s * 0.15, 4.4, zc, Math.PI / 2)); }
    box(S, '#2b7f86', -13.5, -10.5, 0.6, 6, z1, z1 + 0.15); // the door, a porthole in it
    part(LT, new THREE.CylinderGeometry(0.7, 0.7, 0.12, 12), '#bff4ff', mat(-12, 4.4, z1 + 0.2, 0, Math.PI / 2));
    box(S, CAFE_CHROME, -14, -10, 0, 0.6, z1, z1 + 1.4); // its step
    // the neon comet over the door, on a navy board standing on the wall's top
    box(S, '#1d2350', -22, -2, wh, wh + 6, z1 - 0.5, z1 + 0.1);
    box(S, CAFE_CHROME, -22.2, -1.8, wh + 5.8, wh + 6.2, z1 - 0.6, z1 + 0.2);
    const neonGeo = (fn) => { const L2 = []; fn(L2); const q = mergeGeometries(L2); for (const e of L2) e.dispose(); if (q) geos.push(q); return q; };
    const tails = neon.map((m, k) => new THREE.Mesh(neonGeo((L2) => part(L2, new THREE.CylinderGeometry(0.24, 0.24, 12 - k * 1.5, 6), '#ffffff', mat(-6 - 2.4 - (12 - k * 1.5) / 2, wh + 2.2 + k * 0.8, z1 + 0.3, 0, 0, Math.PI / 2 + (k - 1) * 0.08))), m));
    const head = new THREE.Mesh(neonGeo((L2) => { part(L2, new THREE.TorusGeometry(1.6, 0.28, 6, 20), '#ffffff', mat(-6, wh + 3, z1 + 0.3)); part(L2, new THREE.SphereGeometry(0.7, 8, 6), '#ffffff', mat(-6, wh + 3, z1 + 0.3)); }), headMat);
    for (const m of [...tails, head]) g.add(m);
    // ----- the giant coffee cup on the roof, its coffee to the brim -----
    const [cx, cz, cy0, cy1, cr0, cr1] = C.cup, crAt = (yy) => cr1 + (cr0 - cr1) * (yy - cy0) / (cy1 - cy0);
    part(S, new THREE.CylinderGeometry(cr0, cr1, cy1 - cy0, 22), '#fbf6ee', mat(cx, (cy0 + cy1) / 2, cz));
    part(S, new THREE.CylinderGeometry(crAt(cy0 + 7.5) + 0.12, crAt(cy0 + 6.5) + 0.12, 1, 22), CAFE_RED, mat(cx, cy0 + 7, cz));
    part(S, new THREE.CylinderGeometry(cr0 - 0.45, cr0 - 0.45, 0.3, 22), '#5a3418', mat(cx, cy1 + 0.05, cz));
    part(S, new THREE.TorusGeometry(2.2, 0.6, 6, 14, Math.PI), '#fbf6ee', mat(cx + crAt((cy0 + cy1) / 2) - 0.2, (cy0 + cy1) / 2, cz, 0, 0, -Math.PI / 2));
    // ----- the radar dish, turning on its mast -----
    const dishY = wh + rr + 6;
    part(S, new THREE.CylinderGeometry(0.45, 0.6, 6, 8), '#9aa4b2', mat(C.dish[0], wh + rr + 1.5, C.dish[1]));
    const dish = new THREE.Group();
    dish.position.set(C.dish[0], dishY, C.dish[1]);
    {
      const L2 = [], dr = C.dish[2];
      part(L2, new THREE.ConeGeometry(dr, 1.3, 18, 1, true), '#e8edf2', mat(0, 0, 0, 0, -Math.PI / 2 - 0.55));
      part(L2, new THREE.CylinderGeometry(0.12, 0.12, 2.6, 5), '#9aa4b2', mat(0, 0.75, 1.1, 0, Math.PI / 2 - 0.55));
      part(L2, new THREE.SphereGeometry(0.4, 6, 4), CAFE_RED, mat(0, 1.4, 2.2));
      part(L2, new THREE.CylinderGeometry(0.6, 0.6, 1.5, 8), '#9aa4b2', mat(0, -1.4, 0)); // its swivel, on the mast
      merged(L2, M.dish, dish);
    }
    g.add(dish);
    // ----- the donut sign: a candy-striped pole, and on it a ring of bulbs holding a giant frosted donut -----
    const [px, pz, ptop, prad] = C.pole, [Dy, R, dough, frost] = C.donut, [FR, ft] = C.frame;
    for (let k = 0; k < 9; k++) part(S, new THREE.CylinderGeometry(prad, prad, ptop / 9, 10), k % 2 ? '#ffffff' : CAFE_RED, mat(px, (k + 0.5) * ptop / 9, pz));
    box(S, CAFE_CHROME, px - 2.5, px + 2.5, 0, 1.2, pz - 2.5, pz + 2.5);
    part(S, new THREE.CylinderGeometry(1.9, 1.9, Dy - FR + 0.6 - (ptop - 0.6), 12), '#ffc83a', mat(px, (ptop - 0.6 + Dy - FR + 0.6) / 2, pz));
    const sign = new THREE.Group();
    sign.position.set(px, Dy, pz);
    {
      const L2 = [];
      part(L2, new THREE.TorusGeometry(R, dough, 14, 44), CAFE_DOUGH, null);
      part(L2, new THREE.TorusGeometry(R, frost, 14, 44), CAFE_PINK, mat(0, 0, 1.9, 0, 0, 0, 1, 1, 0.7));
      for (let k = 0; k < 90; k++) { // its sprinkles, on the frosting
        const a = ghash(k, 1, 33) * Math.PI * 2, ph = (0.3 + 1.1 * ghash(k, 2, 33)), q = R + (frost + 0.15) * Math.cos(ph), zz = 1.9 + (frost * 0.7 + 0.15) * Math.sin(ph);
        part(L2, new THREE.BoxGeometry(0.4, 1.3, 0.4), CAFE_SPRINKLES[k % CAFE_SPRINKLES.length], mat(Math.cos(a) * q, Math.sin(a) * q, zz, 0, 0, ghash(k, 3, 33) * Math.PI));
      }
      part(L2, new THREE.TorusGeometry(FR, ft, 6, 56), '#ffc83a', null);
      for (let k = 0; k < 4; k++) { const a = Math.PI / 4 + k * Math.PI / 2; part(L2, new THREE.BoxGeometry(FR - ft - (R + frost) + 1.4, 1.4, 1.6), '#ffc83a', mat(Math.cos(a) * (R + frost + FR - ft) / 2, Math.sin(a) * (R + frost + FR - ft) / 2, 0, 0, 0, a)); }
      merged(L2, M.paint, sign);
      for (const [mt, off] of [[bulbA, 0], [bulbB, 1]]) {
        const L3 = [];
        for (let k = off; k < 28; k += 2) { const a = k / 28 * Math.PI * 2; part(L3, new THREE.SphereGeometry(0.7, 8, 6), '#ffffff', mat(Math.cos(a) * FR, Math.sin(a) * FR, ft + 0.3)); }
        merged(L3, mt, sign);
      }
    }
    g.add(sign);
    // ----- the landing pad and its rocket -----
    const [ppx, ppz, pr, ph] = C.pad;
    part(S, new THREE.CylinderGeometry(pr, pr + 0.6, ph + 1, 30), '#4a4e5a', mat(ppx, (ph - 1) / 2, ppz));
    part(S, new THREE.RingGeometry(pr - 3.5, pr - 2.4, 36), '#ffd23a', mat(ppx, ph + 0.03, ppz, 0, -Math.PI / 2));
    { const L3 = []; for (let k = 0; k < 8; k++) { const a = k / 8 * Math.PI * 2; part(L3, new THREE.SphereGeometry(0.45, 6, 4), '#ffffff', mat(ppx + Math.cos(a) * (pr - 0.9), ph + 0.25, ppz + Math.sin(a) * (pr - 0.9))); } merged(L3, padMat, g); }
    const ship = new THREE.Group();
    {
      const L2 = [], [sr] = C.ship;
      part(L2, new THREE.CylinderGeometry(1.4, 2.2, 2, 12), '#6a7080', mat(0, 1, 0));
      part(L2, new THREE.CylinderGeometry(sr, sr - 0.2, 11, 18), '#f4f4f6', mat(0, 7.5, 0));
      for (const yy of [4, 11]) part(L2, new THREE.CylinderGeometry(sr + 0.06, sr + 0.06, 0.8, 18), CAFE_RED, mat(0, yy, 0));
      part(L2, new THREE.ConeGeometry(sr, 5, 18), CAFE_RED, mat(0, 15.5, 0));
      for (let k = 0; k < 3; k++) { const a = k * Math.PI * 2 / 3 + Math.PI / 6; part(L2, new THREE.BoxGeometry(2.2, 5, 0.5), CAFE_RED, mat(Math.cos(a) * 3.9, 2.5, Math.sin(a) * 3.9, -a)); }
      merged(L2, M.paint, ship);
      const L3 = [];
      part(L3, new THREE.CylinderGeometry(1.1, 1.1, 0.3, 14), '#bff4ff', mat(0, 9.5, sr - 0.05, 0, Math.PI / 2));
      merged(L3, M.lit, ship);
      const fl = (r0, h0, m) => { const geo = new THREE.ConeGeometry(r0, h0, 12).rotateX(Math.PI).translate(0, -h0 / 2, 0); geos.push(geo); const f = new THREE.Mesh(geo, m); ship.add(f); return f; };
      ship.userData.flames = [fl(1.8, 7, flameMat), fl(1, 4.5, coreMat)];
    }
    g.add(ship);
    // ----- the bubble car parked by the diner -----
    {
      const [rx, rz] = C.rover;
      box(S, CAFE_TEAL, rx - 3.2, rx + 3.2, 0.9, 2.6, rz - 2.2, rz + 2.2);
      for (const [wx, wz] of [[-2.2, -2.2], [2.2, -2.2], [-2.2, 2.2], [2.2, 2.2]]) part(S, new THREE.CylinderGeometry(0.9, 0.9, 0.6, 10), '#3a3e48', mat(rx + wx, 0.9, rz + wz, 0, Math.PI / 2));
      part(LT, new THREE.SphereGeometry(2, 14, 8, 0, Math.PI * 2, 0, Math.PI / 2), '#a8f0ff', mat(rx, 2.6, rz));
    }
    // ----- the rim road, its centre line dashed, and the bubble cars that drive round it -----
    const [rd0, rd1, , nCars] = C.road, rdm = (rd0 + rd1) / 2;
    part(S, new THREE.RingGeometry(rd0, rd1, 72), '#4a4e5a', mat(0, 0.15, 0, 0, -Math.PI / 2));
    for (let k = 0; k < 36; k++) { const a = k / 36 * Math.PI * 2; part(S, new THREE.BoxGeometry(0.5, 0.08, 3.2), '#ffd23a', mat(Math.cos(a) * rdm, 0.2, Math.sin(a) * rdm, -a)); }
    const carLight = basic('#ff5a5a');
    mats.push(carLight);
    const cars = [];
    for (let k = 0; k < nCars; k++) {
      const cg = new THREE.Group(), L2 = [], L3 = [], col = [CAFE_TEAL, CAFE_RED, '#ffc83a'][k % 3];
      part(L2, new THREE.BoxGeometry(3.6, 1.6, 6), col, mat(0, 1.7, 0));
      part(L2, new THREE.BoxGeometry(3.8, 0.4, 6.2), CAFE_CHROME, mat(0, 1, 0));
      for (const [wx, wz] of [[-1.8, -2], [1.8, -2], [-1.8, 2], [1.8, 2]]) part(L2, new THREE.CylinderGeometry(0.9, 0.9, 0.5, 10), '#2e3240', mat(wx, 0.9, wz, 0, 0, Math.PI / 2));
      part(L2, new THREE.CylinderGeometry(0.06, 0.06, 2.4, 4), '#9aa4b2', mat(1.1, 3.6, -2.2));
      merged(L2, M.paint, cg);
      part(L3, new THREE.SphereGeometry(1.7, 14, 8, 0, Math.PI * 2, 0, Math.PI / 2), '#a8f0ff', mat(0, 2.5, 0.2));
      for (const hx of [-1.1, 1.1]) part(L3, new THREE.CylinderGeometry(0.4, 0.4, 0.12, 8), '#fff6c0', mat(hx, 1.8, 3.05, 0, Math.PI / 2));
      merged(L3, M.lit, cg);
      const bl = new THREE.Mesh(new THREE.SphereGeometry(0.35, 8, 6), carLight);
      geos.push(bl.geometry);
      bl.position.set(1.1, 4.9, -2.2);
      cg.add(bl);
      g.add(cg);
      cars.push({ g: cg, a0: k / nCars * Math.PI * 2, x: 0, z: 0, dx: 0, dz: 1 });
    }
    // ----- crystals glowing on the rock's flanks -----
    const crys = [];
    {
      const [A, B, c] = C.rock, L3 = [];
      for (let k = 0; k < 8; k++) {
        const th = k / 8 * Math.PI * 2 + 0.4, ph = 0.02 + 0.12 * ghash(k, 8, 33), dx = Math.cos(th) * Math.cos(ph), dy = Math.sin(ph), dz = Math.sin(th) * Math.cos(ph);
        const bx = A * dx * 0.85, by = B * dy * 0.85 - c, bz = A * dz * 0.85; // (well inside it, even over a crater)
        _a.set(dx / A, dy / B, dz / A).normalize();
        const colr = ['#7af0ff', '#c98aff', '#ff9ad0'][k % 3];
        for (let j = 0; j < 4; j++) {
          _b.set(_a.x + (ghash(k, j, 34) - 0.5) * 0.7, _a.y + (ghash(k, j, 35) - 0.5) * 0.7, _a.z + (ghash(k, j, 36) - 0.5) * 0.7).normalize();
          const len = 16 + 8 * ghash(k, j, 37), rad = 1.7 + 1 * ghash(k, j, 38); // (about half of it out of the rock)
          _qa.setFromUnitVectors(_Y, _b);
          _m4.compose(_pos.set(bx + _b.x * len * 0.5, by + _b.y * len * 0.5, bz + _b.z * len * 0.5), _qa, _s3.set(1, 1, 1));
          part(L3, new THREE.CylinderGeometry(0, rad, len, 6), colr, _m4);
          crys.push([bx, by, bz, bx + _b.x * len, by + _b.y * len, bz + _b.z * len, rad * 0.6]);
        }
      }
      merged(L3, M.lit, g);
    }
    // ----- party lights strung from the diner to the donut's pole -----
    const strings = [];
    {
      const [px, pz] = C.pole, W2 = [], LA = [], LB = [];
      part(S, new THREE.CylinderGeometry(0.2, 0.25, 5.2, 6), '#9aa4b2', mat(4, C.diner[4] + C.diner[5] + 2.2, (C.diner[2] + C.diner[3]) / 2));
      part(S, new THREE.SphereGeometry(0.4, 8, 6), CAFE_RED, mat(4, C.diner[4] + C.diner[5] + 4.9, (C.diner[2] + C.diner[3]) / 2));
      for (const [a, b, sag] of [[[4, C.diner[4] + C.diner[5] + 4.5, (C.diner[2] + C.diner[3]) / 2], [px - 1.5, 36, pz - 0.5], 4], [[C.diner[1] + 0.05, C.diner[4] - 0.2, C.diner[3] + 0.05], [px - 1.5, 28, pz + 0.5], 3]]) {
        const pts = [];
        for (let k = 0; k <= 16; k++) { const u = k / 16; pts.push([a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u - sag * 4 * u * (1 - u), a[2] + (b[2] - a[2]) * u]); }
        for (let k = 0; k < 16; k++) {
          const [ax, ay, az] = pts[k], [bx, by, bz] = pts[k + 1], len = Math.hypot(bx - ax, by - ay, bz - az);
          _b.set(bx - ax, by - ay, bz - az).normalize();
          _qa.setFromUnitVectors(_Y, _b);
          _m4.compose(_pos.set((ax + bx) / 2, (ay + by) / 2, (az + bz) / 2), _qa, _s3.set(1, 1, 1));
          part(W2, new THREE.CylinderGeometry(0.15, 0.15, len, 5), '#2a2e38', _m4);
          if (k) part(k % 2 ? LA : LB, new THREE.SphereGeometry(0.42, 8, 6), '#ffffff', mat(ax, ay - 0.35, az));
          strings.push([ax, ay, az, bx, by, bz]);
        }
      }
      merged(W2, M.paint, g);
      merged(LA, bulbA, g);
      merged(LB, bulbB, g);
    }
    // ----- the moonlets orbiting it: little rocks with blinking beacons, and two tumbling mini donuts -----
    const beaconMat = basic('#7affc8');
    mats.push(beaconMat);
    const moons = [];
    for (let k = 0; k < C.moons[3]; k++) {
      const mg = new THREE.Group(), L2 = [], donut = k % 3 === 1, sz = donut ? 5 : 4 + 3 * ghash(k, 9, 33);
      if (donut) {
        const [mR, mT] = C.minis;
        part(L2, new THREE.TorusGeometry(mR, mT - 0.1, 10, 28), CAFE_DOUGH, null);
        part(L2, new THREE.TorusGeometry(mR, mT, 10, 28), k % 2 ? '#8a5a3a' : CAFE_PINK, mat(0, 0, 0.55, 0, 0, 0, 1, 1, 0.65));
        for (let j = 0; j < 18; j++) { const a = j / 18 * Math.PI * 2, rr2 = mR + (j % 3 - 1) * 0.7; part(L2, new THREE.BoxGeometry(0.35, 1, 0.35), CAFE_SPRINKLES[j % CAFE_SPRINKLES.length], mat(Math.cos(a) * rr2, Math.sin(a) * rr2, 0.55 + mT * 0.65 * Math.sqrt(1 - ((rr2 - mR) / mT) ** 2), 0, 0, a + j)); }
        mg.rotation.order = 'YXZ'; // (it faces out from the café and turns like a wheel, its hole always open to you)
        merged(L2, M.paint, mg);
      } else {
        part(L2, new THREE.DodecahedronGeometry(sz, 1), CAFE_ROCK[k % CAFE_ROCK.length], mat(0, 0, 0, k, k * 0.7, 0, 1, 0.8, 1.1));
        part(L2, new THREE.CylinderGeometry(0.15, 0.2, 3.5, 5), '#9aa4b2', mat(0, sz * 0.6 + 1.75, 0));
        merged(L2, M.paint, mg);
        const bc = new THREE.Mesh(new THREE.SphereGeometry(0.6, 8, 6), beaconMat);
        geos.push(bc.geometry);
        bc.position.set(0, sz * 0.6 + 3.7, 0);
        mg.add(bc);
      }
      g.add(mg);
      moons.push({ g: mg, a0: k / C.moons[3] * Math.PI * 2, r: donut ? C.minis[0] + C.minis[1] : sz * 1.1, donut, x: 0, y: 0, z: 0, ph: ghash(k, 10, 33) * 6, a: 0, prev: null, got: false });
    }
    // ----- the rim: boulders and blinking lamps in turn -----
    const rimList = [], L4 = [];
    for (let k = 0; k < C.rim[1] * 2; k++) {
      const a = k / (C.rim[1] * 2) * Math.PI * 2 + 0.13, bx = Math.cos(a) * C.rim[0], bz = Math.sin(a) * C.rim[0];
      if (k % 2) {
        part(S, new THREE.CylinderGeometry(0.25, 0.35, 4.2, 6), '#9aa4b2', mat(bx, 2.1, bz));
        part(L4, new THREE.SphereGeometry(0.6, 8, 6), '#ffffff', mat(bx, 4.6, bz));
        rimList.push({ x: bx, z: bz, lamp: true });
      } else {
        const s = 2.2 + 1.6 * ghash(k, 5, 33), yy = s * 0.35;
        part(S, new THREE.DodecahedronGeometry(s, 0), CAFE_ROCK[k % CAFE_ROCK.length], mat(bx, yy, bz, ghash(k, 6, 33) * 6, ghash(k, 7, 33) * 6));
        rimList.push({ x: bx, y: yy, z: bz, s });
      }
    }
    merged(L4, lampMat, g);
    merged(S, M.paint, g);
    merged(LT, M.lit, g);
    // ----- the steam rings the cup puffs -----
    const ringGeo = new THREE.TorusGeometry(1, C.ring[6], 8, 30);
    geos.push(ringGeo);
    const rings = Array.from({ length: Math.ceil(C.ring[1] / C.ring[0]) }, () => {
      const m = new THREE.Mesh(ringGeo, M.steam);
      m.visible = false;
      g.add(m);
      return { m, on: false, age: 0, got: false, prev: null, c: new THREE.Vector3(), n: new THREE.Vector3(0, 1, 0), R: 1, a: 0 };
    });
    G.scene.add(g);
    this.cafe = {
      group: g, geos, mats, pos: g.position, yaw, gy: y, sign, dish, ship, rings, rimList, bulbA, bulbB, padMat, lampMat, neon, headMat,
      cars, moons, crys, strings, carLight, beaconMat,
      t: 0, ct: 0, sway: 0, thr: 0, shipBase: new THREE.Vector3(ppx, ph, ppz), shipAx: new THREE.Vector3(0, 1, 0),
      ringT: 0.5, ringsGot: 0, donutGot: false, throughs: 0, prevW: null, bumpT: 0, knocks: 0, seen: false, fxT: 0,
    };
    this.cafeShip(this.cafe);
    this.cafeMove(this.cafe);
    return this.cafe;
  }

  // Where its rocket is in its cycle (in the café's frame): its base and which way it points; returns its throttle.
  cafeShip(h) {
    const C = CAFE, [, ign, lift, up, loop, down] = C.shipCycle, t = h.ct, [px, pz, , ph] = C.pad, ly = C.ship[2];
    const B = h.shipBase, A = h.shipAx, ease = (u) => u * u * (3 - 2 * u), th0 = Math.atan2(pz, px), R0 = Math.hypot(px, pz);
    A.set(0, 1, 0); B.set(px, ph, pz);
    let thr = 0;
    if (t >= ign && t < lift) thr = 0.35 + 0.15 * Math.sin(t * 40); // firing up on the pad
    else if (t >= lift && t < up) { B.y = ph + (ly - ph) * ease((t - lift) / (up - lift)); thr = 1; }
    else if (t >= up && t < loop) { // once round the café, tipping over to fly nose first and back up again
      const u = (t - up) / (loop - up), a = th0 + Math.PI * 2 * ease(u), ph2 = Math.PI / 2 * Math.min(1, 3 * u, 3 * (1 - u));
      B.set(Math.cos(a) * R0, ly, Math.sin(a) * R0);
      A.set(-Math.sin(a) * Math.sin(ph2), Math.cos(ph2), Math.cos(a) * Math.sin(ph2));
      thr = 0.75;
    } else if (t >= loop && t < down) { const u = (t - loop) / (down - loop); B.y = ph + (ly - ph) * (1 - ease(u)); thr = 0.5 + 0.4 * u; }
    h.thr = thr;
    return thr;
  }

  // Where its cars and moonlets are now (in its frame).
  cafeMove(h) {
    const C = CAFE, rdm = (C.road[0] + C.road[1]) / 2, wc = C.road[2] / rdm, [mr, my, mw] = C.moons;
    for (const c of h.cars) { const a = c.a0 + wc * h.t; c.x = Math.cos(a) * rdm; c.z = Math.sin(a) * rdm; c.dx = -Math.sin(a); c.dz = Math.cos(a); }
    for (const m of h.moons) { const a = m.a = m.a0 + mw * h.t; m.x = Math.cos(a) * mr; m.z = Math.sin(a) * mr; m.y = my + 6 * Math.sin(h.t * 0.35 + m.ph); }
  }

  // You, in its own units and frame; and a point of it back in the world.
  cafeLocal(h, out) { return this.archLocal(h, out).divideScalar(CAFE.scale); }
  cafeWorld(h, lx, ly, lz, out) { const S = CAFE.scale; return this.archWorld(h, lx * S, ly * S, lz * S, out); }

  // How much room its flame has under it: down to the pad while it's on or over it.
  cafeRoom(h) { return h.shipAx.y > 0.9 ? Math.max(0, h.shipBase.y - CAFE.pad[3]) : 99; }

  // A steam ring at its age (in the café's frame): rising and drifting your way, turning from flat to face you, widening.
  cafeRing(rg) {
    const C = CAFE, [, , rise, drift, R0, R1] = C.ring, a = -Math.PI / 2 * (1 - Math.min(1, rg.age / 2.5));
    rg.c.set(C.cup[0], C.cup[3] + 0.8 + rise * rg.age, C.cup[1] + drift * rg.age);
    rg.n.set(0, -Math.sin(a), Math.cos(a));
    rg.a = a;
    rg.R = R0 + (R1 - R0) * Math.min(1, rg.age / 4);
  }

  // Everything solid about it, for a ball of radius r at L (in its frame): each overlap is handed to push(mx, my, mz).
  cafeSolid(h, L, r, push) {
    const C = CAFE;
    const seg = (ax, ay, az, bx, by, bz, rad) => {
      const ux = bx - ax, uy = by - ay, uz = bz - az, uu = ux * ux + uy * uy + uz * uz;
      const k = uu > 0 ? Math.min(1, Math.max(0, ((L.x - ax) * ux + (L.y - ay) * uy + (L.z - az) * uz) / uu)) : 0;
      const dx = L.x - (ax + ux * k), dy = L.y - (ay + uy * k), dz = L.z - (az + uz * k), d = Math.hypot(dx, dy, dz), R = rad + r;
      if (d < R) { if (d > 1e-3) { const m = (R - d) / d; push(dx * m, dy * m, dz * m); } else push(0, R, 0); }
    };
    const box = (x0, x1, y0, y1, z0, z1) => {
      const a = L.x - (x0 - r), b = x1 + r - L.x, c = L.y - (y0 - r), d = y1 + r - L.y, e = L.z - (z0 - r), f = z1 + r - L.z;
      if (a <= 0 || b <= 0 || c <= 0 || d <= 0 || e <= 0 || f <= 0) return;
      const m = Math.min(a, b, c, d, e, f);
      if (m === d) push(0, d, 0); else if (m === a) push(-a, 0, 0); else if (m === b) push(b, 0, 0); else if (m === e) push(0, 0, -e); else if (m === f) push(0, 0, f); else push(0, -c, 0);
    };
    const drum = (cx, cz, y0, y1, rad) => { // a standing drum
      const dx = L.x - cx, dz = L.z - cz, dh = Math.hypot(dx, dz), R = rad + r;
      if (dh >= R || L.y <= y0 - r || L.y >= y1 + r) return;
      const up = y1 + r - L.y, down = L.y - (y0 - r), side = R - dh;
      if (up <= side && up <= down) push(0, up, 0); else if (down <= side) push(0, -down, 0); else if (dh > 1e-3) push(dx / dh * side, 0, dz / dh * side); else push(side, 0, 0);
    };
    { // the rock: an egg of stone with its top sliced flat
      const [A, B, c] = C.rock, e = Math.hypot(L.x / (A + r), (L.y + c) / (B + r), L.z / (A + r));
      if (e < 1 && L.y < r) {
        const k = 1 / Math.max(e, 1e-3) - 1, ox = L.x * k, oy = (L.y + c) * k, oz = L.z * k, out = Math.hypot(ox, oy, oz), up = r - L.y;
        if (up <= out || out < 1e-3) push(0, up, 0); else push(ox, oy, oz); // (dead in its middle: straight up)
      }
    }
    const [x0, x1, z0, z1, wh, rr] = C.diner, zc = (z0 + z1) / 2;
    box(x0 - 0.2, x1 + 0.2, 0, wh, z0 - 0.25, z1 + 0.25); // the car, sills and all
    if (L.x > x0 - 0.2 - r && L.x < x1 + 0.2 + r) { // its barrel roof, flat-ended
      const dy = L.y - wh, dz = L.z - zc, d = Math.hypot(dy, dz), R = rr + 0.3 + r;
      if (d < R && dy > -r) {
        const side = R - d, end = Math.min(L.x - (x0 - 0.2 - r), x1 + 0.2 + r - L.x);
        if (end < side) push(L.x < (x0 + x1) / 2 ? -end : end, 0, 0); else if (d > 1e-3) push(0, dy / d * side, dz / d * side); else push(0, side, 0);
      }
    }
    box(-22.2, -1.8, wh, wh + 6.2, z1 - 0.6, z1 + 0.4); // the neon board
    box(-14, -10, 0, 0.6, z1, z1 + 1.4); // the door's step
    const [cx, cz, cy0, cy1, cr0, cr1] = C.cup;
    drum(cx, cz, cy0, cy1 + 0.2, Math.max(cr0, cr1));
    seg(cx + cr0 + 1.2, cy0 + 2.6, cz, cx + cr0 + 1.2, cy1 - 2.6, cz, 1.3); // its handle
    seg(C.dish[0], wh + rr - 1, C.dish[1], C.dish[0], wh + rr + 4.5, C.dish[1], 0.7); // the dish's mast
    seg(C.dish[0], wh + rr + 6, C.dish[1], C.dish[0], wh + rr + 6, C.dish[1], C.dish[2] + 0.3); // and the dish, as it turns
    const [px, pz, ptop, prad] = C.pole, [Dy, R, , frost] = C.donut, [FR, ft] = C.frame;
    seg(px, 0, pz, px, Dy - FR + 0.6, pz, Math.max(prad, 1.9) - (L.y < ptop - 0.6 ? 1.9 - prad : 0)); // the pole and its bearing
    box(px - 2.5, px + 2.5, 0, 1.2, pz - 2.5, pz + 2.5); // its footing
    { // the sign, as it sways: the donut, frosting and all, and its ring of bulbs
      const s = h.sway, cs = Math.cos(s), sn = Math.sin(s), rx = L.x - px, ry = L.y - Dy, rz = L.z - pz, u = rx * cs - rz * sn, w = rx * sn + rz * cs;
      const ring = (Rm, tube, zOff) => {
        const q = Math.hypot(u, ry), ww = w - zOff, d = Math.hypot(q - Rm, ww), T = tube + r;
        if (d >= T) return;
        let pu, pv, pw;
        if (d > 1e-3) { const m = (T - d) / d, kq = q > 1e-3 ? (q - Rm) / q : 0; pu = u * kq * m; pv = ry * kq * m; pw = ww * m; } else { pu = 0; pv = 0; pw = T; }
        push(pu * cs + pw * sn, pv, -pu * sn + pw * cs);
      };
      ring(R, frost, 0.6);
      ring(FR, ft + 0.6, 0.3);
    }
    drum(C.pad[0], C.pad[1], -1, C.pad[3], C.pad[2] + 0.6);
    { // the rocket, wherever it is
      const B = h.shipBase, A = h.shipAx, [sr, sl] = C.ship;
      seg(B.x + A.x * 0.4, B.y + A.y * 0.4, B.z + A.z * 0.4, B.x + A.x * 4.6, B.y + A.y * 4.6, B.z + A.z * 4.6, 4.8); // its fins
      seg(B.x + A.x * 4.6, B.y + A.y * 4.6, B.z + A.z * 4.6, B.x + A.x * (sl - sr), B.y + A.y * (sl - sr), B.z + A.z * (sl - sr), sr);
    }
    const [vx, vz] = C.rover;
    box(vx - 3.2, vx + 3.2, 0, 2.6, vz - 2.6, vz + 2.6);
    seg(vx, 2.6, vz, vx, 2.6, vz, 2.1);
    for (const b of h.rimList) { if (b.lamp) seg(b.x, 0, b.z, b.x, 4.6, b.z, 0.65); else seg(b.x, b.y, b.z, b.x, b.y, b.z, b.s); }
    for (const c of h.cars) seg(c.x - c.dx * 2.2, 2, c.z - c.dz * 2.2, c.x + c.dx * 2.2, 2, c.z + c.dz * 2.2, 2.2);
    const out = Math.hypot(L.x, L.z);
    if (out > C.moons[0] - 12 - r) for (const m of h.moons) {
      if (!m.donut) { seg(m.x, m.y, m.z, m.x, m.y, m.z, m.r); continue; }
      // a little donut: a torus facing out from the café, its hole open
      const [mR, mT] = C.minis, nx = Math.cos(m.a), nz = Math.sin(m.a), dx = L.x - m.x, dy = L.y - m.y, dz = L.z - m.z, w = dx * nx + dz * nz;
      const ux = dx - nx * w, uz = dz - nz * w, q = Math.hypot(ux, dy, uz), d = Math.hypot(q - mR, w), T = mT + r;
      if (d >= T || q < 1e-3) continue;
      const k = (T - d) / Math.max(d, 1e-3), g = (q - mR) / q;
      push((ux * g + nx * w) * k, dy * g * k, (uz * g + nz * w) * k);
    }
    if (out > 45 - r && L.y < 6 + r) for (const q of h.crys) seg(q[0], q[1], q[2], q[3], q[4], q[5], q[6]);
    seg(4, C.diner[4] + C.diner[5] - 0.5, (C.diner[2] + C.diner[3]) / 2, 4, C.diner[4] + C.diner[5] + 4.9, (C.diner[2] + C.diner[3]) / 2, 0.45); // the lights' mast
  }

  // Everything that moves, posed once a frame while you're in sight of it.
  poseCafe(dt) {
    const h = this.cafe, C = CAFE, t = h.t;
    h.sign.rotation.y = h.sway;
    const chase = Math.floor(t * 3.2) % 2;
    h.bulbA.color.set(chase ? '#fff3b0' : '#7a5a40');
    h.bulbB.color.set(chase ? '#6a3a50' : '#ff9ad0');
    const k = Math.floor(t * 2.5) % 4; // the neon comet: its tails light one by one, then its head flashes
    const cols = [CAFE_PINK, '#5ae8ff', '#fff27a'];
    h.neon.forEach((m, j) => m.color.set(k === 3 || j <= k ? cols[j] : '#2a2450'));
    h.headMat.color.set(k === 3 && (t * 3) % 1 < 0.5 ? '#ffffff' : '#ffe08a');
    h.dish.rotation.y = (t * 0.9) % (Math.PI * 2);
    for (const c of h.cars) { c.g.position.set(c.x, 0, c.z); c.g.rotation.y = Math.atan2(c.dx, c.dz); }
    for (const m of h.moons) {
      m.g.position.set(m.x, m.y, m.z);
      if (m.donut) m.g.rotation.set(0, Math.atan2(Math.cos(m.a), Math.sin(m.a)), t * 0.6 + m.ph); // facing out, rolling round
      else m.g.rotation.set(0.25 * Math.sin(t * 0.5 + m.ph), t * 0.3 + m.ph, 0.2 * Math.cos(t * 0.4 + m.ph)); // turning, its beacon kept up
    }
    h.carLight.color.copy((t * 1.5) % 1 < 0.5 ? CAFE_BLINK[0] : CAFE_BLINK[1]);
    h.beaconMat.color.copy((t * 0.7 + 0.3) % 1 < 0.25 ? CAFE_BLINK[2] : CAFE_BLINK[3]);
    h.padMat.color.set((t % 1) < 0.5 || h.thr > 0 ? '#3aff8a' : '#155a30');
    h.lampMat.color.set((t * 0.8) % 1 < 0.7 ? '#ffb84a' : '#5a3a10');
    h.ship.position.copy(h.shipBase);
    h.ship.quaternion.setFromUnitVectors(_Y, h.shipAx);
    const fl = h.thr > 0 ? h.thr * (0.85 + 0.15 * Math.sin(t * 47)) : 0, len = Math.min(7 * fl, this.cafeRoom(h)); // (never down through its pad)
    for (const f of h.ship.userData.flames) { f.visible = len > 0.15; f.scale.set(1, Math.max(0.01, len / 7), 1); }
    for (const rg of h.rings) {
      rg.m.visible = rg.on;
      if (!rg.on) continue;
      rg.m.position.copy(rg.c);
      rg.m.rotation.set(rg.a, 0, 0);
      rg.m.scale.setScalar(rg.R);
    }
  }

  updateCafe(dt) {
    if (!Number.isFinite(dt)) dt = 0;
    const G = this.G, p = G.player, C = CAFE;
    if (this.cafe && Math.hypot(this.cafe.pos.x - p.pos.x, this.cafe.pos.z - p.pos.z) > C.drop) this.dropCafe();
    if (!this.cafe && !G.terrain.stale && (this.cafeT -= dt) <= 0) { this.cafeT = 0.5; this.placeCafe(); }
    const h = this.cafe;
    if (!h) return;
    const S = C.scale, dist = Math.hypot(h.pos.x - p.pos.x, h.pos.z - p.pos.z), dm = dist / S, vol = Math.max(0, 1 - dist / 1100); // (dm: in its own units)
    h.t += dt;
    this.cafeMove(h);
    h.sway = C.frame[2] * Math.sin(Math.PI * 2 * h.t / C.frame[3]);
    h.bumpT = Math.max(0, h.bumpT - dt);
    // The rocket's cycle, with its rumble, its roar and an order-up ding as it lands.
    const was = h.ct, T = C.shipCycle[0];
    h.ct = (h.ct + dt) % T;
    const crossed = (x) => (h.ct >= was ? was < x && h.ct >= x : was < x || h.ct >= x);
    this.cafeShip(h);
    if (vol > 0) {
      if (crossed(C.shipCycle[1])) G.audio?.tone?.(55, 2, { type: 'sawtooth', vol: 0.03 * vol, slide: 30 });
      if (crossed(C.shipCycle[2])) { G.audio?.tone?.(80, 2.2, { type: 'sawtooth', vol: 0.05 * vol, slide: 260 }); G.fx.emit(this.cafeWorld(h, C.pad[0], C.pad[3] + 1, C.pad[1], _pos), 30, { colors: ['#ffffff', '#e8e0d8', '#ffb060'], speed: 16, life: 1.4, size: 3, gravity: 0, drag: 0.7 }); }
      if (crossed(C.shipCycle[5])) { G.audio?.tone?.(70, 0.4, { type: 'sine', vol: 0.06 * vol }); for (let k = 0; k < 4; k++) G.audio?.tone?.(CAFE_DING[k], 0.5, { type: 'triangle', vol: 0.03 * vol, delay: 0.3 + k * 0.1 }); }
    }
    if (h.thr > 0 && dm < 900 && (h.fxT -= dt) <= 0) { // its exhaust: billowing off the pad as it fires up, a trail once it's up
      const B = h.shipBase, A = h.shipAx;
      if (this.cafeRoom(h) < 7) { h.fxT = 0.1; G.fx.emit(this.cafeWorld(h, B.x, C.pad[3] + 0.6, B.z, _pos), 6, { colors: ['#ffffff', '#ffb060', '#e8e0d8'], speed: 12, life: 0.9, size: 2.4, gravity: 0, drag: 0.7 }); }
      else if (h.thr > 0.4) { h.fxT = 0.12; G.fx.emit(this.cafeWorld(h, B.x - A.x * 2, B.y - A.y * 2, B.z - A.z * 2, _pos), 3, { colors: ['#ffb060', '#fff2a0', '#ffffff'], speed: 6, life: 0.6, size: 1.8, gravity: 0, drag: 0.8 }); }
      else h.fxT = 0.12;
    }
    // The cup puffs a steam ring every few seconds; each rises and widens, then puffs apart.
    if ((h.ringT -= dt) <= 0) {
      h.ringT += C.ring[0];
      let rg = h.rings[0];
      for (const q of h.rings) if (!q.on || (rg.on && q.age > rg.age)) { rg = q; if (!q.on) break; }
      rg.on = true; rg.age = 0; rg.got = false; rg.prev = null;
      if (vol > 0) G.audio?.tone?.(180, 0.35, { type: 'sine', vol: 0.02 * vol, slide: -80 });
    }
    for (const rg of h.rings) {
      if (!rg.on) continue;
      rg.age += dt;
      if (rg.age >= C.ring[1] - 0.1) { // it puffs apart at the top
        rg.on = false;
        if (dm < 900) G.fx.emit(this.cafeWorld(h, rg.c.x, rg.c.y, rg.c.z, _pos), 18, { colors: ['#ffffff', '#fff4e4', '#ffe8d0'], speed: 7, life: 1, size: 2.4, gravity: 0, drag: 0.7 });
        continue;
      }
      this.cafeRing(rg);
    }
    if (!h.seen && dm < C.tip) {
      h.seen = true;
      if (!this.cafeTip) { this.cafeTip = true; G.ui.notify("Cosmo's Comet Café! Fly through its giant donut, and through the steam rings its coffee puffs.", 'info', 4, 1); }
    }
    const near = !p.dead && dm < C.collide;
    if (near) {
      const L = this.cafeLocal(h, _local), r = 2.5 * (p.sizeScale || 1) / S, cs = Math.cos(h.yaw), sn = Math.sin(h.yaw);
      let hit = false, allUp = true;
      this.cafeSolid(h, L, r, (mx, my, mz) => { p.pos.x += (mx * cs + mz * sn) * S; p.pos.z += (-mx * sn + mz * cs) * S; p.pos.y += my * S; this.cafeLocal(h, L); hit = true; if (mx || mz || my <= 0) allUp = false; });
      const soft = hit && allUp && !!p.canLandOn?.(p.pos.y, dt); // a gentle, level touch on its top or pad: no knock
      // Through the donut's hole, either way: a sweet chime every time, +30 the first.
      const [Dy, R, , frost] = C.donut, s = h.sway, rx = L.x - C.pole[0], ry = L.y - Dy, rz = L.z - C.pole[1];
      const u = rx * Math.cos(s) - rz * Math.sin(s), w = rx * Math.sin(s) + rz * Math.cos(s);
      if (!hit && h.prevW !== null && (w > 0) !== (h.prevW > 0) && Math.abs(w - h.prevW) < 30 && Math.hypot(u, ry) < R - frost - r) {
        h.throughs++;
        G.audio?.sparkle?.();
        for (let k = 0; k < 4; k++) G.audio?.tone?.(CAFE_DING[k], 0.6, { type: 'sine', vol: 0.035, delay: k * 0.08 });
        G.fx.emit(p.pos, 34, { colors: CAFE_SPRINKLES, speed: 14, life: 1.3, size: 1.8, gravity: 0, drag: 0.6 });
        if (!h.donutGot) { h.donutGot = true; G.score += C.donutScore; G.fx.popText(p.pos.clone().setY(p.pos.y + 6), `+${C.donutScore} Through the donut!`); }
        else G.fx.popText(p.pos.clone().setY(p.pos.y + 6), 'Sweet!');
      }
      h.prevW = w;
      // Through a steam ring, as it rises: it puffs apart, +10 each up to three.
      for (const rg of h.rings) {
        if (!rg.on) { rg.prev = null; continue; }
        const dx = L.x - rg.c.x, dy = L.y - rg.c.y, dz = L.z - rg.c.z, side = dx * rg.n.x + dy * rg.n.y + dz * rg.n.z;
        if (!hit && rg.prev !== null && (side > 0) !== (rg.prev > 0) && Math.abs(side - rg.prev) < 30
          && Math.hypot(dx - rg.n.x * side, dy - rg.n.y * side, dz - rg.n.z * side) < rg.R * (1 - C.ring[6])) { // (steam isn't solid: inside it is through it)
          rg.on = false;
          G.audio?.tone?.(660, 0.25, { type: 'sine', vol: 0.03, slide: 220 });
          G.fx.emit(this.cafeWorld(h, rg.c.x, rg.c.y, rg.c.z, _pos), 26, { colors: ['#ffffff', '#fff4e4', '#ffe8d0'], speed: 10, life: 1.2, size: 2.6, gravity: 0, drag: 0.7 });
          if (!rg.got && h.ringsGot < C.ringsMost) {
            rg.got = true; h.ringsGot++;
            G.score += C.ringScore;
            G.fx.popText(p.pos.clone().setY(p.pos.y + 6), h.ringsGot < C.ringsMost ? `+${C.ringScore} Steam ring!` : `+${C.ringScore} Bottomless cup!`);
          }
          continue;
        }
        rg.prev = side;
      }
      // Through a little donut moonlet's hole: a chime every time, +5 the first through each.
      for (const m of h.moons) {
        if (!m.donut) continue;
        const nx = Math.cos(m.a), nz = Math.sin(m.a), dx = L.x - m.x, dy = L.y - m.y, dz = L.z - m.z, w = dx * nx + dz * nz;
        if (!hit && m.prev !== null && (w > 0) !== (m.prev > 0) && Math.abs(w - m.prev) < 30 && Math.hypot(dx - nx * w, dy, dz - nz * w) < C.minis[0] - C.minis[1] - r) {
          for (let k = 0; k < 3; k++) G.audio?.tone?.(CAFE_DING[k + 1], 0.5, { type: 'sine', vol: 0.03, delay: k * 0.07 });
          G.fx.emit(p.pos, 22, { colors: CAFE_SPRINKLES, speed: 10, life: 1.1, size: 1.6, gravity: 0, drag: 0.6 });
          if (!m.got) { m.got = true; G.score += C.moonScore; G.fx.popText(p.pos.clone().setY(p.pos.y + 6), `+${C.moonScore} Donut hole!`); }
          else G.fx.popText(p.pos.clone().setY(p.pos.y + 6), 'Sweet!');
        }
        m.prev = w;
      }
      if (soft && !this.cafeLandTip) { this.cafeLandTip = true; G.ui.notify("Cosmo's: the kitchen's open, the pad's not. Grab a donut!", 'info', 4, 1); }
      if (hit && !soft && h.bumpT <= 0) {
        h.bumpT = C.bumpEvery; h.knocks++;
        p.damage(C.dmg);
        G.audio?.tone?.(150, 0.22, { type: 'triangle', vol: 0.07, slide: -60 });
        G.audio?.tone?.(75, 0.3, { type: 'sine', vol: 0.05 });
        G.fx.emit(p.pos, 14, { colors: ['#dfe6ee', '#cbb89c', '#ffffff'], speed: 10, life: 0.7, size: 1.6, drag: 0.8 });
      }
    } else { h.prevW = null; for (const rg of h.rings) rg.prev = null; for (const m of h.moons) m.prev = null; }
    // The belt's rocks bounce off it, with a puff of dust.
    const rocks = G.zones?.asteroids?.list;
    if (rocks && dm < 1200) {
      const cs = Math.cos(h.yaw), sn = Math.sin(h.yaw);
      for (const a of rocks) {
        const dx = a.pos.x - h.pos.x, dz = a.pos.z - h.pos.z;
        _q.set((dx * cs - dz * sn) / S, (a.pos.y - h.pos.y) / S, (dx * sn + dz * cs) / S);
        if (Math.hypot(_q.x, _q.y - 30, _q.z) > 140 + a.size / S) continue;
        let nx = 0, ny = 0, nz = 0;
        this.cafeSolid(h, _q, a.size * 0.9 / S, (mx, my, mz) => { _q.x += mx; _q.y += my; _q.z += mz; nx += mx; ny += my; nz += mz; });
        if (!nx && !ny && !nz) continue;
        nx *= S; ny *= S; nz *= S;
        const wx = nx * cs + nz * sn, wz = -nx * sn + nz * cs, nl = Math.hypot(wx, ny, wz) || 1, ux = wx / nl, uy = ny / nl, uz = wz / nl;
        a.pos.x += wx; a.pos.y += ny; a.pos.z += wz;
        const vn = a.vel.x * ux + a.vel.y * uy + a.vel.z * uz;
        if (vn < 0) {
          a.vel.x -= 2 * vn * ux; a.vel.y -= 2 * vn * uy; a.vel.z -= 2 * vn * uz;
          if (dm < 900) G.fx.emit(a.pos, 6, { colors: ['#b8b0a4', '#cbb89c'], speed: 5, life: 0.8, size: 2.5, gravity: 0, drag: 0.6 });
        }
      }
    }
    if (dist < C.drop) this.poseCafe(dt);
  }

  // ----- Grumbleglobe: the Grumble Bowl -----
  get bowlInfo() { return this.bowl; }

  dropBowl() {
    if (!this.bowl) return;
    this.G.scene.remove(this.bowl.group);
    for (const geo of new Set(this.bowl.geos)) geo.dispose();
    for (const m of this.bowl.mats) m.dispose(); // its board's, bulbs' and lamps' own
    this.bowl = null;
  }

  // The planet, if it's here (awake or dozing).
  bowlGlobe() {
    const l = this.G.enemies?.list;
    if (l) for (const e of l) if (e.planet) return e.planet;
    return null;
  }

  // Out to one side of the planet, its open end facing it; while the planet is still to come, it waits for it; with no
  // planet about (it's beaten), ahead of you in the haze, facing you.
  placeBowl() {
    const G = this.G, p = G.player, C = BOWL, [A, B, c] = C.rock, gl = this.bowlGlobe();
    const fits = (x, y, z) => Number.isFinite(x + y + z) && G.terrain.surfaceHeight(x, z) <= y - (B + c + 40) && Math.hypot(x - p.pos.x, z - p.pos.z) > A + 140;
    if (gl) {
      const P = gl.C;
      let dx = p.pos.x - P.x, dz = p.pos.z - P.z;
      const d = Math.hypot(dx, dz);
      if (d < 1) { dx = 0; dz = 1; } else { dx /= d; dz /= d; }
      const s0 = Math.random() < 0.5 ? 1 : -1;
      for (const s of [s0, -s0]) {
        const x = P.x - dz * s * C.off, z = P.z + dx * s * C.off, y = P.y - C.below;
        if (fits(x, y, z)) return this.buildBowl(x, y, z, Math.atan2(P.x - x, P.z - z));
      }
      return null;
    }
    if (G.zones?.current?.siege && !G.zones.siegeDone) return null; // the planet's still to come: wait for it
    const f = p.forward.clone().setY(0);
    if (f.lengthSq() < 1e-6) f.set(0, 0, -1);
    f.normalize();
    for (let tries = 0; tries < 12; tries++) {
      const dd = rand(C.near, C.far), s = rand(-C.side, C.side) * dd, x = p.pos.x + f.x * dd - f.z * s, z = p.pos.z + f.z * dd + f.x * s;
      const y = p.pos.y - C.below;
      if (!fits(x, y, z)) continue;
      return this.buildBowl(x, y, z, Math.atan2(p.pos.x - x, p.pos.z - z));
    }
    return null;
  }

  buildBowl(x, y, z, yaw) {
    const G = this.G, C = BOWL, lam = (o = {}) => new THREE.MeshLambertMaterial({ color: '#ffffff', flatShading: true, vertexColors: true, ...o });
    const M = (this.bowlMats ||= {
      paint: lam(), // rock, fans, board and all: coloured per piece
      stand: lam({ side: THREE.DoubleSide }), // the stands' turned shells and the banner (seen from either side)
      lit: new THREE.MeshBasicMaterial({ vertexColors: true }), // the board's screen, the gondola's windows
    });
    const basic = (color) => new THREE.MeshBasicMaterial({ color });
    const bulbA = basic('#fff3b0'), bulbB = basic('#ff9ad0'), lampMat = basic('#fff6d0'), fillMat = basic('#ff4d6a'), iconMat = basic('#ff9a3a');
    const moonMats = [0, 1, 2].map(() => basic('#7ad8ff'));
    const g = new THREE.Group(), geos = [], mats = [bulbA, bulbB, lampMat, fillMat, iconMat, ...moonMats];
    g.position.set(x, y, z);
    g.rotation.y = yaw;
    const part = (list, geo, color, m) => {
      const q = geo.index ? geo.toNonIndexed() : geo;
      if (q !== geo) geo.dispose();
      if (q.attributes.uv) q.deleteAttribute('uv');
      if (q.attributes.normal) q.deleteAttribute('normal');
      if (m) q.applyMatrix4(m);
      _col.set(color);
      const n = q.attributes.position.count, c = new Float32Array(n * 3);
      for (let i = 0; i < n; i++) { c[i * 3] = _col.r; c[i * 3 + 1] = _col.g; c[i * 3 + 2] = _col.b; }
      q.setAttribute('color', new THREE.BufferAttribute(c, 3));
      list.push(q);
      return q;
    };
    const mat = (px, py, pz, ry = 0, rx = 0, rz = 0, sx = 1, sy = 1, sz = 1) => { _eu.set(rx, ry, rz); return _m4.makeRotationFromEuler(_eu).scale(_s3.set(sx, sy, sz)).setPosition(px, py, pz); };
    const box = (list, color, x0, x1, y0, y1, z0, z1) => part(list, new THREE.BoxGeometry(x1 - x0, y1 - y0, z1 - z0), color, mat((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2));
    const merged = (list, material, parent) => {
      if (!list.length) return null;
      const geo = mergeGeometries(list);
      for (const q of list) q.dispose();
      if (!geo) return null;
      geo.computeVertexNormals();
      geos.push(geo);
      const m = new THREE.Mesh(geo, material);
      parent.add(m);
      return m;
    };
    const lathe = (list, color, pts, a0, a1, segs) => part(list, new THREE.LatheGeometry(pts.map(([u, v]) => new THREE.Vector2(u, v)), segs, a0, a1 - a0), color, null);
    const S = [], ST = [], LT = [], D = Math.PI / 180;
    // ----- the rock: an egg of stone, dented with craters, its top sliced flat and dusty -----
    {
      const [A, B, c] = C.rock, geo = new THREE.IcosahedronGeometry(1, 4), P = geo.attributes.position;
      if (geo.attributes.uv) geo.deleteAttribute('uv');
      if (geo.attributes.normal) geo.deleteAttribute('normal');
      const craters = [[0.9, -0.3, 0.3], [-0.6, -0.5, 0.62], [0.2, -0.8, -0.56], [-0.8, -0.1, -0.6], [0.35, -0.35, 0.87], [0.6, -0.7, -0.4]].map((v) => new THREE.Vector3(...v).normalize());
      const n = P.count, col = new Float32Array(n * 3), dent = new Float32Array(n);
      for (let i = 0; i < n; i++) {
        _a.fromBufferAttribute(P, i);
        let k = 1 - 0.05 * (0.5 + 0.5 * Math.sin(_a.x * 5.1 + _a.z * 3.7) * Math.cos(_a.y * 4.3 - _a.x * 2.2)) - 0.02 * (0.5 + 0.5 * Math.sin(_a.x * 13 + _a.y * 11 - _a.z * 9));
        let d = 0;
        for (const cv of craters) { const ang = Math.acos(Math.min(1, _a.dot(cv))); if (ang < 0.24) { const u = ang / 0.24; d = Math.max(d, u < 0.75 ? 1 - u / 0.75 * 0.35 : 0.2); k -= (u < 0.75 ? 0.05 * (1 - (u / 0.75) ** 2) : 0); } }
        dent[i] = d;
        P.setXYZ(i, _a.x * A * k, Math.min(0, _a.y * B * k - c), _a.z * A * k); // (the cap over the top, flattened onto it)
      }
      for (let t = 0; t < n; t += 3) {
        const top = P.getY(t) === 0 && P.getY(t + 1) === 0 && P.getY(t + 2) === 0, hsh = ghash(P.getX(t), P.getZ(t), 7);
        _col.set(top ? BOWL_DUST[Math.floor(hsh * BOWL_DUST.length)] : BOWL_ROCK[Math.floor(hsh * BOWL_ROCK.length)]);
        const dk = Math.max(dent[t], dent[t + 1], dent[t + 2]);
        if (!top && dk > 0) _col.multiplyScalar(1 - 0.35 * dk);
        for (let j = 0; j < 3; j++) { col[(t + j) * 3] = _col.r; col[(t + j) * 3 + 1] = _col.g; col[(t + j) * 3 + 2] = _col.b; }
      }
      geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
      S.push(geo);
    }
    // ----- the field: a running track round a green, its lines painted on -----
    part(S, new THREE.CylinderGeometry(49.6, 49.6, 0.24, 64), '#d8704a', mat(0, 0.12, 0));
    part(S, new THREE.CylinderGeometry(43.4, 43.4, 0.36, 64), '#5ad87a', mat(0, 0.18, 0));
    for (const rr of [44.9, 46.4, 47.9]) part(S, new THREE.TorusGeometry(rr, 0.16, 3, 72), '#ffffff', mat(0, 0.25, 0, 0, Math.PI / 2, 0, 1, 1, 0.4));
    part(S, new THREE.TorusGeometry(14, 0.3, 3, 48), '#ffffff', mat(0, 0.37, 0, 0, Math.PI / 2, 0, 1, 1, 0.4));
    box(S, '#ffffff', -0.3, 0.3, 0.3, 0.42, -43, -14.3);
    box(S, '#ffffff', -0.3, 0.3, 0.3, 0.42, 14.3, 43);
    // ----- the stands: a horseshoe of tiers, each section its own colour, white aisles between, a white back wall -----
    const [r0, tiers, dep, rise, half] = C.stand, A0 = half * D, nS = C.sections, sw = (2 * Math.PI - 2 * A0) / nS, [wt, wo] = C.wall;
    const rOut = r0 + tiers * dep, top = tiers * rise, wTop = top + wo;
    const prof = [[r0, 0]];
    for (let k = 0; k < tiers; k++) prof.push([r0 + k * dep, (k + 1) * rise], [r0 + (k + 1) * dep, (k + 1) * rise]);
    for (let i = 0; i < nS; i++) {
      const a = A0 + i * sw, b = a + sw, ea = i ? 0.6 * D : 0, eb = i < nS - 1 ? 0.6 * D : 0;
      lathe(ST, BOWL_SEATS[i % BOWL_SEATS.length], prof, a + ea, b - eb, 5);
      if (i) lathe(ST, BOWL_WHITE, prof.map(([u, v]) => [u, v + 0.04]), a - 0.6 * D, a + 0.6 * D, 1); // an aisle
    }
    lathe(ST, BOWL_WHITE, [[rOut, top], [rOut, wTop], [rOut + wt, wTop], [rOut + wt, 0]], A0, 2 * Math.PI - A0, 60); // the back wall
    lathe(ST, BOWL_PINK, [[rOut - 0.05, wTop + 0.05], [rOut + wt + 0.05, wTop + 0.05]], A0, 2 * Math.PI - A0, 60); // its pink cap
    lathe(ST, '#e8434f', [[rOut + wt + 0.06, wTop - 6], [rOut + wt + 0.06, wTop - 3.5]], A0, 2 * Math.PI - A0, 60); // and red stripe
    { // its two ends, capped
      const sh = new THREE.Shape();
      sh.moveTo(r0, 0);
      for (const [u, v] of prof.slice(1)) sh.lineTo(u, v);
      sh.lineTo(rOut, wTop); sh.lineTo(rOut + wt, wTop); sh.lineTo(rOut + wt, 0); sh.lineTo(r0, 0);
      for (const a of [A0, 2 * Math.PI - A0]) part(ST, new THREE.ShapeGeometry(sh), BOWL_WHITE, mat(0, 0, 0, a - Math.PI / 2));
    }
    for (let k = 0; k <= 24; k++) { // pennants along the wall's top
      const a = A0 + k * (2 * Math.PI - 2 * A0) / 24, rp = rOut + wt / 2, px = Math.sin(a) * rp, pz = Math.cos(a) * rp;
      part(S, new THREE.CylinderGeometry(0.14, 0.14, 4.2, 5), '#dfe6ee', mat(px, wTop + 2.1, pz));
      part(S, new THREE.CylinderGeometry(1.1, 1.1, 0.12, 3), BOWL_SEATS[k % BOWL_SEATS.length], mat(px, wTop + 3.2, pz, a, Math.PI / 2, 0, 1, 1, 1));
    }
    // ----- the crowd: hundreds of round little star-folk, in sections that bob, cheer and do the wave -----
    const secs = [], faces = [], secL = Array.from({ length: nS }, () => []), secF = Array.from({ length: nS }, () => []);
    let fans = 0;
    for (let k = 0; k < tiers; k++) {
      const rk = r0 + k * dep + dep / 2, yk = (k + 1) * rise, step = C.fans / rk;
      for (let a = A0 + step / 2; a < 2 * Math.PI - A0; a += step) {
        const i = Math.min(nS - 1, Math.floor((a - A0) / sw)), off = (a - A0) - i * sw;
        if ((i && off * rk < 1.3) || (i < nS - 1 && (sw - off) * rk < 1.3)) continue; // (the aisles stay clear)
        const hs = ghash(k, Math.round(a * 1000), 61), s = 0.85 + 0.3 * hs, sa = Math.sin(a), ca = Math.cos(a);
        const fr = rk + (ghash(k, Math.round(a * 1000), 62) - 0.5) * 0.8, fx = sa * fr, fz = ca * fr, fy = yk + 1.05 * s;
        const L = secL[i], F = secF[i]; // (their bodies, and their faces and pennants, seen only up close)
        part(L, new THREE.IcosahedronGeometry(1, 1), BOWL_FANS[Math.floor(hs * 997) % BOWL_FANS.length], mat(fx, fy, fz, 0, 0, 0, 0.95 * s, 1.05 * s, 0.95 * s));
        for (const sd of [-1, 1]) { // eyes, looking in at the field
          const ex = fx - sa * 0.78 * s + ca * sd * 0.36 * s, ez = fz - ca * 0.78 * s - sa * sd * 0.36 * s, ey = fy + 0.28 * s;
          part(F, new THREE.SphereGeometry(0.3 * s, 5, 3), '#ffffff', mat(ex, ey, ez));
          part(F, new THREE.OctahedronGeometry(0.15 * s), '#1d1d2a', mat(ex - sa * 0.22 * s, ey, ez - ca * 0.22 * s));
        }
        if (fans % 3 === 0) { // a pennant on a stick
          const sx = fx + ca * 0.95 * s, sz = fz - sa * 0.95 * s;
          part(F, new THREE.CylinderGeometry(0.07, 0.07, 2.4, 4), '#f4f2fa', mat(sx, fy + 0.9, sz));
          part(F, new THREE.BoxGeometry(1.1, 0.65, 0.06), BOWL_SEATS[(i + fans) % BOWL_SEATS.length], mat(sx + ca * 0.55, fy + 1.75, sz - sa * 0.55, a));
        }
        fans++;
      }
    }
    for (let i = 0; i < nS; i++) { const sg = new THREE.Group(); merged(secL[i], M.paint, sg); const fm = merged(secF[i], M.paint, sg); if (fm) faces.push(fm); g.add(sg); secs.push(sg); }
    // ----- the scoreboard, on two legs behind the back of the stands: the planet's face and its health draining -----
    const [bz, lx, by0, bw, bh, bd] = C.board, by1 = by0 + bh, fz = bz + bd / 2;
    for (const s of [-1, 1]) { box(S, '#9aa4b2', s * lx - 1.5, s * lx + 1.5, 0, by0, bz - 1.5, bz + 1.5); box(S, '#6a7080', s * lx - 2.5, s * lx + 2.5, 0, 1, bz - 2.5, bz + 2.5); }
    box(S, '#2a2f4a', -bw / 2, bw / 2, by0, by1, bz - bd / 2, bz + bd / 2);
    for (const [x0, x1, y0, y1] of [[-bw / 2 - 0.5, bw / 2 + 0.5, by1 - 0.9, by1 + 0.5], [-bw / 2 - 0.5, bw / 2 + 0.5, by0 - 0.5, by0 + 0.9], [-bw / 2 - 0.5, -bw / 2 + 0.9, by0, by1], [bw / 2 - 0.9, bw / 2 + 0.5, by0, by1]]) box(S, BOWL_GOLD, x0, x1, y0, y1, bz - bd / 2 - 0.2, fz + 0.2);
    box(S, BOWL_PINK, -10, 10, by1 + 0.5, by1 + 3.5, bz - 1, bz + 1); // its crest
    part(S, new THREE.OctahedronGeometry(2.6), BOWL_GOLD, mat(0, by1 + 5.6, bz, 0, 0, 0, 1, 1.1, 0.35)); // and star
    box(LT, '#141830', -bw / 2 + 1.2, bw / 2 - 1.2, by0 + 1.2, by1 - 1.2, fz, fz + 0.1); // the screen
    const icon = new THREE.Mesh(new THREE.CylinderGeometry(6, 6, 0.2, 28), iconMat); // the planet, frowning
    geos.push(icon.geometry);
    icon.position.set(-13, by0 + 12, fz + 0.25);
    icon.rotation.x = Math.PI / 2;
    g.add(icon);
    part(LT, new THREE.CylinderGeometry(2.1, 2.1, 0.1, 16), '#ffffff', mat(-13, by0 + 13.4, fz + 0.4, 0, Math.PI / 2));
    part(LT, new THREE.CylinderGeometry(0.95, 0.95, 0.1, 12), '#1d1d2a', mat(-13, by0 + 13.1, fz + 0.5, 0, Math.PI / 2));
    part(LT, new THREE.BoxGeometry(4.4, 0.7, 0.1), '#1d1d2a', mat(-13, by0 + 16.2, fz + 0.45, 0, 0, -0.25)); // a cross brow
    part(LT, new THREE.TorusGeometry(2.4, 0.42, 4, 14, Math.PI), '#1d1d2a', mat(-13, by0 + 7.6, fz + 0.4)); // the frown
    for (let k = -1; k <= 1; k++) part(LT, new THREE.ConeGeometry(1, 2.4, 4), BOWL_GOLD, mat(-13 + k * 2.4, by0 + 18.7, fz + 0.3, Math.PI / 4)); // its crown
    box(LT, '#4a1424', -4, bw / 2 - 3, by0 + 9, by0 + 15, fz + 0.1, fz + 0.2); // the health bar's slot
    const fillGeo = new THREE.BoxGeometry(1, 4.6, 0.2).translate(0.5, 0, 0);
    geos.push(fillGeo);
    const fill = new THREE.Mesh(fillGeo, fillMat);
    fill.position.set(-3.7, by0 + 12, fz + 0.3);
    g.add(fill);
    const dotGeo = new THREE.CylinderGeometry(1.4, 1.4, 0.2, 14).rotateX(Math.PI / 2);
    geos.push(dotGeo);
    const dots = moonMats.map((m, k) => { const d = new THREE.Mesh(dotGeo, m); d.position.set(-1.5 + k * 4.6, by0 + 4.5, fz + 0.3); g.add(d); return d; });
    box(LT, '#ffffff', 11, 18.5, by0 + 4.1, by0 + 4.9, fz + 0.1, fz + 0.25); // and you: a little plane, three moons to beat
    box(LT, '#ffffff', 14.6, 15.6, by0 + 2.4, by0 + 6.6, fz + 0.1, fz + 0.25);
    box(LT, '#ffffff', 11, 11.8, by0 + 4.1, by0 + 6.2, fz + 0.1, fz + 0.25);
    for (const [mt, off] of [[bulbA, 0], [bulbB, 1]]) { // chasing bulbs round its frame
      const L2 = [], W = bw + 1.6, H = bh + 1.6, per = 2 * (W + H), n = 60;
      for (let k = off; k < n; k += 2) {
        let u = k / n * per, px, py;
        if (u < W) { px = -W / 2 + u; py = by0 - 0.8; } else if ((u -= W) < H) { px = W / 2; py = by0 - 0.8 + u; } else if ((u -= H) < W) { px = W / 2 - u; py = by1 + 0.8; } else { u -= W; px = -W / 2; py = by1 + 0.8 - u; }
        part(L2, new THREE.SphereGeometry(0.55, 6, 4), '#ffffff', mat(px, py, fz + 0.45));
      }
      merged(L2, mt, g);
    }
    // ----- four light towers, their lamp racks sweeping over the field -----
    const [ta, tb, tr, th] = C.towers, heads = [], towerList = [];
    for (const a of [ta * D, -ta * D, tb * D, -tb * D]) {
      const tx = Math.sin(a) * tr, tz = Math.cos(a) * tr;
      part(S, new THREE.CylinderGeometry(0.9, 1.6, th, 8), '#c8ced8', mat(tx, th / 2, tz));
      box(S, '#6a7080', tx - 2, tx + 2, 0, 1.2, tz - 2, tz + 2);
      for (let k = 1; k < 5; k++) part(S, new THREE.TorusGeometry(1.6 - 0.7 * k / 5 + 0.15, 0.18, 4, 10), BOWL_PINK, mat(tx, k * th / 5, tz, 0, Math.PI / 2));
      part(S, new THREE.CylinderGeometry(1.3, 1.3, 1.2, 10), '#6a7080', mat(tx, th - 0.3, tz)); // its swivel, just under its rack
      const hd = new THREE.Group();
      hd.position.set(tx, th, tz);
      const L2 = [], L3 = [];
      box(L2, '#4a5060', -5, 5, 0.3, 6.3, -0.6, 0.6);
      box(L2, BOWL_GOLD, -5.3, 5.3, 6.3, 6.8, -0.8, 0.8);
      for (const lx2 of [-3.3, 0, 3.3]) for (const ly of [1.8, 4.8]) part(L3, new THREE.CylinderGeometry(1.15, 1.15, 0.4, 12), '#ffffff', mat(lx2, ly, 0.75, 0, Math.PI / 2));
      merged(L2, M.paint, hd);
      merged(L3, lampMat, hd);
      g.add(hd);
      heads.push({ g: hd, yaw: a + Math.PI, ph: a * 3 });
      towerList.push([tx, tz]);
    }
    // ----- firework mortars round the rim -----
    const mortars = [];
    for (const a of [15, 50, 80, 128].flatMap((v) => [v * D, -v * D])) {
      const mx = Math.sin(a) * C.mortars[1], mz = Math.cos(a) * C.mortars[1];
      part(S, new THREE.CylinderGeometry(2, 2.4, 4, 12), '#3a3f55', mat(mx, 2, mz));
      part(S, new THREE.CylinderGeometry(2.45, 2.45, 0.7, 12), BOWL_GOLD, mat(mx, 1.2, mz));
      part(S, new THREE.CylinderGeometry(1.5, 1.5, 0.1, 10), '#14141c', mat(mx, 4.02, mz));
      mortars.push([mx, mz]);
    }
    // ----- the trophy in the middle, turning on its plinth -----
    part(S, new THREE.CylinderGeometry(7, 7.6, 3, 28), BOWL_WHITE, mat(0, 1.5, 0));
    part(S, new THREE.TorusGeometry(7.3, 0.35, 4, 32), BOWL_PINK, mat(0, 2.2, 0, 0, Math.PI / 2));
    const trophy = new THREE.Group();
    {
      const L2 = [];
      part(L2, new THREE.CylinderGeometry(4.6, 5, 2, 22), BOWL_GOLD, mat(0, 4, 0));
      part(L2, new THREE.CylinderGeometry(1.4, 2, 6, 12), BOWL_GOLD, mat(0, 8, 0));
      part(L2, new THREE.SphereGeometry(2, 10, 7), BOWL_GOLD, mat(0, 8, 0));
      part(L2, new THREE.TorusGeometry(1.95, 0.45, 5, 14), BOWL_PINK, mat(0, 10, 0, 0, Math.PI / 2));
      part(L2, new THREE.LatheGeometry([[1.4, 10.6], [3.2, 12], [4.6, 13.8], [5.4, 16], [5.8, 18.4], [6, 19.4]].map(([u, v]) => new THREE.Vector2(u, v)), 26), BOWL_GOLD, null);
      part(L2, new THREE.CylinderGeometry(6, 6, 0.6, 26), '#e0a82a', mat(0, 19.7, 0));
      part(L2, new THREE.SphereGeometry(1.2, 8, 6), BOWL_GOLD, mat(0, 21, 0));
      part(L2, new THREE.OctahedronGeometry(2.6), '#fff27a', mat(0, 23.6, 0, 0, 0, 0, 1, 1.1, 0.35));
      for (const s of [-1, 1]) part(L2, new THREE.TorusGeometry(2.8, 0.6, 6, 14, Math.PI), BOWL_GOLD, mat(s * 5.1, 16, 0, 0, 0, -s * Math.PI / 2));
      merged(L2, M.stand, trophy); // (the lathe's cup, seen from inside too)
    }
    g.add(trophy);
    // ----- the blimp: pink, white-banded, towing a banner round over the stands -----
    const [, , , bl, brd] = C.blimp, blimp = new THREE.Group(), prop = new THREE.Group();
    {
      const L2 = [], L3 = [], L4 = [];
      part(L2, new THREE.SphereGeometry(1, 18, 12), BOWL_PINK, mat(0, 0, 0, 0, 0, 0, brd, brd, bl));
      for (const zz of [-5, 5]) part(L2, new THREE.TorusGeometry(brd * Math.sqrt(1 - (zz / bl) ** 2), 0.45, 5, 26), '#ffffff', mat(0, 0, zz));
      for (const [fx2, fy2, w, hh] of [[0, 1, 0.4, 5], [0, -1, 0.4, 5], [1, 0, 5, 0.4], [-1, 0, 5, 0.4]]) box(L2, BOWL_GOLD, fx2 * 5 - w / 2, fx2 * 5 + w / 2, fy2 * 5 - hh / 2, fy2 * 5 + hh / 2, -bl, -bl + 4);
      box(L2, '#ffffff', -1.8, 1.8, -brd - 1.9, -brd + 0.9, -3.5, 3.5); // its gondola
      box(L3, '#ffe3a0', -1.85, 1.85, -brd - 1.1, -brd - 0.1, -2.6, 2.6);
      part(L2, new THREE.SphereGeometry(0.8, 8, 6), '#9aa4b2', mat(0, 0, -bl - 0.4));
      box(L2, '#4a5060', -0.08, 0.08, -1.6, -1.4, -bl - 5.6, -bl + 0.6); // the tow bar
      box(L4, '#ffe27a', -0.1, 0.1, -5, 1, -bl - 29.4, -bl - 5.4); // the banner
      for (const yy of [-5, 1]) box(L4, BOWL_PINK, -0.16, 0.16, yy - 0.35, yy + 0.35, -bl - 29.6, -bl - 5.2);
      for (let k = 0; k < 5; k++) part(L4, new THREE.OctahedronGeometry(1.9), BOWL_SEATS[k], mat(0, -2, -bl - 9 - k * 4.6, 0, 0, 0, 0.25, 1, 1));
      merged(L2, M.paint, blimp);
      merged(L3, M.lit, blimp);
      merged(L4, M.stand, blimp);
      const L5 = [];
      for (const r of [0, Math.PI / 2]) box(L5, '#4a5060', -0.25, 0.25, -3, 3, -0.08, 0.08).rotateZ(r);
      merged(L5, M.paint, prop);
      prop.position.set(0, 0, -bl - 1);
      blimp.add(prop);
    }
    g.add(blimp);
    merged(S, M.paint, g);
    merged(ST, M.stand, g);
    merged(LT, M.lit, g);
    G.scene.add(g);
    this.bowl = {
      group: g, geos, mats, pos: g.position, yaw, secs, heads, towerList, mortars, trophy, blimp, prop, fill, icon, iconMat, dots, moonMats,
      bulbA, bulbB, lampMat, fans, faces, grow: 0,
      t: 0, frac: 1, moons: 3, beaten: false, broken: -1, cheerT: 0, wave: null, waveT: C.waveEvery * 0.5, finaleT: 0, finale: false,
      fw: [], fwT: 0, fanfareT: 0, buzzCd: 0, crowdGot: false, boardGot: false, buzzes: 0, unders: 0, cheers: 0, launches: 0,
      bx: 0, by: 0, bz: 0, bpsi: 0, troA: 0, prevB: null, bumpT: 0, knocks: 0, seen: false,
    };
    this.bowlMove(this.bowl);
    return this.bowl;
  }

  // Where its blimp and trophy are now (in its frame).
  bowlMove(h) {
    const [R, Hb, w] = BOWL.blimp, a = h.t * w + 0.7;
    h.bx = Math.sin(a) * R; h.bz = Math.cos(a) * R; h.by = Hb + 1.5 * Math.sin(h.t * 0.4);
    h.bpsi = a + Math.PI / 2; // nose along the loop, the banner trailing
    h.troA = (h.t * BOWL.trophy) % (Math.PI * 2);
  }

  // The crowd goes up: a cheer, a wave out from section o (or a random one), and n fireworks.
  bowlCheer(h, n, o = -1, vol = 1) {
    const G = this.G, C = BOWL;
    h.cheerT = 1.6; h.cheers++;
    h.wave = { o: o >= 0 ? o : Math.floor(Math.random() * C.sections), a: 0 };
    for (let k = 0; k < n; k++) this.bowlLaunch(h, k * 0.25);
    if (vol > 0) {
      G.audio?.noise?.(1.1, { vol: 0.05 * vol, freq: 1500 });
      G.audio?.noise?.(0.7, { vol: 0.035 * vol, freq: 2600, delay: 0.25 });
      for (let k = 0; k < 3; k++) G.audio?.tone?.(BOWL_FANFARE[k], 0.3, { type: 'triangle', vol: 0.015 * vol, delay: 0.1 + k * 0.12 });
    }
  }

  // A firework up from one of the mortars (after a little wait), bursting high over the bowl.
  bowlLaunch(h, wait = 0) {
    if (h.fw.length >= 24) return;
    const k = Math.floor(Math.random() * h.mortars.length), [mx, mz] = h.mortars[k];
    h.fw.push({ x: mx, z: mz, y1: rand(70, 110), t: -wait, T: 1.1, c: BOWL_POPS[k % BOWL_POPS.length], trail: 0 });
    h.launches++;
  }

  // Everything solid about it, for a ball of radius r at L (in its frame): each overlap is handed to push(mx, my, mz).
  bowlSolid(h, L, r, push) {
    const C = BOWL;
    const seg = (ax, ay, az, bx, by, bz, rad) => {
      const ux = bx - ax, uy = by - ay, uz = bz - az, uu = ux * ux + uy * uy + uz * uz;
      const k = uu > 0 ? Math.min(1, Math.max(0, ((L.x - ax) * ux + (L.y - ay) * uy + (L.z - az) * uz) / uu)) : 0;
      const dx = L.x - (ax + ux * k), dy = L.y - (ay + uy * k), dz = L.z - (az + uz * k), d = Math.hypot(dx, dy, dz), R = rad + r;
      if (d < R) { if (d > 1e-3) { const m = (R - d) / d; push(dx * m, dy * m, dz * m); } else push(R, 0, 0); }
    };
    const box = (x0, x1, y0, y1, z0, z1) => {
      const a = L.x - (x0 - r), b = x1 + r - L.x, c = L.y - (y0 - r), d = y1 + r - L.y, e = L.z - (z0 - r), f = z1 + r - L.z;
      if (a <= 0 || b <= 0 || c <= 0 || d <= 0 || e <= 0 || f <= 0) return;
      const m = Math.min(a, b, c, d, e, f);
      if (m === d) push(0, d, 0); else if (m === a) push(-a, 0, 0); else if (m === b) push(b, 0, 0); else if (m === e) push(0, 0, -e); else if (m === f) push(0, 0, f); else push(0, -c, 0);
    };
    const drum = (cx, cz, y0, y1, rad) => { // a standing drum
      const dx = L.x - cx, dz = L.z - cz, dh = Math.hypot(dx, dz), R = rad + r;
      if (dh >= R || L.y <= y0 - r || L.y >= y1 + r) return;
      const up = y1 + r - L.y, down = L.y - (y0 - r), side = R - dh;
      if (up <= side && up <= down) push(0, up, 0); else if (down <= side) push(0, -down, 0); else if (dh > 1e-3) push(dx / dh * side, 0, dz / dh * side); else push(side, 0, 0);
    };
    { // the rock: an egg of stone with its top sliced flat
      const [A, B, c] = C.rock, e = Math.hypot(L.x / (A + r), (L.y + c) / (B + r), L.z / (A + r));
      if (e < 1 && L.y < r) {
        const k = 1 / Math.max(e, 1e-3) - 1, ox = L.x * k, oy = (L.y + c) * k, oz = L.z * k, out = Math.hypot(ox, oy, oz), up = r - L.y;
        if (up <= out || out < 1e-3) push(0, up, 0); else push(ox, oy, oz); // (dead in its middle: straight up)
      }
    }
    if (L.y > 120 + r) return; // (nothing up there)
    const out = Math.hypot(L.x, L.z);
    { // the stands: each tier a block from its front edge back to the wall (the crowd on it counted in), the wall over them
      const [r0, tiers, dep, rise, half] = C.stand, A0 = half * Math.PI / 180, rOut = r0 + tiers * dep, [wt, wo] = C.wall;
      if (out > r0 - r && out < rOut + wt + r && L.y < tiers * rise + wo + r) {
        const u = Math.abs(L.x), s = u * Math.cos(A0) - L.z * Math.sin(A0); // (how far into the stands' arc; below 0 is the open side)
        if (s > -r) {
          const sector = (d0, d1, hh) => {
            const d = Math.hypot(L.x, L.z);
            if (d <= d0 - r || d >= d1 + r || L.y >= hh + r) return;
            const up = hh + r - L.y, o = d1 + r - d, i = d - (d0 - r), sd = s + r, m = Math.min(up, o, i, sd), kx = d > 1e-3 ? L.x / d : 0, kz = d > 1e-3 ? L.z / d : 1;
            if (m === up) push(0, up, 0);
            else if (m === o) push(kx * o, 0, kz * o);
            else if (m === i) push(-kx * i, 0, -kz * i);
            else push(-Math.sign(L.x || 1) * Math.cos(A0) * sd, 0, Math.sin(A0) * sd);
          };
          for (let k = 0; k < tiers; k++) sector(r0 + k * dep, rOut, (k + 1) * rise + 2.2);
          sector(rOut, rOut + wt, tiers * rise + wo);
        }
      }
    }
    const [bz, lx, by0, bw, bh, bd] = C.board;
    if (L.z < bz + 12 + r) {
      for (const s of [-1, 1]) { box(s * lx - 1.5, s * lx + 1.5, 0, by0, bz - 1.5, bz + 1.5); box(s * lx - 2.5, s * lx + 2.5, 0, 1, bz - 2.5, bz + 2.5); }
      box(-bw / 2 - 0.9, bw / 2 + 0.9, by0 - 1.4, by0 + bh + 1.4, bz - bd / 2 - 0.2, bz + bd / 2 + 1.05); // the board, frame and bulbs
      box(-10, 10, by0 + bh, by0 + bh + 3.5, bz - 1, bz + 1); // its crest
      seg(0, by0 + bh + 3.8, bz, 0, by0 + bh + 7.4, bz, 1.6); // and star
    }
    if (out > 88 - r) {
      for (const [tx, tz] of h.towerList) { seg(tx, 0, tz, tx, C.towers[3], tz, 1.7); seg(tx, C.towers[3] + 3.4, tz, tx, C.towers[3] + 3.4, tz, 6.4); }
      for (const [mx, mz] of h.mortars) drum(mx, mz, 0, 4, 2.45);
    }
    // A segment in a frame turned by ang about the upright through (ox, oy, oz) (recomputed from L each time: a push moves L).
    const tseg = (ox, oy, oz, ang, ax, ay, az, bx, by, bz, rad) => {
      const cs = Math.cos(ang), sn = Math.sin(ang), dx = L.x - ox, dz = L.z - oz, qx = dx * cs - dz * sn, qy = L.y - oy, qz = dx * sn + dz * cs;
      const ux = bx - ax, uy = by - ay, uz = bz - az, uu = ux * ux + uy * uy + uz * uz;
      const k = uu > 0 ? Math.min(1, Math.max(0, ((qx - ax) * ux + (qy - ay) * uy + (qz - az) * uz) / uu)) : 0;
      const ex = qx - (ax + ux * k), ey = qy - (ay + uy * k), ez = qz - (az + uz * k), d = Math.hypot(ex, ey, ez), R = rad + r;
      if (d >= R) return;
      if (d > 1e-3) { const m = (R - d) / d; push((ex * cs + ez * sn) * m, ey * m, (-ex * sn + ez * cs) * m); } else push(R, 0, 0);
    };
    if (out < 10 + r && L.y < 27 + r) { // the trophy, as it turns
      drum(0, 0, 0, 3, 7.6);
      drum(0, 0, 3, 5, 5);
      seg(0, 5, 0, 0, 11, 0, 2.1);
      drum(0, 0, 11, 20, 6.05);
      seg(0, 21, 0, 0, 25.4, 0, 2.6);
      for (const s of [-1, 1]) tseg(0, 0, 0, h.troA, s * 7.6, 14, 0, s * 7.6, 18, 0, 1.8); // its handles
    }
    { // the blimp and its banner, wherever they are
      const dx = L.x - h.bx, dy = L.y - h.by, dz = L.z - h.bz;
      if (dx * dx + dy * dy + dz * dz < (48 + r) ** 2) {
        const [, , , bl, brd] = C.blimp, ps = h.bpsi;
        tseg(h.bx, h.by, h.bz, ps, 0, 0, -(bl - brd), 0, 0, bl - brd, brd); // its body
        tseg(h.bx, h.by, h.bz, ps, 0, 0, -bl + 2, 0, 0, -bl - 1, 5.2); // its fins and propeller
        tseg(h.bx, h.by, h.bz, ps, 0, -brd - 0.5, -3, 0, -brd - 0.5, 3, 2.2); // its gondola
        tseg(h.bx, h.by, h.bz, ps, 0, -2, -bl - 6, 0, -2, -bl - 28.8, 3.2); // the banner
      }
    }
  }

  // Everything that moves, posed once a frame while you're in sight of it.
  poseBowl(dt, dist) {
    const h = this.bowl, C = BOWL, t = h.t, nS = C.sections, p = this.G.player;
    h.grow = Math.min(1, h.grow + dt / 1.5); // it swells in from the haze rather than popping in
    h.group.scale.setScalar(h.grow < 1 ? 0.6 + 0.4 * (1 - (1 - h.grow) ** 3) : 1);
    const close = dist < 300;
    for (const fm of h.faces) fm.visible = close; // faces and pennants only up close
    // While you're low over them, the fans under you stay put: they never jump up through your plane.
    const [r0, tiers, dep, rise, half] = C.stand, A0 = half * Math.PI / 180, sw = (2 * Math.PI - 2 * A0) / nS;
    let L = null, d = 0, phi = 0, top = 0;
    if (!p.dead && dist < C.collide) {
      L = this.archLocal(h, _local); d = Math.hypot(L.x, L.z); phi = Math.atan2(L.x, L.z) + (L.x < 0 ? Math.PI * 2 : 0);
      top = (Math.min(tiers - 1, Math.max(0, Math.floor((d + 4 - r0) / dep))) + 1) * rise + 2.2; // (the highest seats near you)
    }
    for (let i = 0; i < nS; i++) {
      let y = 0.25 * (0.5 + 0.5 * Math.sin(t * 3 + i * 1.3)); // (never down into their seats)
      if (h.wave) { const q = Math.abs(i - h.wave.o) - 3 * h.wave.a; y += 2.2 * Math.exp(-q * q / 2.5); }
      if (h.cheerT > 0) y += Math.min(1, h.cheerT) * 1.1 * Math.abs(Math.sin(t * 11 + i * 2.1));
      if (L) {
        const a0 = A0 + i * sw, pc = Math.min(a0 + sw, Math.max(a0, phi)), dr = d < r0 ? r0 - d : d > r0 + tiers * dep ? d - r0 - tiers * dep : 0;
        if (Math.hypot(Math.abs(phi - pc) * d, dr) < 15) y *= Math.min(1, Math.max(0, (L.y - top - 6) / 6));
      }
      h.secs[i].position.y = y;
    }
    for (const hd of h.heads) hd.g.rotation.y = hd.yaw + 0.35 * Math.sin(t * 0.5 + hd.ph);
    h.lampMat.color.copy(h.cheerT > 0 && (t * 8) % 1 < 0.5 ? BOWL_LIT[4] : BOWL_LIT[5]);
    h.blimp.position.set(h.bx, h.by, h.bz);
    h.blimp.rotation.set(0.03 * Math.sin(t * 0.7), h.bpsi, 0);
    h.prop.rotation.z = (t * 9) % (Math.PI * 2);
    h.trophy.rotation.y = h.troA;
    const chase = Math.floor(t * (h.fanfareT > 0 ? 6 : 3.2)) % 2;
    h.bulbA.color.copy(chase ? BOWL_BLINK[0] : BOWL_BLINK[1]);
    h.bulbB.color.copy(chase ? BOWL_BLINK[3] : BOWL_BLINK[2]);
    h.fill.scale.x = Math.max(0.001, (C.board[3] / 2 + 0.4) * h.frac);
    h.fill.visible = h.frac > 0.002;
    h.iconMat.color.copy(h.beaten ? BOWL_LIT[3] : BOWL_LIT[2]);
    h.dots.forEach((d, k) => { d.material.color.copy(k < h.moons ? BOWL_LIT[0] : BOWL_LIT[1]); });
  }

  updateBowl(dt) {
    if (!Number.isFinite(dt)) dt = 0;
    const G = this.G, p = G.player, C = BOWL;
    if (this.bowl && Math.hypot(this.bowl.pos.x - p.pos.x, this.bowl.pos.z - p.pos.z) > C.drop) this.dropBowl();
    if (!this.bowl && !G.terrain.stale && (this.bowlT -= dt) <= 0) { this.bowlT = 0.5; this.placeBowl(); }
    const h = this.bowl;
    if (!h) return;
    const dist = Math.hypot(h.pos.x - p.pos.x, h.pos.z - p.pos.z), vol = Math.max(0, 1 - dist / 1400);
    h.t += dt;
    this.bowlMove(h);
    h.bumpT = Math.max(0, h.bumpT - dt);
    h.buzzCd = Math.max(0, h.buzzCd - dt);
    h.cheerT = Math.max(0, h.cheerT - dt);
    h.fanfareT = Math.max(0, h.fanfareT - dt);
    if (h.wave && (h.wave.a += dt) * 3 > C.sections + 3) h.wave = null; // (3 sections a second: slow enough to see)
    // The fight: the board follows the planet; each gadget broken sets the crowd off; its end sets off the finale.
    const gl = this.bowlGlobe();
    if (gl) {
      let n = 0, m = 0;
      for (const x of gl.parts) { if (x.broken) n++; else if (x.kind === 'moon') m++; }
      if (gl.dying >= 0) {
        h.frac = 0; h.moons = 0;
        if (!h.finale) {
          h.finale = true; h.beaten = true; h.finaleT = 12;
          if (dist < C.drop) G.ui.notify('The Grumble Bowl goes wild!', 'info', 4, 1);
        }
      } else {
        const f = gl.e.hp / gl.e.maxHp; h.frac = Number.isFinite(f) ? Math.max(0, Math.min(1, f)) : 0; h.moons = m;
        if (h.broken >= 0 && n > h.broken) this.bowlCheer(h, 3, -1, vol);
      }
      h.broken = n;
    }
    if (h.finaleT > 0) {
      h.finaleT -= dt;
      h.cheerT = Math.max(h.cheerT, 0.6);
      if (!h.wave) h.wave = { o: Math.random() < 0.5 ? 0 : C.sections - 1, a: 0 };
      if ((h.fwT -= dt) <= 0) { h.fwT = 0.35; this.bowlLaunch(h); }
      if (vol > 0 && Math.random() < dt * 0.8) G.audio?.noise?.(0.9, { vol: 0.04 * vol, freq: 1500 });
    } else if (dist < 1600 && (h.waveT -= dt) <= 0) {
      h.waveT = C.waveEvery;
      if (!h.wave) h.wave = { o: Math.random() < 0.5 ? 0 : C.sections - 1, a: 0 };
      if (gl && !h.beaten) this.bowlLaunch(h); // and one firework, so it reads from the fight
    }
    // Fireworks: up from a mortar on a sparkling trail, then a big round burst.
    for (let i = h.fw.length - 1; i >= 0; i--) {
      const f = h.fw[i];
      const was = f.t;
      f.t += dt;
      if (f.t < 0) continue;
      if (was < 0 && vol > 0) G.audio?.tone?.(320, 0.7, { type: 'sine', vol: 0.02 * vol, slide: 700 });
      const u = Math.min(1, f.t / f.T), yy = 4 + (f.y1 - 4) * (1 - (1 - u) ** 2);
      if (dist < 2200 && (f.trail -= dt) <= 0) { f.trail = 0.07; G.fx.emit(this.archWorld(h, f.x, yy, f.z, _pos), 2, BOWL_TRAIL); }
      if (u >= 1) {
        if (dist < 2200) G.fx.emit(this.archWorld(h, f.x, f.y1, f.z, _pos), 90, { colors: f.c, speed: 40, life: 1.8, size: 5, gravity: -12, drag: 1.4, uniform: true });
        if (vol > 0) { G.audio?.noise?.(0.4, { vol: 0.06 * vol, freq: 900 }); G.audio?.tone?.(90, 0.3, { type: 'sine', vol: 0.04 * vol }); }
        h.fw.splice(i, 1);
      }
    }
    if (!h.seen && dist < C.tip) {
      h.seen = true;
      if (!this.bowlTip) { this.bowlTip = true; G.ui.notify(h.beaten || !gl ? 'The Grumble Bowl! Buzz the crowd, and fly under the scoreboard.' : 'The Grumble Bowl! The crowd came to watch you take on Grumbleglobe. Buzz the stands, and fly under the scoreboard.', 'info', 4, 1); }
    }
    const near = !p.dead && dist < C.collide;
    if (near) {
      const L = this.archLocal(h, _local), r = 2.5 * (p.sizeScale || 1), cs = Math.cos(h.yaw), sn = Math.sin(h.yaw);
      let hit = false, allUp = true;
      this.bowlSolid(h, L, r, (mx, my, mz) => { p.pos.x += mx * cs + mz * sn; p.pos.z += -mx * sn + mz * cs; p.pos.y += my; this.archLocal(h, L); hit = true; if (mx || mz || my <= 0) allUp = false; });
      const soft = hit && allUp && !!p.canLandOn?.(p.pos.y, dt); // a gentle, level touch on its top: no knock
      // Low over the crowd: they cheer and start a wave from where you are, +20 the first time.
      const [r0, tiers, dep, rise, half] = C.stand, d = Math.hypot(L.x, L.z), ang = Math.atan2(Math.abs(L.x), L.z), A0 = half * Math.PI / 180;
      if (!hit && h.buzzCd <= 0 && ang > A0 && d > r0 && d < r0 + tiers * dep) {
        const k = Math.min(tiers - 1, Math.floor((d - r0) / dep)), over = L.y - ((k + 1) * rise + 2.2);
        if (over > r && over < 30) {
          h.buzzCd = C.buzzCd; h.buzzes++;
          const phi = Math.atan2(L.x, L.z) + (L.x < 0 ? Math.PI * 2 : 0); // (the sections run from +x round the back to -x)
          this.bowlCheer(h, 1, Math.max(0, Math.min(C.sections - 1, Math.floor((phi - A0) / ((Math.PI - A0) * 2 / C.sections)))), 1);
          if (!h.crowdGot) { h.crowdGot = true; G.score += C.crowdScore; G.fx.popText(p.pos.clone().setY(p.pos.y + 6), `+${C.crowdScore} Crowd goes wild!`); }
          else G.fx.popText(p.pos.clone().setY(p.pos.y + 6), 'Wooo!');
        }
      }
      // Under the scoreboard, between its legs: a fanfare every time, +30 the first.
      const [bz, lx, by0] = C.board, w = L.z - bz;
      if (!hit && h.prevB !== null && (w > 0) !== (h.prevB > 0) && Math.abs(w - h.prevB) < 30 && Math.abs(L.x) < lx - 1.5 - r && L.y > 1 + r && L.y < by0 - 1.4 - r) {
        h.unders++; h.fanfareT = 2.5;
        G.audio?.sparkle?.();
        for (let k = 0; k < 4; k++) G.audio?.tone?.(BOWL_FANFARE[k], k === 3 ? 0.9 : 0.25, { type: 'triangle', vol: 0.035, delay: k * 0.13 });
        G.fx.emit(p.pos, 40, { colors: BOWL_POPS[h.unders % BOWL_POPS.length], speed: 16, life: 1.3, size: 2, gravity: -4, drag: 0.6 });
        this.bowlCheer(h, 2, C.sections >> 1, 0);
        if (!h.boardGot) { h.boardGot = true; G.score += C.boardScore; G.fx.popText(p.pos.clone().setY(p.pos.y + 6), `+${C.boardScore} Under the scoreboard!`); }
        else G.fx.popText(p.pos.clone().setY(p.pos.y + 6), 'Ta-da!');
      }
      h.prevB = w;
      if (soft && !this.bowlLandTip) { this.bowlLandTip = true; G.ui.notify('The Grumble Bowl: the crowd loves a visitor. Wave on your way out!', 'info', 4, 1); }
      if (hit && !soft && h.bumpT <= 0) {
        h.bumpT = C.bumpEvery; h.knocks++;
        if (gl) { const n = Math.min(C.dmg * 1.5, p.health - 1); if (n > 0) p.damage(n, true); } // (mid-fight it never takes your last hull)
        else p.damage(C.dmg);
        G.audio?.tone?.(150, 0.22, { type: 'triangle', vol: 0.07, slide: -60 });
        G.audio?.tone?.(75, 0.3, { type: 'sine', vol: 0.05 });
        G.fx.emit(p.pos, 14, { colors: ['#f4f2fa', '#c9bfd6', '#ffd23a'], speed: 10, life: 0.7, size: 1.6, drag: 0.8 });
      }
    } else h.prevB = null;
    // Rocks (the planet's rubble) bounce off it, with a puff of dust.
    const rocks = G.zones?.asteroids?.list;
    if (rocks && dist < 1200) {
      const cs = Math.cos(h.yaw), sn = Math.sin(h.yaw);
      for (const a of rocks) {
        const dx = a.pos.x - h.pos.x, dz = a.pos.z - h.pos.z;
        _q.set(dx * cs - dz * sn, a.pos.y - h.pos.y, dx * sn + dz * cs);
        if (Math.hypot(_q.x, _q.z) > 140 + a.size || _q.y > 130 + a.size || _q.y < -140 - a.size) continue;
        let nx = 0, ny = 0, nz = 0;
        this.bowlSolid(h, _q, a.size * 0.9, (mx, my, mz) => { _q.x += mx; _q.y += my; _q.z += mz; nx += mx; ny += my; nz += mz; });
        if (!nx && !ny && !nz) continue;
        const wx = nx * cs + nz * sn, wz = -nx * sn + nz * cs, nl = Math.hypot(wx, ny, wz) || 1, ux = wx / nl, uy = ny / nl, uz = wz / nl;
        a.pos.x += wx; a.pos.y += ny; a.pos.z += wz;
        const vn = a.vel.x * ux + a.vel.y * uy + a.vel.z * uz;
        if (vn < 0) {
          a.vel.x -= 2 * vn * ux; a.vel.y -= 2 * vn * uy; a.vel.z -= 2 * vn * uz;
          if (dist < 900) G.fx.emit(a.pos, 6, BOWL_DUSTPUFF);
        }
      }
    }
    if (dist < C.drop) this.poseBowl(dt, dist);
  }

  // ---- Planet Pebble: the Pebble Carousel ----------------------------------------------------------------------------
  get carouselInfo() { return this.carousel; }

  dropCarousel() {
    const h = this.carousel;
    if (!h) return;
    this.G.scene.remove(h.group);
    for (const geo of new Set(h.geos)) geo.dispose();
    for (const m of h.mats) m.dispose(); // its bulbs' and lamps' own
    for (const [im, i, m] of h.hidden) if (im.parent?.parent) { im.setMatrixAt(i, m); im.instanceMatrix.needsUpdate = true; } // the props come back (those still about)
    if (h.pad != null) this.G.terrain.unflatten(h.pad); // its terrace goes back to hillside
    this.carousel = null;
  }

  // Ground under it, from its middle (lx, lz in its own frame).
  carGround(x, z, yaw, lx, lz) {
    const cs = Math.cos(yaw), sn = Math.sin(yaw);
    return this.G.terrain.surfaceHeight(x + lx * cs + lz * sn, z - lx * sn + lz * cs);
  }

  // Dry, gently rolling meadow out ahead, its rim not rising over the plinth.
  placeCarousel() {
    const G = this.G, p = G.player, C = CAROUSEL, f = p.forward.clone().setY(0), sea = G.world.seaLevel;
    if (f.lengthSq() < 1e-6) f.set(0, 0, -1);
    f.normalize();
    let best = null;
    for (let tries = 0; tries < 30; tries++) {
      const d = rand(C.near, C.far), s = rand(-C.side, C.side) * d, x = p.pos.x + f.x * d - f.z * s, z = p.pos.z + f.z * d + f.x * s;
      if (!Number.isFinite(x) || !Number.isFinite(z)) return null;
      const yaw = Math.atan2(p.pos.x - x, p.pos.z - z); // its +z toward you
      let hi = -Infinity, lo = Infinity, ok = true;
      for (const R of [0, 20, 40, C.plinth[0]]) for (let k = 0; k < (R ? 12 : 1); k++) {
        const a = k * Math.PI / 6, g = this.carGround(x, z, yaw, Math.sin(a) * R, Math.cos(a) * R);
        hi = Math.max(hi, g); lo = Math.min(lo, g);
      }
      if (!Number.isFinite(hi) || lo < sea + 2) continue;
      const cand = hi - lo < (best?.rough ?? C.level) ? this.levelSite(x, z, yaw, hi, lo, C.lamps[0] + 4, sea) : null;
      if (cand && cand.rough < (best?.rough ?? C.level)) best = cand;
      if (hi - lo > C.slope) continue;
      // The lamps and the ring post stand on the meadow round it: not under water, not up over the plinth, not down a dip.
      for (const R of [C.lamps[0], C.lamps[0] + 4]) for (let k = 0; k < 16 && ok; k++) {
        const a = k * Math.PI / 8, g = this.carGround(x, z, yaw, Math.sin(a) * R, Math.cos(a) * R);
        if (g < sea + 1 || g > hi + 2 || g < hi - C.base + 2) ok = false;
      }
      if (ok) { this.carMiss = 0; return this.buildCarousel(x, hi, z, yaw); }
    }
    // Rolling hills nearly everywhere (in most worlds a meadow this flat and this wide is rare): after a while with
    // none, the gentlest dry spot seen is levelled into a terrace for it, out to past its lamps.
    if (++this.carMiss >= C.miss && best) {
      this.carMiss = 0;
      const pad = this.G.terrain.flattenNow(best.x, best.z, best.yaw, C.lamps[0] + 12, C.lamps[0] + 12, best.y, C.blend); // (first: its lamps stand on the new ground)
      const h = this.buildCarousel(best.x, best.y, best.z, best.yaw);
      if (h) h.pad = pad; else this.G.terrain.unflatten(pad);
      return h;
    }
    return null;
  }

  // A candidate to level for a set piece at (x, z): dry out to `R` (its lamps) and gentle enough, else null.
  levelSite(x, z, yaw, hi, lo, R, sea) {
    // Out to the terrace's corners too: a steep hillside there would leave a tall cut wall.
    for (const r of [R, R + 12, (R + 8) * Math.SQRT2]) for (let k = 0; k < 16; k++) {
      const a = k * Math.PI / 8, g = this.carGround(x, z, yaw, Math.sin(a) * r, Math.cos(a) * r);
      if (g < sea + 1) return null;
      hi = Math.max(hi, g); lo = Math.min(lo, g);
    }
    return { x, z, yaw, y: (hi + lo) / 2, rough: hi - lo };
  }

  buildCarousel(x, y, z, yaw) {
    const G = this.G, C = CAROUSEL, lam = (o = {}) => new THREE.MeshLambertMaterial({ color: '#ffffff', flatShading: true, vertexColors: true, ...o });
    const M = (this.carMats ||= { paint: lam(), cloth: lam({ side: THREE.DoubleSide }) });
    const basic = (c) => new THREE.MeshBasicMaterial({ color: c });
    const bulbA = basic('#fff3b0'), bulbB = basic('#ff9ad0'), lampMat = basic('#ffe9a0'), ringMat = new THREE.MeshLambertMaterial({ color: CAR_GOLD, emissive: '#6a4a00' });
    const g = new THREE.Group(), geos = [], mats = [bulbA, bulbB, lampMat, ringMat];
    g.position.set(x, y, z);
    g.rotation.y = yaw;
    const part = (list, geo, color, m) => {
      const q = geo.index ? geo.toNonIndexed() : geo;
      if (q !== geo) geo.dispose();
      if (q.attributes.uv) q.deleteAttribute('uv');
      if (q.attributes.normal) q.deleteAttribute('normal');
      if (m) q.applyMatrix4(m);
      _col.set(color);
      const n = q.attributes.position.count, c = new Float32Array(n * 3);
      for (let i = 0; i < n; i++) { c[i * 3] = _col.r; c[i * 3 + 1] = _col.g; c[i * 3 + 2] = _col.b; }
      q.setAttribute('color', new THREE.BufferAttribute(c, 3));
      list.push(q);
      return q;
    };
    const mat = (px, py, pz, ry = 0, rx = 0, rz = 0, sx = 1, sy = 1, sz = 1) => { _eu.set(rx, ry, rz); return _m4.makeRotationFromEuler(_eu).scale(_s3.set(sx, sy, sz)).setPosition(px, py, pz); };
    const merge = (list) => {
      if (!list.length) return null;
      const geo = mergeGeometries(list);
      for (const q of list) q.dispose();
      list.length = 0;
      if (!geo) return null;
      geo.computeVertexNormals();
      geos.push(geo);
      return geo;
    };
    const merged = (list, material, parent) => { const geo = merge(list); if (!geo) return null; const m = new THREE.Mesh(geo, material); parent.add(m); return m; };
    const ball = (L, r, color, px, py, pz, sx = 1, sy = 1, sz = 1, seg = 10) => part(L, new THREE.SphereGeometry(r, seg, Math.max(4, seg * 0.7 | 0)), color, mat(px, py, pz, 0, 0, 0, sx, sy, sz));
    const cyl = (L, r0, r1, len, color, px, py, pz, ry = 0, rx = 0, rz = 0, seg = 10) => part(L, new THREE.CylinderGeometry(r0, r1, len, seg), color, mat(px, py, pz, ry, rx, rz));
    const box = (L, w, hh, d, color, px, py, pz, ry = 0, rx = 0, rz = 0) => part(L, new THREE.BoxGeometry(w, hh, d), color, mat(px, py, pz, ry, rx, rz));
    const eyes = (L, ex, ey, ez, r) => { for (const s of [-1, 1]) { ball(L, r, '#ffffff', s * ex, ey, ez, 1, 1, 1, 8); ball(L, r * 0.5, CAR_DARK, s * ex * 1.04, ey + r * 0.1, ez + r * 0.75, 1, 1, 1, 6); } };
    const saddle = (L, py, pz, color) => { cyl(L, 1.5, 1.5, 0.5, color, 0, py, pz); box(L, 3.6, 0.2, 2.8, CAR_GOLD, 0, py - 0.25, pz); };
    // ----- the riders, each built once, facing +z, the pole through its middle -----
    const R = [];
    { const L = []; // a flying pig
      ball(L, 1, '#ffb3c8', 0, 0, 0, 2.6, 2.3, 3.6, 12); ball(L, 1, '#ffb3c8', 0, 1, 3.6, 2.1, 2, 2.1, 12);
      cyl(L, 0.9, 1, 0.9, '#f08aa8', 0, 0.6, 5.7, 0, Math.PI / 2, 0, 12);
      for (const s of [-1, 1]) {
        ball(L, 0.18, CAR_DARK, s * 0.35, 0.65, 6.17, 1, 1, 1, 6);
        part(L, new THREE.ConeGeometry(0.7, 1.4, 6), '#f08aa8', mat(s * 1.2, 2.8, 3.3, 0, 0, -s * 0.5));
        cyl(L, 0.55, 0.5, 2.6, '#ffb3c8', s * 1.2, -2.2, 2.3, 0, -0.7, 0, 8); ball(L, 0.6, '#8a5a6a', s * 1.2, -3.2, 3.2, 1, 1, 1, 6);
        cyl(L, 0.55, 0.5, 2.6, '#ffb3c8', s * 1.2, -2.2, -2.3, 0, 0.7, 0, 8); ball(L, 0.6, '#8a5a6a', s * 1.2, -3.2, -3.2, 1, 1, 1, 6);
        ball(L, 1, '#e8e4ff', s * 2.9, 1.5, 0.2, 0.25, 1.1, 2.4, 8); ball(L, 1, '#d6d0ff', s * 3.3, 2.3, -0.4, 0.2, 0.8, 1.8, 8); // feathery wings
      }
      eyes(L, 0.9, 1.6, 5.1, 0.42);
      part(L, new THREE.TorusGeometry(0.5, 0.16, 4, 10), '#f08aa8', mat(0, 0.6, -3.7));
      saddle(L, 2.35, -0.2, CAR_RED);
      R.push(merge(L)); }
    { const L = []; // a duck
      ball(L, 1, '#ffd83a', 0, 0, 0, 2.6, 2.2, 3.8, 12);
      part(L, new THREE.ConeGeometry(1.2, 2.4, 8), '#ffd83a', mat(0, 1.3, -3.9, 0, -2.3));
      cyl(L, 1.1, 1.3, 2.6, '#ffd83a', 0, 2.1, 2.6, 0, 0.3, 0, 10); ball(L, 1.8, '#ffd83a', 0, 3.6, 3.2, 1, 1, 1, 12);
      box(L, 1.6, 0.5, 2, '#ff9a3a', 0, 3.3, 5); box(L, 1.4, 0.35, 1.6, '#ff8a2a', 0, 2.95, 4.8);
      eyes(L, 1.05, 4.1, 4.2, 0.4);
      for (const s of [-1, 1]) { ball(L, 1, '#fff2b0', s * 2.5, 0.4, -0.2, 0.5, 1.4, 2.6, 8); box(L, 1.2, 0.25, 1.6, '#ff9a3a', s * 1, -2.4, 1); }
      saddle(L, 2.2, -0.8, CAR_TEAL);
      R.push(merge(L)); }
    { const L = []; // a snail, its saddle on its shell
      part(L, new THREE.CapsuleGeometry(1.4, 6, 4, 10), '#9ad86a', mat(0, -1.6, 0.5, 0, Math.PI / 2));
      ball(L, 1.7, '#9ad86a', 0, -0.6, 4, 1, 1, 1, 10);
      for (const s of [-1, 1]) { cyl(L, 0.25, 0.25, 2.4, '#8ac85a', s * 0.6, 1.4, 4.4, 0, 0, -s * 0.25, 6); }
      eyes(L, 0.9, 2.6, 4.5, 0.6);
      part(L, new THREE.TorusGeometry(0.6, 0.12, 4, 10, Math.PI), CAR_DARK, mat(0, -0.75, 5.6, 0, 0, Math.PI));
      ball(L, 2.8, '#ff9a3a', 0, 1.2, -1.2, 0.9, 1, 1, 12);
      for (const s of [-1, 1]) { part(L, new THREE.TorusGeometry(1.8, 0.3, 6, 18), '#ffd23a', mat(s * 2.15, 1.2, -1.2, Math.PI / 2)); part(L, new THREE.TorusGeometry(0.9, 0.3, 6, 12), '#ffd23a', mat(s * 2.45, 1.2, -1.2, Math.PI / 2)); }
      saddle(L, 4.1, -1.2, '#9a7aff');
      R.push(merge(L)); }
    { const L = []; // a frog
      ball(L, 1, '#5acc6a', 0, -0.4, 0, 2.8, 2, 3.2, 12); ball(L, 1, '#c8f08a', 0, -0.9, 1.4, 2.2, 1.6, 2.4, 10);
      ball(L, 1, '#5acc6a', 0, 0.8, 2.8, 2.4, 1.7, 2.2, 12);
      for (const s of [-1, 1]) {
        ball(L, 1, '#5acc6a', s * 1.3, 2.4, 3.4, 1, 1, 1, 10); ball(L, 0.45, '#ff9ad0', s * 1.7, 0.6, 4.2, 1, 1, 1, 6);
        ball(L, 1, '#4ab85a', s * 2.4, -1.6, -1.6, 1.2, 0.9, 2.2, 8); box(L, 1.6, 0.25, 1.4, '#4ab85a', s * 2.6, -2.5, -0.2);
        cyl(L, 0.45, 0.4, 2, '#5acc6a', s * 1.6, -2, 2.6, 0, 0, 0, 8); box(L, 1.3, 0.25, 1.2, '#4ab85a', s * 1.7, -2.95, 3.2);
      }
      eyes(L, 1.35, 2.55, 3.95, 0.75);
      part(L, new THREE.TorusGeometry(1.4, 0.15, 4, 14, Math.PI), CAR_DARK, mat(0, 0.35, 4.75, 0, 0, Math.PI));
      saddle(L, 1.7, -0.4, CAR_PINK);
      R.push(merge(L)); }
    // ----- the stone plinth, its step and a ring of flowers -----
    const S = [], top = new THREE.Group();
    g.add(top);
    const [pR, pY, sR, sY] = C.plinth;
    part(S, new THREE.CylinderGeometry(pR, pR + 1, C.base + pY, 48), CAR_STONE[0], mat(0, (pY - C.base) / 2, 0));
    part(S, new THREE.CylinderGeometry(pR + 0.4, pR + 0.4, 0.6, 48), CAR_STONE[2], mat(0, pY - 0.3, 0));
    part(S, new THREE.CylinderGeometry(sR, sR, sY - pY, 48), CAR_CREAM, mat(0, (pY + sY) / 2, 0));
    for (let k = 0; k < 48; k++) { // a ring of flower clumps on the plinth's lower step
      const a = (k + 0.5) * Math.PI / 24, fr = (sR + pR) / 2, fx = Math.sin(a) * fr, fz = Math.cos(a) * fr;
      ball(S, 0.9, '#4aa84a', fx, pY + 0.4, fz, 1.2, 0.6, 1.2, 6);
      for (let j = 0; j < 3; j++) ball(S, 0.38, ['#ff7fb8', '#ffd23a', '#9a7aff', '#ff9a3a', '#ffffff'][(k + j) % 5], fx + Math.cos(a + j * 2.1) * 0.6, pY + 0.95, fz - Math.sin(a + j * 2.1) * 0.6, 1, 1, 1, 5);
    }
    // ----- round it on the meadow: lamp posts, and the brass ring's post -----
    const ground = (lx, lz) => this.carGround(x, z, yaw, lx, lz) - y;
    const LMP = [], lampList = [];
    for (let k = 0; k < C.lamps[1]; k++) {
      const a = (k + 0.5) * Math.PI * 2 / C.lamps[1], lr = C.lamps[0], lx = Math.sin(a) * lr, lz = Math.cos(a) * lr, gy = ground(lx, lz);
      cyl(S, 0.45, 0.6, 11.5, '#3a4a6a', lx, gy + 5.5, lz, 0, 0, 0, 8);
      cyl(S, 1.1, 1.3, 0.8, '#3a4a6a', lx, gy + 0.2, lz, 0, 0, 0, 8);
      part(S, new THREE.ConeGeometry(1.6, 1.4, 8), CAR_GOLD, mat(lx, gy + 13.4, lz));
      ball(LMP, 1.3, '#ffffff', lx, gy + 12, lz, 1, 1, 1, 10);
      lampList.push([lx, gy, lz]);
    }
    merged(LMP, lampMat, top);
    const [ra, ringR, ringY, ringRad, ringT, , postOff] = C.ring, rcx = Math.sin(ra) * ringR, rcz = Math.cos(ra) * ringR;
    const rpx = rcx + postOff, rpz = rcz, rgy = ground(rpx, rpz), armY = ringY + ringRad + 0.6; // the post stands beside it, its arm over it
    for (let k = 0; k < 8; k++) { const y0 = rgy + k * (armY + 2.5 - rgy) / 8, y1 = rgy + (k + 1) * (armY + 2.5 - rgy) / 8; cyl(S, 1.1, 1.1, y1 - y0, k % 2 ? CAR_GOLD : CAR_RED, rpx, (y0 + y1) / 2, rpz, 0, 0, 0, 10); }
    cyl(S, 2, 2.4, 1.2, CAR_RED, rpx, rgy + 0.6, rpz, 0, 0, 0, 10);
    part(S, new THREE.OctahedronGeometry(1.8), CAR_GOLD, mat(rpx, armY + 4.4, rpz, 0, 0, 0, 1, 1.2, 0.4));
    const arm = Math.hypot(rpx - rcx, rpz - rcz);
    cyl(S, 0.5, 0.5, arm, CAR_GOLD, (rpx + rcx) / 2, armY, (rpz + rcz) / 2, 0, 0, Math.PI / 2, 8);
    box(S, 2.4, 1.8, 2.4, CAR_RED, rcx, armY, rcz);
    merged(S, M.paint, top);
    const clip = new THREE.Group(), ring = new THREE.Mesh(new THREE.TorusGeometry(ringRad, ringT, 8, 32), ringMat); // (its hole along z: toward you as you come)
    geos.push(ring.geometry);
    clip.position.set(rcx, armY - 0.9, rcz);
    ring.position.set(0, ringY - armY + 0.9, 0);
    clip.add(ring);
    top.add(clip);
    // ----- the turning part: deck, column, organ, poles, riders, canopy and crown -----
    const spin = new THREE.Group(), D = [], CL = [];
    top.add(spin);
    const [dR, dY] = C.deck, ceil = C.ceil, [rimR, rimY] = C.rim;
    part(D, new THREE.CylinderGeometry(dR, dR, dY - sY, 48), '#c89a6a', mat(0, (sY + dY) / 2, 0));
    for (let k = 0; k < 24; k++) { const a = k * Math.PI / 12; box(D, 0.25, 0.1, dR - 15, '#a87a4a', Math.sin(a) * (dR + 15) / 2, dY + 0.03, Math.cos(a) * (dR + 15) / 2, a); } // its boards
    part(D, new THREE.CylinderGeometry(dR + 0.2, dR + 0.2, 0.5, 48), CAR_GOLD, mat(0, dY - 0.1, 0));
    // The column: painted panels and little mirrors, gold bands, up to the canopy.
    part(D, new THREE.CylinderGeometry(12, 12, ceil + 2 - dY, 24), '#7a5aa8', mat(0, (ceil + 2 + dY) / 2, 0));
    for (let k = 0; k < 12; k++) {
      const a = (k + 0.5) * Math.PI / 6;
      box(D, 5.4, 14, 0.4, k % 2 ? CAR_PINK : CAR_TEAL, Math.sin(a) * 12.1, 19, Math.cos(a) * 12.1, a);
      part(D, new THREE.OctahedronGeometry(1.6), '#bfefff', mat(Math.sin(a) * 12.4, 28.5, Math.cos(a) * 12.4, a, 0, 0, 1, 1.3, 0.25));
    }
    for (const by of [dY + 2, 25, ceil + 1]) part(D, new THREE.TorusGeometry(12.3, 0.5, 6, 32), CAR_GOLD, mat(0, by, 0, 0, Math.PI / 2));
    // The organ, on the column's front: a painted case and nine gold pipes.
    box(D, 12, 5, 2, '#5a3a7a', 0, dY + 2.5, 12.6);
    const pipes = [];
    for (let k = 0; k < 9; k++) {
      const px = (k - 4) * 1.3, ph = 6 + 7 * (1 - Math.abs(k - 4) / 4), pz = 13.2 - 0.15 * Math.abs(k - 4);
      cyl(D, 0.55, 0.55, ph, CAR_GOLD, px, dY + 5 + ph / 2, pz, 0, 0, 0, 8);
      box(D, 0.6, 0.5, 0.2, CAR_DARK, px, dY + 6, pz + 0.5);
      pipes.push([px, dY + 5 + ph, pz]);
    }
    // The poles: candy-striped, brass-capped.
    const riders = [];
    let ri = 0;
    for (const [rr, n, sc] of C.rings) {
      for (let k = 0; k < n; k++) {
        const a = (k + (rr < 40 ? 0.5 : 0)) * Math.PI * 2 / n, px = Math.sin(a) * rr, pz = Math.cos(a) * rr;
        const segs = 13;
        const sl = (ceil + 2 - dY) / segs; // up to the ceiling
        for (let j = 0; j < segs; j++) cyl(D, 0.7, 0.7, sl, j % 2 ? CAR_GOLD : CAR_RED, px, dY + (j + 0.5) * sl, pz, 0, 0, 0, 6);
        cyl(D, 1.2, 1.4, 1, CAR_GOLD, px, dY + 0.5, pz, 0, 0, 0, 8);
        ball(D, 1.1, CAR_GOLD, px, ceil + 1.4, pz, 1, 1, 1, 8);
        const m = new THREE.Mesh(R[ri % 4], M.paint);
        m.scale.setScalar(sc);
        m.rotation.order = 'YXZ';
        m.rotation.y = a + Math.PI / 2; // facing the way it goes round
        m.position.set(px, 0, pz);
        spin.add(m);
        riders.push({ m, a, R: rr, s: sc, ph: (ri % 2) * Math.PI + ghash(ri, 3, 7) * 0.6, y: C.ride[0] });
        ri++;
      }
    }
    // The canopy: a striped cone over a sunburst ceiling, a scalloped valance with bulbs, pennants round its rim.
    const peak = C.peak, segs = 24;
    for (let k = 0; k < segs; k++) {
      const t0 = k * Math.PI * 2 / segs, tl = Math.PI * 2 / segs;
      part(CL, new THREE.ConeGeometry(rimR, peak - rimY, 2, 1, true, t0, tl), k % 2 ? CAR_CREAM : CAR_PINK, mat(0, (peak + rimY) / 2, 0));
      part(CL, new THREE.CircleGeometry(rimR, 2, t0, tl), k % 2 ? '#ffe2a0' : '#ffb0d0', mat(0, ceil + 2, 0, 0, Math.PI / 2));
      part(CL, new THREE.CylinderGeometry(rimR, rimR, rimY - ceil - 2, 2, 1, true, t0, tl), k % 2 ? CAR_TEAL : CAR_GOLD, mat(0, (rimY + ceil + 2) / 2, 0));
    }
    for (let k = 0; k < 48; k++) { // the scallops under the valance
      const a = (k + 0.5) * Math.PI / 24;
      part(CL, new THREE.CircleGeometry(1.6, 8, Math.PI, Math.PI), k % 2 ? CAR_PINK : CAR_TEAL, mat(Math.sin(a) * (rimR + 0.05), ceil + 2, Math.cos(a) * (rimR + 0.05), a, 0, 0, 1, 1.25, 1));
    }
    merged(CL, M.cloth, spin);
    const BA = [], BB = [];
    for (let k = 0; k < 48; k++) { const a = k * Math.PI / 24; ball(k % 2 ? BB : BA, 0.55, '#ffffff', Math.sin(a) * (rimR + 0.4), (rimY + ceil + 2) / 2, Math.cos(a) * (rimR + 0.4), 1, 1, 1, 6); }
    merged(BA, bulbA, spin); merged(BB, bulbB, spin);
    for (let k = 0; k < 24; k++) { // pennants on the canopy's rim
      const a = (k + 0.25) * Math.PI / 12, pr = rimR - 1.2, py = rimY + (peak - rimY) * (1 - pr / rimR), px = Math.sin(a) * pr, pz = Math.cos(a) * pr;
      cyl(D, 0.12, 0.12, 4, '#dfe6ee', px, py + 2, pz, 0, 0, 0, 4);
      part(D, new THREE.CylinderGeometry(1.3, 1.3, 0.1, 3), ['#ff7fb8', '#ffd23a', '#3cc8c8', '#9a7aff'][k % 4], mat(px, py + 3.4, pz, a + Math.PI / 2, Math.PI / 2, 0, 1, 1, 1));
    }
    // The crown on top, with its gold points.
    const [cR, cY0, cY1] = C.crown;
    part(D, new THREE.CylinderGeometry(cR, cR, cY1 - cY0, 16), '#7a5aa8', mat(0, (cY0 + cY1) / 2, 0));
    part(D, new THREE.TorusGeometry(cR + 0.2, 0.45, 6, 20), CAR_GOLD, mat(0, cY1, 0, 0, Math.PI / 2));
    for (let k = 0; k < 8; k++) { const a = k * Math.PI / 4; part(D, new THREE.ConeGeometry(0.8, 2.4, 5), CAR_GOLD, mat(Math.sin(a) * cR, cY1 + 1.4, Math.cos(a) * cR)); }
    cyl(D, 0.6, 0.8, C.globe[1] - C.globe[0] - cY1, CAR_GOLD, 0, (cY1 + C.globe[1] - C.globe[0]) / 2, 0, 0, 0, 0, 8);
    merged(D, M.paint, spin);
    // The little planet on top, turning the other way, with its own tiny flag.
    const globe = new THREE.Group(), GL = [];
    globe.position.set(0, C.globe[1], 0);
    spin.add(globe);
    const gr = C.globe[0];
    ball(GL, gr, '#4f9ee8', 0, 0, 0, 1, 1, 1, 16);
    for (let k = 0; k < 9; k++) { const a = k * 2.4, b = (ghash(k, 1, 2) - 0.5) * 2.2; ball(GL, 1, '#5aaa3a', Math.cos(b) * Math.sin(a) * gr * 0.82, Math.sin(b) * gr * 0.82, Math.cos(b) * Math.cos(a) * gr * 0.82, 1.9, 1.3, 1.9, 8); }
    cyl(GL, 0.15, 0.15, 5, '#dfe6ee', 0, gr + 2.5, 0, 0, 0, 0, 4);
    box(GL, 0.1, 1.6, 2.6, CAR_RED, 0, gr + 4.2, 1.3);
    merged(GL, M.paint, globe);
    G.scene.add(g);
    return (this.carousel = {
      group: g, geos, mats, pos: g.position, yaw, spin, globe, ring, clip, riders, pipes, lampList, bulbA, bulbB,
      ringPost: [rpx, rgy, rpz, armY], ringC: [rcx, ringY, rcz], ra,
      t: 0, ang: 0, hidden: [], seenProps: new WeakSet(), hideT: 0, noteT: 0.5, note: 0, notes: 0,
      ringOn: true, ringT: 0, ringGrow: 1, rings: 0, ringGot: false, prevW: null,
      inside: null, unders: 0, underGot: false, tootT: 0, bumpT: 0, knocks: 0, boings: 0, boingT: 0, seen: false,
    });
  }

  // Trees, houses and the like standing where it stands are cleared (and come back when it goes).
  carHideProps(h, hide = CAROUSEL.hide) {
    const T = this.G.terrain, ox = h.pos.x, oz = h.pos.z;
    if (!T?.chunks) return;
    if (h.hidden.some(([im]) => !im.parent?.parent)) h.hidden = h.hidden.filter(([im]) => im.parent?.parent); // (chunks rebuilt since: theirs are gone)
    for (const c of T.chunks.values()) {
      const kids = c.props?.children;
      if (!kids) continue;
      for (const im of kids) {
        if (!im.isInstancedMesh || h.seenProps.has(im)) continue;
        const bs = im.geometry.boundingSphere || (im.geometry.computeBoundingSphere(), im.geometry.boundingSphere);
        let touched = false;
        for (let i = 0; i < im.count; i++) {
          im.getMatrixAt(i, _m4);
          const e = _m4.elements, px = e[12], py = e[13], pz = e[14], s = Math.hypot(e[0], e[1], e[2]);
          if (s < 1e-6 || py > h.pos.y + 80 || py < h.pos.y - 200) continue; // (already gone, or up in the sky)
          if (Math.hypot(px - ox, pz - oz) - (bs ? bs.radius * s : 0) > hide) continue;
          h.hidden.push([im, i, _m4.clone()]);
          im.setMatrixAt(i, _m4.makeScale(0, 0, 0));
          touched = true;
        }
        if (touched) im.instanceMatrix.needsUpdate = true;
        h.seenProps.add(im);
      }
    }
  }

  // Solid: plinth, deck, column, canopy, crown and globe, poles, riders, lamp posts and the ring's post. L is in its frame.
  carSolid(h, L, r, push) {
    const C = CAROUSEL, dRad = Math.hypot(L.x, L.z);
    if (dRad > C.hide + 6 + r || L.y > C.globe[1] + 12 + r) return;
    const drum = (R, y0, y1) => { // an upright cylinder about its middle
      const d = Math.hypot(L.x, L.z);
      if (d >= R + r || L.y <= y0 - r || L.y >= y1 + r) return;
      const up = y1 + r - L.y, down = L.y - (y0 - r), out = R + r - d;
      if (up <= out && up <= down) push(0, up, 0);
      else if (out <= down && d > 1e-3) push(L.x / d * out, 0, L.z / d * out);
      else if (out <= down) push(out, 0, 0);
      else push(0, -down, 0);
    };
    const seg = (ax, ay, az, bx, by, bz, rad, soft = false) => {
      const ux = bx - ax, uy = by - ay, uz = bz - az, uu = ux * ux + uy * uy + uz * uz;
      const k = uu > 0 ? Math.min(1, Math.max(0, ((L.x - ax) * ux + (L.y - ay) * uy + (L.z - az) * uz) / uu)) : 0;
      const dx = L.x - (ax + ux * k), dy = L.y - (ay + uy * k), dz = L.z - (az + uz * k), d = Math.hypot(dx, dy, dz), R = rad + r;
      if (d < R) { if (d > 1e-3) { const m = (R - d) / d; push(dx * m, dy * m, dz * m, soft); } else push(R, 0, 0, soft); }
    };
    const [pR, pY, sR, sY] = C.plinth, [dR, dY] = C.deck, [rimR, rimY] = C.rim;
    drum(pR, -C.base, pY); drum(sR, pY, sY); drum(dR, sY, dY);
    drum(C.core, dY, C.ceil + 2);
    { // the canopy: from the scallops' bottom up to its cone
      const d = Math.hypot(L.x, L.z), topY = rimY + (C.peak - rimY) * Math.max(0, 1 - d / rimR), bot = d < rimR - 2 ? C.ceil + 2 : C.ceil; // (the scallops hang lower round its edge)
      if (d < rimR + r && L.y > bot - r && L.y < topY + r) {
        const down = L.y - (bot - r), up = topY + r - L.y, out = rimR + r - d;
        if (down <= up && down <= out) push(0, -down, 0, d < rimR - 2); // the ceiling, from under it: a soft boing
        else if (up <= out) push(0, up, 0);
        else if (d > 1e-3) push(L.x / d * out, 0, L.z / d * out);
        else push(out, 0, 0);
      }
    }
    drum(C.crown[0], C.crown[1], C.crown[2]);
    seg(0, C.crown[2], 0, 0, C.globe[1], 0, 0.8);
    seg(0, C.globe[1], 0, 0, C.globe[1], 0, C.globe[0]);
    seg(0, C.globe[1], 0, 0, C.globe[1] + C.globe[0] + 5, 0, 0.6);
    const dd = Math.hypot(L.x, L.z);
    if (dd < dR + r && L.y < C.ceil + 2 + r && L.y > dY - r) { // the poles and their riders, where they are now
      for (const q of h.riders) {
        const th = q.a + h.ang, sn = Math.sin(th), cs = Math.cos(th), px = sn * q.R, pz = cs * q.R;
        if (Math.abs(px - L.x) > 8 + r || Math.abs(pz - L.z) > 8 + r) continue;
        seg(px, dY, pz, px, C.ceil + 2, pz, 0.8, true);
        const hl = 2.2 * q.s, tx = cs * hl, tz = -sn * hl;
        const cy = q.y + 0.8 * q.s;
        seg(px - tx, cy, pz - tz, px + tx, cy, pz + tz, 3.2 * q.s, true);
      }
    }
    if (dd > C.lamps[0] - 6 - r) {
      for (const [lx, gy, lz] of h.lampList) {
        if (Math.abs(lx - L.x) > 4 + r || Math.abs(lz - L.z) > 4 + r) continue;
        seg(lx, gy, lz, lx, gy + 12, lz, 0.6);
        seg(lx, gy + 12, lz, lx, gy + 12, lz, 1.5);
      }
      const [rpx, rgy, rpz, armY] = h.ringPost, [rcx, , rcz] = h.ringC;
      seg(rpx, rgy, rpz, rpx, armY + 6.6, rpz, 1.3);
      seg(rpx, armY, rpz, rcx, armY, rcz, 0.6);
      seg(rcx, armY, rcz, rcx, armY, rcz, 1.6);
    }
  }

  // The moving parts, while you're in sight of it.
  poseCarousel(dt, dist) {
    const h = this.carousel, C = CAROUSEL, t = h.t;
    h.spin.rotation.y = h.ang;
    h.globe.rotation.y = -h.ang * 3;
    if (dist < 1100) for (const q of h.riders) { q.m.position.y = q.y; q.m.rotation.x = 0.12 * Math.cos(t * Math.PI * 2 / C.ride[2] + q.ph); }
    const chase = Math.floor(t * (h.tootT > 0 ? 6 : 2.5)) % 2;
    h.bulbA.color.copy(chase ? CAR_BLINK[0] : CAR_BLINK[1]);
    h.bulbB.color.copy(chase ? CAR_BLINK[3] : CAR_BLINK[2]);
    h.ring.visible = h.ringOn;
    h.ring.scale.setScalar(h.ringOn ? 0.2 + 0.8 * h.ringGrow : 1); // a new one opens out
    h.clip.rotation.x = Math.sin(t * 1.3) * 0.05; // swinging a little on its clip
  }

  updateCarousel(dt) {
    if (!Number.isFinite(dt)) dt = 0;
    const G = this.G, p = G.player, C = CAROUSEL;
    if (this.carousel && Math.hypot(this.carousel.pos.x - p.pos.x, this.carousel.pos.z - p.pos.z) > C.drop) this.dropCarousel();
    if (!p.landed && !p.dead) this.carWait -= dt;
    if (!this.carousel && this.carWait <= 0 && !G.terrain.stale && (this.carT -= dt) <= 0) { this.carT = 0.5; this.placeCarousel(); }
    const h = this.carousel;
    if (!h) return;
    const dist = Math.hypot(h.pos.x - p.pos.x, h.pos.z - p.pos.z), vol = Math.max(0, 1 - dist / C.hear);
    h.t += dt;
    h.ang = (h.ang + C.spin * dt) % (Math.PI * 2);
    const [y0, y1, per] = C.ride;
    for (const q of h.riders) q.y = y0 + (y1 - y0) * (0.5 + 0.5 * Math.sin(h.t * Math.PI * 2 / per + q.ph));
    h.bumpT = Math.max(0, h.bumpT - dt); h.boingT = Math.max(0, h.boingT - dt);
    h.tootT = Math.max(0, h.tootT - dt);
    if ((h.hideT -= dt) <= 0) { h.hideT = 0.5; this.carHideProps(h); }
    if (!h.ringOn && (h.ringT -= dt) <= 0) { h.ringOn = true; h.ringGrow = 0; }
    if (h.ringOn && h.ringGrow < 1) h.ringGrow = Math.min(1, h.ringGrow + dt / 0.6);
    // The waltz, with a puff from an organ pipe on each note.
    if (dist < C.hear && (h.noteT -= dt) <= 0) {
      h.noteT = Math.max(h.noteT + C.tune, 0.05);
      const k = h.note++ % CAR_TUNE.length, f = CAR_TUNE[k];
      if (k % 3 === 0) G.audio?.tone?.(CAR_BASS[(k / 3) % CAR_BASS.length], 0.3, { type: 'sine', vol: 0.035 * vol });
      else G.audio?.tone?.(CAR_BASS[Math.floor(k / 3) % CAR_BASS.length] * 2, 0.16, { type: 'sine', vol: 0.018 * vol });
      if (f) {
        G.audio?.tone?.(f, 0.28, { type: 'triangle', vol: 0.03 * vol });
        h.notes++;
        const pp = h.pipes[(k * 5) % h.pipes.length], th = h.ang, cs = Math.cos(th), sn = Math.sin(th);
        if (dist < 500) G.fx.emit(this.archWorld(h, pp[0] * cs + pp[2] * sn, pp[1] + 0.6, -pp[0] * sn + pp[2] * cs, _pos), 3, CAR_PUFF);
      }
    }
    if (!h.seen && dist < C.tip) {
      h.seen = true;
      if (!this.carouselTip) { this.carouselTip = true; G.ui.notify('The Pebble Carousel! Fly under its canopy between the riders, and through the brass ring.', 'info', 4, 1); }
    }
    if (!p.dead && dist < C.collide) {
      const L = this.archLocal(h, _local), r = 2.5 * (p.sizeScale || 1), cs = Math.cos(h.yaw), sn = Math.sin(h.yaw);
      let hit = false, hard = false, boing = false, allUp = true;
      this.carSolid(h, L, r, (mx, my, mz, rubber) => { p.pos.x += mx * cs + mz * sn; p.pos.z += -mx * sn + mz * cs; p.pos.y += my; this.archLocal(h, L); hit = true; if (rubber) boing = true; else { hard = true; if (mx || mz || my <= 0) allUp = false; } });
      const soft = hit && (!hard || (allUp && !!p.canLandOn?.(p.pos.y, dt))); // a pole, a rider or the ceiling (a boing), or a gentle, level touch on the plinth or deck: no knock
      if (boing && h.boingT <= 0) { // the riders are friendly: a soft bounce off them, no harm
        h.boingT = 0.4; h.boings++;
        G.audio?.tone?.(330, 0.25, { type: 'sine', vol: 0.05, slide: 220 });
        G.fx.emit(p.pos, 8, { colors: ['#ffd6ec', '#fff3b0'], speed: 6, life: 0.5, size: 1.2, drag: 1 });
      }
      // Under the canopy: in one side and out the other (well round from where you came in).
      const d = Math.hypot(L.x, L.z), inside = d < C.deck[0] && L.y > C.deck[1] && L.y < C.ceil;
      const phi = Math.atan2(L.x, L.z);
      if (inside && h.inside === null) h.inside = phi;
      else if (!inside && h.inside !== null) {
        let da = Math.abs(phi - h.inside) % (Math.PI * 2);
        if (da > Math.PI) da = Math.PI * 2 - da;
        if (!hit && d >= C.deck[0] && da > Math.PI / 2) {
          h.unders++; h.tootT = 2;
          for (let k = 0; k < CAR_TOOT.length; k++) G.audio?.tone?.(CAR_TOOT[k], k === CAR_TOOT.length - 1 ? 0.6 : 0.14, { type: 'square', vol: 0.025, delay: k * 0.1 });
          G.fx.emit(p.pos, 36, { colors: ['#ff7fb8', '#ffd23a', '#3cc8c8', '#9a7aff'], speed: 14, life: 1.2, size: 1.8, gravity: -3, drag: 0.6 });
          if (!h.underGot) { h.underGot = true; G.score += C.underScore; G.fx.popText(p.pos.clone().setY(p.pos.y + 6), `+${C.underScore} Merry-go-round!`); }
          else G.fx.popText(p.pos.clone().setY(p.pos.y + 6), 'Wheee!');
        }
        h.inside = null;
      }
      // Through the brass ring, along its hole.
      const [rcx, ringY, rcz] = h.ringC, w = L.z - rcz, off = Math.hypot(L.x - rcx, L.y - ringY); // (its hole along z)
      if (h.prevW !== null && (w > 0) !== (h.prevW > 0) && Math.abs(w - h.prevW) < 30 && off < C.ring[3] - C.ring[4] && h.ringOn) {
        h.ringOn = false; h.ringT = C.ring[5]; h.rings++;
        G.audio?.sparkle?.();
        G.audio?.tone?.(1047, 0.5, { type: 'triangle', vol: 0.04 });
        G.audio?.tone?.(1568, 0.6, { type: 'triangle', vol: 0.03, delay: 0.08 });
        G.fx.emit(p.pos, 30, { colors: [CAR_GOLD, '#fff3b0', '#ffffff'], speed: 12, life: 1, size: 1.6, gravity: -2, drag: 0.7 });
        if (!h.ringGot) { h.ringGot = true; G.score += C.ringScore; G.fx.popText(p.pos.clone().setY(p.pos.y + 6), `+${C.ringScore} Brass ring!`); }
        else G.fx.popText(p.pos.clone().setY(p.pos.y + 6), 'Got it!');
      }
      h.prevW = w;
      if (hit && !soft && h.bumpT <= 0) {
        h.bumpT = C.bumpEvery; h.knocks++;
        p.damage(C.dmg);
        G.audio?.tone?.(150, 0.22, { type: 'triangle', vol: 0.07, slide: -60 });
        G.audio?.tone?.(75, 0.3, { type: 'sine', vol: 0.05 });
        G.fx.emit(p.pos, 14, { colors: ['#ffd6ec', '#ffd23a', '#ffffff'], speed: 10, life: 0.7, size: 1.6, drag: 0.8 });
      }
    } else { h.prevW = null; h.inside = null; }
    if (dist < C.drop) this.poseCarousel(dt, dist);
  }

  // ---- Ringworld: the Spinkeeper -----------------------------------------------------------------------------------
  get spinkeeperInfo() { return this.spinkeeper; }

  dropSpinkeeper() {
    const h = this.spinkeeper;
    if (!h) return;
    this.G.scene.remove(h.group);
    for (const geo of new Set(h.geos)) geo.dispose();
    for (const m of h.mats) m.dispose(); // its bulbs' and lamps' own
    for (const [im, i, m] of h.hidden) if (im.parent?.parent) { im.setMatrixAt(i, m); im.instanceMatrix.needsUpdate = true; } // the props come back (those still about)
    if (h.pad != null) this.G.terrain.unflatten(h.pad); // its terrace goes back to hillside
    this.spinkeeper = null;
  }

  // Dry, gently rolling meadow out ahead, its rim not rising over the pedestal.
  placeSpinkeeper() {
    const G = this.G, p = G.player, C = SPINKEEPER, f = p.forward.clone().setY(0), sea = G.world.seaLevel;
    if (f.lengthSq() < 1e-6) f.set(0, 0, -1);
    f.normalize();
    let best = null;
    for (let tries = 0; tries < 30; tries++) {
      const d = rand(C.near, C.far), s = rand(-C.side, C.side) * d, x = p.pos.x + f.x * d - f.z * s, z = p.pos.z + f.z * d + f.x * s;
      if (!Number.isFinite(x) || !Number.isFinite(z)) return null;
      const yaw = Math.atan2(p.pos.x - x, p.pos.z - z); // its +z toward you
      let hi = -Infinity, lo = Infinity, ok = true;
      for (const R of [0, 8, 16, C.pedestal[0]]) for (let k = 0; k < (R ? 12 : 1); k++) {
        const a = k * Math.PI / 6, g = this.carGround(x, z, yaw, Math.sin(a) * R, Math.cos(a) * R);
        hi = Math.max(hi, g); lo = Math.min(lo, g);
      }
      if (!Number.isFinite(hi) || lo < sea + 2) continue;
      const cand = hi - lo < (best?.rough ?? C.level) ? this.levelSite(x, z, yaw, hi, lo, C.lamps[0] + 3, sea) : null;
      if (cand && cand.rough < (best?.rough ?? C.level)) best = cand;
      if (hi - lo > C.slope) continue;
      // The lamps stand on the meadow round it: not under water, not up over the pedestal, not down a dip.
      for (const R of [C.lamps[0], C.lamps[0] + 3]) for (let k = 0; k < 16 && ok; k++) {
        const a = k * Math.PI / 8, g = this.carGround(x, z, yaw, Math.sin(a) * R, Math.cos(a) * R);
        if (g < sea + 1 || g > hi + 2 || g < hi - C.base + 2) ok = false;
      }
      if (ok) { this.spkMiss = 0; return this.buildSpinkeeper(x, hi, z, yaw); }
    }
    // As for the carousel: no meadow flat enough for a while, and the gentlest dry spot seen is levelled for it.
    if (++this.spkMiss >= C.miss && best) {
      this.spkMiss = 0;
      const pad = this.G.terrain.flattenNow(best.x, best.z, best.yaw, C.lamps[0] + 10, C.lamps[0] + 10, best.y, C.blend); // (first: its lamps stand on the new ground)
      const h = this.buildSpinkeeper(best.x, best.y, best.z, best.yaw);
      if (h) h.pad = pad; else this.G.terrain.unflatten(pad);
      return h;
    }
    return null;
  }

  buildSpinkeeper(x, y, z, yaw) {
    const G = this.G, C = SPINKEEPER, lam = (o = {}) => new THREE.MeshLambertMaterial({ color: '#ffffff', flatShading: true, vertexColors: true, ...o });
    const M = (this.spkMats ||= { paint: lam() });
    const basic = (c) => new THREE.MeshBasicMaterial({ color: c });
    const bulbA = basic('#fff3b0'), bulbB = basic('#9fe8ff'), lampMat = basic('#ffe9a0');
    const g = new THREE.Group(), geos = [], mats = [bulbA, bulbB, lampMat];
    g.position.set(x, y, z);
    g.rotation.y = yaw;
    const part = (list, geo, color, m) => {
      const q = geo.index ? geo.toNonIndexed() : geo;
      if (q !== geo) geo.dispose();
      if (q.attributes.uv) q.deleteAttribute('uv');
      if (q.attributes.normal) q.deleteAttribute('normal');
      if (m) q.applyMatrix4(m);
      _col.set(color);
      const n = q.attributes.position.count, c = new Float32Array(n * 3);
      for (let i = 0; i < n; i++) { c[i * 3] = _col.r; c[i * 3 + 1] = _col.g; c[i * 3 + 2] = _col.b; }
      q.setAttribute('color', new THREE.BufferAttribute(c, 3));
      list.push(q);
      return q;
    };
    const mat = (px, py, pz, ry = 0, rx = 0, rz = 0, sx = 1, sy = 1, sz = 1) => { _eu.set(rx, ry, rz); return _m4.makeRotationFromEuler(_eu).scale(_s3.set(sx, sy, sz)).setPosition(px, py, pz); };
    const merge = (list) => {
      if (!list.length) return null;
      const geo = mergeGeometries(list);
      for (const q of list) q.dispose();
      list.length = 0;
      if (!geo) return null;
      geo.computeVertexNormals();
      geos.push(geo);
      return geo;
    };
    const merged = (list, material, parent) => { const geo = merge(list); if (!geo) return null; const m = new THREE.Mesh(geo, material); parent.add(m); return m; };
    const ball = (L, r, color, px, py, pz, sx = 1, sy = 1, sz = 1, seg = 10) => part(L, new THREE.SphereGeometry(r, seg, Math.max(4, seg * 0.7 | 0)), color, mat(px, py, pz, 0, 0, 0, sx, sy, sz));
    const cyl = (L, r0, r1, len, color, px, py, pz, ry = 0, rx = 0, rz = 0, seg = 10) => part(L, new THREE.CylinderGeometry(r0, r1, len, seg), color, mat(px, py, pz, ry, rx, rz));
    const box = (L, w, hh, d, color, px, py, pz, ry = 0, rx = 0, rz = 0) => part(L, new THREE.BoxGeometry(w, hh, d), color, mat(px, py, pz, ry, rx, rz));
    const [pR, pY, sR, sY] = C.pedestal, [hR, hY] = C.hub, cy = C.centre, [yR, yT] = C.yoke;
    // ----- the stone pedestal: a banded drum, a ring of flowers, a brass-edged step -----
    const S = [];
    part(S, new THREE.CylinderGeometry(pR, pR + 1, C.base + pY, 48), SPK_STONE[0], mat(0, (pY - C.base) / 2, 0));
    for (const by of [pY - 0.3, 0.6]) part(S, new THREE.TorusGeometry(pR + 0.15, 0.45, 6, 48), by > 1 ? SPK_BRASS : SPK_DARK, mat(0, by, 0, 0, Math.PI / 2));
    for (let k = 0; k < 24; k++) { const a = (k + 0.5) * Math.PI / 12; box(S, 0.5, 2.6, 0.3, SPK_STONE[1], Math.sin(a) * (pR + 0.1), pY - 1.9, Math.cos(a) * (pR + 0.1), a); } // stone joints
    for (let k = 0; k < 40; k++) { // flower clumps round the drum's top
      const a = (k + 0.5) * Math.PI / 20, fr = (sR + pR) / 2 + 1, fx = Math.sin(a) * fr, fz = Math.cos(a) * fr;
      ball(S, 1, '#4aa84a', fx, pY + 0.4, fz, 1.3, 0.6, 1.3, 6);
      for (let j = 0; j < 3; j++) ball(S, 0.42, ['#ff7fb8', '#ffd23a', '#9a7aff', '#ff9a3a', '#ffffff'][(k + j) % 5], fx + Math.cos(a + j * 2.1) * 0.7, pY + 1, fz - Math.sin(a + j * 2.1) * 0.7, 1, 1, 1, 5);
    }
    part(S, new THREE.CylinderGeometry(sR, sR + 0.6, sY - pY, 40), SPK_STONE[2], mat(0, (pY + sY) / 2, 0));
    part(S, new THREE.TorusGeometry(sR + 0.35, 0.45, 6, 40), SPK_BRASS, mat(0, sY - 0.15, 0, 0, Math.PI / 2));
    for (let k = 0; k < 8; k++) { const a = k * Math.PI / 4; part(S, new THREE.OctahedronGeometry(0.9), SPK_ENAMEL[k % 3], mat(Math.sin(a) * (sR + 0.5), (pY + sY) / 2, Math.cos(a) * (sR + 0.5), a, 0, 0, 1, 1.2, 0.35)); } // enamel studs
    // ----- brass orrery lamps on the grass round it -----
    const ground = (lx, lz) => this.carGround(x, z, yaw, lx, lz) - y;
    const LMP = [], lampList = [], orrs = [];
    const OR = [];
    cyl(OR, 0.12, 0.12, 2.6, SPK_DARK, 1.3, 0.2, 0, 0, 0, Math.PI / 2, 4); ball(OR, 0.6, '#4f9ee8', 2.6, 0.2, 0, 1, 1, 1, 8); ball(OR, 0.35, '#ff9a3a', -1.4, -0.3, 0, 1, 1, 1, 6); cyl(OR, 0.08, 0.08, 1.4, SPK_DARK, -0.7, -0.05, 0, 0, 0, Math.PI / 2, 4);
    const orrGeo = merge(OR);
    for (let k = 0; k < C.lamps[1]; k++) {
      const a = (k + 0.5) * Math.PI * 2 / C.lamps[1], lr = C.lamps[0], lx = Math.sin(a) * lr, lz = Math.cos(a) * lr, gy = ground(lx, lz);
      cyl(S, 0.45, 0.6, 11.5, SPK_DARK, lx, gy + 5.5, lz, 0, 0, 0, 8);
      cyl(S, 1.1, 1.3, 0.8, SPK_DARK, lx, gy + 0.2, lz, 0, 0, 0, 8);
      part(S, new THREE.TorusGeometry(0.9, 0.18, 4, 12), SPK_BRASS, mat(lx, gy + 10.8, lz, 0, Math.PI / 2));
      ball(LMP, 1.2, '#ffffff', lx, gy + 12, lz, 1, 1, 1, 10);
      const o = new THREE.Mesh(orrGeo, M.paint);
      o.position.set(lx, gy + 12, lz);
      o.rotation.y = a;
      g.add(o);
      orrs.push(o);
      lampList.push([lx, gy, lz]);
    }
    merged(LMP, lampMat, g);
    merged(S, M.paint, g);
    // ----- the pedestal's gears, ticking round on the drum's face -----
    const GR = [];
    part(GR, new THREE.CylinderGeometry(2.2, 2.2, 0.8, 16), SPK_BRASS, mat(0, 0, 0, 0, Math.PI / 2));
    for (let k = 0; k < 10; k++) { const a = k * Math.PI / 5; box(GR, 0.8, 0.9, 0.8, SPK_BRASS, Math.cos(a) * 2.45, Math.sin(a) * 2.45, 0, 0, 0, a); }
    cyl(GR, 0.7, 0.7, 1.4, SPK_DARK, 0, 0, 0.2, 0, Math.PI / 2, 0, 8);
    for (let k = 0; k < 5; k++) { const a = k * Math.PI * 2 / 5; box(GR, 0.35, 1.5, 0.3, SPK_DARK, Math.cos(a) * 1.1, Math.sin(a) * 1.1, 0.35, 0, 0, a + Math.PI / 2); } // spokes
    const gearGeo = merge(GR), gears = [];
    for (let k = 0; k < 6; k++) {
      const a = (k + 0.25) * Math.PI / 3, m = new THREE.Mesh(gearGeo, M.paint);
      m.position.set(Math.sin(a) * (pR + 0.6), 2.2, Math.cos(a) * (pR + 0.6));
      m.rotation.y = a;
      g.add(m);
      gears.push(m);
    }
    // ----- the yoke, turning on the turntable: its arc, end housings with finials, and the outer ring's pins -----
    const yoke = new THREE.Group(), Y = [], R0 = C.rings[0][0];
    yoke.position.set(0, cy, 0);
    g.add(yoke);
    cyl(Y, hR, hR + 0.4, hY - sY, SPK_DARK, 0, (sY + hY) / 2 - cy, 0, 0, 0, 0, 32);
    for (let k = 0; k < 24; k++) { const a = k * Math.PI / 12; box(Y, 0.6, 0.8, 0.9, SPK_BRASS, Math.sin(a) * (hR + 0.5), hY - 0.7 - cy, Math.cos(a) * (hR + 0.5), a); } // its teeth
    cyl(Y, 3, 3.4, 9.5 - hY, SPK_BRASS, 0, (hY + 9.5) / 2 - cy, 0, 0, 0, 0, 16); // its collar (just under the rings' lowest sweep)
    part(Y, new THREE.TorusGeometry(yR, yT, 8, 48, Math.PI), SPK_BRASS, mat(0, 0, 0, 0, 0, Math.PI)); // the lower half
    for (const s of [-1, 1]) {
      part(Y, new THREE.TorusGeometry(yR, 0.4, 4, 48, Math.PI), SPK_ENAMEL[0], mat(0, 0, s * (yT - 0.1), 0, 0, Math.PI));
      ball(Y, 2.2, SPK_DARK, s * yR, 0, 0, 1, 1, 1, 12);
      part(Y, new THREE.ConeGeometry(0.9, 3.2, 8), SPK_BRASS, mat(s * yR, 3.4, 0));
      ball(Y, 0.6, SPK_ENAMEL[1], s * yR, 5.2, 0, 1, 1, 1, 8);
      cyl(Y, C.pin, C.pin, yR - R0, SPK_DARK, s * (yR + R0) / 2, 0, 0, 0, 0, Math.PI / 2, 8);
    }
    merged(Y, M.paint, yoke);
    // ----- the rings, each in the last, with their pins, bulbs and little planets -----
    const axes = ['x', 'y', 'x'], ringG = [], planets = [];
    const P0 = [], P1 = [], P2 = [];
    ball(P0, 1, '#4f9ee8', 0, 0, 0, 1, 1, 1, 12); for (let k = 0; k < 5; k++) { const a = k * 1.3, b = (ghash(k, 4, 9) - 0.5) * 2; ball(P0, 0.42, '#5aaa3a', Math.cos(b) * Math.sin(a) * 0.78, Math.sin(b) * 0.78, Math.cos(b) * Math.cos(a) * 0.78, 1.4, 0.9, 1.4, 6); }
    ball(P1, 1, '#ff9a3a', 0, 0, 0, 1, 1, 1, 12); for (let k = 0; k < 3; k++) cyl(P1, 1.01 - k * 0.05, 1.01 - k * 0.05, 0.16, '#e86a2a', 0, -0.4 + k * 0.4, 0, 0, 0, 0, 12); // stripes
    ball(P2, 1, '#b07aff', 0, 0, 0, 1, 1, 1, 12); for (let k = 0; k < 6; k++) { const a = k * 1.05, b = (ghash(k, 7, 3) - 0.5) * 2.2; ball(P2, 0.22, '#e8d8ff', Math.cos(b) * Math.sin(a) * 0.92, Math.sin(b) * 0.92, Math.cos(b) * Math.cos(a) * 0.92, 1, 1, 0.5, 6); }
    const pGeo = [merge(P0), merge(P1), merge(P2)];
    let parent = yoke;
    for (let i = 0; i < 3; i++) {
      const rg = new THREE.Group(), L = [], BA = [], BB = [], [R, t] = C.rings[i];
      parent.add(rg);
      part(L, new THREE.TorusGeometry(R, t, 10, 72), SPK_BRASS);
      for (const s of [-1, 1]) part(L, new THREE.TorusGeometry(R, 0.35, 4, 72), SPK_DARK, mat(0, 0, s * (t - 0.2)));
      part(L, new THREE.TorusGeometry(R - t * 0.7, 0.45, 4, 72), SPK_ENAMEL[i]);
      const at = (ax, v) => (ax === 'x' ? [v, 0] : [0, v]);
      for (const s of [-1, 1]) {
        const [a1, b1] = at(axes[i], s * R);
        ball(L, t + 0.4, SPK_DARK, a1, b1, 0, 1, 1, 1, 10); // where its own pins come in
        if (i < 2) {
          const [Rn] = C.rings[i + 1], ax = axes[i + 1], [a2, b2] = at(ax, s * R), [cx, cy2] = at(ax, s * (R + Rn) / 2);
          ball(L, t + 0.4, SPK_DARK, a2, b2, 0, 1, 1, 1, 10); // and where the next ring's pins go in
          cyl(L, C.pin, C.pin, R - Rn, SPK_DARK, cx, cy2, 0, 0, 0, ax === 'x' ? Math.PI / 2 : 0, 8);
        }
      }
      const n = [28, 22, 16][i];
      for (let k = 0; k < n; k++) {
        const ph = (k + 0.5) * Math.PI * 2 / n;
        if (Math.min(Math.abs(Math.sin(ph)), Math.abs(Math.cos(ph))) < 0.21) continue; // (clear of the pins)
        ball(k % 2 ? BB : BA, 0.45, '#ffffff', Math.cos(ph) * (R + t + 0.3), Math.sin(ph) * (R + t + 0.3), 0, 1, 1, 1, 6);
      }
      merged(L, M.paint, rg); merged(BA, bulbA, rg); merged(BB, bulbB, rg);
      for (const ang of i < 2 ? [Math.PI / 4, Math.PI * 5 / 4] : [Math.PI / 2, Math.PI * 3 / 2]) {
        const holder = new THREE.Group(), m = new THREE.Mesh(pGeo[(planets.length) % 3], M.paint);
        holder.rotation.z = ang - Math.PI / 2; // its +y out from the ring's middle
        holder.position.set(Math.cos(ang) * R, Math.sin(ang) * R, 0);
        m.scale.setScalar(C.planet);
        holder.add(m);
        rg.add(holder);
        planets.push({ holder, m, f: i + 1, R, ang, ph: planets.length * 1.7 });
      }
      ringG.push(rg);
      parent = rg;
    }
    G.scene.add(g);
    const h = (this.spinkeeper = {
      group: g, geos, mats, pos: g.position, yaw, yoke, ringG, planets, gears, orrs, lampList, bulbA, bulbB,
      a: [0, 0, 0, 0], es: [0, 0, 0, 0], et: [0, 0, 0, 0], phase: 'spin', pt: 0, spinFor: C.first, rate: 1, hop: 0, extra: 0, gearA: 0,
      frames: [new THREE.Matrix4(), new THREE.Matrix4(), new THREE.Matrix4(), new THREE.Matrix4()],
      inv: [new THREE.Matrix4(), new THREE.Matrix4(), new THREE.Matrix4(), new THREE.Matrix4()],
      t: 0, hidden: [], seenProps: new WeakSet(), hideT: 0, tickT: 0, ticks: 0, counts: 0, aligned: 0,
      inOuter: false, passHit: false, entry: null, spots: 0, threads: 0, spotGot: false, threadGot: false,
      bumpT: 0, knocks: 0, boings: 0, boingT: 0, seen: false,
    });
    this.spkFrames(h);
    return h;
  }

  // Where each moving part is: the yoke's frame, then the outer, middle and inner ring's, in its own frame.
  spkFrames(h) {
    const a = h.a, F = h.frames;
    F[0].makeRotationY(a[0]).setPosition(0, SPINKEEPER.centre, 0);
    F[1].multiplyMatrices(F[0], _spkR.makeRotationX(a[1]));
    F[2].multiplyMatrices(F[1], _spkR.makeRotationY(a[2]));
    F[3].multiplyMatrices(F[2], _spkR.makeRotationX(a[3]));
    for (let i = 0; i < 4; i++) h.inv[i].copy(F[i]).invert();
  }

  // Tumbling, easing into line facing you, holding, spinning up again.
  spkTurn(h, dt, L, dC, dist, vol) {
    const G = this.G, C = SPINKEEPER, [, tEase, tHold, tUp] = C.cycle, TAU = Math.PI * 2;
    h.pt += dt;
    if (h.phase === 'spin' || h.phase === 'up') {
      const k = h.phase === 'up' ? Math.min(1, h.pt / tUp) : 1;
      for (let i = 0; i < 4; i++) h.a[i] = (h.a[i] + C.spins[i] * k * dt) % TAU;
      h.rate = k;
      if (h.phase === 'up' && h.pt >= tUp) { h.phase = 'spin'; h.pt = 0; }
      else if (h.phase === 'spin' && h.pt >= h.spinFor) {
        h.phase = 'ease'; h.pt = 0; h.counts++;
        const face = Math.atan2(L.x, L.z); // its open middle toward you, wherever you are now
        for (let i = 0; i < 4; i++) { // the next lined-up angle a little ahead, so it eases on without turning back
          const s = h.a[i], want = i ? 0 : face, lead = s + C.spins[i] * tEase / 2;
          h.es[i] = s; h.et[i] = want + (i ? Math.ceil : Math.round)((lead - want) / Math.PI) * Math.PI; // (the yoke takes the nearer face: a quarter turn at most)
        }
        if (dist < C.hear) SPK_COUNT.forEach((f, j) => G.audio?.tone?.(f, 0.4, { type: 'triangle', vol: 0.035 * vol, delay: j * tEase / 3 }));
      }
    } else if (h.phase === 'ease') {
      const u = Math.min(1, h.pt / tEase), u2 = u * u, u3 = u2 * u, h10 = u3 - 2 * u2 + u, h01 = 3 * u2 - 2 * u3; // slowing from its spin to a stop, right on the line
      for (let i = 0; i < 4; i++) h.a[i] = h.es[i] + C.spins[i] * tEase * h10 + (h.et[i] - h.es[i]) * h01;
      h.rate = 1 - u;
      if (u >= 1) {
        h.phase = 'hold'; h.pt = 0; h.aligned++;
        for (let i = 0; i < 4; i++) h.a[i] = h.et[i] % TAU;
        if (dist < C.hear) SPK_CHORD.forEach((f, j) => G.audio?.tone?.(f, 1.6, { type: 'triangle', vol: 0.03 * vol, delay: j * 0.05 }));
      }
    } else if (h.phase === 'hold') {
      h.rate = 0;
      if (h.pt >= tHold && !(dC < C.yoke[0] && h.pt < tHold + C.hold)) { h.phase = 'up'; h.pt = 0; h.spinFor = C.cycle[0]; } // (it waits for you while you're inside it)
    }
    h.hop = h.phase === 'hold' ? 0.8 * Math.abs(Math.sin(h.pt * 5)) : 0; // the little planets hop for joy
  }

  // Solid: the pedestal, the turntable, the yoke, the rings and their pins, the lamp posts; the little planets boing. L is in its frame.
  spkSolid(h, L, r, push) {
    const C = SPINKEEPER, dd = Math.hypot(L.x, L.z);
    if (dd > C.lamps[0] + 6 + r || L.y > C.centre + C.yoke[0] + 8 + r) return;
    const drum = (R, y0, y1) => { // an upright cylinder about its middle
      const d = Math.hypot(L.x, L.z);
      if (d >= R + r || L.y <= y0 - r || L.y >= y1 + r) return;
      const up = y1 + r - L.y, down = L.y - (y0 - r), out = R + r - d;
      if (up <= out && up <= down) push(0, up, 0);
      else if (out <= down && d > 1e-3) push(L.x / d * out, 0, L.z / d * out);
      else if (out <= down) push(out, 0, 0);
      else push(0, -down, 0);
    };
    const inFrame = (f) => (f < 0 ? _spkP.copy(L) : _spkP.copy(L).applyMatrix4(h.inv[f]));
    const out = (f, vx, vy, vz, soft) => { _spkV.set(vx, vy, vz); if (f >= 0) _spkV.applyMatrix3(_spkN.setFromMatrix4(h.frames[f])); push(_spkV.x, _spkV.y, _spkV.z, soft); };
    const seg = (f, ax, ay, az, bx, by, bz, rad, soft = false) => {
      const P = inFrame(f), ux = bx - ax, uy = by - ay, uz = bz - az, uu = ux * ux + uy * uy + uz * uz;
      const k = uu > 0 ? Math.min(1, Math.max(0, ((P.x - ax) * ux + (P.y - ay) * uy + (P.z - az) * uz) / uu)) : 0;
      const dx = P.x - (ax + ux * k), dy = P.y - (ay + uy * k), dz = P.z - (az + uz * k), d = Math.hypot(dx, dy, dz), R = rad + r;
      if (d < R) { if (d > 1e-3) { const m = (R - d) / d; out(f, dx * m, dy * m, dz * m, soft); } else out(f, R, 0, 0, soft); }
    };
    const torus = (f, R, t, soft, arc = false) => { // a ring in its frame's xy plane (the yoke's: only its lower half)
      const P = inFrame(f), q = Math.hypot(P.x, P.y);
      if (Math.abs(P.z) > t + r || Math.abs(q - R) > t + r) return;
      let cx, cy;
      if (arc && P.y > 0) { cx = P.x >= 0 ? R : -R; cy = 0; } // (past its ends)
      else if (q > 1e-6) { cx = P.x / q * R; cy = P.y / q * R; } else { cx = R; cy = 0; }
      const dx = P.x - cx, dy = P.y - cy, dz = P.z, d = Math.hypot(dx, dy, dz), RR = t + r;
      if (d < RR) { if (d > 1e-4) { const m = (RR - d) / d; out(f, dx * m, dy * m, dz * m, soft); } else out(f, 0, 0, RR, soft); }
    };
    const [pR, pY, sR, sY] = C.pedestal, [hR, hY] = C.hub, [yR, yT] = C.yoke;
    drum(pR + 0.8, -C.base, pY); drum(sR + 0.6, pY, sY); drum(hR + 0.9, sY, hY); drum(3.4, hY, 9.5);
    if (Math.hypot(L.x, L.y - C.centre, L.z) < yR + 6 + r) {
      torus(0, yR, yT, false, true);
      for (const s of [-1, 1]) { seg(0, s * yR, 0, 0, s * yR, 0, 0, 2.2); seg(0, s * yR, 0, 0, s * yR, 5.2, 0, 0.9); seg(0, s * C.rings[0][0], 0, 0, s * yR, 0, 0, C.pin); }
      const soft = h.phase === 'up' && h.pt < C.soft; // just spinning up: a ring only boings
      const axes = ['x', 'y', 'x'];
      for (let i = 0; i < 3; i++) {
        const [R, t] = C.rings[i];
        torus(i + 1, R, t, soft);
        if (i < 2) { // the next ring's pins, in this one's frame
          const Rn = C.rings[i + 1][0], ax = axes[i + 1];
          for (const s of [-1, 1]) {
            if (ax === 'x') seg(i + 1, s * Rn, 0, 0, s * R, 0, 0, C.pin, soft);
            else seg(i + 1, 0, s * Rn, 0, 0, s * R, 0, C.pin, soft);
          }
        }
      }
      for (const q of h.planets) { const pr = q.R + h.hop, px = Math.cos(q.ang) * pr, py = Math.sin(q.ang) * pr; seg(q.f, px, py, 0, px, py, 0, C.planet, true); }
    }
    if (dd > C.lamps[0] - 6 - r) {
      for (const [lx, gy, lz] of h.lampList) {
        if (Math.abs(lx - L.x) > 6 + r || Math.abs(lz - L.z) > 6 + r) continue;
        seg(-1, lx, gy, lz, lx, gy + 12, lz, 0.6);
        seg(-1, lx, gy + 12, lz, lx, gy + 12, lz, 1.4);
      }
    }
  }

  // The moving parts, while you're in sight of it.
  poseSpinkeeper() {
    const h = this.spinkeeper, t = h.t;
    h.yoke.rotation.y = h.a[0]; h.ringG[0].rotation.x = h.a[1]; h.ringG[1].rotation.y = h.a[2]; h.ringG[2].rotation.x = h.a[3];
    for (let k = 0; k < h.gears.length; k++) h.gears[k].rotation.z = (k % 2 ? -1 : 1) * h.gearA;
    for (let k = 0; k < h.orrs.length; k++) h.orrs[k].rotation.y = t * 0.8 + k;
    for (const q of h.planets) { const pr = q.R + h.hop; q.holder.position.set(Math.cos(q.ang) * pr, Math.sin(q.ang) * pr, 0); q.m.rotation.x = t * 1.5 + q.ph; } // (rolling along the ring, like a bead on a wire)
    // The bulbs: a lazy chase while it tumbles, a fast count-in as it lines up, all bright when it's lined up.
    const on = h.phase === 'hold' ? -1 : Math.floor(t * (h.phase === 'ease' ? 6 : 2.5)) % 2;
    h.bulbA.color.copy(on !== 1 ? SPK_BLINK[0] : SPK_BLINK[1]);
    h.bulbB.color.copy(on !== 0 ? SPK_BLINK[2] : SPK_BLINK[3]);
  }

  updateSpinkeeper(dt) {
    if (!Number.isFinite(dt)) dt = 0;
    const G = this.G, p = G.player, C = SPINKEEPER;
    if (this.spinkeeper && Math.hypot(this.spinkeeper.pos.x - p.pos.x, this.spinkeeper.pos.z - p.pos.z) > C.drop) this.dropSpinkeeper();
    if (!p.landed && !p.dead) this.spkWait -= dt;
    if (!this.spinkeeper && this.spkWait <= 0 && !G.terrain.stale && (this.spkT -= dt) <= 0) { this.spkT = 0.5; this.placeSpinkeeper(); }
    const h = this.spinkeeper;
    if (!h) return;
    const dist = Math.hypot(h.pos.x - p.pos.x, h.pos.z - p.pos.z), vol = Math.max(0, 1 - dist / C.hear);
    h.t += dt;
    h.bumpT = Math.max(0, h.bumpT - dt); h.boingT = Math.max(0, h.boingT - dt);
    if ((h.hideT -= dt) <= 0) { h.hideT = 0.5; this.carHideProps(h, C.hide); }
    const L = this.archLocal(h, _local);
    this.spkTurn(h, dt, L, Math.hypot(L.x, L.y - C.centre, L.z), dist, vol);
    this.spkFrames(h);
    h.gearA += dt * (0.4 + 1.4 * h.rate);
    // The gears tick while it tumbles.
    if (dist < C.hear && (h.phase === 'spin' || h.phase === 'up') && (h.tickT -= dt) <= 0) {
      h.tickT = C.tick;
      G.audio?.tone?.(h.ticks++ % 2 ? 900 : 1200, 0.04, { type: 'square', vol: 0.012 * vol });
    }
    if (!h.seen && dist < C.tip) {
      h.seen = true;
      if (!this.spinkeeperTip) { this.spinkeeperTip = true; G.ui.notify('The Spinkeeper! When its rings line up, fly through the middle.', 'info', 4, 1); }
    }
    if (!p.dead && dist < C.collide) {
      const r = 2.5 * (p.sizeScale || 1), cs = Math.cos(h.yaw), sn = Math.sin(h.yaw);
      let hit = false, hard = false, boing = false, allUp = true;
      this.spkSolid(h, L, r, (mx, my, mz, rubber) => { p.pos.x += mx * cs + mz * sn; p.pos.z += -mx * sn + mz * cs; p.pos.y += my; this.archLocal(h, L); hit = true; if (rubber) boing = true; else { hard = true; if (mx || mz || my <= 0) allUp = false; } });
      const soft = hit && (!hard || (allUp && !!p.canLandOn?.(p.pos.y, dt))); // a planet (a boing), or a gentle, level touch on the pedestal: no knock
      if (boing && h.boingT <= 0) {
        h.boingT = 0.4; h.boings++;
        G.audio?.tone?.(330, 0.25, { type: 'sine', vol: 0.05, slide: 220 });
        G.fx.emit(p.pos, 8, { colors: ['#fff3b0', '#9fe8ff'], speed: 6, life: 0.5, size: 1.2, drag: 1 });
      }
      // Through its open middle: in one side of its heart and out the other, having touched nothing on the way.
      const dx = L.x, dy = L.y - C.centre, dz = L.z, dC = Math.hypot(dx, dy, dz);
      if (dC < C.yoke[0]) { if (!h.inOuter) { h.inOuter = true; h.passHit = false; } } else h.inOuter = false;
      if (hit && !soft) h.passHit = true;
      if (dC < C.heart) { if (!h.entry && dC > 1e-3) h.entry = [dx / dC, dy / dC, dz / dC]; }
      else if (h.entry) {
        const dot = h.entry[0] * dx + h.entry[1] * dy + h.entry[2] * dz;
        if (dot < 0 && !h.passHit) {
          const lined = h.phase === 'hold' || (h.phase === 'up' && h.pt < C.soft);
          if (lined) {
            h.spots++;
            G.audio?.sparkle?.();
            SPK_CHORD.forEach((f, j) => G.audio?.tone?.(f * 2, 0.6, { type: 'triangle', vol: 0.035, delay: j * 0.07 }));
            G.fx.emit(p.pos, 40, { colors: [SPK_BRASS, '#fff3b0', '#9fe8ff', '#ffffff'], speed: 14, life: 1.2, size: 1.8, gravity: -2, drag: 0.6 });
            if (!h.spotGot) { h.spotGot = true; G.score += C.alignScore; G.fx.popText(p.pos.clone().setY(p.pos.y + 6), `+${C.alignScore} Spot on!`); }
            else G.fx.popText(p.pos.clone().setY(p.pos.y + 6), 'Spot on!');
          } else {
            h.threads++;
            SPK_THREAD.forEach((f, j) => G.audio?.tone?.(f, j === SPK_THREAD.length - 1 ? 0.5 : 0.12, { type: 'square', vol: 0.025, delay: j * 0.09 }));
            G.fx.emit(p.pos, 30, { colors: [SPK_BRASS, '#ff7fb8', '#3cc8c8'], speed: 12, life: 1, size: 1.6, gravity: -2, drag: 0.7 });
            if (!h.threadGot) { h.threadGot = true; G.score += C.threadScore; G.fx.popText(p.pos.clone().setY(p.pos.y + 6), `+${C.threadScore} Threaded it!`); }
            else G.fx.popText(p.pos.clone().setY(p.pos.y + 6), 'Threaded it!');
          }
        }
        h.entry = null;
      }
      if (hit && !soft && h.bumpT <= 0) {
        h.bumpT = C.bumpEvery; h.knocks++;
        p.damage(C.dmg);
        G.audio?.tone?.(150, 0.22, { type: 'triangle', vol: 0.07, slide: -60 });
        G.audio?.tone?.(75, 0.3, { type: 'sine', vol: 0.05 });
        G.fx.emit(p.pos, 14, { colors: [SPK_BRASS, '#fff3b0', '#ffffff'], speed: 10, life: 0.7, size: 1.6, drag: 0.8 });
      }
    } else { h.entry = null; h.inOuter = false; }
    if (dist < C.drop) this.poseSpinkeeper();
  }
}

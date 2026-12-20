# Zones: how they work and how to add one

A zone is one entry in the `ZONES` array in `src/zones.js`. The journey plays them in array order and loops. The
developer menu and the smoke test pick up new entries on their own, so adding a zone is mostly data.

The title card's "Furthest" line (`landed-furthest` in `localStorage`, see `src/progression.js`) saves a zone by its
index in `ZONES`. Adding a zone at the end is safe. Inserting one earlier shifts what a saved index points at, so a
returning player's "Furthest" line names a different zone. That's harmless, but say so in the PR. (Grumbleglobe went
in as zone 25 of 30, so saved indices of 24 and up now point one zone earlier than where the player really got.)

## A zone entry

| Field | What it does |
| --- | --- |
| `name`, `blurb` | Shown on the zone card and in the developer menu. |
| `world` | World params for this zone (see below). Anything you leave out resets to `WORLD_DEFAULTS`. `palette` is a key of `ZONE_PALETTES` or the name of a mutation palette in `PALETTES`. |
| `sky` | A preset name from `TOD` in `src/sky.js`. |
| `weather` | A weather name (`clear`, `leaves`, `dust`, `bubbles`, ...). |
| `clouds` | `[colour, amount, height]`. Height defaults to 440; negative puts the clouds below you. |
| `fog` | Fog distance scale (default 1; smaller is thicker). |
| `mood` | Music mood: a key of `MOODS` in `src/music.js` (`day`, `dusk`, `dream`, `space`, `frost`, `deep`, `ember`, `retro`, `wonder`). The smoke test fails if it doesn't exist. A new mood needs `root, len, bright, beat, pluckEvery, scale, home, tex, pads, progs` (`bass` optional). |
| `setPiece` | The land's landmark: a kind handled by `SetPieces` (`src/setpieces.js`) or, for the Haunted Hollow's `lanternTree` and the Lost Temple's `temple`, by `HollowTemple` (`src/hollowtemple.js`). |
| `decor` | Big set pieces that follow the camera like the sky dome: `earthBelow`, `retroSun`, `gasGiant`, `ringArch`. Built in `Zones.buildDecor()`, which disposes the old decor first. |
| `sunAzimuth` | Fixes the sky's sun direction (radians), so the lighting lines up with a sun in the decor (Neon Grid uses `Math.PI` for its retro sun). Zones without it get a fresh random sun direction. |
| `asteroids`, `comets` | Asteroid count and comets (space zones). |
| `noGround` | No ground: ground objectives, ground enemies and ground bosses are skipped, and so is the persuasion engine's "flatten the mountains" tactic. |
| `siege` | A world boss that owns the zone. Its first objective is that boss, whatever the boss pacing says, and it takes the stretch's boss slot (`bossLevel` goes up, the gap to the next regular boss re-rolls). Leaving the zone ends the fight. Only `'grumbleglobe'` exists (`src/planetboss.js`, started by `Objectives.startSiege()`). See "World boss zones" below. |
| `noObjectives` | Objective types this zone doesn't offer (e.g. `altitude` and `stairs` under a roof, `gate` in the city). |
| `lock` | Mutation groups that can't fire here, so random world changes don't break the zone's look. Start from `LOCK`, `SHAPE_LOCK` or `SPACE_LOCK`. Add `'decor'` when the zone has its own decor, so the random planet mutation stays out of it. |

## World params (`world` in `src/world.js`)

Most params are the ones random mutations also change (`amp`, `seaLevel`, `propTheme`...). These are the special
ones, all off by default:

- **`cave: 1`:** a rock roof over everything (Crystal Caverns). `Terrain.ceilingHeight()` returns it.
  Loops are tuned for it (Crystal Caverns only, not the Sunken Reef, which has no `cave` flag). While you hold pitch
  up, the pitch rate scales with your speed over cruise, so boosting can't make a loop bigger, and once the loop is
  under way it ramps to `player.loopTuck` × (`TUCK`, 1.5×: about a 53 m tall loop instead of 71 m). If the rest of
  the circle wouldn't clear the roof, it tucks harder (up to 2.6×), and a roof under 20 m away mid-loop shows "Roof!
  Pull harder!". Loop and upside-down objectives look 250–600 m ahead for a footprint with 120 m from floor to roof
  (`loopDome(G)` in `src/objectives.js`, tuned by `DOME`), mark it with crystals, a glow and a "LOOP HERE ↺" sign,
  and point there. It's a suggestion: a loop anywhere counts. If no spot qualifies there's no dome, only the tuck.
- **`underwater: 1`:** you fly under the sea (Sunken Reef). The surface becomes the roof:
  `Terrain.ceilingHeight()` returns `seaLevel - 4`, and the player is held 7 m under the surface with a notice
  instead of crashing. The seabed is capped 60 m (`REEF_GAP`) under the surface and gets the land biomes, boats and
  whales float on the surface, and fish schools replace hot-air balloons. The water draws both sides and glows.
- **`grid: n`:** neon grid lines every `n` metres over dark ground, magenta low down to cyan up high (Neon Grid).
- **`voxel: n`:** the ground is built from `n`-metre blocks with steps a third of a block tall, one biome per block
  (Blockland).
- **`hillBase`:** scales the broad rise every mountain range sits on. `1` is normal; Salt Mirror uses `0.05` to stay
  flat.
- **`ranges`:** added to the mountain selector noise, so ranges spread over more of the land. `0` is normal; Hollow
  Peaks uses `0.55`.
- **`tunnels`:** `0..1`, the chance each 720 m square (`TUNNEL_CELL`) gets a tunnel bored through its mountain
  (Hollow Peaks uses `1`). A tunnel is a gently curving bore, 56–90 m wide, 42–68 m tall and 340–540 m long, with a
  flat floor and an arched roof. Both ends open at or above the ground, its floor never dips into the sea, and it
  never leaves its square. Squares where no heading runs deep enough inside a mountain get none. Tunnels are planned
  lazily per square and cached; `reseed()`, `Terrain.rebuildAll()` and zone changes clear the cache
  (`clearTunnels()`), so lock the shape mutations (`SHAPE_LOCK`) in a tunnel zone or the bores move under the
  player. `heightAt()` returns the tunnel floor inside a bore; `tunnelColumn()` gives the floor, the roof underside
  and the mountain top over it. Only chunks that touch a tunnel build the extra overhang mesh (`buildOverhang()`).
  For tests and debugging: `tunnelsNear(x, z, r)` lists the tunnels around a point, `tunnelPoint(T, t)` walks
  one's centre line.
- **`city: n`:** a street grid with solid buildings, one city block every `n` metres (Metropolis uses `112`). Each
  cell has its road along its low-x and low-z edges: 24 m streets (`CITY_STREET`), every 4th line a 40 m avenue
  (`CITY_AVENUE`), and 6 m sidewalks (`CITY_WALK`) around the block. A block becomes a park, a plaza (downtown
  only) or 1 to 4 lots split by 4 m alleys. Roofs sit on whole 3.6 m floors (`CITY_FLOOR`). How tall a lot grows
  depends on `cityDensity()`: downtown towers run 70–330 m, often a podium, a shaft and a narrower crown; the
  outskirts stay 9–60 m; about 6% of low-rise lots are building sites with a crane on top. The ground is clamped to
  a flat quay along the water, nothing is built in the harbour, and the sea gets no islands. Blocks are planned
  lazily from the seed and cached (capped at 8,000); `reseed()`, `Terrain.rebuildAll()` and zone changes clear
  the cache (`clearCity()`), so lock the shape and sea mutations (`SHAPE_LOCK`, `'sea'`, `'islands'`, `'scale'`) in
  a city zone or the buildings move under the player. `src/city.js` draws one mesh per chunk for all its buildings
  (one shared window texture) and places the street, park and rooftop props. For tests and debugging:
  `cityBlock(bx, bz)` gives a block's plan, `cityRoofAt(x, z)` the rooftop (or `-Infinity` off a building),
  `cityGround(x, z)` street level.
- **`floatingIslands`:** the chance of a floating island per chunk (`0..1`). Above 1, each whole number adds one more
  try, so Cloud Kingdom's `1.7` gives every chunk one island and 70% of them a second. It's a multiplier on island
  count, so keep it a small hard-coded number. The theme picks the island prop (`floatingIsland: 'cloudIsland'` in
  the `cloudKingdom` theme).
- **`curve`:** tiny-planet bend: everything is drawn lower by `curve · d²` (Planet Pebble).
- **`axisCurve` / `curveAxis`:** the same bend measured along one world axis only (`'x'` or `'z'`). Negative bends
  the ground **up**, like the inside of a ring (Ringworld uses `-1 / 2000` across `x`).

### The water line

Use `waterLine()` from `src/world.js`, not `world.seaLevel`, whenever you ask "where does the plane stop going
down?". It returns the sea level normally, and `-Infinity` underwater, where the seabed is the ground. The player,
camera, objectives (`groundAt()`), enemies and the HUD altitude all use it. Only pass it to `Math.max()` and
comparisons; never use it as a position.

### Ground with buildings on it (the city)

In a city zone, `heightAt()` returns the **rooftop** over a building and street level everywhere else, so building
walls are as solid as the ground: hit one and you crash (reason `'ground'`), Ghost Mode skims you onto the roof, and
the HUD altitude measures to the roof under you. `Terrain.surfaceHeight()` includes the roofs too. Use
`groundHeight()` when you need the ground **without** buildings (the terrain mesh is built from it); outside the
city it's the same as `heightAt()`. Anything placed with `groundAt()` (objective targets, for one) lands on the
roof when it's over a building.

### Flattened ground (runways)

The Land On The Runway objective (`src/runway.js`) flattens a rectangle of ground with `Terrain.flatten(x, z, yaw,
hw, hl, y, blend)`, which returns an id for `Terrain.unflatten(id)`. Underneath, `addPad()` / `removePad()` /
`clearPads()` in `src/world.js` feed `heightAt()`, so the mesh, collisions and props all see the flat strip, and
`padAt(x, z)` says how flattened a spot is (props don't stand on it). Zone changes clear every pad, and flattened
ground under a runway is cleaned up later. `landing` is a ground objective (`GROUND_OBJECTIVES`), so no-ground zones
skip it. If a new zone has tunnels or buildings, or no dry land worth landing on, list `'landing'` in its
`noObjectives` like Hollow Peaks, Metropolis and Sunken Reef do.

### Craters (shooting the ground)

A bullet that hits the ground calls `Terrain.deform(x, z, r, depth)` with `BULLET_CRATER` (`src/player.js`, 13 m
radius, 4 m deep). That calls `addCrater()` in `src/world.js`, and `craterDepthAt(x, z)` feeds `heightAt()`, so
collisions and props see the hole at once; the mesh catches up over the next frames. The tuning knobs:

- **`src/world.js`:** `MAX_CRATER_DEPTH` and `MAX_CRATER_RADIUS` (45 m each) cap one crater. `CRATER_STEEPNESS` (1.2)
  keeps depth under 1.2 × radius, so a pit stays a bowl. A hit within `CRATER_MERGE` (0.7) × radius of a crater
  digs that one instead (+depth/2 deeper, +depth/4 wider) and drags its centre 25% toward the hit, which is how
  strafing ploughs a trench. Craters are stored in 160 m cells; once a cell holds `CRATERS_PER_CELL` (32), new hits
  dig the nearest crater, so `craterDepthAt()` stays cheap. It's a soft cap: a cell can end up a little over it.
- **`src/terrain.js`:** cratered chunks rebuild every `DIRTY_EVERY` (0.05 s), nearest the player first, up to
  `DIRTY_MAX` (4) chunks a pass, stopping once `DIRTY_MS` (8 ms) is spent (it can overshoot by one chunk, ~3 ms).

Overlapping craters add up. They're vertical columns, so digging above a tunnel lowers the tunnel floor too. In a
cave the roof follows the undug floor, so it never drops. Zone changes call `clearCraters()`. `craterCellMax()`
returns the longest list in any cell, for the smoke test.

### Asking at an altitude (tunnels)

Over a tunnel, one spot has two grounds: the tunnel floor and the mountain top. `Terrain.surfaceHeight(x, z, y)`,
`Terrain.ceilingHeight(x, z, y)` and `groundAt(G, x, z, y)` take an optional `y` to pick one:

- `y` below the middle of the rock overhead: you're in the tunnel. Ground is its floor, ceiling is its roof.
- `y` above that, or no `y`: you're over the mountain. Ground is the mountain top, ceiling is `Infinity`.

**Pass `y` for anything that flies** (player collisions, stunt room checks, bullets, HUD altitude, the camera,
flying enemies, power-up spawns, the low-fly objective). **Leave it out to put something on the surface** (ground
enemies, objective targets that stand on the ground), so it lands on top of the mountain, not inside it. Outside tunnel zones `y`
changes nothing. In tunnel zones the camera is also held 3 m under a tunnel roof.

### Islands with things on them (the Cloud Kingdom)

An island prop listed in `ISLAND_DECKS` (`src/terrain.js`) carries props on its deck. Each entry gives the deck
height (`top`) and `radius` at scale 1, the island's scale range, a weighted `centre` list (one centrepiece in the
middle, scaled by `centreScale`), a weighted `rim` list (a few small things around the edge; `null` means an empty
spot), how many floating lanterns go beside it, and the chance of a cloud whale drifting past. Only `cloudIsland`
has one so far. To add one, make the island prop a fixed size (`scale: [1, 1]`) with a flat top, `def()` it in
`src/models.js`, add it to `AIRBORNE`, and map `floatingIsland` to it in a theme.

Props placed on a deck pass `aloft = true` to `place()` in `Terrain.buildProps()`, so craters and runway pads on the
ground below don't hide them. Props in `AIRBORNE` (islands, balloons, fish, lanterns, cloud whales) are skipped by
that check too.

## Curvature (`src/curve.js`)

Both bends are visual only: heights, collisions and positions stay flat, so gameplay code never has to know about
them. A shader patch moves every vertex down by `CURVE · d²` (d = horizontal distance from the camera) plus
`AXIS_CURVE · a²` (a = distance along `CURVE_AXIS`). `Zones.update()` eases both values toward the zone's `curve` and
`axisCurve`, so the world bends in and back out over a few seconds. Sky things (dome, planets, decor) opt out with
`noCurve(material)`. `curveDrop()` gives the same offset on the CPU, for lining up HTML overlays.

## World boss zones (`siege`)

Grumbleglobe (zone 25, between Gas Giant and The Moon) is a space zone (`noGround`, `asteroids: 0`, mood `ember`)
whose whole point is its world boss. With `siege` set:

- **On arrival:** `Objectives.next()` starts the siege before anything else, once per visit (`Zones.siegeDone`). The
  dev menu's zone jump clears the current objective first, so it happens there too.
- **Relax Mode:** the fight isn't thrown away. The objective is kept in `G.objectives.held` and the planet dozes; back
  from Relax, `next()` resumes it with every broken gadget still broken.
- **Leaving:** `Zones.enter()` into a zone without `siege` calls `Objectives.endSiege()`, which drops the fight
  quietly. A fresh run (`resetRun()`) drops a held one too.
- **Par:** the objective carries its own `par` (100 s), which `Objectives.start()` keeps instead of the default.
- **The world:** keep the zone empty around the boss: no asteroids (the planet's rubble adds 8 on defeat), and no
  ground for it to clip into.

A new world boss needs a maker like `mkSiege()` (an objective with `siege: true`, `doze(on)` and its own `par`) and
its own dev-menu button. `startSiege()` always builds Grumbleglobe today, so it would also have to pick the maker by
the zone's `siege` name.

## Checklist for a new zone

1. Add the entry to `ZONES` where it fits the journey.
2. New palette? Add it to `ZONE_PALETTES`. New sky? Add a preset to `TOD`. New props? `def()` them in
   `src/models.js` and map existing types to them with a theme in `THEMES` (`src/terrain.js`).
3. New decor? Add a branch to `Zones.buildDecor()` and lock `'decor'`. Use `noCurve()` on its materials.
4. New world param? Add it to `world` with a comment, defaulting to off, so every other zone is unaffected.
5. Run `npm test`. "every zone loads" counts the zones; raise its minimum when you add some. If the zone breaks a
   rule another check relies on (like "only the cave has a roof"), give it its own check rather than loosening the
   old one.
6. Look at it: open the developer menu (hold `1` + `0` for 3 s) and jump to the zone.

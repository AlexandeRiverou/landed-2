# Landed ✈️

A casual low-poly flying game with a procedurally generated world and an **extremely needy objective system**.
If you ignore an objective, the game starts persuading you, and it gets more and more desperate.
Every time you complete one, the world mutates.

## Running

It's plain ES modules with no build step. Three.js loads from a CDN via an import map, so you only need a static server:

```bash
python3 -m http.server 8000
# then open http://localhost:8000
```

(Opening `index.html` straight from disk won't work, because browsers block ES modules on `file://`.)

## Test preview

A playable preview lives at https://claude.ai/artifact/6vvTmbwBznvxiT49uftkHL (private to the repo owner). Agents update it after
every change (see `CLAUDE.md`). `npm run preview` stamps the build and prints the files to publish, and the title card shows
which build you're playing.

## The agent team

Work on this repo can be driven by a team of Claude Code agents: run `/orchestrate <request>` and the Orchestrator
plans it, delegates to the Game Designer, Developer, DevOps, Security and
Documenter agents, and opens the PR. See
[`docs/agents.md`](docs/agents.md).

## Building, testing and releasing

```bash
npm ci            # three.js + Playwright
npm run check     # syntax check every module
npm run build     # offline-ready copy in dist/ (three.js vendored, no CDN needed)
npx playwright install chromium   # once
npm test          # boots dist/ in headless Chromium and plays through objectives, persuasion,
                  # world mutations, every objective, every boss, landing, taxiing
                  # and take-off, relax mode, lives, Game Over and Continue, the
                  # pull-up warning, par times, saved settings, the developer
                  # menu and the secrets;
                  # fails on any error
```

The **Build & Release** workflow (`.github/workflows/build-release.yml`) runs the same steps:

- **On every pull request into `main`:** check, build and smoke test, with the zipped build attached to the run.
  Then the **desktop** job packages the same `dist/` with Electron on Windows, Linux and macOS, boot-tests each
  package, and attaches `landed-<version>-{windows-x64,linux-x64,macos-universal}.zip` too. Nothing is published.
- **On every merge into `main`:** the same, then a new **GitHub Release** is published with
  `landed-vX.Y.Z.zip` (the web build) and the desktop zips attached. The release waits for the Windows and Linux
  builds, so a failure on either blocks it (GitHub Pages still deploys). macOS is optional: if its build fails, the
  release still publishes, without the macOS zip. Each merge bumps the patch number (`v1.0.0` → `v1.0.1` → …). For a minor or
  major release, raise `"version"` in `package.json` (e.g. to `1.1.0`) in your PR, and the merge releases exactly that
  (logic in `scripts/next-version.mjs`). Re-running the workflow on an already released commit doesn't publish twice.
- **A newer run cancels the older one on the same branch:** when a new merge (or a new push to a PR) starts the
  workflow while an older run on that branch is still going, the older run is cancelled, even if it is waiting for the
  Steam-Dev approval. Only the latest merge releases and uploads to Steam. Being cut short never leaves a half-made
  release: the release is published in one final step, and a leftover draft is cleaned up by the next run.
- **Pushing a `v*` tag by hand** releases that tag.
- **Every merge into `main` also goes live on GitHub Pages:** the smoke-tested `dist/` is deployed to
  **https://alexanderiverou.github.io/landed-2/**. "Run workflow" from the Actions tab on `main` redeploys it.
  Hand-pushed tags and pull requests never deploy.

To play the latest release, just open the GitHub Pages link above. To install one locally, download the zip from the
Releases page, unzip it, and serve the folder with any static server. Or grab the desktop zip for your OS, unzip it
and run `Landed.exe`, `landed` or `Landed.app` (see [Desktop / Steam build](#desktop--steam-build)).

**One-time setup for GitHub Pages** (repo admin): Settings → Pages → Build and deployment → Source: **GitHub
Actions**. Until then the Pages deploy job fails, but the release still publishes. Then check Settings →
Environments → `github-pages` allows deployments from `main` only.

## Desktop / Steam build

Landed also comes as a desktop app (Electron), ready to package for Steam. The web build stays exactly as it is: the
desktop build wraps the same `dist/` in a small shell that lives in `electron/`, a separate npm package, so the root
`npm ci` never downloads Electron.

```bash
npm run desktop:install   # once: Electron + electron-builder (npm ci --prefix electron)
npm run desktop:build     # web build, then package for the OS you're on -> export/desktop/
npm run desktop:start     # run it unpackaged in a window
npm run desktop:smoke     # boot-test the packaged app
```

It starts fullscreen (`F11` toggles it; `--windowed` starts in a window), runs fully offline, and adds FULLSCREEN and
QUIT buttons to the title and pause cards (`src/desktop.js`; browsers never see them). Building, testing, Steamworks
setup, the SteamPipe templates in `electron/steam/` and the release checklist are all in
[`docs/steam.md`](docs/steam.md).

## Controls

| Action | Keys |
| --- | --- |
| Climb / dive | `W` `S` or `↑` `↓` (`I` inverts, and it's remembered) |
| Bank & turn | `A` `D` or `←` `→` |
| Rudder | `Q` `E` |
| Boost | `Shift` (also on the ground) |
| Land | come in slow, wings level, gentle sink, onto flat dry ground |
| Taxi | on the ground: `A` `D`, `←` `→` or `Q` `E` steer; `Shift` boosts |
| Take off | on the ground: pull up (`W` / `↑`, or the touch stick up) |
| Shoot | `Space`, `J` or left click |
| Pause / music / mute all | `P` (or `Esc`) / `N` / `M` (music and mute are remembered too) |
| Relax Mode | `R` or the ☁️ Relax Mode button at the top |
| Photo Mode | `V` mid-flight, 📷 PHOTO MODE on the pause card, or `Y` on a pad while paused. The world freezes, the HUD goes and a free camera takes over: `WASD` move, `Q` `E` down / up, mouse drag or arrows look, `<` `>` or right-drag orbit around the plane, wheel or `+` `−` zoom (shown as a 35 mm focal length), `Z` `X` tilt, `Shift` faster, `F` looks (Natural, Golden Hour, Vivid, Dusk, Postcard, Noir), `B` vignette, `G` thirds grid, `L` photo album, `R` reset, `H` hide hints, `Space` / `Enter` snap, `V` / `Esc` back to the pause card. Pad: left stick move, right stick look, `LT` `RT` down / up, `LB` `RB` tilt, D-pad ←→ orbit ↑↓ zoom, `Y` looks, `A` snap, `X` reset, `View` album, `R3` hints, `B` back. Touch: drag to look, pinch to zoom, hold ⟲ ⟳ to orbit, on-screen SNAP / FILTER / ALBUM / BACK. A snap saves `landed-YYYYMMDD-HHMMSS.png` at least 1920 px wide (Steam store size) with the look and vignette baked in. The camera stays within 320 m of the plane. Every shot is also kept in the 🖼️ Photo Album (title card PHOTOS, `L` in Photo Mode, or tap the print): the newest 40, on this device (IndexedDB), to view large, save again or delete (`src/gallery.js`). Tuning: `src/photomode.js` |
| Controls menu | 🎮 CONTROLS on the title and pause cards lists every key, controller button and touch gesture, grouped (flying, modes, Photo Mode, controller, touch, planes). The title card keeps a one-line tip. Edit the list in `src/controls.js` `SECTIONS` |
| Boss Book | **📖 BOSS BOOK** on the title and Game Over cards: Boss Rush on top, then a page per boss you've beaten |
| Boss Rush | in the Boss Book: **SPRINT · 10** (after 10 bosses beaten) or **MARATHON** (after 15); on the Game Over card RUSH AGAIN, or FREE FLIGHT to leave it |
| Campaign | **📖 CAMPAIGN** under TAKE OFF: a chapter map. Each chapter's land is washed out; flying over it paints it back (the brush never stops), packs of eraser gremlins pop up on painted land and scrub it out again (shoot them; the meter never drops below the last 25% step), every 25% of the meter opens an objective (each splashes more paint), and the 4th one done wakes its boss, beat it to clear the chapter (up to 3 stars). All 8 chapters are built: Autumn Woods, Frozen Peaks, Volcano Land, Tropical Archipelago, Neon Grid, Sky Islands and The Moon, then chapter 8 is Grumbleglobe itself (no painting, the planet fight straight away). Beating it plays the ending: a calm flight home to the Meadowlands under the credits, THE END, and the Rainbow Restorer paint in the Hangar. On the Game Over card NEXT CHAPTER / RETRY CHAPTER, or FREE FLIGHT to leave it |
| Daily Flight | on the title card: the 📅 DAILY FLIGHT boarding pass (`Tab` to it and `Enter`, or `Y` on a pad); on the Game Over card the second button switches between a Daily Flight and a free one |
| Fly again | on the Game Over card: the FLY AGAIN button, or `Enter` / `Space` (after 1 s, so a stray shot can't skip the card) |
| Continue | on the Game Over card, once you got past the first zone: the CONTINUE FROM *ZONE* button, or `C` (same 1 s lock) |
| Stunts | quick double-tap (two short taps, not a hold) `↑`/`W`: **Immelmann** (half loop + roll, you turn back and climb) · `↓`/`S`: **Split-S** (roll + pull through, you turn back and dive; needs 45 m below you) · `←`/`A` or `→`/`D`: **barrel roll** that slides you sideways, and nothing can hit you mid-roll. Holding a key to steer and pressing it again won't trigger a stunt |
| Touch | drag a finger anywhere to steer; BOOST / FIRE buttons on the right; flick twice the same way for the same stunts (a flick is a quick push: 80 px within 220 ms, so a slow wide steer never triggers one); on the ground the stick steers, and pushing it up takes off |
| Gamepad | any standard controller or a Steam Deck: left stick flies (up climbs, like the touch stick; `I` or View inverts), `LB` `RB` rudder, `RT` or `A` shoot, `LT` or `X` boost, a push of the right stick is the stunt that way, the D-pad steers and double-taps like the arrow keys. On the cards, `A` starts the run, flies again or resumes, `Start` pauses, `B` resumes, `Y` continues (on the title card `Y` starts the Daily Flight); on the ground, pull the stick up to take off. A hit gives a short rumble (harder for bigger hits), a crash a long one. Unplug it mid-flight and the game pauses. Mapping and deadzones: `PAD_*` in `src/input.js` |

## What's in it

**Landing** (`src/player.js`): it's in the name. Touch down gently on flat dry ground and you land instead of
crashing: sink under 7 m/s, wings within about 25° of level, nose not pointed steeply down, and not mid-stunt. Come
in too hard, too steep or too banked, or hit water or a wall, and it's still a crash. Every touchdown kicks up dust
and gets a grade: **BUTTER!** (200 pts, with golden sparks and a chime), **Nice landing!** (80), **Firm landing.** (40) or **That counts.
Technically.** (10). Points only pay after 15 s in the air since your last touchdown or respawn, so no hopping for
cash. On the ground you roll out to taxi speed; steer with roll or yaw, `Shift` boosts, shooting still works, and
pitch down and stunts do nothing. **Pull up to take off**: the plane speeds up and lifts off at about 31 m/s. Roll
off an edge and you're flying again; roll into a steep slope, a building or the sea and you crash. Metropolis roofs
and streets are fair game, and landing works in Relax Mode, so you can park somewhere nice and enjoy the view.
Ghost Mode skims the ground instead of landing. The first time you're low, slow and level over good ground (or nearly
land but crash), the game gives you a one-time tip.

**Pull-up warning** (`src/pullup.js`): the game looks 0.5–2 s ahead along your straight flight path. If the ground or
the sea is less than 1.5 s away, a soft red glow lights the bottom edge of the screen and a quiet beep sounds (faster
and a little higher under 0.8 s). No text, no flashing: the glow starts faint and grows to full strength as impact
gets to 0.5 s away. It stays quiet while you glide in to land on ground you could land on (the same flat, dry rule
the landing uses), but a slope, a wall or the sea behind that strip still warns. Level flight into a hillside and
a glide onto the sea warn too. It's off on the ground, while dead, in god mode and Ghost Mode, for the 3 s after a
respawn, and for the grace moment after the world changes (the terrain lifts you then anyway). Pull out with
less than 8 m under you and it's a **Close shave! +25** (at most once every 15 s; in Relax Mode it's bragging rights
only). It doesn't see cave roofs, and because it looks straight ahead,
weaving low over hills can warn late.

**Flying feel:** boost lasts 4 s from full and refills in 5 s, and pressing it goes *whoosh*. The wind gets louder
the faster you go. Your bullets hitting an enemy make a bright *tick*, getting hit still makes the crunch, and
kills and shot-off parts pop a floating "+N" where they happened. The camera jolts when you take damage and shakes
harder when you crash.

**Procedural world** (`src/world.js`, `src/terrain.js`): an infinite, chunked terrain built from seeded simplex noise. It has
ridged mountain ranges, mesas with sheer cliff walls, stepped terraces, river canyons, rock pinnacles, open sea with
islands, and beaches, deserts, forests and snow caps. In Hollow Peaks, big tunnels are bored clean through the
mountains. In Metropolis, the land is cut into a street grid of skyscrapers (`src/city.js` draws them). Chunks build
nearest-first and stream in as you fly.

**Shoot the ground, dig a hole** (`src/world.js`, `src/terrain.js`): every bullet that hits the ground blasts a crater
13 m wide and 4 m deep, with a fountain of dirt and a thump. Keep firing at the same spot and the pit grows fast (about
20 hits for a 38 m deep hole, up to 45 m deep and 45 m wide). Strafe across the ground and you plough a trench. Pits
are scorched brown, trees and props in them get blown away, and a pit dug below sea level fills with water. In Crystal
Caverns the roof stays where it is, however deep you dig.

**Thermals** (`src/thermals.js`, `THERMAL`): in Canyon Country and Volcano Land, columns of warm air rise off the hot
ground, shown by a slow spiral of dust (ash and dim embers over the volcanoes) widening from a little dust devil into a
loose funnel, two faint shimmer ribbons and, in the canyons, hawks circling at the top. Fly in and the air carries you
up hard (55 m/s at the core, easing in and out, nothing at the edge or near the top); stay in 1.2 s for "+10 Riding the
thermal!", once per column. Each one lives a while: it's born as a small, faint dust devil, grows into a 420 m column
over about 9 s (its lift growing with it), wanders across the ground, then thins out and fades over about 9 s, and
another is born ahead. They never stand within 120 m of a fire geyser, and the air goes still during a boss fight.

**Sky traffic** (`src/traffic.js`, `TRAFFIC`): every land has friendly craft drifting through it, up to 4 at once near
your height, appearing 450 to 900 m ahead every 5 to 12 s: airliners crossing your path (spinning fans, blinking nav
lights, shimmering contrails), hot-air balloons drifting with the land's wind (striped envelopes that breathe, burners
that flicker and roar), and airships cruising their own way (turning propellers, lit gondola, waving banner). The
Crystal Caverns get glowing lantern balloons kept between floor and roof, the Sunken Reef little yellow submarines
trailing bubbles, and space shuttles with engine flames and silver airships. They aren't enemies: bullets pass through.
Fly within 30 m of one without touching it for "+5 Close pass!" (once per craft). Bump one and it's mild: no damage,
you're nudged off sideways or up (never down), lose 15% speed, and the crew apologises. New craft hold off during a
boss fight, and they go once 1.4 km away.

**Wind rivers** (`src/windrivers.js`, `RIVER`): every open-sky land has streams of fast air, up to 2 at once, each a
winding 1 km course crossing your way 350 to 750 m ahead at about your height (always 55 m+ above the ground): a faint
tube of flowing streaks with a brighter core and wisps spiralling down it (bright solar wind in space; none in the
caves or on the reef), kept faint so it never crowds the sky. Fly in heading its way and it carries you along, up to
52 m/s extra at the core with a gentle pull (up to 7 m/s) back toward its middle, eased in and out, nothing against
the flow, at its rim or its ends, never touching the controls. Ride it 1.5 s for "+5 Riding the
wind!" (once per river). Each lives 45 to 80 s, fades in and out, and none starts or pushes during a boss fight.

**Twisters** (`src/tornadoes.js`, `TWISTER`): in the Dune Sea a big tornado roams the dunes: a 480 m funnel of sand
that snakes and bends, streaky walls and a dark core turning at different speeds, a churning dust skirt at its foot,
rocks, cactus bits and tumbleweeds whirling round it, only a faint dust haze overhead (no storm cloud) and a low rumble as you come near. It
spins up ahead, roams at 11 to 17 m/s (turning back your way if it strays over 700 m off), lives about a minute, dies
down, and another spins up 8 to 16 s later. Fly into it and it carries you round and up, spinning, then throws you out
hard (120 m/s at first, +20 "Flung by the twister!", once per twister; it can catch you again after 4 s; you keep the stick). Lure an
enemy through it and it whirls it round and flings it out falling (+15 "Twister toss!"), and the crash is your kill.
Bosses, their guards and anything on the ground or in the water are left alone, and while a boss is up it catches
nothing new (you and the boss's helpers included). Developer menu: Cheats & tools, 🌪 Twister ahead.

**Assets** (`src/models.js`): 80+ low-poly props built from primitives and drawn with one `InstancedMesh` per type per chunk.
They include pines, round trees, birches, palms, dead trees, cacti, bushes, rocks, houses, windmills, lighthouses, castle
towers, moai heads, pyramids, boats, buoys, floating islands, hot-air balloons, plus the themed ones: mushrooms,
crystals, lollipops, donuts, gnomes, traffic cones and giant rubber ducks. Farms bring apple trees, flowers, hay bales,
sheep, cows, scarecrows, wells and barns. Elsewhere there are logs and tents, tumbleweeds and totem poles, snowmen and
igloos, beach parasols and sandcastles, icebergs, whales and sailboats. The countryside gets picnic tables and
tractors, the desert camper vans, the snow ski lifts. Landmarks include ferris wheels, stone circles, ruins, radio
towers and the odd lonely gas station. The city brings its own: cars, taxis and buses that stay in their lanes,
street lamps, traffic lights, park trees, benches, fountains and statues, and on the roofs water towers, billboards,
antennas, helipads, spires on the tallest towers and cranes on building sites.

**Enemies** (`src/enemies.js`): angry drones, spiky balloon mines, a seagull gang, bee swarms, orb-spitting UFOs, ad
blimps that drop "special offers", zapping sky jellyfish, grumpy ground cannons, Rival Pilot Gary (strafing runs), grumpy
storm clouds, and evil top-hat pigeons. Harder types unlock as your score grows.

**Ace squadron** (`src/aces.js`): every 3 new lands you reach by flying objectives, 10 s after you arrive, the Sour
Kestrels come hunting: Captain Vinegar, Lieutenant Gripe and Lieutenant Huffle, three named aces in a V with coloured
trails and a squadron bar. They close in from behind, break into attack runs (the leader straight in, the wings
scissoring in from each side) firing short bursts, pull away, regroup and come again. Down one and the others get
angry (faster). All three down pays a squadron bonus (score only, never coins); after 75 s the ones left fly home.
Each visit they're tougher: more hull, faster, quicker on the trigger, longer bursts (tuning in `ACES`). Regular
enemies hold off while they're up, and they never come in Relax, a Boss Rush, a campaign chapter, Hold The Line, a
boss fight or the Prism Vault. Dev menu: **🛩️ Ace squadron now**. Enemies spawn in a narrow cone straight
ahead of you and carry a small red marker, so you see them coming. Five of them have their own trick:

- **Umbrella Goon:** bullets bounce off its umbrella. Circle round and shoot it in the back.
- **Grudge Rock:** a mossy boulder off a floating island, with a flower on top and a very cross face. It takes 4 hits,
  then breaks into 3 small, fast Grudge Pebbles that dive straight at you. They don't break any further, and they puff
  instead of exploding.
- **Sniper Owl:** a red line means it's aiming. 1.5 s later it fires where you'll be. A stunt or a sharp turn
  (35° or more) breaks the lock. Never more than 2 at once.
- **Kite Twins:** two kites joined by a long string, and the string hurts (33 hull). They keep pace about 110 m
  ahead of you, and every 7 s or so the string blinks red, then they snap it across your path. Go over or under it,
  barrel roll through it, or shoot one kite to snap the string. Only one pair at a time.
- **Clingy Moth:** it latches onto your wing and drains your boost and hull. Any stunt shakes it off.

**Land enemies** (TYPES `lands` in `src/enemies.js`) only turn up in their own land, and every land has at least
one (Grumbleglobe has its Grumblings). Each uses one of three shared moves (TYPES `act`): **swoop** (like Ember Bats),
**ambush** (like Magma Spitters) or **charge** (like Comet Chargers), with its own model, colours and numbers:

- **Ember Bats** (Volcano Land): basalt bats with glowing lava veins, in threes. They circle ahead of you trailing
  sparks; one at a time stops, shivers and chirps, then swoops into you (12 hull).
- **Magma Spitter** (Volcano Land): a lava mound that hides under the lava (bullets do nothing; a bubbling ring
  gives it away), heaves up within 420 m, its cracks glow, then it spits a fan of 3 fireballs where you'll be and
  sinks again. Shoot it while it's up; its glowing mouth is the weak point.
- **Comet Charger** (Low Orbit, Meteor Belt, Gas Giant, The Moon): a rock with a cyan thruster and one red eye. It
  holds a spot off to one side ahead of you; when its thruster and eye swell (1.1 s, a rising hum) it locks on to
  where you'll be and charges at 150 m/s (24 hull). Turn or climb when it lights up. Also in Planet Pebble and Ringworld.
- **Swoopers** (in threes or fours; one at a time puffs up, then dives into you): **Flying Squirrels** (Meadowlands,
  Autumn Woods, Giant's Garden, Ringworld, Lost Temple; 12 hull; tail-shy: they only dive from in front, a dive commits 35 m out so
  a hard turn or roll makes it overshoot, and one on your tail for 2 s, or any stunt, makes it tumble off and come back
  round in front, harmless on the way), **Hail Sprites** (Frozen Peaks, Hollow Peaks, Stratosphere;
  10 hull), **Crystal Bats** (Crystal Caverns, Alien World, Haunted Hollow; 2 hits each, 12 hull), **Glitch Bugs** (Metropolis, Neon
  Grid, Blockland; 12 hull).
- **Ambushers** (hide under the ground, a glowing ring gives them away, pop up and spit a 3-shot fan; safe from
  bullets while under): **Spore Popper** (Mushroom Forest, Alien World), **Sand Noodle** (Canyon Country, Dune Sea,
  Salt Mirror, Mars), **Gumdrop Popper** (Candy Kingdom).
- **Chargers** (glow and hum, then ram where you're going): **Icicle Lancer** (Frozen Peaks, Hollow Peaks; 26 hull),
  **Swordfish** (Tropical Archipelago, Sunken Reef; 24 hull), **Dragonling** (Princess Kingdom, Cloud Kingdom, Sky
  Islands; 24 hull, two at most).

**The journey** (`src/zones.js`): every 3 completed objectives you fly on into a new zone with its own landscape,
colours, props, sky, weather and music mood. There are 30, in order:

- Meadowlands → Autumn Woods (falling leaves) → Canyon Country → Dune Sea (blowing dust) → Frozen Peaks
- **Hollow Peaks:** huge mountains and deep canyons, with tunnels clean through the rock. They're 56–90 m wide,
  up to 68 m tall and open at both ends, so you can fly in one side and out the other. The roof is solid: hit it
  and you crash. Your altitude readout measures to the tunnel floor while you're inside.
- **Crystal Caverns:** a real cave. A rock roof with stalactites hangs over everything, the lakes glow, and glowing
  mushrooms and stalagmites grow on the floor. Hit the roof and you crash.
- Volcano Land (lava seas, falling ash) → Tropical Archipelago
- **Metropolis:** a city at golden hour. Wide avenues every few blocks, narrower streets and alleys between them,
  towers up to about 330 m downtown, parks, plazas, and a harbour. The buildings are solid: fly into a wall and you
  crash, and your altitude readout measures to the roof under you. Ghost Mode puts you on the roof instead. No stone
  arch objective here (it doesn't fit down a street), but crop dusting down an avenue is fair game.
- **Sunken Reef:** you fly underwater. Coral, kelp, fish schools and shipwrecks on a colourful seabed; boats and
  whales float on the glowing surface above. The surface is the ceiling: it holds you a few metres under it instead
  of crashing you.
- **Giant's Garden** (everything is 3× bigger) → Mushroom Forest
- **Neon Grid:** synthwave. Pointy black mountains, glowing magenta-to-cyan grid lines, and a striped retro sun on
  the horizon.
- **Princess Kingdom:** pink fairy-tale castles, heart-shaped trees, unicorns, pumpkin carriages and falling petals.
- Candy Kingdom → **Blockland** (the ground is made of 24 m blocks, the trees are cubes) → **Salt Mirror** (a nearly
  flat salt plain under a sheet of shallow water, pastel sky)
- Sky Islands
- **Cloud Kingdom:** a soft white cloud sea below, and floating islands with cloud skirts, more of them than in Sky
  Islands. Each island carries a centrepiece: a castle, a gold-domed temple, a golden gate, a giant harp, a rainbow arch,
  a sky lighthouse, a winged statue or a balloon dock. Floating lanterns and sleepy cloud whales drift past, and it
  snows feathers. Every objective type works here.
- Stratosphere (above a sea of clouds) → Low Orbit (Earth below, black sky) → Meteor Belt (asteroids you can shoot
  apart)
- **Gas Giant:** no ground at all. Stripy cloud decks scroll far below, and a huge ringed planet hangs in a hazy
  orange sky.
- **Grumbleglobe:** a small, grumpy planet hangs in black space, and the whole planet is the boss. You meet it the
  moment you arrive (see "The world boss" under Bosses).
- The Moon (craters, Earthrise) → **Mars** (red canyons, dust, two tiny moons)
- **Planet Pebble:** a planet so small the ground visibly curves away toward a close horizon (`src/curve.js` bends
  every vertex down by its squared distance from the camera; gameplay stays flat).
- **Ringworld:** you live on the inside of a ring. The ground curves **up** on both sides across one axis and stays
  flat along it, and the far side of the ring arches overhead.
- Alien World.
- **Haunted Hollow:** back down to Earth at twilight. Crooked trees, fireflies and the **Lantern Tree**: a huge friendly
  tree whose hollow trunk you can fly through (+30), glowing pumpkin lanterns swinging from its branches and a band of
  friendly ghosts circling its crown (buzz one for +10 "Boo!", up to 3). The trunk is solid. (`src/hollowtemple.js`)
- **Lost Temple:** jungle ruins and the **Temple of Rolling Stones**: a stepped temple wrapped in swaying vines. Its
  shrine's stone face lights up and rolls great stone balls down the stairs and along a long causeway towards you, into
  a pit. Fly through the shrine for +30, slip past a rolling stone close but clean for +15. Temple and stones are solid.
  Then it loops for lap 2.

The current zone and how many objectives until the next show under your rank. Random world changes still happen inside
a zone, but can't break its identity. To add or change a zone, see [`docs/zones.md`](docs/zones.md).

**Music** (`src/music.js`): a calm soundtrack synthesised live in WebAudio, no audio files. There are 9 moods:
`day`, `dusk`, `dream` and `space`, plus `frost` (Frozen Peaks), `deep` (Crystal Caverns, Sunken Reef), `ember`
(Volcano Land, Grumbleglobe), `retro` (Neon Grid) and `wonder` (Mushroom Forest, Candy Kingdom, Alien World). Each mood starts on
its signature sound, then the music moves in sections of 4 chords. Every section picks a new chord progression (each
mood has 3–4), a new top layer (plucks, a soft arpeggio, a little call-and-answer melody, a pulsing bass, or just
pads), a new pad colour and a slightly different brightness. Now and then it steps to a nearby key, and the next
section usually steps back home. So it doesn't loop, but it stays the same mood. `N` toggles the music, and the game remembers your choice.
The title card has its own tune (`menu`, kept apart from the lands' moods), warm and unhurried, that starts on the first key, click or tap (browsers keep
sound off until then; the desktop build plays it at once). Take-off, and the 🏠 MAIN MENU button, fade one into the
other. Menu buttons tick softly when pointed at or focused and make a gentle press sound when chosen (`M` mutes them).

**Hidden finds** (`src/finds.js`): for explorers. Every minute or two a rare find waits off your line, 400 to 600 m
ahead and 90 to 220 m to one side: skimming the ground in a dip, tucked just behind a peak (the mountain hides it until
you go round), or 200 to 300 m up in the sky. A faint twinkle gives it away from afar, and within 150 m a soft chime
pings faster and higher as you close in, on the side it's on. A **hidden coin** pays +120, refills boost and patches 20
hull; a **lore note** (a little paper plane) pays +150 and opens a short card, "Lore n/12" (no pause; tap it to fold it
away). The last of the 12 notes only turns up once you've read the other 11. Notes read and coins found are remembered
between visits and shown on the title card.

**Switch gates** (`src/switchgates.js`, `GATE`): a rare find in lands with ground (not the caves, the reef, space or
the tiny planets): the first comes 4 to 7 minutes into a land, the next 12 to 18 minutes later, 3 a flight at most. A
huge stone bastion (230 m wide, 96 m tall, in the land's own rock) stands 700 to 1000 m ahead with a round vault door
in a carved facade: two giant stone guardians with glowing staffs whose heads turn to watch you, braziers, banners and
two waterfalls. A small carved switch is hidden on the rock (high on a side, up top by a boulder, or under a ledge on
the front); its gem breathes teal and glints, and a faint trail of rune tiles runs from it across the rock to the door.
There's no light column. Shoot it for "+15 Hidden switch!": a pulse races down the trail, the carved rings around the
door spin, the guardians' eyes blaze, the ground shakes and the door's eight petals spiral back into the rock. Inside
is a lit hall: stone arches, crystals in three colours, stalactites, a glowing water channel, murals that light up in a
wave and drifting motes, with three big rune rings in a gentle weave (+10 each, a near miss counts). Thread all three on one
run and the gold coin by the far door is yours to fly through (1 hangar coin); out the other end is "+50 Secret path!".
A gate pays once and a flight's gates pay at most 2 coins. Unlike a secret portal it isn't earned: you just have to spot
it. The rock, the guardians, the arches and the shut door are solid (a bump costs a little hull and shoves you clear).
No new gate during a boss fight. Developer menu: Switch gate.

**Lost baby planes** (`src/babies.js`, `BABY`): once in each land, 40 to 80 s in, a tiny lost plane hides 450 to 650 m
ahead and 140 to 240 m off your line: in a field, perched on a hill, bobbing on the water, or floating in the sky where
there's no ground. It hops, looks around, flutters, its propeller coughs out puffs and a "?" bubble bobs over it; within
260 m it cheeps (faster the closer you are) and within 200 m the HUD notices. Fly within 20 m and it joins you (+20):
its woven nest appears 1000 to 1350 m away with a big mama plane circling over it, trailing puffs, and a pink HUD chip
points home. The baby flies beside your right wing, weaving a little, at up to 62 m/s (you cruise at 44): boost far ahead and after 2.5 s more
than 200 m away it's lost, circling and crying where it is, and the chip points back to it. Bring it within 50 m of the
nest for "+150 Home safe!" and a hangar coin (at most 2 coins a flight; later rescues pay points only); the family loops
together and flies off. No new baby during a boss fight. Developer menu: Lost baby plane.

**Secret portals** (`src/portals.js`): earned by real play, up to three a flight. Beat a boss, or finish three objectives in one
flight (never in Boss Rush or Flight School, and never from the developer menu's Complete), and a few seconds later a
glowing violet ring opens somewhere hidden ahead for 90 s; it hums as you close in. Fly through it to the **Prism
Vault**: 22 rainbow crystal prisms weaving between crystal spires over a glowing floor, while the world outside holds
still. A "3, 2, 1, GO!" countdown and a long run-in come first, the first prisms weave gently, then 32 s are on the
clock; the HUD's marker and arrow point at the next prism, and the world's objective card steps aside. Prisms pay +25
score each and never hangar coins. A **clean clear** (every prism, no bump) adds +400 and exactly **three hangar
coins**, shown big in gold before you leave; touching the floor or a spire, running out of time or straying off the
course sends you back with the prisms' score only. Either way you come out at the ring, heading the same way.

Once a portal is used or missed, another boss or five more objectives earn the next, up to three a flight, and each
opens a harder trial with its own ring colour: the **Prism Run** above (violet, 3 coins), the **Needle Run** (pink: 18
smaller prisms on a quicker, narrower line with spires closer in, 30 s, 3 coins) and the **Corkscrew** (gold: 20
prisms on a spiral, side to side and up and down, 30 s, 4 coins). Coins still come only from clean clears, so a flight
pays at most 10. The developer menu can jump straight into any trial.

**Hangar and Lore shelf** (`src/hangar.js`): two buttons on the title card (and the Game Over card). The **Hangar**
spends hidden coins on planes, each a sidegrade with its own low-poly shape and factory paint: Sky Pup (free,
balanced), Dart (3 coins: +8% speed, boost refills 15% faster, 90 hull), Bumblebee (7: 125 hull, mends 25% faster, 6%
slower, boost drains 10% faster) and Twin Hornet (12: +12% fire rate, boost lasts 10% longer, 90 hull). Your wallet is
the coins you've ever found minus the price of the planes you own. The plane you pick is remembered and flies from the
next fresh run (at once on the title card). Above the planes, the **Paint Shop** has 13 liveries (`LIVERIES`): one per
rank, Factory Paint (each plane's own) at Level 1, then a new one each time your career-best level reaches 2 to 12
(Paper Plane, Mint Choc Chip, ... Neon Night, Phoenix and Starlight Gold, whose trim glows), plus Rainbow Restorer for
finishing the 📖 story campaign. A promotion past your best
says "🎨 New paint in the Hangar". The livery you pick paints every plane, at once, and comes back each fresh run (the
skin mutation and rainbow mode still repaint for a while). The **Lore** shelf shows every note you've read; the rest
are "???" and the last page stays sealed until the other 11 are found. Under the planes, **Upgrades** (`UPGRADES`) are
one-time buys that fit every plane, from the same wallet. The first is **Lock-on Missiles** (8 coins, `src/missiles.js`):
hold `F` (controller `Y`, touch 🚀) and a ring closes on the enemy nearest your nose (a boss first); once it reads
LOCKED, let go and one homing missile flies at it for 24 damage (a regular enemy in one hit, a big chunk of a boss). It reloads slowly (50 s,
`MISSILE.recharge`, a press too soon says it's still reloading; on touch the 🚀 button is gray with a blue ring filling round it), so it's a shot to save for something big. Without the upgrade
there is no missile, no bar and no touch button. The developer menu's Upgrades section fits it free or reloads it.
The second is **Engine Cut-off** (6 coins, `src/engine.js`): press `G` (controller `B`, touch 🔑) to cut the engine
mid-flight. The prop winds down and the plane glides: no boost, a dive builds speed, a climb bleeds it, and it always
sinks a little (`ENGINE`). Too slow and it stalls, the nose dropping on its own. Press again to restart (a one-second
cough). A touchdown with the engine off is a dead-stick landing, +150 on top of the grade; on the ground it rolls to a
stop and won't take off until you restart. A respawn, a new run or the Prism Vault always has it running.
Then the **Boost line**, three steps bought in order (each `needs` the one before; a later step reads "FIT ⛽ FIRST"):
**Bigger Tank** (5 coins, a full tank lasts 5.3 s instead of 4 s), **Quick Refill** (9 coins, an empty tank refills in
3.6 s instead of 5 s) and **Afterburner** (14 coins, boost goes 1.85× cruise instead of 1.7×, with an orange trail). Their
`mods` stack on the plane's own (`Hangar.upgradeMod`, read by `Player.boostUp`); Turbo stays at its own speed. The
developer menu's "⛽ Boost upgrades" button fits the next step free, and after the third takes all three off.
Saved in `localStorage` (`landed.hangar`, `landed.plane`, `landed.paint`, `landed.upgrades`).

**Boss Book** (`src/bossbook.js`): Boss Rush's buttons on top (kept off the title card), then a page per boss in `BOSSES`, each a locked "???" (with only a vague hint: the
sky, the sea, dry land or a land of its own) until that boss is beaten in a normal flight (free or Daily; the Trophy
Room's list of bosses beaten, `landed.achievements`, is the record; the last page, Grumbleglobe, fills with Planet
Popper). A filled page shows the boss's name, where it
lives, a line of lore (`BOOK`), how to beat it and a taunt. A new page says so in a toast.

**Boss Rush** (`src/bossrush.js`): the bosses back to back against the clock, but only bosses already in the Boss
Book, so it never spoils one. SPRINT unlocks at 10 different bosses beaten (`RUSH_UNLOCK`) and flies 10 (King Drone
and the Goose Queen, then 8 more: a sea boss and three land bosses where the book has them), MARATHON unlocks at 15
and flies every boss in the book, shuffled per run after the openers. The book's size sets a bounty tier (`PAY`): Bronze at 10
bosses beaten, Silver 15, Gold 20, Platinum 25, Legend 28. The first clear of each length at each tier pays its
bounty once in hangar coins (1, 1, 2, 2, 3; double for a Marathon; saved as `landed.rushpay`), about one Hangar's
worth in all. A Marathon's best time is kept with its length: a longer one replaces a shorter one.
The developer menu's 📖 buttons fill or empty the book for testing. Each land boss is fought in its own land and the sea bosses on open sea: in the breather between
fights (`RUSH.breather` 6 s, the zone changes `RUSH.jump` 2.5 s in) the game flies you there. No objectives, no zone
progression, no world changes and no regular enemies during a rush, and no Relax Mode. The clock only runs while a boss
is up; the HUD pill shows the boss count and the time, the BOSS DEFEATED banner the split and the next boss. Boss level
(HP +20 a level) climbs one per fight up to `RUSH.levelCap` 6, with no modifiers or twins (so times compare); a boss beaten still gives a
spare plane. Out of lives, the Game Over card says how far you got; clearing it shows BOSS RUSH CLEAR with the time,
and the best time per length is saved locally (`landed-bossrush`) and shown on the title card. Grumbleglobe isn't in it yet.

**Daily Flight** (`src/daily.js`): one flight a day, the same for everyone on the same calendar date (the player's
local day). The title card's boarding pass, tinted with the day's land, shows the date, **today's land** (a different
one each day of a 29-day cycle, never Grumbleglobe), today's best and tries, a streak of days in a row flown and the time
to the next flight. The date seeds where the flight starts, every zone's landscape, sky and decor, the order of
objective types, the boss pacing and deck, the world mutations and the objective layouts (`roll(name, fn)`: each call
site its own stream, so one roll can't shift another). Enemies and power-ups stay random. A 📅 DAILY pill sits under
the zone line while it runs. On the Game Over card: today's best (or 🏆 New best today!), FLY TODAY'S AGAIN, FREE
FLIGHT, and no Continue (one fair try each time). Saved in `localStorage` (`landed-daily`, the last 14 days); the normal
best run counts daily flights too. `Daily.record()` is where a Steam leaderboard can hook in later.

**Achievements and the Trophy Room** (`src/achievements.js`): 25 achievements on four shelves (Flying, Dogfights,
Bosses, Explorer), each Bronze, Silver, Gold or Platinum: a first objective, a butter landing (and 10 of them), a loop,
all three stunts, 10 par times, 5 objectives in a row without hints, 5 s inside a hollow mountain (anywhere in a Hollow Peaks tunnel, mouth to mouth; a second out doesn't start the count over), a first kill, 100 kills, a x3 streak, every
power-up, a meteor shot down, a first boss, 10 different bosses, every boss (Grumbleglobe too), Grumbleglobe, the carrier deck (a secret until won), 10 lands in
one flight, all 32 lands, a hidden coin, every lore note, a bought plane, every plane and 10,000 points in one flight. A gold toast
slides in at the top when one unlocks. The **🏆 TROPHIES** button (title and Game Over cards) opens the Trophy Room:
a progress ring, tier counts, and every trophy on a wooden shelf with its medal, progress bar or the day it was won;
new ones wear a NEW ribbon until you've seen them. Coins, notes and planes found before achievements existed count; hop landings (no points) don't count, and trophies
count with the developer menu in use too.
Saved in `localStorage` (`landed.achievements`). Each has a Steamworks API name: when Steam launches the desktop build,
unlocks and their progress stats (plus the best scores) go to Steam too (see `docs/steam.md`). Nothing here changes
gameplay.

**Zone postcards** (`src/postcards.js`): every land has its own painted "Greetings from" postcard (canvas art from a
small per-land recipe in `RECIPES`: sky, silhouettes, a motif, a stamp and a postmark; the same every time). The first
time you fly in a land you've never had, 1.5 s after its name card has gone, the card is yours and a small tilted copy
slides in (bottom-right; top-centre on touch) with "7/32 lands found", holds 5 s and slides away. It never pauses or
takes clicks, and it waits while a lore card, a trophy toast or a boss is up (trophy toasts wait for it too). The
**📮 POSTCARDS** button (title and Game Over cards) opens the Album: all 30 in journey order, found ones flip to a note on
the back with the day found, missing ones are a blank "?". Lands visited before postcards existed (the Globetrotter
list) are added quietly. Like trophies, postcards count with the developer menu in use; its *Show this land's postcard* previews one
without saving it. Saved in `localStorage` (`landed.postcards`). Tuning: `POSTCARD` (timings, paint size).

**World Map** (`src/worldmap.js`): 🗺️ MAP on the pause card, or 🗺️ WORLD MAP in the Postcards Album, opens a sketchbook
page with all 32 lands in journey order along a winding flight path (rows of 4, snaking; it scrolls on phones). Flown
lands are doodled in their postcard colours with their stamp, the rest are gray pencil outlines with a "?". The path
between two flown lands is crayon and marches along; the rest is pencil dots. A little plane bobs over the land you're
in (or the last one you flew). Tap a land (or use ← →) to see its landmark, how often and since when you've flown it,
and what you found there: objectives, hidden coins, lore notes (counted, never quoted) and bosses beaten. Lands with a
postcard but no log count as flown. A land you've cleared (its portal opened, or the journey has gone past it) gets a
✔, and mid-flight in a free flight its 🛫 WARP button flies you straight there (the objective under way ends; a fresh
one comes in the new land). A Boss Rush logs nothing; dev-menu flights count. The dev menu can fill or forget
the map. Saved in `localStorage` (`landed.worldmap`). Tuning: `MAP` (layout), `LANDMARKS` (names).

**Power-ups** (`src/powerups.js`): a spinning gift floats into view ahead of you about once a minute (the first after
25 s; never more than one waiting), and every boss drops one. Most last close to a minute (Time Freeze 22 s, Ghost Mode 35 s, Double
Points 70 s), shown with a countdown in the bottom-left: Bubble Shield, Rapid Fire, Triple Shot, Homing Bullets, Turbo (while you
hold boost, it's faster, 2.1× cruise instead of 1.7×, and free; it never boosts for you), Slow-Mo, Time Freeze, Double Points,
Repair Kit, Ghost Mode (can't crash into the ground), Mega Ram (huge and armoured, enemy hits do half: ram regular
enemies for 1.5× points, ram a boss for 12% of its hull and a 2.5 s daze), Tiny Ace (half size: a shot that would have
hit a normal plane whiffs past for +15, and flying within 15 m of the ground, water or a tunnel roof pays 15 points a
second), Shockwave (45 s: every 3 s, when an enemy or an enemy shot is within 60 m, a blast ring bursts out of the
plane, popping small fry, chipping bigger enemies and bosses, and wiping enemy shots in range) and Buddy Plane (40 s,
`src/buddy.js`, tuning in `BUDDY`: a wingman in mint and navy paint swoops in from behind and flies off your right wing,
turns toward the nearest enemy within 320 m that isn't behind you and, after a moment to line up, fires a pair of plain
mint tracers about once a second, each doing 0.6× your bullet damage, half that on bosses. It's a good shot, not a
perfect one: it under-leads fast movers, its aim wobbles and about a third of its volleys go wide. Its kills, points and
streaks are yours, and it's a little smaller than your plane. It banks, bobs, waggles
hello and goodbye, does victory rolls, circles overhead while you're landed or down, and climbs away when it ends).

**Progression** (`src/progression.js`): your score is XP. Each level promotes you to a new rank (Cadet Who Means Well
→ Sky Intern → … → Supreme Commander Of Up) and grants a permanent perk for the flight: more hull, faster boost
recharge, higher fire rate, longer and more frequent power-ups, harder-hitting bullets... The XP bar is under your
score, and your best run is remembered on the title screen. Every promotion also patches 50 hull ("Hull +50!").

**Lives and Game Over** (`src/player.js`, `src/main.js`): you get three planes per run, shown as hearts (❤️❤️🖤)
above HULL and BOOST in the bottom-left. Every crash costs one, whether it's an enemy, the ground or the water, and
you respawn with a full hull and a note telling you how many are left ("2 lives left…", "Last life!"). Crashes in
Relax Mode are free. Enemies hit hard (every enemy, boss and asteroid hit does 1.5× its listed damage, so four drone
rams or five UFO shots empty a fresh 100 hull), and the hull doesn't patch itself quickly: it only starts mending after 12 s without a hit, at
0.6 hp a second (the "Hull repairs twice as fast" perk doubles that). Breaking away from a boss mends it sooner and faster
(see Bosses). The real fixes are levelling up and the Repair Kit. Beating a boss earns a spare plane (+1 ❤️, up to 5;
after that the banner just says "Hangar full").
Lose the last plane and, once the explosion clears, the **Game Over** card shows your score, level and rank,
objectives and kills, and your best run (or "New best run!"). The game is paused behind it. Hit FLY AGAIN (or `Enter`
/ `Space`) for a fresh run right away, no reload: score 0, Level 1 with no perks, three lives, no power-ups, back to
the first zone on a new landscape. Found secrets stay found.

Got past the first zone (or onto lap 2)? Then the card also offers **CONTINUE FROM** *ZONE* (or `C`): the same fresh
run, but in the zone (and lap) you reached, on a new landscape. Score, level and perks still start over. That run's
Game Over card says "Continued from *zone*". The title card remembers the furthest zone you've ever reached ("🗺
Furthest: Dune Sea (zone 4 of 30)", plus the lap after lap 1). Only flying on into a zone counts: a developer-menu jump
doesn't by itself, but flying on from where it put you does.

**Bosses** (`src/enemies.js`, `src/bossmoves.js`, `src/objectives.js`): a crowned boss shows up after every 4 to 7 completed objectives
(a fresh random gap each time). There are 15, drawn from a shuffled deck so you meet them all before any repeats:

- King Drone the Unpleasant: hops from throne to throne behind a ring of minion bodyguards, and sometimes yells
  CHARGE and sends them at you.
- Her Royal Honkness the Goose Queen: head-on jousts, dropping golden eggs as she passes.
- The Mothership: blinks to a new spot (a green disc marks it first), fires orb shotguns, and once ENRAGED, a tractor beam.
- Thunderclaus: looms high up ahead of you and calls down lightning where you're going. Each strike is marked first by
  a yellow ring under the cloud, a yellow ring where the bolt lands and a thin pale line between them. Don't fly
  between the rings.
- Baron von Blimpenstein: bombing runs across your path. Don't fly under him. Shoot the gondola.
- Empress Wobblina: swims in pulses, leaves stingers floating behind her, and fires rings of goo with a safe hole in
  the middle.
- Gary Prime, Gary's dad: flies alongside you as your mirror. Hold the trigger 1.5 s and he rolls out of the way, so
  use short bursts. Shoot the propeller.
- Queen Bee-atrice: darts around inside a shell of bodyguard bees. Pop the shell and she's exposed.
- Don Pigeone the Godfeather: sits on a perch, sends "associates" and air mail rings, and moves house when you hit
  him too often (or you wander off).
- Steven the Seagull Overlord: circles high, then dive-bombs (a shadow ring warns you). Dodge and he faceplants. A hit
  steals your boost.
- The Mother of All Spiky Balloons: guarded by a spinning ring of mines. Find the gap. Mind the spike nova.
- Fort Grumpington (a ground boss; never in space): a stone fortress with four corner towers and a grumpy keep. Its
  tower cannons share an 8-orb volley and the great mortar on the keep lobs shells at marked rings, then the mortar
  sinks into the keep and the portcullis drops while it ducks. Shoot the tower cannons off (3% each, a smoking ruin
  left behind) and the mortar (down to one sad shell). Fires break out at 2/3 hp; at 1/3 a wall top falls.
- HMS Overkill the aircraft carrier (a sea boss; only where there's open water): a 230 m ship that steams along the
  sea with six deck guns (broadsides), flak shells lobbed from the guns that burst into smoke at marked grey spheres,
  a rattling island gun, and Deck Fighters launched two at a time off its bow catapults (four up at most), which hunt
  you like Gary. Its hits are light (6 a shell, 7 a flak burst, 3 the island gun, 15 a bump). It has 300 hp and a
  long health bar: each deck gun breaks after 6 hits (4% of the hull), leaving a smoking wreck, and the bridge is the
  weak spot. Its hull is solid: fly into it (or dive through the deck) and you're bumped up over the deck. It looks the part: a two-tone hull with its number (07), a painted flight deck with
  an angled landing deck, catapults and parked jets, an island with a funnel that smokes, radars, blinking lights and
  a flag, and a foaming wake. It also hides a secret (docs/secrets.md has the spoiler).
- Magmadora, the Molten Noodle (Volcano Land's own boss; the deck brings her only there, and first there once the two
  openers are done): a 90 m lava serpent of basalt plates over a glowing belly. She hides under the lava, where bullets
  do nothing. 2 s before she breaks, a ring on the lava marks where she'll come up: 150 to 330 m ahead of where you'll
  be and never within 140 m of you, on the other side of your path each time, so she circles round you. She bursts up
  to about your height and rears there for 5 s, swaying, head turned to you: a big target. Her jaw opens and her
  throat glows before each throw, a fan of 3 fireballs (5 enraged) and a lob of 3 lava bombs (5 enraged) in turn; the
  bombs burst where red spheres warn, in a line across your path. Then she throws herself into a loop the loop at you
  and dives back in, her body following through the loop, and hides again. Her body hurts (20) and can be shot while
  it's up. The two gill frills behind her head (each one shot off is one fireball and one bomb fewer) and the ember on
  her back are the weak spots. 115 hp, 16 a fireball, 12 a bomb.
- Glacierra, the Aurora Ray (a lead boss of the cold lands: Frozen Peaks, Hollow Peaks and the Stratosphere; the deck
  brings her only there, and first there once the two openers are done): a giant ice manta trailing aurora webbing.
  Every attack is a shard fan: for 1.1 s (1.8 s the first time, with a tip) she stops flapping, glows, and rolls her wings into the fan's plane. Wings
  level fire a flat fan (climb or dive out of it); wings on edge fire an upright one (turn aside). A fan is 7 shards
  over 0.9 rad, 14 a shard, and each shard that hits also frosts a third of your boost tank. Enraged, a second fan in
  the other plane follows. The crystals on her wingtips are weak spots: each one shot off means two shards fewer a fan
  (3 at least); the green core on her back is the other. 95 hp.
- Pharaoh Scarabus, the Sun Beetle (an orbiting boss of the desert lands: Canyon Country, the Dune Sea, the Salt Mirror
  and Mars; the deck brings it only there, and first there once the two openers are done): a giant golden scarab
  carrying a sun-disc. Most attacks are a volley of 5 orbs (8 each) at where you're heading. Every 3rd attack two mirage
  copies shimmer in instead (for 8 s, 10 enraged): sand puffs on its spot and that spot turned 0.6 rad either way around
  you, and the real one takes any of the three. The mirages copy its volleys with fake orbs that do nothing, and the
  boss arrow and marker hide while they're up. Only the real one casts a shadow on the ground (a tip says so the first
  time), and one hit on the real one pops the mirages. Its horn is breakable (a volley is 3 orbs without it, and it costs it
  4%); the sun-disc is the weak spot. 95 hp.
- Lady Hootrude, the Harvest Owl (an orbiting boss of the woods lands: Autumn Woods and Giant's Garden, not the
  Meadowlands where a run begins; the deck brings her only there, and first there once the two openers are done): a
  plump autumn owl. She starts sitting on top of a giant autumn oak and takes off with a hoot and a burst of leaves
  when you come within 260 m, when you hit her, or after about 2 s (no attacks while she sits; no oak over water or under
  a roof). In flight she beats her wings a few times, then glides, banks into her turns and keeps her eyes on you; her
  shadow follows her on the ground. Most attacks are a volley of 5 acorns (9 each) at where you're heading. Every 3rd
  attack (every 2nd enraged) she stops and rears up instead: wings raised high in a V, leaning back, talons forward,
  chest glowing, leaves swirling, for 1.2 s (1.8 s the first
  time, with a tip; 1 s enraged). Then she beats a band of leaves at where you'll be: 70 m wide, 30 m tall, half width
  as it leaves her and full width by 120 m. It doesn't hurt, but if it reaches you it shoves you flat along its travel
  (45 m/s, fading within about a second, roughly 20 m of drift; half of any part straight back against your nose, so
  a head-on gust blows you aside rather than stalling you) and costs 8 m/s of speed: turn aside or climb or dive
  out of it. Once a gust, never up or down, never while you're landed or under 15 m off the ground, and never toward a
  hill or a wall. Her two ear tufts are breakable: a gust is 56 m wide and shoves 32 m/s with one gone, 42 m and 22 m/s
  (and no speed lost) with both (each costs her 4%). The glowing chest is the weak spot. 95 hp.
- Count Ribbiton, the Toadstool Toad (a ground boss of the mushroom lands: Mushroom Forest and Alien World; the deck
  brings him only there, and first there once the two openers are done): a huge, squat, warty old toad with heavy brows, a gold
  monocle on a chain and two glowing toadstools growing out of his back (his crests). He starts on top of a giant glowing toadstool (none over water or under a roof)
  and hops off when you come within 260 m, when you hit him, or after about 2 s. Then he bounds after you across the
  ground: a crouch (0.35 s), then a hop of up to 220 m onto dry, gentle, roofless ground on a ring round where you're
  heading, its arc 30-70 m high (higher only to clear a hill on the way), with a squash, a thud and a puff of spores as
  he lands; he sits 1.6-2.4 s between hops (1.1-1.6 s enraged) and stops following beyond 700 m. He only attacks sitting:
  most attacks are a volley of 4 spores (9 each) at where you're heading. Every 3rd attack (every 2nd enraged), when
  you're within 200 m and in clear line, his throat swells pink for 1.2 s (1.6 s the first time, with a tip; 1 s
  enraged) and a faint pink line shows where the tongue will go (aimed at where you'll be, locked for the last 0.35 s);
  then the tongue lashes 230 m out along it: 18 hull and 10 m/s of speed if you're on it. His shadow follows him on the
  ground. Each crest he loses (2 hp, 4% of his hp) takes a spore off his volleys (3, then 2); his throat sac is the
  weak spot. 95 hp.
- Duchess Brûlée, the Castle Dragon (an orbiting boss of the castle lands: Princess Kingdom, Candy Kingdom and Cloud
  Kingdom; the deck brings her only there, and first there once the two openers are done): a grand pink-and-lilac
  dragon with scaled flanks, gold spines and collar, curled pearl horns, membrane wings and a heart-spade tail. She starts
  lying on top of a tall castle tower themed for the land (stone and roses, wafer and frosting, or white stone on a
  cloud bank when there's no dry ground under her; none under a roof) and takes off with a roar and a puff of stone dust
  when you come within 260 m, when you hit her, or after about 2 s. In flight she beats her wings, glides, banks into her
  turns and keeps her head on you; her shadow follows her on the ground. Most attacks are a volley of 5 bonbons (9 each)
  at where you're heading. Every 3rd attack (every 2nd enraged; or the next one, if you were too far off or landed),
  when you're within 260 m and not landed, she hovers, back-beating, and a line of sparkles lies across your path where you'll be, at your height, for 1.3 s (1.9 s the
  first time, with a tip; 1 s enraged; it follows you until the last 0.4 s). Then she rakes fire along it: the flames
  sweep the 180 m line from her end in 0.9 s, 16 m tall and 8 m deep, and the curtain burns for 1.2 s more. 20 hull if
  you're in it; climb or dive off the line and it's a dodge (+25, and she's dazed for a moment). Each horn she loses
  (2 hp, 4% of her hp) shortens the flames: 130 m lingering 0.7 s with one gone, 90 m and no linger with both. Her
  glowing belly is the weak spot. 95 hp.
- Grandma Atolla, the Island Turtle (a sea boss of the Tropical Archipelago; the deck brings her only there, and first
  there once the two openers are done): a sea turtle so old that an island grew on her domed, barnacled, mossy shell,
  with three palm trees, a driftwood beach hut with a lit lantern, and seaweed hanging off the rim. Like the carrier she
  appears on open water ahead and never leaves it. She starts asleep, head and flippers in and low in the water, gulls
  circling her palms, so she looks like one more island; she wakes with a bellow and a splash when you come within
  260 m, when you hit her, or after 2.5 s, and the gulls fly off. Then she paddles the surface (slow power strokes of her
  big front flippers, a foam ring round her, a bow wave and a wake), keeping about 150 m off you and steering round
  islands, her head following you. Most attacks are a volley of 5 coconuts (9 each) from her palms. Every 3rd attack
  (every 2nd enraged; or the next one that fits), when you're within 340 m and under 160 m over the sea, a pale foam
  ring 80 m across opens on open water where you're heading and she rears up for 1.4 s (2 s the first time, with a tip;
  1.1 s enraged). Then she dives (she can't be hurt under the water) and the sea in the ring spins for 3.2 s: a plane
  inside it and under 70 m is pulled in toward the middle (up to 18 m/s), round it (9 m/s) and down (11 m/s), all
  fading with height and toward the rim. Dropping to 8 m over the water in it costs 18 hull and throws you clear. Then
  she bursts up from the middle with a beak snap (22 hull within 32 m). Caught by the pull and out unhurt: a dodge
  (+25, and she's dazed). Each palm she loses (1.5 hp, 4% of her hp) means one coconut fewer (5, 4, 3, 2). Her pale
  throat is the weak spot. 95 hp.
- Queen Quartzelle, the Crystal Spider (a land boss of the Crystal Caverns; the deck brings her only there, and first
  there once the two openers are done): an enormous dark-violet spider with gold bands, whose round abdomen has grown a
  glittering garden of amethyst crystals, with eight glowing cyan eyes, a little crystal tiara, fangs, feelers and eight
  long banded legs tipped with crystal claws. She walks the cave roof upside down, feet on the rock and leaning with
  it, toward a spot 80 m ahead of you and 60 m to one side (straight at you beyond 220 m), 46 m/s (54 enraged), her
  legs stepping in a proper gait, so a plane flying on outruns her. Every 6 s (4 s enraged; first 3 s in) she dashes
  past you at 115 m/s (130 enraged), faster than a boosting plane, to a spot 140 m ahead and 25 m aside (giving up after
  7 s, with a tip the first time), then keeps pace there for 9 s turned round to face you: your clear shot at her
  eyes (she spins no Web Wall while she's ahead; one due waits till she trails). Every 2nd time, once ahead she lets
  go of the roof and drops on a silk line to the cave floor (a tip the first time), walking there for 11 s, an easy
  target, before she climbs her line back up. Then she drops back again. Where there's no roof she turns over and walks the ground. Most attacks are a volley
  of 5 crystal shards (9 each) from her fangs. Every 3rd attack (every 2nd enraged), with you within 300 m and not
  landed, she rears up, front legs high and her crystals glowing brighter, for 1.3 s (1.9 s the first time, with a
  tip; 1 s enraged), while a faint web spins up across your path, where you'll be 0.9 s after it sets, facing the way
  you fly (it follows you until the last 0.8 s, then holds still: that's your cue to turn). Then it hangs, solid and
  glowing, for 3 s, 24 m round and clear of the rock, anchored to the roof and floor by threads, with her own line
  running to it. Flying through it costs 16 hull and 14 m/s of speed (it tears); getting by it untouched within 40 m
  of its edge, or barrel-rolling through it, is a dodge (+25, and she's dazed). Each back crystal she loses (1.5 hp, 4% of her
  hp) shrinks the web: 20, 16, then 12 m round. Her eight eyes are the weak spot; on the roof her marker hangs under
  her, pointing up. 95 hp.
- DJ Gigawatt, the Boombox Mech (a land boss of the Neon Grid and Blockland; the deck brings him only there, and first
  there once the two openers are done): a giant retro boombox on stompy robot legs and chunky neon sneakers, with two
  pumping speakers, a cassette deck whose reels spin, a bouncing equalizer, a blinking antenna, pink and cyan neon trim
  and a visor of LED eyes. He stomps along the ground toward a spot 80 m ahead of you and 55 m to one side (straight at
  you beyond 220 m), 40 m/s (48 enraged), his feet on the ground and leaning with the slope (never down a cliff, nor down into a
  pit more than 250 m below you), so a plane flying on outruns him. Every 6 s (4 s enraged; first 3 s in) the jets in his sneakers fire and he skates past you at 110 m/s
  (125 enraged) to a spot 140 m ahead and 25 m aside (giving up after 7 s), then keeps pace there for 9 s turned round
  to face you: your clear shot at his eyes. Most attacks are a volley of 4 neon notes (9 each). Every 3rd attack (every
  2nd enraged), while he's in front of you (not mid-dash; a due one waits) and within 280 m and you're not landed, he
  crouches with his arms up for 1.3 s (1.9 s the first time, with a tip; 1 s enraged), then stomps a Bass Drop: a
  glowing shockwave wall that rides the ground, spreading from his feet at 90 m/s out to 280 m. It rises 12 m over your
  height above the ground when he stomps (28 m at least, 60 m at most), so getting over it always takes a climb.
  Caught in it under its top: 18 hull and 10 m/s of speed. Climbing over it (up to 60 m above its top) or rolling
  through it is a dodge (+25, and he's dazed); none for a plane that was already over it. Each speaker you bust (2 hp,
  4% of his hp) lowers the wall (22 m to 48 m, then 16 m to 36 m). His LED eyes are the weak spot. 95 hp.
- Baron Barnacle, the Hermit King (the Sunken Reef's land boss; the deck brings him only there, and first there once
  the two openers are done): a giant hermit crab in a spiral conch so old a coral garden grew on it: branch corals, a
  purple sea fan, a swaying anemone, starfish, barnacles and a sunken chest wedged in its mouth. He walks the seabed on
  four legs a side (BEAT's walk: 38 m/s, 46 enraged, never down a cliff or a deep pit), and while he trails he scuttles
  side-on along your way with his face and his eyes on stalks turned toward you. Every 6 s (4 s enraged) he dashes
  ahead and keeps pace 9 s facing you. Most attacks are a volley of 4 bubbles from his claws (9 each; from his mouth
  once both claws are off). Every 3rd attack (2nd enraged), while he's in front of you (not mid-dash) and within 280 m,
  he raises both claws and drums the seabed for 1.3 s (1.9 s the first time, with a tip; 1 s enraged): a Geyser Row
  lands across your way where you'll be 0.9 s after its columns are up (following you until 0.8 s before), 252 m wide in 15
  slots 18 m apart, sand puffing on each column's spot and a pale foam ring closing in on it, pulsing faster as the
  eruption nears. Then the geysers (14 m across) burst up from the seabed to the surface in 0.5 s in a spray of foam and
  sand: each a twisting white jet in a counter-spinning foam sheath, a frothing skirt at its foot with ripple rings
  spreading over the seabed, and a splash crown at its top. They hold 3 s and fizz out in 0.6 s, dropping away from the
  seabed (harmless while fading). 3 slots stay clear, one of them 15 to 40 m
  off your line, and the slot dead ahead never does, so every row asks for a small turn and one always finds a gap. Flying into a column costs 16 hull and 12 m/s and bobs you up;
  crossing the row through a gap, or rolling through a column, is a dodge (+25, he's dazed). His two claws are
  breakable (5 gaps with one off, 7 with both); his eyes on stalks are soft.
- Lord Thundermutton, the Cloud Ram (the Sky Islands' land boss; the deck brings him only there, and first there once
  the two openers are done): a pompous storm ram with a cloud for a fleece (puffs that breathe), gold spiral horns with a
  cyan static line flickering along them, amber goat eyes, slate legs and a brass cowbell on a pink collar. He rides a
  floating island of his own: lilac rock, a grass top with flowers, a stubby tree, a flag, roots dangling into the void
  and a waterfall pouring off its edge; it banks into his turns and bobs. A lead boss: he holds a slot 150 m ahead of you
  and 55 m aside (the side swaps every 8 s). Every 7 s (5 s enraged; first 3 s in, or as soon as he's been behind you 2 s)
  he crouches 0.3 s and bounds: a 1.1 s leap (apex 25 m) to 180 m ahead and 30 m to the other side. His old island tips
  away into the void (gone in 3 s) and a new one forms under his hooves as he lands; then he turns to face you for 4.5 s:
  your clear shot at the bell. Most attacks are a volley of 4 Static Puffs (9 each) from his horn tips in turn (from his
  mouth once both are off). Every 3rd attack (2nd enraged), while he's in front of you (not mid-leap) and within 320 m, he
  rears up with his horns flaring cyan and paws the grass for 1.6 s (2.2 s the first time, with a tip; 1.4 s enraged): the
  Island Clonk. Two islands come in on your line ahead, an upside-down one dropping from 160 m above and one rising from
  160 m below, to 55 m over and under you, rune discs pulsing on their faces, pebbles trickling off them, the upper one's
  waterfall pouring through the gap. They follow your line for 0.3 s, then lock (a rune flash and a clack) with their centre 10 to 16 m to one side
  of it, then slam shut at your height in 0.35 s (CLONK: a shock ring, dust, a camera shake within 80 m) and break into
  tumbling pieces, gone in 1.8 s. Caught between them (within their radius and 24
  m of the clap height, their thickness): 18 hull and 10 m/s. Turned out of them, away from the waterfall (outside their radius but within 40 m of
  their edge), or rolling through: a dodge (+25,
  and he's dazed). Each horn you snap off (2 hp, 4% of his hp) shrinks the islands (radius 26 m, then 21 m, then 16 m).
  His bell is the weak spot (x2.5). 95 hp.
- Commodore Tuskworth, the Moon Walrus (the space lands' land boss: Low Orbit, Meteor Belt, Gas Giant and The Moon;
  the deck brings him only there, and first there once the two openers are done): a walrus in a white spacesuit with
  orange trim and three patches, a backpack with a blinking antenna, magnetic boots, a bubble helmet that fogs with his
  breath, a tiny commodore cap and ivory tusks poking out through taped gaskets. He plays golf off his own asteroid: a
  lumpy cratered rock with a tee box, a flag, a golf bag, orbiting rubble and two striped boosters on its back, their
  flames flickering. A lead boss: he holds a slot 150 m ahead of you and 55 m aside, standing up top facing you; every
  8 s his boosters flare and he swoops to the other side (as soon as he's been behind you 2 s, a big burn brings him
  round in front). Over the Moon he keeps 60 m up and kicks up dust. Most attacks are a Pebble Chip: an iron flick, then
  5 glowing moon pebbles (6 enraged, 7 each, rocks with cyan cores that tumble and shed dust) from his club head. Every
  3rd attack (2nd enraged), while he's in front of you and within 320 m, the Moon Shot: he steps in onto your fairway
  (14 m aside, his tee level with you, so the shot comes at you nearly head on, in front of your guns), sets a glowing ball on the
  tee and waggles twice while his club head heats orange and a whistle rises, then backswings (1.6 s in all; 2.2 s the
  first time, with a tip; 1.4 s enraged). A dotted line (dark outlined dots marching toward you) runs from the tee to
  where the ball will meet you if you fly on; it follows you until 0.3 s before the swing, then locks (a flash and a
  click). THWACK: a flaming ball ignites off the tee, swells to radius 10 m and flies straight down the line at 55 m/s (62 enraged). Within 3 m of it:
  21 hull and 8 m/s (FORE!). Turned off the line, or rolling through, or passed within 40 m: a dodge (+25, he's dazed).
  Shot 4 times in flight (it can't be shot on the tee): it shatters, +40, FORE-GIVEN!, and he's dazed 1.5 s. Each
  booster you bust (2 hp, 4% of his hp) shrinks the ball (10 m, 8 m, 6.5 m), lists his rock toward that side and slows
  his swoops. The control panel on his chest is the weak spot (x2.5). 95 hp.
- Weak spots (on bosses and enemies alike) wear a faint warm halo in their own colour that breathes slowly: there when
  you look for it, never loud. A hit flashes it white for a moment.
- Admiral Inkworth the Sky Octopus (a lead boss): jets away and back behind ink clouds, lobbing ink and orb spirals.
  Every tentacle shot off means fewer orbs.
- Captain Clawdia the Sky Crab (a lead boss): snaps sideways between lanes in front of you. Bubble streams, pincer
  shots. Snap the claws off.
- Sir Puffington the Pufferfish (a lead boss): water jets, then puffs up (bullets bounce off) and drifts at you, then
  pops a spike nova and is dazed for a moment. Shoot him while he's small.

Every area attack shows up first as a translucent disc, ring or column, at least 1 s before it hits. Dodge a big move
(a dive, a joust, the tractor beam) without getting hurt and you get "+25 Dodge!" and the boss is dazed for 1.5 s.
A dazed boss has yellow stars over its head and takes 1.5× damage.

From the third boss on, they can roll a modifier (Jumbo, Turbo, Furious But Fragile, Shiny for double points). From the
fourth on, they can show up as twins that share one health bar. Most bosses circle you; lead bosses fly ahead of you,
facing back and weaving side to side, so they're always in your sights. Lead bosses won't ram you while swinging back
in front, and hold their fire while they're behind you.

**Breaking away:** once a flying boss has been on you for 4 s, fly away and it lets you go ("Clean getaway! The Goose
Queen is sulking."). A circling boss can't keep up while you fly off from it: past half its orbit it goes at most 70%
of your speed and gives up any charge it was making, and after 3 s of that out past its orbit it lets you go. Gary
Prime and Steven never start a strafing run or a dive from behind a plane that's flying away. While it's lost you
the boss hovers near the spot where it lost you and doesn't attack at all: no shots, summons, dashes, bombs, mines,
dives or signature moves (its marked attacks and bodyguards go too). Its minions back off too and spawns pause for 3 s. The boss bar dims and says "(lost you)". Shoot it while it
sulks and it fights back at once. While every boss in the fight has lost you or is coming back, your hull starts
mending after 5 s instead of 12, at twice the rate. The break lasts up to 8 s of flying away, and ends early once
you're 650 m out. Then it comes back, closing at most 30 m/s faster than you fly away, and stops about 150 m further
out than it fights from. There it waits ("The Goose Queen is waiting for you. Your move."), and the boss bar says
"(your move)". Keep flying off and it keeps pace without attacking (and your hull mends at the normal rate). Round two
starts when you fly back in to about 60 m beyond its fight distance, shoot it, or spend 4 s not flying away. Its
first attack comes a couple of seconds later (sooner if your shot woke it), and it's never a strafing run or a dive.
Run off again without hurting it and the next break is shorter (6 s, then 4.5 s, never under 4 s); land a hit and
you get the full 8 s again. Fort Grumpington and HMS Overkill never lose you.

Bosses taunt you (never while they've lost you), and get ENRAGED below half
health. Shooting off parts weakens them (the crown makes them take more damage, Gary Prime's propeller slows him, the
fort's barrel cuts its mortars, the octopus's tentacles and the crab's claws thin out their attacks). Each boss adds HP. Defeating one pays 400+ points, gives you a spare plane
(see Lives) and reshapes the world like any other win.

**The world boss** (`src/planetboss.js`): in the Grumbleglobe zone (zone 25, after Gas Giant) the first objective is
the planet itself: **Grumbleglobe, the Planet With Opinions**. It takes that stretch's boss slot, but it's not one of
the 15: it's never in the deck, never rolls a modifier and never comes as twins. A planet with a 160 m radius grows in
760 m ahead of you. It never moves. Its face turns to follow you, slowly.

The planet and its moons are solid, but they're not deadly. Touch one and you bounce off ("BOING!"): 12 hull (never your
last point), 1 s of invulnerability, and no life lost. God and ghost modes skim past; the Mega Ram bounces too.
Bullets and orbs stop at the surface, and the pull-up warning sees it. Bare rock takes no damage ("That's just rock.
Shoot the moons, the pores and the eye!"). If you do run out of hull, you lose a life as usual and come back 450 m out,
facing it. Every hit on a gadget drains the boss bar (gold sparkle). Work from the outside in:

- **3 Moonlets** (10 HP each: pouty blue, smug pink, sleepy yellow): they orbit 290 m out on tilted, faint orbit rings,
  each tethered by a cyan line to the eye's shield. They take potshots at you (the mouth glows 0.6 s first, only
  within 380 m, never through the planet, at most 2 per 4 s). On lap 2 they orbit 1.25× faster and fire two-shot
  bursts. Pop the last one and the shield shatters.
- **4 pores** (3 HP): each glows red for 1 s, then burps 3 **Grumblings**: tiny, squeaky, 1 HP, 5 points. They cut in
  ahead of your nose, spread out and bite (a clump bites at most once per 0.3 s). One that hangs about 10 s or strays
  220 m sulks off for no points. Pores burp at least 8 s apart and only within 450 m, with 6 Grumblings alive at most
  (8 in phase 3). After 24 in one fight the planet "runs out of opinions". Plugging pores thins them out.
- **The eye** (18 HP): half the bar, and breaking it ends the fight. It's shielded until the moons are gone. It opens
  for 5 s every 9 s (it bulges 20 m out on a stalk), once the face is within about 40° of you. While it's open the
  face holds still and the planet won't spit.
- **The crown** on the north pole (optional): knock it off and every gadget takes 30% more damage.

The face is the show. It tracks you (faster each phase), its brows show its mood (worried in phase 3), and before a
spit its cheeks puff up for 1 s. Then it fires a fan of 5 orange orbs (7 in phase 3), 12° apart, led half-way to where
you'll be. It only spits when you're within 70° of the face and 600 m, every 6 s (4.5 s, then 3.5 s later on), and
never while the eye twitches or is open: that is your turn.

Shooting the last moon starts phase 2. At 33% it cracks ("MELTDOWN!") for phase 3: the eye stays open 6 s, Grudge Rocks
come out, and each time it opens it glares. A thin magenta sight line points at where you'll be in 1 s, then a short,
steady beam fires along it (no flicker, and it never fills the screen). If it comes from behind you, "Grumbleglobe is
glaring at your back. Swerve!" warns you. A glare that misses you (a barrel roll through it counts) pays +25 "Dodge!".

The progress line reads `🌙 3 moons left · pores 4`, then `👁 Eye shut: dodge!` or `👁 EYE OPEN: shoot it!` (plus
` · pores N`). The boss bar note says `moons: N`, `eye shut` or `eye open!`.

Fly more than 500 m out to patch up faster; the planet never chases you. Relax Mode puts it to sleep, and it wakes up
where you left it, broken gadgets still broken. Slow-Mo and Time Freeze work on it, and Homing Bullets curve to the
nearest gadget you can hurt right now. On lap 2 the gadgets have 1.4× HP. When the eye goes, the planet deflates: an
"x" eye, a 0.5 s shudder, then it shrinks to a third of its size while spinning up with a long raspberry. Then it
bursts into 8 rubble asteroids and confetti (shoot them if they bother you; they can't hurt you for the first 3 s). It
pays 1.5× a regular boss and a spare plane, and its par is 100 s.

**39 objective types** (`src/objectives.js`, `src/challenges.js`, `src/quests.js`):

- *Hoops:* hoop, tiny precision hoop, timed speed hoop, a hoop that wanders around, a hoop that shrinks until it's gone.
- *Ring chains:* slalom, corkscrew, climbing staircase, downhill dive, and a time trial.
- *Collecting:* stars, glowing balloons to fly into (bullets go right through), a long wiggly star trail, and a
  shooting gallery of carnival bullseye targets you have to shoot (ramming them doesn't count). The rule: a glow
  means fly into it, a bullseye means shoot it.
- *Chases:* catching the golden goose, following Larry (Gary's nice cousin) or Professor Honk in formation.
- *Stunts:* loop-de-loop (detected from your pitch rotation), flying upside down, going really fast, crop dusting (low
  flying), climbing to an altitude. In Crystal Caverns a loop is tighter while you keep pulling (boosting doesn't make
  it bigger), it tucks harder near the roof, and "Roof! Pull harder!" warns you. Loops and upside-down objectives
  there point you to a glowing crystal dome with a "LOOP HERE ↺" sign, over a tall chamber. Loops anywhere still count.
- *Places:* buzzing a giant landmark, a three-stop sightseeing tour, flying under a stone arch, shooting a bullseye
  painted on the ground, and **Land On The Runway** (`src/runway.js`): a 24 × 180 m strip with lights and piano
  keys, flattened into the ground 520–820 m ahead. Touch down on it, then roll along it for 2 s or slow below
  12 m/s. If there's no dry land nearby, it makes you a little runway island. Not offered in Hollow Peaks, Metropolis,
  Sunken Reef or the zones with no ground.
- *Escort* (`src/escort.js`): guard a big cargo blimp (100 hull, health bar at the top and over the blimp) 1.4 km to a
  green drop-off ring. Up to 7 raiders (evil pigeons and drones, 3 at a time) circle it; one at a time, a raider stops,
  glows red and draws a red line to the blimp for 1.4 s, then dives (14 hull if it lands). The blimp waits while you're
  more than 650 m away. Zero hull fails it. Not offered in Crystal Caverns or Sunken Reef. Tuning: `ESCORT`.
- *Fights:* the pigeon hunt, pest control (shoot down any 5 enemies), and Hold The Line: survive 5 waves
  ("🛡 WAVE 2/5 · 14 s · 6 left"), about 2.5 minutes in all. Each wave opens with a big centred countdown (PREPARE FOR
  WAVE n, a joke, then 3, 2, 1, GO!) and nothing spawns until it ends. The clocks run 14, 20, 24, 28 and 32 s, the
  rosters grow (6, 10, 13, 15, 14 enemies), new enemy types join in waves 2 and 3, more come from the sides and (in open
  sky) from above, and wave 4 opens with three groups at once. Drones, bees, pebbles and diving gulls keep up with
  you (0.9 up to 1.1× your base speed), so you can't just outrun them; boost still escapes.
  - **The line:** a beacon marks it, gold in wave 1 and warming to red by wave 5, and is planted under you at every countdown. It fades to a ghost when you're
    close and brightens near the edge, 550 m out. Cross the edge and the wave clock pauses ("PAUSED · BACK TO THE
    LINE"), the arrow points home and TURN BACK shows. Stay out for 12 s in one wave and the line moves to you ("THE
    LINE MOVED"), so a straight flyer can't soft-lock it.
  - **Ending a wave:** shoot down the whole roster to clear it early for 40 × the wave number in points. Every wave
    end mends 15 hull, and leftover enemies puff away for no points.
  - **Final push:** from wave 2, the last 6 s of each wave throw everything at you: FINAL PUSH!, 3 more enemies on the
    roster (the first group at once from a flank), spawns almost twice as fast, a higher cap (only a little higher in Gary's wave), the beacon pulsing red
    (2 times a second, smoothly),
    red shockwave rings rolling out from its foot and a tick for each of the last 3 s. No push once the waves have
    eased off after two deaths.
  - **Gary:** wave 5 adds Rival Pilot Gary, elite, with 56 hp, a boss bar and triple points. Breaking his propeller
    slows him and costs 10% of his hp. Shoot him down and "THE LINE HELD!" ends it at once. If the clock runs out
    first, he leaves for the dentist and you still win.
  - **Dying:** you restart the current wave, not the whole fight. After the second death the waves ease off: shorter
    clocks, smaller rosters, slower spawns and slower chasers.
  - Every kill still mends 3 hull. New enemy intros queue up one every 4 s (at most 4 waiting). Worth 450.
- *Quests* (new verbs, `src/quests.js`):
  - **Pizza Delivery:** fly into the pizza box, then take it to the drop-off pad under the light beam (over a void or
    in space it's a floating mailbox). It cools 2.4% a second once you have it. At 0% the customer eats cereal and
    you fail.
  - **Barrel Roll:** do 2 or 3 full rolls with the double-tap left/right stunt. Ordinary banking doesn't count.
  - **Rival Race:** Gary, in a purple plane, races you through 5 or 6 rings. The white one is the finish. If he gets
    there first, you lose.
  - **Constellation:** 6 to 8 numbered stars make a heart, the Big Dipper, a lightning bolt or a snake. Fly through
    them in order and the guide lines light up. Out-of-order stars don't count.
  - **Sneak Past The Searchlights:** fly through the green hoop while two lamps, one each side of it, sweep their
    beams opposite ways (on towers, or floating eyes where there's no ground). The beams cross the hoop in turn and
    tilt toward your height, so flying low won't save you. 0.6 s in a beam and you're spotted; the second time, you
    fail. Tip: wait out of reach, then boost in right behind a beam.
  - **Hot Potato:** carry a birthday cake with a 12 s fuse. Each ring adds 7 s (16 s max). Six rings and it pops into
    confetti. Let the fuse run out and your windscreen gets frosted.
  - **X Marks The Spot:** a glowing red X with an orange light beam sits on dry ground 400–550 m ahead. You have no
    shovel. You have guns. Shoot the X until the hole is 10 m deep and a treasure chest pops out. Not offered in the
    zones without ground or in the Sunken Reef.
  - **Sky Melody:** fly through numbered notes in order to play Twinkle Twinkle Little Star, Ode To Joy, Mary Had A
    Little Lamb or Frère Jacques. A wrong note starts the tune over. It never fails, it just judges you.
  - **Catch The Falling Stars:** catch 5 shooting stars before they hit the ground. Not offered in zones without
    ground (Stratosphere, Low Orbit, Meteor Belt, Gas Giant), Crystal Caverns or Sunken Reef.
  - **Photo Safari:** keep the shy sky whale centred on your nose, within 180 m, for 3 s to take a photo. It needs 3
    photos and bolts after every flash.

**Par times and rewards:** a run's first hoop sits nearly straight ahead (within about 20°), 300–450 m out, so it's
on screen from the start. Each objective card counts down its par time ("⏱ Par 12 s · 7 s left for +60", red and pulsing in the
last 3 s, still with reduced motion) until the clock passes it; finish under par for a +60 speed bonus, a soft gold
flash and edge glow, a sparkle and chime, and a gold-framed "UNDER PAR!" banner (no flash or sparkle with reduced
motion). Par is 12 s for a hoop or an altitude climb, 14 s for the tiny and
shrinking hoops, 15 s for the wandering hoop, 18 s for the searchlights, 25 s for the slalom chain, 10 s for a loop,
8 s for a barrel roll or a bullseye, 30 s for the tour or a photo safari, 40 s for a pizza delivery or a hot potato,
and 50 s for stars. The speed hoop gets 60% of its clock (17 s); Hold The Line has no par (it always takes its full
clock); everything else, regular bosses included, gets 25 s (Grumbleglobe gets 100 s). Hints
cost points (the "hint fee", 12 per persuasion tactic, never below 20 points left), except on the first 3 objectives of a run: "Hints on the
house". The success banner keeps it short, at most 4 lines for 3.5 s: the points, one detail line (speed bonus, hint
fee, spare plane), the headline world change and "+K more world changes. Look around!". When a win takes you into a
new zone, it shows the points and "New zone: X!" and lets the zone card do the rest.

Adding a type: write a maker that returns `objective({...})` (in `src/challenges.js` or `src/quests.js`), then add
`['name', weight, maker]` to `TYPES` in `src/objectives.js`. The developer menu and the smoke test's start/complete
loop pick it up on their own. If it needs ground, add it to `GROUND_OBJECTIVES` in `src/zones.js`; to keep it out of
one zone, list it in that zone's `noObjectives`.

**Relax Mode** (`src/main.js`): press `R` or the ☁️ Relax Mode button to take a break. Objectives and enemies leave,
no new power-ups spawn, the HUD fades, cinema bars slide in and the music turns dreamy (spacey in space) until you leave. The world stops changing, and
crashing doesn't cost a life, so if you like where you are, stay a while. Press it again ("Back to the action") to return. A boss you left behind comes
back first. Grumbleglobe doesn't leave: it dozes (eye shut, no attacks, no damage) and wakes up when you're back.

**Persuasion engine** (`src/persuasion.js`): a "neglect" meter fills while you're not making progress. It fills faster
when you fly away and barely moves while you close in. The first tactic comes after 20 s of neglect (26 s during the
first 3 objectives of a run, while you're still learning the controls), then one every 14 s of neglect, and never two
within 15 real seconds of each other, so even flying the wrong way gets you some peace.
The "wrong way" nag comes at most every 25 s, and never during a fight with a flying boss (circling round for a pass
is a tactic). In a fight with a flying boss, flying off doesn't speed up neglect, and while every boss has lost you or is
coming back there's no "getting warmer" note. A persuasion tactic that pulls the boss closer never moves one that's
on a break, and never pulls one closer than where it would wait for you. The game escalates through 37 tactics in three tiers:

- *Mild:* nagging, guilt trips, pro tips, GPS distance, a promotion for the edge arrow (from the start, a small faint
  white arrow points at any objective that's off screen; the first promotion makes it a normal one, the second big,
  pink and "THIS WAY!!!"), sonar beeps panned toward the target,
  a 900 m light beam, reverse psychology ("Whatever you do, do NOT go to..."), a petition begging you to go (the
  signatures pile up over the next few seconds), and **hot & cold**: for 35 s the objective card tells you how warm
  you are, from ❄️ FREEZING to 🔥 ON FIRE.
- *Pushy:* the hoop gets **bigger**, giant "HERE!!!" text, a 3D arrow on your nose, breadcrumb orbs, a balloon-held sky
  billboard, fireworks at the target, the **sun moved behind the objective**, fog cleared, enemies bribed into a coffee
  break, sad rain, lowered requirements, magnet mode, a **cheer squad** (confetti and applause every time you turn to
  face the target), a floating **red carpet** lined with torches, a **limited-time offer** (+100 if you finish within
  60 s, with a countdown on the card), **skywriting** ahead of you (TURN LEFT, TURN RIGHT, STRAIGHT ON or U-TURN, in
  cloud letters), and a **cinematic look**: the camera swings to the target for 2.6 s and back. It never touches your
  controls.
- *Desperate:* the objective **walks over to you**, a steering tailwind, a **rainbow road**, a tunnel of practice rings,
  a **paper-plane escort** (a V of 5 that leads the way and waits for you), a **trail of gold coins** (+10 each), an
  **ultimatum** (30 s, counted down in notifications), the mountains are told to sit down (the terrain flattens; not in zones without ground), free
  unlimited boost, the objective teleported right in front of you... and finally, after about 3 minutes of ignoring
  it, a **participation trophy**.

The pacing knobs (`FIRST_NEGLECT`, `NEW_PLAYER_NEGLECT`, `NEW_PLAYER_OBJECTIVES`, `NEGLECT_STEP`, `MIN_GAP`, `WRONG_WAY_GAP`, `TROPHY_STAGE`) sit at the top of
`src/persuasion.js`. A tactic that needs to turn the camera sets `G.camPeek = { at: Vector3, w: 0..1 }` (`w` is how far
the view turns toward `at`); `Persuasion.clear()` resets it.

**World mutations** (`src/mutations.js`): every success applies 3–6 random changes from 24 kinds, and the count grows the
better you do. They include time of day (night, sunset, alien lime sky, eclipse...), weather (rain, snow, confetti,
bubbles, leaves, glitter), terrain palette (11 palettes), mountain height, sea level, cliffs and terraces, canyons, spikes,
mesas, prop theme ("The Duckening", gnome invasion, candy forest, the Cloud Kingdom annexing the place...), prop size
and density, floating islands, continental drift (a whole new map), your plane's paint job, an engine upgrade, cloud styles, planets and moons, fog, and party hats
for every enemy. The terrain morphs chunk by chunk around you, and if a mountain grows under you, you get relocated
upward for free.

**Secrets** (`src/secrets.js`): there are 10 Easter eggs hidden in the game. Some you type, some you fly, some only
show up on certain days. The title card counts how many you've found and drops a cryptic hint for one you haven't, and
found secrets are remembered between flights. The full spoiler list is in [`docs/secrets.md`](docs/secrets.md).

**Settings and comfort** (`src/main.js`): pitch invert (`I`), music (`N`) and mute (`M`) are saved in the browser
(`localStorage['landed-settings']`), and take-off reminds you of any that aren't the default ("Remembered: pitch
inverted, music off. (I / N / M to change)"). If your system asks for reduced motion, the game drops the camera shake, the hit-stop on kills
and the persuasion engine's cinematic camera turn, stops the HUD marker and the big edge arrow from
throbbing, and halves every screen flash. The crash flash is softer for everyone.

**Phones and tablets** (`style.css`, `src/main.js`): in portrait the camera widens its view (up to 95° vertical), so
about as much of the world fits across as on a landscape screen. The score and the objective card sit side by side at
the top, the boss bar and the success banner get a full-width strip under them, and messages go below that. On a touch
screen (a coarse pointer) the title card shows touch controls instead of keys, and the Game Over card leaves out "C to
continue.".

## Debugging

`window.G` holds the whole game state. `G.step(dt)` advances the simulation without rendering, which is handy for
scripted tests in a headless browser.
`G.audio.music.section` shows what the music is playing right now (mood, progression, texture, pad colour, key
shift, section number).

**Secret developer menu** (`src/devmenu.js`): during a flight, hold `1` and `0` together (top row or numpad) for 3
seconds. On a touch screen, hold one finger in each top corner of the screen instead (each corner is a square 15% of
the screen width, 60–120 px). A small "Developer menu… 3s" pill counts down while you hold; let go early, or slide a
finger out of its corner, and nothing happens. The menu pauses the game, silences the engine and ducks the music.
Close it with `Esc`, the ✕ button, or the same 3 s hold. It's a testing aid, so it's deliberately left off the title
card.

- **Zones:** jump straight to any of the 32 zones (the next zone change is a full zone's worth of objectives away).
- **Bosses:** start any of the 20, with an optional modifier and the Twins checkbox. Fort Grumpington needs flat land
  (where there is none, King Drone comes instead and you get a notice). HMS Overkill always comes: the menu finds open
  sea round you (up to 6 km out) and puts you 600 m off it, or, in a zone with none, flies you to the Tropical
  Archipelago first. Magmadora always comes too: the menu flies you to Volcano Land and puts you 300 m off a lava sea.
  None of the three comes as twins. The
  **Grumbleglobe** button jumps to its zone and starts the planet fight (it ignores the modifier and Twins).
- **Objectives:** start any of the 39 types. Types the current zone doesn't offer are greyed out.
- **Power-ups:** grab any of the 14.
- **Cheats & tools:** God mode (no damage, and you skim the ground, sea, cave roof and tunnel roofs like Ghost Mode;
  any crash that still happens costs no life), Relax Mode on/off, Complete objective, Level up (a real promotion: a
  perk and +50 hull), Lose a life (crashes on the spot and costs a life even in god mode, so you can reach the Game
  Over card fast; in Relax Mode it crashes you for free), Clear enemies (bosses and objective
  targets stay).
- **Secrets:** trigger any of the 10 (it plays the effect and counts as found; hover a button for its hint), and
  **Forget found secrets** to start the hunt over.
- **Secret portal:** open a portal 150 m ahead (uses this flight's portal), or jump straight into the Prism Vault.
- **Hidden finds:** hide a coin or a lore note in a real hiding spot ahead, or put one right in front of your nose, and
  **Forget lore and coins** to start collecting over.

Starting a boss or objective replaces the current one and turns Relax Mode off. While the menu is open, gameplay keys
don't reach the game (`G.input.lock`), so `Space` won't fire behind it.

From the console: `G.devmenu.open()` / `G.devmenu.close()`, `G.player.god = true`, and
`G.objectives.startType('stars')` to start one objective type right now (unknown types are ignored; it doesn't check
whether the zone allows it, and it doesn't clear the current objective, the menu does that first).
`G.secrets.list()`, `G.secrets.trigger('konami')` and `G.secrets.reset()` work on the secrets, and
`G.secrets.checkDate(new Date(2026, 9, 31))` pretends it's Halloween. `G.player.landed` is set while you're on the
ground, `G.player.lastLanding` holds the latest touchdown (`{ grade, title, sink, bank, points, x, z }`), and the
player pushes a `'landed'` event on each one. `G.player.lives` is the lives left (set it high, e.g. `1e6`, for a
script that crashes on purpose; the HUD then shows `❤️ ×N`), `G.gameOver` is true while the Game Over card is up,
`G.endRun()` shows that card right now, and `G.flyAgain()` starts a fresh run from it (`G.flyAgain(true)` continues
from the current zone, without checking that you got past zone 1). `G.progress.furthest` is the furthest zone reached
(`{ index, lap }` or `null`, saved in `localStorage['landed-furthest']` and checked on load); `G.progress.reachZone(index,
lap)` records one if it's further. `LIVES`, `MAX_LIVES`, `REGEN_DELAY`, `REGEN_RATE`, `BREATHER_DELAY`, `BREATHER_REGEN`, `ENEMY_DMG`, `LEVEL_MEND` and the
boost tank (`BOOST_DRAIN`, `BOOST_REGEN`) sit at the top of `src/player.js`, which also exports `LAND` (the landing
limits) and `Player.landableAt(x, z, y, ground)`, the "could you land here" test the landing and the pull-up warning
share. `PAR` (par times per type) and `FREE_HINTS` sit above `TYPES` in `src/objectives.js`; each objective gets
`par` when it starts, unless its maker set its own (`par` in `objective({...})`, like Grumbleglobe's 100 s).

`G.pullup` is the pull-up warning: `on`, `tti` (seconds to impact, `Infinity` when clear), `shows` (warnings so
far) and `glow` (the bottom-edge element; its inline `style.opacity`, 0.35–1, shows the urgency); the look-ahead (`PROBE`, `WARN`, `URGENT`) and the close-shave rule (`SHAVE`) sit at the top of
`src/pullup.js`. `G.shake(amp, dur)` jolts the camera (metres, seconds; a bigger jolt already running wins) and
`G.camShake` holds the running one. `G.comfort.reducedMotion` mirrors the system setting; set it by hand to turn off the shake,
the camera peek and the strong flashes (the CSS animations follow only the system setting).
`G.fx.popText(pos, text)` floats a score number up from a world position (at most 6 at once).
`G.audio.tick()` (your hit), `whoosh()` (boost) and `pullUp(urgent)` are the feedback sounds, and `G.audio.setEngine(ratio, on, wind01)` takes
the wind level (0 at cruise, 1 at full boost). Touch flicks are tuned by `FLICK_OUT` and `FLICK_MS` in
`src/input.js`. The render loop clamps each frame's `dt` to 0–0.05 s, so a clock that jumps
backwards never runs time in reverse. Boss breakaway tuning sits at the top of `src/enemies.js`: when it lets
you go (`ENGAGED_T`, `PURSUIT`, `BEHIND_T`), how long the break lasts (`LEASH`, `LOOSE_T`, `LOOSE_SHRINK`,
`LOOSE_MIN`), the loose hover (`LOOSE_SPEED`, `LOOSE_BRAKE`, `LOOSE_BRAKE_T`), the return and the wait (`RETURN_GAIN`,
`STANDOFF`, `STANDOFF_HOLD`, `WAIT_NEAR`, `WAIT_T`, `WAIT_DRIFT`) and the attack holds (`CHASE_HOLD`, `REENGAGE_CD`,
`REENGAGE_HIT_CD`). A per-boss `leash` overrides `LEASH`, and `bossStandoff(def)` (exported) gives the distance a boss
waits at. `G.enemies.breather` is true while every boss alive is `'loose'` or `'catch'` (not while waiting); each boss
has `chase` (`null` when engaged, `'loose'`, `'catch'` coming back, or `'wait'` at the standoff), `chaseT` (s in that
state), `home` (where it lost you), `waitT` (s you've spent not fleeing while it waits), `fresh` (its next attack is
the first after a break: no charge), `looseMax` (this break's length), `breaks` (breakaways in a row without damage),
`behind` and `behindT` (s you've been flying off from it while engaged). An engaged boss is never sent back for
being far away (a fresh one can spawn past the leash).

Boss signature moves live in `src/bossmoves.js` (`MOVES`). Each boss def in `BOSSES` names its `move`; `orbit` and
`lead` are still its fight distance (breakaway, standoff). A move keeps its state in `e.mv`, which a breakaway or the
boss's death clears, along with its hazards and bodyguards (enemies whose `e.guard` is `{ boss, kind, slot }`; not the same thing as the `guard` TYPES flag below). `G.enemies.warn(pos, r, color,
t, onFire, { shape, owner, h, dir })` puts down a telegraphed area attack (`shape` is `'disc'`, `'ring'`, `'column'` or
`'sphere'`; `t` is at least 1 s; `dir` stands a column along a unit vector instead of straight up, like a planet's
surface normal), then calls `onFire`. New enemy `TYPES` flags: `guard` (front hits bounce off),
`split: [type, n]` (breaks into n of another type), `max` (at most this many alive), `pair` (spawns as two joined by a
string), `latch` (clings to the plane) and `quiet` (no intro, and a small puff instead of a big explosion). Grumblings (`weight: 0`) only come from
Grumbleglobe's pores. `CEILING` (exported, 18) caps regular enemies alive
at once, whatever spawns them; boss bodyguards don't check it. `G.enemies.frenzy` is `null`, or during Hold The Line
`{ wave, phase, t, clock, step, easier, burst, first, spent, cleared, score, restart, push }`; `WAVES` (exported) has each
wave's clock, roster, spawn interval, cap, and flank/overhead chances, and gulls, bees and Grudge Pebbles count a third
each toward a wave's cap. Enemies spawned in a wave carry `e.wave`, and Rival Pilot Gary `e.elite`. `spawn(..., {
quiet })` skips the intro; `Enemies.intro(text, first, about)` queues one. The survive objective in `mkSurvive`
(`src/challenges.js`) exposes the beacon as `obj.line` and the final push's rings as `obj.pushRings`, and `LINE_R` (exported, 550 m) is the ring where the clock
pauses. `G.ui.callout(title, sub, secs)` shows the big centred `#wave-call` text (it fades instead of popping in
Reduced Motion). In caves, `loopDome(G)` (exported from
`src/objectives.js`) finds and marks the loop chamber (or returns `null`), and the loop tuck is `TUCK` (exported from
`src/player.js`, 1.5×) with `G.player.loopTuck` the current value (the loop's `easier()` raises it by 0.25, up to
2.2, and it resets when the objective ends).

The world boss lives in `src/planetboss.js`. Its tuning sits at the top: `GLOBE` (size, spawn, face tracking, bounce
pads, respawn, breather, phases, lap and reward), `KINDS` (each gadget's HP, its `worth` on the 100-point bar, score
and line), `LAYOUT` (where the eye, crown and pores sit), and `MOON`/`MOONS`, `SPIT`, `PORE`, `BOUNCE`, `EYE`, `DEFLATE`
and `BROWS`. A zone with `siege: 'grumbleglobe'` starts it as its first objective (`G.objectives.startSiege()`, which
the dev-menu button calls). The planet is one entry in `G.enemies.list` with `e.planet` set (the `Globe`), which runs
its own update; `G.enemies.planet()` returns it while it's awake. Each gadget, moons included, is a boss part with
`counted: true` and `mult = worth / hp`, so every hit drains its share of the bar. The Grumbling (`TYPES.grumbling`
in `src/enemies.js`) is pore-only: `weight: 0`, with its lead, spread and bite gap in `GRUMBLE_*`. In Relax Mode the
planet waits in `G.objectives.held`; leaving its zone ends the fight (`G.objectives.endSiege()`).

The whole `G.secrets` API, and how to add a
secret, is in [`docs/secrets.md`](docs/secrets.md) (spoilers).

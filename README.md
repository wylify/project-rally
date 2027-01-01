# Project Rally — prototype

Browser rally game with PS1-era rendering and an arcade/sim-hybrid driving model.
Three.js + TypeScript + Vite, no art assets (everything is generated in code).

**Play:** https://wylify.github.io/project-rally/

It's also a PWA: on a phone, use **Add to Home Screen** (iPhone: Share menu in Safari;
Android: browser menu → Install app). The installed game opens full-screen, draws under the
status and navigation bars (the HUD and menus keep clear of them), turns with the device in
landscape or portrait, and works offline after the first visit. Settings → ORIENTATION holds
it in one of the two where the system allows (Android, in full screen or installed; iOS never does).

**Full screen** without installing: FULL SCREEN in the main menu or in Settings (also from the pause menu). Not on iPhone,
whose Safari has no full screen for web pages; the Home Screen app there drops the browser bars but keeps the status bar.

## Modes

- **Stages**: twenty-seven point-to-point stages across thirteen biomes (Tuscan hills, rainforest, karst towers, an island coast and the Bamboo Hills among them) and all four seasons, with ghosts and records, including coast and beach roads beside the sea and two ultra hilly stages. Picking one shows its map and height profile first. Some have surface changes, creeks to splash through, tunnels, rock arches or a stack of switchback hairpins; windmills, ruined castles, harbours and piers stand by the road (pagodas, walled temples and village street markets in the Bamboo Hills), with sheep, gulls and a helicopter. Roman aqueducts cross valleys (sometimes over the road), walled towns stand on distant hilltops, winter stages can have a ski run with its chairlift over the road, Shore to Summit climbs from a beach to a mountain top and Summit to Shore descends the other way, and Crossover Woods loops round to pass over its own road on a bridge. Every stage starts from a public road beside a service park and ends at a stop control before another road.
  The first three (forest, alpine, desert) are the original stages; their route and hills are unchanged (road width and scenery vary), so old records are kept. Every other stage is built to a twistiness and an elevation level (see **Road levels**).
- **Championship**: the Four Seasons Rally (five rounds), the Mediterranean Cup (four rounds from the vineyards to a summit), the Jade Mountain Cup (four rounds through bamboo, pagodas and limestone towers) and the Coast Trophy (three rounds by the sea), with fixed conditions. Times add up; fictional rivals get
  times from a reference pace computed for each stage (corner radii, grip, slopes), and the standings update after
  each round. Progress is saved; a championship is defined in `CHAMPIONSHIPS` in `src/tracks.ts`, so another one is
  just a new list of rounds.
- **Stage from seed**: any number builds a complete, repeatable stage (`specFromSeed` in `src/tracks.ts`). Biomes, set pieces and vistas added later are rolled with their own random numbers, so most older seeds keep their road.
- **My stages**: SAVE STAGE (seed menu and results) and SAVE ROUTE (endless results) keep a seeded stage or an endless route under your own name (`src/library.ts`, in localStorage, so backups include them).
- **Endless rally**: a new procedural road every run, generated and streamed in around the car.
  Pick the biome, the starting time of day and weather, the total length (2–50 km or forever)
  and the sector length. Time and weather change from sector to sector (or stay fixed).
  BIOME CHANGES (off, or every 3/5/10/20 km, never more often than every 2 sectors) moves the run on
  into a neighbouring biome (forest → alpine, farmland → tuscany, jungle → karst…): through a tunnel
  where the road is straight enough, else blended over about 700 m. Colours, sky, grip, trees, road
  surface, ground textures and buildings change; the lie of the land and its lakes stay those of the
  start. Coast, beach and islands runs keep their biome. Records are kept per biome and length
  (longest distance for forever runs), and separately with biome changes on.
  HILLS: ULTRA makes the route much steeper (separate records); coast and beach biomes run beside the sea.
  Tunnels, fords, rock arches and landmarks turn up along the way, and switchbacks on ultra hilly and mountain runs
  (no villages or surface changes in endless).
  Code: `src/endless.ts` (road, ground tiles, sectors) and `src/endlessMesh.ts` (streamed scenery).

## Trail mode

The ◂ ▸ arrows at the top of the main menu switch the game between **RALLY** and **TRAIL**. Trail is off-road
racing in a Baja Bug, a rear-engined buggy, across four landscapes: desert, moorland, alpine meadows and jungle.

- **No road to follow.** A trail is mostly open ground. Roads and tracks come and go, fading in and out over a few
  hundred meters; elsewhere earlier cars' tire tracks, a worn strip, the lie of the land and the odd cairn show the
  way. Bushes grow on the line, and in places the trail splits into two ways to the next gate: a rough short cut
  or a smoother way round, neither always faster.
- **Smoke gates.** Pairs of smoke sticks, about three per km, mark the route. Every gate must be passed, in order,
  any way you like between them; orange gates warn of a jump, a drop or whoops ahead and count like the others. The
  arrow at the top points to the next gate and says how far it is. A gate shows which way to go through it: colored
  boards and a V of white stones on the way in, smoke leaning away from you. Miss one and the arrow sends you back;
  the finish, a smoke gate of its own color, only counts once every gate is passed.
- **Stages.** TRAIL STAGES has six ready-made trails, each a **speed** (fast, open, jumps and whoops),
  **terrain** (steep and technical) or **mixed** trail. Before each start a stage screen shows the trail, its
  conditions and your best. TRAIL BUILDER makes a trail from any seed with style, gates, road, jumps, hills, time,
  weather and season (or sections that change along the way), shares it as a `TRAIL-` code and saves it under
  SAVED TRAILS, or starts an endless run. Pasting a rally code into it (or a trail code into rally's) switches mode.
- **The bug.** BUGGY in the TRAIL menu picks its colors and racing number. Cacti fall over, bushes slow you a little,
  cairns break apart, and the bug climbs small rocks. Mud pools slow you down in the moor and jungle. On its side or
  roof for 3 s the bug is set back on its wheels where it lies; R does the same, or puts a stuck bug back on the
  trail. Settings → NAVIGATION sets the arrow and the minimap (off in trail by default); there is no co-driver.
  Press T during a run to tune how the bug drives; tuned runs are not saved as records. Records, ghosts and saved
  trails are part of a save backup.

Code: `src/trail/`. `track.ts` builds a trail (route, trail kinds, gates, features) and `view.ts` draws it over the
endless road's streaming; `mode.ts` runs a trail (gates, resets, menus); `buggy*.ts`, `liveries.ts` and `vehicle.ts`
are the bug; `biomes.ts` the landscapes; `specs.ts` the six stages; `style.ts` speed, terrain and mixed.

**Adding a landscape** (the same rules as a rally biome): append it to `TRAIL_BIOMES` in `src/trail/biomes.ts`
(never insert, reorder or remove), leaning on a rally biome for palette, sky, trees and grip, with `era` one above
the newest. Add its menu scene in `src/trail/menuScenes.ts`, then run
`deno run -A --unstable-sloppy-imports scripts/trail-era-check.ts` and
`deno run -A --unstable-sloppy-imports scripts/trail-fingerprint.ts` and check every older seed and stage is
unchanged. A trail seed stores the era it was made with, so a new landscape only takes seeds made after it.

## Road levels

Stages, seeds and endless runs are rated on two scales, measured on the road from start to finish.
STAGES → RATING GUIDE shows the scales and every stage's rating; a stage's page and the seed menu
show the measured figures.

| Twistiness | Turning per km | | Elevation | Climb + drop per km |
| --- | --- | --- | --- | --- |
| T1 FAST | under 260° | | E1 FLAT | under 23 m |
| T2 FLOWING | 260–350° | | E2 ROLLING | 23–48 m |
| T3 MIXED | 350–450° | | E3 HILLY | 48–84 m |
| T4 TWISTY | 450–570° | | E4 MOUNTAIN | 84–126 m |
| T5 SERPENTINE | 570° and more | | E5 EXTREME | 126 m and more |

The generator steers toward the level, and a fixed or seeded stage is laid again until it rates it
(a coast road, which may not turn far, can occasionally miss). Endless runs get one go at each
stretch, so they stay near their level rather than being guaranteed it.

Hills on rated roads (`src/relief.ts`) are long swells in the land, hundreds of metres from bottom to
top, raised as high as it takes for the road to climb what its level asks. The road is held to a
steepest grade of 4.5 % (E1), 7 %, 13 %, 19 % and 25 % (E5), a little gentler on snow roads; brows
and jumps are briefly steeper.
From E2 up, brows, runs of crests, dips and crest-into-dip plunges are laid along the road, bigger
and closer together at each level, never right beside a hairpin or other very sharp corner, and
called in the pace notes.
The ground beside it mostly stays open: one side or the other is held low for the view while the
hill climbs on the other, with short rock cuttings on E4 and E5. From E3 up, mountainsides and
valleys stand back from the road, bigger at each level. Endless runs raise them behind the road as
it is generated, and from E3 keep the road further from stretches driven long before, so the land
there stays put. The PREVIOUS roads keep their own hills, ultra hilly ones included.

Rated roads run through a tunnel at one even slope, with no crests or jumps in it (it may still
curve), and stay above lakes and the sea, on a low causeway where the land dips under; fords are the
only water they cross by driving through it.

| Corner | Radius | Turns through |
| --- | --- | --- |
| Open hairpin | 19–28 m | 150–182° |
| Hairpin | 12–16 m | 158–182° |
| Tight hairpin | 8–9.5 m | 155–172° |
| Acute | 9.5–13 m | 112–142° |
| Square | 11–16 m | 82–98° |

HAIRPINS (seed and endless menus) picks MIXED, OPEN, REGULAR or TIGHT; switchback ladders follow it
(24, 18 or 15 m). Low levels have few hairpins whatever the width.

**Going back:** ROADS (in STAGES, the seed and endless menus, and Settings) switches between RATED
and PREVIOUS. PREVIOUS builds the roads exactly as before levels existed. Records, ghosts and
championships are kept separately for each, so nothing is lost by switching. In code, a `TrackSpec`
without `levels` is built the previous way; the stages' levels are in `STAGE_LEVELS`
(`src/tracks.ts`) and the level definitions in `src/levels.ts`.

## Cars and damage

Pick one of eight cars under **CAR** in the main menu (the choice is saved). All drive the same today; each
spec has an empty `tuning` slot for handling of its own, merged over `defaultParams` when the car is selected.

Crashes dent and scuff the bodywork, crack and smash glass, kill lamps and tear off bumpers, mirrors and the
wing. The effects on driving are deliberately mild: a front hit costs some power (and smokes), a knock by a
front wheel pulls the steering, bent suspension loses a little grip, losing the wing loses rear stability.
Damage is repaired when a stage or run (re)starts; resetting to the road keeps it.
Which knocks reach the engine, and where it smokes from, follows where it sits (`engine` in the car's spec):
under the bonnet in most cars, in the tail in the HARMATTAN RS (and the trail buggy), so a rear hit is what hurts it.
**Settings → DAMAGE** chooses looks and handling, looks only, or off. The thresholds are in `src/damage.ts`.

**Auto reset** (Settings, on by default) puts the car back on the road when it is far off it,
on its roof or stuck; endless runs also reset when you drive back the wrong way.

## Deploy

Every push to `main` builds the game and deploys it to GitHub Pages
(`.github/workflows/deploy.yml`). The build uses relative paths, so it works under any sub-path.
To build locally: `RALLY_HTTP=1 deno run -A npm:vite build` (output in `dist/`).

**Dev channel.** The `dev` branch is published at `./dev/` on the same site
(for example `…/project-rally/dev/`): a push to `dev` starts the deploy
(`.github/workflows/dev-channel.yml`), which builds `main` at the root and `dev`
under `dev/` with `RALLY_CHANNEL=dev`. The dev build keeps its own saves (every
key under `dev:`, see `src/channel.ts`), its own offline cache, and installs as
"Project Rally Dev", so both can be installed side by side. The menu shows
`DEV <commit> <date>` after the version. To build it locally:
`RALLY_HTTP=1 RALLY_CHANNEL=dev deno run -A npm:vite build --outDir dist/dev`.
After changing the icon design, regenerate the icons with `python3 scripts/make-icons.py`.

## Releasing a version

1. Bump `version` in `package.json`.
2. Add an entry at the top of `CHANGELOG` in `src/version.ts` (version, date, title, notes).
3. Push to `main`. Returning players see the notes once in a "What's new" screen; the menu shows the version and keeps a WHAT'S NEW entry.

## Run

```bash
deno install
deno run -A npm:vite
```

This serves **HTTPS** on port 5180 with a self-signed certificate, on your local network too
(the Network URL it prints). HTTPS is what lets tilt steering work on iPhone.

For desktop browsers without the certificate warning, run plain HTTP on port 5179 instead
(or alongside):

```bash
RALLY_HTTP=1 deno run -A npm:vite
```

With Node instead of Deno: `npm install`, then `npm run dev` (HTTPS) or `npm run dev:http`.

## Controls

| | Keyboard | Controller | Touch |
|---|---|---|---|
| Throttle / brake (reverse after a short stop) | ↑ / ↓ or W / S | RT / LT (analog) | GAS / BRAKE |
| Steer | ← → or A D | Left stick (analog) or D-pad | Drag on the left half, ◀ ▶ buttons, or tilt |
| Handbrake | Space | A / B / RB | HAND BRAKE |
| Look around | Q / E, X back, mouse drag | Right stick; X looks behind, R3 recentres | Drag in the middle |
| Co-driver voice | V | Back | |
| Reset to road | R | Y | ↺ |
| Camera view (Chase, Far, Close, Bonnet) | C | LB | CAM |
| Pause | Esc / P | Start | II |
| Tuning panel | T | | |
| Co-driver voice / mute | V / M | | |

**Settings** (main menu or pause): touch steering mode, auto-accelerate, touch sensitivity, where the
touch CAM, reset and pause buttons go (bottom when there is room, or top) and
**Controller**, which shows a live pixel-art pad with the raw axis values and has:

- **Bindings**: change any control one at a time, or **Set up all** in turn (for wheels, pedals
  and controllers without the standard layout). Mappings are saved per controller.
- **Sticks & triggers**: layout (default, southpaw, right stick as pedals), deadzones, steering
  response and sensitivity.
- **Camera stick**: look (swings back) or orbit (stays where you put it), speed, deadzone,
  inversion.
- **Force controller layout** (on by default): while a controller is connected, touching the screen
  does not bring up the touch controls; dragging anywhere on the road view works as the camera stick
  (with its mode, speed and inversion).
- **Vibration & icons**: strength, and Xbox, PlayStation or Nintendo button pictures.
- **Test controls**: try every button and stick.

**Playing on a phone:** open the `https://<your-mac-ip>:5180` Network URL on a phone on the same Wi-Fi.
Safari warns that the connection isn't private (the certificate is self-signed): tap **Show Details →
visit this website**, then confirm. For tilt, pick TILT under Settings → Touch steering and allow
Motion & Orientation access when asked. iPhone asks again after each reload, on your first tap
of a stage. If tilt gets no data, the game says so after the start.

## Code map

- `src/vehicle.ts`: physics. A **turn assist** adds arcade cornering beyond tyre grip and keeps the front biting at full lock (tune under "Handling" in the tuning panel). Includes an **oversteer assist**: the handbrake or a brake tap with steering kicks the rear out; while sliding, steering into the corner tightens the line, centring lets the slide settle and countersteer opens the line. Toggle in Settings, tune under "Oversteer assist" in the tuning panel.
- `src/stage.ts`: procedural point-to-point stage built from a `TrackSpec` (seed, length, twistiness, elevation, net climb, width range, village, farms, bridges, jumps, puddles, ditch depth, barriers): arcs + straights that never come near or across themselves, a tight run of corners included, nor past the finish (backs up when it boxes itself in), heightfield with the road, ditches, snow banks and river valleys carved in (and ledges and crags where steep ground turns to rock), bridge decks, surfaces, buildings, fences/walls/guard rails, trees/rocks, pace notes.
- `src/roadgen.ts`: what comes next along the road (sections, corners, signature moments, hairpins and acute turns).
- `src/levels.ts`: the twistiness and elevation levels and how a built road is rated.
- `src/relief.ts`: the hills of rated roads: the swell in the land, the road's profile over it and the open verges.
- `src/scenery.ts`: how road width varies along a road and where trees stand (shared with endless).
- `src/coast.ts` and `src/coastMesh.ts`: the coastline (beaches and cliffs, shared with endless), the extra relief of ultra hilly roads (those without levels), and surf, parasols, boats and the lighthouse. A spec is coastal when it has `coast`, and ultra hilly when `elevation` is above 1.
- `src/features.ts`, `src/featureMesh.ts`: surface changes, fords (each a creek traced along the low ground, its bed following the land downhill; `makeCreek`), tunnels, arches and switchbacks (placed by `src/stage.ts`; a spec asks for them with `surfaces`, `fords`, `tunnels`, `arches`, `switchbacks`).
- `src/landmarkMesh.ts`: windmills, castle ruins, piers, harbours, karst pillars and the summit. `src/asian.ts` lays out the Bamboo Hills temples and markets; `src/asianMesh.ts` draws them, the pagodas, curved-roof houses, market stalls, lanterns and street gateways. `src/vistaMesh.ts`: aqueducts, the hilltop town and the ski run with its chairlift (placed by `placeVistas` in `src/stage.ts`; a spec asks with `aqueducts`, `hilltop`, `ski`, `summit`). `src/endsMesh.ts`: the public roads, service park and stop control at the ends of a stage (`planEnds`/`dressEnds`). `src/life.ts`: sheep, gulls and the helicopter.
- `src/preview.ts`: the stage map and height profile in the menus.
- `src/menuScene.ts`: the menus' backdrop, six small daytime scenes (pine forest, alpine pass, desert canyon, Tuscan hills, rainforest, palm beach) with the player's car parked on the road and the camera slowly circling it, in weather rolled for the place. It moves on to the next scene every 40 s, and the car picker uses it too. Scenes are built a step per frame and freed when a run starts. Settings → MENU BACKGROUND picks a moving scene or a still picture (AUTO: still on ULTRA LOW or with reduced motion).
- `src/tracks.ts`: the stage list, `specFromSeed`, championships, rivals and the reference pace.
- `src/biomes.ts`: biome data (grip, colours, fog, scenery, house style, barriers, `karst` towers, `isles` offshore). Add a biome at the end of the list (seeded stages roll the first seven by position).
- `src/seasons.ts`: dresses a biome for spring / summer / autumn / winter (colours, crops, leaves, mud, snow, grip).
- `src/river.ts`: the river or valley under each bridge: a centre line traced downhill across the land (growing from a brook to a wide river downstream, dwindling upstream), sometimes running beside the road, joining a lower river it meets and otherwise steering clear of the road and other rivers, out into a funnel-shaped inlet it cuts in the coast. Water only runs downhill; the ground gets a channel, cut banks, gravel bars, floodplain and valley sides (swept along the river so loops meet smoothly). Dry gullies and broad valleys under viaducts (`viaducts` in the spec) use the same shapes without water.
- `src/structures.ts`: low-poly houses, barns, silos, church, fences, dry-stone walls, guard rails, bridges and puddles.
- `src/retro.ts`: the late-90s console look. Per-pixel sun and sky lighting, glossy paint reflecting the sky, swaying alpha-cut foliage, blended terrain textures, distance haze, a cloud sky dome, and a low-res target upscaled with dither and a soft glow. PS1 vertex snapping and affine textures are still in the tuning panel (T).
- `src/textures.ts`: procedural canvas textures (ground, road, rock, tree and grass cards, props).
- `src/stageMesh.ts`: terrain with distant mountains, lakes, forests, grass, rocks, chevrons, bales, spectators, gantries.
- `src/minimap.ts`: heading-up map of the next stretch of road, top middle, with edges that fade out.
- `src/cars/`: the eight rally cars, all original names and liveries. `specs.ts` (shape, colours, face, wing; bonnet and roof heights for the whole garage are constants near the bottom), `shape.ts` (body curves), `model.ts` (body, glass, cabin, wheels, separate breakable parts), `paint.ts` (one painted texture per car), `hayate.ts` (the HAYATE RS's own sculpted body, lamps, spoiler and wheels), `geom.ts` (helpers), `wreck.ts` (shows damage), `debris.ts` (parts and glass that come off).
- `src/damage.ts`: crash damage state, part thresholds and driving effects.
- `garage.html` + `src/garage.ts`: dev-only model viewer (`/garage.html`, `?sheet` for all cars); not part of the build.
- `src/weather.ts`, `src/precip.ts`: time of day (morning, midday, golden hour, sunset, night with headlights) and weather (clear, overcast, fog, rain/snow). Temperature decides rain vs snow and ice; wet gravel, mud, fresh snow, slush and icy patches change grip and braking. Pick them (or RANDOM) in the main menu.
- Smoothness: every shader a stage can use is compiled behind the loading cover (`warmShaders` in `src/memory.ts`: hidden objects, the exhaust flames and both plain and instanced uses of shared materials too), so nothing is compiled the first time it comes into view; the minimap and terrain chunk builder avoid per-frame and per-vertex garbage; sound uses the 'balanced' audio buffer, which has room to ride out a short hold-up without a click.
- Resolutions (320p, 240p...) count along the screen's shorter side, so portrait and landscape draw the same number of pixels (`resize` in `src/retro.ts`).
- Settings → GRAPHICS switches between HIGH (320p, full scenery), LOW (320p, lighter scenery; the default on phones) and ULTRA LOW (240p, short view, half-size textures including the car paint, a flat painted underside instead of the modelled one (`buildFlatUnderside` in `src/cars/underside.ts`, no suspension arms), 24 kHz sound; picked once automatically on devices reporting under 4 GB of memory or under 4 threads).
- Memory for small devices (aiming at 1 GB): the canvas is only as big as the low-res picture (CSS stretches it, pixelated) and has no depth or stencil buffer; `src/memory.ts` drops the CPU copy of big merged scenery geometry (road, water, buildings) once it is on the graphics card, on stages and endless runs; every level frees the cars browsed in the garage once a stage starts (each holds its own painted texture; rebuilding one takes ~0.1 s when the garage reopens), and ULTRA LOW frees them while browsing too. All of this is on every graphics level and changes nothing on screen. Because dropped geometry can't be uploaded again, a lost and restored WebGL context rebuilds the scenery (`webglcontextrestored` in `src/main.ts`).
- `src/input.ts` merges keyboard, `src/gamepad.ts` (analog, remapping, rumble) and `src/touch.ts`; `src/settings.ts` stores preferences.
- `public/`: PWA manifest, service worker (`sw.js`) and icons. Each build is served from its own cache (`vite.config.ts` stamps `sw.js` with a build id), so the game works offline and never changes under the player. On open the game checks for a new build; when one has downloaded, the main menu shows UPDATE READY and it is applied only when the player picks it (`src/update.ts`). Test it with the `rally-preview` launch config (`vite preview` of `dist/`).
- `src/hidden.ts`: leaves out scenery that stands behind something else, from a small grid of the last frames' depth read back from the graphics card. Settings → HIDDEN SCENERY (off by default while it is tried out); the tuning panel (T) shows how much is skipped. `scripts/hidden-check.js` compares every frame of a drive with the full picture and times both.
- `src/back.ts`: "back" (Android gesture, browser back) pauses or goes up a menu instead of leaving, and closing or reloading during a run asks first.
- `src/fullscreen.ts`: the FULL SCREEN toggle and full screen as a run starts. The installed app asks for it in `public/manifest.webmanifest` (Android honours that; iOS and desktop browsers fall back to an app window, where the toggle is offered wherever the Fullscreen API is).
- `src/install.ts`: the INSTALL APP menu item (browser install prompt, or Add to Home Screen steps on iOS).
- `src/hudLayout.ts`: moves (and if need be shrinks) the minimap and co-driver call to a free spot when Settings or a small screen would put them over something else. UI stays inside the `--safe-*` insets set in `index.html`; the canvas fills the screen.
- `src/save.ts`: progress (settings, best times, ghosts) is in localStorage under `project-rally:`. The game asks the browser to keep it under storage pressure, and Progress and backup files from when the game was called Retro Rally are carried over (`src/migrate.ts`). Settings → BACK UP / RESTORE PROGRESS saves it to and loads it from a file, for when site data is cleared or on a new device. Settings → RESET STAGE TIMES clears every stage and endless record and ghost, RESET CHAMPIONSHIPS every championship's progress and records; RESET TIME beside a stage's map clears that stage's record and ghost. Both ask first.
- `src/audio.ts`: all sound is synthesised. It mixes for the camera in use (exhaust from behind; intake, turbo and gearbox from the bonnet) and adds a short outdoor echo. Settings → SOUND has master, engine, effects and co-driver sliders. Settings → CO-DRIVER VOICE, under CO-DRIVER CALLS: off (or V while driving, saved either way), calls are only shown on screen and the device's speech engine is never started, which saves memory on small phones; M mutes.
- `src/flames.ts`: exhaust flames and their light, one flash per audible bang.
- `src/sound/`: `engineDsp.ts` builds the engine sample by sample in an AudioWorklet (one pulse per cylinder through exhaust pipe resonances, turbo, blow-off, anti-lag, overrun crackles, limiter, launch control, gear shifts, damage misfires); `profiles.ts` gives each car its engine (fours, a flat four, a V6, a five); `world.ts` does tyres per surface, slides, water, wind, rain, landings and crashes, kept sparse and steady; `trackside.ts` does spectators, a village church bell and the whoosh of things nearly clipped, each heard only within its range (`RANGE`), and picks the echo for the surroundings; `noiseBank.ts` makes the long, non-repeating noise both use; `crash.ts` builds each crash and glass break fresh.
- `src/camera.ts`, `src/ghost.ts`, `src/particles.ts`.
- `src/main.ts`: game loop (fixed 120 Hz physics with interpolated rendering), menus, HUD, splits.

Debug from the browser console: `game.car`, `game.stage`, `game.warp(index)`, `game.input.override = {steer, throttle, brake, handbrake}`, `game.play('tuscany-summer', 'golden', 'clear')` to start a stage, `game.view = [x, y, z, tx, ty, tz]` to hold the camera on something (`null` to let go), and `game.renderer.info` for draw calls, `game.endlessRun('alpine', 'winter', seed, km, biomeKm)` to start an endless run.

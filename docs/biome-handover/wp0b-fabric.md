# WP0b handover: pace, fabric, connectors and levels

Branch `biomes/wp0` (after WP0). Plan: `docs/new-biomes-plan.md` §1A. All of it runs only for landscapes with
a `family` (era 2); older roads draw no new numbers and take no new branch.

## What exists now

### Pace steers the road (`roadgen.ts`, `districts.ts`)

- Two new section kinds, `yard` (industrial districts: square turns, hairpins round sheds, chicanes) and
  `machi` (dense towns: right-angle junctions, gentle bends). They only come from a new `PlanOptions.dense`
  hook; `denseHook(at)` in districts.ts maps each district to a section (`ROAD` table: steelworks →
  yard, railyard → fast, avenue → flowing, machi → machi, passtop → technical...). Outside the districts the
  planner picks sections as before.
- Inside `yard` / `machi`: the corner odds are the section's own (not bent by the stage's twist), straights
  stay short (no long straights, at most 110 m, only mildly stretched by the rating steering), turns alternate
  left and right (a staircase through the blocks, like the village street), and no signature moment lands
  there (districts get their own moments in WP1 / WP2).
- Stages plan their fullness **before** the road on `80 .. 80 + spec.length` (`Stage.fullness`) and pass
  the hook; era-2 seeded stages have no separate village (`town: -1`): the districts are the towns.
- Endless runs of era ≥ 2 that are, or may pass into, an era-2 land pass the hook through `fullnessAt`.
  Trails pass no era and never get it.
- Stages: the road through built-up parts is eased flatter (`Stage.easeDense`: up to 80 % toward a 45 m
  blur in industry, 45 % in Japan, by density). **Not on endless roads yet.**

Result (`scripts/era2-check.ts`): districts that ask for `yard` / `machi` get ~2–4 square turns, hairpins or
acute turns per km against ~0–1.5 elsewhere; the rail yard, quay, lake and avenue districts stay fast or
flowing by design.

### Fabric (`src/fabric.ts`)

`layFabric(road, biome, fullnessAt, from, to, seed, { blocked, prior, firstId })` → `Fabric`:

- **plots**: rows facing the road (front row; a 2nd from density 0.6; up to `city.rows` from 0.85), each a
  rotated rectangle (`x, z, rot, w, d`; `rot` = yaw of its front, which faces the road, as `Building.rot`)
  with a `kind` (building, compound, yard, parking, garden, field, empty), `storeys`, `district`,
  `density`, `seed`. Sizes, setbacks, gaps and kinds come from the family's style plus district tweaks
  (`BASE`, `DISTRICT`): steelworks and warehouses are big, machi and estates small and tight, terraces mostly
  fields. The fringe (density 0.18–0.65) gets a sparse single row of houses, gardens, empty lots.
- **levels**: each plot's pad `y` is the highest ground under it (in half metres; the front row no lower
  than 0.4 m under the road), `drop` its height over the lowest ground: a plinth or retaining wall when
  over ~1.5 m. Plots on ground steeper than 7 m across are not laid (the slope stays open).
- **streets**: at square turns (> ~70° over 24 m) in the cores, a street runs on straight from the
  incoming road, 25–100 m, stopping short of anything in its way (seen only, plan decision 9).
- **poles**: Japan every 30 m from density 0.25 (wires, switching side now and then); industry lamps every
  36 m from 0.45.
- **links** (`End` = plot or pole + the point it is fixed at): industry `pipe` / `conveyor` / `walkway`
  between front-row neighbours, `gantry` / `conveyor` / `pipe` across the road; Japan `overpass` / `arcade`
  across the road, `wires` pole to pole and pole to house; both `steps` between rows more than 1.5 m apart
  (industry `pipe` otherwise). Links over the road carry `over`, the least height of their underside
  (road + 5.5 m; arcades 4.8 m).
- **slots**: spots in front of the front row for parked cars and small things.
- Checks: every footprint is sampled on a ≤ 6 m grid against every part of the road (+1.2 m), water, the
  caller's `blocked` and the other plots (separating-axis test on a 24 m grid).

`FabricIndex` keeps plots and streets for lookups: `covers(x, z, margin)`.

### Where it is laid

- **Stage**: `Stage.fabric` / `fabricIndex`, laid right after the heightfield and water, before the town,
  farms, props and landmarks (`blocked` = houses, walls, bridges, wet ground, tunnels, fords). `cleared()`
  (forest) and `inTown()` (props, landmarks, puddles...) treat plots and streets as town; farms keep to
  samples under density 0.18.
- **Endless**: `EndlessTrack.fabrics` (by stretch of 250 m) and `fabricIndex`; a stretch is laid in
  `advance()` once the ground under it is stamped (+150 m), and scenery (`placePiece`) waits for the fabric
  beside it. `clearSpot()` keeps growth off plots. `fabricReady(k)` tells the set pieces.

### Set pieces get it (`setpieces.ts`)

`StretchCtx.fabric`: the plots facing the stretch's samples and their streets, poles, slots and links (each
thing in exactly one stretch; stage stretches cut by sample, endless by stretch number: **the endless
FABRIC_STRETCH and set-piece STRETCH must stay equal**). Endless stretches wait for `fabricReady`.
`?debug=districts` now also draws the fabric: plots as boxes coloured by kind and as tall as their storeys
on dark plinths, streets, poles, links as coloured lines.

## Checks

- typecheck clean; `scripts/era2-check.ts 4`: 0 fails (it now also checks that no plot reaches onto the road
  and no tree or rock stands on a plot, and prints corners, plots, rows, walls, streets, poles, links).
- Baselines (as in WP0: fingerprint with the random builds and endless rows on the original 16 landscapes,
  tyre bench on the original 16): fingerprint-120, tyre bench, crash bench and trail fingerprint identical;
  era check `bad: 0, moved: 0`.
- Browser (`?debug=districts`): compact Rust Yards stage (scrapyard district: rows on both sides, yards,
  compounds, a pipe link), Sakura Valley machi core (three rows each side, poles, an overpass), endless
  Docklands (dry-dock sheds by the sea); no game errors in the console.

## Open points for the next packages

- **Twist ratings**: a district's own corners can push a stage over its twist level; `layRatedRoad` still
  picks the try nearest the level, but nothing checks the label any more for era-2 lands. Check with
  `scripts/road-stats.ts` before fixed stages are made (WP6) and decide: raise era-2 seeds' twist, or accept.
- **Endless**: no dense easing of the road profile; plots are checked against the road laid so far, and a
  later leg could in principle run through one (the road keeps its own legs apart, so rare): WP3a should drop
  plots the road crosses when it builds their meshes. `fabricIndex` grows for the whole run.
- **Levels** are pads and wall heights only; the heightfield is not cut to them (keeps physics and the
  ground mesh untouched). The kit (WP3a) draws plinths, retaining walls and steps from `y` / `drop` /
  `steps` links.
- `inTown` now also answers for plots: everything that keeps out of towns keeps out of plots. If something
  should stand *in* the fabric (signs, lamps), place it from `slots` / `poles` instead.
- Nothing is drawn outside the debug view yet: houses of the old village kinds are gone from era-2 seeded
  stages, so they look emptier than before until WP3a.

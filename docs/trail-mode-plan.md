# Trail mode — plan (v3: built; in WP7 tuning, not released)

An off-road buggy mode inside Project Rally. A generated route that mixes dirt
roads, two-tracks and open ground, marked by natural signs, earlier cars' tyre
tracks and pairs of coloured smoke sticks. Width runs from "barely wider than the
car" to a wide-open wash. Driving is bouncier and jumpier than the rally game.

## Decisions (from the user, 2026-12-08)

| # | Decision |
| --- | --- |
| Name | **TRAIL** |
| Menu | A **RALLY / TRAIL toggle** in the main menu. It switches the menu items **and the menu backdrop** (trail dioramas with the buggy). The choice is remembered. |
| Content | **Endless trail runs**, **6 fixed trail stages** and **trail stages from seed** (with save and share like rally) |
| Vehicle | **One buggy** to start. The player can **choose its main body colour** (deferred: see Later). |
| Biomes | **Desert, moor, alpine, jungle** first. A registry where adding a trail biome is one entry, with the same seed and era guarantees as rally. |
| Gates | **Every smoke gate must be passed, in order; no time penalty** (changed in WP7 after the playtest; was +10 s a missed gate) |
| Jumps | **A mix:** big Baja-style air now and then, grounded bumpy driving most of the time (see 2.3) |
| Co-driver | **None on trails**: an arrow to the next gate instead (changed in WP7 after the playtest; was full calls) |
| Damage | **Same as rally** |
| Phones | Not the top priority, but **performance matters**: budgets and browser measurements are part of done |
| Agents | **Fewer and slower is fine.** Browser tests are fine for performance and final looks. |

---

## 0. Ground rules (every agent reads this)

1. **Rally stays byte-identical.** Every existing stage, seed, saved stage and endless route must build
   the same road, and every rally car must drive the same (one exception, approved: the WP7 gear-hunting fix,
   see `docs/baselines/README.md`):
   - `deno run -A --unstable-sloppy-imports scripts/fingerprint.ts 300` → same output as the baseline in `docs/baselines/`
   - `scripts/era-check.ts` → `bad: 0 moved: 0`
   - `scripts/tire-bench.ts`, `scripts/crash-bench.ts` → same output as the baseline
   - `npm run typecheck`, `npm run build` pass
2. **Trail code lives in `src/trail/`.** Shared files get only **hooks**: small, optional, default-off
   extension points. No `if (trail)` scattered around.
3. **Separate random numbers.** Trail generation uses its own RNG streams and its own seed salt, so rally seed 1234
   and trail seed 1234 are unrelated, and nothing on the rally side moves.
4. **`main.ts` has one owner at a time** (the Opus lane).
5. **Trail storage uses its own keys** (`trail:` prefix for records, ghosts and saved stages; settings fields named `trail*`).
   Rally data is never read or written by trail code. Existing backups import unchanged.

---

## 1. Reuse map

| Area | Reuse | New for trail |
| --- | --- | --- |
| Route and streaming | `EndlessTrack`: centreline, 160 m tiles, sectors, conditions, `Track` interface | `TrailTrack extends EndlessTrack`: trail types, width and clarity profile, wider corridor, soft edges |
| Fixed / seeded stages | The `TrackSpec` → stage idea, `specFromSeed`, ratings UI patterns | `TrailSpec` + `trailSpecFromSeed`. **All trail stages are built by `TrailTrack` with a finite length** (endless already supports a set length), so one generator serves all three content types. `Stage` is not used for trail. |
| Corner shape | `RoadPlanner` (`roadgen.ts`) | Trail `PlanOptions` (looser, more kinks); no T/E ratings |
| Ground mesh | `EndlessView`, `ground.ts` drape and adaptive ground | Clarity-blended edge, tyre-track strips, a bump detail function in the shader |
| Physics ground | `heightAt` / `physicsHeightAt` / `surfaceAt` | Bump fields: whoops, washboard, rocks, kickers, drops |
| Vehicle | `Vehicle` (params are already one flat object, a bump stop already exists at `vehicle.ts:491`) | Buggy preset, progressive bump stop curve, pitch control in the air |
| Car model | `CarModel` pipeline: paint, damage, wreck, shadow | `src/trail/buggy.ts`: tube frame, exposed long-travel arms, big tyres; colour picker |
| Markers | `knock.ts` knock-downs | `smokeStick` kind + billboard smoke column; cairns, flags, broken bushes; tyre-track strips |
| Timing | sectors, splits, ghosts, results | Gates = smoke-stick pairs → mandatory checkpoints |
| Co-driver | (rally only) | Silent on trails: an arrow to the next gate, which names the hazard at an orange gate |
| Menus | `openMainMenu`, builder, saved list, `MenuBackdrop` (`menuScene.ts`) | RALLY/TRAIL toggle, trail menu items, `TRAIL_MENU_SCENES` |
| Dust, audio, camera | `Dust`, `sound/*`, `ChaseCamera` | More dust, suspension and landing sounds, a trail chase camera |

**Off in trail** (by config, not deleted): T/E ratings, villages, guard rails, spectator tape,
tunnels, aqueducts, ski runs, hilltop towns.

---

## 2. Design

### 2.1 Main menu toggle and backdrop

- A segmented **RALLY | TRAIL** control at the top of the main menu panel, next to the FULL SCREEN button.
  It works by tap, with LB/RB on a gamepad and with ←/→ on the keyboard when focused.
  It is saved as `settings.menuMode`.
- **TRAIL menu items:** BUGGY (colour) · TRAIL STAGES (6) · TRAIL BUILDER (seed or endless) · SAVED TRAILS ·
  SETTINGS · DEVICE CHECK · WHAT'S NEW. Shared screens (settings, device check) stay the same.
- **Backdrop:** `MenuBackdrop` takes a scene list. `TRAIL_MENU_SCENES` holds 4 dioramas, one per trail biome:
  the buggy parked on a two-track, with a pair of smoke sticks, ruts and dust in the air.
  When the mode toggles, the backdrop rebuilds a step per frame (as it already does), with a short cross-fade.
  RALLY keeps today's six scenes untouched.
- Scenes reuse the diorama builder with an optional "trail dressing" layer (ruts instead of a road ribbon, sticks, cairns).

### 2.2 Trail types (why the route is less clear than rally)

The route is made of stretches of 200 m, each with a **kind** (its width, surface, edge sharpness and markings).
A kind often carries on, open ground most (odds 0.45), so open ground can run for kilometres. Open ground is most
of a trail; a visible road is the exception (dirt road + two-track about 10–16% per landscape, 8% on the fixed
stages). The first 200 m are always dirt road.

| Kind | Half width | Look | Marking |
| --- | --- | --- | --- |
| `dirtRoad` | 3–4.2 m | gravel road, softened edges | natural edges |
| `twoTrack` | 1.6–2.4 m | two worn ruts, grass or sand between | tyre tracks |
| `singleLane` | **1.3–1.7 m** (buggy ≈ 2.1 m wide) | rocky, overgrown, always a little broken | cairns |
| `open` | no road: only the 2.2–3 m strip earlier cars wore | the land as it lies, plants over the line | gates, a gently worn line, tracks, cairns, broken bushes, old flags |
| `wash` | 6–10 m | sandy dry riverbed, soft sand | the banks |
| feature: `whoops` / `rocks` / `washboard` | added over any kind | | |

- **Fades are gradual:** every join between kinds eases over 200–400 m, a different length at each. Width, clarity,
  the ribbon (which breaks into patches, edges first), plants, tree corridor, levelling, tracks and gate width all
  follow the same fade. **Necks** (sudden narrow gaps) are the exception.
- **Clarity**, 0–1 per metre, is the one number that makes the route hard to read. The mesh uses it to blend road
  colour into ground and to set rut depth; physics uses it to blend road grip into ground grip.
- **The terrain and the gates guide the way:** the trail follows the land (relief per landscape, hillside lean),
  and islands (rocks, tree clumps, bushes) between gates give two or more ways through.
- **Gates** stand where the line matters (corner apex, crest, gully mouth, neck), 150–560 m apart (about 3 per km),
  in sight of the last one where the land allows, at least 8 m wide (12 m over open ground), turned to read the
  right way through, with boards on the sticks and low limed stones leading in.
- **Earlier cars' tracks** follow a racing line (toward the apexes, with noise), split over up to three lines on
  open ground.
- **Smoke colours mean something:** the left stick is one colour and the right is another, per biome palette,
  and a warning gate (orange) comes before a big jump.

### 2.3 Jumps and bumps: the mix

Per km, on average, tuned per biome:

| Element | Frequency | Size | Where |
| --- | --- | --- | --- |
| Rough ground (bumpiness noise) | always, everywhere off tarmac | 2–8 cm | all |
| Washboard | 0–1 stretch of 100–200 m | 3–5 cm, 0.8 m wavelength (physics + shading only) | `dirtRoad`, `wash` |
| Whoops | rare: about 1 section per 4–16 km | 7–11 bumps, 0.35–0.5 m, one even spacing of 8–10 m | straight runs only, ≥ 1.8 km apart |
| Small kickers / crests | about 2 | short air | anywhere straight-ish |
| **Big jump** | **1 every 2.5–4 km, in every landscape** | about 1 s of air, a long, built-up landing slope | a straight run |
| Rock garden | 0–1 | 0.3–0.6 m rocks to crawl or pick a line through | `singleLane`, `rocks` |
| Drop-off | 0–1 | 1–2 m step down | `open`, `wash` banks |

- Biomes shift the mix: **desert** = big jumps and whoops, **moor** = two-tracks and washboard, **alpine** = rocks,
  narrow and drops, **jungle** = mud, ruts and kickers.
- **Stage styles** (`trail/style.ts`): `terrain` (more climb, gullies, boulders, rocks and drops; twistier; tighter,
  closer gates), `speed` (more kickers, big jumps and whoops; flatter, straighter, wider gates) or `mixed` (the
  landscape as it is). Fixed stages: Dune Run and Dry Wash speed, High Pasture and Rock Garden terrain, Heather
  Tracks and Mud and Vines mixed. Seeded and endless trails roll theirs from the seed; the stage list shows it.
- Big jumps get a warning gate 45 m before the run-up; the arrow turns orange and names the hazard. The landing is
  always longer than the jump at the top speed you can reach there (the generator checks this).
- **"What you see is what you hit":** whoops, kickers and drops are shaped into the 2.5 m height grid. Washboard
  and small rocks are an **analytic bump function** in `physicsHeightAt`; they are felt but not drawn yet.

### 2.4 Buggy

(The trail car is now a **Baja Bug**, see "WP3 rework" below; the model bullet here is the original brief.)

- Preset (starting values, tuned in WP7): `restLength 0.62`, `wheelRadius 0.46`, `springK ~26000`, `damper ~4200`,
  `reboundRatio 1.6`, a progressive bump stop over the last 0.12 m, `airGravity 1.12`, `mass 1500`, 4WD with a 30% front
  split, lower `turnAssist` and `driftAssist`, and **pitch in the air** with throttle and brake.
- Model: tube frame, roll cage, long arms that follow `WheelState` compression, big knobbly tyres, a spare tyre on the back,
  light bar. **Main body colour** comes from a 12-swatch picker (plus "random"), saved in `settings.trailBuggyColor`.
  Accent colours derive from the body colour so every pick looks designed. The colour also tints the ghost.
- Damage and wreck reuse the existing systems with the buggy's own part list (panels, light bar, spare tyre).

### 2.5 Seeds and biomes (built to grow)

- `src/trail/biomes.ts`: **`TRAIL_BIOMES`**, an append-only list. Each entry is
  `{ id, base: '<rally biome id>', trailEra, weight, mix: {types, jumps, features}, palette: {smokeL, smokeR, warn}, surfaces, dressing }`.
  It **references** a rally biome for palette, sky, trees and weather instead of copying it.
- **Era rule, the same as rally:** the first 4 biomes are trail era 0. A new biome is appended with `trailEra` one above
  the newest. Seed → biome uses a weighted per-name draw like `newerBiome` (generalised to take the list, the era and a
  salt; the rally call keeps exactly its current inputs). **An old trail seed never changes biome or route when a
  biome is added.**
- `TrailSpec` stores `trailEra`. Saved trails and share codes carry it, so they always rebuild the same.
- Fixed stages (`TRAIL_STAGES`, 6): named seeds pinned to an era. 2× desert, then moor, alpine, jungle, and one
  "mixed" stage with a biome change. They are **frozen at release** by a trail fingerprint, so records stay valid.
- New scripts: `scripts/trail-fingerprint.ts` and `scripts/trail-era-check.ts`, which mirror the rally ones.
- **Adding a trail biome later = one `TRAIL_BIOMES` entry + one menu scene (`trail/menuScenes.ts`) + run both trail scripts.**
  This is written up in a comment at the top of `src/trail/biomes.ts` and in the README.

### 2.6 Rules and HUD

(Updated in WP7 after the playtest; see docs/trail-handover/wp7-hud-handover.md and wp7-gates-handover.md.)

- Gates are **mandatory checkpoints, with no time penalty**. Every route gate must be driven through, in order.
  A gate counts when the car's path crosses the line between its sticks, going forward, anywhere between them
  (plus about half a car of room). Where the centreline is, or the angle the car comes in at, doesn't matter.
- A missed gate stays the next one: the arrow keeps pointing back to it. About 60 m past it, the HUD says
  "GATE 7 MISSED · GO BACK".
- The finish only counts once every gate is passed; until then it says "PASS ALL GATES TO FINISH · 2 LEFT".
  The orange warning gates before a hazard count too: they are in the order, in `GATES n / total` and the gate times
  like any other. The arrow turns orange and names the hazard ("NEXT GATE · BIG JUMP"). Endless and forever runs
  follow the same rule for each gate.
- The HUD shows `GATES n / total` under the clock, and the time at each gate against the record. It has an
  arrow to the next gate, always on, in the co-driver call's place; trail runs have no co-driver and no sector
  splits. The minimap is off on trails unless Settings → MINIMAP → IN TRAIL turns it on.
- Leaving the trail is allowed, and so is any line between gates. Resets (WP7, user's decision; see
  `docs/trail-handover/wp7-resets-handover.md`): a car on its side or roof for 3 s is set back on its wheels
  **where it lies**, facing the same way, nudged clear of rocks, trees, cacti, water and steep ground (onto the
  trail if there's nowhere clear within 10 m). R does the same for a car on its side or roof; for a car stuck on
  its wheels R puts it on the **nearest point of the trail**, facing along it. Far out of bounds (150 m off the
  corridor) and water reset on their own, onto the nearest point of the trail. No reset ever goes past a gate
  still to pass, and none goes back to the last gate.
  WRONG WAY only fires when the car is also heading away from the next gate.
- Damage is the same as rally (Q7). Cairns break into stones and cacti fall over (some speed and damage); bushes
  slow the car a little.
- **Backups** (BACK UP / RESTORE) hold the trail records, ghosts, saved trails and trail settings, never tuning
  overrides.

### 2.7 Performance budget

- Smoke: one instanced billboard column per stick with a code-made, scrolling texture. Only the ~6 nearest animate.
- Tyre tracks and ruts: draped strips in the existing ground pass, one draw call per tile.
- Wider corridor: keep the dense `NEAR_R` band and use coarser adaptive blocks in the open.
- **Budget:** a trail run stays within +15% of an endless rally run in draw calls and frame time, on HIGH and on
  ULTRA LOW, measured in the browser pane at desktop size and at the mobile preset.

---

## 3. Work plan (two lanes, plus a checker)

Fewer, longer-lived agents, so there's less re-reading of context:

- **Lane A: Opus**, one agent, serial. The hard parts and `main.ts`.
- **Lane B: Sonnet**, one agent, serial, in its own worktree. Self-contained visual and audio modules,
  each against the contract file from WP0.
- **Checker: Haiku**, after every merge.

```
Lane A (Opus):    WP0 seams ─► WP1 generator+seeds ─► WP2 buggy physics ─► WP6 integration+menu ─► WP7 tuning
Lane B (Sonnet):           └► WP3 buggy model+colour ─► WP4 markers+smoke ─► WP5 audio ─► WP8 backdrop scenes ─► WP9 perf
Checker (Haiku):  after every merge: baselines + typecheck + build + browser smoke test
```

Lane B starts as soon as WP0's contract (`src/trail/types.ts`) is merged. Lane B never edits shared files: it
delivers modules plus a demo in `preview.ts` / `garage.html` style. Lane A wires them in.

### WP0 · Seams, contract, baselines · Opus · M · **DONE (branch `trail/wp0`)**

What landed (the list of hooks is at the top of `src/trail/types.ts`):
- `docs/baselines/`: era-check, tire-bench, crash-bench and fingerprint (120), plus how to re-run them.
- `biomes.ts`: `pickByEra(list, seed, era, originalWeight, salt)`; `newerBiome` calls it with the rally inputs it always had.
- `endless.ts`: every `EndlessTrack` member is `protected`; `EndlessConfig.plan` overrides planner options.
  Features are switched off by overriding their protected methods (`dressSlot`, `dressVistas`, `buildSwitchbacks`,
  `placeSetPieces`, `placeLandmarks`), not by flags.
- `endlessMesh.ts`: every `EndlessView` member is `protected`; hooks `tintRoad`, `dressPiece`, `dressTile` (no-ops).
- `vehicle.ts`: params `bumpStop`, `bumpStopK`, `bumpStopRebound`, `bumpStopProg`, `airPitch` (the defaults are the
  rally's old fixed values; `airPitch` 0). Throttle in the air lifts the nose (checked).
- `knock.ts`: `registerKnockKind(name, spec)`.
- `menuScene.ts`: `MenuBackdrop.setScenes(scenes, dresser)` (also swaps on a still backdrop) and the `SceneDresser` type.
- `settings.ts`: `menuMode` ('rally'), `trailBuggyColor` (0).
- `src/trail/types.ts`: the contract.
- **Changed from the plan:** the `GameMode` seam in `main.ts` is left to WP6, which has a real mode to fit it to.
  `main.ts` is untouched so far.

Original brief:
- Owns: hooks in `endless.ts`, `endlessMesh.ts`, `vehicle.ts`, `knock.ts`, `camera.ts`, `menuScene.ts`, `biomes.ts`
  (generalising the draw only), `main.ts`; new `src/trail/types.ts`, `docs/baselines/`.
- Do: record baselines; make `EndlessTrack` overridable (`halfAt`, `drySurfaceAt`, `physicsHeightAt`, piece dressing,
  corridor, planner options, extra features off); `EndlessView` clarity and extra-strips hooks; `Vehicle` preset plus
  optional bump-stop curve and air pitch; a register-a-kind API in `knock.ts`; `MenuBackdrop` taking a scene list and a
  dressing callback; `newerBiome` → generic `pickByEra(list, seed, era, salt)` with rally calling it with today's inputs;
  a `GameMode` seam in `main.ts`.
- Done when all baselines are identical and the game plays as before (a browser smoke test).

### WP1 · Trail generator, specs and seeds · Opus · L · **DONE (branch `trail/wp0`)**

What landed:
- `src/trail/biomes.ts`: `TRAIL_BIOMES` (desert, moor, alpine, jungle; era 0), `trailBiomeForSeed` via `pickByEra` with `TRAIL_SALT`.
  How to add a landscape is in its header comment.
- `src/trail/segments.ts`: `TrailLayout`, 200 m stretches of a kind (never two open in a row), width and clarity eased
  over ±40 m between stretches, necks down to 1.45 m half width. Depends only on the distance along the route.
- `src/trail/track.ts`: `TrailTrack extends EndlessTrack`: width/clarity (eased to 1 at gantries), racing line,
  trail grip (road → ground by clarity; washes sandy), whoops/kickers/big jumps/drops shaped into the profile,
  washboard and rock gardens as physics bumps, gates (open ground every 80–200 m; a warning gate 45 m before each
  big jump), co-driver calls for every feature and for each change of trail kind (texts in `CALL` / `INTO`; the HUD's
  existing kinds, so no `main.ts` change). No tunnels, fords, arches, vistas, switchback ladders or guard rails.
- `src/trail/specs.ts`: `TRAIL_STAGES` (6), `trailSpecFromSeed`, `trailEndlessSpec`.
- New endless hooks: `shapeProfile`, `stableTo`, `treeClear` (no-ops for rally; rally baselines identical).
- Scripts: `trail-stats.ts`, `trail-fingerprint.ts` (also proves a streamed build equals a one-go build),
  `trail-era-check.ts` (`bad: 0 moved: 0`). Pre-tuning fingerprint: `docs/baselines/trail-fingerprint-wip.txt`.

Measured (`trail-stats.ts 6`), per km: kickers 1.3–2.4, whoops 0.35–1.2, big jumps desert 0.29 (≈ 1 per 3.4 km),
others 0.10–0.15; gates 0.3–1.3 per km, median spacing ~110 m. Build ≈ 0.3 s per 8 km.

Left for later packages:
- **WP7:** big jumps outside the desert are rarer than 2.3 asks (twisty trails have few straights; the generator
  only finds them, it doesn't make them). Whoops below target. Tune the rates or have the planner leave straights.
- **WP6:** washboard and rock gardens are felt but not seen yet (the shader bump and rock props). The trail still gets
  the rally's roadside dressing from `placePiece` (marker posts, crowds with tape, boards). Replace it with trail dressing.
- **Changed from the plan:** no "mixed" stage with a biome change. Trail runs keep one landscape for now (biome changes
  rely on tunnels, which trails don't have). The 6th fixed stage is a second alpine one, "Rock Garden".

Original brief:
- Owns: `src/trail/track.ts`, `segments.ts`, `biomes.ts`, `specs.ts` (`TrailSpec`, `trailSpecFromSeed`, `TRAIL_STAGES`),
  `scripts/trail-stats.ts`, `trail-fingerprint.ts`, `trail-era-check.ts`.
- Done when: the stats for 50 seeds per biome match 2.2 and 2.3 (type mix, width histogram, gate spacing, jumps per km,
  landing checks); the same seed gives the same trail; trail-era-check passes with 2 made-up future biomes.

### WP2 · Buggy physics · Opus · L · **DONE (branch `trail/wp0`)**

What landed:
- `vehicle.ts`: `VehicleGeometry` + `RALLY_GEOMETRY` (the old fixed wheel/body/inertia/reset numbers) and
  `Vehicle.setGeometry()`, so one `Vehicle` can be switched between a rally car and the buggy. New params
  `landingSpeed` (5, as before) and `airPitchRate` (the pitch speed air pitch builds up to). Rally benches unchanged.
- `src/trail/vehicle.ts`: `BUGGY_GEOMETRY` (matches the WP3 model's `BUGGY_LAYOUT`), `BUGGY_PARAMS`, `makeBuggy(car)`,
  `makeRallyCar(car, geometry)`. Long travel (0.62 m), 0.46 m wheels, softer springs, a progressive bump stop,
  air gravity 1.12, air pitch 1 rad/s² capped at 1 rad/s, landing knocks only above 9 m/s, 420 Nm with a shorter
  final drive, lighter assists.
- `scripts/trail-bench.ts`: a test strip (whoops, kicker, big jump, air pitch, drop, rock garden; buggy vs rally car)
  and an autopilot down the six fixed stages. `fails: 0`.
- Trail hills capped at E4 (E5's 25% grades and drops beside a 3 m wide lane were too much).

Measured: whoops 12 × 0.5 m at 80 km/h, buggy out at 104 km/h with no knocks, rally car 68 km/h with 4 knocks.
Big jump 2.6 m: 0.7–1.2 s of air; neutral input lands level, throttle held lands 9–21° nose-high (rear wheels
first), brake lands nose-down. Fixed stages on autopilot: no resets, no landing knocks (rally car: 19).

Notes for later:
- **WP6:** `knock.ts` still uses the rally body size (0.88 × 2.05) for knock-down props; use the vehicle's geometry.
  The headless bench has no trees (they come with the tile meshes), so tree hits are untested.
- **WP7:** big jumps give about 1 s of air; make them bigger if they feel tame. Shelf roads (a drop on one side) are
  on in all four landscapes; check they suit narrow trails.

Original brief:
- Owns: `src/trail/vehicle.ts`, `src/trail/bumps.ts`, `scripts/trail-bench.ts`.
- Done when the bench passes: straight whoops at 60 km/h with no rollover, a big jump landed nose-level with
  neutral input, the pitch control can save a nose-heavy jump, a rock garden can be crawled, and the rally benches
  are unchanged.

### WP3 · Buggy model · Sonnet · M · **DONE (merged into `trail/wp0`; hand-over in docs/trail-handover/)**

**Colour picker deferred (user, 2026-12-08):** WP3 builds the buggy with one fixed default livery, but keeps the body
colour as a single input (`BuggyColors`), so the picker can be added later without touching the model. See **Later**.

- Owns: `src/trail/buggy.ts`, `src/trail/buggyPaint.ts`, `src/trail/colors.ts` (the 12 swatches and accent derivation).
- Done when: the buggy shows in a garage-style preview with animated suspension, in every swatch;
  it has at most the heaviest rally car's triangle count + 30%; damage parts break off.

#### WP3 rework: the Baja Bug · Sonnet · **DONE (branch `claude/trail-wp3-bajabug-c6c212`)**

The tube-frame buggy is replaced by a Baja Bug (asked for by the user). The class is still `BuggyModel`, with the
same public members, so `mode.ts`, `menuScenes.ts` and `main.ts` are unchanged.

- `buggyParts.ts`: lofted beetle shell with an upright windscreen, long roof and one sweep down over the exposed
  engine; high smoked side windows (raked front one, D-shaped rear one) with flat white trim, a rear window reaching far down
  the tail, a long rounded nose, body-coloured fenders with an accent lip over dark wheel arches and sills joined by running
  boards, large headlamps sunk into the front fenders, a black basket roof rack on four feet with wooden slats, four lamps,
  bare flat-four with two stingers and a rear cage, bull bar, snorkel, aerial with pennant, number on the doors and the roof. Round
  tyres with a painted tread (rows of the palette texture). No spare, no brand marks.
- `liveries.ts` (new): `BuggyColors` is now `{body, accent, stripe, wheel, cage}`. Every painted vertex looks up a
  slot of a small palette texture; `BuggyModel.setColors()` repaints in place. `BUGGY_LIVERIES` has five presets
  (TANGERINE is the default). One material for shell and wheels per model.
- Damage parts: `glassL/R` smoked side windows (crack and break like a rally car's) · `wing` light bar · `bumperF` bull bar · `bumperR` engine cage ·
  `mirrorL/R` **front fenders with headlamps** · `bonnet` nose lid (pops loose only).
- Counts: 9816 triangles (tube buggy 8952, +9.7%), ULTRA LOW 4508 (was 4106, +9.8%); both near the +10% limit; two more draw calls than before for
  the two glass meshes.
- Physics: `wheelRadius` 0.46 → **0.51** and `finalDrive` 6.2 → 6.87 (same pull and revs).   `BUGGY_GEOMETRY.halfL` 2.1 → 2.2 for the longer nose and `wheelX` 0.88 → 0.95 so the tyres stand out wider; the car stands 5 cm higher. `trail-bench.ts` `fails: 0`, stage times within 1 s.
- The fenders sit close over tyres that stand a little wider than them. Past 7 cm of rise above standing,
  `BuggyModel` draws the body higher instead of letting a wheel into a fender (`BUMP_ROOM`, drawing only; physics,
  camera and collisions are unaffected).
- `camera.ts`: trail bonnet eye at (0, 1.0, 0.8).

**Follow-ups after the rework (user decisions 2026-12-09):**
- **Words:** keep "buggy" in what the player reads for now (user).
- **Colour picker** (see Later): the model side is ready.
- **Ghost: DONE** (`claude/trail-ghost-knock-b01b0c`, merged): trail runs show a see-through Baja Bug ghost; rally keeps its ghost.
- **`knock.ts`: DONE** (same branch): knock-downs are sized by the driven car's geometry; rally values unchanged.
- **WP7 tuning: still to do** (needs playtests): a rear-engined bug suggests a centre of mass further back, a little
  more mass on the rear, rear-biased drive (`frontDrive` 0.35 → ~0.2), a livelier tail and air pitch that feels the
  heavy rear. The roof lamps and rack reach about y 1.27, just above the body box top of 1.25.
- **Engine voice: DONE** (`claude/trail-bug-engine-018cc5`, merged): four flat-four options on `bug-engine.html`;
  the user picked **B · Baja race** (open stingers, raspy, pops on lift-off), now the bug's voice in trail runs.
- **WP8 dioramas: DONE** (`claude/trail-menu-props-d1756a`, merged): the bug parks three-quarter on to the menu camera
  with its own tracks curving in, plus a camp (`campProps.ts`: jerry cans, leaning spare, tool roll or box, folding
  chair, tarp), +2 draw calls and ~1.4k triangles per scene. The camera still orbits, so three-quarter is the opening
  view. At 1024×768 the menu panel covers the car (focus logic in main.ts).
- **WP9 checks: DONE**, see WP9 below.
- **Glass: DONE** (`claude/trail-bug-glass-84cd62`, merged): windscreen and rear window go intact → cracked (starburst
  from the hit side) → smashed, with pooled shards; repair resets. +22 triangles, +1 mesh (9838 tris on HIGH).
  Checked with injected hits, not a driven crash.

### WP4 · Markers, smoke and tyre tracks · Sonnet · M · **DONE (merged; see docs/trail-handover/)**
- Owns: `src/trail/marks.ts`, `src/trail/smoke.ts`, `src/trail/tracks.ts` (strip builder from a polyline).
- Done when a demo scene shows sticks in all biome palettes, cairns, flags and a tyre-track strip,
  with ≤ 2 draw calls per marker type and smoke animating only near the camera.

### WP5 · Off-road audio · Sonnet · S · **DONE (merged; see docs/trail-handover/)**
- Owns: `src/sound/offroad.ts`. Thumps, bump-stop clunk, landing, rattle, all from `WheelState`, all procedural.

### WP6 · Integration + menu toggle · Opus · L · **DONE (branch `claude/trail-wp6-integrate-d29464`)**

What landed:
- `src/trail/view.ts`: `TrailView extends EndlessView`. `tintRoad` fades the ribbon into the verge by clarity
  (grass strip between two-track ruts, sandy wash floor); `dressPiece` adds gate sticks + smoke, tyre tracks on the
  racing line where clarity < 0.9, cairns by single tracks and orange flags over open ground. One SmokeField and one
  tyre-track material per run, in the kit's shared set.
- `src/trail/mode.ts`: trail run glue. `TrailRun` (gates judged when the car comes level: |side| ≤ half + 0.5 m;
  route gates only, warning gates never penalise; +`GATE_PENALTY` per miss), reset onto the racing line (never behind
  the last gate passed), `offBy` = distance outside the corridor for the auto reset; `TrailHud` (GATES n/m · +x S under
  the clock, an arrow to the next gate where clarity < 0.55); records/ghosts as `trail:best:<key>`, saved trails as
  `trail:saved`; share codes `TRAIL-<seed>-<LANDSCAPE>-<km>[-E<era>]` (km 0 = endless; a fixed stage's code maps back
  to it); trail menus (TRAIL STAGES, TRAIL BUILDER seed/endless, SAVED TRAILS, results); stand-in backdrop scenes.
- `main.ts`: a GAME row (RALLY · TRAIL stepper, ←/→ or tap) at the top of the main menu, saved in `settings.menuMode`;
  `useVehicle()` swaps buggy ⇄ rally car (model, physics via `makeBuggy`/`makeRallyCar` + car tuning, off-road audio,
  camera preset); `loadEndless` takes a `TrailSpec`; branches in startRun, simStep (gates), resetToRoad, the auto
  reset's distance, updateHud, finishRun (`finishTrail`), the pause menu's QUIT and the parked menu car.
- `camera.ts`: `setPreset('trail')`: chase views ×1.14 further, ×1.22 higher, bonnet eye raised. `audio.ts`:
  `setOffroad` / `resetOffroad` (WP5 hand-over); rally skips nothing. `settings.ts`: `trailBuilder`, `trailSeed`,
  `trailBiome`, `trailKm`, `trailEndlessBiome`, `trailEndlessKm`.
- Checked in the browser: all 6 fixed stages, a seeded stage (from its share code), a 10 km endless run and a forever
  run (END RUN) to their results; gates passed and missed (toast, clock, results); manual and auto reset; toggle
  persists over a reload and swaps menus and backdrop; rally stage afterwards with the rally car's exact params.
  Rally baselines (era, tire, crash, fingerprint 120) identical; trail fingerprint = WIP baseline, 0 stream mismatches.

Notes for later packages:
- **WP7:** the trail sector length (`TRAIL_SECTOR_KM` = 2 in mode.ts) shapes the route (gantry easing): keep it when
  freezing. Open-ground gates are 20–27 m wide, so missing one takes real effort; tune `half`/`GATE_SLACK`. Warning gates
  carry no penalty (a choice made here). The buggy always runs all-round tyres (no tyre menu on trails). Off-road
  audio has now been wired but still not listened to. Rally roadside dressing (crowds, tape, chevrons, bales from
  `placePiece`) still appears on trails; `knock.ts` still sizes knock-downs by the rally body.
- **WP8 (done since):** `TRAIL_MENU_SCENES` + `trailSceneDresser` in mode.ts were stand-ins (rally diorama builder in the trail
  biomes, tyre tracks, one smoking gate; the buggy is lifted by `buggyLift(PARK_Y)`). Replace them; main.ts calls
  `trail.menuSmokeUpdate` each menu frame. The backdrop disposes scene meshes but not `InstancedMesh`, so the menu
  SmokeField keeps a stale entry per scene built.
- **WP9:** not measured yet. Per piece: ≤ 1 stick mesh + 1 smoke mesh + tyre-track meshes (one per faint run) +
  cairns + flags. `tintRoad` calls `palAt` once per sample. Backups (`save.ts`) only export `project-rally:` keys, so
  trail records and saved trails are not in BACK UP / RESTORE yet (done since, in the WP7 tidy).
- **Later:** the buggy colour picker (no BUGGY menu row yet).
- Owns: `src/trail/view.ts`, `src/trail/mode.ts`, `main.ts`, `camera.ts` (trail preset), `settings.ts` (trail fields).
- Joins WP1–WP5; adds the RALLY/TRAIL toggle and trail menus (stages, builder with seed/endless, saved trails, buggy colour),
  gates, penalty and HUD arrow, trail reset, co-driver calls, records and ghosts under `trail:`, share codes.
- Done when: every content type plays start to finish; the toggle persists and switches menus and the backdrop;
  rally is unchanged (checker).

### WP7 · Tuning · Opus + your playtests · iterative
Buggy feel, type and jump mix per biome, gate density. Then **freeze the 6 stages** (trail fingerprint baseline).

#### User playtest notes (2026-12-09), cleaned and grouped

Some of these reverse earlier decisions: the co-driver calls, the minimap, the auto reset and the sector splits.
Where so, the note wins.

**A. Trail design: the generator. This is the most important group, and it must land before the freeze.**
1. **Much less road.** A visible road should be the exception. The terrain should guide the player: hills, valleys,
   tree lines, shapes. Today even the wide `open` band reads as a road. This also covers WP9 offender 5.
   - Means: lower the share of `dirtRoad`/`twoTrack`, give `open` no flattened band and no road colour, and let
     clarity reach 0 for long stretches.
2. **Stages feel flat.** Give them more relief: hills to climb over and crests to drop off. This needs item C1 (climbing).
3. **Gates do the guiding.** Put a gate wherever the line matters (before a sharp turn, between trees, over a hill),
   and nowhere else. Cutting from gate to gate is allowed, and there can be several ways between two gates.
4. **Even gate spacing:** "a couple" per km (about 2–4) and never bunched. Today they are sometimes too close
   together and sometimes too far apart. Keep the rule that the next gate's smoke is visible from the last one.
5. **Whoops are too common**, and it is unclear that they are fun. Make them rarer and better shaped, or drop some.
6. **Remove the route flags** (the small pennants). Cairns, broken bushes and tracks stay.
7. **No sector splits in trail.** The smoke gates already do that job.

**B. Navigation and HUD**
1. **Co-driver calls → an arrow to the next gate.** It is always on in trail, not only on `open`. The co-driver
   is silent in trail.
2. **Minimap hidden by default in trail.** A setting can turn it back on.
3. **The gate counter shows the total from the start**, for example `0 / 14`.
4. **Auto reset.** Proposal: turn it off in trail. R resets to the last gate passed, and a far out-of-bounds
   limit (about 150 m off the corridor) stays as a safety net.

**C. Bug handling and damage**
1. **More traction and more engine** to climb and descend steeper hills.
2. **Gear hunting (a bug, rally too).** At low speed on a climb, the car can't pick up speed, and the gearbox keeps
   shifting up and down ("can't catch its breath"). This is not intended. It is shared drivetrain code, so fixing
   it **changes the rally baselines**. **The user approved fixing it in rally too (2026-12-09).** Re-record the rally
   baselines after the fix, and keep every other rally behaviour the same. It may also be the cause of C1.
3. **Leaving the trail must not flip the car instantly.**
4. **A side flip catapults the car away.** This is a physics bug, most likely the rollover/crash impulse.
5. **Tougher suspension:** landing from a jump must not break it.
6. **Large bushes (desert):** they slow the car down, but don't stop it dead or do this much damage.

**D. Looks and sound**
1. **Dirt and wear on the bug**, like the rally cars have.
2. **Tyre marks:** shorter, sporadic and more natural, sometimes ridged ruts (a texture is enough) instead of
   long black lines.
3. **Cairns break apart** into small stones when hit, like the rally poles.
4. **More sound when jumping and landing.**

**Duplicates merged:**
- "less road" + "guided by the terrain" + "even the wide route looks like a road" → A1.
- "gates too close or too far" + "a couple per km, not too close" → A4.
- "cannot get traction on an incline" + "engine keeps switching gears" → C2, which is linked to C1.

**Suggested order:**
1. In parallel:
   - B1–B4, A6, A7 (small, no generator change);
   - D1–D4 (looks and sound);
   - C2–C6 (physics, one Opus session; the rally change for C2 is approved).
2. Then the generator rework, A1–A5 (Opus, big), which changes the stages.
3. Playtest everything together.
4. Then C1 and the rear-engine feel, with the live tuning panel.
5. Then sound by ear, a real phone, and the freeze.

**Status (2026-12-10): DONE and merged into `trail/wp0`** (hand-over notes in `docs/trail-handover/wp7-*.md`):

| Work | Merge / commit |
| --- | --- |
| Physics C2–C6: gear hunting (rally too, baselines re-recorded), leaving the trail, roll catapult, landings, soft bushes | `dac2cc8` |
| HUD and rules B1–B4, A6, A7 | `ba35ddf` |
| Looks and sound D1–D4 | `c7720c7` |
| Follow-ups, approved by ear: louder, short jump and landing sounds; lighter bushes with their own sound | `f5835c7` |
| Generator round 1 (A1–A5): little road, relief, gates guide the way, rare whoops | `04dc670` |
| Rounds 2 and 3: route hidden on open ground, several ways between gates, gradual fades, less road | `aaebf56` |
| Every gate mandatory, judged by a real crossing test (`gates.ts`, `scripts/trail-gates-test.ts`) | `f3f58ca` |
| Round 4: a readable line over open ground, stage styles, gate widths (floor 8 m, open ground 12 m) | `32a3aed`, style in the stage list `3de18c8` |
| Round 5: gates that read the right way through, boards and lead-in stones | `e8eb4df` |
| Orange warning gates count like any other | `a9e7be4` |
| Cacti fall over | `7ba0d5e` |
| Phone performance: Dune Run +4% draw calls over rally desert at phone size, others under rally | `102ba26` |
| Live tuning panel for the bug (T), TUNED badge, tuned runs not saved | `f036dd6` |
| Tidy: trail data in backups (`src/saveData.ts`, `scripts/save-test.ts`), dead code, this plan | `cfd3213` (backup and restore checked in the browser) |

**Remaining:**
- **In progress, own sessions (2026-12-10):**
  - Bug colour picker: rally-style turntable, 8–10 colourways each with its own styling, same model.
  - Flips and resets. Rally cars no longer flung after a side roll (user approved; re-records crash baselines).
    Trail: on its side or roof for ~3 s → righted where it lies; R rights it in place, or if upright and stuck puts
    it on the nearest trail point (never past the next gate); no more reset to the last gate. Rally keeps its rule
    (auto only with Auto reset on). Both: a sturdier "can't get back" check.
  - Full Trail Builder: style, time/weather/season, gates and road, jumps and hills, sections that change along
    longer trails; in share codes, old codes unchanged.
- **C1** grip and engine, and the rear-engine feel: playtest rounds with the user, using the T panel.
- **Sound by ear:** cactus, off-road, engine.
- **A real phone.**
- **Freeze the 6 stages: DONE (0.27.0).** `docs/baselines/trail-fingerprint.txt` is the frozen baseline; trail
  records moved to `trail:best2:` and the old ones are cleared on start.
- **Release:** version 0.27.0; README "Trail mode" section is written (add the builder, colours and resets once
  merged); What's New draft below.
- **Merge to `main` and push** (the user's call).

**What's New draft** (for `CHANGELOG` in `src/version.ts` at release; update once the open sessions land):

```ts
{
  version: '0.27.0',
  date: '<release date>',
  title: 'Trail mode',
  notes: [
    'A second game: switch the main menu from RALLY to TRAIL for off-road racing in a Baja Bug across desert, moorland, alpine meadows and jungle.',
    'No road to follow: find your own line across open ground through every smoke gate, in order. An arrow points to the next one.',
    'Six trail stages, each built for speed, terrain or a mix, plus a Trail Builder for seeded, shared, saved and endless trails.',
    'Knock over cacti, push through bushes and land big jumps; press T during a trail run to tune the bug.',
    'Rally: the gearbox no longer hunts between gears on slow climbs.',
  ],
},
```

### WP8 · Menu backdrop scenes · Sonnet · S · **DONE (branch `claude/trail-wp8-scenes-e9782b`)**

What landed:
- `src/trail/menuScenes.ts`: `TRAIL_MENU_SCENES` + `trailSceneDresser` for desert, moor, alpine and jungle: no road;
  the buggy stands in its own tyre tracks (an older pair strays off), three smoke gates (ahead, behind, a warning one),
  cairns, flags, broken bushes, and per landscape boulders, tufts, peat pools / mud puddles and logs.
  `mode.ts` re-exports it, so `main.ts` is untouched.
- `menuScene.ts`: `SceneSpec.offRoad` (no ribbon or marker posts, ground at wheel height, a worn soil strip, foliage
  kept off the tall-screen camera ring) and `root.userData.onDispose`. Both off for rally.
- The smoke leak is fixed: `onDispose` removes the scene's smoke, knock-down sticks and instance buffers. Over 40
  RALLY/TRAIL toggles the smoke list stays at 1 (0 on rally) and draw calls and geometry count stay flat.
- Checked: typecheck; era, tire and crash baselines identical; the six rally backdrop scenes hash the same as before
  (seeded `Math.random`); the four scenes at desktop size and the mobile preset.
- To note: on a phone the menu panel covers almost all of the backdrop (rally too); the phone framing was checked
  with the panel hidden.

Original brief:
- Owns: `src/trail/menuScenes.ts`. Four trail dioramas through WP0's backdrop hook. Done when they're checked in the browser.

### WP9 · Performance and looks pass · Sonnet · S–M · **DONE (`claude/trail-wp9-perf-812f78`, merged)**

- Fixed: tyre tracks are at most one mesh per piece, built in 60 m chunks (worst streaming step 4.4 → ~0.4 ms);
  off-road audio levels are only scheduled when they change. No leaks (8 km endless, 8 restarts, 40 menu toggles).
- Budget (trail vs endless rally, same landscape): moor, alpine and jungle at or below rally. **Desert on HIGH is over
  the +15% budget**: draw calls +22% desktop, +48% mobile preset (frame time +17% / +36%), mostly road pieces
  (115 vs 65) and terrain tiles (73 vs 53), not trail marks. Measured on an M4 in the pane; no real phone.
- Remaining offenders, proposed:
  1. **DONE** (`claude/trail-wp9-scenery-798975`). Hooks `EndlessTrack.rallyDressing` and `EndlessView.markerPoles`
     (both true for rally): trails place no chevrons, bales, spectators, tape or start boards, and no red/white marker
     poles; gantries and the stop board stay. Bales, spectators and marker poles were collidable/knockable, so trail
     physics changes there (only there). Trail roadside trees moved (the piece RNG draws fewer numbers). Hook
     `EndlessView.addRocks`: a trail bakes each piece's rocks and pebbles into one mesh (3 calls → 1). Why the rest:
     the twisting trail has ~8 road pieces in view where the rally road has ~3 (about 8–10 calls each), and more tiles
     in view. Desert, Dune Run vs endless rally desert, draw calls: desktop HIGH +30% → **+5%**, ULTRA +11% → −12%;
     mobile preset HIGH +50% → **+19%** (pieces 92 → 55 vs 29, tiles 58 vs 32: still over), ULTRA +15% → −10%.
     Frame time noise is ±20% between runs; trail ms went down in all four. Left: mobile HIGH tiles.
     **Mobile HIGH now in budget** (same branch, on top of `trail/wp0` 1a35b67): `TrailView` drops a piece's small
     things (grass tufts, bushes, rocks and pebbles, tyre tracks, cairns, flags) once their nearest point is
     `fogNear + 0.85 · fogFar` off (about 84% fogged, several metres a pixel; 1145 m in the desert on HIGH, follows
     weather and ULTRA's short fog). Road, verge, trees, gates and smoke stay. Per frame, from `update`; trail only,
     view only (no rally code touched, physics and knock-downs unchanged). Pixel check on the mobile desert view: the
     image change is smaller than two frames of the same scene (grass wind), no popping or holes. Draw calls, trail
     before → after vs endless rally of the same landscape (seed 1234), mean over 1 km:
     | | Dune Run (desert) | Heather Tracks (moor) | High Pasture (alpine) | Mud and Vines (jungle) |
     |---|---|---|---|---|
     | mobile HIGH | 171 → **164** vs 144: +19% → **+14%** | 90 → 90 vs 128 | 96 → 96 vs 133 | 91 → 91 vs 128 |
     | mobile ULTRA | 77 → 74 vs 86 | 70 → 69 vs 86 | 74 → 73 vs 88 | 71 → 71 vs 85 |
     | desktop HIGH | 187 → 179 vs 178: +5% → +0% | 104 → 104 vs 150 | 108 → 108 vs 157 | 109 → 108 vs 145 |
     | desktop ULTRA | 83 → 80 vs 95 | 75 → 74 vs 96 | 81 → 80 vs 99 | 78 → 77 vs 91 |
     Frame time (mean ms) went down or stayed within noise everywhere (Dune Run mobile HIGH 5.09 → 4.91 vs rally
     4.41). Dune Run's remaining excess is terrain tiles (mobile HIGH 57 vs 30 calls): the twisting route keeps about
     twice as many tiles in front of the camera. Next lever if needed: tree cards of far tiles.
     **After main 0.26.3 (3D jungle trees, new wind; `trail/wp0` f2bedab): still in budget, no fix needed.**
     Mud and Vines and an endless jungle trail vs endless rally jungle (seed 1234); calls · ktris · ms mean/p95:
     | | Mud and Vines | jungle endless trail | rally jungle |
     |---|---|---|---|
     | mobile HIGH | 190 · 1660 · 14.0/21.1 (was 91) | 196 · 1314 · 12.5/18.5 | 257 · 1663 · 14.2/21.8 |
     | mobile ULTRA | 70 · 92 · 6.8/9.9 | 67 · 95 · 6.5/9.3 | 85 · 101 · 7.0/9.8 |
     | desktop HIGH | 238 · 2045 · 16.0/22.6 (was 108) | 233 · 1618 · 15.5/20.9 | 306 · 2092 · 16.7/22.5 |
     | desktop ULTRA | 76 · 100 · 6.8/9.6 | 73 · 106 · 6.8/9.3 | 91 · 109 · 7.0/9.6 |
     Dune Run mobile HIGH 164 vs desert 144: +14% (unchanged). The 3D trees about double jungle draw calls and bring
     ~1.7–2 M triangles on HIGH, the same for rally and trail (trail 22–26% fewer calls, equal frame time). ms here are
     not comparable with the tables above: the pane was occluded, frames paced by a timer. Wind: every trail foliage
     mesh (tufts, bushes, cards, 3D trees, broken bushes, menu tufts) is instanced, so the per-instance phase holds:
     trees bend as one body, neighbouring tufts differ in phase. Screenshots: notes `wp9-jungle-shots/`.
  2. **DONE**. Dune Run: the dark bands were shelf-road cut faces and drops (rock-coloured, away from the sun) on a
     20–24 m wide wash/open ground. `TrailTrack` overrides `shelfGate`: full shelf up to half width 4.5 m, none from
     7 m. Rally desert shelves are on a 7 m road and read as intended. High Pasture: the trail (and rally endless roads
     too, e.g. alpine seed 1234 at 2.8 km) drift up to ~2 km off the guide line, past `CORRIDOR`, so the far ring raised
     its mountains at the edge of the loaded tiles: a sheer wall, in rain a dark shape overhead. `buildFar` now keeps
     the mountains `CORRIDOR` back from the road itself as well as from the guide line. Shared, view only: rally
     baselines identical, but rally far scenery changes wherever its road has left the corridor (the wall is gone there).
     Trail fingerprint: only the ground probe column changed (shelves), 0 streaming mismatches.
  3. **Done.** Night: the bug is very dark from behind (jungle worst); give `buggy.ts` a little self-light. Added an opt-in
     `lift` to `retroMaterial` (a `LIFT` define, so no other shader changes): the bug's paint and metal materials add a cool
     `base * 0.5` self-light scaled by the shader's sun luminance (0 at noon, full at night). No extra draw calls.
  4. **DONE**. Cairns are built 1.4× (about 1.25 m; `CAIRN_SCALE` in marks.ts, also in the menu dioramas) and stand
     0.2 m further out; no marker posts on trails (see 1).
  5. **DONE** in the WP7 generator rework: open ground has no road band any more.
  6. **Done.** `OffroadAudio` rebuilds its noise buffers at each switch to the bug (~9 ms): cache per AudioContext. Now a
     `WeakMap<BaseAudioContext, …>` in `offroad.ts`: the first construction ~6 ms, later ones ~0.1 ms; dispose is unchanged.

Original brief:
Measure draw calls and frame time in the browser pane (desktop + mobile preset, HIGH + ULTRA LOW) on a trail run vs an
endless rally run; screenshot each biome. Report offenders; Opus fixes what needs judgment.

### Checker · Haiku · after every merge
Baselines (rally fingerprint, era-check, tire-bench, crash-bench), plus trail-fingerprint once frozen, typecheck,
build, and a browser smoke test: a forest stage, an endless rally run, a trail stage, toggling the menu.

### Release
Version bump, changelog entry (`version.ts`), README section "Trail mode", including how to add a trail biome.

---

## 4. Cost notes

- Two long-lived lanes instead of many short agents, so each keeps its context and there's little re-reading.
- The contract first (`types.ts`): Lane B never needs Lane A's code.
- Briefs give file paths and line ranges; no agent reads `main.ts`, `stage.ts` or `endless.ts` whole.
- Headless scripts prove generation and physics; the browser is used for looks, the menu and performance (WP6, WP8, WP9, checker).
- Rough sizes: WP0 M, WP1 L, WP2 L, WP3 M, WP4 M, WP5 S, WP6 L, WP7 iterative, WP8 S, WP9 S–M.

## Later (deferred, return to these)

- **Buggy body colour picker** (deferred 2026-12-08). The swatches, the BUGGY menu item and the ghost tint.
  `settings.trailBuggyColor` already exists (default 0, nothing reads it). Since the Baja Bug rework the model side is
  ready: call `setColors()` on `trail.buggyKit().model` with `BUGGY_LIVERIES[settings.trailBuggyColor].colors`, and pass
  the same to `new BuggyModel()` (also on the ULTRA LOW rebuild). Decide between the five liveries and the 12 body
  swatches of the old plan (swatches need accent and stripe derived from the body colour).
- **A style chooser** in the Trail Builder (terrain / speed / mixed; today the seed rolls it).
- **Rally roll catapult:** `springGuard` for rally too. It changes rally crashes, so it needs the user's approval
  and a baseline re-record.
- Washboard and rock gardens are felt but not seen.
- The trail still generates co-driver calls (`CALL` / `INTO` in `track.ts`) that are never shown; remove them if
  trails stay silent.

## 5. Risks

| Risk | Mitigation |
| --- | --- |
| Hooks change rally behaviour | Byte-identical baselines in WP0, re-run by the checker after every merge |
| Generalising `newerBiome` moves rally seeds | Rally keeps its exact inputs and salt; `era-check` + fingerprint prove it |
| Bumps look flat on the 2.5 m grid | Big shapes in the grid; washboard and small rocks only as physics bumps (not drawn yet) |
| Narrow trail + a 2.1 m buggy is frustrating | Further-back trail camera, forgiving rock push-out, any line between gates counts |
| Open ground confuses players (it is most of a trail) | Gate smoke mostly in sight from the last gate, HUD arrow, worn line, tracks and cairns, gates turned the right way; playtest |
| Tuning changes break fixed-stage records | Freeze the 6 stages with the trail fingerprint only after WP7; clear older trail records then |
| Smoke columns cost too much on phones | Billboards, nearest 6 animated |

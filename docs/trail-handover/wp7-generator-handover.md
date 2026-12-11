# WP7 hand-over: trail generator rework (playtest notes A1–A5)

Branch `claude/trail-wp7-generator-44ffbf`, on top of `trail/wp0` f5835c7. Not pushed or merged.
Trail generation changes on purpose (the stages are not frozen yet). Rally is unchanged.

## What changed

**A1 · Much less road** (`segments.ts`, `biomes.ts`, `view.ts`, `track.ts`)
- New kind mix in every landscape: `open` is now the most common kind, and `dirtRoad`/`twoTrack` are rare.
  The "never two open stretches in a row" rule is gone: open ground carries on with odds 0.45, so it runs for
  kilometres. Only the first 200 m (the start gantry) are always dirt road.
- `open` no longer has a 25–60 m flattened band. Its half width is now only the strip earlier cars wore
  (2.2–3 m), with clarity exactly 0. On open ground no road ribbon and no verge strip is drawn (new view hook
  `drawRoadAt`), and the ground has no verge-coloured band (`TrailView.groundAt`). Only tyre tracks cross it.
- The land beside a trail is no longer levelled or held low for the view (new hook `openVergeAt`: 1 for rally;
  for trail it follows the kind), and the trail leans with the hillside (up to 20% across; never off-camber in
  a sharp corner). Open ground and washes get no shelf cuts.
- Clarity: two-track 0.7 → 0.5, single track 0.55 → 0.32, wash 0.3 → 0.18, open 0.08 → 0. Faint trails fade
  toward the colour of the ground they lie on, not toward the verge colour.
- Off the trail, the land within 28 m is driven as trail ground (`onRoad`, the ground grip). Before, it was the
  landscape's rough verge, so cutting between gates was penalised.
- Boulders over open ground and in the washes (`placeSetPieces`), kept clear of the racing line and of every
  gate's sticks. With trees and slopes they shape the line between gates.

**A2 · More relief** (`track.ts`, `types.ts`, `biomes.ts`)
- Each landscape has `relief: { climb, grade }`: desert 80 m/km and 25%, moor 100 and 27%, alpine 135 and 30%,
  jungle 105 and 28%. `TrailTrack.fitRelief` fits the land's long swells (up to 200, rally endless 120) so a trail
  over it climbs that much.
- Away from the roads, the trail's profile follows the land itself (`landProfile`: lightly smoothed, held to
  the grade), blended by kind (`KindLook.follow`: dirt road 0.3, two-track 0.75, others 1). Then a grade cap
  of grade + 2% over the whole profile, then jumps, drops and whoops on top.

**A3, A4 · Gates do the guiding, evenly** (`track.ts`)
- The old gates (every 80–200 m, open ground only) are gone. Route gates are picked one after another, once the
  road's heights are settled (`decideGates`, after each `finalizeChunk`). The next gate is 150–560 m past the
  last. It goes where the line matters: the apex of a sharp corner (severity ≤ 3), the top of a crest (more for
  a bigger drop beyond), a neck, the way into open ground. These count less on a clear road. Spacing near
  330 m is preferred.
- **The next smoke must be in sight from the last gate** (eye 1.6 m, 10 m up the plume, over the land and the
  trail between). If nothing in 150–560 m is in sight, the gate goes at the farthest visible spot down to 80 m.
  If nothing is visible at all (the trail rounds a hill), the best hidden spot is used: about 7% of gates.
- Never on a jump, a drop or whoops, nor within 90 m of a warning gate. Width: 5 m half on open ground, the
  trail's half + 1.2 m elsewhere (washes + 0.6, at most 8 m). Cutting from gate to gate is fine.
- Pieces are only placed after their gates are decided (checked: 0 late of 586 pieces, streamed like a drive).

**A5 · Whoops rarer and better shaped; big jumps outside the desert** (`track.ts`, `biomes.ts`)
- Whoops: at least 1800 m apart, only on a straight run (heading within 0.3 rad, no corner of severity ≤ 3
  near), 7–11 bumps at one even spacing of 8–10 m, 0.35–0.5 m high. Before: 6–14 bumps, 6–10 m, 0.3–0.7 m,
  anywhere.
- Big jumps: straight test 0.24 → 0.28 rad, no minimum half width (it blocked open ground), higher rates
  outside the desert. Kickers unchanged.

**Sector leftovers:** the trail no longer eases its width or raises clarity at the old sector boundaries
(`gantryNear`, `nearGantry`, `halfAt`). Only start and finish keep that. The rally crowds at sector boundaries
were already gone on trails (`rallyDressing` false). Sectors still drive weather changes in a run.

## Hooks added to shared code (rally default = today's behaviour)
- `EndlessTrack.openVergeAt(i)` → 1 (`src/endless.ts`, in `ensureHeights`: 1 takes the exact old code path).
- `EndlessView.drawRoadAt(i)` → true (`src/endlessMesh.ts`: ribbon and verge strips). Also: a piece whose
  ribbon or verge is empty adds no mesh (never the case for rally). `Pal` is exported (type only).
- Overrides in `TrailTrack` only: `fitRelief`, `computeBank`, `finalizeChunk`, `shelfGate`, `placeSetPieces`.

## Numbers, before (f5835c7) → after

`deno run -A --unstable-sloppy-imports scripts/trail-stats.ts 12` (12 seeds × 8 km per landscape). The script now
also reports road share, the clarity spread, gate gaps (including start and finish) and grades.

| | desert | moor | alpine | jungle | 6 fixed stages |
|---|---|---|---|---|---|
| road (dirtRoad + twoTrack) | 56% → **17%** | 70% → **23%** | 51% → **15%** | 62% → **22%** | 60% → **21%** |
| open ground | 18% → 59% | 10% → 61% | 5% → 54% | 4% → 42% | 10% → 54% |
| clarity < 0.1 | 9% → 57% | 5% → 59% | 2% → 52% | 2% → 41% | 5% → 53% |
| clarity ≥ 0.7 | 45% → 9% | 52% → 9% | 44% → 9% | 48% → 10% | 48% → 12% |
| longest run at clarity < 0.1 | 165 → 2957 m | 155 → 2566 m | 150 → 2380 m | 154 → 2765 m | 145 → 2393 m |
| route gates per km | 1.30 → **2.96** | 0.73 → **2.95** | 0.36 → **3.13** | 0.24 → **3.05** | 0.76 → **3.19** |
| gate gap min / median / max (m) | 80 / 574 / 3877 → 90 / 330 / 550 | 81 / 696 / 5418 → 80 / 330 / 560 | 81 / 1197 / 8000 → 80 / 315 / 560 | 81 / 2390 / 8000 → 80 / 315 / 560 | 89 / 693 / 5166 → 85 / 295 / 550 |
| gate gap 10th percentile | 106 → 185 | 107 → 155 | 102 → 165 | 114 → 170 | 103 → 155 |
| whoops per km | 1.21 → **0.24** | 0.66 → 0.15 | 0.36 → 0.06 | 0.67 → 0.06 | 0.76 → 0.14 |
| big jumps per km | 0.24 → 0.38 | 0.15 → **0.33** | 0.10 → **0.25** | 0.07 → **0.29** | 0.10 → 0.17 |
| kickers per km | 2.33 → 2.42 | 1.84 → 2.00 | 1.15 → 1.26 | 1.74 → 1.88 | 1.90 → 1.93 |
| climb + fall (m/km) | 41 → **79** | 65 → **100** | 86 → **128** | 60 → **94** | 53 → **104** |
| grade over 10 m, p90 | 9% → 17% | 14% → 23% | 18% → 28% | 13% → 22% | 12% → 24% |
| steepest grade, off jumps/drops/whoops | 27% | 29% | 32% | 31% | 32% |
| steepest grade incl. features (max) | 30% → 33% | 36% → 40% | 38% → 44% | 38% → 39% | 28% → 47% (a drop's step) |

Gaps under 150 m (about 2%) are the in-sight fallback above. Build time is about the same (≈ 0.3 s per 8 km).

Per fixed stage (route gates, gaps from start to finish, open share, climb, features):

| stage | before | after |
|---|---|---|
| Dune Run, 6 km | 11 gates, gaps 97–1627; open 20%, road 63%; 44 m/km; whoops 8, big 2 | **18** gates, 170–530; open 67%, road 6%; 89 m/km; whoops 1, big 1 |
| Dry Wash, 9 km | 10 gates, 103–2818; open 16%, road 49%; 45 m/km; whoops 9, big 0 | **30**, 130–550; 62%, 24%; 84 m/km; whoops 2, big 2 |
| Heather Tracks, 7 km | 3 gates, 103–5166; open 6%, road 63%; 28 m/km; whoops 3, big 0 | **20**, 100–550; 75%, 20%; 75 m/km; whoops 1, big 1 |
| High Pasture, 7 km | 2 gates, 127–4039; open 3%, road 57%; 73 m/km; whoops 2, big 1 | **26**, 85–430; 40%, 29%; 144 m/km; whoops 1, big 1 |
| Rock Garden, 5 km | 2 gates, 130–3673; open 4%, road 52%; 105 m/km; whoops 1, big 0 | **15**, 95–550; 60%, 16%; 133 m/km; whoops 1, big 1 |
| Mud and Vines, 8 km | 4 gates, 89–3894; open 8%, road 78%; 41 m/km; whoops 9, big 1 | **25**, 95–545; 28%, 27%; 107 m/km; whoops 0, big 1 |

## Checks
- Typecheck clean.
- **Rally: byte-identical.** era-check, tire-bench, crash-bench and the 120-seed fingerprint (run with the
  hooks in place; shared code was not touched after that run).
- Trail fingerprint: `streaming mismatches: 0`. `docs/baselines/trail-fingerprint-wip.txt` re-recorded (every
  trail changed, as expected). A first version had 2 mismatches in the ground probe: the hillside lean read
  the far mountains, which settle as the road streams. It now reads only the land.
- `trail-era-check`: bad 0, moved 0.
- `trail-bench.ts`: strip tests pass, and **the autopilot drives all 6 stages with 0 resets** (the bug, and the
  rally car too). Bug times: Dune Run 5:05, Dry Wash 6:34, Heather Tracks 5:52, High Pasture 6:44, Rock Garden
  5:07, Mud and Vines 8:07 (before: 4:02, 6:15, 5:52, 6:19, 5:05, 6:59; the routes are the same, the climbs and the crests slow it). Two bugs that the bench found on the way:
  - the shelf-road cut (a cliff and a drop) fired on open ground because it is now narrow. Where a trail
    crossed a lake on a causeway, the sides fell 17 m within 6 m. Open ground and washes get no shelf now;
  - off-camber lean in hairpins rolled the cars. In a sharp corner the trail no longer leans out of the turn.
- **Performance** (browser pane, M4, phone preset 375×812, HIGH; draw calls of every render pass of a frame,
  16 steady spots over 1 km, the same harness for all): endless rally desert (seed 1234) **144** (the same as
  WP9). Dune Run before **158** (+10%), after **163 (+13%)**: inside the +15% budget. The extra calls are
  boulders and the few more gates; the ribbon and verge meshes dropped on open ground save some.

## Screenshots
`docs/trail-handover/wp7-generator-shots/` (also in the shared notes folder `wp7-generator-shots/`), desktop pane
800×600, chase camera, a few dozen metres before an open-ground gate:
- `desert-dune-run-open.jpg`: no road band; the land, a boulder and the smoke over the crest show the way.
- `moor-heather-tracks-open-climb.jpg`: climbing a grassy hill to a gate on its crest.
- `alpine-high-pasture-open.jpg`: open meadow, the gate between two tree lines (WP9 offender 5 is gone).
- `jungle-mud-and-vines-open.jpg`: the gate in a gap between jungle trees (rain, sunset).
- `jungle-single-track-into-open.jpg`: a faint single track that fades out into open ground ahead.

## What to playtest
1. **Finding the way.** On open ground, can you read the next gate from the smoke, the land and the arrow? Is
   ~3 gates per km right, or should it be fewer (`GATE_AIM`, `GATE_MIN`, `GATE_MAX` in `track.ts`)?
   About 7% of gates can't be seen from the last one, where the trail goes round a hill. Is the arrow enough there?
2. **Gate width.** Open-ground gates are 10 m wide (`OPEN_GATE` 5). Gates at hairpin apexes should stop you
   cutting across the hill. Too tight, or too loose?
3. **Hills.** Climbs up to ~30% and grades with p90 17–28%. With the current grip/engine (C1 not done yet), does
   the bug get up them from a slow corner, or do some need a run-up? `relief.grade` per landscape is the knob.
4. **Hillside lean** (up to 20% across). Does it feel natural, or tippy? `TILT` in `track.ts`.
5. **Whoops.** Now rare (about 1 per 4–16 km) and even. Are they fun at speed now? If yes, they can be a bit
   more common in the desert (`jumps.whoops`).
6. **Big jumps** now about 1 per 2.5–4 km everywhere. Check one outside the desert.
7. **Boulders** on open ground (desert and alpine most): do they shape the line or just get in the way?
8. **Look.** Does any open ground still read as a road? Faint single tracks and two-tracks still show
   (the exception, as asked). Lakes: a trail can still cross one on a low causeway.

## Left / notes for later
- Grass is still not drawn within the trail's half width + 0.6 m (shared code), so open ground shows a faint
  6 m strip of shorter grass along the line earlier cars took. It reads as a worn line, not a road, so I left it.
- `RESET_BACK_MAX` (300 m, `mode.ts`) now nearly never applies: gates are ≤ 560 m apart.
- The fixed stages' gate totals changed (`GATES 0 / n` and stored records are invalid for these stages; they
  are not frozen yet).
- `.claude/launch.json` got local `rally-gen` (5197) and `rally-gen-old` (5198) entries during the session; not
  committed.

---

# Round 2: hide the route, things grow on it, several ways between gates

The playtest note: the stages still felt scripted, the player could see where the road went, and the terrain
was not engaging enough. Plants should grow on the line, and there should be more than one way between gates.

## What changed
1. **No trace of the route on open ground.**
   - The ground beside the line is no longer shaped around it. The new hook `groundNear` (`endless.ts`) lets the
     trail lay the land itself back over the levelled band. It is held within 2 m + 0.5 × distance of the
     route's ground, so a cutting never turns into a cliff, and it stays dry near lakes. On open ground there is
     no hillside lean either.
   - The cleared tree corridor is narrow (4.5–8.5 m, noisy). It is only cleared fully in gate mouths.
   - The new hooks `growFrom` and `growOut` (`endlessMesh.ts`) let grass, pebbles and undergrowth grow right up
     to and over the line on open ground, spread evenly out to 38 m. Before, they gathered near the road's edge
     and so drew the route.
   - Tyre tracks: one set along the line wherever clarity < 0.9. On open ground there are two more faint sets
     that wander up to ~9 m off it, each with 72% gaps.
2. **Things grow on the line.** Soft, drive-through shrubs grow over open ground (±24 m, one try every 7–18 m),
   in desert, moor and jungle. Rocks and trees stay out of gate mouths only.
3. **Several ways between gates.** On open ground, an island stands between two route gates (≥ 140 m apart),
   chosen per gap: a rock outcrop, a clump of trees (not in the desert), or bushes. If the chord between the
   gates leaves room, it stands on the chord; otherwise it stands beside the line. You go round it on either
   side, or straight through bushes. "On trail" grip now reaches 45 m from the line (`DRIVEN`, was 28), so
   another line costs no grip. Progress, WRONG WAY, out of bounds (150 m) and resets still go by the centreline.
4. **More small-scale relief.** `land()` gets rolls (~42 m), bumps (~15 m) and gullies (thin ~150 m noise
   valleys), per landscape (`MICRO` in `track.ts`). The trail's own profile follows the land under it
   (`landUnder`, a ±20 m mean), so open ground rolls instead of running on a smooth band.

## Shared code (rally unchanged)
- `EndlessTrack.groundNear(h, raw, d, nn)` returns `h`. `EndlessView.growFrom(i)` returns `halfAt(i)`, and
  `growOut(i, off)` returns `off`. Rally takes exactly the old path.

## Checks (round 2)
- Typecheck clean.
- **Rally byte-identical:** era-check, tire-bench and crash-bench diff clean. Fingerprint-120 diff clean too.
- Trail fingerprint: `streaming mismatches: 0`, re-recorded. `trail-era-check`: bad 0, moved 0.
- `trail-bench.ts`: fails 0; **the autopilot drives all 6 stages with 0 resets** (the bug and the rally car).
  Bug times: Dune Run 5:13, Dry Wash 6:51, Heather Tracks 5:57, High Pasture 6:51, Rock Garden 5:12, Mud and
  Vines 8:09 (round 1: 5:05, 6:34, 5:52, 6:44, 5:07, 8:07). The longest air is 0.9–1.6 s.
- Stats: gates 2.96–3.21 per km, gaps 80–560 m, road share 17–23%, as in round 1. New in `trail-stats`: the
  ground grade along the centreline is p90 18–28% and p99 26–38%. Off the features, the max is 36–52%: short
  pitches, the steepest on alpine. A first version reached 75% where massif valleys left the land 12 m under
  the route; the hold on `groundNear` fixed that.
- Performance (same harness as round 1, phone 375×812 HIGH, 16 steady spots): endless rally desert **144**, Dune Run **162 (+12.5%)**, round 1 163. The shrubs and islands are instanced; the dropped verge strips pay for them. (The pane was hidden, so frames were driven by a MessageChannel in place of requestAnimationFrame; draw counts do not depend on timing.)

## Screenshots (round 2)
`wp7-generator-shots/round2-*.jpg` (also in the notes folder):
- `round2-desert-dune-run-open.jpg`: open desert. Brush and stones lie evenly on and off the line, and nothing
  shows where it runs.
- `round2-moor-heather-open-lake.jpg`: heather and bushes over the line, with smoke by the lake.
- `round2-alpine-high-pasture-open.jpg`: a bare rolling meadow, with the smoke far off on the rise.
- `round2-jungle-single-lane.jpg`: a single track under the canopy (for contrast, a track still shows there).
- `round2-jungle-open-clearing.jpg`: a muddy clearing with shrubs and tufts over the line.

## What to playtest (round 2)
1. Can you still find the way on open ground (smoke, arrow, faint tracks), now that nothing marks the line?
   If it is too hard, `OPEN_LINES`/`OPEN_GAPS` in `view.ts` make the tracks stronger.
2. Islands: do they offer a real choice, or just get in the way? Their size and kind mix is in `placeSetPieces`.
3. Small relief (`MICRO`): fun rolls, or too choppy at speed? Gullies are the deepest part (1.3–1.6 m).
4. Bushes on the line: right density? They add a little drag and noise each.

## Left / notes for later
- In fog and rain (Mud and Vines), open clearings read as flat and empty. That is the weather, not missing
  scatter.
- The alpine landscape gets no line bushes (meadow), only the scattered grass and stones.

---

# Round 3: gradual road ↔ open-ground transitions, even less road

The playtest note: where a road starts or ends it does so too abruptly, and there should be even less road, as
little as ~5% where it makes sense, with no hard targets.

## What changed
1. **Every join eases over 200–400 m, a different length at each join** (`segments.ts`). It used to be ±40 m.
   - The layout now gives each sample a weight for the stretch before, its own and the one after
     (`weightsAt`). Width, clarity, how the trail follows the land, and a new per-kind `open` value (open 1,
     wash 0.28, roads 0) are all blended with the same weights, so they fade together.
   - Joins may overlap: a short road between two open stretches may only half appear, as a faint track
     that comes and goes.
2. **Everything that marks a road follows that one fade** (`openShare` in `track.ts`, now the blended `open`
   value):
   - **The ribbon** fades to the ground's colour, edges first and the middle last, and breaks into patches.
     A new rally-neutral hook, `stripAt` (`endlessMesh.ts`), lets the trail leave out single ribbon and verge
     cells, ragged and patchy, below clarity 0.7. So a fading road wears away in pieces and never ends in a
     clean edge across. Single tracks (clarity ~0.32) are always a little broken now.
   - **Width** narrows from the road's to the open line's.
   - **Grass, stones and undergrowth** (`growFrom`/`growOut`) creep in from the edges, then onto the middle.
     Line bushes thin in the same way: the closer the road, the farther from its middle they keep.
   - **Tree corridor**: the clearance is a blend of each kind's clearance, so the corridor closes in slowly.
     Gate mouths are always clear.
   - **Land levelling** (`groundNear`, `openVergeAt`) and the **hillside lean** follow `openShare` and
     `follow`, so they fade the same way.
   - **Tyre tracks**: the racing-line set fades in as the road's own ruts fade (clarity 0.92 → 0.78). The
     other two sets fade in and fan out as the ground opens (spread × `openShare`, gaps 0.58 → 0.72), and close
     back onto the line where a road picks up again. `TrackPoint.w` (`tyreTracks.ts`) gives each point its own
     strength.
   - **Gates** widen with the fade, and the "way into open ground" gate mark sits where the road has really
     faded out.
   - Cairns only stand by a single track that still shows (clarity > 0.15).
   - **The finish**: its run-in picks up the dirt road over 260 m (`FINISH_RUN`); it used to take 43 m.
3. **Less road** (`biomes.ts`, kind mixes). Dirt roads are rare everywhere. Two-tracks stay where they make
   sense: moor tracks and jungle mud tracks. Single tracks stay in the alpine and jungle woods. The first 200 m
   after the start is still a dirt road.

## Numbers (`trail-stats.ts 6`, new line `fades`)
| | road (dirt road + two-track) | clear road (clarity ≥ 0.4) | fades road ↔ open: median (p10–p90) |
|---|---|---|---|
| Desert | 21% → **8%** | 21% → 8% | 250 m (182–531) |
| Moorland | 23% → **12%** | 23% → 11% | 249 m (150–383) |
| Alpine | 17% → **10%** | 18% → 10% | 236 m (150–463) |
| Jungle | 22% → **14%** | 23% → 14% | 246 m (154–571) |
| Fixed 6 stages | 21% → **8%** | 22% → 10% | 200 m (172–292) |

Before round 3 every join took 80 m. 3% of every trail is the start's dirt road. Gates are still 2.96–3.19 per
km, 80–560 m apart. The ground grades are unchanged (p90 19–29%).

## Checks (round 3)
- Typecheck clean.
- **Rally byte-identical:** era-check, tire-bench, crash-bench and fingerprint-120 all diff clean.
- Trail fingerprint: `streaming mismatches: 0`, re-recorded. `trail-era-check`: bad 0, moved 0.
- `trail-bench.ts`: fails 0; **the autopilot drives all 6 stages with 0 resets** (the bug and the rally car).
  Bug times: Dune Run 4:54, Dry Wash 7:22, Heather Tracks 6:04, High Pasture 7:12, Rock Garden 5:04, Mud and
  Vines 7:42 (round 2: 5:13, 6:51, 5:57, 6:51, 5:12, 8:09).
- Performance (phone 375×812 HIGH, same harness): endless rally desert **144**, Dune Run **158 (+9.7%)**,
  round 2 162: fewer ribbon and verge cells.

## Screenshots (round 3)
`wp7-generator-shots/round3-*.jpg` (also in the notes folder):
- `round3-moor-dirt-road-fades-out.jpg` (from above, Heather Tracks start): the dirt road narrows along the
  lake, the grass closes over it, and it is gone by the trees.
- `round3-moor-two-track-picks-up-raised.jpg` (Heather Tracks 4.7 km, from above): open moor in front; the
  two-track picks up out of the grass in broken patches up the hill.
- `round3-moor-open-joins-two-track.jpg` (chase camera, mid-fade): open moor with the two-track picking up
  ahead.
- `round3-alpine-single-track-fades-out.jpg` (High Pasture 0.5 km, from above): a single track through the
  woods breaks into patches and fades into a grassy clearing.
- Dune Run has hardly any road left to fade: it is open sand and washes.

## What to playtest (round 3)
1. Transitions: do they read as a road petering out and picking up? The knobs:
   - `BLEND` (`segments.ts`, the half-length range per join);
   - `WHOLE` (`view.ts`, the clarity under which the ribbon breaks up);
   - `PATCH` (the patch size).
2. Is there too little road now for finding the way? The kind mixes per landscape are in `biomes.ts`.
3. Single tracks are always slightly broken now (clarity 0.32 < `WHOLE`). If they should read as an unbroken
   path, set `WHOLE` to ~0.3.

---

# Round 4: a readable line over open ground, and stage characters

The playtest note: make the trails a little more obvious (in colour or other ways), and let some trails be
about the terrain challenge and others about speed, bumps and jumps.

## 1. A little more obvious (still no road)
Over open ground, and wherever the trail is faint (clarity < 0.6, fading to none by 0.25), the line earlier
cars took now shows (`view.ts`):
- **Worn ground** (`WORN`): about 6 m wide about the racing line (`lineAt`), soft at the edges (2.5 m ground
  grid), in patches. Per landscape:
  - desert: the sand churned darker;
  - moor: the grass trampled brown;
  - alpine: scuffed earth;
  - jungle: mud.

  In each, the ground's bare-dirt texture shows through a little. It is drawn into the ground's own colours,
  so it costs no draw call.
- **Main-line tyre tracks** in longer, steadier runs: gaps 0.72 → 0.36 (`MAIN_GAPS`), patch length 8 → 13 m.
  The two wandering sets are fainter (strength 0.75 → 0.6), so the main line stands out.
- **Fewer plants on the line**, never none. About 55% of the grass, stones and undergrowth that would fall
  within 3.5 m of the centreline is moved off it (`LINE_THIN`), and so are 60% of the line bushes that would
  fall within 3.5 m of the racing line.
- **Natural marks** over open ground, all hidden in the far haze like the rest of the small things:
  - a cairn 3.5–6.5 m off the line now and then (`OPEN_CAIRN`);
  - bushes the cars broke, pushed over the way they went (desert, moor, jungle; `OPEN_BROKEN`);
  - at about 40% of open-ground gates, an old faded flag from an earlier event, off the way in (`OLD_FLAG`).
- **A little more single track and two-track** in each mix (`biomes.ts`). Road share (dirt road + two-track)
  per landscape: desert 8 → 10%, moor 12 → 15%, alpine 10 → 11%, jungle 14 → 16%.

Before and after, the same spot from the chase camera's height:
- `round4-before-desert-dune-run.jpg` → `round4-after-desert-dune-run.jpg`;
- `round4-before-moor-heather.jpg` → `round4-after-moor-heather.jpg`;
- `round4-after-desert-from-above.jpg`: the worn line with its tracks, leading to the smoke.
- `round4-terrain-rock-garden-gate-in-trees.jpg`: a terrain stage, a tight gate between the trees (rain).

The "after" shots use a camera set where the chase camera sits (9 m back, 3.2 m up), along the racing line,
because the car warped in did not face along the line. The routes changed (Dune Run is now a speed stage), so
before and after are the same gate but not the same ground. The hint is meant to be gentle: it reads mostly as
the tracks and the thinner plants leading to the smoke, with the darker band under them. If it is still too
faint at speed, raise `WORN[*].amount`, or `MAIN_GAPS` for less gap.

## 2. Stage characters: `style: 'terrain' | 'speed' | 'mixed'`
- `TrailSpec.style?` (`types.ts`, additive) and `TrailStyle`. The new `trail/style.ts` has `STYLE_LOOK`, the
  multipliers; `styledBiome` applies them to the landscape's relief, jumps and twist; and `trailStyleOf(spec)`
  gives the spec's own style, or rolls one from its seed (34% terrain, 33% speed, 33% mixed).
- **What it scales** (terrain / speed):
  - relief: climb ×1.35 / ×0.75, grade +0.05 / −0.03;
  - small rolls and bumps ×1.35 / ×0.6, gullies ×1.6 / ×0.4 (a deeper gully is as much wider, so its walls are
    no steeper);
  - boulders ×2 / ×0.35, line bushes ×1.2 / ×0.6;
  - twist level +1 / −1;
  - feature rates: whoops ×0.3 / ×3.5, kickers ×0.5 / ×1.8, big jumps ×0.35 / ×2.8, rocks ×2.4 / ×0.25,
    drops ×1.6 / ×0.6;
  - spacing of whoops and big jumps ×1.5 / ×0.55;
  - gates: gap (min and aim) ×0.85 / ×1.15, never over 560 m in any style; width ×0.8 / ×1.2;
  - room the trees leave on open ground ×0.75 / ×1.25.

  Mixed is the landscape as it is.
- **Fixed stages:** Dune Run and Dry Wash are speed; High Pasture and Rock Garden are terrain; Heather Tracks
  and Mud and Vines are mixed.
- **Seeded and endless trails** take the style their seed rolls, through `trailStyleOf`. The builder has no
  style chooser yet: that would be a stepper in `mode.ts`, which another session is changing now.
- **Stage list subtitle: not done here** (it is in `mode.ts`). `specs.ts` exports `trailStyleName(spec)`
  ("SPEED", "TERRAIN" or "MIXED"). The one-line change, in `trailSub` (`mode.ts`, ~line 476):
  `` return `${trailBiomeById(spec.biome).name} · ${kmText(spec.lengthKm)} · ${trailStyleName(spec)}${rec}`; ``

### Per style (`trail-stats.ts 6`: the same 12 seeds over the 4 landscapes, each style forced)
| | terrain | mixed | speed |
|---|---|---|---|
| climb + fall (m/km) | 132 | 96 | 82 |
| route grade p90 / p99 | 30% / 35% | 22% / 30% | 18% / 26% |
| ground grade p90 / max off features | 31% / 61% | 23% / 48% | 19% / 37% |
| turning (deg/km) | 493 | 353 | 260 |
| whoops / kickers / big jumps per km | 0 / 1.0 / 0.13 | 0.14 / 1.8 / 0.39 | 0.28 / 3.5 / 0.74 |
| rocks / drops per km | 0.97 / 0.28 | 0.30 / 0.18 | 0.10 / 0.09 |
| gates per km, median gap | 3.66, 278 m | 3.07, 325 m | 2.82, 378 m |

Whoops stay rare even on speed trails, because they need a straight, even run (`straight` 0.3, no corner
under severity 3). Speed doubles them.

Autopilot average speed (`trail-bench.ts`, the bug):
- speed: Dune Run 81.1 and Dry Wash 81.0 km/h (round 3: 73.4 and 73.3);
- mixed: Heather Tracks 68.8 and Mud and Vines 59.3 km/h;
- terrain: High Pasture 54.2 and Rock Garden 56.5 km/h (round 3: 58.4 and 59.3).

## Checks (round 4)
- Typecheck clean.
- **Rally byte-identical:** era-check, tire-bench, crash-bench and fingerprint-120 all diff clean.
- Trail fingerprint: `streaming mismatches: 0`, re-recorded (every trail moved: the styles and mixes).
  `trail-era-check`: bad 0, moved 0.
- `trail-bench.ts`: fails 0; **the buggy drives all 6 stages with 0 resets**. A first version rolled it on High
  Pasture, where a terrain gully twice as deep but no wider ran along the line: its wall was 85–90% across the
  trail. Gullies now widen as they deepen. The rally car, for comparison only, got stuck once on a single-track
  rock garden on High Pasture (1303); the low car is not built for terrain trails.
- Performance (phone 375×812 HIGH, same harness): endless rally desert **144**, Dune Run **163 (+13.2%)**
  (round 3: 158). The broken bushes and old flags add a mesh in some pieces; all are dropped in the far haze.

## What to playtest (round 4)
1. Can you read the way over open ground at speed now, 100–200 m ahead, without it looking like a road?
   Knobs: `WORN`, `MAIN_GAPS`, `LINE_THIN`, `OPEN_CAIRN`/`OPEN_BROKEN`/`OLD_FLAG` in `view.ts`.
2. Do the speed stages (Dune Run, Dry Wash) feel fast and jumpy, and the terrain ones (High Pasture, Rock
   Garden) slow and technical? `STYLE_LOOK` in `style.ts` holds every multiplier.
3. Terrain ground has short pitches up to ~60% (gully walls, rolls) off the features. Is that a fun challenge,
   or too much for the buggy?

### Round 4 fix: no narrow smoke gates
The playtest note: some smoke gates are far too narrow.

**What changed:**
- **Width floor.** No gate is narrower than 8 m between the sticks (`GATE_FLOOR`, half 4 m; warning gates
  too). Over open ground the floor is 12 m (`OPEN_FLOOR` 6), reached by halfway into a fade. The open-ground
  width itself is 13 m (`OPEN_GATE` 5 → 6.5).
- **Styles above the floor.** Terrain is ×0.8 and speed ×1.2, both above the floor. The old formula never
  actually tightened a terrain wash; now it does, so terrain washes are 9–12 m, down from 11–15 m.
- **Clear mouths.** Nothing hard stands in a gate's mouth: its width plus 3 m, about 15 m either way along the
  trail (`inGateMouth`). The width can be used, and no stick stands in a tree.
  - **Tile forest:** felled when a gate is added (`addGate`), or as the tile grows if the gate came first
    (`populateTile`). The forest left no longer depends on which came first. `treeClear` no longer looks at
    gates, because a tree skipped there shifted the rest of its tile's draws.
  - **The trail's own boulders and island trees and rocks** are taken out after each piece is placed
    (`placePiece`).

**Route gate width between the sticks (m), min / p10 / median, before → after** (`trail-stats.ts 6`, the same 12
seeds per style; `open` = open share > 0.5):

| | terrain | mixed | speed |
|---|---|---|---|
| single track | 4.6 / 4.8 / 5.3 → **8.0 / 8.0 / 8.0** | 5.0 / 5.2 / 5.8 → **8.0 / 8.0 / 8.0** | 6.0 / 6.2 / 6.9 → **8.0 / 8.0 / 8.0** |
| two-track | 5.2 / 5.4 / 6.3 → **8.0 / 8.0 / 8.0** | 5.3 / 5.6 / 6.5 → **8.0 / 8.0 / 8.0** | 6.7 / 6.9 / 7.9 → **8.0 / 8.0 / 8.4** |
| open ground | 6.6 / 8.0 / 8.0 → **12 / 12 / 12** | 8.3 / 10 / 10 → **12 / 12.8 / 13** | 9.9 / 12 / 12 → **12 / 15.6 / 15.6** |
| wash | 11.3 / 13.1 / 15.1 → 9.1 / 10.6 / 12.1 | 10.7 / 12.1 / 15.4 (same) | 13.5 / 15.6 / 17.5 (same) |
| all | 4.6 / 5.4 / 8.0 → **8.0 / 8.0 / 12** | 5.0 / 5.8 / 10 → **8.0 / 8.0 / 13** | 6.0 / 7.0 / 12 → **8.0 / 8.0 / 15.6** |

Hard obstacles in a mouth (stats count, ±8 m along): 0–1 before, but only because the mouths were narrow.
With the wider gates and no felling, up to 11 of 271 stood at a stick. After: **0** in every style.

**Checks:**
- Rally byte-identical (era, tire, crash, fingerprint-120).
- Trail fingerprint: 0 streaming mismatches, re-recorded. `trail-era-check` clean.
- Autopilot: fails 0, the buggy 0 resets on all 6 stages, the same times as before.

## Round 5: gates that read the right way through

The playtest asked for smoke gates placed so the player can't drive through them backwards, with the land and
other cues showing the way.

### Placement (`track.ts`, `decideGates`)
A spot reads the wrong way (`wrongWay`) when any of these holds:
- **Another leg of the route within 80 m** (`otherLegNear`): a part of the trail whose way round is far longer
  than the way across (|Δsample| > distance + 120). It looks 2000 samples back and 380 on (`LEG_BACK`,
  `LEG_AHEAD`); positions are settled 300 m past the heights, so a streamed run decides as a whole one.
- **The new gate lies more than 75° off the last gate's facing** (`TURN_MAX`), so the line from the last gate
  doubles back.
- **The gate is come at from more than 75° off its own facing.**
- **Nowhere within reach ahead of the gate lies in front of it** (just before the trail turns back on itself),
  checked on positions only.

Spots that read the right way are tried first: in sight, else the farthest in sight a little closer, else out of
sight. Only if none is found does it try the same again among the rest.

**Land score (`funnel`, 0 to about 2.5)**, added to the "where the line matters" score:
- walls either side at the gate and 12 and 24 m past it: land rising 0.8–4 m at half + 6 and half + 14 m out,
  as at a gully mouth or a gap between rises;
- a bonus where those walls are higher than 45 m before the gate, so the gap opens toward the way in;
- a climb up to the gate from below (2–6 m over 50 m).

Corner apexes and crest tops already scored.

### Facing
- **New optional field:** `Gate.fx/fz` in `types.ts` (additive). Warning gates leave it unset and stay along the
  trail.
- **How a route gate's facing is set:** a blend of the trail's heading, the chord through the bend 60 m either
  side, and the bearing from the last gate, held within 30° of the trail (`FACE_MAX`). Average turn is 5–9°.
- **What reads it:** `gateFacing(road, g)` in `gates.ts` returns it, falling back to the tangent. The crossing
  test and `pastGate` use it, and so do the sticks (`marks.ts`, square to the facing).
- **Gate test:** `scripts/trail-gates-test.ts` now builds its probe lines in the gate's own frame. Its 60° probe
  failed against a turned gate when measured from the tangent.

### Cues on the gate
- **Board on each stick** at 0.4–0.95 m, 0.9 × 0.56 m, facing the way in in the stick's colour. Its back is dark,
  so from behind a gate shows two dark boards (and blue on the right, red on the left). It is part of the stick
  geometry, so no extra draw call; knocked sticks carry it too.
- **Smoke leans on through the gate:** a per-column lean added to the wind (`aLean`, `SMOKE_ON` 0.45 × `LEAN`).
  From behind, the columns lean toward you.
- **Limewashed low stones:** 3 pairs, 7–23 m before each route gate, in a V opening toward the approach
  (`LEAD_STONES`, cairn mesh squashed, tint over 1). Knockable.
- **Far side a little rougher:** up to 4 rocks beside the way out of open-ground gates, 5–25 m past and flaring
  out (`FAR_ROCKS`). They stay outside the clear mouth.

### Numbers (`trail-stats.ts 6`, the `way` line), before → after

| | another leg within 80 m | next gate behind (> 90°) | last gate behind |
|---|---|---|---|
| desert | 1.4% → 0.7% | 2.1% → 1.3% | 4.1% → 0% |
| moorland | 9.0% → 1.3% | 4.5% → 0.6% | 3.9% → 0.6% |
| alpine | 4.1% → 0.6% | 4.1% → 0% | 5.3% → 0% |
| jungle | 6.3% → 0.6% | 3.1% → 0% | 5.0% → 0% |
| terrain style | 4.3% → 0.9% | 5.1% → 0.6% | 4.0% → 0.3% |
| mixed style | 2.0% → 0.3% | 1.7% → 0.7% | 2.4% → 0% |
| speed style | 0.4% → 0% | 1.5% → 1.1% | 3.3% → 0% |
| fixed stages | 6.3% → 1.5% | 3.9% → 0% | 5.5% → 1.5% |

**What's left:**
- Legs that come back more than 380 m on: a fixed look-ahead keeps streaming exact.
- Stretches where no spot in reach reads the right way: 3 gates of about 1000 in the probe.

**Other effects:**
- Gates per km and spacing barely changed (for example terrain 3.66 → 3.65 per km).
- Widths are unchanged (floor 8 m, open ground 12 m), and 0 hard obstacles in any mouth.

### Checks
- **Rally:** byte-identical (era, tire, crash, fingerprint-120).
- **Trail fingerprint:** 0 streaming mismatches, re-recorded. `trail-era-check` clean. `trail-gates-test`
  42/42.
- **Autopilot:** fails 0, every route gate driven through on all 6 stages, buggy 0 resets (the rally car's stuck
  spot on High Pasture is unchanged).
- **Draw calls, desert phone HIGH:** Dune Run 174 against rally 144 (+20.8%), **over** the +15% budget. But
  trail/wp0's tip without round 5 (3de18c8) already measures **172 (+19.4%)**, up from 163 at round 4, so the
  rise came with the other merges, not from here. Round 5 adds 2 calls; with the stones and rocks off it was 171.

### Shots
- `round5-gate-from-approach.jpg`: the coloured boards facing you, smoke leaning away.
- `round5-gate-from-behind.jpg`: dark boards, red left / blue right, smoke leaning toward you.
- `round5-gate-approach-stones.jpg`: the limewashed stones in a V before the gate, from farther back.

From the chase camera the boards and the colour swap read best. The smoke lean shows mostly from behind or at an
angle. The stones read near the gate, not from 100 m.

# WP7 physics hand-over (playtest notes C2–C6)

Branch `claude/trail-wp7-physics-e279ac`, on top of `trail/wp0` 9cb13cb. Not merged or pushed.

Bench for everything below: `deno run -A --unstable-sloppy-imports scripts/trail-physics-bench.ts [climb|offtrail|roll|land|bush]`
(no argument runs all; `offtrail` takes about two minutes). "Before" numbers are the same bench run on 9cb13cb.

## C2 · Gear hunting (shared gearbox: rally changes too, approved)

**Cause.** The automatic gearbox shifted on engine revs, and those revs come from the faster of road speed and
wheel spin. On a climb on loose ground the rear wheels spin in 1st, and the spin flares the revs past the
upshift point at about 29 km/h instead of 49 km/h. In 2nd the car is far too slow, so the revs fall under the
fixed 3600 rpm downshift point and it drops back to 1st. Every shift also cuts the drive for 0.12–0.16 s, and
on a slope the car loses speed in each cut. The loop repeats about twice a second ("can't catch its breath").
The buggy's lower redline (6800) made it worse: after a 1→2 upshift it lands only ~370 rpm above the
downshift point.

**Fix** (`src/vehicle.ts`, gearbox): shift decisions use road-speed revs (wheelspin still flares the revs you
hear and see). An upshift must leave the revs at least 300 above the downshift point, and a downshift must leave
them 300 under the upshift point. After an upshift the gear is held for 1 s unless the engine labours under
2200 rpm.

**Steep slopes:** yes, this was why the bug couldn't climb on loose ground. On firm dirt it never hunted.

| buggy, full throttle from 10 km/h, 15 s | shifts before → after | km/h at 15 s before → after |
|---|---|---|
| loose, 10% | 79 → 4 | 41 → 152 |
| loose, 20% | 69 → 4 | 33 → 129 |
| loose, 40% | 48 → 2 | 26 → 96 |
| dirt, 10–40% | unchanged (4–2) | unchanged |

**Rally baselines re-recorded** (`docs/baselines/README.md` says why):
- `tire-bench.txt`: tarmac, gravel, sand and mud are unchanged. Rally cars hunted on snow and ice too:
  0–80 km/h on packed snow 4.7 → 3.7 s, on ice 9.0 → 5.4 s. The tyre comparison columns for those rows move
  with it.
- `crash-bench.txt`: 1–2 km/h differences where the car starts at speed in 1st and climbs through the box.
- Era check and the 120-seed fingerprint: byte-identical.

In the browser (Dune Run, full throttle 0 → 145 km/h): 4 upshifts, no hunting.

## C3 · Leaving the trail flipped the car

**Cause: the ground at the corridor edge, not grip or the rollover trip.** The trail uses the rally road's
cross-section: a 0.55 m ditch at the edge plus 2.6 m, then a bank rising at the land's "wall" slope (up to 1:1,
and 2.2:1 on shelf roads). A buggy leaving at speed drops a wheel into the ditch and hits the bank. The wheel
bottoms out in one or two frames, and the stiff bump stop throws the car up and over (trace: vertical speed
2.7 → 7.9 m/s, roll rate −7 rad/s, 1 m past the edge). The grip step at the edge (road 0.86 → sand 0.55) and
the off-road rollover trip (0.3 → 1) made only a small difference: with the trip turned off, the quick flips
stayed.

**Fix:**
1. New hook `EndlessTrack.runout(i)` (default 0, so rally ground is unchanged). `TrailTrack` returns 6 m: no
   ditch beside the trail, and the land rises at most 1:4 for 6 m past the edge before the bank (cap in
   `runoutCap`, `src/endless.ts`). Shelf cut faces and banks now start 6 m out instead of at the edge.
2. The spring guard below (C4) stops a wheel pressed past full travel by a steep face from flinging the car.

| fixed stages, steered off at 50/75/100 km/h every 211 m, both sides (1104 exits) | before | after |
|---|---|---|
| rolled within 1 s of leaving | 17 | **0** |
| rolled within 4 s | 70 | 23 |
| largest energy gained in 0.25 s (J/kg; the engine adds ≤ ~35) | 375 | 30 |

The 23 rolls that remain happen 1.2 s or more after leaving, 30+ m into rough ground at full speed (the test
aims 25 m off the trail and keeps the throttle on).

## C4 · A side flip catapulted the bug

**Cause:** the springs. Two things added energy:
- A car on its side still had wheel rays "touching" the ground. The ray maths divides by `max(0.2, -down.y)`,
  so a ray lying flat reads the ground as near. The springs then pushed along the body's up, which now points
  sideways, and shoved the car along the ground.
- A wheel pressed past full travel at once (a steep face, or a landing on a tilt) sits on a ~100 kN bump stop.
  The stop gives back far more energy than the hit put in, along the tilted body axis.

**Fix:** new param `springGuard` (`src/vehicle.ts`; 0 for rally, 1 for the buggy):
- Each spring fades out as the body tips past ~45–70° from the ground's normal.
- No spring may push its corner out of the ground faster than 3 m/s (`SPRING_OUT`).

Landings are unaffected: there the corner moves into the ground, and the cap is far above the spring force.
I also tried pushing along the ground normal. It works too, but it slows the bug over whoops (86 → 76 km/h),
so I dropped it.

| buggy, sliding sideways tipped 70° | energy gain J/kg before → after | travel m | comes to rest |
|---|---|---|---|
| 40 km/h | 207 → 0 | 30 → 12 | 3.7 → 2.0 s |
| 100 km/h | 417 → 0 | 138 → 70 | 8.1 → 4.9 s |

The trail bench (`scripts/trail-bench.ts`) is otherwise unchanged: whoops exit speed 86 → 90 km/h, jumps land
within 1° of before, the rock garden crawl is the same, and the autopilot drives all 6 stages with 0 resets.

**Rally has the same catapult** (sideways roll: up to 200 J/kg in 0.25 s, sliding 286 m). It is left alone
here (rally must stay identical). Setting `springGuard: 1` in `defaultParams` would fix it and change rally
crash handling, so it needs its own approval and a baseline re-record.

## C5 · Landings broke the suspension

**Cause:** with the throttle held in the air the nose lifts, so the bug lands rear-first. On kickers, drops
and crests the rear springs bottom out at 10–15 m/s. Each knock over the old 9 m/s threshold added about 0.1
suspension damage, which passes 0.4 (HUD "SUSPENSION", less grip) after a few landings. Clean big-jump
landings on their downslope never knocked.

**Fix:** new param `landingSoak` (`src/vehicle.ts`, 0 for rally: the knock speed is `sink - landingSoak`,
which is exactly `sink` for rally). The buggy now uses `landingSpeed` 12 and `landingSoak` 6: damage starts
from a bump-stop slam of about 13 m/s, and a 15 m/s slam bends a corner by 0.05 instead of 0.15.
`src/damage.ts` is untouched, so rally damage is unchanged.

- 5 flat drops of 6 m in a row: susp 0.39 → 0.00. Big jumps at up to 140 km/h with throttle or brake in
  the air: no knocks, before or after.
- Aggressive autopilot on the 6 stages (1.3× the bench's corner speed, throttle held in the air; a scratch
  script, not committed). Worst corner susp before → after: Dune Run 0.22 → 0, Dry Wash 0.77 → 0.25,
  High Pasture 0.42 → 0.03, Rock Garden 0.22 → 0.07, Mud and Vines 0.11 → 0.03. Resets 4 → 0. Heather Tracks
  0.08 → 0.34 is from hitting trees, a different line through it.

## C6 · Bushes stopped the bug dead

**Cause:** roadside shrubs on an endless/trail track are `kind: 'tree', sp: 'shrub'` obstacles, so they hit
like a tree trunk (hardness 1). The rally fixed stages already leave shrubs out of the solids; the endless
roads don't.

**Fix:**
- `Obstacle.soft?: { reach, h }` (`src/stage.ts`, optional, so rally never sets it).
- `TrailTrack.addObstacle` marks every shrub soft: reach 1 m and height 1.7 m per unit of scale (the card is
  2.6 × 1.7 m). That covers the desert and every other trail landscape with shrubs.
- `Vehicle.brush` handles a soft obstacle as brush drag (`BRUSH_DRAG`, a share of the speed for each metre
  driven through it, so about 20–25% through the middle of a big bush at any speed). The first touch is a
  light `hedge` knock at a quarter of the speed: nothing under ~60 km/h, a small dent at 90.

| straight through a scale-1.2 shrub | before | after |
|---|---|---|
| 63 km/h | stopped dead, damage 0.25 | 49 km/h at slowest, drives on, 0.00 |
| 90 km/h | stopped dead, damage 0.31 | 65 km/h, drives on, 0.02 |

In the browser (Dune Run), a scale-0.76 shrub hit dead centre: 86 → 73 km/h at slowest, then 80 and gaining,
+0.015 damage. The bush stays standing: knocking it flat or swapping it for a broken bush is for the
looks/marks lane (`marks.ts` already has broken bushes).

## Checks

- `deno run -A npm:typescript/tsc --noEmit -p .`: passes.
- Rally: era check and the 120-seed fingerprint are byte-identical. Tyre and crash benches are re-recorded
  for C2 only: their output was taken after the gearbox change alone and did not move with C3–C6.
- `scripts/trail-fingerprint.ts`: 0 streaming mismatches. Against `trail-fingerprint-wip.txt`, only the
  height probe (6 m off the centreline) changed, on all 30 trails, from the run-out. Route, profile, widths,
  clarity, features and gates are identical. `trail-era-check`: bad 0, moved 0.
- Browser (desktop pane, Dune Run): clean shifts; steered off the trail at 70–100 km/h four times, no roll;
  through a shrub as above. Full lock held for 2.5 s at 145 km/h still tips it nearly onto its side, which
  is fair.

## Hooks and params added (all off for rally)

- `EndlessTrack.runout(i)` → 0
- `Obstacle.soft`, unset
- `VehicleParams.springGuard` → 0
- `VehicleParams.landingSoak` → 0
- The gearbox change is the only one rally feels.

## For the next rounds (C1 traction/power, rear-engine feel)

- With hunting gone, the buggy on loose ground still spins its rears in 1st (`frontDrive` 0.35, light
  nose). That is C1's traction work, not changed here.
- Leaving the trail at full lock at 140+ km/h can still roll the bug. That's the rollover trip, which is
  physically fair, but tune it there if playtests disagree.

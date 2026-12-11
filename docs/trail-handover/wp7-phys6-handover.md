# Trail WP7 phys6 · Rocks, grip and whoops (hand-over)

Branch `claude/trail-wp7-phys6-54b359`, from `trail/wp0` at 2afdd3b. Not pushed or merged.

The playtest notes, in the player's words:
- "the bug should be able to cross larger objects such as rocks although slowly and with higher challenge as
  the car is more up from the ground and has larger wheels"
- "the traction and grip should be increased a bit"
- "driving over whoops sometimes looks like the car was glued to the surface and just shift up and down over
  the small bumps, this should be fixed to be a little more realistic while still enjoyable"

Rally is untouched: every change is switched off for rally cars, and the rally baselines are byte-identical.

## 1. Rocks the bug can climb

**Before.** A trail rock was a wall. Rocks lower than about 0.4 m were ridden over with no effect at all (an
old "step up" rule for low things). From about 0.5 m up the bug stopped dead against the rock and was shoved
round it.

**Now.** A trail rock up to **0.8 m tall** is something the bug climbs. That's a bit more than its belly
clearance (about 0.5 m) and a bit less than its wheel diameter (1.02 m).
- The wheels ride up the rock and the body tilts.
- The face of the rock holds the wheel back, and the bump of hitting it costs speed. The taller the rock and
  the faster you hit it, the more speed you lose.
- A rock taller than the belly clearance that passes under the middle of the car scrapes the underside. That
  drags the car (it can get beached), and coming down hard on one is a knock.
- Hitting a rock at speed knocks the suspension a little. At 40–60 km/h that's 2–7% of one corner per rock.
  At walking pace there's no damage.
- Rocks taller than 0.8 m stay solid, as before.

About half of the trail rocks fall into the climbable range. That's 55–100 per stage, against 27–145 solid
ones. Rally rocks stay solid everywhere: only trail tracks mark rocks as climbable.

The rock the car feels follows the drawn rock: a rounded dome, as tall as the rock and a little wider than
its base. On a hillside the dome sits on the slope, so there's no step at its downhill edge. The first
browser test found that step: it gave a wheel a 0.16 knock at 18 km/h. With the fix that's 0.00.

Bench (`scripts/trail-phys6-bench.ts rocks`): straight at one rock, holding the speed (throttle up to full).
"Lost" is the slowest speed against the speed you hold. "Left wheels" means the rock is under the left wheels;
"belly" means it is dead centre, between the wheels.

| rock (top above ground) | where | held km/h | before | after: slowest (lost) | after: suspension damage |
|---|---|---|---|---|---|
| 0.24 m | left wheels | 6 / 20 / 40 / 60 | no effect | 5 / 17 / 33 / 44 km/h (24 / 16 / 17 / 26%) | 0 / 0 / 0 / 0.04 |
| 0.24–0.48 m | belly | any | no effect | no effect (it passes under the belly) | 0 |
| 0.36 m | left wheels | 6 / 20 / 40 / 60 | no effect | 32 / 21 / 26 / 40% lost | up to 0.04 |
| 0.48 m | left wheels | 6 / 20 / 40 / 60 | stopped dead, shoved aside | 40 / 25 / 36 / 49% lost | up to 0.05 |
| 0.48 m | left wheels, on a 25% climb | 20 / 40 | **stopped** | 38 / 49% lost | up to 0.03 |
| 0.48 m | left wheels, on a 30% side slope | 20 / 40 | **stopped** | 25 / 37% lost (leans 24°) | up to 0.05 |
| 0.60 m | left wheels | 6 / 20 / 40 / 60 | **stopped** | 46 / 32 / 49 / 59% lost | up to 0.07 |
| 0.60 m | belly | 6 / 20 / 40 / 60 | **stopped** | 22 / 15 / 17 / 24% lost (scrapes) | 0 |
| 0.72 m | left wheels | 6 / 20 / 40 / 60 | **stopped** | 60 / 40 / 57 / 66% lost (leans 14°) | up to 0.04 |
| 0.72 m | left wheels, on a 25% climb | 20 / 40 | **stopped** | 77 / 66% lost: a crawl at 5 km/h | up to 0.03 |
| 0.78 m | left wheels | 6 / 20 / 40 / 60 | **stopped** | 66 / 45 / 61 / 69% lost (leans 16°) | up to 0.03 |
| 0.78 m | belly | 6 / 20 / 40 / 60 | **stopped** | 53 / 38 / 57 / 67% lost (beaches, scrapes over) | up to 0.03 |
| 0.90 m and up | any | any | stopped | stopped (solid, as before) | as before |

At a crawl (6 km/h held), the biggest climbable rocks take 6–7 s to get over, at 1–2 km/h.

In the game (Rock Garden, a 0.60 m rock on a 28% hillside under the left wheels):
- At 18 km/h it dropped to 6 km/h, tilted 17° and climbed over with no damage.
- At 40 km/h it dropped to 14 km/h, with 0.03 suspension damage.
- Screenshot: `wp7-phys6-shots/rock-crawl-rock-garden.jpg` (front-left wheel up on the rock, 3 km/h).

## 2. More grip

The bug's grip is up by 12% (cornering and braking). Drive and brake grip is up by 15%. These are new
defaults, not a panel change: the T panel shows the new values as its defaults, and RESET TO DEFAULTS goes to
them. A player who already saved their own grip values keeps them.

| `scripts/trail-phys6-bench.ts grip` | before | after |
|---|---|---|
| skid-pad (30 m circle), hardpack | 0.30 g | 0.34 g |
| skid-pad, loose verge | 0.24 g | 0.30 g |
| 30% climb from rest, rear wheels spinning (hardpack / loose) | 15% / 34% of the time | 1% / 4% |
| braking 60 → 0, hardpack / loose | 8.3 m / 9.9 m | 7.1 m / 8.4 m |

## 3. Whoops: real wheel travel

**Why it looked glued.** The wheels had no weight. A wheel was always exactly on the ground, or snapped
straight to its lowest point, so it never lagged behind the ground and never skipped off it. The spring left
only 18 cm of droop below the resting position. Whoops are 35–50 cm tall, so in every dip the wheels ran out
of droop and the body had to follow the ground down. After the first few whoops the whole body also kept
bobbing slowly on its springs, about once a second, rising and sinking 20–27 cm.

**Now:**
- **Wheels with weight.** Each wheel has 40 kg and sits on a soft tyre. It moves on its own, so it soaks up
  the bump, reaches into the dip a moment late, and lifts off a crest at speed: a light skip you can see.
- **More droop at the same ride height.** The spring is softer and the travel is 4 cm longer, so the car sits
  exactly as high as before and has the same travel upwards, but has 23 cm to drop into a dip instead of 18.
  A stiffer anti-roll bar keeps the side-to-side lean in corners the same as before.
- **The body settles.** The slow bob after a run of whoops is damped, measured against the lie of the land
  so it doesn't fight hills or jumps.

Bench: 12 whoops of 0.45 m every 9 m, holding the speed. The ground under the car moves 0.45 m.

| km/h | body moves, before → after | body tilts (pitch), before → after | wheels off the ground, before → after |
|---|---|---|---|
| 50 | 0.24 → 0.23 m | 9.8° → 7.1° | 29% → 11% |
| 70 | 0.14 → 0.15 m | 6.6° → 5.1° | 25% → 12% |
| 90 | 0.20 → **0.14 m** | 4.4° → 4.2° | 24% → 31% |
| 110 | 0.23 → **0.16 m** | 3.8° → 3.4° | 26% → 41% |

What this means:
- **At speed** the body moves about a third as much as the ground, where before it was half or more. The
  wheels do the work, and over the crests they unload and skip lightly. All four wheels are never off at
  once for more than 0.06 s, so it never gets thrown around.
- **At 50–70 km/h** the wheels now stay in the dips (off the ground 11–12% of the time instead of 25–29%), so
  the car keeps its grip there.
- **Pitch delay.** The body still pitches 100–160 ms after the ground does. That's slightly less than before
  (100–180 ms), because the softer spring now carries the pitch rather than the dampers, but the body now
  pitches less, so the delay is easier to see against the wheels.
- **Speed.** Speed through whoops is unchanged.

In the game (Dry Wash whoops at 80 km/h): the wheels move against the body, the fronts hang down over a dip
while the rears are tucked up, and there are no console errors. Screenshot:
`wp7-phys6-shots/whoops-dry-wash.jpg`.

## Checks

- Typecheck (`deno run -A npm:typescript/tsc --noEmit -p .`): OK.
- **Rally baselines byte-identical:** era-check, tire-bench, crash-bench and `fingerprint.ts 120`.
- **`scripts/trail-bench.ts`:** 0 fails.
  - Test strip: whoops, kickers, big jumps (landing pitch 5–15°), air pitch, drop and rock garden all pass.
  - All 6 stages: every gate and 0 resets for the bug. The rally car's one reset on High Pasture is the same
    as before.

  Bug times on the 6 stages (before → after):

  | stage | before | after |
  |---|---|---|
  | Dune Run | 4:26.4 | 4:26.5 |
  | Dry Wash | 6:40.1 | 6:41.0 |
  | Heather Tracks | 6:06.0 | 6:06.6 |
  | High Pasture | 7:44.7 | 7:48.3 |
  | Rock Garden | 5:18.4 | 5:18.4 |
  | Mud and Vines | 8:05.8 | 8:05.5 |

- **`scripts/trail-recover-test.ts`:** 0 fails. One case got better: the bug leaning 80° in a V ditch now
  falls back onto its wheels.
- **`scripts/trail-fingerprint.ts`:** identical to before. Trail shapes, gates and streaming are untouched.
- **`scripts/trail-physics-bench.ts`** (the earlier physics fixes):
  - Landings: no knocks, as before.
  - Bushes and cacti: the same within 1 km/h.
  - Side-rolls: no catapult. The most energy gained in 0.25 s is 5 J/kg, against 3 before and 200–400 before
    the WP7 fix.
  - Climbs: 1–4 km/h slower at the top end. The new wheels lose a little to the small surface bumps.
  - Steered off the trail flat-out into rough ground (1104 times): rolled within 4 s 23 times (was 20),
    within 1 s 4 times (was 1). This count swings by ±5 with any small change (switching off the body
    settling alone gives 26), and there's no extra energy behind it: the most gained in 0.25 s is 33 J/kg,
    against 31 before. Worth a look in the next playtest, but I didn't chase it.
- **Browser** (dev server, desktop pane): checked on Dry Wash whoops and a Rock Garden rock, as above. No
  console errors.

**One thing that needed fixing on the way.** On High Pasture (a rocky patch on a narrow track at 1286, where
the rally car already rolls) the softer spring at first let the bug lean more and roll there. The stiffer
anti-roll bar brings the lean back to what it was, and the bug drives through with 0 resets. The spot is a
knife-edge: any one of the changes alone could tip it.

## How (for whoever is next)

| file | change |
|---|---|
| `src/trail/rocks.ts` (new) | `markClimbable(o)`: a trail rock whose top is ≤ `CLIMB_TOP` (0.8 m) gets `o.climb = { top, reach }` |
| `src/trail/track.ts` | `addObstacle` calls `markClimbable` (2 lines + import) |
| `src/stage.ts` | `Obstacle.climb?` (optional; rally never sets it) |
| `src/vehicle.ts` | climbable rocks: the wheels' ground, face drag and hit loss, the suspension knock, the underbody on rocks; wheels with weight (`wheelMass`, `tyreK`, `tyreDamp`); body settling (`heaveDamping`) |
| `src/trail/vehicle.ts` | bug defaults: `restLength` 0.66, `springK` 16500, `antiRoll` 7750, `wheelMass` 40, `tyreK` 150000, `tyreDamp` 700, `heaveDamping` 4, `gripScale` 1.57, `driveGrip` 1.03 |
| `scripts/trail-phys6-bench.ts` (new) | the rocks, whoops and grip bench. `PARAMS='{"damper":3000}'` tries other settings on the bug |

**New `VehicleParams`, all off for rally (0):**
- `wheelMass`: kg per wheel, 0 = the old massless wheel.
- `tyreK` and `tyreDamp`: the tyre's spring and damping, used only when `wheelMass` is on.
- `heaveDamping`: settles the body's bob.

Climbable rocks need `Obstacle.climb`, which only `TrailTrack` sets. With all of these off, the vehicle runs
the old code, which is why the rally baselines don't move.

**Tuning knobs in `src/vehicle.ts`:**
- `ROCK_SCRUB` (1.6): speed lost per wheel radius of lift at speed. Turn it down if rocks cost too much speed.
- `ROCK_DOWNHILL` (0.6): how much the far side of a rock rolls the wheel down again.
- `ROCK_KNOCK` (0.9): how hard a fast hit knocks the suspension.
- `WHEEL_HOP_UP` (0.55): the car tipped past about 55° uses stiff legs again.
- `HEAVE_LAND` (4): how closely the "lie of the land" follows the ground.

**Size limit:** `CLIMB_TOP` in `src/trail/rocks.ts`.

**Tipped over.** When the bug is tipped past about 55° (on its side, in a ditch), the wheels go back to being
stiff legs without weight. Weighted wheels lying against a bank chattered there, and kept the car from
settling, so the stuck timer never ran.

**Not done / notes:**
- None of the new values are in the T panel. The brief said not to change the panel; it would be easy to add
  `wheelMass`, `heaveDamping` and a rock size knob if playtests want them.
- The physics rock is a smooth dome. The drawn rock is lumpy, so on its rough side a wheel can look slightly
  in or above the stone.
- Whoops pitch delay could be made longer with less `bodyDamping`, at the cost of more pitching. I left it.

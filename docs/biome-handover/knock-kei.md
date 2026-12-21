# Knockable street things and parked cars (era-2 lands)

Branch `claude/knock-kei-06c159`, from `biomes/wp0` 7060a9c. Not merged, not pushed.
Shots in `knock-kei-shots/`: `models-day` (all 8 models in a row, posed for the shot), `carpark-day`,
`carpark-night` (Sakura Valley `seed:8019+B19E2`, i 1244), `rust-yards-carpark` (`seed:100+B16E2`, i 1914),
`pole-down-wires` (8019, i 776).

## Knockable (speed lost = 1.3 m / (car + m), 1250 kg car)

| Thing | kg | Speed lost |
| --- | --- | --- |
| Utility pole / industrial lamp pole (+ dent, topples, wires go slack) | 700 | ~47 % |
| Vending machine (+ dent) | 400 | ~32 % each |
| Red post box | 110 | ~11 % |
| Bike rack shelter | 90 | ~9 % |
| Coin-parking sign | 70 | ~7 % |
| Guard rail (2 m lengths) | 55 | ~5 % |
| Corner mirror, bus-stop timetable | 35 / 30 | ~3 % |
| Crate, pallet, barrier boards, bike, chevron, bin, mail box, pots, A-board, cones | 25..3 | 3 % or less |

Measured at 22 m/s in the browser: pole 22 → 11.7, two machines side by side 22 → 7, bin 21.7, rail 20.7,
barrier 21.5. Front damage was about half after one pole or machine hit; the dents were then turned down
(pole 1 → 0.75, machine 0.8 → 0.55) and not re-measured.

**Stay solid:** torii and their pillars, stone lanterns (all of them, inns' included), komainu, hokora,
censer, temple walls, trees, buildings, pad walls, plot fences and compound walls, the bus shelter,
industrial barrels/containers/tanks/piles, parked cars, side-street end buildings.

**Old 16 landscapes:** unchanged. Making more of their scenery knockable would change their colliders and so
the baselines; they keep what `knock.ts` already knocked (markers, boards, signs, lamps, gates).

## How it works

- `src/looseProps.ts` (new): the kinds, and notes of which vertex runs of a stretch's merged meshes are
  one thing. `src/knock.ts`: a `Part` may be such a run (`range`): hidden by collapsing it, thrown as a
  copy. Also `dent`, `topple`, and overhead wires (`knock.wire`) that fall with a pole and reset.
- No extra draw calls while standing. Bins, crates, vending slots and cars are no longer instanced, so a
  town stretch has up to 4 draw calls fewer. A thing knocked over adds 1-3 draws.
- Removed colliders (`townKit.kitColliders`): poles, vending slots, `LOOSE_PROPS` plot props, the street
  closure boards. Chevrons and mirrors of `nippon.ts` lost their `solid()`.
- Side streets: the closure can now be driven through; the street still ends in a solid building.
- Fix found on the way: the bus stop's vending machine was drawn at the world origin
  (`nipponSites.busStop`); it now stands beside the shelter.

## Parked cars

`src/parkedCars.ts`: kei wagon, kei van, kei truck, hatch, minivan, taxi, delivery van, pickup. Japan:
all but the pickup, soft colours; industry: delivery, pickup, kei truck, kei van, hatch. Lamps are in the
unlit window mesh, so they glow at night. Model and colour come from the spot (`MODEL_SALT`), no other
draw moves. All fit `CAR_W` x `CAR_L` (1.8 x 4.2); placement and colliders are unchanged. Kei models are
smaller than the collider (about 0.1 m a side, 0.3 m at the ends).

## Files another session may touch

`townKit.ts` (`LOOSE_PROPS`, `kitColliders`), `townKitMesh.ts` (car and small-thing drawing, `closure`,
`Kit.loose`, `TownHooks.stay`), `nipponMesh.ts` (stay wire split from `pole`), `nippon.ts` (mirror,
chevron, bus stop, `release`), `nipponSites.ts` (`busStop`), `nipponFixtures.ts` (`isPostBox`).

## Checks

tsc clean; `era2-check.ts 6` fails 0; `era2-fixed.ts verify` all match; `era-check` bad 0, moved 0 and
identical to 7060a9c's; tyre bench identical to 7060a9c's; crash bench and trail fingerprint identical to
`docs/baselines/`. The 120-seed fingerprint was not run (no generation code changed).

Not looked at in the browser: hitting a mirror, bus stop, bike rack or post box; endless mode; LOW graphics;
the sound of the hits.

## Round 2 (alpha6): rounder cars, real willows

Shots: `v2-models.jpg` (all nine models), `v2-street-cars.jpg` (a car park by day), `v2-willows.jpg` (winter, autumn, summer, left to right).

**Cars** (`src/parkedCars.ts`, rewritten). Bodies are lofted from side-profile stations with chamfered sills and
shoulders, a sloped bonnet and screens, a tucked-in glasshouse with pillars and a cambered roof, rounded ends
(three steps in), bumpers that wrap the corners, lamps set in the end face, dark arches with the tyres a little
proud, mirrors and door seams. New model: a small square kei 4x4 (flared arches, spare on the tailgate).
Triangles a car: about 250 before, now 590-690 on HIGH and 390-460 below (fewer stations, 6-sided tyres, no
arches or seams). Still merged into the town builders, so no draw calls. Footprints and colliders are untouched.
Adding the model changes which model some spots get (the weights moved), but the draws a spot takes are the same.
`scripts/town-audit.ts 2`: 0 cars hit by anything solid.

People inside parked cars (ironworks `seed:8019`): not reproduced in the audit any more (it does not count people),
and the cause is not in code I own: spectators come from `crowdStand()` (roadside-2, `stage.ts`/`endless.ts`) and do
not test the parked-car spots. A test against `placeSlots` cars there would fix it. Not verified.

**Willows** (`willow()` in `src/nipponOldMesh.ts`, with a local `beam` helper because `highlandMesh.beam` takes world
points). A leaning trunk that forks into two limbs, a crown of 5-7 rounded clumps, 22-52 drooping ribbon strands of
every length (bending out and back, tips yellower). Calmer greens, yellow in autumn; in winter bare limbs, thin
twigs and a little snow on the limbs. Strands over the road stop 2.9 m above it (a new optional 4th argument `over`
that `drawOldProp` fills from `k.road`); the rolls come from a stream seeded by one draw of the caller's `r`. No
alpha-cut leaf cards: that needs another material, so thin geometry stands in for them. About 400 triangles a tree.

Unverified: willows in the real old town (shown on a test platform only: no old-town seed was driven), the winter
snow (barely visible at that distance), LOW graphics in the browser.

Spectators no longer stand inside parked cars: the crowd check now tests the car's rectangle, not just its centre circle (`inObstacleBox` in roadside.ts, era-2 only; stage.ts and endless.ts).

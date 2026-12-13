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

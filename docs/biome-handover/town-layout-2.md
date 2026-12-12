# Town layout 2: pads, side streets, parked cars (alpha2 playtest #5 #7 #10 #11 #13 #15)

Branch `claude/town-layout-2-d85b71`, based on 6cee4e1 (0.28.0-alpha2). Only era-2 towns change: the Japan lands
(touge, sakura) and the industrial ones (ironworks/Rust Yards B16, docks/Docklands B17). Old lands are untouched
(fabric is null there; see checks). Before/after shots are in `town-layout-2-shots/`: the same seed, spot and
camera in both. "Before" is the 6cee4e1 build.

## What changed

**#5 Houses on huge bases.** `fabric.ts` `fitPad()` sets each plot's pad height from the ground under it and
the street in front, not from the highest corner.
- The pad sits at most 1.2 m over the low side of its ground (0.3 m for parking and yards), and never below the
  street's kerb on the front row. Heights are rounded to 0.5 m.
- Where the land rises behind, the plot loses depth (down to 7 m) so it doesn't cut more than 1.4 m into the hill.
- Where a level pad would still need more than about 2 m of wall, the plot is left out and the slope stays open.
- Front-row town plots get a forecourt from the kerb to the building (`townFront.ts`): pavement, a kerb, and faces
  down to the road and the ground. Pads more than 0.45 m above the street get steps (stone in Japan) or a ramp
  (parking, yards, compounds, empty lots). Fenced plots get a gate where the steps reach them.
- Steps between rows now run from one pad's edge to the next.
- In Japan, a torii stands on a flight only where it leads up to a shrine.

Audit (`scripts/town-audit.ts 4`), pads with a wall over 3 m, before → after: ironworks 19 → 0, docks 18 → 0,
touge 103 → 0, sakura 27 → 0. Over 1.6 m: 4, 0, 11, 5 (back rows on steep land, with steps).
Plots per 4 seeds: 518/505/686/1466 → 518/505/641/1464 (touge drops its steepest lots).

**#7 / #10 Side streets meet the road.**
- Streets start at the road's edge and at its height (`streetMouth`, `streetLevel` in `townKit.ts`), then ease
  to the land over 8 m or more.
- A flared asphalt apron joins them to the road (`junction()` in `townKitMesh.ts`). Pavements run both sides, with
  retaining faces wherever the street stands over the land.
- Guard rails (`stage.ts` `railAlong`) skip town fronts and street mouths; chevrons and bales skip mouths.
- The rally closes a street only with a temporary closure 5 m in: barrier boards on trestles, cones, tape. A
  low collider stands across it.
- Japan alleys meet the road where both corner plots have a forecourt (`nipponLanes.ts`).

**#11 Streets go somewhere.** Every side street ends at a building across it, with a collider:
- Japan: a house on a stone base (`endHouse` in `nipponLanes.ts`).
- Industry: a brick or metal shed with a roller door, or a works gate in a wall with the shed behind.

Houses along Japan streets sit at the street's level.

**#13 Parking at street level.** Parking and yard pads sit at most 0.3 m over their ground, not below the
kerb. They are reached by a ramp from the forecourt when higher than 0.45 m.

**#15 Fewer parked cars, none through things.**
- A roadside slot keeps its car only on a roll: 45 % in Japan, 32 % in industry. The roll uses the new stream
  `CAR_SALT`. Cars appear only on front-row town plots.
- Each car footprint is tested before it is placed (`roomFor()` in `townKit.ts`). The car must:
  - stand off the road;
  - not be on a tight bend;
  - not be inside a yard's halls or canyons;
  - keep clear of poles, link supports, step ends, other things, plots and side streets.
- `FabricIndex` now holds the car spots too, so trees and scenery (stage and endless `clearSpot`) keep off them.
- Japan's `clear()` also tests cars.

Roadside cars per km: ironworks 20.3 → 5.1, docks 16.7 → 3.9, touge 0.9 → 0.1, sakura 0.8 → 0.4.
Cars that hit a stage obstacle (trees, posts, poles, rails, walls, bales), over 4 seeds a land: before 16
(ironworks) and 38 (docks); after 0 in every land. A browser sweep of seed:100 sakura with set-piece solids
included also found 0.

## Shots (`town-layout-2-shots/`)

| Issue | Place | Files |
| --- | --- | --- |
| #5 | Rust Yards seed:100+B16E2, i 2056 | `05-ironworks-pad-*` (3 m concrete wall → pavement at street level) |
| #5 | Sakura seed:100+B19E2, i 3328 | `05-sakura-temple-pad-*` (tall stone walls → low base, forecourt) |
| #7 #10 | Sakura seed:100+B19E2, street at i 3082 | `07-10-sakura-street-mouth-*` (rail, chevron, grass gap → apron, closure) |
| #10 | Rust Yards seed:100+B16E2, street at i 2931 | `10-ironworks-street-*` (bales, chevron → apron, closure, end shed) |
| #11 | Sakura, the same street | `11-sakura-street-end-*` (open end with a low wall → a house across it) |
| #13 | Sakura seed:100+B19E2, i 1890 | `13-sakura-parking-*` (lot on a wall with grass in front → lower, forecourt) |
| #15 | Docklands seed:100+B17E2, i 2250 | `15-docks-cars-*` (5 cars along the verge → none here, forecourts) |

## Randomness and old lands

- New rolls use `stream(seed, CAR_SALT)` and, for the Japan end house, `LANE_SALT ^ 0x51ed`.
- The plot loop draws every number in the old order, whether or not a plot is kept. Its land stays reserved.
- One known shift: in industry, the steps-or-pipe choice between rows depends on the new pad heights, so pipe
  draws can move after that point. This happens only in era-2 industrial towns, which were allowed to change.
- `stage.ts` edits only test the fabric index (null on old lands) and draw no random numbers.

## Checks

- tsc clean.
- `era2-check.ts 6`: fails 0.
- `era2-fixed.ts verify`: all 12 fixed stages still match their seeds, so no road changed. The towns on all 12
  change (pads, fronts, streets, cars), because every fixed stage has towns.
- `era-check.ts`: bad 0, moved 0. The output is identical to 6cee4e1's. Both differ from
  `docs/baselines/era-check.txt` only in the era-2 share lines, as on main.
- crash-bench and trail-fingerprint: identical to `docs/baselines/`.
- Fingerprint 120, temp copy (endless rows on `BIOMES[k % 16]`, B options cut to 16): no baseline row changed.
  The diff is exactly the 12 era-2 fixed-stage rows added since the baseline was recorded, as in earlier handovers.
- Browser: the shots above, plus the industrial towns (forecourts, street ends, closures) checked by eye.

## Files

Own: `townKit.ts`, `townKitMesh.ts` (street, junction, closure, end shed, frontage call), `townFront.ts` (new),
`nipponLanes.ts`, `nipponLayout.ts` (`clear()` tests cars), `fabric.ts` (plot pads, `PAD_STEP`, car spots and
`townFront()` in FabricIndex), `scripts/town-audit.ts` (new).

Shared, small:
- `src/stage.ts`: `railAlong` skip condition; `streetMouthAt()` used by chevrons and bales in `placeProps`.
- `src/nipponMesh.ts`: `stepsExtras` (a torii only up to a shrine).

## Merge notes

- **road-cam-2** adds `streetLines(gb, at, len, W, jp)` to `street()`. Its `at(t, off)` takes t from 0 to 1;
  `street()` here was rewritten and its `at` takes metres. After the street loop, call:
  `const run = end - mouth - JUNCTION_FLARE; streetLines(gb, (t, off) => at(mouth + JUNCTION_FLARE + t * run, off), run, W, jp);`
  The lines then follow the eased street from the apron to the end building. Drop the old call site, near the
  old end-wall code that no longer exists.
- **render-2** and the Japan tree/road branches touch `nipponMesh.ts` in other functions, so there is no overlap.

## Left over

- Scenery bushes and grass tufts sometimes stand on the new pavements and in side streets. They come from
  roadside scenery, which was not part of this task. A covers() test there would fix them.
- Pads on the back rows of steep touge land still stand up to about 2 m high. They have steps.

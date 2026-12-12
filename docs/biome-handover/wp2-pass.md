# WP2 handover: Japan road features

Branch `biomes/wp0` (after the WP3a merge). Plan: `docs/new-biomes-plan.md` §2.1. The rules sit next to WP1's
in `src/yards.ts` (one `YardPlan` for both families) and are applied by the same code on stages and endless
roads. Only `family: 'japan'` lands take them; they roll after WP1's on the same `YARD_SALT` stream.

## What exists now

| Feature | Where | What the road does |
| --- | --- | --- |
| **Torii runs** (`plan.torii`, also `spans` kind `torii`) | shrine-approach districts (at least one where there is one, plus `b.spans.torii` per km) on a straight of 30–80 m | even road under the gates; posts (colliders) every `TORII_STEP` 5 m at `halfAt + TORII_POST` 0.9 m, beam at `TORII_BEAM` 5.2 m. Call "THROUGH TORII". |
| **Rock sheds** (`plan.sheds`, `spans` kind `shed`, `side` = the open, valley side) | `b.spans.shed` per km, where the land is 6 m+ higher on one side all along a 30–70 m stretch (steepest first) | widens to `SHED_HALF` 3.6 m, even slope (`evenTunnel`), no lean; roof `SHED_ROOF` 6 m through `ceilingAt`; wall collider on the hill side and columns every 5 m on the valley side at `halfAt + SHED_WALL` 1.2 m. Call "ROCK SHED". |
| **Gutters** (`plan.gutters`: `a`, `b`, `side` = inside of the corner) | 70 % of corners of severity 1–4 on the touge outside the districts, and in pass-top and cedar districts of either land | concrete channel `GUTTER_W` 0.6 m wide just past the road's edge on the inside, between two lips `GUTTER_LIP` 9 cm high and `GUTTER_LIP_W` 12 cm wide: `gutterDip` gives a wheel the lips (as drawn by `nipponRoad.ts`; WP7 changed it from a 22 cm drop the mesh never showed). No ditch there. The corner is called "… DON'T CUT" when it had no other extra. |
| **Paddy dykes** (`plan.dykes`) | the straightest 60–160 m runs through rice-terrace districts (at least one where there are 200 m+ of terraces) | narrows to `DYKE_HALF` 2.8 m (so "NARROWS" is called) and rises `DYKE_RISE` 0.7 m over the land, eased over 20 m each end; no lean. |
| **Touge ladders** | `specFromSeed`: a touge stage with a pass-top district gets `switchbacks` starting 250 m before it (the ladder climbs up to it); without one, a stage of 2.6 km+ gets one at 25–45 % of its length. `spec.ladder` lets ladders through at hills ≥ 3 and twist ≥ 2 (others need 4 and 3). | the existing switchback builder; it may still refuse where the land doesn't allow it (3 of 6 test seeds got one, 5 legs each). |

Shared helpers now used by both families: `roofOver` (ceilings: halls 7.5 m, sheds 6 m), `inShell` (plots
keep off halls, sheds and torii runs), `yardColliders` (hall walls, shed walls and columns, torii posts:
stages add them in `placeSetPieces`, endless roads per piece), `emptyYards` / `yardsEmpty`, `markGutters`.
Stages and endless roads have a public `landAt(x, z)` (the land before the road) for the shed test.

Endless: shelf roads (common on the touge) keep only their gutters, since their land was tilted before
these are chosen; nothing else that reshapes the road is put on a shelf.

The moments of the plan are these picks: `toriiRun` = a torii run, `ladder` = the touge ladder,
`machiStreet` = the `machi` section from WP0b, `blossomTunnel` = the avenue district (WP4's trees).

`?debug=districts` also draws torii posts (red), shed wall and columns (grey), gutters (blue) and dyke edges
(green).

## For WP4 (Japan look)

Read `road.yards`:
- **torii**: a gate every `TORII_STEP` from `a` to `b`, posts at `halfAt + TORII_POST` either side, the beam
  (kasagi) at `TORII_BEAM`; vermilion, stone lanterns at the ends.
- **sheds**: roof slab at `ys + SHED_ROOF`, the wall on side `-side` at `halfAt + SHED_WALL`, columns every 5 m
  on side `side` open to the view; concrete.
- **gutters**: a concrete U strip from `halfAt` to `halfAt + GUTTER_W` on `side`, `GUTTER_D` deep, eased in
  over 4 samples at each end.
- **dykes**: flooded paddies either side, below the road by about `DYKE_RISE`, with a grass bank.

## Checks

- typecheck clean; `scripts/era2-check.ts 6`: 0 fails. It prints the Japan features per stage and checks
  sheds roofed all through, and that a wheel 0.3 m into each gutter drops 15 cm+ while one on the road
  doesn't move.
- Baselines on the original landscapes (as in WP0): fingerprint-120, tyre bench, crash bench, trail
  fingerprint identical; era check `bad: 0, moved: 0`.
- Browser (`?debug=districts`): Sakura Pass seed 39695 with a ladder, a torii run ("THROUGH TORII", posts both
  sides) and three rock sheds ("ROCK SHED", roof 5.8 m over the 3.6 m road); no console errors.

## Open

- Hillside-town climbs (a steep street through a town) rely on Japan's weaker density easing (45 %), with no
  rule of their own.
- Gutters are physics only until WP4 draws them; a car on the ground mesh sees no dip until then.
- Ladders are laid only where the switchback builder accepts the land.
- `.claude/launch.json` has a new `rally-http-cached` config (vite with `--cached-only`): the normal one hung
  waiting on deno's npm check while other sessions were running theirs.

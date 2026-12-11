# WP0 handover: era-2 foundation

Branch `biomes/wp0`. Plan: `docs/new-biomes-plan.md` (v2). The user accepted the plan's default answers
to §6 (two biomes per family; Japan: full seasons, spring twice as likely; industrial first; drift pads are
open road, no score; trail versions later; names as listed; weight 1; even pace mix; side streets seen only).

## What exists now

| File | What |
| --- | --- |
| `src/biomes.ts` | 4 new biomes at the end of `BIOMES`, `era: 2`: `ironworks` (Rust Yards), `docks` (Docklands, shore), `touge` (Sakura Pass), `sakura` (Sakura Valley). New types `Family`, `PaceShape`, `DistrictKind`, `SpanKind`; new optional fields `family`, `pace`, `districts`, `spans`, `pads`, `rails`, `city`, `vista`, `blossom` (all unset on older biomes). House styles `brick` and `japan`. Helper `eastAsian(b)`. |
| `src/noise.ts` | `stream(seed, salt)`: a generator of its own for one feature. **Every new roll uses one**, never an existing generator. |
| `src/districts.ts` | Pace shapes (`compact`, `core`, `pearls`, `crescendo`, `outskirts`) → a density curve 0..1 per sample → districts on the runs over `CORE` (0.65). `familySpec` (pace, length, Japan season odds), `stageFullness`, `endlessFullness` (one shape per 4 km block, streamable), `densityAt`, `districtAt`. |
| `src/tracks.ts` | `specFromSeed`: era-2 biomes get `pace`, the pace's length and (blossom lands) their season. Harbours get no summit climb and cliffs ≤ 0.08. |
| `src/stage.ts` | `TrackSpec.pace`; `Stage.fullness` (computed right after the road is laid); `Stage.spans` (empty); `Track.fullness?`, `Track.spans?`. |
| `src/endless.ts` | `EndlessTrack.spans` (empty), `EndlessTrack.fullnessAt(i)` (cached per block and landscape; **not for use while laying road**). |
| `src/features.ts` | `CoveredSpan` (`Span` + `kind` + open `side`). Decided in WP0: covered spans are **a separate list**, not a kind on `tunnels`. Tunnels raise hills over the road; halls, torii and sheds don't, so the tunnel code (camera roof, ground raise, minimap, meshes) stays untouched until WP1 adds what each span needs. |
| `src/seasons.ts` | Era-2 lands: blossom leaf colours and petals on the road in spring, red maples in autumn, own road names kept in spring. `nativeSeason` = spring for blossom lands. |
| `src/structures.ts` | Palettes for `brick` and `japan`; `japan` houses use the East Asian house builder (asianMesh) for now. |
| `src/setpieces.ts` | `SetPieces` base class: stretches of 250 m built ahead and dropped behind, per-stretch `stream`, `density(i)`, `district(i)`, `side()`, `half()`, `tick()` per frame, `release()`. `?debug=districts` draws a post every 25 m (green nature → yellow fringe → red core; white over a span). |
| `src/industry.ts`, `src/nippon.ts` | Stub modules on `SetPieces` (build nothing yet). WP3 / WP4 / WP5 fill them. |
| `src/main.ts` | `setPieces` list: made in `loadTrack` and in rally `loadEndless` (never trail), updated each frame, disposed in `unloadWorld`; `game.setPieces` for debugging. An endless run that may change landscape (era ≥ 2) gets both modules. |
| `scripts/era2-check.ts` | Builds 6 stages and a 10 km endless run per era-2 land; prints pace, length, season, density, districts; share of new seeds. |

Neighbours (endless): `ironworks` → farmland, moor; `touge` → sakura, asia, alpine; `sakura` → touge, asia,
farmland. `docks` has none: shore lands never change (see `neighboursOf`), so it was taken out of
`ironworks`' list too.

## Checks (all run on this branch)

- `deno run -A npm:typescript/tsc --noEmit -p .`: clean
- `scripts/fingerprint.ts 120` with the endless rows on the old modulus (`BIOMES[k % 16]`): every row whose id
  is in the baseline is identical (212). The other 10 are random builds: `randomBuild` picks the landscape from
  `PARAMS` B's options, which now has 20 entries, so the script feeds them different builds. Rebuilt with the B
  options cut to the first 16, all 42 random-build rows match the baseline. To re-record the baseline for era 2,
  run the script as is once this merges.
- `scripts/trail-fingerprint.ts`, `crash-bench`: identical
- `tire-bench`: the driving table is identical; the recommendation tally loops over every landscape, so the new
  ones add rows and counts. Limited to the original 16 (`BIOMES.slice(0, 16)`) it is byte-identical. Re-record
  `docs/baselines/tire-bench.txt` when this merges.
- `scripts/era-check.ts`: `bad: 0, moved: 0`. Its other lines change by design (the made-up test landscapes are now eras 3 and 4, so the shares and borders differ); the baseline file should be re-recorded when this merges.
- `scripts/era2-check.ts 6`: 0 fails; each new land takes ~5% of new seeds; Japan seeds roll spring ~41%.
- Browser (`?debug=districts`): endless Sakura Pass in spring (pink trees, green posts in the outskirts) and Rust Yards (red posts in a gas-station district core); no console errors.

## Notes for the next packages

- **WP0b** must move `stageFullness` before `layRatedRoad` when the planner starts reading density (it uses
  only the seed, `startIndex` and `finishIndex`; the finish isn't known before the road is laid, so plan it
  on `80 .. 80 + spec.length`, as the planner's own `target` does).
- `fullnessAt` on endless calls `biomeAt`, which may create legs ahead; it is deterministic, but call it from
  set pieces only.
- `familySpec` sets the season after `vistas()` already ran with the rolled season. Harmless now; if a vista
  depends on the season for era-2 lands, pass the family season in instead.
- No new tree species yet: Japan uses leafy trees tinted pink in spring (WP4 adds `sakura` / `sugi`).
- Version notes and the WHAT'S NEW text are not written yet (release step).

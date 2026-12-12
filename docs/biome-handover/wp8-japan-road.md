# Japan road fixes (Sakura Pass, Sakura Valley)

Branch `claude/japan-road-da2c85`, off `biomes/wp0`. Not merged, not pushed.

## What changed

| Fix | Where | What it does |
| --- | --- | --- |
| **Sakura Valley is tarmac** | `biomes.ts` (`sakura`), `tracks.ts` `specFromSeed` | Road `tarmac` (grip 1.02), dark colours, `roadKind: 'tarmac'`, so decks, season dressing and banking follow. Japan lands drop the rolled mixed-surface sections (the roll is still made). Sakura Pass was tarmac already. The gravel aprons at the stage ends stay. |
| **Rock sheds only under a slope** | `yards.ts` `pickStructures`; `stage.ts` `placeStructures`; `endless.ts` `addStructures` | Chosen after the road's heights and the ground are made (shelf roads and massif included). The wall side rises 4.5 m or more within 15 m at every metre of the span; the other side stays low. No widening or height shaping any more. Endless roads judge by `groundBeside` (the carve formula), and may now put sheds on shelf roads. |
| Shed look | `nipponRoad.ts` | Rock fill from the roof's back out to where the hill reaches roof height, with headwalls at both ends. |
| **Fewer torii** | `yards.ts`, `biomes.ts` | One run at most per stage or stretch, 15-25 m (was 30-80 m), no forced "at least one". `spans.torii` 0.15 (pass), 0.2 (valley). Endless runs at least 1.5 km apart. Beam raised to 5.8 m so the tie beam clears the camera. |
| **Footbridges** | `yards.ts`, `fabric.ts`, `nipponMesh.ts` `overpass`, `setpieces.ts` | Only in `machi`, `onsen` and `castle` districts, on straights: painted steel deck, railings, a flight on each verge running along the road, lamp, name plate. Plots, poles, slots and scenery keep off the stairs; the stairs are solid; the deck is a ceiling. The old plot-to-plot overpasses (and the red arched ones over the road) are gone. No arcade beside one. |
| **Camera** | `camera.ts` | Eases down under torii, sheds, halls, footbridges, gantry/conveyor/walkway/pipe links, arcades and the start/split/finish gantries (same ramp as tunnels); eases towards the road line between posts and walls. |

## Shared files touched (for the merge)

- `nippon.ts`: one import and one line in `free()` (nothing under footbridge stairs).
- `setpieces.ts`: one line, so a link with its own sample `i` is kept in its stretch.
- `fabric.ts`: footbridge links, `Link.i`, `FabricOptions.footbridges`; Japan no longer rolls a road overpass (same random draws).
- `nipponMesh.ts`: only the overpass block. `redBridges()` is now an empty function, so `nippon.ts` need not change; drop both after the merge.
- `stage.ts`: `Track` gained `halfAt`.

## Fixed stages

All 12 match their seeds. The six industrial ones are unchanged. All six Japan ones changed (same length and districts, road not re-seeded):

| Stage | Before (torii / sheds / gutters) | Now | Note |
| --- | --- | --- | --- |
| Momiji Sprint | 1 / 2 / 3 | 0 / 2 / 6 | |
| Shrine Gate Pass | 1 / 2 / 5 | 1 / 3 / 7 | |
| Snow Country Touge | 1 / 2 / 8 | 0 / 0 / 11 | no slope on it qualifies for a shed; 2 footbridges |
| Hanami Dash | 1 / 0 / 0 | 1 / 0 / 0 | 2 footbridges |
| Lantern Lanes | 2 / 0 / 5 | 1 / 0 / 6 | 2 footbridges |
| Paddy Terraces | 2 / 0 / 0 | 1 / 0 / 0 | |

WP6's "torii on every Valley stage, sheds on all three Pass stages" no longer holds. Nobody has driven the new versions by hand.

## Checks

- tsc clean; `era2-check.ts 6`: 0 fails (now also: a hill at every metre of each shed, footbridge stairs off the road and off plots, deck height).
- At 8 seeds `era2-check` fails one gutter on Sakura Pass seed 55533 (sample 1815): the test point projects onto the next sample on a tight corner. `gutterDip` is unchanged; not fixed.
- Baselines: tyre bench (first 16), crash bench, trail fingerprint identical; era check bad 0, moved 0; 120-seed fingerprint (endless on `BIOMES[k % 16]`, builder options cut to 16): no baseline row changed or missing.
- Camera flown past each structure in three seeded stages at 30 m/s, far and chase: under every underside, at most about 0.25 m of movement per frame.
- Browser: Sakura Valley seed 100 (footbridges, torii), Sakura Pass seed 15938 (shed); no console errors.

## Open

- Tarmac has no centre line or edge lines on either Japan road.
- Draw calls were not re-measured (the footbridge is in the stretch's own buffers).
- Seasons other than spring, night, and the phone layout were not looked at.

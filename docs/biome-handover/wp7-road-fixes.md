# WP7 handover: road and physics fixes before the playtest

Branch `biomes/wp0`, on top of the WP5, WP6 and Japan-road-drawing merges. The look fixes (Japan winter,
menu scenes, landmark colliders) are a separate Sonnet task (`wp7-look.md` when done).

## What changed

| Fix | Where | What it does |
| --- | --- | --- |
| **Twist ratings** | `roadgen.ts` (`PlanOptions.give`), `stage.ts` (`layRatedRoad` passes it), `tracks.ts` (`withLevels`) | A district's road (`yard` / `machi`) kept its own turns whatever the rating, so about 1 era-2 stage in 4 drove a level twistier than labelled. Now a try after one that turned too much lets districts give way (longer straights, fewer squares and hairpins); the first try is as before. Ladder stages are rated at least MIXED (3), compact ones at least FLOWING (2), unless the player picked the level. |
| **Endless dense parts flatter** | `endless.ts` `finalizeChunk` | The same easing as stages (`easeDense`): a 45 m blur through density 0.4–0.9, 80 % in industry, 45 % in Japan. |
| **Gutters** | `yards.ts` `gutterDip`, `nipponRoad.ts` | The wheels now feel what is drawn: two 9 cm lips with the channel between, not a 22 cm drop under a level mesh. (Cutting the road mesh would need extra columns on both mesh builders.) |
| **THROUGH GATE** | `yards.ts` `gateCalls`, `stage.ts` `layFabric`, `endless.ts` `layFabricStretch`, `main.ts` | Called under a gantry, conveyor or footbridge joining buildings across the road (fabric links with `over`), at most every 250 m, not where another call is. Pipes and arcades are left out (too many in a row). |
| **Oil spills** | `yards.ts` (`spills`, `onSpill`, `oilSurface`, `markSpills`), `stage.ts` / `endless.ts` surfaces, `industryMesh.ts` `spillMesh` | 22 % of industrial district corners of grade 4 or tighter get a pool 1.4–3 m across on their inside: half the grip, and "… OIL ON ROAD" added to the call. Own stream (`SPILL_SALT`). Drawn as its own mesh on depth layer 3, in front of the road. |
| **Container canyon** | `yards.ts` `planDocks` (`canyons`), colliders, `industryMesh.ts` `canyon` | Docklands: the best 60–150 m straight of a containers district, walled in by containers stacked 2 (or 3) high 1.2 m off the edge. Colliders on both sides; call "CONTAINER CANYON". |
| **Quay sprint** | `yards.ts` `planDocks` (`quays`), `industryMesh.ts` `quay` | Docklands: an 80–320 m straight of a quay district with the sea (and the harbour WP3 draws along it) within 130 m all along on one side. A yellow edge line on that side, bollards (with colliders) only where the water is within 14 m. Call "QUAY, FLAT OUT" (+ "INTO … " when a corner ends it). Rare: most quay districts lie far inland (2 of 16 test seeds). |

New calls: `gate` THROUGH GATE, `canyon` CONTAINER CANYON, `quay` QUAY, FLAT OUT.

## Fixed stages after the change

All 12 still match their seeds (`era2-fixed.ts verify`) and are on their twist rating (they weren't: Slag Sprint
was rated 1 but drove as 3). Some counts moved: Foundry Crossing now has 6 drift pads, Shrine Gate Pass 1 torii run
(was 2), Hanami Dash 1 torii and a rail crossing, Quayside Finale no rail crossing. Neither Docklands quay stage
reaches the sea, so no fixed stage has a quay sprint; Dockyard Dash has no canyon either.

## Checks

- tsc clean; `era2-check.ts 6`: 0 fails (now also: spills on the road and slippery; canyon walls and bollards off
  the road; gutter lips).
- Twist: seeded era-2 stages 58 of 60 on their rating (2 one level over), fixed 12 of 12; older lands 32 of 32.
- Baselines (as in WP0): tyre bench, crash bench, trail fingerprint identical; fingerprint: no old row changed,
  12 new rows (the WP6 stages, not yet in the baseline file); era check bad 0, moved 0.
- Endless core grades (hills 3): about the same as stages now (mean 3.5–8 %).
- Browser: quay sprint call and line, container canyon with call, oil spill (grip 0.40 vs 0.80) drawn and called.
- Perf, densest 10 points of each stage, every render pass counted (night, rain unless said):

| Stage | calls (mean / max) | k tris (mean / max) |
| --- | --- | --- |
| Cypress Ridge (old, village) | 319 / 521 | 463 / 706 |
| Pagoda Hills (old) | 278 / 469 | 520 / 797 |
| Lantern Lanes | 225 / 457 | 453 / 689 |
| Foundry Crossing | 292 / 457 | 365 / 544 |
| Harborside Crossing | 234 / 332 | 345 / 458 |
| Shrine Gate Pass | 275 / 414 | 516 / 745 |
| Quayside Finale (noon) | 304 / 490 | 386 / 549 |

  No phone-sized run: draw calls don't depend on the viewport, and petals cap themselves on phones (WP5).

## Open

- Quay sprints are rare; making them common needs quay districts placed where the road meets the shore (`districts.ts`).
- The rail-yard overpass (WP1) is still not built.
- Gutters are lips on the shoulder, not a cut channel.
- `docs/baselines/fingerprint-120.txt` needs the 12 new rows recorded at release.

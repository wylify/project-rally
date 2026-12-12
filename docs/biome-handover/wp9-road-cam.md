# WP9 handover: road markings, rock shed, camera (road-cam-2)

Branch `claude/road-cam-2-aa263e`, off `biomes/wp0` (6cee4e1). Fixes playtest items #1, #2, #16, #17.

## What changed

| Item | Where | What it does |
| --- | --- | --- |
| **Road lines** (#1) | new `src/roadLines.ts`; hooks in `stageMesh.ts`, `endlessMesh.ts`; `Drape.lift` now public (`ground.ts`) | Paved roads of the `japan` and `industrial` families. Japan: white edge lines, amber solid centre on Sakura Pass and through bends, dashed white elsewhere. Industry: worn, faint white, longer gaps. No edge lines under 2.6 m half width, no centre under 2.68 m. Lines break at side streets and alley mouths. Laid into the road ribbon's own mesh (same texture, no extra draw calls). Wear comes from noise, no random rolls. |
| **Side-street lines** | `streetLines` (roadLines.ts), one call in `townKitMesh.ts` `street()` | Edge lines and dashed centre where the street is wide enough. |
| **Rock shed** (#2) | `nipponRoad.ts` `rockShed` | The hill-side wall reaches down to the terrain for the whole length; both ends close the wedge between wall, rock fill and roof, with a jamb at the wall ends. |
| **Canopy dip** (#16) | new `src/canopy.ts`; `noteCrown` call in `nipponTrees.ts` `roadSide` (arching sakura); `camera.ts` | Where crowns cover most of the road width, the camera comes down about 1 m (chase preset) and 14 % closer. |
| **Camera easing** (#17) | `camera.ts` | Height and distance go through critically damped springs; overheads and canopies are seen 1.5 s ahead; targets are held 0.8 s so it doesn't bob between nearby gates; down is faster than up; the low-roof clamp is a soft minimum. The duck is now a ceiling, so it no longer stacks on the brow lift. Old lands get the smoothing too (visual only). |

## Camera, measured

Scripted drive at 60 fps, old and new `ChaseCamera` over the same stage. Numbers are the largest height change
in one frame and the camera's height range above the car.

| Stretch | 30 m/s before → after | 15 m/s before → after |
| --- | --- | --- |
| Rock shed (`seed:39695+B18E2`, 1890–2060) | 0.131 → 0.110 m | 0.057 → 0.051 m |
| Torii (`seed:39695+B18E2`, 1360–1540) | 0.010 → 0.023 m | |
| Footbridge (`seed:100+B19E2`, 2100–2260) | 0.013 → 0.013 m | 0.003 → 0.003 m |
| Arcade (`seed:100+B19E2`, 2250–2450) | 0.047 → 0.012 m | |
| Torii (`seed:100+B19E2`, 3340–3500) | 0.025 → 0.008 m | |
| Canopy avenue (`seed:15938+B19E2`, 1700–2420) | 0.077 → 0.063 m | 0.041 → 0.035 m |

The worst frame left (0.11 m, shed at 30 m/s) is the duck itself: a low roof has to be cleared in the distance
available. The first torii row went up (0.010 → 0.023 m) because the camera now dips there a little sooner and
further. Canopy avenue: lowest camera 3.50 → 2.59 m at 30 m/s.

## Screenshots (`road-cam-shots/`)

- Lines: `lines-pass-after.jpg`, `lines-pass-night-after.jpg`, `lines-docklands-after.jpg`.
- Rock shed: `shed-after.jpg` (before: playtest shots 15 and 21).
- Canopy: `canopy-before.jpg`, `canopy-after.jpg` (same seed and spot).

## For merging

Small hunks in files other sessions work in: `nipponTrees.ts` (import + one `noteCrown` call in the arch branch),
`townKitMesh.ts` (import + `streetLines(...)` in `street()`), `ground.ts` (`private lift` → `public lift`).
If `render-2` changes how arching trees are placed, the `noteCrown` call must stay with it, or the camera stops
dipping under them.

## Checks

- tsc clean; `era2-check.ts 6`: 0 fails; `era2-fixed.ts verify`: all match; `era-check`: bad 0, moved 0.
- On a temp copy limited to the first 16 lands: tyre bench, crash bench, trail fingerprint identical; 120-seed fingerprint: no baseline row changed or missing (the 12 extra rows are the WP6 stages, not yet in the baseline file).
- Browser: Sakura Pass, Sakura Valley (stage and endless), Docklands, day and night; rock sheds on two seeds.

## Open

- Canopy crowns are known only once their stretch is built, so the first metres after a warp or restart may not dip.
- Only arching sakura count as canopy; other big crowns don't.
- Rust Yards stages tried were gravel or hardpack, so its lines were not seen (same code as Docklands).

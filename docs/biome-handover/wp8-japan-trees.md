# WP8: Japan trees and petals (playtest: "the Japan biomes look bland")

Branch `claude/japan-trees-3e2c6c`, cut from `biomes/wp0`. Not merged, not pushed. Runs beside
`japan-towns` and `japan-road`.

## Why no falling petals were seen

They were being made, but not where the player looks. Measured in a spring avenue: about 400 alive,
**1** within 10 m of the camera. Petals were born only inside the crowns (3.9 m round trunks that stand
3.3 m off the road), sank at about 0.5 m/s with a light one-way wind, and so came down on the verge;
a car passes a tree long before its petals fall. The few in view were 12-19 cm, pale pink, mostly
20-60 m off, against pink crowns. Not a graphics setting (only ULTRA LOW has none, on purpose).

## What changed

- `src/nipponTrees.ts`
  - Sakura is no longer three crossed cards. Its picture is a sheet (a bark strip and four blossom
    clumps) and it has its own geometry (`sakuraShape`): leaning, kinked trunk, limbs, clumps with gaps.
    Same card material and atlas. Three shapes: `arch` (within 7 m of the road edge and level with it,
    turned to reach over the road), `field`, `far` (over 24 m from the road, about 70 triangles).
    Every other tree is mirrored. LOW uses fewer clumps.
  - Seasons: blossom, green, red-orange, bare twigs, snow on bark and twigs.
  - Sugi (drooping boughs, red bark) and maple (flat layered pads on a forking trunk) repainted.
  - Painted cards keep their alpha in the mips so crowns don't thin out far off.
- `src/petals.ts`: adds petals adrift in a box ahead of the camera (only where sakura are near),
  bigger notched petals in three pinks, wheels throw a few up. `mesh` is now a Group. PETALS caps unchanged.
- `src/petalCarpet.ts` (new): drifts along the verges, mats under trunks, scatter on the road. Built in
  24-sample pieces, one a frame, from the same crowns. LOW has 45% of the loose petals, ULTRA LOW none.
- Shared files, small hunks:
  - `src/stageMesh.ts` `instancedCards`: picks the sakura shape and yaw (recognised by `TREE_DIM.sakura`);
    sakura are grouped in cells twice as wide. `buildStageScene` calls `setTreeRoad`.
  - `src/endlessMesh.ts`: `setTreeRoad` call. `src/menuScene.ts`: asks `instancedCards` for no road.
  - `src/nippon.ts` (**japan-towns / japan-road also edit this file**): in `Scene.avenue` only, the canopy
    blobs over the road and the flat fallen-petal quads are gone. Their random draws are still taken, so
    nothing after them moves. Separate commit.

No tree position, collider or existing random stream changed. Older landscapes take the same code path
as before.

## Cost (seeded stage `seed:15938+B19E2`, index 2060, noon, high)

353 draw calls / 641k triangles a frame; the same spot with sakura cut back to six triangles each:
355 / 540k. So about +100k triangles, no extra draw calls.

## Checks

tsc clean; `era2-check 6`: 0 fails; `era2-fixed verify`: all match; crash bench and trail fingerprint
identical; era check: bad 0, moved 0 (share lines differ on this branch by design, see WP0).
Browser: spring avenue at noon and sunset, at low speed, Sakura Pass autumn, Sakura Valley winter,
LOW, ULTRA LOW, the Sakura Valley menu scene.

## Open

- Not tried at full speed by hand, nor on a phone.
- Sakura Pass in spring has stretches with no sakura within 60 m of the road, so no petals there.
  That follows the placement, which this package does not change.
- Endless `scrub` trees (no collider) shed no petals and get no drifts.

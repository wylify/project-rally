# Render fixes after the alpha2 playtest: texture warp, garden trees, Fuji

Branch `claude/render-2-e24256` (from `biomes/wp0`, 6cee4e1). Not merged, not pushed. Runs beside
`town-layout-2`, `roadside-2` and `road-cam-2`. Screenshots: `render-2-shots/` (`before-*` / `after-*`, same
seed and spot).

## Textures stretching close up (#3), and trees at the screen sides

One cause for both: PS1 affine mapping was on for the whole game. Now off by default (`affineTextures: false`
in `main.ts`, `uAffine` 0 in `retro.ts`); the GUI toggle still turns it on. Low resolution, dither and vertex
snap are as before. This changes the look of **every** land, not only Japan.

The trees were not a billboard problem: they are fixed cross planes, two big triangles each, and affine mapping
bends those hardest when they are close and at a slant, which is when they leave the view. Checked at one tree,
same camera, toggle on and off (`before-tree-edge-affine`, `after-tree-edge`). No card code changed for it.
What is left at the sides of a very wide window is the normal wide-angle stretch of perspective (vertical FOV
60-76 degrees, so about 100 degrees across at 2:1), which affects everything alike. Capping it would be a
camera change (`camera.ts`).

`src/nipponTess.ts` is **deleted** (it only existed to hide the warp). With affine switched back on by hand,
Japan's walls warp again like every other land's.

## Small round "bubble" trees (#6)

The town kit's garden trees (temple courts, yards, shrine compounds) and the farm persimmons were low-poly
blobs. They are tree cards now, in the same texture and material as the other Japanese trees:

- sakura: the `field` shape of `sakuraShape`, scaled to the plot's tree height (season colours follow);
- maple card for one in four (and for persimmons, which keep their fruit);
- a new garden pine for one in four: `matsuCard` in `nipponTrees.ts`.

`nipponMesh.ts` `prop()` and `nipponSites.ts` `persimmon()` push to `gardenTrees`; `nippon.ts` `gardenCards()`
draws them with the stretch's trees. `CardInst.free` (`stageMesh.ts`) keeps a garden sakura in one shape and
stops it turning to reach over the road. Positions, colliders and the scene's random draws are unchanged.
The clipped azalea shrubs are still round on purpose.

## Fuji (#14)

The banding came from a double-sided cone with no depth writes drawing its far side over its near side. It is
now one upright card and a fragment shader (`nipponFuji.ts`): concave flanks of slightly different steepness,
a broad notched summit, a small parasite cone, gullies and ribs, snow in ragged tongues (snow line by season as
before), haze toward the foot in the sky's colour, more of it in thick weather, alpenglow and a night shape.
2 triangles instead of about 1650. Its gullies differ by seed. The backdrop ridges can still hide it from some
places, as before.

## Numbers (HIGH, noon, clear; all render passes of a frame)

| spot | before: calls / k tris | after |
| --- | --- | --- |
| town street, `seed:15938+B19E2` warp 1440 | 469 / 995 | 474 / 904 |
| sakura avenue, same seed, warp 2060 | 352 / 724 | 355 / 672 |
| road, `seed:8019+B19E2` warp 1500 | 134 / 629 | 137 / 535 |
| temple court, same seed, view from over index 1525 | 111 / 615 | 113 / 520 |

The counts move by about 5% with what was built before (petal carpets fill in a piece a frame).

## Merge notes

- `nippon.ts`: import block, `cards()`, `build()` (two lines), tree instancing in `finish()`, new
  `gardenCards()`; `persimmon(...)` lost its last argument.
- `nipponMesh.ts`: only the `tree` branch of `prop()` and one import.
- `nipponSites.ts`: only `persimmon()` and imports.
- If another branch added a use of `nipponTess.ts`, drop it.

## Checks

tsc clean; `era2-check 6` fails 0; `era2-fixed verify` all match; `era-check` bad 0, moved 0; `crash-bench` and
`trail-fingerprint` identical to `docs/baselines/`. The 120-seed fingerprint was not run (nothing in generation
changed). Browser: town, sakura avenue, temple court in summer and spring, garden pine, Fuji at noon, golden
hour, sunset, night, autumn overcast and winter. Not tried: MEDIUM/LOW graphics, driving at speed, a phone,
the older lands by eye.

# WP7 look fixes (winter in the blossom lands, menu scenes, landmark colliders)

Branch cut from `biomes/wp0`. Older landscapes are untouched: everything is gated on `biome.family`, `biome.blossom`
or a stretch of an era-2 set-piece class, and no existing random stream is used (the menu dresser uses the scene's
visual `rnd`).

## 1. Light winter (Sakura Pass `touge`, Sakura Valley `sakura`)

`src/seasons.ts`: `family()` calls the new `lightSnow()` for blossom lands in winter, after the generic winter code.

- `groundKind` stays `'snow'`: roofs, hokora, castle, sugi tips and the Fuji snow line key on it.
- Ground colours are brown and grey; `groundColor3` is the white patch colour (it is blended in by large-scale noise,
  so the patches are broad). Grass is dry stalks, fields are stubble, `snowLine` 85 on the pass (a white cap on the
  high ground only) and 400 on the valley. Fog and ambient are neutral, not blue.
- Bare sakura and maple come from the existing `bareTrees` flag. Sugi, bamboo and shrubs stay green; sugi keeps its
  snowy tips.
- Verge is "frosty grass" (grip x0.82, no deep snow), tarmac is "cold tarmac" (x0.88), gravel is "frosty gravel"
  (x0.86) and stays gravel (not packed snow). Snow banks 0.2. Water is not frozen.
- Alpine and Foundry Crossing winter are unchanged. Foundry Crossing looked fine; the only thing I noticed is that
  the snow banks along cleared tarmac are bright to the point of glowing. That is the shared snow bank look (alpine
  has it too), so I left it.

## 2. Menu scenes

`src/menuDress.ts` (new): `rallySceneDresser`, passed by `main.ts` `applyBackdropScenes()` for the RALLY menu. It does
nothing for lands without a `family`, so the six older scenes are the same.

- Docklands: quay deck and wall along the sea side (`spec.sea`), yellow and black edge band, bollards, container
  stacks, and a gantry crane (`gantry` from `industryHarbour.ts`, now exported).
- Rust Yards: a row of brick fronts with windows, doors and a snow or slate roof, and a red-banded brick chimney.
- Sakura Pass and Sakura Valley: `torii` and two `stoneLantern`s by the road and a plaster town house with a flared
  tile roof (snow on it if the scene is winter).
- The camera orbits the car and sees one side at a time, so the dressing sits within about 40 m of the car on one side
  (the side is random per build).

## 3. Colliders

All through the existing obstacle path (`addObstacle` with an explicit `y1`, once per stretch).

- `src/industry.ts`: a per-stretch `solid()` (guard `solidDone` by stretch index), passed down through
  `industryDistricts.ts` and `industryHarbour.ts` (type `Solid` in `industryParts.ts`):
  gantry crane legs (4 per crane, r 1.2), jib crane tower and four legs, signal gantry posts, pylon legs (4 each),
  billboard posts, substation transformers.
- `src/nippon.ts`: `hokoraSolids()` (shrine, two lanterns, two torii posts) at all three hokora sites, and the
  boathouse (three circles over its 7.2 x 5.2 m footprint). Castle, torii runs, stone lanterns, bus stop, mirrors,
  chevrons, persimmons already had them.
- `src/townKit.ts` `kitColliders`: no longer skips plots of row 2 (three-row cores). Rows 0 and 1 are unchanged.
- Not added, on purpose: hall shells and platform walls (`yardColliders` already covers them, checked), chimneys,
  tanks and the blast furnace on plots (they stand inside their building's footprint box, which the kit already
  collides), ships (in the water) and the far skyline (out of reach).

## Checks

- tsc clean; `era2-check 6`: 0 fails.
- Tyre bench (first 16), crash bench, trail fingerprint: identical. Era check: bad 0, moved 0 (its share lines differ by
  design, as WP0 says). 120-seed fingerprint: see the line at the end of this file.
- Browser (`rally-http-cached` copied as a new config on port 5237, not committed): `touge-snow` at noon and
  Sakura Valley winter endless seed 99 (brown ground, bare trees, snowy roofs and sugi), `ironworks-foundry` winter,
  all four menu scenes, no console errors. Crash: in Docklands endless seed 7 the car at 20 m/s into a gantry crane leg
  went to about 3 m/s. A crash into a chimney or tank was not driven: they are covered by pre-existing kit footprints.
- Logged colliders in Docklands endless seed 7 over 6.8 km: 9 gantry cranes (36 legs), 8 jib cranes, 4 pylons.

## Open

- White patches in the endless valley are broad (the patch noise is large scale); in a small view the ground can read
  as plain brown.
- Not seen by eye: Sakura Pass winter at night, winter hokora collider (counts only).

120-seed fingerprint (temp copy with endless rows on `BIOMES[k % 16]`, B options cut to 16): exactly 12 extra rows (the
fixed era-2 stages) and no old row changed.

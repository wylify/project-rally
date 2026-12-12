# Japan towns: denser towns, onsen towns, temples, street fixtures, swim fix

Branch `claude/japan-towns-94a8d8` (from `biomes/wp0` 20cda12). Not merged, not pushed.
Lands: Sakura Valley (`sakura`, B19) and Sakura Pass (`touge`, B18). Old 16 landscapes untouched.

Screenshots: `docs/biome-handover/japan-towns-shots/` (`before-*` = biomes/wp0, `after-*` = this branch, same seed,
spot, camera and time).

| Shot | Stage, spot |
| --- | --- |
| town-day / town-night | `seed:15938+B19E2`, warp 1440, chase camera |
| onsen-day / onsen-night | `seed:8019+B19E2`, plot i 917 side +1 (ryokan row, bathhouse with steam behind) |
| temple-day / temple-night | `seed:8019+B19E2`, plot i 1541 side −1 (big torii, sanmon, pagoda, main hall) |
| street-day | `seed:100+B19E2`, side street at i ≈ 2480 seen from above |
| swim-affine-on / -off / swim-fixed | the swimming planks: before, with affine mapping off, and with the fix (taken at a 2.6 m edge; final is 3.4 m) |

## Swimming textures: cause and fix

Cause: the retro shader (`src/retro.ts`) does PS1-style affine texture mapping, on by default
(`affineTextures: true` in `main.ts`, `vUvw = vec3(uv*w, w)`). Japanese walls were single big quads (2 triangles
across a 10 m façade), so the texture warps along the triangle diagonal, and the warp changes with depth as the car
gets closer. Checked in the browser: forcing `uAffine` to 0 straightens the boards.

Fix (Japan only, no shader change): `src/nipponTess.ts` splits every merged triangle of the Nippon set piece into
n² smaller ones after the stretch is built (`tessellateGroup` in `Nippon.build`), so each triangle covers little
screen space and the affine error stays small. Edge target 3.4 m on HIGH, 6 m on MEDIUM/LOW, max 12 splits per edge,
instanced and shared meshes left alone. Flat shading and UVs are interpolated, so the look is unchanged.

Other lands and `nipponRoad` features (overpasses, japan-road's code) have the same swim wherever there are big
quads. A global answer would be in `retro.ts` (e.g. affine only on small triangles or a weaker blend). Not done
here, as it is outside these files; worth a decision.

## What is new

All new random rolls use fresh salts: `JP_SALT 0x6a7c3e15` (layout), `HOUSE_SALT 0x1d4f6a93`, `FIX_SALT 0x2e9b47c1`,
`LANE_SALT 0x7b3e91c5`. Nothing else in old RNG orders changed.

- `src/nipponLayout.ts` (pure, no three.js): `layoutJapan(p, out)` replaces the town-kit layout for Japan plots
  (hooked from `layoutPlot` in `townKit.ts`; industrial path unchanged). Plot frontage is split into narrow units
  (machiya, shop, konbini, modern house, small apartment block, garage, kura, farm, gassho, ryokan) with height
  steps between neighbours and 1–1.5 m alleys; sheds and kura in back yards. Weights differ by district (dense
  machi, onsen, sparse fringe). Street front fixtures per plot: vending clusters, pots, bikes, mailboxes, A-boards,
  inn lanterns, corner mirrors at alley mouths, chochin strings (onsen), utility poles, guard rails.
  - Onsen: a 3-tier bathhouse landmark (Dogo-like, every ~150 plots, front row, big plot), ryokan rows elsewhere,
    yubatake steam fields with wooden troughs on empty/parking lots, extra steam sources in `nippon.ts`.
  - Temples (`temple()`): one large torii at the approach (2 solid pillars), sanmon gate, dobei walls, main hall,
    pagoda beside the hall when it fits, belfry, stone path, lanterns, censer. Rare (`landmarkSlot`, every ~220
    plots); other shrine compounds get a sub-temple (hall, path, lanterns, kabukimon gate). One in three shrine
    compounds keep the old WP4 shrine. No torii tunnels.
  - Countryside: farmsteads (gassho or tiled farmhouse + kura/garage, vegetable rows, woodpile, hokora, hedge),
    outskirt houses, coin parking, gardens, field irrigation channels with stone edges.
- `src/nipponHouses.ts`: the building drawers plus reusable parts (`walls, window, koshi, hisashi, shutter,
  acUnit, balcony, signBoard, awning, gable, monoPitch, flatRoof`). Roofs: kawara, metal, thatch (gassho), flat.
  Colours: dark timber, white plaster, pale siding. Written to be reused for a later Tokyo land.
- `src/nipponFixtures.ts`: vending machine, corner mirror (orange pole), utility pole with transformer, gas lamp,
  big torii, bicycle, pots, chochin, dobei, yubatake, channel, vegetable rows, guard rail. Pots, bikes and A-boards
  only on HIGH graphics.
- `src/nipponLanes.ts`: alleys between plots joined to the road and to back lanes behind the first row (stone in
  onsen/shrine/castle districts, asphalt with white edge lines elsewhere, manholes on HIGH, mirrors at mouths);
  `streetHouses()` lines the fabric's side streets with small houses on both sides, so they read as town blocks.
- Hooks: `nipponMesh.ts` `building()` → `drawJapanese`, `prop()` → `drawFixture`; sub-temple fences use kabukimon.
  The overpass code in `nipponMesh.ts` is untouched.

## Colliders

Same data as the drawing: `kitColliders` covers the layout buildings, big torii pillars ('pillar' props), solid
dobei walls and solid fixtures. Street houses on side streets and the lane mirrors add obstacle boxes from
`Nippon.solidBox` (only on fresh builds). Japan fixed stages therefore get more colliders (see checks).

## Budgets

Triangles per stretch, `seed:100+B19E2`, stretches 6–14 (k tris):

| build | per stretch |
| --- | --- |
| biomes/wp0 | 9, 11, 20, 19, 23, 24, 18, 46, 20 |
| this branch, no tessellation | 12, 19, 36, 36, 38, 38, 34, 58, 24 |
| this branch (3.4 m tessellation, HIGH) | 15, 26, 50, 52, 58, 58, 48, 91, 37 |

In frame, machi core `seed:100` @2439 noon: +13 draw calls / +188k tris over the land without the set piece at an
earlier 2.6 m edge (base: +10 / +50k); the final 3.4 m edge cuts the stretch triangles by about a quarter
against 2.6 m (not re-measured in frame). Draw calls stay close to WP4 since everything merges into
the same gb/win/metal meshes; triangles grow mostly from the tessellation. MEDIUM/LOW use a 6 m edge.

## Checks

- tsc clean.
- `scripts/era2-check.ts 6`: fails 0.
- `scripts/era2-fixed.ts verify`: all match their seeds (no fixed stage changed; its hash does not cover scenery
  colliders).
- `era-check`: bad 0, moved 0. Its output and the tyre bench differ from `docs/baselines` only by the 4 new lands
  (shares, borders), and are byte-identical to the same scripts run on `biomes/wp0` 20cda12.
- `crash-bench`, `trail-fingerprint`: identical to the baselines.
- Fingerprint 120 on a temp copy (endless rows on `BIOMES[k % 16]`, B options cut to 16): all baseline rows
  identical, 12 extra rows (the WP6 stages, as in WP6/WP7).
- Browser: the six before/after shots above, side street from above, console clean apart from my debug calls.

## Open points

- Street houses on side streets are not in the fabric index, so trees from other code may still stand in them now
  and then.
- Side streets still end in a wall at the plot edge (fabric owns street ends).
- Chochin glow at night is modest (window material); a stronger emissive would need its own material.
- Global affine swim fix (see above) for the other lands.
- LOW graphics: only checked through the code paths (no pots/bikes/aboards, 6 m tessellation), not measured.

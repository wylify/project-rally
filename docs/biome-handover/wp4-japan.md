# WP4: the Japanese look (Sakura Pass, Sakura Valley)

Branch `claude/biomes-wp4-95acc6`. Not merged into `biomes/wp0`, not pushed.

## What exists

- `src/nippon.ts`: `Nippon extends SetPieces`. Builds the town through `buildTown` with `NIPPON_HOOKS`, then adds district scenery (`Scene`), Mount Fuji, steam and swan boats.
- `src/nipponMesh.ts`: the `japan` hooks. Shophouses (timber, shop front, noren, hisashi eave, rooftop tank or red-white radio mast), konbini (1 in 11 shops), farmhouses, inns, shrine halls and pagodas, tiled roofs with up-turned eaves, dobei walls, kabukimon gates, shrine gates with torii and komainu, seasonal paddies (flooded in spring and mirroring the sky), Japanese poles with crossarms and transformers, thin wire bundles, covered arcades, overpasses (red arch bridges in onsen towns), shrine steps with torii and lanterns.
- `src/nipponSites.ts`: castle, hokora, shrine steps, boathouse and swan boats, bus stop, scarecrow, corner mirror, chevron, picnic mat, persimmon, moss.
- `src/nipponTrees.ts`: card painters for `sakura`, `sugi` and maple (the `leafy` variant for Japan), by season (blossom, green, red, bare, snowy sugi).
- `src/nipponFuji.ts`: Fuji cone drawn at the far plane (`gl_Position = p.xyww`), so it keeps the same size and sits behind all terrain. Snow line follows the season; alpenglow at low sun; night silhouette; haze at the foot. Bearing is seed-picked (`FUJI_SALT`); on endless roads it swings with the accumulated heading.
- Shared edits (additive): `Species` gains `sakura | sugi` (`biomes.ts`, `endless.ts`, `stageMesh.ts`, `endlessMesh.ts`, atlas order appended). `touge` and `sakura` species weights changed (no pine).
- Districts: avenue (sakura rows, canopy, lanterns, picnic mats, petals), cedar (sugi, moss, steps, hokora), terraces (paddies, scarecrows, hokora), lake (boathouse, pier, swans), castle (keep on a free hill), onsen (steam), pass (chevrons outside corners, mirrors inside), fringe (jizo, hokora, bus stop, vending, persimmon).
- Random streams: `stream(seed, SALT)` with new salts only; tree colliders via `addObstacle` once per stretch.

## Checks

- tsc clean; `scripts/era2-check.ts 6`: 0 fails.
- `era-check`: bad 0, moved 0. `crash-bench`, `trail-fingerprint`: identical. Tyre bench on the first 16: identical.
- Fingerprint 120 (temp copy: endless rows on `BIOMES[k % 16]`, random-build B options cut to 16): 0 diff lines against `docs/baselines/fingerprint-120.txt`.
- Browser (spring, summer, autumn, night with rain): machi street day and night, sakura avenue with canopy, Fuji at golden hour, Sakura Pass in autumn (maple, sugi). Console clean apart from my own debug calls.

## Budgets

Measured with `wp7-perf-harness.js` (draw calls counted over every render pass of a frame, shadow included), set-piece root toggled on and off at the same spot:

- Sakura Valley machi core, seeded stage `seed:15938+B19E2`, night with rain, index 1450: 465 calls / 651k tris with Japan, 430 / 508k without: about +35 calls and +143k triangles.
- Same stage, indexes 1300 and 1600 (night, rain): 297 / 493k and 443 / 593k with Japan.
- Endless Sakura Valley, summer noon, six spots over 1.5 km: 227 calls / 436k tris average (max 293); the toggle test was noisy there because the road under the camera differs run to run.
- Not measured: a Sakura Pass hillside (noon and night/rain) and the graphics-setting steps. The machi core is a little over the 25 calls per module budget when shadow passes are counted.

## Open points

- Winter "light snow" softening for blossom lands is not done (`seasons.ts` untouched).
- Overpass stairs run along the road and may clip a neighbouring plot.
- Lake, castle and onsen features depend on water and hills near the road, so they are not on every seed.
- Konbini and radio mast are hash-picked; the Fuji bearing swings on endless runs.
- Shrine approach, terraces, pass top, lake, castle and onsen were verified by build and check scripts but only partly by eye (day/night machi, avenue, Fuji, autumn pass seen).

## Road features drawn (follow-up to WP2)

`src/nipponRoad.ts`, called from `Scene.roadFeatures()` in `nippon.ts` for each stretch; it reads `road.yards` and writes into the stretch's own `gb`/`win` builders, so it adds no draw calls (about +1.5k to 6k triangles for a torii run or shed). Merged on the `japan` family only.

- **Torii runs:** `torii()` gate every `TORII_STEP` from `a` to `b`, pillars at `halfAt + TORII_POST` (where the colliders are), kasagi at `TORII_BEAM`; stone lanterns (with colliders, glowing at night) outside both ends.
- **Rock sheds:** roof slab with its underside at `ys + SHED_ROOF`, hill-side wall at `halfAt + SHED_WALL` on `-side` (with a stained foot and expansion joints), deep edge beam and columns every 5 m on `side` (pale reflector band; a lamp every 10 m, lit at night); snow on the roof in snowy lands.
- **Gutters:** concrete U strip from `halfAt` to `halfAt + GUTTER_W`, eased over 4 samples at each end like `gutterDip`, grate slabs here and there. The ground mesh is not changed, so the strip is a channel between 9 cm lips on the level ground; the 22 cm drop is still physics only.
- **Paddy dykes:** 8-sample plots either side, levelled to the land (skipped if the land varies by over 1 m, another leg of the road is near, or a town plot already stands there, so the town's own paddies take over), grass bank down from the road, stone face and grassy bund, flooded mirror and seedlings in spring, crop rows otherwise.
- **Graphics:** `detail` is 0 on LOW (no grates, reflector bands, petals; rows twice as far apart).
- Not drawn: the torii posts have no gate sign or rope; the roof of a shed over a stretch seam is drawn by whichever stretch owns each 2-sample segment (aligned from the shed's start, so no gaps).
- Checked: tsc clean; `era2-check 6` 0 fails; `era-check` bad 0; crash bench and trail fingerprint identical; tyre bench differs only in the recommendation tally the WP0 note already explains. The new file is not imported by any script, so the other baselines cannot move. Browser (`rally-http-cached` on a free port, Sakura Pass seed 39695, winter): torii run 1550-1615, sheds 1325/2195 by day and at night, gutter at 1680, plus spring paddy dykes on Sakura Valley `seed:182237+B19S0E2` (205-265, 605-675); console clean. Draw calls were not re-measured (nothing new is added to the stretch's calls).

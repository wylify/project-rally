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

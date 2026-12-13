# Old town, festival and onsen stream street (Japan town kit)

Branch `claude/old-town-132b43` (from biomes/wp0 7060a9c, 0.28.0-alpha5). Not pushed or merged.

## What it adds

Three new district kinds, which a stage's district plan can place like any other:

- **`oldtown`** (quiet): two-storey dark-timber machiya with koshi lattice, mushiko upper windows, hisashi
  eaves, noren doors and sudare (inuyarai fences on HIGH); white plaster kura with black tile roofs and namako
  walls; tea houses (ochaya); sake brewery with sugidama; samurai houses behind long walls with a roofed gate
  (yamon); gardens with willows, benches and parasols, andon floor lanterns. Chochin by the doors and
  lantern strings across the street on 3 of 4 lit blocks (a hash per 200 m block), so some quiet streets
  stay dark.
- **`matsuri`** (festival): the same houses with a deeper front strip: yatai stalls with awnings, crowds,
  nobori banners, dashi floats on a square, lantern strings every 8 m.
- **`onsenstreet`**: a stone-banked hot stream with steam (plume.ts puffs), gas lamps, willows and walks,
  foot bridges (red arched wood, flat timber, stone with lanterns), and 3–4 storey ryokan with balconies,
  shoji glow, porches and name boards on both sides. Where the road makes a hairpin the stream runs up the
  inside between the two legs and under the road at the apex (stone road bridge with lantern posts), so the
  road climbs one bank, crosses, and comes back down the other.

All three pave the road with flagstones and granite kerbs (own mesh, one extra draw call) and use stone side
lanes (`nipponLanes.ts`).

### Where they appear

- **Ordinary Japan stages (touge, sakura, endless):** after the district plan is made, each `machi` has a 45 %
  chance to become an old quarter (40 % of those festival), each `onsen` a 50 % chance to become an onsen street
  (`quarters()` in `districts.ts`, own stream `QUARTER_SALT 0x4a7d1e93`). The road stays the `machi` road, so no
  road changes; the onsen street there gets the along-stream only (no hairpin).
- **All-town pace `'town'`** (label OLD TOWN): 8 % of Sakura Valley seeds (`TOWN_PACE_SALT 0x5f03d746`, rolled
  before and apart from the old pace roll, so every other seed keeps its shape). 2.6–3.6 km, density ~0.9 almost
  throughout with 0–2 small dips, up to 5 districts from oldtown/matsuri/onsenstreet with a little machi and
  shrine. Onsen streets here get the `yard` road plus a new `turnBack` hook in the road planner (one forced
  hairpin, R 13.5–15 m, straights 58–78 m each side) so the stream can run between the legs.
- **New fixed stage `sakura-oldtown` "Yukemuri Old Town"** (WP6 style: `TRACKS`, `STAGE_LEVELS` [1, 3],
  `era2-fixed.ts PICKS`): Sakura, spring, seed 167, 3.13 km: onsenstreet (hairpin at ~300) / shrine /
  onsenstreet / matsuri. Not added to any championship.

No builder option was added. A builder "pace: old town" (or "districts: old town") choice would be the clean way
to let players ask for it; it would need a new builder code letter, and as it changes `buildSpec` the
fingerprint's random-build rows must be checked per `wp7-road-fixes.md`.

## Rules kept

- The first 16 landscapes: not touched (every new roll is behind a Japan-family or town-pace check and has its own
  stream). Era check bad 0 / moved 0, fingerprint old rows unchanged (see Checks).
- **Era-2 fixed stages that changed (scenery only, road identical):** `touge-momiji` (its onsen @1981–2573
  became an onsen street) and `sakura-hanami` (onsen @1684–2677 became an onsen street). Their notes hash
  changed because side-street gate calls follow the fabric (Momiji +1 gate call, Hanami −2, one moved). All 13
  fixed stages still match their seeds (`era2-fixed.ts verify`).
- The first town salt made seed 3010152 (Paddy Terraces) roll the town pace; the salt was changed to one that
  leaves all 12 older picks on their own pace and keeps 167 as a town stage.
- Random seeded Sakura stages: 8 % are now all-town; Japan stages with machi/onsen districts may show old
  quarters (scenery only).

## Files

New: `src/nipponOld.ts` (layouts, pure), `src/nipponOldMesh.ts` (house and prop meshes, merged into the kit's
`gb`/`win` builders), `src/nipponStream.ts` (stream planner, pure, cached per road), `src/nipponStreet.ts`
(paving, lantern strings, stream channel, bridges, road bridge; drawn per stretch by `nippon.ts`).

Edits to shared files (small, for merging):

| File | Owner | Change |
| --- | --- | --- |
| `src/biomes.ts` | shared | `PaceShape` + `'town'`; `DistrictKind` + `oldtown`, `matsuri`, `onsenstreet` |
| `src/tracks.ts` | shared | `PACE_LABEL.town`; `sakura-oldtown` line and levels |
| `src/districts.ts` | shared | salts, `TOWN_PACE`, `TOWN_DISTRICTS`, ROAD rows, `denseHook` keeps machi for converted onsen streets, `rollPace` town roll first, town length/curve, `quarters()` |
| `src/fabric.ts` | town-layout | `FabricOptions.setback` hook (no RNG draws); DISTRICT styles for the 3 kinds |
| `src/stage.ts` | shared | `layFabric`: stream `blocked`/`setback`, stream floors carved first; RoadPlanner `turnBack` for town pace |
| `src/endless.ts` | shared | `layFabricStretch`: stream `blocked`/`setback` (no carving on endless) |
| `src/roadgen.ts` | shared | `PlanOptions.turnBack` + forced hairpin piece (only town-pace stages pass it) |
| `src/nippon.ts` | shared | `oldQuarters()` draws `drawStreet`; `onsenstreet` shares the onsen set piece |
| `src/nipponLayout.ts` | japan-towns | old-town types/props, `layoutJapan` hands old districts to `layoutOld` |
| `src/nipponMesh.ts` | japan-towns | `drawOld` / `drawOldProp` tried first |
| `src/nipponLanes.ts` | town-layout | stone lanes also for the 3 new kinds |
| `scripts/era2-fixed.ts` | shared | `sakura-oldtown` pick |

## Colliders, LOW, budget

- Houses, kura, gates and walls use the kit's layout colliders; stream walls are `solidBox` every 8 m; road
  bridge parapets, gas lamps, lantern posts and foot-bridge end posts are solid. Stalls, crowds and string lanterns are soft scenery.
- Below HIGH: no inuyarai or barrels, coarser lattice and namako, fewer crowd figures, paving in 2 m strips with larger stones, half the steam puffs.
- Draw calls (night, every render pass, browser): quiet old town 267, onsen street at the hairpin 381; the
  WP7 table has Lantern Lanes 225 mean / 457 max and Cypress Ridge 319 / 521, so this is in the usual range.
  Triangles 0.77 M (old town) and 1.16 M (onsen hairpin, many ryokan in view); the latter is above the WP7
  maxima (~0.8 M) and is the first thing to trim (ryokan balconies/roof detail on MEDIUM) if perf matters.

## Screenshots (`old-town-shots/`)

`oldtown-day.jpg`, `oldtown-night.jpg` (seed:14+B19E2 @2420), `matsuri-day.jpg` (@950, golden),
`matsuri-night.jpg` (sakura-oldtown @2330), `onsen-stream-night.jpg` (sakura-oldtown @150),
`hairpin-approach.jpg` and `hairpin-return-leg.jpg` (sakura-oldtown @272 / @318: the road comes back down the
other bank of the stream).

## Known limits / next steps

- Hairpins with a stream only where the planner's hairpin legs are 17–46 m apart and level (5 of ~20 onsen
  streets in town seeds); otherwise the onsen street has a stream along one side only.
- The road-bridge at the apex is not obvious from the chase cam; a hump or a call ("OVER BRIDGE") would help.
- Lantern strings are large up close; scaling them by distance from the road edge could look better.
- Endless roads: streams but no carved floors (endless has no floor carving); the along-stream needs ground
  within 0.35 m of road height there.
- A builder choice for the all-town pace (see above).

# Onsen street, wave 2: the look

Branch `claude/japan-towns-2`. Not pushed or merged. HIGH graphics on desktop first; phones later.

## What changed for the player

- Rows of two- to four-storey timber inns stand wall to wall where the ground allows it, with balconies, layered
  eaves, corner turrets, lantern rooms, curved porches with noren, small shops and tall lit signs.
- Three characters, one per onsen district: grand (Ginzan), willow-lined (Kinosaki), small rocky village (Yunomine).
- Willows with hanging strands on both sides of the creek; bare in winter.
- From golden hour on: rooms lit two or three bays at a time, porch lanterns, twin-headed gas lamps, low lights on
  the creek's kerb, warm pools of light on paving and walls.
- Lamps and windows stand in the creek as wobbling streaks; on the road's stone they are faint when dry and long in rain.
- Winter: thick snow with icicles on roofs, eaves, rails, posts, kerbs and banks, heaps beside the walks. The street
  itself is dark, wet and steaming, and never icy. The rest of Japan keeps its light snow.
- Guests in yukata, alone or in pairs, with short coats in winter and paper umbrellas in rain and snow.

## Where it is

| File | What |
|---|---|
| `districts.ts` `onsenLook` | the character, from its own stream (`ONSEN_LOOK_SALT`) |
| `fabric.ts` `closeRows` | fills the holes in the front rows, last and with its own stream; `Plot.free` (seen ends), `Plot.pole` |
| `nipponOld.ts` `onsenPlot` | what stands on a plot (`yado`, `mise`, screens, steam boxes, planters) |
| `onsenHouses.ts` | the houses. Shape and lit windows roll on separate streams: same house by day and night |
| `onsenProps.ts` | lamps, kerb lights, things on the far walk |
| `onsenGlow.ts` | pools and streaks: one see-through mesh per stretch, no real lights, no second render |
| `onsenPeople.ts` | the guests |
| `nipponStreet.ts` | the creek's lamps, lights, snow, pipes; `onsenStreet` (wet stone, heaps, mist), `strollers` |
| `weather.ts` `evening` | how far lamps are lit: golden 0.35, sunset 0.7, night 1 |
| `stage.ts`, `endless.ts` `warmAt` | no ice patches on a winter onsen street |

Snow, heaps and guests have no colliders; the road's width is unchanged. Guests are like the stage's spectators:
a car passes through them. They stand still in walking poses.

Graphics switches: `rich()` (HIGH only) guards most balusters and slats, crossbars, glyphs and icicles; `crowd()`
thins the guests on LOW and ULTRA LOW. (`'ultra'` in the settings means ULTRA LOW.)

## Budget (sakura-oldtown, HIGH, noon, same method)

| Sample | Before | After |
|---|---|---|
| 310 (hairpin, worst) | 1387-1390k triangles, 468-469 calls | 1220k, 467 calls |
| 150 | 904-1020k, 214-289 calls | 857k, 211 calls |
| 290 | 813-874k, 213-216 calls | 733k, 211 calls |

The "before" of 150 and 290 is noisy: two scripts overlapped. Sample 310 on a clear winter night: 1132k, 433 calls.
On LOW at night: 883k, 462 calls.

## How closed the rows are (`scripts/onsen-stats.ts`)

Share of the street's length with a house front, before to after: Sakura stages 27-53 % to 56-88 %; touge-momiji
12 % to 24-38 %. The holes left are the inside of hairpins and steep ground. touge-momiji still looks thin.

## Old town and festival streets (same fix, added after the wave)

Their rows had the same holes: plots are laid 0-1 m apart, the fabric wants 1.2 m, so every second one was dropped.
`closeRows` now also runs for `oldtown` and `matsuri`, on its own stream (`CLOSE_OLD_SALT`), after the onsen streets,
whose plots stay the same. Slips under 3.4 m get an earthen wall. A festival plot needs 9.4 m of depth (its
fronts stand back behind the stalls); where the ground has less it stays open. Steps keep clear of poles here too.

House fronts, share of the street's length, in seven old town and festival streets (five stages): 20-51 % before, 50-80 % after.
Triangles (HIGH, noon), before to after: sakura-oldtown 2300 522k to 539k, 2600 622k to 702k; `seed:13+B19` 2250
839k to 891k, 2550 585k to 663k. Draw calls within 3. All checks below were run again and pass; in `fingerprint 120`
only sakura-oldtown changed, in the scenery column.

### Endless mode

Endless roads are laid in 250 m stretches, and two kinds of hole at a seam were never filled. Now a stretch also
closes a hole that runs on to its own end, and the next one closes what is left over the seam, up to 40 m back
(`SEAM`), keeping off the earlier one's plots, side streets, steps and poles (`FabricOptions.taken`, `priorPoles`).

`scripts/endless-rows.ts <land> <seed>...` measures the rows and marks holes at a seam with `*`. On 14 roads
(8 Sakura, 6 Touge) those went from 34 to 10, all on onsen streets. Plots cover 76-93 % of most old town and
festival rows (one is at 56 %), 81-94 % of most Sakura onsen rows and 26-85 % of the Touge ones.

The big holes left are the ground's: beside a lake or river (Sakura 7 at 4.3 km, 8 at 4.8 km: a promenade over the
water) and steep slopes (Touge). The script uses twist 2, hills 2; the game takes both from its settings, and the
same seed gives another road with others.

Seen in the game at a seam, midday, no errors: with twist 2, hills 2 Sakura 4 at 2.2 km, Sakura 8 at 4.8 km in winter
(onsen), Touge 3 at 6.5 km in autumn (onsen), Sakura 1 at 2.2 km (old town); with 0/0 also Sakura 2 at 10.2 km
(festival). 586-873k triangles, up to 370 draw calls.

## Round 3: snow, lamplight, side walls

- Snow (`snowOf`, `snowRoll`, `snowCap`, `snowSlab` in `onsenHouses.ts`): sheets about half as thick again, with swelling lips
  that hang over the eaves; round rolls on kerbs, rails, parapets and posts; larger heaps, as wide as the walk allows.
  Whiter by day with blue shade; at night paler than the sky, warm on lips and hoods by the lamps. The snow on the
  timber bridges' decks and rails had been drawn at the world's origin; it is now on the bridges.
- Lamplight (`onsenGlow.ts`): pools blend as "screen", so overlaps never blow out, with no bright core. Ground pools are
  depth-tested as if 0.18 m higher, so they run over walks and heaps instead of ending in a line. A lamp's stone foot
  catches a little of it. Lamp glass and lanterns are dimmer, brightest low down.
- Side and back walls (`plainWall`, `behind`): every house has framing and windows on all seen sides, at least one per
  floor. Walls at open ground also get an eave, a downpipe, shutters, blinds, and firewood or a bamboo rack.
- Facades: finish by turns along the row (plaster, boards, ochre, clay red, tea green), blinds, a few red rails.
  Own stream (`DRESS_SALT`); shapes and roads are unchanged.

Triangles (HIGH): sakura-oldtown noon 310 1220k to 1244k (465 calls), 150 857k to 875k, 290 733k to 745k. Placed
cameras: autumn dusk at 560 1235k to 1265k; winter (`seed:167+B19S3E2`) noon at 520 1326k, the heaviest seen
(no "before"); winter noon 310 1269k.

Ice on winter nights, three stages, three points across every road sample: no ice on the onsen street in clear
weather, 2 of 4206 points in snowfall (stretch not looked into), against 16-20 % (clear) and 53-63 % (snowfall) of the
rest. So the HUD's "ICE PATCHES" is true for the stage, not for the street. In snowfall the street's own grip also falls
from 0.90 to 0.74, so "VERY SLIPPERY" holds there too.

All checks below run again and pass; `fingerprint 120` is identical to the commit before.

## Round 4: winter trees, back rows

- The bright green trees were bamboo: its card had no winter. In snowy Japan (`japanSnow(b)`) bamboo and bushes now
  have winter cards (`snowBamboo`, `snowBushes`): dull, bowed, snow on them. Cedar is duller with snow along its
  boughs; hedges and pots take dark leaf colours (`lightSnow` in seasons.ts). Fixed stages and endless alike.
  Where the ground is only lightly snowed (touge-snow, endless), the trees now carry more snow than the ground.
- Rows behind (`behind`, `dressBehind`): framing and windows on all four sides and every floor, a boarded foot, a door
  and a small eave on the street side, lit in the evening. Also koshiya, ochaya and sakaya in old town and matsuri.
  Tall party walls get one window at the top.
- Paid for by: three-sided lattice bars (`slat3`), coarser small snow rolls and slabs, fewer icicles, and one limb
  fewer on sakura over 24 m from the road (all seasons).

Triangles (HIGH), yukiakari night sample 796: 1386k before this round, 1328k after. **Still over the 1.28M asked for**;
of the rest about 286k is terrain. Kohaku 760 834k, 1000 819k; oldtown 310 at sunset 1199k.
`scripts/house-tris.ts` counts triangles per house, front and behind.

Checks: tsc clean; `fingerprint 120` (237 lines) and `town-audit 2 touge` identical to 86c624f; `crash-bench`,
`trail-fingerprint` as the baselines; `era-check` bad 0, moved 0; `era2-check 6` fails 0; `era2-fixed` all match.
The audit's one creek fault (`seed:28`, pit 0.44 m at sample 2828) was there before this round.

Not verified: a built winter valley (the same `snowedIn` look was seen on yukiakari at noon); matsuri back rows;
LOW graphics; rain and snowfall; frame rate; driving through at speed. Pictures 11 and 13 were taken before the
triangle savings.

## Checks

tsc clean. `era2-check 6` fails 0, `era2-fixed verify` all match, `crash-bench` and `trail-fingerprint` identical
to the baselines, `era-check` bad 0, moved 0, `town-audit 2` all faults 0, creek faults 0. `fingerprint 120`
against the commit before this wave: 232 of 235 lines identical; touge-momiji, sakura-hanami and sakura-oldtown
differ in the last column only (scenery), their roads are the same. No console errors in the conditions below.

## Not verified

- Round 3 in the old-town session's narrower street; in rain or snowfall; on LOW; from high above.
- Frame rate; phones; the look on LOW (it builds and was counted, not judged).
- Driving through at speed: all looks were taken from a standing car or a placed camera.
- The snow's fade toward the town along the open road was not looked at closely.
- The pictures were taken just before the last small fix (steps beside a pole), except picture 2; picture 5 also
  before the snow lip on the kerb was evened out.

## For later

- `referenceTime` does not know that the winter onsen street is free of ice (it never counted ice anyway).

## Pictures (`onsen-look-shots/`)

1 willow-lined, spring day. 2 grand, autumn dusk. 3 village, golden hour. 4 grand, clear winter night.
5 grand, snowy winter dusk. 6 grand, rainy night.
Round 3: 7 side walls, spring night. 8 deep snow, winter noon. 9 deep snow, winter night. 10 side walls, autumn dusk.
(1 to 6 are from before round 3.)
Round 4: 11 winter trees, noon. 12 winter trees, night. 13 back row, autumn dusk.

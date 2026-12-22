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
| `onsenGlow.ts` | pools and streaks: one additive mesh per stretch, no real lights, no second render |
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

## Checks

tsc clean. `era2-check 6` fails 0, `era2-fixed verify` all match, `crash-bench` and `trail-fingerprint` identical
to the baselines, `era-check` bad 0, moved 0, `town-audit 2` all faults 0, creek faults 0. `fingerprint 120`
against the commit before this wave: 232 of 235 lines identical; touge-momiji, sakura-hanami and sakura-oldtown
differ in the last column only (scenery), their roads are the same. No console errors in the conditions below.

## Not verified

- Frame rate; phones; the look on LOW (it builds and was counted, not judged).
- Driving through at speed: all looks were taken from a standing car or a placed camera.
- The snow's fade toward the town along the open road was not looked at closely.
- The pictures were taken just before the last small fix (steps beside a pole), except picture 2; picture 5 also
  before the snow lip on the kerb was evened out.

## For later

- `referenceTime` does not know that the winter onsen street is free of ice (it never counted ice anyway).
- A pool of light can end in a hard line where it dips under a raised walk.

## Pictures (`onsen-look-shots/`)

1 willow-lined, spring day. 2 grand, autumn dusk. 3 village, golden hour. 4 grand, clear winter night.
5 grand, snowy winter dusk. 6 grand, rainy night.

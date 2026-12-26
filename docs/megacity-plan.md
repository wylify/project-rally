# Megacity landscapes: plan (v3, 2026-12-26; C0-C2 done; v3 below is what is built now)

Two new landscapes sharing one city kit: one inspired by **Tokyo**, one by **Hong Kong**.
Dense city streets and fast main roads in the same stage. Places are evoked, never copied:
no real names, logos or exact buildings.

Target release: **0.29.0**. Two short test stages come earlier, in the 0.28 dev version only.

## v3 (user, 2026-12-26)

Where this differs from the older text below, this counts. Work branch: `megacity/works`. The stages stay in the TEST list
(dev only) until 0.29, so 0.28.0 can ship at any time.

### Decisions

| Question | Decision |
| --- | --- |
| Expressway's share of a Tokyo stage | Differs by stage, 25 to 90 %; some stages may be expressway only. Single stretches long: 1.5-4 km |
| Lanes | 2-4 per direction (about 8-15 m of road), with exits and merging ramps, many of them only for looks |
| Changing direction | At set, clearly marked places: slanted crossover at speed, wide hairpin into the opposite lanes, loop ramp under the deck. Barrier elsewhere, no shortcuts |
| Opposite lanes | Beside yours, or for a while a deck of its own |
| Stunts | Sensible, one or two a stage: car transporter with its ramp down, roadworks, gap in an unfinished deck. Always a lane past, always called |
| Fuji | A mountain like it far off on clear days, seen down long straights (`nipponFuji.ts` exists) |
| Tokyo streets | No perfect grid: avenues, small streets, and old quarters as islands of 300-600 m (stone lanes, dark wooden houses, walls, temple, gate, pagoda) with lit towers behind |
| Corners | Widths of C2 are good (4.5-12.4 m). Fewer square corners: angled junctions, curved avenues, forks, rounded corners |
| Hong Kong | Like the island's north shore: avenues with double-deck trams, small steep streets, more and more green toward the peak |
| Trams | Moving on their own track in the middle of avenues, behind low railings; some stand at stops; crossing only on side streets. Rails in the driven road are for looks |
| Order | Both cities at once |

### Fast because of what is not there

1. **Sound barriers hide the ground.** Between solid barriers (3-5 m) neither streets nor lower storeys are built: buildings beside the deck
   start at deck height. Streets below are only built at ramps, and at a few open stretches kept for the view.
2. **Barriers and fronts are the occluders.** Where the road can never see a back row, it is not in the plan at all.
3. **One strip for both directions.** Lanes, markings, joints and barriers are one mesh with one material per stretch; gantries, lamps, posts instanced.
4. **Far city as cards:** beyond about 400 m one ring of skyline per stage, lit windows in the texture.
5. **Trees toward the peak** use the forest's existing trees and distances, no new kind of drawing.
6. **Moving things** instanced, at most 40 vehicles and 6 trams in view, on fixed paths, no physics unless the car can reach them.

| Limit (HIGH, whole stage, same method as C2) | Expressway | Streets | Peak |
| --- | --- | --- | --- |
| Triangles, most | 450k | 700k | 600k |
| Draw calls, most | 160 | 230 | 200 |

Longest frame of work while driving 8 ms; building a stage 3.2 s at most, alone on this computer. LOW and ULTRA LOW are looked at in every package, not at the end.

### Packages

| Package | Contents | Owns | Needs |
| --- | --- | --- | --- |
| **M1** City streets | Streets that are no grid (avenues, bends, forks, angled corners, blocks of any shape), districts by place, old-quarter islands, greener with height | `cityBlocks.ts`, `cityGround.ts`, `cityKit.ts`, `cityHouses.ts`, `cityProps.ts`, new `cityStreets.ts` | - |
| **M2** Expressway | Both directions, lanes 2-4, barriers, exits and merges, the three ways across, stunts, hidden ground, Fuji; its own test stage | `expressway.ts`, `cityRoute.ts`, new `cityDeck.ts` (out of `cityMesh.ts`) | - |
| **M3** Tokyo test stage | About 5 km: avenue, small streets, old quarter, ramp, long expressway with a change of direction, back down | Tokyo files | M1, M2 |
| **M4** Hong Kong test stage | About 4 km: tram avenue, market lanes, terraces, climb into green, viewpoint. Trams | Hong Kong files | M1, M2 |
| | **User drives both and the expressway test on dev** | | |
| **M5** Stages from seeds | Routes laid by seed for both cities, expressway share 25-90 % or all; then C4-C7 as below | | the user's drive |

M1 and M2 run side by side, then M3 and M4.

**State 2026-12-26:** M1 and M2 are merged on `megacity/works`, `megacity-check` has no faults on all three test stages, released stages unchanged.
Pictures: `docs/megacity-handover/joined/`. Driven whole at night in rain: expressway at most 129k triangles, 155 calls; quarter 510k and 240 calls
(10 over the limit). Known: a route with streets *and* the new expressway has not been built on M1's planner yet (M3 does it first);
a car can tip over when it clips a jump's side (8 of 96); LOW saves nearly nothing in the streets.

**M3 and M4 merged the same day** (`trial-tokyo` 5.1 km, `trial-peak` 3.6 km). `megacity-check` without faults on all five test stages, the trams keep
752 m of the avenue, released stages unchanged. Whole drives, graphics card waited for: Tokyo at night most 376k triangles, 217 calls, longest frame 3.7 ms;
Hong Kong at night in rain 658k, 241 calls, 15.2 ms; at noon 645k, 218 calls, 13.3 ms. Loading: Tokyo 2.0-2.5 s, Hong Kong 3.1-3.3 s (limit 3.2).

Open after them: Hong Kong is slightly over its limits and LOW saves little there; its high road is dark at night with little city in view until the top;
the avenue's road is dark at night next to Tokyo's; slopes above the road show bare green between trees. Next: the user's drive, then M5.

**Who:** M3 Tokyo stage: the session that built M2. M4 Hong Kong stage: the session that built M1.

## Decisions (user, 2026-12-22)

| Question | Decision |
| --- | --- |
| Split | Two landscapes, one shared kit |
| Traffic | Closed road, living city: taxis, minibuses and trains move on *other* roads, never on yours |
| First test | A small slice of both cities |
| Mood | About two thirds dusk and night with more rain, one third day |
| Style | Close to the inspiration, engaging to drive, no need to recreate exact places |
| Era | 80s-90s streets (big neon signs, older apartment blocks, boxy taxis, small buses) with a modern glass skyline behind |
| Landmarks | Recognizable at once, but our own shapes, colors and names |
| Street width | Strong contrast: main roads about 10-14 m, broken up by market lanes about 4-5 m |
| Hong Kong test stage | Narrow markets under signs and footbridges, then a winding peak climb with views over towers and harbor |

## What is feasible

| Wish | Verdict | How |
| --- | --- | --- |
| Dense streets, shops, signs, side streets | Yes | The plot and street layout of the Japan and factory towns, with new building types |
| Skyscrapers | Yes | Podium with shops in full detail; simple tower above it with a window pattern |
| Scramble crossing, electric town, old temple quarter | Yes | City squares and districts; temple parts exist |
| Lattice tower, convention hall by the water | Yes | Landmarks seen from far off, passed close by at times |
| Harbor, marina, bay | Yes | Quays and sea from Docklands |
| Markets, footbridges, hanging neon signs | Yes | Stalls and footbridges exist; signs over the road are new |
| Road up the peak with views over the city | Yes | Sakura Pass's hairpins, retaining walls and views, with a skyline below |
| Walled-city block | Yes, as a set piece | A huge ragged block to drive past, and one narrow passage through it |
| Elevated expressway | **Yes, but the hardest part** | See below |
| Moving taxis, buses, trains | Yes | On separate decks, side roads and the far carriageway. The distant freight train is the start |
| Stacked junctions (three or more levels) | Scenery only | You drive one level; the others are drawn around you |
| Driving anywhere in an open city | No | The game is built round one rally road |

### The expressway

The ground can hold one height at each point, plus a bridge deck above it. Today's viaducts are
straight, need a valley under them, and keep all other roads away. An expressway needs:

- a long deck that can curve and bank, 8-12 m above level streets, with ramps up and down
- solid walls on both sides, so nobody can fall off
- a wider road: 11-13 m against about 7.5 m today, with the camera, co-driver calls and
  autopilot checked at 180 km/h and more
- streets, lamps and cars drawn below, which the car can never reach

If this fails the C1 test, the fallback is an expressway on a solid embankment or along the
waterfront: just as fast, less spectacular.

## The two landscapes

### Tokyo (working name: Neon Ward)

| District | Character | Driving |
| --- | --- | --- |
| Scramble | Wide crossing, video walls, crowds behind barriers | Sharp turn across an open square |
| Electric town | Tall narrow shops, stacked signs, railway viaduct | Short straights, square corners |
| Old temple quarter | Big gate, lantern street, low houses | Narrow and technical |
| Back lanes | Bars, wires, vending machines | Tightest part, 4-5 m |
| Office towers | Glass, plazas, avenues | Medium-fast, wide corners |
| Expressway | Deck between towers, tunnels, long curves | Flat out |
| Harbor | Big suspension bridge, warehouses | Fast, open |

### Hong Kong (working name: Harbor Heights)

| District | Character | Driving |
| --- | --- | --- |
| Canyon | 30-50 floor slabs, signs over the road | Narrow, high walls, 90-degree corners |
| Market | Stalls, awnings, tubs, footbridges | Slow, things to knock over |
| Walled block | One dark ragged mass, wires, tiny shops | One narrow passage |
| Terraces | Steep streets, stairs, retaining walls with roots | Climbing hairpins |
| Peak road | Forest, stone walls, city lights below | Flowing climb or descent |
| Waterfront | Convention hall, promenade, marina | Fast sweeps |
| Flyover | Decks curling between towers | Fast |

Every stage mixes at least one tight and one fast part, so the rhythm is
**squeeze, release, squeeze**. Peak stages start or end in the city.

Vehicles: boxy city taxis in our own color schemes, small buses, delivery vans, double-deck trams or
buses. Seasons matter less: cherry trees in spring, colored avenues in autumn, light snow in
Tokyo only, heavy summer rain in both.

## What makes it fun

- Wet neon reflections, using the cheap method from the onsen streets.
- Echo between walls, tunnels and under decks.
- Shortcuts are blocked by believable closures (barriers, police cars, tape).
- Big junction signs and arrow boards so 90-degree corners read early.
- Things to knock over at markets and roadworks.
- Later idea: a short drift pad in a multi-level car park.

## Performance

A dense city is the heaviest scene so far. The heaviest onsen view is about 1.3 million triangles.

| | Limit |
| --- | --- |
| Heaviest view, HIGH | 1.3 million triangles |
| Draw calls above today's towns | 40 or less |
| Longest single step while building an endless road | 20 ms |

- **Three levels of detail:** full street level near the road, plain floors above, flat towers behind.
- **Tall fronts hide what is behind them:** back rows are only built where the road can see them.
- **Windows and signs are light patterns, not lights.** No new real-time lights.
- **Moving vehicles** are instanced, at most about 40 in view.
- Phones get fewer signs, no back rows and shorter towers in the distance. Measured from C1, not at the end.

## Rules

1. Everything in `docs/new-biomes-plan.md` section 0 still applies: old seeds, stages and baselines
   never change; new rolls use their own random stream.
2. During testing the two landscapes are marked as **trial**: not in random stages, endless,
   the builder or championships, and not counted in `ERA`. Only the dev version lists them,
   under STAGES as TEST. The release version shows nothing.
3. At release they become era 3. Trial stages may change freely until then, and their times are not kept.
4. New look code goes in new files. One session at a time owns `stage.ts`, `roadgen.ts`,
   `endless.ts` and `main.ts`.
5. Merging and pushing only on the user's word.

## Work packages

| Package | Contents | Model | Needs | Release |
| --- | --- | --- | --- | --- |
| **C0** Foundation | Trial flag, dev-only TEST list, the two landscape entries, wide-road support | Opus | 0.28.0 feature-complete | 0.28 dev |
| **C1** Expressway proof | Curving deck with walls and ramps; plain gray blocks as city. **Go or no-go** | Opus | C0 | 0.28 dev |
| **C2** City kit | Sloping streets first (needed for the peak climb), then podiums, towers, shopfronts, signs, levels of detail | Opus | C0 | 0.28 dev |
| **C3** Two test stages | Tokyo: neon streets, ramp, expressway, back down. Hong Kong: canyon, market, climb to a viewpoint. About 2-2.5 km each | Opus | C1, C2 | 0.28 dev |
| | **User plays both on dev; plan adjusted** | | | |
| **C4** Districts | The remaining districts and landmarks, one city at a time | Opus, Sonnet for props | C3 | 0.29 dev |
| **C5** Life | Moving taxis, buses, trains; crowds; city sound | Sonnet | C3 | 0.29 dev |
| **C6** Full use | Random stages, endless, builder, 6-8 fixed stages, a championship | Opus | C4 | 0.29 dev |
| **C7** Tuning | Phones, target times, camera, final checks | Opus | all | 0.29.0 |

C1 is done, so C2 may change the city and road files. C3 starts from C2.

## Biggest risks

1. **The expressway.** Tested first, with a fallback.
2. **Phone performance.** Measured from the first test stage.
3. **Camera in narrow canyons.** The building-aware camera from alpha8 is the base; footbridges and signs overhead are new.
4. **Repetition.** Square grids can feel alike, so districts change every 400-800 m.
5. **Size.** This is larger than the onsen work. The test stages decide whether both cities ship together or Tokyo first.

## Still open (defaults in brackets)

- Final names of the landscapes (the working names above).
- Both cities in 0.29.0 (the user wants both at once).
- Trail mode in the city (no).
- Left-hand traffic for the moving cars, as in both cities (yes).

## Paused on 2026-12-22

The industrial and harbor landscapes are reworked first (`docs/industry-rework-plan.md`). To pick up afterwards:

1. **Hong Kong nights:** give walls and pavement the colored street light Tokyo got in alpha14 (`streetGlow`, `cityMesh.ts`).
2. **Wet roads:** a patch of colored light near the camera can end in a hard edge.
3. **Minimap moved by the player:** signs dim only behind its default place.
4. **Plain dark areas** remain on some walls beside the Tokyo ramp.
5. **User's drive:** no feedback yet on lane widths (4.5 m), square corners, slope, ramps and highway width. Ask before C3 starts.
6. **Not tested:** phones, medium and low graphics, snow and fog, sign texts by a native reader.
7. Then C3, the two real test stages.

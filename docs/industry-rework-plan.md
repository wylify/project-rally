# Industrial and harbor rework: plan (v2, 2026-12-23)

Rust Yards (`ironworks`) and Docklands (`docks`) get factories that are **generated**, each one different, instead of one
steelworks repeated. v1 (faults, building kit, first steelworks) is done and on dev in 0.28.0-alpha15; it is kept at the
end. Nothing of 0.28 ships before this is done. **Status (2026-12-24): F1, G1, K1, J1 on dev in 0.28.0-alpha17. T1 and V1 on dev in 0.28.0-alpha18. H1, I2, V2 and V3 (smoother ground building in onsen towns) on dev in 0.28.0-alpha19, round 3 in 0.28.0-alpha20; E1 is next.**
Left open by them: a car thrown hard at the dry dock's ramp side can end on its side (2 of about 290), a pillar passes the
camera in reverse at Rust Yards 32676, a few long harbor works have alike routes, endless may still place people at the foot
of a cliff, and the land behind the harbor is mostly bare grass.

## What the user found in alpha15, with causes

Measured over 1002 generated sites, 36 placed ones and 16 stages. Causes marked * are read from the code, not yet
confirmed in the running game.

| # | Finding | Cause | Cure | Package |
| --- | --- | --- | --- | --- |
| 1 | Every factory is the same | One script: gate, yard, hall, turn, ramp, gallery, down, two finals, gate. 7-11 ha, 881-1090 m, always 5-6 m up. 18 combinations of small choices | The generator below | G1 |
| 2 | A painted-in road runs through the works | Sites use the stage's road ribbon | No ribbon inside: one floor per yard or hall, the line shown by wear | G1, K1 |
| 3 | Sites cut into the land | One flat rectangle at the land's mean level. Deepest cut 14 m on a middling site, 80 m at worst; 21 of 36 over 10 m | Terraces, small footprints on slopes, dug land where digging is the point | G1 |
| 4 | Sectors of unequal length | Splits are planned at 25, 50 and 75 %, then moved up to 600 m to a place where the gantry fits. Longest is 2.3 times the shortest on a middling site stage, 3.5 at worst. Other stages: equal | Keep them within 5 % of equal; where the gantry does not fit, a timing line that does (board pair, beam indoors) | F1 |
| 5 | Headlight glare on hall floors | Hall lamplight multiplies the finished picture, headlights included (`lampMaterial`)* | Add lamplight before the headlights, with a limit on the sum | F1 |
| 6 | Light patch in mid-air at the hall's way out | Patches are cast on the end wall without asking whether there is a door in it (`beamsOf`)* | Cut patches at openings; what passes through a door lands on the ground outside or not at all | F1 |
| 7 | Camera jerks on leaving a hall | Roof limit, door lintel, side limits and the "between posts" pull all let go at different places and speeds* | One blend for the way out, measured frame by frame | F1 |
| 8 | Handbrake weak | From 80 km/h on tarmac 47 m, foot brake 13 m; on gravel 57 m against 15 m. Rear wheels only, and the engine keeps pulling. With full lock at 40 km/h it swings 130° but leaves 2 km/h | Three versions in the T menu, below | F1 |

## Decisions (user, 2026-12-23)

| Question | Decision |
| --- | --- |
| Guidance | Buildings, tape and cones, and still some concrete barriers and metal rails. Aim: variety, and a course that feels real |
| Leaving the route | Tape and cones break, **no penalty**; but the layout must not offer many shortcuts |
| Size | Small to huge: a 250 m workshop yard up to a works of 3 km that fills a stage; 1 to 12 buildings to drive through |
| Levels | Any: all on one floor, down into a basement, or 2-3 floors up, as the building's size allows |
| Terrain | Follow the land in terraces, plus dug land: quarries, pits and slag heaps to drive into and over |
| Add | More floor types; loose things to hit; working machines; indoor jumps and drops |
| Remove | Only the fixed steelworks layout. Halls over the road, roadside sheds and housing stay |
| Handbrake | Default: small change, more braking. All three versions selectable in the T menu, then the user picks |
| Next dev version | Inland **and** harbor together |

Still in force from v1: 50-90 % of a stage in sites, differing by seed; condition and pace different per site; few tracks
with a purpose; no moving trains; six new ready-made stages; all four harbor sites.

## The user on alpha17 (2026-12-23), and the next round

Liked: factories much better, variety, finding the way, pace, handbrake (final: Firmer), smooth on a good phone.

| Finding | Package |
| --- | --- |
| Quarries are a bit dull: not big enough, too few layers. They should have the most vertical movement of all | T1 |
| Short tunnel: driving along its side gives a bad camera angle, one wall is hidden by the land, a car got stuck at its mouth | T1 |
| Land round the works is mostly flat (own finding, the user agreed to do terrain first) | T1 |
| Market stalls have floating roofs | V1 |
| Side streets still do not connect well to the road | V1 |
| Some parked cars have missing parts | V1 |
| Phone: rare small dips from 60 to 55-58 frames | V1 |

Order: T1 and V1 side by side, then H1 and I2 side by side, then E1.

T1 and V1 are done (`docs/industry-handover/t1.md`, `v1.md`). Left over: Docklands works often 200-600 m from the sea
(H1); hills round ordinary works look gentle, fewer long works reach 105 km/h (I2); Docklands stages take up to 3.1 s to
lay out, limit 3.2 (both must not add to it); junctions in Japan have a milder form of the old
fault: V2, asked for by the user on 2026-12-23.

## The user on alpha19 (2026-12-25), and round 3

Liked: works look nice, are fun and believable in both landscapes; Japan's side streets; the stutter in stone streets is mostly gone.

| Finding | Cause | Package |
| --- | --- | --- |
| Inside buildings the camera shifts to the side, also where there is room | Anywhere walled it leaves its place behind the car and goes over to the planned line (`gateK` in `camera.ts`), however wide the hall is | C1 |
| Works should be **much longer**: fewer, longer stints in a stage | Sizes start at 300 m, harbor works end at 1300 m, the ferry at 900 m (`scheduleSites` in `sites.ts`) | L2 |
| Ferries: more types. Today's size, and larger ones of several decks with several turns and levels aboard | One ferry, one way through (`worksHarborShip.ts`) | S5 |
| Container canyon on an ordinary street makes no sense | `canyons` in `yards.ts`. Containers belong in a terminal or shipyard only | C1 |
| Grass still comes through some sidewalks | To be found | P1 |

**State (2026-12-25): C1, L2, S5 and P1 are merged on `industry/works`, checked and driven by script (8 stages, no hits, resets
or errors); on dev in 0.28.0-alpha20.** Handovers `l2.md`, `s5.md`, `p1.md`; `scripts/camera-swing.ts` measures the camera. Left over, for E1's
round: cars thrown off the dry dock's ramp get stuck beside the ship (6 in `under-check`, Docklands 32676), three pairs of long
terminals alike in `works-variety` (needs more terminal spaces), two hairline floor faults in `works-look` (ironworks 8919, 16838).
Long frames of `works-drive.js` in Old Town (up to 500 ms, alpha19 the same) come from drawing faster than the graphics card
follows: with a `readPixels` after every frame there is none over 25 ms.

L2, S5 and P1 ran side by side with C1; then merge, check, one dev version on the user's word; E1 after it. E1's six
new stages use the longer works.

## The user on alpha20 (2026-12-25), and round 4

Liked: yards long and interesting enough, indoor camera, look of Docklands, smooth on the phone, also inside buildings.

| Finding | Cause | Package |
| --- | --- | --- |
| Piles of earth and rock are very simple and angular, do not fit the graphics | `heap` (`siteInside.ts`) and `ridge` (`siteKitInland.ts`): a cone of 9-15 flat faces, each shaded on its own | N1 |
| Dark small objects in the air (Docklands) | Pigeons and gulls startled by the car (`era2Life.ts`): from below their unlit side is nearly black, a few pixels with no bird shape | N1 |
| Pale squares round marker posts and headlights by day (in the user's pictures) | The glow of the final picture takes 8 single samples (`bright` in `retro.ts`), which shows as copies of anything small and white | N1 |
| Docklands 674115 had no cargo ship | My mistake: S5's list was made before L2's lengths were merged; the seed is a brick works now. Cargo ships now: Docklands 507, 9609. **Seeds given to the user must come from the merged version** | - |
| Large ferry: hull too blocky and simple from outside; track and look aboard should be more interesting, more arcade and jumps welcome within reason | `worksHarborLiner.ts`, `siteKitHarborLiner.ts` | S6 |
| Light and weather should show better on the car | Body paint has no reflection at all, only mud shows | V4 |

Decided with the user (2026-12-25):

- **Ferry: sensible stunts.** Two or three jumps a ship: off a ramp over parked cars on the open deck, over the open cargo lift, off the ship on to the
  quay from a raised ramp. Wide landings, always a safe line, speeds a rally car survives. No leap over open water, no banked bow.
- **Car paint: satin, glossy when wet.** A soft reflection of sky, horizon and sun when dry, clearer on glass and chrome; rain makes all of it shine, dust
  and mud dull it. Liveries stay readable, retro look stays.
- **Car effects, visual only:** rain and water (drops, streaks, soaked lower body, drying, dripping on indoors); dust in the color of the ground, washed
  off by rain and splashes, mud too; lights passing over the body (street, neon, hall, tunnel, furnace) and shade under roofs and trees. **Not** snow and frost.
- **Six new ready-made stages: mixed, 2.5 to 7 km.** Two short with one big works each, three medium, one long finale with several works.

**N1 is done** (2026-12-25, `src/siteMounds.ts`, `Skin.blanket`, `era2Life.ts`, `bright` in `retro.ts`; pictures `industry-handover/n1-rock-and-piles.jpg`): checks without new faults.

Packages: N1, S6 (harbor session, with the dry dock's stuck cars and the alike terminals), V4 (car look), E1 (now, with the two
hairline floor faults). They run side by side; E1 lays out its harbor stages last, on S6's merged ships.

**More from the user, same day (N2):**

| Finding | State |
| --- | --- |
| Glow round marker posts should not be there | Done with N1 |
| Hitting an electric pole costs too much speed | Done: at most 20 % (was 48 %), half of that at the car's corner (`loss` in `knock.ts`), smaller dent |
| Lamp posts in onsen towns do not fall | Done: `gaslamp` in `looseProps.ts`; no collider any more |
| Entrance columns in mid air | Done: porch posts stand on stones that reach 1.7 m into the ground (`karahafu` in `onsenHouses.ts`, bath house in `nipponHouses.ts`) |
| Snow piles low poly and ugly | Done: `heap` in `nipponStreet.ts`, soft shading (`GB.softW`); banks by the open road lay across the verge, now along it. `n2-snow-banks.jpg` |
| Roads do not join well at some sharp corners | Done (S7): the wedge between a road on a bend and the lane leaving it is paved, creek ends and hairpin noses closed; `corner-check.ts` |
| Handbrake default | The user's own commit 4f73780 (Firmer, 0.35 g, slider) merged in |

V4 (car look), S6 (ships, jumps, terminals), E1 (endless, builder, six stages) and S7 are merged on `industry/works` (2026-12-26).

After the merge:
- Endless: a road boxed in by works may cross its own older line. It now meets it level (`overOlder`, `meetOlder` in `endless.ts`; `endless-cross.ts` counts).
  Other endless roads hash the same as before (7 landscapes, 14 runs).
- Endless stutter in deep works (213 frames over 25 ms on Rust Yards 7919, 16 km): the land ahead was built asking for the road at the car's height.
  `EndlessView.update` now asks at none, as `advance` does: 0 such frames. Docklands 245489, 16 km: 12, the longest 56 ms.
- Driven start to finish on the merge, no hits or resets: docks-ferry, docks-drydock, docks-containers, ironworks-quarry, Docklands 504 and 2516.
- To do for the release: the 0.28.0 notes in `version.ts` do not mention the Japan landscapes, the car's new look or the handbrake.
- Open: Docklands endless seed 26 x 7919 is boxed in so tightly that the road runs over an old terminal's ground (1 in about 40 runs). More tries do not help;
  it needs a look ahead when a works is placed.
- `works-variety`: two pairs of alike terminal starts, left as they are. `jump-check`: seed 24648, 2 tries stuck at 12 km/h.

## The user on alpha22 (2026-12-27), and round 5
Smooth on the phone (60 fps), corners good, car look good. To do:

| # | What | Who |
|---|---|---|
| 1 | Ferry and cargo ship too alike: an own way for each type, several layouts each, **a third ship type** (an old freighter being scrapped: cut-open sides, missing deck plates) | H |
| 2 | **A large jump (15-25 m) on about every third ship**, with a long run-up, a wide landing and a slower way round it; **on a few ships over the water on to the quay** (falling short costs a reset: this lifts the earlier rule) | H |
| 3 | Turns aboard less easy to foresee; obstacles aboard and in the harbor: parked vehicles to weave past, loose cargo that flies, ramps and height changes, wet and oily patches | H |
| 4 | Harbor ground too repetitive: at most 2-3 sharp turns in a row, then a fast quay run, a long bend round a basin, a slalom between cranes or a wide yard; stacks also at an angle or in curves | H |
| 5 | TIME OF DAY and WEATHER have no effect on the six ready-made industrial stages | M |
| 6 | No loading cover (frozen or black) while an endless industrial road is built | M |
| 7 | Drops on the rear window run one way whatever way the car faces | M |
| 8 | Sun patches in halls do not light the car | M |
| 9 | Solid barriers stand in each other or in the way without sense | M |
| 10 | Rock and spoil along quarry ways: angular, sides missing | M |
| 11 | Docklands: grass shows through the sidewalk far off | M |
| 12 | Halls beside the road have no inner walls | M |
| 13 | Windows in halls all alike | M |

**All 13 done and joined on `industry/round5` (2026-12-27)**, not yet on dev. Ships: `docs/industry-handover/s8.md`.
Known and left: harbor outlines much alike more often than before (68 of 900 works, before 32); about 1 % of cars that take a large
jump crooked end on their roof or stuck, and a leap over water at about 60 km/h can fall short: the game sets the car back 75 m before it;
a few inland works under water level (Rust Yards seeds 1323473, 2638027), older than this round.

H: the session that built the ships, branch from `industry/round5`. M: the main session, on `industry/round5`.

## The generator

Works in this order, all from the seed, on its own random stream:

1. **Brief.** Kind of works, size, age and state, number of buildings, how many floors, what it makes. Rolled so that
   neighbors in a stage differ in at least kind, size and shape.
2. **Ground.** Reads the land and cuts the works into terraces of 2-6 m that follow it. Large halls take the flattest
   ground, small ones the slopes. No cut or fill over 6 m, except in quarries and pits, where it is meant.
3. **Buildings.** Placed on those terraces along works streets, courtyards and sidings: different sizes, turned to the
   terrace, joined by bridges, ducts and covered ways.
4. **Route.** A graph of all spaces (yards, lanes, halls, floors, ramps, doors). The route is the walk through it that
   scores best for rhythm, change of space, views and length. So **the placement of the buildings makes the track**.
5. **Closing off.** Ways that are not the route get, in this order: a building's own things (closed doors, stacks,
   vehicles), concrete barriers or metal rails, then tape, cones and boards.
6. **Shortcut test.** Searches the finished works for the fastest way past the markers. Whatever saves more than 2 s is
   closed by something solid.
7. **Test drive.** A script driver laps it. Stuck, dull (over 5 s of nothing) or unfair (blind and tight, no call): next try.

**Spaces to combine** (first set, about 30): courtyard, slide yard, slalom between stacks, alley, archway, loading dock
drop, long hall, columned hall, two halls through a broken wall, gallery, mezzanine, spiral ramp, roof deck, basement
passage, tunnel under the works, silo ring, conveyor bridge, crane bay, underpass, rail shed, car park deck, weighbridge
lane, slag heap crest, quarry bench road, pit bottom, settling basin edge, greenhouse or cooling hall, storage racks,
paint line, collapsed bay.

**Levels:** most works stay on one or two. A basement needs a hall of at least 40 m, 2-3 floors up at least 70 m or a
spiral. Jumps over gaps and drops to the floor below always have a flat, clear landing, and can be missed without harm.

**Building types, inland:** steelworks, foundry, brick works, scrap hall, power station, cement works, glass or textile mill,
sawmill, modern plant, warehouse, freight yard, quarry with crusher, ruin. **Harbor:** container terminal, dry dock and
shipyard, brick warehouses, ferry or cargo ship, fish hall, grain silos, boat sheds.

## Floors, markers, loose things, machines

- **Floors:** slab concrete, polished concrete, broken concrete, gravel, cinders, dirt, sand, coal dust, steel plate,
  grating, cobbles; with oil, water, or dust on them. Each has its look, grip, sound and dust. A change always shows, never in mid-corner.
  Indoors stays dry in rain, apart from wet tracks at the doors and leaks in ruins.
- **The line:** tire marks, dust swept aside, worn paint. Faint.
- **Markers:** tape on posts or cones, cones, plastic and concrete barriers, metal rail, tire walls, arrow boards. No hay.
  No works uses all of them; each has two or three of its own.
- **Loose things:** pallets, barrels, boxes, plastic barriers, thin partitions. Cost a little speed, never block the way.
- **Machines:** cranes, conveyors, sparks, steam, molten metal. Move beside and above the route, never across it.

## Handbrake versions (T menu, folder Handbrake)

| Version | 80-0 km/h on tarmac | Engine | Swing |
| --- | --- | --- | --- |
| Today | 47 m | keeps pulling | at once |
| **Firmer** (default until the user picks) | about 35-38 m | keeps pulling | as today |
| **Rally** | about 25-30 m | cut off while pulled | builds with how long it is held; a short pull through a hairpin keeps more speed |
| **Arcade** | about 16-20 m | keeps pulling | at once, stronger |

All cars and landscapes; Trail mode stays as it is. Runs with a version other than the default are not saved as records.
Records and ghosts driven so far stay.

## What is easy to forget

- **Progress and splits** when the driver leaves the route and rejoins further on: no missed split, no false "wrong way",
  no false finish. The same on floors above each other.
- **Minimap** with several floors: show the driver's own floor.
- **Reset** puts the car on the right floor, never into a basement wall.
- **Calls** for floors, drops, doors and floor changes, spoken early enough at speed.
- **Dark basements:** work lamps; the way out always visible or called.
- **Sound indoors:** echo by size of room.
- **Loading and phones:** huge works are built in parts ahead of the car.
- **Proof of variety:** a script lays out 200 works and compares them. Two in one stage share at most a third of their
  spaces; no layout comes up twice.
- **Breathers:** open land, hills and water between works, so that the dense parts stay special.

## Packages

| Package | Contents | Model | Needs |
| --- | --- | --- | --- |
| **F1** Fixes | Findings 4-8: sectors, glare, floating light, camera, three handbrakes | Opus | - |
| **G1** Generator | Brief, ground, buildings, route, closing off, shortcut test; progress, reset, minimap and calls on several floors; endless uses it too | Opus | F1 |
| **K1** Kit | Several floors, basements, spirals, terraces, floor types, markers, loose things, machines, new building types | Opus | F1 |
| **Look** | A sheet with a dozen generated works from above and from the car, for the user to comment on before the rest | - | G1, K1 |
| **I2** Inland | All inland types, quarries and pits, tuning for fun | Opus | Look |
| **H1** Harbor | Terminal, dry dock, warehouses, ship, the smaller types | Opus | Look |
| **E1** Everywhere | Random stages, endless, builder; six new ready-made stages, championship, menu scenes, target times | Opus | I2, H1 |
| | **One dev version with all of it, for the user's drive** | | |

G1 and K1 run side by side and meet in `src/siteTypes.ts`; so do I2 and H1. The rules at the end of v1 still hold.
Rust Yards and Docklands get new roads once more; all other landscapes keep theirs exactly.

---

# v1 (2026-12-22): done, on dev in 0.28.0-alpha15, apart from the sites of S2-S4, which v2 replaces

Rust Yards (`ironworks`) and Docklands (`docks`) get sites you drive *through*, better buildings, and fixes for the
faults the user found in 0.28.0-alpha14. Nothing of 0.28 ships before this is done. The megacity is paused
(`docs/megacity-plan.md`).

## Decisions (user, 2026-12-22)

| Question | Decision |
| --- | --- |
| Route mix | 50-90 % of a stage runs through sites, not a hard rule; it should differ from seed to seed |
| Elevation | Two real levels: ramps up 4-6 m to an upper floor, gallery or loading deck with a view into the hall, and back down. Also sunken lanes and small jumps off docks |
| Condition | Different per site: overgrown ruin, old brick factory, working steel or scrap hall, clean modern plant with trees |
| Tracks | Few, with a purpose: rails sunk into yard paving and leading into a hall, one freight yard with parked wagons and buffers, crane rails on the quay. Flat, connected at both ends, visible from afar. At most one road crossing per stage |
| Moving trains | Removed |
| Ready-made stages | All six get completely new roads. Names may be reused, but need not be |
| Pace | Different per site: tight in brick works and scrap halls, wide and sliding in yards and on quays, fast in container lanes and long halls |
| Harbor sites | All four: container terminal, dry dock and shipyard, old brick warehouses, ferry or cargo ship |
| Order | First alpha: faults fixed, better buildings and **one** finished factory site. The rest after the user's drive |

## The user's list, with causes

Causes marked * were found by reading the code and are not yet confirmed in the running game.

| # | Fault | Cause and fix | Package |
| --- | --- | --- | --- |
| 1 | Whole stage on roads | Yards are only dressing beside a road. Sites become part of the route | R1, S1 |
| 2 | Hall roofs float | Each half bay is rolled on its own: some are left out as holes, and skylights may show from one side only* (`hall()` in `industryMesh.ts`). Whole roofs resting on the walls; holes only as torn patches with structure left | L1 |
| 3 | Light beams look flat | One or two flat quads per hole (`fx.shafts`). Soft volumes that fade at the edges and toward the floor, with dust and a light patch on the ground, following the sun's direction | L1 |
| 4 | Bland, simple buildings | `shed`, `steelHall` and `terrace` are boxes with panes. A new building kit | L1 |
| 5 | Straw bales in rails | Bales and rails are placed separately. In industrial landscapes corners get tire stacks, concrete blocks or barrels instead, never on a rail | R1 |
| 6 | Tracks: nowhere, crossing, popping in, up hills | `railCrossing` lays 60-90 m of track over whatever ground there is, and draws it with one stretch only. Replace it by planned tracks as decided above | R1 (plan), L1 (look) |
| 7a | Chimney pots float | `terrace()`: the stack is centered, so its top is `rise * 0.25` below the pots | L1 |
| 7b | Big chimneys and towers on or near the road, drive-through | `skyline()`: the second tower and second chimney are never checked against the road, and `distanceToRoad` knows only the ground near the road*. Test the real distance to every part of the route; solid if within reach | L1 |
| 8 | Wagons and tracks in random spots | `industrialExtras` puts sidings on single plots. Only in the freight yard, on its tracks | R1 |
| 9 | Floating boards | `shed()`: side-wall windows are drawn with `pane(..., w / 2, sx)`, which puts them in front of and behind the building instead of on its sides | L1 |
| 10 | Tarmac everywhere, village on gravel | Surfaces change at fixed shares of the stage, blind to what is there. Surface follows place: villages and roads tarmac, old quarters cobbles, yards concrete slabs, ruins broken concrete and gravel, scrapyards dirt | R1 |
| 11 | Moving trains, also over the road | `era2Life.ts`. Remove for these landscapes | R1 |
| 12 | Cooling towers widen at the top | `coolingTower()`: the profile narrows, then widens to 0.87 of the foot. Real shape: narrowest at about three quarters of the height, lip only slightly wider, with legs, rim and vertical ribs | L1 |
| 13 | River above the sea close to the shore | Rivers keep the road bridge's level. In Docklands use sea-level basins and canals, or none | R1 |

## Sites

A site is a piece of authored route plus buildings that belong to it, not a building wrapped around a straight road:
in through a gate, through yards and buildings, out through another gate. Variants, mirroring, sizes and order come from
the seed, so stages differ. Two sites of a kind never follow each other.

| Site | Drive | Look |
| --- | --- | --- |
| Steelworks | Long hall, ramp to an upper gallery, down into the yard | Working: glow, steam, cranes, pipe bridges |
| Brick works | Tight: courtyards, archways, square corners | Old brick with arched windows, stepped gables, steel lattice posts, timber doors |
| Scrap hall | Tight between scrap heaps, in and out of a hall | Grab crane, slag tubs, hanging lamps, dusty roof light |
| Ruin | Broken floors, puddles, a collapsed wall as the way out | Ivy, birches, yellow pipe bridge, striped posts |
| Modern plant | Wide and flowing, loading docks, underpass | White halls, ribbon windows, trees, car park |
| Freight yard | Wide gravel and rails in paving, wagons as walls | Buffers, signal box, water tower |
| Container terminal | Fast lanes and square turns between stacks | Gantry cranes, a ship alongside |
| Dry dock | Ramp down past a hull on blocks, up the other side | Shipyard cranes, scaffolding, sparks |
| Brick quay | Cobbled lanes, through a warehouse, onto the waterfront | Hoists, bollards, boats |
| Ship | Up a ramp onto the car deck and off again | Moored ferry, open bow and stern doors |

## Rules

1. Rust Yards and Docklands may change freely: seeds, stages and endless there have only been on the dev channel.
   **Everything else stays byte-identical**, Japan and shared town code included. New rolls on their own streams.
2. The road must always be readable: arrow boards at blind square corners, gates marked, lit doorways, no dead ends that
   look like the way.
3. Everything within reach is solid or can be knocked over. Nothing stands on the road, nothing floats, no item stands in another.
4. The camera stays inside halls and under decks without jumping.
5. Heaviest view at most 1.3 million triangles and today's draw calls plus 40; 60 fps on the user's Mac.
6. Surface and grip change at a visible joint, not in the middle of a corner.
7. Merging and pushing only on the user's word.

## Packages

| Package | Contents | Owns | Model | Needs |
| --- | --- | --- | --- | --- |
| **R1** Road and sites | Faults 1, 5, 6, 8, 10, 11, 13; the site framework; two drivable levels anywhere in a stage; one steelworks site in gray boxes; proof in a random stage | `stage.ts`, `roadgen.ts`, `endless.ts`, `yards.ts`, `districts.ts`, `era2Life.ts`, `tracks.ts`, `main.ts`, `expressway.ts`, new `sites.ts` | Opus | - |
| **L1** Building kit | Faults 2, 3, 4, 7, 9, 12; `siteKit.ts` draws `SiteBuilding` (`src/siteTypes.ts`) inside and out | `industry*.ts`, new `siteKit*.ts` | Opus | - |
| **S1** First finished site | Join R1 and L1: the steelworks finished, one new ready-made stage | all | Opus | R1, L1 |
| | **User drives it on dev; plan adjusted** | | | |
| **S2** Inland sites | Brick works, scrap hall, ruin, modern plant, freight yard | sites, kit | Opus | S1 |
| **S3** Harbor sites | Terminal, dry dock, brick quay, ship | sites, kit | Opus | S1 |
| **S4** Everywhere | Random stages, endless, builder; six new ready-made stages, championship, menu scenes, target times | road files, `tracks.ts` | Opus | S2, S3 |

R1 and L1 run side by side and meet only in `src/siteTypes.ts`. Either may add optional fields to it, noted in its handover.
S2 and S3 can also run side by side. Endless keeps the old yards until S4.

## Round 6 (after the user drove alpha23, 2026-12-27)

- Piles stop a car only where they stand bumper-high (`stopsAt`, `ridgeStops` in siteMounds.ts); long ridges used to be solid boxes, corners and ends included.
- Loose plastic barriers give way to walls, a wall's end that sticks out through them is trimmed, and every line keeps clear of what stands there (`BESIDE`, `GAP`, `PAST` in worksTidy.ts).
- Quarry machines are set on the finished ground, or left out where it is not level (`settleGoods` in sites.ts).
- Rails lie in a layer of their own (`addFlat` in siteKit.ts): paving is drawn as if nearer than it is and covered them from afar.
- Fields in alpine winter are snow. Released stages change in color there, not in shape.
- Parked cars are the towns' models (siteCars.ts); lorries' wheels stand clear of the body.
- The old freighter comes in three stages of being scrapped, told by `seed % 3`: begun, half gone (frames, bow cut open, low house), little more than frames. Stage 0: Docklands 78, 151; 1: 56; 2: 60, 77.

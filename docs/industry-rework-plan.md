# Industrial and harbor rework: plan (v1, 2026-12-22)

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

# Era 2 biomes — plan (v2: draft, not started)

Two new landscape families for rally (and later trail): **industrial** (derelict factory yards,
harbour, warehouses) and **Japan in sakura season** (cherry blossom, mountain passes for
drifting, dense towns, Mount Fuji on the horizon).

**The goal (v2):** these worlds are **full**. Buildings and structures stand close together and
are **joined to each other** (gantries, pipe bridges, wires, walkways, walls, rails), and they
**use the elevation** where it makes sense (terraced yards, towns stepping up a hill, roads over and
under each other's structures). Stages vary in rhythm: some are **short and full almost
throughout**, others have **very full cores with calm stretches** through nature and outskirts
between them. See §1A.

Each family ships as **two biomes** that share one set-piece module, like the cloud lands
(`cloudforest` / `skyridge` / `cloudline` share `highland.ts`). Two flavours per family give
variety without doubling the art work, and give endless runs a natural border to cross.

| id | Name | Family | Identity |
| --- | --- | --- | --- |
| `ironworks` | **Rust Yards** | industrial | Inland: steelworks, rail yards, warehouses, slag heaps, workers' estates. Mixed concrete / tarmac / gravel, mostly flat, lots of square corners, roads through halls. |
| `docks` | **Docklands** | industrial | On the sea (`shore`): quays, container stacks, gantry cranes, ships, fuel depots, fish halls. Flattest of all, long straights broken by drift corners. |
| `touge` | **Sakura Pass** | Japan | Tarmac mountain pass: stacked hairpins, guard rails, concrete gutters, blossom tunnels, Fuji views from the top. The drift biome. |
| `sakura` | **Sakura Valley** | Japan | Lowland and foothills: rice paddies, towns bigger than any village today, shrines, rail crossings, lakes that mirror Fuji. Gravel and tarmac. |

All four: `era: 2`, `weight: 1`, appended to the end of `BIOMES`.

---

## 0. Ground rules (every session reads this)

These are the same rules that kept 0.26 and 0.27 safe:

1. **Old seeds never change.** Append to `BIOMES` with `era: 2`. Never edit older biomes'
   `neighbours`. Every new road rule (section kind, hall span, drift pad, crossing...) is only
   rolled when the biome opts in through a new field. **An old biome must not draw one extra
   random number**: put new rolls on their own RNG stream (`mulberry32(seed ^ SALT)`), never on
   the shared `rng` in `stage.ts` / `roadgen.ts`.
2. **Checks before every merge:**
   - `deno run -A --unstable-sloppy-imports scripts/fingerprint.ts 300` → same as `docs/baselines/`
     (endless rows rotate `BIOMES[k % BIOMES.length]`: compare rows past the old count with the old modulus)
   - `scripts/era-check.ts` → `bad: 0 moved: 0`
   - `scripts/trail-fingerprint.ts` → byte-identical to `docs/baselines/trail-fingerprint.txt`
   - `tire-bench`, `crash-bench` → unchanged; `npm run typecheck`, `npm run build` pass
3. **New look code lives in new files**: `src/industry.ts` + `src/industryMesh.ts`,
   `src/nippon.ts` + `src/nipponMesh.ts`, `src/petals.ts`. Shared files get small, optional hooks.
4. **One owner at a time** for `stage.ts`, `roadgen.ts`, `endless.ts` and `main.ts` (the road lane, see §5).
5. **Performance is part of done**: each set-piece module has a draw-call and triangle budget
   (§4) and is measured in the browser on the busiest stage of its biome.
6. Game text in US English.

---

## 1A. Fullness: pace, fabric, connections and elevation (both families)

Today a stage has at most one village of 260 m and scattered farms. These biomes need a
different model: a **density curve** along the road, a **fabric** of plots that fills it, a
**web of connectors** that ties the plots together, and **levels** cut into the land.

### 1A.1 Pace: how full each part of a stage is

Every stage (and every few km of an endless run) has a **density curve** from 0 (open nature) to
1 (packed core), sampled every metre of road. The seed picks a **pace shape** from the biome's
weighted list, then the curve is jittered so no two stages match:

| Pace shape | Length | Curve | Feels like |
| --- | --- | --- | --- |
| **Compact** | short (2–5 km) | high almost throughout, a few short breathers | a sprint through one big works or one town; drift-heavy |
| **Core and outskirts** | medium | one long core (1–2.5 km) in the middle, thinning out through a fringe to nature at both ends | arriving at, crossing and leaving a city or harbour |
| **String of pearls** | medium–long | 3–4 dense clusters with calm nature or farmland between | hamlet to works to hamlet; the classic rally rhythm |
| **Crescendo** | medium–long | nature at the start, growing denser to finish in the heart | ends on the quay, in the town square, at the shrine gate |
| **Long outskirts** | long | mostly fringe and nature, two short dense bursts | a breather stage with a couple of highlights |

- **Seeded stages** get their length from the pace shape (compact ones are shorter).
- **Fixed stages** (WP6) pick shape and length by hand, so the menu has both short full stages and long mixed ones.
- **Endless runs** walk a slow random curve with the same shapes as building blocks, never more than ~4 km dense in a row.

The curve drives three things at once, so road and world always agree:

1. **Road**: high density → `yard` / `machi` / `technical` sections, square corners at junctions,
   narrower road between buildings; low density → `calm` / `flowing`. The rated twist and hill
   levels still bound everything.
2. **Districts** (§1.2, §2.2) sit on the peaks of the curve; the **fringe** sits on the slopes.
3. **Fabric** (below): how many rows of plots, how tall, how tight.

### 1A.2 The fringe: outskirts that make the transition believable

A town never stops at a line. Between nature (0) and the core (1) the curve passes through a fringe:

| Density | Industrial | Japan |
| --- | --- | --- |
| 0.0–0.2 | birch scrub, pylons crossing the land, a fenced-off pond, an abandoned rail spur | cedar and bamboo, a lone shrine, a field with a scarecrow |
| 0.2–0.45 | allotments, sheds, fly-tipped junk, a substation, billboards, a lorry park | farmhouses with greenhouses, persimmon trees, a hillside cemetery, a vending machine at a bus stop |
| 0.45–0.7 | small workshops, a gas station, workers' houses, fenced compounds | houses getting closer, a school with a sports ground, a small shrine, paddies in between |
| 0.7–1.0 | the district proper (halls, yards, quays) | the town proper (shops, arcades, station, temple) |

### 1A.3 Fabric: plots laid out from the road

A new module `src/fabric.ts` (pure data, like `asian.ts`) turns the density curve into **plots**:

- **Rows**: the front row stands tight to the road; at higher density a 2nd and 3rd row stand
  behind, facing alleys and yards, so the town has depth and a skyline, not a single wall.
- **Plots, not single buildings**: a plot is a footprint plus a level (§1A.5) and a *kind*:
  building, compound (a fenced lot with 2–5 buildings around a yard), open yard, car park,
  garden, field, empty lot (weeds, rubble). Empty and open plots matter: they make the gaps
  that let you see deeper into the town.
- **Height grows toward the core**: one storey at the fringe, three to five in the core, plus
  the tall things (chimneys, cranes, pagoda, castle) as landmarks placed at the peaks.
- **Junctions**: where the road turns square in a dense part, the corner plots get corner
  buildings and a side street continues straight on (visible, walled or blocked off at
  50–100 m), so the corner looks like a junction, not a bend.
- **Infill**: walls, fences, gates, parked cars and vans, lamp posts, signs, bins, bikes,
  pallets, vending machines. Cheap, instanced, and the main source of "fullness" near the car.
- **Deterministic**: own RNG stream per tile; plots are decided from the road, never the reverse,
  except where the road plan asked for it (halls, junctions, drift pads).

### 1A.4 Connections: structures joined to each other

Connectors are made **between pairs of plots** (a small graph: nearest neighbours along the road
and across it), so every connector joins two real things and nothing floats. Some cross over the
road at height (clearance checked against the road height + 5.5 m) and become natural "gates"
the driver remembers.

| Industrial | Japan |
| --- | --- |
| conveyor gantries between halls, across the road | power poles and a web of wires between every house, along and across the road |
| pipe racks running beside the road and leaping across it | covered shopping arcade (shotengai) that the road runs under |
| enclosed footbridges between two buildings | pedestrian overpasses (steel stairs both sides) |
| rail spurs from the main line into halls, the road crossing them | a local railway the road follows, crosses and passes under; a station with a platform |
| overhead crane rails along a yard | temple and shrine walls joining gate to gate; stone steps from the road up to the shrine |
| power lines from a substation to the works | irrigation channels and dykes joining paddy to paddy |
| loading docks forming one long platform along several sheds | stone retaining walls running from house to house up the slope |
| **Docks:** crane rails along the quay, ship gangways, belt conveyors to silos, a bascule bridge over the dock basin | expressway or shinkansen viaduct crossing the valley over the town |

### 1A.5 Levels: using the elevation where it makes sense

- **Plots sit on level platforms.** Each plot gets a flat pad at its own height (the land is
  shaped to it, as the hilltop town's top is today). A drop over ~1.5 m between pad and land or
  between neighbours gets a **retaining wall** (concrete in industry, dry stone in Japan); a big
  drop gets **steps or a ramp** between the two levels.
- **On a slope the fabric terraces** instead of giving up: rows step up the hill behind the road
  (houses above the road on one side, roofs below it on the other: you look down into yards and
  streets as you drive past).
- **The road uses the levels too**:
  - *Industrial*: a ramp up onto an upper yard and down again (a crest or a jump); a road on a
    raised embankment or overpass across the rail yard; a dip under pipe bridges and conveyors;
    down into a sunken loading area; over spoil tips and slag heaps at the fringe; docks:
    up onto the quay, over a bascule bridge, down a slipway road.
  - *Japan*: a steep street climbing through a hillside town; the road on a ledge above the
    roofs; hairpins that look back down on the town you just drove through (the payoff of
    a dense core below a pass); bridges over gorges; terraced paddies following the contours.
- **When it makes sense**: dense cores prefer gentler land (the planner flattens the road
  profile a little under high density, as villages do today), except in biomes that want
  hillside towns (`sakura` sometimes, `touge` at its pass-foot villages). Steep land at low
  density stays nature; steep land at high density terraces.
- **Views across**: hairpins, loops round a dock basin and roads along a slope are favoured near
  dense parts, so the player sees a district from more than one side.

---

## 1. Industrial: Rust Yards and Docklands

### 1.1 What makes it fun to drive

| Idea | How it works | Reuses |
| --- | --- | --- |
| **Through the halls** | A straight of 40–110 m runs *inside* a disused factory hall: open doors at both ends, light shafts through a broken roof, machinery and pillars along the walls, often a square corner right at the exit. | Tunnel spans (`tunnels`, roof height, wall colliders, `evenTunnel`). A new span kind `hall` draws a building shell instead of a hill and cutting. |
| **Drift pads** | At some square corners and hairpins the road widens into a concrete apron (yard, loading area, roundabout around a water tower). The line is open: tight and slow, or wide and sideways. Cones mark the inside. | Per-sample half width `hw`; knock-downs (`knock.ts`) for cones. |
| **Yard sections** | A new section kind `yard`: square corners, 180° turns around buildings, short straights between warehouses, the odd chicane through a gate. Like `village`, but longer and with more turns. | `STYLES` in `roadgen.ts` (new kind, only for opted-in biomes). |
| **Loading ramps** | Jumps dressed as concrete loading ramps, rail embankments and weighbridges. | `PlannedEvent` `jump` / `crest` + new dressing. |
| **Container canyon** (docks) | A straight between stacked containers 2–4 high: narrow, walled in, fast. | Rails/walls as colliders, like `barrier: 'wall'`. |
| **Quay sprint** (docks) | A long flat-out run along the water's edge, bollards on one side, a square corner at the end. | `shore`, new moment kind. |
| **Rail crossings** | Bumpy crossings at an angle, sometimes several tracks in a row. Track rails as a bump field and a surface strip. | `bumpiness`, ford-like note `rails`. |
| **Surface changes** | Cracked concrete, patched tarmac, cinder gravel, cobbles in the old quarter. Oil and diesel spills as slippery patches. Puddles after rain. | `SurfaceChange`, new `RoadKind` `concrete`; the icy-patch mechanism (`ice`) as `spill`; puddles. |
| **Hazards that look the part** | Barrels, pallets, tyre stacks, traffic cones, shopping trolleys: knock-down props on the inside of corners. Jersey barriers and armco at the edge. | `knock.ts`, `addRail`. |

New signature moments (`MomentKind`, only for these biomes): `hallRun`, `driftBox`,
`containerCanyon`, `quaySprint`. New calls: "into hall", "over rails", "through gate",
"square left at exit".

### 1.2 Districts: why every stage looks different

Districts sit on the peaks of the density curve (§1A.1): a compact stage may be one big
district, a long one 3–4 with fringe and nature between. Each district is a theme for
scenery *and* a bias for the road plan:

| District | Road bias | Scenery |
| --- | --- | --- |
| Steelworks | halls, square corners | blast furnace, chimneys (smoke), conveyor gantries over the road, slag heaps, pipe racks |
| Rail yard | long straights, crossings | wagons on sidings, signal gantries, turntable, a moving freight train in the distance |
| Warehouses | yard, drift pads, ramps | long sheds with loading bays, forklifts, pallets, roller doors (some open: halls) |
| Tank farm / refinery | flowing curves around tanks | round tanks, flare stack, pipe bridges over the road |
| Scrapyard | tight technical | car wrecks, crushed cubes, a magnet crane |
| Gas station | chicane across the forecourt | canopy, pumps, a lit sign, a car wash |
| Workers' estate | village street | terraced brick houses, corner shop, washing lines (the `brick` house style) |
| **Docks only:** quay, container yard, fish market, dry dock, lighthouse | quay sprint, canyon | ships at the quay, gantry and harbour cranes, bollards, stacked crates, gulls |

Districts give the road a reason for its shape (the road turns because a building is there),
which is what "procedural but makes sense" needs: **lay out buildings from the road**, aligned
to the local road heading, in a strip on each side (as villages do today). Never place the
road around a pre-made yard.

### 1.3 Atmosphere

- Distant skyline (vista): chimneys, cooling towers, cranes, pylons. Steam and smoke columns that drift with the wind.
- Night is the showcase: orange sodium lamps, flickering tubes in the halls, a lit gas-station sign, sparks from a still-running machine.
- Rust, faded paint, graffiti panels, broken windows, weeds and birch saplings pushing through the concrete.
- Life: gulls and pigeons that lift off as you pass, a stray dog, a crane that slowly swings, a train that crosses in the distance.
- Sound: hollow echo inside halls (reverb on), clank over rails, the boom of a hit barrel.
- Weather: more overcast and drizzle (`climate`), puddles common.

### 1.4 Biome values (starting point)

- `houseStyle: 'brick'` (new style: brick terraces, sheds, sawtooth roofs).
- `barrier: 'mixed'` (armco, jersey barriers, chain-link fences).
- Species: birch, shrub, a few poplars; low `forest`; low `hilliness`, `hills.min` low (flat is fine here, unlike the cloud lands).
- `mixed` (surface changes) high: about 0.45.
- Docks: `shore: { cliffs: 0 }`, `isles` low.

---

## 2. Japan: Sakura Pass and Sakura Valley

The existing `asia` biome (Bamboo Hills) already has the `asian` house style, temples, pagodas and
markets (`asian.ts`, `asianMesh.ts`). Japan reuses that code and adds a distinct look: pink blossom,
tarmac passes, dense towns, Fuji.

### 2.1 What makes it fun to drive

| Idea | How it works | Reuses |
| --- | --- | --- |
| **Touge ladders** (pass) | Stacks of 3–6 hairpins up a slope, linked by short straights: the drift road. Tarmac, armco on the drop side. | Rated hairpins (`hp`, `hpo`, `hpt`), `zHairpins`, shelf roads. A new moment `ladder`. |
| **Concrete gutters** | Deep U-shaped gutters along the inside of mountain corners: cut too much and a wheel drops in. A real hazard and a real look. | Verge surface + bump field + a drape strip. |
| **Blossom tunnels** | Stretches lined both sides with sakura that meet overhead; petals fall in the headlights. | Tree placement (`species`), `petals.ts`. |
| **Torii tunnels** | A short run under a row of red torii gates (shrine approach). | Span system like halls, with the gates as the dressing. |
| **Rock sheds** | Concrete galleries on the cliff side of a pass: a roof with open columns facing the view. | Tunnel spans with an open side. |
| **Machi towns** (valley) | Longer, denser towns than villages: 400–700 m, two- and three-storey buildings tight to the road, side streets, square corners at junctions. | `village` section, `buildTown`; new `town.size` and `town.density` fields. |
| **Rail level crossings** | Barrier arms, lights, sometimes a local two-car train passing (cosmetic, with timing so it never blocks). | Rail crossing from industrial (shared code). |
| **Paddy dykes** | Fast narrow roads raised between flooded rice paddies that mirror the sky. | Fields + water; `narrows` note. |
| **Petals on the road** | Spring: pink petal drifts at the edges, a little less grip where they lie thick. | The `leaves` field (season leaves on the road), tinted pink. |

New moments: `ladder`, `blossomTunnel`, `toriiRun`, `machiStreet`.

### 2.2 Districts

As in industry, districts sit on the peaks of the density curve (§1A.1), with the fringe
(§1A.2) between them and nature.

| District | Road bias | Scenery |
| --- | --- | --- |
| Cedar forest | technical | tall straight sugi, moss, stone steps up to a shrine |
| Sakura avenue | flowing | blossom both sides, lanterns, picnic mats and people under the trees (hanami) |
| Rice terraces | narrow, fast | flooded terraces, farmhouses, scarecrows, a small shrine |
| Machi town | machi street | dense houses and shops, vending machines (lit at night), power poles with tangled wires, a konbini, a red-white radio mast |
| Shrine approach | torii run | torii row, stone lanterns, a five-storey pagoda (`pagoda`), komainu statues |
| Lake | flowing along the shore | Fuji reflected in still water, a boathouse, swan boats |
| Pass top | ladders, shelf | rock sheds, convex corner mirrors, chevron signs, a view of Fuji across the valley |
| Onsen village | village | steam from the river, wooden inns, red bridge |
| Castle town | machi | a castle on its hill (the `hilltop` slot, drawn as a Japanese castle) |
| Far features | — | a shinkansen viaduct crossing the valley, a dam, tea fields on round hills |

### 2.3 Mount Fuji

One big landmark for the whole stage: a snow-capped cone at a **fixed far bearing**, always far
behind the fog-limited terrain (in the vista layer, `vistaMesh.ts`), sized so it stays the same
in view while you drive. The road planner does not need to know about it. The seed picks the
bearing, so some stages point at Fuji on the long straights. Sky and fog are tuned so it stands
out at dawn and dusk. In endless runs it moves with the run (always on the horizon) but turns
with the road, so it slowly swings around the car.

### 2.4 Falling petals (`petals.ts`)

- Instanced quads (one draw call), spawned only within ~60 m of the camera and only under
  blossom trees (sample the tree list near the car), drifting down slowly with wind and a flutter.
- The car's wake lifts petals off the road (reuse the dust kick-up hook).
- Budget: at most ~1500 petals on desktop, ~500 on phones; off in the low-quality setting.
- Shares code with `precip.ts` where it can (same wind, same culling).

### 2.5 Seasons

"Sakura season" is spring. Two options (**decision for the user**, see §6):

- **A. Lock both Japan biomes to spring** for blossoms every time (simplest, strongest identity).
- **B. Spring = sakura; autumn = red maples (momiji); summer = green; winter = light snow.**
  More variety from the same art; spring could get double weight.

### 2.6 Biome values (starting point)

- New house style `japan` (tiled roofs with up-turned ends, timber and plaster, shop fronts,
  noren curtains, lit vending machines); extends `asianMesh.ts`.
- New tree species `sakura` (round pink crown, dark trunk) and `sugi` (tall narrow cedar);
  maple as a leafy variant. Built alongside `jungleTree.ts`.
- `touge`: tarmac road, `barrier: 'armco'`, high `hills`, `shelf` ~0.5, `climbs` high, hairpins weighted up.
- `sakura`: gravel / tarmac mix, `farms` high (paddies), `hilltop` for castles, water common.
- Neighbours: `touge` ↔ `sakura`, `asia`, `alpine`; `sakura` ↔ `touge`, `asia`, `farmland`.
  Industrial: `ironworks` ↔ `docks`, `farmland`, `moor`; `docks` ↔ `ironworks`, `coast`.

---

## 3. Shared engine work (one foundation for both families)

All of this is **opt-in per biome** and default-off:

1. **Biome fields**: `districts` (list + weights), `sections` (extra section kinds and their weight),
   `spans` (hall / torii / shed rates), `pads` (drift-pad rate), `crossings`, `town` (size, density),
   `vista` (`'fuji'` / `'industry'`), `blossom`, new `HouseStyle`s `brick` and `japan`, new `species`.
2. **Covered spans**: halls, torii rows and rock sheds as a list of their own (`spans`, `CoveredSpan`),
   next to `tunnels`, which stay untouched (decided in WP0: tunnels raise hills, spans don't).
3. **Section kinds** `yard` and `machi` in `roadgen.ts` STYLES, rolled on a new RNG stream.
4. **Drift pads**: widen `hw` around a corner, flat ground, apron mesh, cone placement.
5. **Surface**: `RoadKind` `concrete` (and `cobbles` if cheap); `spill` patches through the `ice` mechanism.
6. **Rail crossing**: shared mesh + bump field + note; used by both families.
7. **District planner**: splits a stage (or an endless tile run) into districts with a stable seed,
   and tells the road planner which section kinds each district wants.
8. **Endless**: districts and spans must stream (decide per 160 m tile, ahead of the car), like `highland.ts`.
9. **Pace**: `pace` field (weighted pace shapes, §1A.1), the density curve, and its link to
   section kinds and seeded stage length.
10. **Fabric** (`src/fabric.ts`): plots, rows, kinds, heights, junction side streets, infill
    slots. Pure data, consumed by the set-piece modules, which only decide *what* stands on a plot.
11. **Connector graph**: pairs of plots → connector kind, with road clearance checks and colliders.
12. **Levels**: plot platforms shaped into the ground height (`groundAt` hook), retaining walls,
    steps and ramps; terracing on slopes; the road-profile easing under high density.

---

## 4. Performance budgets

| Item | Desktop | Phone |
| --- | --- | --- |
| Extra draw calls per set-piece module | ≤ 25 | ≤ 15 |
| Extra triangles in view (busiest core) | ≤ 250k | ≤ 90k |
| Petals | 1500 | 500 (low: 0) |
| Lights | baked / emissive only; no new real-time lights | same |

Full worlds cost more, so fullness is paid for with **detail by distance**, not by leaving things out:

- **Front row** (by the road): full detail, infill, windows, signs.
- **Back rows**: simpler boxes with the same roofs and colours, no infill; merged per 160 m tile.
- **Skyline** (beyond the fog-limited terrain): flat silhouettes in the vista layer.
- Connectors and wires: one merged line mesh per tile.
- The quality setting drops the 3rd row and halves infill on phones.

Merge static props into the `GB` meshes as today; instance repeated props (barrels, containers,
lanterns, vending machines, torii). Measure with `docs/trail-handover/wp7-perf-harness.js` on the
densest core of each biome, at night (lit windows) and in rain.

---

## 5. Work packages, sessions and models

Principle: **Opus owns the risky shared code** (road generation, determinism, `main.ts`), where one
mistake moves old seeds. **Sonnet builds the look** in new files from a written spec. **Haiku runs
checks and looks things up.** Every package ends with a short handover note in
`docs/biome-handover/` so the next session starts from it instead of re-reading the code.

| WP | What | Model | Session | Runs in parallel with |
| --- | --- | --- | --- | --- |
| **0** | Foundation: biome fields, 4 biome entries (palettes, surfaces, neighbours), span kinds, RNG streams, district planner skeleton, stub modules wired in `stage.ts` / `endless.ts` / `main.ts`. All checks green. | **Opus** | Road lane (one long-lived session, own worktree) | — (everything waits on this) |
| **0b** | Pace and fabric: density curve and pace shapes, `fabric.ts` (plots, rows, junction side streets, infill slots), connector graph, levels (plot platforms, retaining walls, terracing, road easing under density). Debug view that draws plots as coloured boxes, so the set-piece sessions can see what they fill. | **Opus** | Road lane | — (WP 3–5 wait on its data contract) |
| **1** | Industrial road: `yard` section, halls (span kind), drift pads, ramps and upper yards, overpass across the rail yard, rail crossings, new moments and calls. | **Opus** | Road lane | WP 3a, 3, 4, 5 |
| **2** | Japan road: touge ladders, gutters, torii runs, rock sheds, machi streets, hillside-town climbs, paddy dykes, new moments and calls. | **Opus** | Road lane (after WP1) | WP 3a, 3, 4, 5 |
| **3a** | Shared town kit on top of the fabric: generic building rows with distance detail (front / back row / skyline), retaining walls, steps and ramps, fences and gates, wires and pipe-line meshes, infill instancing. Both families build on it. | **Sonnet** | Own worktree, new files only | WP 1, 2 |
| **3** | Industrial set pieces: `industry.ts` / `industryMesh.ts`, `brick` house style, districts and fringe scenery, hall shells, connectors (gantries, pipe racks, footbridges, crane rails), cranes, containers, ships, gas station, vista skyline, night lights, smoke/steam. | **Sonnet** | Own worktree, new files only (after 3a) | WP 1, 2, 4 |
| **4** | Japan set pieces: `nippon.ts` / `nipponMesh.ts`, `japan` house style, fringe scenery, connectors (wire web, arcades, overpasses, railway and station, shrine steps), sakura / sugi / maple trees, torii, lanterns, vending machines, castle, Fuji vista, mirrors, gutters' mesh. | **Sonnet** | Own worktree, new files only (after 3a) | WP 1, 2, 3 |
| **5** | Life and effects: `petals.ts`, gulls/pigeons, swinging crane, distant trains, sparks, hall reverb, rail clank. | **Sonnet** | Own worktree | WP 2 |
| **6** | Fixed stages (3 per biome = 12: one compact, one core-and-outskirts, one long), championship entry, menu backdrops, co-driver audio for the new calls. | **Sonnet**, Opus reviews the stage picks | After WP 1–4 merge | — |
| **7** | Integration and verification: merge lanes, all checks, perf in the browser on the densest cores (day, night, rain), screenshots per district and per pace shape, tuning pass with the user's playtest notes. | **Opus** | Road lane | — |
| **8** (later) | Trail biomes: scrapyard / slag-heap trail and a sakura forest trail (registry entries + props reuse). | **Sonnet** | Separate, after release | — |
| any | Baseline checks (`fingerprint`, `era-check`, benches) after each merge; "where is X" lookups. | **Haiku** (or an Explore agent) | Subagent of the lane that merges | — |

Why this split saves tokens without hurting quality:

- **The road lane is one long Opus session** that keeps the context of `stage.ts`, `roadgen.ts`,
  `relief.ts` and the determinism rules. Restarting it for each package would re-read ~10k lines each time.
- **Sonnet sessions get a self-contained brief** (this doc's section + `highland.ts` /
  `highlandMesh.ts` as the template + the hook API from WP0). They only touch new files, so they run
  in parallel worktrees without merge conflicts, and a cheaper model is fine for mesh building.
- **WP0 defines the hook API first** (what a set-piece module receives: road samples, districts,
  spans, seed; what it returns: meshes, colliders, knock-downs), and **WP0b fixes the fabric data
  contract** (plots, rows, levels, connector pairs). That contract is what lets 3a, 3, 4 and 5
  start before the roads are finished: they fill the plots of a stub road.
- **The shared town kit (3a) is built once**, so the two family sessions only add their own
  styles and landmarks instead of each writing rows, walls, wires and distance detail.
- **Screenshots at half scale**, one per district, only when looks change. Text checks
  (`read_page`, console) before screenshots.
- **Haiku for checks**: fingerprint and era-check output is a pass/fail diff, no reasoning needed.

Order and rough size:

```
WP0 ─► WP0b (Opus) ─► WP1 (Opus) ─► WP2 (Opus) ───────────────► WP7 (Opus) ─► release
                  ├─► WP3a (Sonnet, town kit) ─┬─► WP3 (Sonnet, industry look) ─┤
                  │                            └─► WP4 (Sonnet, Japan look) ────┤
                  └─► WP5 (Sonnet, petals + life) ──────────────────────────────┤
                                                              WP6 (Sonnet) ─────┘
```

Suggested release split if you want something playable sooner: **0.28.0 = industrial**
(WP0, 0b, 1, 3a, 3, part of 5, 6, 7), **0.29.0 = Japan** (WP2, 4, rest of 5, 6, 7).

---

## 6. Decisions for the user

| # | Question | Default if unanswered |
| --- | --- | --- |
| 1 | Two biomes per family (4 total), or one each? | Two each |
| 2 | Japan seasons: lock to spring (A) or full seasons with momiji (B)? | B, spring double weight |
| 3 | One release with both families, or industrial first? | Industrial first (0.28), Japan (0.29) |
| 4 | Drift pads: just open road, or a drift score / style points shown on the HUD? | Open road only (time is the score) |
| 5 | Trail versions of the new biomes now or later? | Later (WP8) |
| 6 | Names: Rust Yards, Docklands, Sakura Pass, Sakura Valley | As listed |
| 7 | Weight against the other landscapes | 1 each, like the cloud lands |
| 8 | Mix of pace shapes for seeded stages (§1A.1) | even mix; compact a little rarer in Japan, long outskirts rarer in Docklands |
| 9 | Can side streets at junctions be driven into (dead ends), or only seen? | Seen only, blocked by walls / gates / barriers |

# WP3a handover: the town kit

Branch `claude/biomes-wp3a-de6263` (on top of `biomes/wp0`, WP0b). Plan: `docs/new-biomes-plan.md` §1A, §4, §5.
The kit draws what `fabric.ts` lays out, for both families. WP3 (industry look) and WP4 (Japan look) add styles
and landmarks on top; nothing else needs to be rewritten.

## What exists

| File | What |
| --- | --- |
| `src/townKit.ts` | **Data, pure** (no THREE): `layoutPlot(plot, family)` (what stands on a plot: buildings, props, parked cars, fence and gate), `placeSlots` (the fabric's slots as they will stand: cars nose-in or along the kerb, bins, crates, vending machines), `linkSupports` (posts under connectors), `streetEnd`, `crossedByRoad`, and **`kitColliders(fabric, family, road)`**. Every roll comes from `stream(seed, SALT)` with salts of its own (`LAYOUT_SALT`, `SLOT_SALT`, `STREET_SALT`). |
| `src/townKitMesh.ts` | **Meshes**: `buildTown(ctx, road, hooks)` turns one stretch's `ctx.fabric` into a `Built` group. Default drawers for every piece (`DEFAULT_HOOKS`), connector drawers in `LINKS`. |
| `src/industry.ts`, `src/nippon.ts` | `build()` calls `buildTown(ctx, this.road, this.hooks)`; `hooks` is an empty `Partial<TownHooks>` for WP3 / WP4 to fill. |
| `src/stage.ts`, `src/endless.ts` | Colliders from the data side, only when the land has a `family` (see Colliders). |
| `scripts/era2-check.ts` | Also checks every building of rows 0-1 has a collider, prints solid buildings, and counts plots a finished endless road crosses (0 on 10 km of each land). |

## What is drawn

- **Pads** (every plot): a plinth or retaining wall from the pad `y` down to the lowest ground (+0.7 m buried): concrete
  (industrial; buttresses every 6 m on a wall) or dry stone (Japan), with a coping when `drop > 1.5`, a low kerb
  otherwise; the top surface by kind (paving, gravel, asphalt with bay lines, grass, a terrace field with bund and
  furrows, soil).
- **Buildings** (`building` / `compound` plots): `layoutPlot` gives the parts. Row 0 is full detail (windows front,
  back and ends, door, cornice, pilasters, roof furniture, awnings; lit windows at night like `addBuilding`); rows 1-2
  are plain blocks with the **same** wall colour and roof (both derive them from the part's seed) and, at night, a few
  lit windows. Roofs: `gable` (`GB.roof`), `flat` (parapet and vents), `saw` (big sheds), `hip` (Japan; `hipRoof`).
  Big industrial sheds are sometimes sheet-metal clad. Compounds: 2-4 blocks round a yard behind a fence.
- **Other kinds**: yards (containers, crates, barrels, heaps, tanks / log piles), car parks (parked cars that collide),
  gardens (shrubs, a tree, hedge or wall), fields, empty lots (rubble, heaps), with a fence along the road side and a
  drive-in gate gap (closed when a retaining wall closes the plot).
- **Connectors**: wires (catenary `rope`, sag clamped so nothing over the road dips under `over`), pipe (bundle of
  2-3 tubes on supports), conveyor (covered gallery), walkway (glazed footbridge), gantry (truss with a belt),
  overpass (deck with railings), arcade (shopfront street roof with lanterns), steps (flight with cheek walls and
  rail). Links over the road get columns on both verges.
- **Poles**: lamp post (industry; lit head at night), concrete pole with crossarms and now and then a transformer (Japan).
- **Side streets**: paved strip following the ground with kerbs and pavements, ending in a wall, a gate or a barrier.
- **Infill**: one `InstancedMesh` each for cars, bins, crates and vending machines (the machines glow at night).

Draw calls per stretch: lit, windows, metal + up to four instanced = **at most 7** (measured 4-6).

## Style hooks for WP3 / WP4

`buildTown(ctx, road, hooks)` with `hooks: Partial<TownHooks>` (`townKitMesh.ts`). A hook draws into the kit's builders
(`k.gb` lit, `k.win` unlit glass, `k.metal` shiny) and returns nothing; replace only what your look changes:

| Hook | Replace to... |
| --- | --- |
| `building(k, plot, part, full)` | Japanese town houses, sheds and halls. `part` = position/size/height/roof in the plot's frame (`layoutPlot`); `full` is true in row 0. Keep the same footprint: it is the collider. |
| `prop(k, plot, prop)` | container stacks, scrap heaps, torii, lanterns. |
| `pad`, `fence` | other plinths, gates, shrine walls. |
| `pole` | other poles. `link(k, link)` | other connectors (`LINKS[kind]` has the defaults, call it for kinds you keep). |
| `street` | other side streets. |

To change what *stands* where (sizes, how many buildings, props, fence kinds), edit `layoutPlot`; the colliders follow.
Palettes come from `paletteFor(b)` (`brick`, `japan` in structures.ts). `k.night`, `k.fam`, `k.b`, `k.ground(x, z)`.
Landmarks (chimneys, cranes, pagoda) are WP3 / WP4's: place them from the plots (`ctx.fabric.plots`).

## Colliders

`kitColliders` (data side, `townKit.ts`) gives every `Obstacle` the car can hit; `Stage.layFabric` adds them with
`addObstacle`, `EndlessTrack.layFabricStretch` writes them straight into `obsGrid` (no scenery tile is invalidated).
Each building / pad / fence / car is a rotated `box` shared by circles every 8 m (as `Stage.addBuilding` does) with an
explicit `y1`, so the car goes over what is lower than its underbody and hits retaining walls (pad boxes where
`drop > 0.5`). Also: props marked solid, parked cars, vending machines, poles, connector supports and side-street ends.
Rows 0 and 1 only (row 2 sits behind two rows, never reached). Drawn but not solid: shrubs, rubble, bins, crates,
low heaps. Checked in the browser: a car at 16 m/s aimed at a front-row building stopped at its wall.

Endless roads: `EndlessTrack.dropFabricPlot(id)` removes a plot's colliders. `buildTown` calls it for every plot the road
laid since has come through (`crossedByRoad`, checked against `distanceToRoad` when the stretch is built) and does not
draw it or its links / slots. In 10 km of each era-2 land no plot is crossed (the road keeps its legs apart), so the
path is exercised only by code reading and `era2-check`'s count; it costs ~90 distance queries per plot.

## Budgets measured (plan §4)

Browser, `docs/trail-handover/wp7-perf-harness.js` (set pieces hidden vs shown at the densest front-row spot of an
endless run; 8 frames each, pane hidden):

| Land (seed) | calls without / with kit | Δ calls | Δ ktris |
| --- | --- | --- | --- |
| Sakura Valley (7) | 151 / 161.6 | +10.6 | +21 |
| Rust Yards (21) | 112 / 108.5 | −3.5 (noise: what is culled differs) | +17 |

Per stretch (250 m, 40-80 plots): 11.6-16.9k triangles, 5-6 meshes. Well under the 25-call / 250k-triangle budgets.
On `low` / `ultra` graphics the 3rd row is dropped and half of the bins / crates (cars, vending machines stay: they
are solid). Not measured: rain, a phone, and a real stage core (only endless runs were timed).

## Checks (all run on this branch)

- typecheck clean; `scripts/era2-check.ts 6`: 0 fails.
- Baselines as in `wp0-foundation.md`: fingerprint 120 with random builds and endless rows on the original 16 lands
  (222 rows) identical; tyre bench on the first 16 identical; crash bench identical; trail fingerprint identical;
  era check `bad: 0, moved: 0` (its other lines differ by design, as noted in WP0).
- Browser: endless Docklands (saw-tooth sheds, brick, yards, retaining walls, lamp posts), Rust Yards by day and at
  night, Sakura Valley by day (wires, stone walls, pink garden trees) and a night town core (lit windows), Sakura
  Pass hillside (terraced dry-stone retaining walls, houses stepping up the slope). No console errors from the game.
  Screenshots were looked at, not saved.

## Open points

- **Looks are generic on purpose.** Japanese houses are boxes with hip roofs (no curved eaves, no shoji); industrial
  halls have no cranes, chimneys or silos; WP3 / WP4 own those.
- **Plot sizes and kinds** (fabric.ts) are unchanged: some Docklands plots come out as long walled yards; WP3 may want
  district-specific `layoutPlot` branches (`p.district`).
- The fabric's `steps` links join plot ends that sit inside buildings, so some flights are partly hidden; fine for
  now, but a proper alley between rows would show them better (fabric.ts).
- Lamp posts do not light the road at night (the head is emissive only; plan: no real-time lights).
- `settings.graphics` is read when a stretch is built; changing it mid-run applies to stretches built afterwards.
- Colliders of dropped plots on endless roads are untested on a real crossing (none occurs in the seeds tried).
- `.claude/launch.json` was not committed; the free port used for the browser check was 5233.

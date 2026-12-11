# WP3: the industrial look (Rust Yards `ironworks`, Docklands `docks`)

Built on the shared town kit (WP3a). Older landscapes are untouched: every new random draw uses
`stream(seed, salt)` with new salts (`0x5e17c2a9` plots, `0x2b6d1f55` districts) or `ctx.rng`.

## What exists

| File | Contents |
|---|---|
| `src/industry.ts` | `Industry extends SetPieces`; builds the town kit with the industrial hooks plus an `extra` callback (halls, rails, platforms, landmarks, skyline). Owns the glow/shaft/cone/smoke meshes, flicker, smoke tick, knock release. |
| `src/industryParts.ts` | Shared helpers (`frustum`, `panel`, `bar`, `weather` rust/graffiti), shared materials (glow, light shaft, smoke), `lowGraphics()`. |
| `src/industryMesh.ts` | WP1 road features: `hall` shells over `yards.halls`, `railCrossing`, `platform` along `yards.raised`, knock-down `cone` kind and `padCones`. |
| `src/industryTown.ts` | Kit hooks: brick terraces, sawtooth sheds with roller doors and bays, steel halls, blast furnace, tank farm, gas station, fish hall, props (slag, scrap, wrecks, cubes, silos, magnet crane, wagons, hulls, weeds, birches), pad stains, sodium lamp heads, pipe racks and gantries as links. |
| `src/industryDistricts.ts` | Signal gantries, pylons with wires, billboards, substation; calls the harbour. |
| `src/industryHarbour.ts` | Quay wall and deck following the shoreline, bollards, piles, crane rails, ships (hull loft, bridge, funnel, containers, ropes, gangway), gantry and jib cranes. 120 m cells owned by one stretch each. |
| `src/industrySky.ts` | Smoke/steam/flare columns (one instanced mesh per stretch), era-2 skyline (chimneys, cooling towers, cranes, gasholders, silos, haze-tinted). |
| `src/industryPlots.ts` | `industrialExtras` appended to `layoutPlot` for non-Japan families: pumps and sign, magnet crane, wagons, dry-dock hull. |

Shared kit changes (additive): `PropKind` gained `pump | sign | crane | wagon | hull`; `layoutPlot` calls
`industrialExtras` for non-Japan families (their own salt, no effect on older landscapes' draws);
`townKitMesh` exports `obox tube post mul hashOf V3` and `buildTown` takes an optional `extra(k)`.

## Checks (all on this branch)

- `tsc --noEmit` clean; `scripts/era2-check.ts 6`: fails 0, endless 10 km crosses 0 plots.
- Baselines unchanged: era check (bad 0, moved 0), tyre bench (first 16), crash bench, trail fingerprint, and the
  120-seed fingerprint with random builds and endless rows restricted to the first 16 landscapes (byte-identical).
- Browser, noon and night snow: hall drive-through, rail crossing, pad cones, blast furnace and chimneys, estate
  terraces with pipe gantry, scrapyard with crane, Docklands quay with moored ship and cranes; no console errors
  from the new code (the only error seen is the existing engine worklet load in the dev server).

## Budgets measured (wp7 harness method: module hidden vs visible at the same road position, endless run)

| Stage | Draw calls added | Triangles added |
|---|---|---|
| Rust Yards core, noon, endless seed 21 (6 spots) | +8 to +40 (dense core ~+35) | 34 to 103 k |
| Docklands, noon, endless seed 7 (6 spots) | +18 to +30 | 21 to 31 k |
| Rust Yards halls, night snow (`seed:4+B16E2`) | +31 hall, +46 steelworks core | 81 k hall, 101 k core |

This is the whole module across about five visible stretches, so roughly 5 to 9 draw calls per stretch, well under
the ~25 budget. Triangle counts of the steelworks core are the heaviest (blast furnace, racks, machinery).
Rain, as such, only changes the weather layer; no extra cost came from the industrial module.

## Open points

- Landmarks (furnace, tanks, cranes, ships) have no colliders beyond kit footprints and props; hall walls and the
  raised-yard platform walls are visual only.
- Harbour only appears where the shore is within 16 to 260 m of the road at density 0.2 or more; Docklands roads sit
  high above sea level, so quays are mostly seen from above.
- The glow flicker (`uTexGain`) is global to the module, not per tube. Lamps are lit heads only, they do not light the road.
- Low graphics trims machinery, ship container bays and skyline count; the kit's own tier rules still apply.
- The cone knock-down uses the registered kind (`r .26 h .72`); only visually verified, not stress-tested.
- Not covered here (WP5): petals, birds, sound, sparks.
- `.claude/launch.json` carries a local `wp3-industry` preview entry and is deliberately not committed.

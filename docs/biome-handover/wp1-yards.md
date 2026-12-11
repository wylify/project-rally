# WP1 handover: industrial road features

Branch `biomes/wp0` (after WP0b). Plan: `docs/new-biomes-plan.md` §1.1, §3 items 2, 4 and 6. Rules in
`src/yards.ts`; stages and endless roads apply them to their own arrays. Only landscapes with a `family`
take any of it; everything is rolled on `stream(seed, YARD_SALT)`.

## What exists now

`planYards(road, biome, fullnessAt, notes, lo, hi, seed, free)` → `YardPlan`:

| Feature | Where | What the road does |
| --- | --- | --- |
| **Halls** (`plan.halls`, also in `spans` as kind `hall`) | `b.spans.hall` per km of full road, in steelworks, warehouses, scrapyard, fish market, dry dock; the longest straight (40–110 m) there, preferring one that ends at a square corner or hairpin | widens to `HALL_HALF` (4.2 m), even slope through it (`evenTunnel`), no lean, no ditch or broken surface; roof `HALL_ROOF` (7.5 m) through `ceilingAt` (camera, sound, rain cover as tunnels); wall colliders at `hw + HALL_WALL + 0.4` both sides, doors open at both ends. Nothing else of the road within the shell (`roomBeside`). |
| **Drift pads** (`plan.pads`) | share `b.pads` of the tight corners (square, hairpin, acute, 1–2) in yard, quay, container, gas-station districts (at least one if there are any) | half width eases up to 8–11.5 m at the apex and back (`yardHalf`, `padShape`), ground flat (`evenStretch`), no lean. `cones`: 3–5 points round the inside of the apex. |
| **Rail crossings** (`plan.rails`) | `b.rails` per km, weighted: rail-yard districts 3×, built-up parts 0.6×, open land 0.2×; on near-straight road | 1–2 tracks (rail yard 2–4) at a skew up to ±20° (±29° in rail yards); the road is level across and 0.25 m higher over the bed; `railBump` adds the rail heads (4.5 cm) and the ballast dip to `physicsHeightAt`. Plots keep 3 m off the railway out to 90 m each side (`onRails`). |
| **Raised yards** (`plan.raised`) | ~0.5 per km of full road in warehouses, containers, steelworks, scrapyard, quay | a 50–100 m stretch lifted 1.2–2.2 m on a loading platform with an 18–25 m ramp at each end (laid after the grade cap: these ramps are steep on purpose). |

**Calls** (new `PaceNote.kind`s `hall`, `rails`, `ramp`): "INTO HALL" (or "INTO HALL, LEFT SQUARE AT EXIT" /
"…HAIRPIN AT EXIT" when that corner follows within 30 m), "OVER RAILS" / "OVER RAILS, 3 TRACKS", "RAMP UP",
"RAMP DOWN". The "hall run" and "drift box" moments of the plan are these picks (a hall that ends at a square
corner; a pad round a hairpin), not new planner moments.

Stage: `Stage.yards`, picked right after `pickFeatures` (they take `this.taken`, so fords keep off them; split
gantries ±50 m are kept clear), shaped after the grade cap; crest and jump calls on them are dropped. Banking,
roadside posts, rails and props keep off halls and pads (`yardIdx`).

Endless: `EndlessTrack.yards` (one list, grown stretch by stretch), dressed in `dressYards(k)` after
`dressSlot(k)` for stretches wholly inside one era-2 land, clear of tunnels, fords, arches, switchbacks, shelf
roads, sector gantries and jumps; crest calls on them are dropped. Widths go into the `widths` cache before
the stretch is stamped, so the road mesh widens.

`?debug=districts` also draws hall walls (orange, roof high), rails (steel bars), pad cones (yellow) and
raised-yard ends (cyan posts).

## For WP3 (industry look)

Read `road.yards` (`SetRoad.yards`, stage and endless):

- **Hall shells**: from `h.a` to `h.b`, walls at `halfAt(i) + HALL_WALL` from the centre line, roof trusses at
  `ys[i] + HALL_ROOF`, open doors at both ends. Room inside for pillars and machinery between `halfAt + 0.8` and
  the wall. Draw nothing lower than `HALL_ROOF` over the road. Light shafts, flicker tubes at night.
- **Pads**: concrete apron texture where `halfAt` is wide is already the road; register a knock-down kind
  (`registerKnockKind('cone', …)`) and place one at each `pads[].cones` point.
- **Rails**: the crossing at (`x`, `z`), rails along (`ux`, `uz`), tracks `TRACK_GAP` apart, gauge ±0.72 m;
  run them ±60–90 m out (that corridor is kept free of plots), sleepers, a crossing sign or barrier.
- **Raised yards**: a loading platform: retaining walls along both sides from `a + ramp` to `b - ramp`
  (height = road over ground), dock edges, maybe bollards.

## Checks

- typecheck clean; `scripts/era2-check.ts 6`: 0 fails. It now prints each stage's yards and calls, and checks:
  halls level inside (≤ 8 cm per m) with a roof all through, no hall wall on the road, pads flat (≤ 12 cm per m),
  ramps ≤ 20 % per m; endless halls roofed and level, no plot inside a hall.
- Baselines on the original landscapes (run as in WP0: random builds and endless rows on the first 16
  landscapes, tyre bench on the first 16): fingerprint-120, tyre bench, crash bench and trail fingerprint
  identical; era check `bad: 0, moved: 0`.
- Browser (`?debug=districts`): Rust Yards stage with a hall (walls, "INTO HALL", plots kept outside), a
  raised yard ("RAMP UP", +1.8 m), a rail crossing (bumps measured: two 4.5 cm heads, 2 cm dip between), a
  drift pad (apron about 22 m across); endless Docklands with nine pads, road visibly widened.

## Not done (open)

- **Overpass across the rail yard**: needs the land under the deck cut for the railway (bridges dig river
  valleys; a rail cut is different). Left for later.
- **Docks moments** (`containerCanyon`, `quaySprint`), the **"THROUGH GATE"** call, the `concrete` road kind and
  oil **spills** (plan §1.1 surface changes).
- Halls are rarer on endless runs (one land stretch of 500 m at a time, 90 m margins): about one per 10 km.
- The twist label question from WP0b is unchanged; pads don't change the line's turning.
- Merging WP3a (`biomes-wp3a`): it also touches the fabric parts of `stage.ts` / `endless.ts` (colliders), so
  small conflicts are likely there.

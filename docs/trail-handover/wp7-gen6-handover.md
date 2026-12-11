# Trail generator, round 6: drivable ground, softer fades, a believable lake road

Branch `claude/trail-wp7-gen6-c49ae0` (from `trail/wp0`). Not pushed or merged.

## What the playtest said, and what changed

**1. "The track can get too steep."**
The ground along the way between gates is now held to a slope you can drive: about 38% at most going up or down, and about 26% sideways. Only the spots that were over the limit are smoothed. Everywhere else the land keeps its shape.

The vertical walls in screenshots 2 and 3 came from roads cut into the hillside like a shelf. Trails no longer cut shelves. Where the ground beside the way has to meet the hillside, it does so with a grassy bank instead of a wall. Tight hairpins are now taken nearly level, the way a real switchback is built.

- The examples from the report:
  - R0H2 alpine 90210 near 4.75 km: now at most 36% up and 20% sideways.
  - X1G2A0J2H2 alpine 90210 near 0.3 km: now 27% up and 18% sideways.
  - Alpine seeds 44444, 7777, 8128 and 9001, where the driver got stuck: the autopilot now drives all four through every gate with no resets. Before, all four failed.
- The builder's HILLS STEEP setting climbs at up to 36%, which matches the new limit.

![before](wp7-gen6-shots/alpine-ground-high-pasture-1.1km-before.jpg) ![after](wp7-gen6-shots/alpine-ground-high-pasture-1.1km-after.jpg)
*High Pasture at 1.1 km. Before: the trail runs on a thin ridge between grey cliffs. After: a meadow you can drive across.*

**2. "Really hard to find the track and the correct way forward."**
Most of this was the walls and drops above: you couldn't see past them, and you couldn't leave the line. Other changes:
- The worn line left by earlier cars now starts as soon as a road begins to fade, so it carries on through the change from road to open ground.
- On slopes the worn line shows more strongly, so stones and scree don't hide it.
- Gates are still chosen so that, wherever possible, the next gate's smoke can be seen from the one before, and the land funnels toward them.
- There are still several ways to get between gates.

**3. "The change between road and no road looks blocky and patchy."**
The road used to disappear in whole squares. Now it wears away along a smooth, irregular edge:
- the edges and the strip of grass beside the road go first;
- then the middle between the wheel tracks;
- the two tyre tracks go last;
- grass fills in as the road wears away.

The fade still takes 200–400 m.

![before](wp7-gen6-shots/fade-high-pasture-0.4km-before.jpg) ![after](wp7-gen6-shots/fade-high-pasture-0.4km-after.jpg)
*High Pasture at 0.4 km. Before: a grey cut face and a square-edged road. After: a soft, worn track across the meadow.*

**4. "The snaky road through the lake … a bit more believable."**
The road keeps its snaking line, but it is now a low gravel causeway:
- it sits about 1.3 m above the water (it was 2.8 m, which looked like a grass ridge standing up out of a mirror);
- the gravel road stays clearly visible over the water even where the trail elsewhere has faded;
- the banks are muddy where they meet the water, with a shallow strip at the sides before the lake gets deep;
- every so often there is a stone marker at the edge, half in the water.

![before](wp7-gen6-shots/lake-high-pasture-3.9km-before.jpg) ![after](wp7-gen6-shots/lake-high-pasture-3.9km-after.jpg)
*High Pasture at 3.9 km.*

## Checks (all passed)

- Typecheck: clean.
- Rally is unchanged: era-check, tire-bench, crash-bench and `fingerprint.ts 120` are all byte-identical to the baselines.
- Trail fingerprint: 0 streaming mismatches. The fixed stages changed shape, so `docs/baselines/trail-fingerprint-wip.txt` was recorded again.
- `trail-gates-test`: 47/47.
- `trail-bench drive`: all 6 stages, every gate, 0 resets, with both the buggy and the rally car.
- `trail-bench builder`:
  - 22 alpine seeds (including 44444, 7777, 8128, 9001, 31337, 90210 and 1–16): 0 fails;
  - every builder extreme: 0 fails.
- Phone draw calls (375×812): Dune Run 155 against rally desert 149, which is +4.5% (the budget is +15%). The lake markers share the existing stone mesh, so they add no draw calls.
- New tool: `scripts/trail-slopes.ts [code] [seeds] [biomes]` (or `stages`) measures how steep the ground is along and across the way, and how steep the banks beside it are.

## Known limits

- Where two legs of a trail pass close together at different heights (tight hairpins), you can still sometimes see a small step in the ground between them. It is much smaller than before.
- The muddy band at the water's edge is narrow, because the bank meets the water quickly.

## Technical notes

- `src/endless.ts`: the hook that lets a mode adjust the ground (`groundNear`) now also receives the x and z position. The default does nothing, so rally is unaffected.
- `src/trail/track.ts`:
  - `groundNear` builds a drivable corridor along the line (`settleCorridor`, `relaxAt`, `keep`) with banks (`bankTo`) instead of walls;
  - `shelfGate` returns 0, so trails get no shelf roads;
  - grade caps include `HAIRPIN_GRADE`;
  - lakes use `CAUSEWAY` and the shallows `SHALLOW` / `SHALLOW_WIDE`.
- `src/trail/view.ts`:
  - `stripAt`, `presenceOf` and `wornTri` trim a fading road along a noise outline;
  - `causewayAt` keeps a causeway's road whole and gravel-coloured, with mud at the waterline;
  - the stone markers are added in the `dress` loop;
  - the worn band (`faint`) starts at `WHOLE`.
- `mode.ts` and `vehicle.ts` were not touched.

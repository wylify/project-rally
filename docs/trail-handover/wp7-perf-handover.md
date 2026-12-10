# WP7 perf: trail draw calls on phones (branch claude/trail-wp7-perf-9fa896)

From trail/wp0 at 7ba0d5e (cacti fall over). One commit. Rally is untouched; trail generation is untouched.

## Finding: the "+9 calls" came from the measuring, not from the game

The 172–174 calls reported for Dune Run since 3de18c8 measured **one spot sixteen times**. Since the gates
merge (dd75c12, merged at f3f58ca), every gate is mandatory and `game.warp(i)` goes through `resetToRoad`,
which for a trail is `TrailRun.reset`: back to the last gate passed. A harness that warps ahead without
driving through the gates is put back at the start (0 m), then at the first gate (283 m), whatever spot it
asked for. Per spot it read `180 180 180 180 172 172 … 172`, at 0 m and then 283 m every time.

Fix in the harness: before each warp, count every gate before the spot as passed
(`trailRun.lastGate = i - 2`), so the car lands where it was sent. (Gates passed are only state: the gate
meshes and smoke look the same.)

Bisect with the fixed harness (phone 375×812, HIGH, chase camera, noon, clear, 16 spots):

| trail/wp0 commit | what came in | Dune Run | Dry Wash |
| --- | --- | --- | --- |
| aaebf56 | generator rounds 2–3 | 151.1 | 155.4 |
| 6f5799b (branch) | round 4, before the merge | 159.6 | 133.0 |
| 32a3aed | gates + round 4 merged | 158.1 | 124.9 |
| a9e7be4 | round 5 (gate boards, limewashed stones, far rocks) + every gate counts | 160.9 | 127.5 |
| 7ba0d5e | knockable cacti | 160.9 | 127.5 |

So: round 4 added ~7–8 (boulders, broken bushes, flags, more gates); round 5 ~3 (lead stones, rocks);
the gates merge and the cacti add nothing (cacti draw from a pool only while one is down). The gates'
counting copy (`trailGateList`) is a bare `TrailTrack`: data only, no three.js import, never on the GPU.

Earlier sessions' 144 for rally desert reads 148.6 here: their harness was not kept and spot placement
differs. All numbers in this file are from the one harness, now kept at `docs/trail-handover/wp7-perf-harness.js`.

## The change: tile plant cards past the fog cut are not drawn

Where the calls go (Dune Run vs rally desert, 4 spots): pieces are cheaper on the trail (no road ribbon),
but terrain tiles cost about twice as much (tile ground ~32 vs ~16, tile plant cards ~21 vs ~10). A
twisting trail keeps more tiles in view, many deep in the haze. Pieces already drop their small things
past `DETAIL_FOG` (0.85 of the fog range); tiles did not.

`TrailView.dressTile` (a hook endlessMesh already calls at the end of `buildTile`) now records each tile's
InstancedMesh children (tree, cactus and scrub cards; jungle 3D trees) with their ground circle, and
`TrailView.update` hides them by the same rule as the piece details. The tile's ground mesh always stays
(the far ring leaves a hole where a tile is loaded). Cactus knock-downs are unaffected (collisions read the
instance data, not visibility; fallen cacti are in their own pool under the root). Trail only:
`EndlessView.dressTile` stays empty for rally.

Tried and left: hiding tiles' ground past the cut (would leave holes in front of the far ring); merging
gate sticks, cairns, broken bushes and flags across pieces (one mesh each per piece today; a run-wide pool
would save ~4–6 calls but touches marks.ts and knock parts, not worth it at +4%).

## Results (phone 375×812, chase camera, noon clear, 16 spots over 1 km from start + 100 m)

### HIGH

| fixed stage | rally (same landscape, seed 1234) | trail before | trail after | vs rally after |
| --- | --- | --- | --- | --- |
| Dune Run (desert) | 148.6 calls · 257k tris | 160.9 · 253k | **154.6 · 252k** | **+4.0%** (was +8.3%) |
| Dry Wash (desert) | 148.6 · 257k | 127.5 · 200k | 126.4 · 200k | −15% |
| Heather Tracks (moor) | 128.9 · 235k | 92.7 · 143k | 92.4 · 143k | −28% |
| High Pasture (alpine) | 133.0 · 229k | 94.9 · 160k | 94.9 · 160k | −29% |
| Rock Garden (alpine) | 133.0 · 229k | 100.6 · 183k | 100.4 · 183k | −25% |
| Mud and Vines (jungle) | 259.0 · 1529k | 192.5 · 1706k | 191.2 · 1699k | −26% (tris +11%) |

Rally rows are the same before and after (rally rendering does not change).

Jungle: the 3D jungle trees (main 0.26.3) make rally jungle 259 calls and ~1.5M triangles, and Mud and Vines
~1.7M triangles. That is shared tree code, left alone. In rain the fog is closer, so the cut drops more:
Mud and Vines in rain went 187.8 → 164.2 calls and 1678k → 1264k triangles.

### ULTRA LOW

| fixed stage | rally | trail before | trail after |
| --- | --- | --- | --- |
| Dune Run | 87.1 · 111k | 76.5 · 72k | 75.4 · 72k |
| Dry Wash | 87.1 · 111k | 78.7 · 75k | 76.9 · 75k |
| Heather Tracks | 86.8 · 109k | 68.4 · 63k | 67.0 · 63k |
| High Pasture | 91.1 · 108k | 76.4 · 83k | 75.4 · 82k |
| Rock Garden | 91.1 · 108k | 68.2 · 73k | 67.9 · 73k |
| Mud and Vines | 86.1 · 104k | 73.8 · 75k | 72.4 · 75k |

Every trail stage is under its rally landscape on ULTRA LOW.

Note: trail stages roll their time and weather unless STAGE TIME / WEATHER are set; fog depth moves the
counts a lot. Measure with `stageTime: 'noon', stageWeather: 'clear'` (rally endless runs are noon clear).

## Screenshots (`wp7-perf-shots/`)

Before and after the same frame (the cut toggled on the live view, 3 frames apart), noon clear, phone HIGH,
at the internal render size: `dune-225`, `dune-975`, `drywash-225`, `jungle-475`
(`-before.jpg` / `-after.jpg`). Pixels differing by more than 24/255: Dune Run 31–162 of 222k, Dry Wash 249,
Mud and Vines 3470. The jungle pair has no tile culled at that spot (same call count), so its 3470 is the
animation noise floor (smoke, wind); the desert differences are below it. Nothing visible goes.

## Checks
- `tsc --noEmit`: clean.
- Rally: era-check, tire-bench, crash-bench byte-identical; 120-seed fingerprint identical.
- Trail fingerprint (30 rows): identical to `docs/baselines/trail-fingerprint-wip.txt`, 0 streaming mismatches.
- `scripts/trail-gates-test.ts`: 46/46.
- `scripts/trail-bench.ts drive`: buggy passes every gate on all six stages with 0 resets, `fails: 0`.

## The harness (`wp7-perf-harness.js`)
Copy to `public/_h.js` (not committed there), open the game in the browser pane at the 375×812 preset, set
graphics HIGH, camera chase, stage time noon and weather clear, reload, then
`const H = (await import('/_h.js?' + Date.now())).default`. It takes over the frame loop: each frame is
called by hand with a MessageChannel between frames, so it runs with the pane hidden, and it counts every
render pass of a frame (`info.autoReset` off, reset before each frame).
`H.trail(k)` / `H.rally(biome)`: 16 spots, 45 settling frames and 8 counted frames each.
`H.all()` runs the whole table; `H.bg(f)` + polling `window.__r` keeps each tool call under its time limit.
`H.tally2(i)` gives one frame's calls by owner (tile / piece / other) and material; `H.ab(name, i)` saves
the before/after pair for the tile cut. Reload the page before importing it again (a second copy deadlocks
on the captured frame).

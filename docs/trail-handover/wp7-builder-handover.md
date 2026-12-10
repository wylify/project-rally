# WP7 TRAIL BUILDER options: hand-over

Branch `claude/trail-wp7-builder-e252f3`, from `trail/wp0`. Not pushed or merged.

## The options (both modes: TRAIL FROM A SEED and ENDLESS RUN)
The menu is grouped like rally's builder: **TRAIL**, **GATES AND ROAD**, **JUMPS AND HILLS**, **CONDITIONS** and **SHARE**. A chosen row is marked and has a ✕ that puts it back to AUTO, and **RESET ALL** clears everything. **RANDOM SEED** keeps your choices.

| Row | Values | What it changes |
|---|---|---|
| STYLE | AUTO (the seed's) · TERRAIN · SPEED · MIXED · CHANGING | as `style.ts` |
| SECTIONS (with CHANGING) | every 1 / 2 / 3 / 5 km | see below |
| GATES | FEWER · NORMAL · MORE | gate spacing ×1.3 / ×0.72 (MORE also lowers the largest gap allowed) |
| GATE WIDTH | TIGHT · NORMAL · WIDE | gate width ×0.78 (narrowest gate ×0.85) / ×1.35 |
| ROAD | LESS · NORMAL · MORE | how often each kind of trail comes up: more open ground and washes, or more dirt road and two-track |
| JUMPS | FEWER · NORMAL · MORE | kickers, big jumps and whoops ×0.35 / ×2.2, and how close together (×1.6 / ×0.65) |
| HILLS | GENTLE · NORMAL · STEEP | climb per km, steepest grade, small rolls and gullies (see "STEEP is limited") |
| TIME OF DAY, WEATHER | AUTO · each value | AUTO uses the game's TIME OF DAY / WEATHER, as before |
| SEASON | AUTO (the landscape's) · each season | |
| WEATHER CHANGES | OFF · ON | the weather moves on every 2 km |

Code: `src/trail/build.ts` (new), `TrailBuild` / `spec.build` in `types.ts`, and the menu in `openTrailBuilder` in `mode.ts`. Settings use one new key, `trailOpts`, which holds the options code. The only change in main.ts is one line: `trailHost.stepper` passes the group, the chosen mark and the ✕ reset.

## How mixed sections work
STYLE: CHANGING switches the style every SECTIONS km, in the order terrain → speed → mixed. The first section takes the style the seed would roll; the SECTIONS row shows the order, e.g. "MIXED → TERRAIN → SPEED · EVERY 2 KM".

The land under the whole trail is the landscape's own, as for MIXED: its relief, twist and small rolls. That is because the relief is fitted once for a whole trail and `land()` works by position, not by distance along the trail. Each section's own style decides:
- its jumps, whoops, rocks and drops;
- its gate spacing and width;
- the boulders, bushes and trees by the line.

This is done by `lookAt(i)` and `jumpsAt(i)` in `track.ts`. `styleAt(i)` tells which style a sample is in. Rally's builder does the same kind of thing with LANDSCAPE CHANGES.

## Share codes, ids and saved trails
- Code: `TRAIL-<seed>-<LAND>-<km>[-E<era>][-<options>]`, e.g. `TRAIL-4242-MOOR-10-X2J2T4`.
- Letters: S style 1/2/3, X section km, G gates, A width, R road, J jumps, H hills (0 less, 2 more), T time, W weather, N season (index), V1 weather changes.
- The route letters (S X G A R J H) also go into the id (`trail-seed:4242~X2J2`), so records and ghosts are kept per route; conditions don't split records.
- A STYLE the seed rolls anyway is left out of the seed trail's code (like rally's `trimBuild`).
- Old codes and saved trails parse to the same trail. A fixed stage's code still gives the stage itself.
- Typing a fixed stage's code into the builder now brings its style along, so the trail matches the stage.
- With every option on AUTO / NORMAL, nothing changes: no number in the generator is touched unless a choice is made.

## STEEP is limited
On open ground the trail is the land itself, so steeper land also means steeper side slopes. At first STEEP multiplied the relief, which gave side slopes of about 0.9 (42°) where the autopilot rolled. Now:
- STEEP lifts the land toward a terrain trail's relief (×1.4 of the landscape's climb, grade +0.05, small rolls 1.35), but never above **160 m/km** of climb, and it never lowers anything. On an alpine terrain trail it therefore adds nothing: that is already the most the buggy copes with.
- With STEEP, no rock garden goes on a pitch over 20% (the buggy stalled in them). Default trails are untouched by this.
- GENTLE lowers the land to under a speed trail's relief.

## Checks
- Typecheck: passes.
- `scripts/trail-fingerprint.ts`: identical to before (0 streaming mismatches; the 6 fixed stages unchanged).
- Rally: era-check, tire-bench, crash-bench and `fingerprint.ts 120`: all byte-identical to `docs/baselines`.
- `scripts/trail-codes-check.ts` (new): 0 fails. It checks:
  - old codes still load to the same trail;
  - every option survives the round trip through the code and back;
  - each route option changes the trail and its record key;
  - conditions change neither.
- `scripts/trail-bench.ts`: the fixed stages pass, 0 fails.
- `scripts/trail-bench.ts builder [codes]` (new; env `BIOMES=…`, `SEEDS=…`): 6 extreme combinations × 4 landscapes × 2 seeds. **46 of 48 pass.** The 2 failures are single resets in ALPINE:
  - `R0H2 alpine 90210`, at sample 4755: R0 alone gets stuck at the same spot, a 3.5 m step in 6 m on open ground.
  - `X1G2A0J2H2 alpine 90210`, at sample 315: the X1 part, a side slope of 0.6 near a gate.
- **Already true before this work:** the autopilot fails on unmodified alpine seed trails too. Running `T0`, which only changes the time of day so the route is the plain seed's, over 10 seeds failed 4 of 10 (44444, 7777, 8128, 9001), and R0 fails on exactly the same seeds. So the alpine failures come from the generator's open ground at alpine relief, not from the builder options. Fixing it would change default trails and the fingerprint, so it is left for its own task.
- Browser (port 5203, launch entry `rally-http-builder`):
  - At desktop and phone (375×812) size: grouped rows, no clipping, no horizontal scroll, no console errors.
  - Drove STYLE → CHANGING, JUMPS → MORE and TIME → NIGHT: the code became `TRAIL-4242-MOOR-10-X2J2T4`, and the run started at night with 39 gates and id `trail-seed:4242~X2J2`.
  - On the phone, ✕ on ROAD put it back to NORMAL.
  - An endless run with SPEED, TIGHT, STEEP and RAIN started with id `trail-endless:desert:10~S2A0H2` and rain.

Screenshots: `wp7-builder-shots/` (1–3 desktop builder and run, 4–5 phone builder and endless run).

## Left
- The alpine open-ground autopilot failures above (pre-existing, generator).
- Landscape changes along a trail (rally's LANDSCAPE CHANGES) are not offered: a trail has one fixed TrailBiome (its trail kinds, small relief, smoke colours, scenery), so this would be a bigger job.
- There is no "SPEED SECTION" toast when a changing trail's section turns over (trails show no co-driver calls); `styleAt(i)` is ready for one.
- The ENDLESS RUN sentence above the rows gets long on a phone with many choices made; it is fine, but it could be shortened.

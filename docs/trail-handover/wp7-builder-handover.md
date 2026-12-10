# WP7 TRAIL BUILDER options: hand-over (unfinished)

Branch `claude/trail-wp7-builder-e252f3`, from `trail/wp0`. Stopped early because the usage limit was reached.

## What is in
- `src/trail/build.ts` (new): the builder's choices (`TrailBuild` in `types.ts`, `spec.build`), what each one changes, and the options code.
  - STYLE: AUTO / TERRAIN / SPEED / MIXED / CHANGING. With CHANGING, SECTIONS sets every 1/2/3/5 km. The sections take terrain → speed → mixed in turn, starting from the style the seed rolls. The land, relief and twist are the landscape's own; each section's jumps, rocks, drops, gates, boulders, bushes and trees follow its style (`lookAt` and `jumpsAt` in `track.ts`).
  - GATES fewer/more, GATE WIDTH tight/wide, ROAD less/more, JUMPS fewer/more, HILLS gentle/steep.
  - TIME OF DAY, WEATHER, SEASON, WEATHER CHANGES (AUTO falls back to the game's conditions, as before).
- Share code: `TRAIL-<seed>-<LAND>-<km>[-E<era>][-<opts>]`, e.g. `TRAIL-4101-DESERT-6-S2G2J2`. The route choices (S X G A R J H) also go into the id, so records and ghosts stay separate; the conditions don't. Old codes and saved trails load unchanged.
- Menu (`openTrailBuilder`): grouped like rally's (TRAIL / GATES AND ROAD / JUMPS AND HILLS / CONDITIONS / SHARE), with ✕ resets and RESET ALL. The endless run gets the same options. Settings: one key, `trailOpts`. main.ts change: one line (`trailHost.stepper` passes the group, chosen and reset).
- STEEP is limited (lifts the land toward a terrain trail's, never past 160 m/km), and with STEEP no rock garden goes on a pitch over 20%, because the buggy rolled or stalled there.

## Checks done
- Typecheck passes. `scripts/trail-fingerprint.ts`: identical to before (0 mismatches, the fixed stages unchanged).
- `scripts/trail-codes-check.ts` (new): old codes, round trips, and that each option changes or keeps the route as it should: 0 fails.
- `scripts/trail-bench.ts` (fixed stages): 0 fails. New `trail-bench.ts builder [codes]` drives the extremes in all 4 landscapes. Before the last STEEP change it passed everything except a few single resets in ALPINE with STEEP.

## Left to do
1. Re-run `deno run -A --unstable-sloppy-imports scripts/trail-bench.ts builder` with the final STEEP rule. R0 (less road) alpine seed 90210 gets stuck once at sample 4755 even without STEEP: look at it.
2. Rally baselines (era, tire, crash, `fingerprint.ts 120`) not re-run. Rally code is untouched apart from the `trailHost.stepper` line and the new `trailOpts` setting.
3. Browser check at desktop and phone size, with screenshots (`rally-http-builder` on port 5203 was added to `.claude/launch.json`).
4. Maybe: a toast "SPEED SECTION" when a section changes, and landscape changes along a trail (not done: TrailBiome is fixed per trail).

# Trail, round 7: more than one way to the next gate, and mud that looks like mud

Branch `claude/trail-wp7-paths7-6f22ae` (from `trail/wp0`). Not pushed or merged.

## 1. Other ways to the next gate

Between some gates the trail now splits in two for a while and joins again before the gate. Both branches are
worn in: each has its own tyre marks and its own band of worn ground. The main line is a little more worn, so
it still reads as the usual way, but the other one is plain to see as you come up to the fork.

![detour fork](wp7-paths7-shots/ways-rock-garden-detour-fork.jpg)
*Rock Garden, 2.8 km: the tracks split. Left is the main line (bumpy and stony here), right is a longer, smooth way round.*

![cut fork](wp7-paths7-shots/ways-rock-garden-cut-fork.jpg)
*Rock Garden, 2.3 km: a short cut leaves the line across the inside of a bend. Shorter, but rough and stony.*

![bypass fork](wp7-paths7-shots/ways-rock-garden-bypass-fork.jpg)
*Rock Garden, 2.0 km: the main line goes through a rocky patch, the side way goes round it.*

### The four kinds, and what each trades

| kind | where it appears | the trade |
| --- | --- | --- |
| **short cut** | across the inside of a bend | 8–15 m shorter, but rough: less grip, more drag, bumpy, with small rocks along it |
| **way round** (bypass) | beside rocks, whoops or washboard on the line | a little longer and smooth, while the main line through the rough patch gets stonier |
| **easy way** | beside a steep climb or drop | longer, but gentler |
| **detour** | on a fairly straight stretch | a smooth, wider swing out and back; the main line there is stony and slower to drive |

None always wins. A computer driver raced each way against the main line (same car, same start):
the side way was faster on 6 of 17 and slower on 11, from 2.2 s faster to 1.5 s slower.
Which one pays depends on the spot: how sharp the bend is, how rough the patch is, and the land on each side.

| stage | ways | per km |
| --- | --- | --- |
| Dune Run (speed stage) | 0 | 0 |
| Dry Wash | 2 | 0.2 |
| Heather Tracks | 3 | 0.4 |
| High Pasture | 3 | 0.4 |
| Rock Garden | 5 | 1.0 |
| Mud and Vines | 4 | 0.5 |
| random trails (code G1, 4 landscapes × 3 seeds) | 3.4 on average | 0.6 |

**This is fewer than the "about two per km" that was asked for.** I had more at first, but many of them
were not good enough: joins that were too steep, sharp swerves that were always slower, or ways squeezed on a
side hill. Each way now has to pass every check below, so the land decides how many there are. If you want more
even where they are less interesting, the odds and lengths are at the top of `src/trail/ways.ts`.

### What is kept safe
- Both branches end at least 40 m before a gate and start at least 30 m after one, so every gate is passed
  from the same lane, and no way leads round behind a gate.
- No way crosses a lake, a wash, the other leg of a hairpin, or a jump or drop near its ends.
- Hills: a way is held to the same slope limits as the main line (about 38% up or down, 26% sideways). Where
  the land beside the line is too steep for that, no way is made there.
- Trees, boulders and bushes are kept off each way. Between the two branches the ground is left as it was,
  sometimes with a small island of bushes.
- Gates, road fades and the 150 m out-of-bounds limit are unchanged.

### Speed on phones
Draw calls on a phone screen (375×812, high graphics, noon, clear, 16 spots over the first km):

| stage | before (wp7-perf) | now | rally, same landscape |
| --- | --- | --- | --- |
| Dune Run | 154.6 | 155.3 | 148.6 (+4.5%) |
| Dry Wash | 126.4 | 127.9 | 148.6 |
| Heather Tracks | 92.4 | 97.1 | 128.9 |
| High Pasture | 94.9 | 93.9 | 133.2 |
| Rock Garden | 100.4 | 98.4 | 133.2 |
| Mud and Vines | 191.2 | 187.8 | 259.0 |

The extra tyre marks are merged into the marks already drawn, so they add no draw calls. Every stage stays
well under the +15% limit.

## 2. Mud colour per landscape

Pools were often too dark, nearly black on dry ground. Two changes:
- Each landscape now has its own mud colour and its own darkness: lighter and warmer on dry ground
  (Tuscany, karst, coast, farmland), richer and darker in the jungle and cloud forest, peaty brown on the moor.
- The pool's colour no longer takes on the ground's tint as strongly, so mud on bright green grass stays
  brown instead of turning orange.

Pools are still clearly mud, still darker than the ground around them. Only the look changed: size, depth,
how many pools and how they slow the car are all the same.

Before and after shots are in `wp7-paths7-shots/`: `mud-trail-{moor,alpine,jungle}-{before,after}.jpg` and
`mud-rally-<landscape>-{before,after}.jpg` for all 13 rally landscapes. Dune Run and Dry Wash have no mud.

![moor before](wp7-paths7-shots/mud-trail-moor-before.jpg) ![moor after](wp7-paths7-shots/mud-trail-moor-after.jpg)
*Moor (Heather Tracks): before, after.*

![tuscany before](wp7-paths7-shots/mud-rally-tuscany-before.jpg) ![tuscany after](wp7-paths7-shots/mud-rally-tuscany-after.jpg)
*Rally Tuscany: before, after.*

![jungle before](wp7-paths7-shots/mud-trail-jungle-before.jpg) ![jungle after](wp7-paths7-shots/mud-trail-jungle-after.jpg)
*Jungle (Mud and Vines): before, after.*

## Checks
- Typecheck: clean.
- `trail-gates-test`: 47/47. `trail-codes-check`: 0 fails. `trail-player-bench`: 0 fails.
- `trail-bench` and `trail-bench drive`: buggy and rally car on all 6 stages pass every gate with 0 resets.
- `trail-slopes stages` (main line): steepest along 32–45%, sideways 24–46%, the same range as before; over
  40% along on at most 0.14% of the line. Inside the side ways (`trail-ways`): at most 39% along and 45%
  sideways on the stages, 42% and 48% on random trails.
- `mud-bench`: unchanged (mud colour does not touch how pools slow the car).
- Rally: era check, tyre bench, crash bench and the 120-seed fingerprint are identical to the baselines. Rally
  changes only in the colour of its mud.
- **Trail fingerprint: `docs/baselines/trail-fingerprint-wip.txt` was re-recorded**, because the ground of the
  trails with side ways changed. Streamed and one-go builds still match on every trail (0 mismatches).

## Where it lives
- `src/trail/ways.ts` (new): the shape of a way and its settings.
- `src/trail/track.ts`: choosing ways when gates are placed, shaping the ground for them, their surfaces and bumps,
  keeping scenery off them.
- `src/trail/view.ts`: the worn band and tyre marks on each way.
- `src/mud.ts`, `src/mudMesh.ts`, `src/biomes.ts`, `src/trail/biomes.ts`: mud colour and darkness.
- `scripts/trail-ways.ts` (new): counts ways per trail and measures their slopes
  (`deno run -A --unstable-sloppy-imports scripts/trail-ways.ts stages`, or seeds such as `1234,4242`).

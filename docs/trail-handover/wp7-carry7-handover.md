# Trail WP7 · cactus hits, and three trail features brought to rally

Branch `claude/trail-wp7-carry7-621c16`, from `trail/wp0`. Committed, not pushed or merged.

**Nobody has listened to any of the sounds yet.** Levels were only measured from offline renders.

## What changed, in plain words

### Cactus hits (trail and rally)
- **Sound:** now as loud and full as driving through a big bush, with a hard crack as the trunk gives way, the
  arms thrashing past and a thud when it hits the ground.
- **Fall:** it whips over in about a third of a second, bounces, gives a small second hop and settles.
- **Speed:** a cactus now costs about what a big bush costs. From 60 km/h you keep about 55-56, from 90 about
  81-82 (before: 44-48 and 64-70). Damage is as before (a small dent).

### Rally: jumps and landings
- Take-off clack and spring, then a landing thud with the suspension, a faint creak and a short engine dip.
- Tuned heavier and stiffer than the buggy: lower thud, tighter and shorter springs, less creak and rattle.
- About as loud as the trail's. Small hops over crests stay quiet (the car must be off the ground a bit longer).
- It replaces rally's old single landing thump. Rally keeps its own road noise and bump knocks, and gets none of
  the buggy's rattle, washboard or wind.

### Rally: ruts on loose ground
- Gravel, dirt and snow: where the road had long dark braking lines and worn corner lines, there are now short
  ruts and scuffs, and the painted lines are lighter. Tarmac keeps its black marks.
- Draw calls: about +2 (desert, 361 to 363 at one braking zone).

### Rally: soft bushes and cacti
- Bushes: you push through them, slowed a little, with the bush sound. This includes bushes that looked like
  bushes but stopped the car dead like a tree before, and the small scrub that had no effect at all before.
- Cacti: they tip over, as in trail.
- Trees, rocks, poles, walls and hedge barriers are as solid as before.

## Worth judging when you play
- Do the sounds sit right, especially the cactus against the bush, and a rally landing against a crash?
- Desert has a lot of scrub: with every bush now rustling and slowing a little, is that fun or tiring off road?
- Ruts: enough, or too many?

## Checks
- Typecheck: OK.
- Rally era check, tyre bench, crash bench and the 120-seed fingerprint: identical to `docs/baselines`. Nothing was
  re-recorded (the crash bench has no bushes or cacti in it).
- Trail bench and trail player bench: 0 fails. Off-road audio check: only the 3 known washboard failures.
- Offline sound levels (loudest half second): big bush -20.8 dB, cactus -20.1 dB, trail landing -16.1 dB,
  rally landing -17.2 dB; take-offs -28 to -29 dB for both.
- Browser: rally desert stage (Canyon Bloom) and endless rally desert load and run with no console errors; the car
  went through a bush and knocked a cactus over; ruts show before braking zones.
- Not checked: a real phone, snow ruts by eye, a rally jump heard in the game.

## How
| file | change |
|---|---|
| `src/trail/cactus.ts` | smaller speed loss, faster fall with two bounces; now used by rally too |
| `src/sound/offroad.ts` | new cactus sound; `TRAIL_RIDE` / `RALLY_RIDE` (one class for both cars) |
| `src/audio.ts` | rally gets `OffroadAudio` with `RALLY_RIDE`; old landing thump skipped |
| `src/wearRuts.ts` (new) | rally ruts, drawn with the trail's tyre-track code; hidden beyond about 130 m |
| `src/stageMesh.ts`, `src/endlessMesh.ts` | flag bushes soft and cacti knockable, register cacti, add ruts |
| `src/stage.ts`, `src/endless.ts` | `SHRUB_SOFT`; the scattered scrub is kept apart (`bushesNear`) so generation never sees it |
| `src/vehicle.ts` | also asks for `bushesNear` |
| `src/main.ts` | moves the falling cacti each step |
| `src/trail/track.ts`, `src/trail/view.ts` | one line each: the trail keeps its own scrub and tracks as they were |
| `scripts/trail-physics-bench.ts` | `bush` and `cactus` now measure the rally car too |

`src/trail/marks.ts` was not touched.

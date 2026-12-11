# WP5 off-road audio: hand-over (branch claude/trail-wp5-audio-37e2d2, not pushed or merged)

Files (all new): src/sound/offroad.ts, src/sound/offroadPreview.ts, offroad-audio.html (dev page, no vite.config change),
scripts/offroad-audio-check.ts.

## API (src/sound/offroad.ts)
- `new OffroadAudio(ctx: AudioContext, out: AudioNode)`: starts active.
- `update(dt, car, surfaceKind?)`: once per frame while driving. `Vehicle` fits `OffroadCar` as it is. `surfaceKind` only
  changes the thump tone; leave it out (each wheel's surface is used). Returns the OffroadFrame, or null when inactive.
- `setActive(on)`, `dispose()`, `events.reset()` (after a teleport), `voiceCount`, `maxVoices` (10; 6 at 24 kHz).
- Direct: `thump(s, tone?)`, `clunk(s)`, `landing(s)`, `levels(rattle, chatter, chatterHz, whoosh, speed)`.
- `OffroadEvents` (pure, no AudioContext): `update(dt, car) -> { events, rattle, chatter, chatterHz, whoosh }`; `OFFROAD_TUNING`.
- Volume, mute and ULTRA LOW come from CarAudio (the `out` bus and the context's sample rate). Nothing to pass.

## WP6 wiring
In `src/audio.ts` (CarAudio has no public ctx or bus, so it lives inside):
1. `import { OffroadAudio } from './sound/offroad';`
2. Fields: `private offroad: OffroadAudio | null = null; private offroadOn = false; private worldGain: GainNode | null = null;`
3. In `start()`, after `worldGain` is made: `this.worldGain = worldGain; this.setOffroad(this.offroadOn);`
4. Method:
   ```ts
   setOffroad(on: boolean): void {
     this.offroadOn = on;
     if (on && !this.offroad && this.ctx && this.worldGain) this.offroad = new OffroadAudio(this.ctx, this.worldGain);
     else if (!on) { this.offroad?.dispose(); this.offroad = null; }
   }
   ```
5. In `update()`: `this.offroad?.update(dt, car);`
6. In `update()`'s jump block, skip BOTH `this.world.thump(...)` calls when `this.offroad` is set, or landings and knocks
   sound twice. Rally has offroad null, so it behaves as today.
7. In `setActive(on)`: `this.offroad?.setActive(on);`
8. Method `resetOffroad() { this.offroad?.events.reset(); }`

In `src/main.ts`:
- `audio.setOffroad(trail)` next to `audio.setCar(...)` (lines ~227 and ~793), true for a trail run, false otherwise.
- `audio.resetOffroad()` in `resetToRoad()` (and any other `car.reset`), so a reset in mid-air gives no false landing.

## Headless check (60 fps; 30 fps is within a few counts)
| case | secs | thump | clunk | landing | chatter onsets | peak events/s |
| smooth road 60 km/h | 7.3 | 0 | 0 | 0 | 0 | 0 |
| whoops 12x0.5 m 60 km/h | 6.7 | 24 | 0 | 0 | 0 | 5 |
| big jump 2.6 m 90 km/h | 6.1 | 1 | 1 | 1 (0.9 s air) | 0 | 3 |
| washboard 4.5 cm 40 km/h | 12.7 | 0 | 0 | 0 | 1 | 1 |
| washboard 4.5 cm 60 km/h | 8.5 | 0 | 0 | 0 | 1 | 1 |
| rock garden 0.4 m 12 km/h | 13.0 | 21 | 3 | 0 | 0 | 5 |

## Not verified
Nobody has listened to it. Levels were only measured (offline render), so WP7 should tune by ear
(OFFROAD_TUNING and the gains in thump/clunk/landing/levels). Not tried inside the game or on a real TrailTrack.
Port 5179 was taken by another session; the demo was checked on 5191 (rally-http-alt).

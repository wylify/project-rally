# WP7: live tuning panel for the trail Baja Bug

Branch `claude/trail-wp7-tuning-panel-1aa2ba`, from `trail/wp0` at 7ba0d5e. Not pushed or merged.

## What it does

During a trail run, press **T**. The panel shows **Trail Baja Bug (tuning override)** where the rally
folders (Handling, Oversteer assist, Suspension, Engine & aero, and the rally reset and copy buttons) used to
be. Camera and Retro look stay. Every row is labelled in plain words and shows the default in brackets, e.g.
`front share of the drive (0 = rear only) (0.35)`. A row set away from its default turns orange. A change
applies to the running car at once, with no restart.

- **RESET TO DEFAULTS** puts every knob back and clears the saved overrides.
- **COPY VALUES** puts one line on the clipboard with only the changed knobs, for pasting into chat:
  `TRAIL TUNING {"frontDrive":0.2,"grip.sand":1.3}`. It is also logged to the console. Where the clipboard is
  refused (plain-http LAN address, some embedded views), a box opens with the line selected.
- **try: rear-engine starting point** is one click: 60 % weight on the rear wheels, `frontDrive` 0.2, pitch
  and yaw inertia ×1.1, and a nose that lifts a little in the air (`REAR_ENGINE_PRESET` in
  `src/trail/tuning.ts`). It is not the default.
- Overrides are kept in this browser (`localStorage` key `rally.trailTuning`, stored as
  `{note: "trail tuning override (T panel), not a record", overrides: {...}}`) until reset. They are never
  written into records, ghosts or settings.
- **TUNED** badge: an orange tag under the timer while the bug has any override.
- **Records:** a run driven with overrides at any point (set at the start, or changed during the run) is
  **not saved**: no best time, no ghost and no distance record. The results screen shows it as usual, with
  the previous best and an extra row, `TUNED CAR — NOT SAVED AS A RECORD`. Rally runs are never affected.
- The T panel stays keyboard and mouse only, as before. It is hidden on touch screens and has no gamepad
  control. Nothing changed there.

## The groups (how to tune)

| Group | What it does |
|---|---|
| **Engine & brakes** | Torque is the pull; redline is how far each gear revs. A higher final drive gives shorter gears: more pull up hills, less top speed. Brake force, bias and assist decide how well it stops on a descent. |
| **Grip** | Overall tyre grip, then grip *along* the tyre (drive and braking: climbing, launching, stopping) and *across* it (cornering) on their own. Per-ground multipliers: dirt/gravel/hardpack, sand, mud/peat, grass/undergrowth, snow. Rear cornering grip >1 keeps the tail behind you. |
| **Assists & steering** | Arcade helpers: turn assist, drift assist (and its slide angle and carve), stability assist, countersteer. Steering lock, lock left at speed, and steering speed. |
| **Drive split** | `frontDrive`: share of the drive to the front wheels (0 = rear only). Power understeer: how much the drive eats into front cornering grip. |
| **Weight & balance** | Mass. **Weight on the rear wheels (%)** moves the centre of mass back (50.7 % as built). Centre-of-mass height. Pitch & yaw inertia: higher makes it lazier to rotate, on the ground and in the air. |
| **Suspension** | Spring rate, bump and rebound damping, travel (rest length, which also sets ride height), anti-roll, body rocking damping, bump stop (length, stiffness, rebound, progression), and landings (`landingSpeed`: a slam faster than this knocks the car; `landingSoak`: how much of it is soaked up). |
| **Air** | Throttle/brake pitch in the air and the fastest it can turn. **Nose drift**: the nose rises (+) or drops (−) by itself in the air, the "heavy rear" feel. **Steering rolls in the air.** Air gravity: higher gives shorter, flatter jumps. |
| **Stability** | Rollover trip (0 = can't roll), roll centre (higher = less lean), spring guard (1 = springs never fling a corner out on a tilt). |

### What to try first

- **Can't climb a steep hill:** first *drive & brake grip (along)* 1.2–1.4, or the ground's own multiplier
  (sand and mud first). Then *final drive* up by about 1 (shorter gears), then *engine torque* +80 to 120.
  Careful with `frontDrive`: on its own, 0.2 *loses* climbing (bench below). With the rear-engine preset,
  weight back makes up about half of that.
- **Too twitchy:** *steering speed* down (3.8 → 3), *stability assist* up (0.38 → 0.6), *rear cornering
  grip* up a little (1.08 → 1.15), or *pitch & yaw inertia* 1.2. If it is the tail stepping out under power,
  *drift assist* down.
- **Lands nose-first:** *nose drift in the air* +0.3 to +0.6, or *throttle/brake pitch in the air* up (1 →
  1.5) and hold the throttle in the air. *Weight on the rear* up also helps, slightly. If the landing hurts,
  raise *landing soaked up*.

## Checking a change without driving: `scripts/trail-tune-bench.ts`

Paste the COPY VALUES line:

```bash
deno run -A --unstable-sloppy-imports scripts/trail-tune-bench.ts 'TRAIL TUNING {"frontDrive":0.2}'
```

It compares the bug as built against the tuned bug on: climbs (dirt, sand, mud at 30 % and 45 %, 10 s from
10 km/h), braking down a 40 % slope, a jump at 75 km/h (throttle held, and off), and a 70 km/h slalom. With no
argument it runs the rear-engine preset. Results from this session:

| | as built | `frontDrive` 0.2 | rear-engine preset | `driveGrip` 1.3 + sand 1.3 | `airNose` 0.5 + `airRoll` 1 |
|---|---|---|---|---|---|
| climb sand 45 % | 108 m, 73 km/h | 73 m, 45 | 84 m, 49 | 140 m, 74 | same |
| climb mud 45 % | 122 m, 76 | 86 m, 50 | 100 m, 70 | 148 m, 81 | same |
| brake down sand 40 % | stops in 11 m | 11 m | 10 m | 8 m | same |
| jump, throttle held: nose at touchdown | +9.8° | same | +13.0° | same | +13.8° |
| jump, off throttle | +0.1° | same | +3.7° | same | +5.3° |
| slalom: peak yaw / slide | 54°/s, 6.5° | 50, 6.6 | 50, 6.7 | 54, 6.3 | same |

Measured in the game: with the preset, the static rear share is 60.2 % (wheel loads 1.8, 1.9, 4.7, 4.7 kN
accelerating at 100 km/h). The drawn body stays on its wheels while the physics centre moves.

## Code

- `src/trail/tuning.ts` (new): the knob list (`TUNE_GROUPS`), `TrailTuning` (values, defaults, apply, set,
  reset, preset, copy text, storage), `REAR_ENGINE_PRESET`, and `groundClass` (which ground a surface counts
  as: grass words first, then `tires.classify`).
- `src/vehicle.ts`: four new params, all neutral by default: `driveGrip` 1, `sideGrip` 1, `airNose` 0,
  `airRoll` 0. There is also `Vehicle.surfaceGrip` (null = none) and an optional `VehicleGeometry.boxZ` (body
  box moved with the centre of mass). Every new path is skipped, or is an exact ×1 or ÷1, at the defaults.
  `airRoll` uses `airPitchRate` as its rate cap.
- `src/trail/vehicle.ts`: `BUGGY_GEOMETRY.top` 1.25 → 1.3 (task 4: the roof lamps and rack reach 1.27, so
  a roll onto the roof now lands on them). `makeRallyCar` clears `surfaceGrip`.
- `src/main.ts`: `trailTune.apply(car)` after `makeBuggy`, the panel folder and its show/hide switch
  (`syncTuningPanel`), the TUNED badge, `runTuned` and the not-banked branch in `finishTrail`, and the drawn
  body offset (`trailTune.bodyOffset`) when the centre of mass is moved. `mode.ts` is untouched:
  `bankTrailResult` is simply not called for a tuned run.
- `index.html`: the badge, and CSS for the panel only while the bug is in use (wider, scrolls, orange
  changed rows). The rally panel keeps its old look.

Weight on the rear and centre-of-mass height move the wheel mounts and body box around a new centre; the
model is drawn at the old one. The obstacle side-push still uses a centred box, which is a small error when
the centre is moved. Gear spacing is not exposed: the gear ratios are a shared constant. There is no "rock"
ground knob: the trail grounds are hardpack, gravel, sand, peat, red mud, undergrowth and snow, and rock
gardens are obstacles.

## Checks

- Rally: era-check, tire-bench, crash-bench and the 120-seed fingerprint are all byte-identical to
  `docs/baselines`.
- Trail fingerprint (24): 0 streaming mismatches, byte-identical to `docs/baselines/trail-fingerprint-wip.txt`.
- `scripts/trail-bench.ts`: byte-identical. `scripts/trail-physics-bench.ts`: byte-identical with the old roof
  top. With the new roof top only the C4 roll rows move (buggy energy gained, 100 km/h left roll: 4.7 → 2.0
  J/kg; travel ±2 m).
- Browser (trail Dune Run): T panel opened, `frontDrive` 0.2 and sand ×1.3 typed in and applied live (orange
  rows, TUNED badge, stored), rear-engine preset, a 5 s drive, COPY VALUES (the console line above; the
  pane's clipboard was refused, which led to the fallback), RESET (all back, storage cleared, badge off). On a
  rally stage the T panel shows exactly its old folders.

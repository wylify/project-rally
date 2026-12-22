# People step aside, onsen sounds, "ONSEN TOWN"

Branch `claude/knock-kei-06c159` (on `biomes/wp0` 86c624f). Not pushed or merged.

## What the player gets

- Nobody hops or vanishes: 5 m/s at most, with a run-up and a pull-up.
- Onsen guests take cover early (about 3 s before the car could be there): in through the front of the house behind
  them, or across a footbridge to the far side. They come back a moment after it has gone. Guests already across the
  creek from the road stay put. A guest with neither is not placed (none so far on the three streets tried).
  They go in through whatever part of the front is nearest, not necessarily the door.
- Spectators step off the line the car is taking, never toward the road.
- Some guests stroll. Looks only: no colliders, no change to the car or stages.
- Onsen street: creek water, wooden sandals, a rare temple bell (which replaces the church bell in east-Asian lands).
- "ONSEN TOWN" for a pace note of kind `onsen`: voice and a tag beside the current call, only into a gap.

## Where

`peopleAside.ts` (logic, no three.js; `refuge`, `coming`, `plan`), `peopleDraw.ts`, `onsenPeople.ts` `Guests`,
`nipponStreet.ts` `strollers`, hooks in `stageMesh.ts`, `endlessMesh.ts`, `knock.ts`, `main.ts`,
`sound/trackside.ts`, `scripts/people-sim.ts` (one stage per run, about 30 s; run stages side by side).

## Sound levels (of the effects volume, at full nearness)

`LEVEL` in trackside.ts: water 0.055 + 0.025 (two noise bands), sandals 0.135 into a narrow filter for 50 ms, temple
0.05 per partial (four partials, up to 7 s). For scale: the crowd's murmur is 0.22 + 0.11. Nobody has listened to
them yet.

## Checks

`people-sim` drives the street's real guests and the stage's spectators: 30/80/150 km/h at 30 and 60 fps, centre,
edges, on the walks, weaving, straight at people, creeping and reversing. The car keeps out of houses and the creek.

| Stage | Frames overlapping | Fastest | Single-frame moves | Hides |
|---|---|---|---|---|
| sakura-oldtown | 0 | 5.0 m/s | 0 | 0 |
| sakura-yukiakari | 8 (2 runs) | 5.0 m/s | 0 | 0 |
| touge-kohaku | 0 | 5.0 m/s | 0 | 0 |
| forest-autumn | 1 (1 run) | 4.4 m/s | 0 | 0 |

The 9 frames left are all spectators on open ground, with the simulated car driving through the crowd. Guests: 0.

tsc clean, era2-check 6 fails 0, era2-fixed verify all match, crash-bench and trail-fingerprint identical, era-check
bad 0 moved 0, town-audit 2 faults 0 except one creek pit (seed:28, sample 2828, 0.44 m), which biomes/wp0 has too.

In the browser at 59 fps, no errors: Yukemuri Old Town at noon, Yukiakari on a snowy winter night.

## Not verified

- The sounds by ear; the voice.
- Phones.
- A guest seen going in at a house front up close (watched only from the road, in passing).
- Endless guests, trail mode, the footbridge guests in the game.
- The spectators' old colliders stay where they stood: a car driving into a crowd still hits something where the
  person was, as before.

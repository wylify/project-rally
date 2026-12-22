# People step aside, onsen sounds, "ONSEN TOWN"

Branch `claude/knock-kei-06c159` (on `biomes/onsen-wave1`). Not pushed or merged.

## What the player gets

- Spectators (every stage, endless) and onsen guests see the car coming, get off its path (away from the road,
  else along the wall or tape), and walk back after it has gone. Some guests stroll. Looks only.
- Onsen street: running water near the creek, wooden sandals near guests, a rare deep temple bell. In Japan (and the
  other east-Asian lands) the hall by the road now tolls that temple bell instead of the church bell.
- "ONSEN TOWN" for a pace note of kind `onsen`: voice and a tag beside the current call. It waits for a gap before
  the next uncalled corner and is dropped if none comes.

## Where

`peopleAside.ts` (logic, no three.js), `peopleDraw.ts` (instances / vertex runs), `onsenPeople.ts` `Guests` (one mesh
per stretch, +1 draw call each), hooks in `stageMesh.ts`, `endlessMesh.ts`, `knock.ts` (forget / clear / reset),
`main.ts` (update, `callOnsen`), `sound/trackside.ts`, `stage.ts` (only `'onsen'` added to the note kind: keep one on
merge), `scripts/people-sim.ts`.

## Sound levels (of the effects volume, at full nearness)

`LEVEL` in trackside.ts: water 0.055 + 0.025 (two noise bands), sandals 0.135 into a narrow filter for 50 ms, temple
0.05 per partial (four partials, up to 7 s). For scale: the crowd's murmur is 0.22 + 0.11. Nobody has listened to
them yet.

## Checks

`people-sim` (sakura-oldtown, sakura-hanami, forest-autumn; 30/80/150 km/h, on the road, edges, verges, weaving,
straight into people, creeping and reversing): 0 frames with anyone overlapping the car. Its guests are stand-ins laid
along the paved street, not the mesh's own. On an onsen street, a car hugging the edge or leaving the road still moves
some people in one frame (a visible hop), about 2 per run along an edge, far more when weaving through the house fronts;
with nowhere to go at all they are hidden until it has passed (rare).

tsc clean, era2-check 6 fails 0, era2-fixed verify all match, crash-bench and trail-fingerprint identical, era-check
bad 0 moved 0, town-audit 2 faults 0, creek faults 0.

In the browser (no game errors): Yukemuri Old Town, Autumn Woods (crowd behind tape), endless Sakura (spectators).

## Not verified

- The sounds by ear; the voice (speech was stubbed in the test, with a temporary note).
- Frame rate and phones. Guests in endless mode (the endless road tried had none). Trail mode. Night, rain, winter.
- A creek footbridge guest with a car at the bridge.
- The spectators' old colliders stay where they stood: a car driving into a crowd still hits something where the
  person was, as before (physics was to stay as it was).

# Mud pools — hand-over

Muddy patches now appear in both rally and trail mode. They slow the car a
bit (like a water splash, but thicker), throw brown clods, leave darker tyre
prints for a while after, cake the lower body of the car and make a wet,
sucking sound. Nothing breaks: mud never damages the car.

## How it works, in plain words

- **One shared system** (`src/mud.ts`). Every landscape says how muddy it is
  with one line. The game then scatters pools along the route when the stage
  is built: in dips of the road, on the verges, and in trail mode also on the
  worn line, beside it (so you can choose to go round) and in low spots on
  open ground.
- **Where mud never goes:** desert, beaches, islands, snow and ice, towns,
  tarmac (on the road itself), bridges, tunnels, water crossings, jumps and
  their landings, starts and finishes, and — in trail mode — gate mouths,
  gantries and the run-up to jumps, kickers and drops.
- **Weather matters.** In rain there are more pools, and they are bigger and
  deeper. In dry weather they are fewer, smaller and firmer. In rally, the
  builder's PUDDLES setting also controls mud: NONE means no mud.
- **Its own dice.** Mud uses its own random numbers, so the road, scenery,
  gates and everything else come out exactly as before.
- **Driving.** In a pool the tyres grip less, roll much harder and are
  dragged back more the faster you go. The deeper the pool, the stronger.
  The trail bug (tall tyres, high ground clearance) feels it about a third
  less. MUD tyres are the right choice for mud pools; nothing else about tyre
  advice changed.
- **Looks.** All the pools of a stage (or of a streamed piece of trail) are
  drawn together as one thin layer on the ground, so they cost almost
  nothing. They are darker than the ground, with two ruts, churned lips,
  clods and a wet shine in the deep middle. Clods fly from the wheels, the
  tyres leave fading brown prints for about 15 m after, and mud climbs up the
  car the longer and faster you go through. It dries off slowly and is
  washed off at every start and service.
- **Sound.** A wet squelch going in, then a low sucking churn while the
  wheels are in it.

## Adding mud to a new landscape

Add one line to the landscape in `src/biomes.ts` (rally) or
`src/trail/biomes.ts` (trail):

```ts
mud: { amount: 3, color: 0x4a3a28, depth: 0.24 },
```

- `amount` — pools per kilometre in soaking weather (about half that when dry).
  1 is a few, 3 is a muddy landscape, 7 is the jungle trail.
- `color` — the colour of the mud (dark, earthy).
- `depth` — the deepest a pool gets in metres (0.16 shallow, 0.3 deep).

Leave it out and the landscape has no mud. Sand or snow roads and
ground get none automatically, whatever the line says.

## The numbers

**Speed lost through an 8 m pool, 0.25 m deep** (holding the throttle):

| car   | 40 km/h | 70 km/h | 100 km/h |
|-------|---------|---------|----------|
| rally | 31 %    | 22 %    | 19 %     |
| bug   | 24 %    | 15 %    | 13 %     |

A shallow pool (0.12 m) at 70 km/h costs 11 % (rally) and 8 % (bug).
Coasting downhill through a jungle pool in the game: 75 → 64 km/h.

**Stuck?** From standing in the middle of the deepest pool on a 20 % slope,
full throttle gets the rally car out in 3.1 s, the bug in 2.5 s. On the flat
it never stops dead.

**How many pools** (per km, dry / rain), rally stages: forest 1.5 / 2.6,
farmland 2.8 / 4.0, jungle 2.5 / 4.9, cloud forest 2.1 / 4.3, moor 2.1 / 2.7;
coast, alpine and sky ridge only a few; none in desert, beach, islands or
any winter stage. Trail stages (in their own weather): Mud and Vines about 27
pools, Heather Tracks 16, High Pasture 6, Rock Garden 2, Dune Run and Dry
Wash none.

**Phone performance** (draw calls at phone size, HIGH graphics, mud shown
vs hidden): rally stage +1 (of about 205), rally endless jungle +0–3 (of
about 256), trail jungle +0–2 (of about 106), trail moor +0–2 (of about 50),
desert trail +0. On ULTRA LOW, trail jungle +1–2 (of about 65). Trail stays
well within its budget against rally desert; the desert trail is unchanged.

## Checks

- Rally: era check, tyre bench, crash bench and the 120-stage fingerprint are
  all identical to their baselines (`docs/baselines/README.md` says why).
- Trail fingerprint: re-recorded with one new mud column; every older column
  is unchanged and streamed and one-go builds match on every trail.
- Trail gates 47/47; trail bench: every gate on all 6 stages, 0 resets;
  player bench 0 fails; recovery test only the one known High Pasture steep
  bank case; off-road audio only the 3 known washboard cases.
- `scripts/mud-bench.ts` prints the speed and restart tables above.

## Screenshots

In the shared notes folder, `mud-shots/`:

- `rally-jungle-rain-pool-side.jpg` — the rally car in a jungle pool in rain,
  brown spray.
- `rally-jungle-rain-pool-ahead.jpg` — a pool on the road ahead, ruts and shine.
- `rally-car-mud-coat.jpg` — mud caked on the lower body and wheels.
- `trail-jungle-pool.jpg` — a jungle trail pool across the worn line.
- `trail-moor-bog.jpg` — a dark peat bog beside the moor track.

## Where the code is

- `src/mud.ts` — the landscape settings, placement, the fast lookup, how mud
  feels to drive.
- `src/mudMesh.ts` — how the pools look, the prints, the spray and the coat.
- `src/stage.ts`, `src/endless.ts`, `src/trail/track.ts` — where each kind
  of road puts its pools (and where it never does).
- `src/vehicle.ts` — the drag and the sinking in.
- `src/sound/world.ts` — squelch and churn.

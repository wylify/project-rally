# Town layout 3: alpha4 playtest (streets, grades, flights, gates)

Branch `claude/town-layout-2-d85b71`, on top of `biomes/wp0` (`97d125e`, merged fast-forward).
Shots: `town-layout-3-shots/`, taken on the playtest seeds (Momiji Sprint `touge-momiji` and
Snow Country Touge `touge-snow`, fixed stages, noon clear, before = `97d125e`).

## 1. Side streets are real ground (playtest 35)

Streets, junction aprons, car parks and yards used to be boxes and draped quads over a ground
the car never saw. Now the town **carves the height grid**.
- `src/townGround.ts` (new) plans each street's level and builds **floors**:
  - the street carriageway, its pavements and a 3.6 m band past them;
  - the junction apron, blended from the road's level;
  - drivable plots (parking, yard, empty): the pad, and its ramp down to the front;
  - the forecourt in front of other plots.
- `floorSets` writes those heights into the grid cells. The road (its half-width + 0.6 m) is
  never touched, nor the hill a rock shed leans on (`byShed`).
- Stage: in `layFabric()`, before the colliders. Endless: per stretch in `layFabricStretch`. The
  heights go into `townGround` and the tiles under them rebuild (`heightsDirty`, `version++`).
- `H.chk` (the worst gap between the drawn street and `heightAt` along every kept street) is
  0.19 m, and that only at the apron's first metre, which is draped on the ground anyway. It was up
  to 9 m before (Snow i 510).
- Streets, aprons and asphalt lanes are now drawn in **the road's own tarmac**:
  - the same texture (`roadTexture(seed+1, roadKind)`), gain, sheen and gloss;
  - the same vertex colour (roadColor/roadColor2 noise, leaves);
  - draped on the ground with the road's lift.
  - The apron starts 0.4 m inside the road edge, so there is no seam or step.
  - One mesh per stretch (`Kit.tar`): **+1 draw call**.
  - Street paint is a small mesh of its own (`Kit.paint`, +1 draw call), drawn over the tarmac.
- A dropped street is not `townFront` any more, so the plots there get their own front.
- Pad walls of drivable plots no longer collide, so the car can drive onto a car park.

Shots: `1-snow-street-look-*`, `1-2-snow-long-street-*`.

## 2. Gradient cap, cut and fill walls, or no street (36, 39, 40)

- A street's level climbs at most 12 % a metre (`STREET_GRADE`), following the mean ground.
- Past the junction, where the land beside the street is more than 3 m (`WALL_MAX`) off the
  level, the street ends there.
- Under 18 m (`MIN_RUN`), the street is dropped. Its colliders, closure and houses go too.
- Along a kept street:
  - **cut walls** at the edge of the carve band go up to the land;
  - **fill walls** go down to it, with a 0.75 m parapet where the fill is over 0.9 m.
- The end closure and the end house sit at the street's planned end.

What this does to the streets, per land over the era-2 fixed stages:

| Land | Streets | Dropped | Shortened | Cut off |
|---|---|---|---|---|
| ironworks | 8 | 0 | 0 | 0 m |
| docks | 11 | 0 | 0 | 0 m |
| touge | 14 | 5 | 7 | 296 m |
| sakura | 10 | 0 | 3 | 128 m |

Momiji Sprint's two streets (i 262, i 2062) are both dropped: they ran up a 30 % hillside.

Shots: `2-momiji-steep-street-*` (35/36) and `2-snow-steep-street-*` (40, i 640).

## 3. Every flight lands (38)

Audit (`scripts/_tmp_flights.ts`, deleted) over the 12 era-2 fixed stages:
- **Link flights:** of the 338 link flights between plots, the 291 that don't touch a paddy end on
  a pad's level. Paddy fields have their own bund, so the 47 into paddies are left as they were.
- **Front flights:** these went down from a plot to the level at the plot's front edge. The
  forecourt falls on toward the kerb, so the bottom step stood 0.3–0.45 m in the air on nearly all
  566 front flights. Now the flight is measured to where its foot really lands (two passes) and steps down
  to that.
  - The ones still flagged are 0.2–0.25 m _under_ the ground at the foot, meaning the bottom step
    is a little sunk. That is fine.
- **Shrine steps on slopes** (`nippon.ts`, the slope shrines):
  - The top used to be forced 1.6 m over the foot, even where the slope was lower, so it hung in
    the air.
  - Now the top is the ground + 0.2. A slope that does not rise 1.6 m gets no flight.

Shots: `3-momiji-front-flight-*` (Momiji i 101).

I could not find the exact flight from shot 38 (the onsen with the roofed gate) on Momiji Sprint.
It was most likely a front flight or a slope shrine, and both are covered above.

## 4. Gates clear of everything (gates on flights)

`gateClear` (`townKit.ts`) tests a gate's footprint (pillars, beam span, roof, +0.25 m) against:
- every building, solid prop and tree of the plots near it;
- poles and link supports, and the ends of step flights;
- parked cars and spot cars;
- the gates placed before it.

A blocked gate is skipped. It covers:
- **the shrine torii in a fence** (both): the fence gap stays, open;
- **the kabukimon** (the roofed wooden gate);
- **the torii at the foot of a link flight** (`stepsExtras`);
- **the torii at a slope shrine's foot** (`nippon.ts`): tested against `free()` and the fabric;
  if blocked, the shrine is not placed.

Fence gates on the fixed stages, kept/all:

| Stage | Kept/all |
|---|---|
| touge-momiji | 6/6 |
| touge-shrine | 6/7 |
| touge-snow | 14/15 |
| sakura-hanami | 30/31 |
| sakura-lanes | 15/17 |
| sakura-paddies | 34/35 |

## Files

- Owned:
  - `townGround.ts` (new)
  - `townKit.ts` (`StreetRun` use, `streetEndAt`, `drivable`, `gateClear`)
  - `townKitMesh.ts` (tarmac, street walls, junction, paint)
  - `nipponLanes.ts` (tarmac lanes, street houses on the planned run)
  - `townFront.ts` (flight foot)
  - `nipponMesh.ts` (gate tests)
- Shared, small edits:
  - `fabric.ts`: `Street.run`, `StreetRun`, `townFront` skips dropped streets.
  - `stage.ts`: plan streets and carve the floors in `layFabric()`, ~15 lines.
  - `endless.ts`: the same per stretch, plus the `townGround` override in `ensureHeights`, ~30 lines.
  - `nippon.ts`: the slope-shrine top and its torii test, 9 lines.
- No steam, particle or onsen code was touched.

## Determinism

- No RNG draws were added or reordered. Everything new is geometry from what was already rolled.
- The old 16 landscapes are untouched: the carve runs only where `biome.family` is set.
- Era-2 fixed stages that change: all 12 have towns and change in their ground, streets and
  flights. Momiji Sprint and Snow Country Touge are the most visible, losing 2 and 4 streets.

## Checks

- tsc: clean.
- `era2-check.ts 6`: fails 0. An earlier fail, a rock shed losing its hill to a carve, was fixed
  by `byShed`.
- `era2-fixed.ts verify`: all match their seeds.
- `era-check.ts`: identical to `97d125e`.
- crash-bench and trail-fingerprint: identical to `docs/baselines/`.
- Fingerprint 120, temp copy (endless on `BIOMES[k % 16]`), before vs after: only the 12 era-2
  fixed stages and 4 builder seeds on era-2 biomes (B17–B19) differ. Old landscapes and endless
  runs are byte-identical.
- `town-audit.ts 4`: street mouths off ground: touge 0, sakura 1. Cars hit: 3 people in
  ironworks (`seed:8019`), none elsewhere.

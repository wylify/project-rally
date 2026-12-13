# Town layout 4: alpha5 playtest (flights, street surfaces, roadside clashes, konbini)

Branch `claude/town-layout-2-d85b71`, on top of `biomes/wp0` (`7060a9c`).
Shots are in `town-layout-4-shots/`. They were taken on the fixed stages at noon, clear; "before" is `7060a9c`.

## The audit (`scripts/town-audit.ts`, new second half)

The town meshes are built headless. `scripts/_headless.ts` is a stand-in canvas, used by audits only.
While they build, the drawing code logs every flight and every thing near the road (`townLog` in `townKit.ts`).

- **Flights:** plot-front steps, stairs between plots, slope-shrine steps and footbridge stairs.
  - Both ends must be within 5 cm of what they serve: a pad, a paddy's bund, a forecourt as drawn, or the ground (`walkedAt`).
  - No end corner and no side may stand in the air.
  - Footbridge stairs stand on columns, so their sides are not checked. Their deck end is the deck.
- **Clashes:** gates, flights and footbridge feet are checked against:
  - guard rails, walls and fences;
  - posts, bales and people;
  - chevrons, boards and tape posts;
  - the fabric's poles;
  - each other.
- Run it with `deno run -A --unstable-sloppy-imports scripts/town-audit.ts 4`. It audits 4 seeds per land plus the fixed stages.

Results:

| Land | Before | After |
|---|---|---|
| Touge (1 seed + fixed) | 443 | 0 |
| All lands (4 seeds + fixed) | — | 0 |

## 1. Flights meet what they serve

- **Front steps**
  - The foot is read where the flight really ends.
  - The blocks go down to the lowest ground under the whole flight, so no side hangs where the forecourt falls away sideways.
  - At most 12 m wide. A 55 m flight on an ironworks plot ran into a hall wall.
  - Skipped where a footbridge's stairs come down in front of the plot, where the flight would come down inside a hall or rock shed over the road, and where it needs more depth than the forecourt has (it would run onto the kerb).
- **Stairs between plots**
  - The sides go down to the lower pad or the ground under each step.
  - Ends on a paddy land on its bund (`BUND_H`, 0.34 m).
  - Stairs that would cross a footbridge's stairs are not built.
- **Slope-shrine steps**
  - The top lands on the slope (+2 cm). It used to be +20 cm.
  - The cheeks go down to the slope.
- **Footbridge stairs**
  - The foot lands on a forecourt where one runs under it, else on the ground.
  - A concrete plinth goes down to the lowest corner.

## 2. Side streets follow the road's surface

- A street takes what the road is made of at its mouth, where the stage changes surface (`roadKindAt`, e.g. gravel or sand sectors). Otherwise it takes the landscape's own road, which can now be snow, gravel or hardpack, not only tarmac.
- It uses the road ribbon's texture and colours (`ROAD_LOOK`, the same as stageMesh's `kindMat`), the same fbm colour noise, and the same junction apron. So there is no edge or colour jump at the mouth.
- Lines are painted only on tarmac streets.
- Each extra surface in a stretch costs one draw call. Today no era-2 fixed stage has surface changes, so nothing there changes look; builder stages with surfaces will. No shot.

## 3. Things near the road keep clear

- `townKeeps` (`townGround.ts`) marks ground as kept in the fabric index (`FabricIndex.keep`). It covers:
  - every front plot's flight or ramp down to the kerb;
  - every fence gate;
  - every stairway between plots, including the torii at its foot;
  - both stairs of every footbridge.
- Guard rails (`railAlong`), bales and chevrons already skip `covers()`, so they now keep off this ground. Crowds, tape posts and boards in era-2 lands now check it too (stage.ts).
- `clearPoles`:
  - seats every pole on the carved ground (the wires follow);
  - moves a pole standing on kept ground along the road (up to 14 m) to the nearest clear spot.
- Shots: `3-snow-footbridge-rail-*` (Snow Country i 1422, the scene of shot 49). Before, the guard rail ran into the stairs (to i 1421); now it stops at i 1411. At i 545 it now starts at i 559 instead of i 550.

## 4. Konbini

Agreed with japan-towns-2: they draw the facade (`kon`, `konbiniFront`), and this branch places the lots. See `town-layout-konbini-reply.md` in the notes folder.

- **Standalone** (`nipponLayout.ts konbiniLot`, own salt): a front-row town car park can become a konbini.
  - Deep plot: a flat-roofed store across the back, the 1.2 m strip in front of its glass left free, then painted bays with wheel stops, cars nosed in, and bollards.
  - Wide, shallow plot: the store to one side, bays beside it.
  - Small plot: the store with a line of bollards and no bays ("not always").
- **Ground floor:** one `apart` unit on a dense front plot gets `kon` (own salt, about 30 %). japan-towns-2 draws its store front once merged.
- **After merging japan-towns-2:** call `konbiniFront(out, store, seed, 1.1)` in `konbiniLot`. Until then the existing konbini drawing is used.

Counts on the fixed stages:

| Stage | Standalone stores | With bays |
|---|---|---|
| touge-momiji | 2 | 0 |
| touge-snow | 2 | 0 |
| sakura-lanes | 2 | 1 |

Ground-floor stores: one each on momiji, snow, hanami and lanes.

Shots: `4-lanes-konbini-bays-*` (sakura-lanes i 2556) and `4-snow-konbini-small-*` (Snow Country i 1387).

## Files

- **Owned:** `townGround.ts`, `townKit.ts`, `townKitMesh.ts`, `townFront.ts`, `scripts/town-audit.ts`, `scripts/_headless.ts`.
- **Shared, small edits:**
  - `stage.ts`: keeps and `clearPoles` after the carve; crowd, tape and boards skip kept ground (era-2 only).
  - `endless.ts`: the same per stretch.
  - `fabric.ts`: `FabricIndex.keep`.
  - `nippon.ts`: slope-shrine top, ground for its cheeks.
  - `nipponSites.ts`: shrine cheeks down to the ground, logging.
  - `nipponMesh.ts`: footbridge foot and plinth, gate logging, `lotMarks`.
  - `nipponLayout.ts`: `konbiniLot`, ground-floor `kon`, prop kinds `bays` and `bollard`.
- No steam, particle, house-look, temple, torii-look, reflector or sign code was touched.

## Determinism

- No draws were added to old streams. New choices use new salts (`KONBINI_SALT`, `KON_FLOOR_SALT`).
- Old landscapes have no fabric and never reach this code.
- Era-2 fixed stages that change: all 12. Their poles move, and their rails, bales, crowds and flights change.

## Checks

- tsc: clean.
- `era2-check.ts 6`: fails 0.
- `era2-fixed.ts verify`: all match their seeds.
- `era-check.ts`: identical to `7060a9c`.
- crash-bench and trail-fingerprint: identical to `docs/baselines/`.
- Fingerprint 120, temp copy (endless on `BIOMES[k % 16]`), before vs after: identical on every row. The town changes are drawing, poles, rails and props, which the fingerprint does not hash; the ground is unchanged.
- `town-audit.ts 4`:
  - flights and clashes: 0 faults in every land;
  - cars hit: 0;
  - plot faces and street mouths: as before.
- Item 1 has no screenshot pair. The paddy-end flights are low and didn't show clearly; the audit numbers stand for it.

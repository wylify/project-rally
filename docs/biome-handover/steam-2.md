# Steam and smoke, second pass

Branch `claude/steam-2-72bb56` (from `biomes/wp0` 97d125e). Not merged, not pushed.

The onsen's flat pale "cards" (icosahedra) and the industrial lands' prism puffs are replaced by one plume
renderer, `src/plume.ts`, built on the trail smoke gate's technique (`trail/smoke.ts`): one instanced
camera-facing ribbon per plume, widening and bending down wind, with a soft lumpy texture churning up it.

## How it works

- All motion is in the vertex shader (`uTime`): no per-frame CPU work (`Nippon.tick`'s and `tickSmoke`'s
  matrix updates are gone). One draw call per stretch per module, as before.
- Lit as a round body by `uSunDir` / `uSunColor` / `uAmbient`, backlit edges toward the sun, haze and cloud
  like the land. Steam takes less of the light's tint than smoke, so it stays white. After dark a warm
  under-light (`glow`) catches the lower part.
- Temperature: `Biome.airTemp` (set in `applyConditions`, blended in `blendLook`) → `setPlumeAir`. Cold air
  makes steam denser and taller; smoke is unaffected.
- Range per plume (`far`): house chimneys 260 m, onsen 320 m, vents 500 m, stacks 900 m, skyline 1500 m.
- Below HIGH graphics: one texture read instead of two, fewer strands (no second ribbon on big chimneys and
  cooling towers, half the low bank over the yubatake).
- The puff texture is made in code (`DataTexture`, no canvas), tiling both ways.

Sources: onsen (`Nippon.onsen`: inn bath houses, bathhouse roofs, yubatake fields with a low bank over the
troughs, roadside vents) and `industrySky.ts` `plumesOf` (house chimneys, stacks, skyline chimneys, cooling
towers, vents, flare wisps). The flare flame itself and the Fuji/cloud code are unchanged.

`Nippon.onsen` draws from its stretch generator in the same order and number as before (mirrors, chevrons and
fringe dressing after it are unmoved); extra variation comes from the values already drawn.

## Screenshots (`steam-shots/`, `before-*` = 97d125e, `after-*` = this branch, same seed, spot and camera)

| Shot | Where |
| --- | --- |
| momiji-day / dusk (fog, sunset) / night | `touge-momiji`, yubatake by sample 1999 |
| onsen-day | `seed:8019+B19E2`, warp 917 |
| chimney-day / dusk / night | `seed:4+B16E2`, warp 1800 |
| tower-day | `seed:4+B16E2`, warp 2300, skyline cooling tower |

## Draw calls (whole frame, before → after)

| View | Before | After |
| --- | --- | --- |
| momiji day / dusk / night | 243 / 172 / 234 | 243 / 172 / 234 |
| onsen day | 123 | 123 |
| chimney day / dusk / night | 165 / 168 / 161 | 166 / 166 / 159 |
| cooling tower | 178 | 178 |

Triangles are about the same or slightly lower (24 per plume).

## Checks

tsc clean; `era2-check 6` fails 0; `era2-fixed verify` all match; `era-check` bad 0, moved 0; crash bench and
trail fingerprint identical to `docs/baselines/`.

## Open

- Not measured on a phone. Overdraw grows with plume size; a cooling tower seen close fills much of the screen.
- The ribbons are flat planes: where a wall or roof cuts through one, the cut is a straight line (rarely seen,
  the sources sit above roofs and troughs).
- Wind direction is fixed (east by a bit south), not tied to the weather.
- LOW was checked by eye on one yubatake view only.

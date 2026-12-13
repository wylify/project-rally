# roadside-3: rail ends and reflectors (warning signs NOT done)

Stopped early on a usage limit.

## Done
- `src/railTrim.ts` (new): terminals (rounded armco nose, striped panel on a post) at both ends of every non-hedge rail, reflectors every 4 m (Japan: white posts with orange reflectors every 6 m). Europe red/white, Japan and industrial yellow/black. No collisions, no random rolls.
- Night glow: `GB.glow` (aCell + 16) and `retroMaterial({ retro })` in `retro.ts`; rally chevron boards use `retro`.
- Rock shed mouths and wall reflectors (`nipponRoad.ts`), quay studs, bollard bands and end markers (`industryMesh.ts`), footpath rail end caps (`nipponFixtures.ts`).
- Small edits: `structures.ts` (call in `addRail`), `endless.ts` (`railJoins`, no terminals at piece cuts), `stageMesh.ts` / `endlessMesh.ts` (chevron material).

## Not done
- Item 2: advance warning signs, town chevrons, Japan diamond signs, painted road text.
- Checks: only tsc ran. NOT run: era-check, era2-check, era2-fixed, tire bench, crash bench, trail fingerprint, 120-seed fingerprint.
- Browser: only old-16 coast rail ends seen at night (the bridge shot was taken before the sign-face glow was toned down). Day, Japan, industrial, rock shed, quay and endless views unchecked.

## Notes for item 2
Plan: a mesh-only `warnSigns.ts` (no change to stage/endless data) from `notes`, `town` / fabric plot density and `fabric.streets`; `registerKnockKind`; place with `evenGround(..., SIGN_GROUND)`, `fabricIndex.covers/townFront`.
Test spots: `seed:23857+B4E1` village corner at 1495; `seed:15938+B19E2` corner at 1221. Before shots are in `roadside-3-shots/`.

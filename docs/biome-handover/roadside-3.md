# roadside-3: rail ends, reflectors and warning signs

Based on `biomes/wp0` (`7060a9c`). Both items apply to all landscapes. Everything is scenery
built from the finished road: no stage or endless data changes, no random rolls, nothing new
collides.

## Rail ends and reflectors (`src/railTrim.ts`, new)
- Both ends of every non-hedge rail: a striped reflector panel on a post; steel rails also get a
  rounded nose. No terminals where an endless piece cuts a rail (`railJoins`).
- Reflectors every 4 m. Europe red (right) and white (left); industrial yellow; Japan white posts
  with orange reflectors every 6 m. Panels red/white in Europe, yellow/black elsewhere.
- Rock shed mouths and wall reflectors, quay studs, bollard bands and end markers, footpath rail
  end caps.
- Night glow: `GB.glow` (adds 16 to `aCell`) and `retroMaterial({ retro })` in `retro.ts`. The
  rally chevron boards are reflective too.

## Warnings (`src/warnSigns.ts`, new)
- Paved roads only, and only in towns (old lands: the village; era 2: front plots nearby).
- Sharp corner (severity 3 or less, hairpin, acute, square): a sign 22-56 m ahead on the near side
  (left in Japan), at most one per 70 m. Red-rimmed triangle (Europe), yellow triangle
  (industrial), yellow diamond (Japan).
- Small chevron plates round the outside where the rally boards found no room.
- Crossroads sign before a built side street, at most one per 220 m.
- Japan: 徐行 before a sharp corner and 止まれ before a signed side street, painted down the left
  lane (not on snow).
- Placement keeps off the road, street mouths, plots, obstacles, rails, other props, footbridges,
  tunnels, bridges and uneven ground (`SIGN_GROUND`). Signs fall when hit (knock kind `warning`).

Among the old 16 only the coast is paved, so it is the only one with warnings. Over six seeds per
land: coast 6 signs; ironworks 27; docks 26; touge 33 signs, 16 paintings; sakura 36 and 15.

## Edits to shared files
`structures.ts` (call in `addRail`), `retro.ts`, `endless.ts` (`railJoins`), `stageMesh.ts` and
`endlessMesh.ts` (`addWarnings`, chevron material), `nipponRoad.ts`, `industryMesh.ts`,
`nipponFixtures.ts`.

## Checks
- tsc clean; `era2-check 6` 0 fails; `era2-fixed verify` all match.
- Crash bench and trail fingerprint identical to `docs/baselines`.
- 120-seed fingerprint (first 16 lands): only the 12 extra era-2 rows.
- Tire bench: differs from `docs/baselines/tire-bench.txt`, but is identical to the same run on
  `7060a9c`.
- `era-check`: bad 0, moved 0; its shares differ from the baseline file because of the four era-2
  lands already in wp0.
- Browser: no console errors, including a Japan endless road.

## Shots (`roadside-3-shots/`)
Before and after, day and night. Not every before spot has a matching after from the same camera.
The coast bridge night shot predates toning down the sign-face glow. No after shot of a coast
village sign, and endless warnings were not looked at closely.

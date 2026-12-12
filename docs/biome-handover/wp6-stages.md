# WP6 handover: the fixed era-2 stages

Branch `claude/biomes-wp6-faf5eb` (on top of `biomes/wp0` after WP4). Not merged, not pushed. For the Opus review of the picks.

## What changed

| File | What |
| --- | --- |
| `src/tracks.ts` | 12 new `TRACKS` entries and `STAGE_LEVELS` rows (at the end, so no old row moves). Two championships (`iron-harbor-cup`, `sakura-cup`). `describeSpec`: pace label (PACKED / CITY CORE / STRING OF TOWNS / BUILDS UP / OUTSKIRTS), `TOUGE LADDER` for a ladder, `HARBOR` for Docklands (it said BEACH). Text only. |
| `src/menuScene.ts` | Four new `MENU_SCENES` (Rust Yards autumn, Docklands summer with the sea, Sakura Pass spring, Sakura Valley spring). Plain dioramas: palette, trees and season only, no set pieces (the backdrop has no dresser for rally). Looks fine for the two Japanese lands, plain for Docklands. A dresser (torii, brick fronts, a crane) would be the upgrade. |
| `src/main.ts` | One word in `speak()`: `torii` is spoken "toree". |
| `src/version.ts` | Draft `0.28.0` entry (industrial). `package.json` is still 0.27.0, so dev builds print the existing "package.json is 0.27.0 but the newest CHANGELOG entry is 0.28.0" warning; `unseenReleases` ignores it until the bump. |
| `scripts/era2-pick.ts` | The scoring script (per landscape: `era2-pick.ts <biome> [seeds] [season] [long=pearls\|crescendo\|any]`). |
| `scripts/era2-fixed.ts` | `PICKS` table; prints the `TRACKS` lines and `STAGE_LEVELS` rows; `verify` builds each fixed stage and its seed and compares the road, notes, pace and districts. |

## How a fixed stage equals its seed

Each entry is `specFromSeed(seed, { biome, season }, ERA)` copied field by field (`pace`, `town: -1`, `length`, `crossings`,
`switchbacks` + `ladder`, `viaducts`, `hilltop`, `surfaces`, `coast`, `fords` and the rest). Surface splits keep six decimals; the other
numbers three. `STAGE_LEVELS` holds the levels `defaultLevels` reads off the seed, so `withLevels` gives the same twist, hills and
climb. `era2-fixed.ts verify`: 12 of 12 identical (hash of the road, notes, pace shape and district list). Nothing is overridden by hand, which
means a few seed rolls come along: a ford on Foundry Crossing and Dockyard Dash, a crossover loop on Slag Sprint.

## The picks

Method: per landscape, 2500-3500 seeds (spread so no two lands share one), filtered by pace shape and length (compact up to 2.8 km asked,
core any, long 3.7 km+ with pearls or crescendo), then 160 of each slot built as real stages (~180 ms each). Score per candidate:
district variety (+2 per distinct kind, -3 per repeat), the road features it carries (+1.5 each, +1.5 more for having it, up to two),
compact: density and a length near 2.5 km, core: 30-60 % core share and at least two districts, long: 3.9 km+ and three districts.
Then the best trio of the top 12 per slot: union of features (+4, Valley dykes +7), districts seen, spread of twist and hill levels.
Final choices were made by hand from the top of each list, to spread the levels and the seasons.
`km` = driven length (start to finish); `core` = share of the road at density 0.65 or more; features are counts built.

| id | name | season | seed | pace | km | mean / core | levels | districts | features |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| `ironworks-sprint` | Slag Sprint | autumn | 1744 | compact | 2.69 | 0.75 / 91 % | T1 E4 | steelworks, railyard, warehouses | halls 2, pads 2, rails 2, raised 1 |
| `ironworks-foundry` | Foundry Crossing | winter | 1411 | core | 3.78 | 0.69 / 66 % | T4 E2 | scrapyard, steelworks, warehouses | halls 2, pads 4, rails 1, raised 2 |
| `ironworks-belt` | Rust Belt Run | summer | 10920 | pearls | 4.76 | 0.54 / 50 % | T3 E3 | railyard, estate, warehouses, steelworks | halls 1, pads 1, rails 2, raised 1 |
| `docks-dash` | Dockyard Dash | summer | 1023836 | compact | 2.80 | 0.73 / 83 % | T3 E1 | gasstation, containers, railyard, drydock | halls 1, pads 3, rails 2, raised 1 |
| `docks-harbor` | Harborside Crossing | autumn | 1015807 | core | 3.93 | 0.63 / 60 % | T4 E2 | railyard, quay, warehouses | halls 1, pads 3, rails 1, raised 1 |
| `docks-quay` | Quayside Finale | spring | 1000230 | crescendo | 4.51 | 0.54 / 47 % | T2 E2 | drydock, fishmarket, quay | halls 1, pads 4, rails 1, raised 1 |
| `touge-momiji` | Momiji Sprint | autumn | 2007966 | compact | 2.81 | 0.76 / 93 % | T3 E5 | passtop, cedar, shrine, onsen | torii 1, sheds 2, gutters 3 |
| `touge-shrine` | Shrine Gate Pass | spring | 2000936 | core | 4.08 | 0.55 / 52 % | T4 E4 | cedar, shrine, lake | torii 2, sheds 2, gutters 3, ladder (5 legs) |
| `touge-snow` | Snow Country Touge | winter | 2016735 | pearls | 4.79 | 0.47 / 43 % | T5 E3 | onsen, machi, lake, shrine | torii 1, sheds 2, gutters 8, ladder (5 legs) |
| `sakura-hanami` | Hanami Dash | spring | 3036052 | compact | 2.73 | 0.72 / 90 % | T1 E3 | shrine, terraces, onsen | torii 2, dykes 1 |
| `sakura-lanes` | Lantern Lanes | autumn | 3015628 | core | 3.94 | 0.67 / 64 % | T5 E2 | cedar, shrine, machi | torii 2, gutters 5 |
| `sakura-paddies` | Paddy Terraces | summer | 3010152 | crescendo | 4.24 | 0.52 / 46 % | T1 E3 | avenue, shrine, terraces | torii 2, dykes 1 |

Every stage has no repeated district kind. Calls on each stage (from the notes): `hall`, `rails` and `ramp` on all six industrial ones; `torii`
and `shed` on all three Pass stages; torii on all Valley stages. Required seasons: Valley spring (Hanami Dash); Pass spring (Shrine Gate Pass) and autumn
(Momiji Sprint). Winter Japan (Snow Country Touge) and winter Rust Yards (Foundry Crossing) loaded and warped through without errors, but
snow looks were only seen on the loading path, not judged.

What to look at in review:
- **Sakura Valley has no rock sheds** (flat land, by design) and its dykes only come on the two paddy stages. Valley ladders are not rolled (Pass only).
- **Docklands has one hall per stage**, never two; Rust Yards often two. That is what the seeds give.
- **Slag Sprint is E4 "mountain"** and Momiji Sprint E5: the seed's own hill roll. Both are short, so the climbs are steep. Easy to swap for a
  flatter compact seed if the user finds a Rust Yards sprint in the hills odd (era2-pick.ts lists T/E for every candidate; Rust Yards compact seeds with
  halls 2, pads 2+, rails 2+: 1744 E4, 26682 E3, 22242 E3 in the first scan).
- **Touge compact has no ladder** (its pass-top district comes too early in the stage for a ladder, which needs 150 m or more before it). The two longer Pass stages both climb one.
- **Docks "BEACH"** was a label problem (cliffs below 0.4), fixed in `describeSpec`.
- Fords on two industrial stages and a crossover loop on Slag Sprint come from the seeds (kept so the stage equals its seed).

## Championships

- `iron-harbor-cup` "Iron & Harbor Cup": Slag Sprint (morning, cloudy) - Foundry Crossing (night, clear) - Rust Belt Run (noon, clear) - Dockyard Dash (golden, clear) - Quayside Finale (sunset, rain). Skips Harborside Crossing.
- `sakura-cup` "Sakura Cup": Hanami Dash (morning) - Shrine Gate Pass (noon, cloudy) - Paddy Terraces (golden) - Momiji Sprint (sunset) - Snow Country Touge (night).

They are at the end of `CHAMPIONSHIPS` (6 now), so saved records of the four older ones are untouched. With the release split, ship the Sakura
Cup and the four Japan stages and scenes with 0.29.0 (or hold them back from `TRACKS` / `MENU_SCENES` until then; nothing else depends on them).

## Co-driver

Only `speechSynthesis` text exists (no recorded audio), so nothing to add beyond text. Calls as spoken: "into hall" (or "into hall, left square at exit"),
"over rails" / "over rails, 3 tracks", "ramp up" / "ramp down", "through torii" (spoken "toree", else engines read it "tor-eye-eye"), "rock shed".
They read fine; `speak()` lower-cases them.

## What's new

Draft `0.28.0` "Rust Yards and Docklands" at the top of `CHANGELOG`; date 2026-12-12, to be set at release together with the `package.json` bump.
Draft for 0.29.0 (not in the file):

> **Sakura Pass and Sakura Valley**: Japan in four seasons. Mountain roads with torii runs, rock sheds, stone gutters and ladders of hairpins; valley towns with
> shrine approaches, paddy dykes and blossom (or maples, or snow). Six new stages, the Sakura Cup, falling petals, and the menu backdrop shows both lands.

## Checks (all on this branch)

- `deno run -A npm:typescript/tsc --noEmit -p .`: clean.
- `scripts/era2-check.ts 6`: 0 fails.
- `scripts/era-check.ts`: `bad: 0, moved: 0` (other lines differ from `docs/baselines/era-check.txt` by design, as in WP0).
- Fingerprint 120 on a scratch copy with the endless rows on `BIOMES[k % 16]` and the random-build B options cut to 16: all 222 baseline rows identical, 12 rows added (the new ids, matched by id).
- Tyre bench on the first 16 (scratch copy): byte-identical. `crash-bench`, `trail-fingerprint`: identical.
- Browser (preview, `?`-less): all 12 stages loaded through the tyre menu (`game.play`) and warped along their whole length; no console errors. STAGES menu (42 stages, descriptions read right), championship list (6) and the Sakura Cup page, the four menu scenes (Rust Yards, Docklands, Sakura Pass, Sakura Valley), and the in-game torii and hall calls were seen. The only console entry was the browser's "beforeunload" notice from my own page reloads.

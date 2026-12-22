# Onsen, round 3: level, narrow stone streets and the onsen valley

Branch `claude/old-town-132b43`. Not pushed or merged. The creek itself is described in `onsen-creek.md`.

## What changed for the player

- **Stone streets are level and smooth**: no crests, jumps, bank or broken surface, only an even grade.
- **They are narrow and vary** between 3 and 7.5 m, with short pinches. NARROWS is called before a pinch.
- **No grass comes through the paving.** The pavement is 1.7 m wide and the creek's walks are slimmer.
- **Onsen valley**, a new kind of stage: wooded hills on both sides, a stone street with the creek for most of the
  way, houses stepping up behind. In winter the whole valley is under deep snow and the street is cleared and wet.
- Two new fixed stages:

| Id | Name | Season, hour | Length | House fronts along the stone streets |
|---|---|---|---|---|
| `sakura-yukiakari` | Yukiakari Onsen | winter, night | 3.31 km | 58-78 % |
| `touge-kohaku` | Kohaku Valley | autumn, sunset | 3.48 km | 68-84 % |

- **Builder**: ONSEN VALLEY (group JAPAN), AUTO / NO / YES, code letter `H`. On AUTO landscape, YES picks a Japanese land.
- **Random stages**: 8 % of the sakura and touge seeds become a valley.
- Momiji Sprint now has fronts along 82 % of its stone street (37 % and 35 % before).

## How it works

- `stoneStreet.ts`: the street's height and width, worked out on the finished road.
- `stonePaving.ts`: `PavedGround` lowers the drawn ground wherever it would rise through paving. Physics is untouched.
- `valley.ts`: `Valley` limits how far land leaves the street's level and adds the hills. It is applied last to the terrain.
- `districts.ts`: pace `onsen` is onsen street, then an old quarter of 170-260 m, then onsen street.
- `seasons.ts` `snowedIn`: the deep-snow look for valleys only. Grip and verges are those of the light Japanese winter.
- Pace note kind `onsen` at the start of each onsen town. `main.ts` has one entry for it in `KIND_CALL`, with the same text as
  `claude/knock-kei-06c159`, so expect a small conflict there and at the kind union in `stage.ts`.
- New rolls come from their own streams (`VALLEY_SALT` and others), so older seeds outside Japan do not move.

## Checks, on the final code

| Check | Result |
|---|---|
| tsc | clean |
| era2-check 6 | 0 fails |
| era2-fixed verify | all match their seeds |
| crash-bench, trail-fingerprint | identical to `docs/baselines` |
| era-check | identical to the code before this round (`docs/baselines/era-check.txt` is older than the new lands and differs) |
| fingerprint 36 | only the three stages below differ, plus the two new ones |
| town-audit 2, ironworks and docks | identical to before |
| town-audit 2, stone streets and flights | 0 faults, sakura and touge, 9.2 km of stone street |
| town-audit 2, creeks | sakura 0, **touge 1** (see below) |

Run before the last two commits (creek walks in hairpins, snow colours), which touch neither: 6000 old builder codes all
decode to the same choices; 51 give another stage, all of them Japanese seeds that now roll a valley.

**Existing fixed stages that change:** `touge-momiji`, `sakura-hanami`, `sakura-oldtown`. No other fixed stage does.

town-audit now also checks bank, crests, broken surface, cross slope, bumps and width on paved streets, and ground over
paving. `ids=a,b` limits it to the stages named.

## Looked at in the browser

- Both new stages, the builder row, a built winter valley at noon, Momiji Sprint, and one endless stone street (touge 4322).
- Driven through 3 m pinches: 80 km/h at noon in autumn (a random valley) and 73 km/h at night in winter (Yukiakari
  Onsen, sample 972). The car never left the paving.
- Triangles per frame at the worst spot: Kohaku Valley 1.09 M; **Yukiakari Onsen 1.28 M** at sample 796, slightly over the
  1.25 M target; its next worst is 1.20 M. Thinning the woods by a fifth did not lower it, so they were left as they were.

## Known faults and limits

- Touge seed 28, sample 2828: a dip of 0.44 m in the drawn ground, 5 m off the road, on steep ground. This is the
  audit's one remaining fault.
- On about 34 km of valley streets on other seeds (sampled before the last two commits) there were about 14 small
  slivers of ground over paving and a few dips of 0.4-0.66 m.
- **Endless has level, narrow stone streets but no valley**: no hills are shaped there and it never rolls the onsen pace.

## Not checked

- A phone, and low graphics settings.
- Frame rate; only triangles were counted.
- Spring and summer valleys by eye.
- A whole run of either new stage from start to finish, and whether their target times are fair.
- The pace note audio (knock-kei's part).

## Shots (`onsen-valley-shots/`)

`yukiakari-street-night`, `yukiakari-valley-night`, `kohaku-valley-sunset`, `kohaku-narrows-sunset`, `builder-winter-noon`, `builder-row`.

# Onsen, rounds 3 and 4: level, narrow stone streets and the onsen valley

Round 4 (endless valleys, the last ground faults) comes first; round 3 follows as it was.

## Round 4

### Endless valleys

- An endless road in Sakura Valley or Sakura Pass now sometimes runs into an onsen valley: wooded hills on both sides, 1.5-2.1 km
  of stone street with the creek beside it for about 70-80 % of the way, and in winter deep snow with a cleared street.
- **How often:** each 4 km block has an 8 % chance, from its own stream (`ENDLESS_VALLEY_SALT`). In 180 blocks per land
  that came to 11 valleys, one per 65 km or so. A block with a change of landscape in or near it, or the finish, never is one.
- **How it comes and goes:** hills, snow and woods rise over 330 m of road before the town and fall over 330 m after it.
  The hills stand well before they come in sight: over two drives no point of land within 90 % of the view distance moved.
- **How it works:** `valleyShare` (districts.ts) says how much of a valley each metre of road is, from the seed alone.
  `RoadValley` (valley.ts) is fed the settled road in order, so the land is the same however it is reached
  (`endless-valley.ts check` compares a road made step by step with one made at once).
- Other parts of the road keep 420 m away from a valley's, also when they come back that way long after. Tunnels, fords, arches, switchbacks, aqueducts, hilltop towns and ski
  runs stay out of it.
- On hilly levels one side can still open up for a short way where the street itself climbs or drops fast.
- Seeds to look at (endless, 12 km or more): sakura 23 (5.1-7.1 km), touge 39 (5.2-7.3), sakura 31 (9.0-10.8), sakura 47 (9.0-11.1).

### Ground under paving

`FineGround` (stonePaving.ts) now lays the very pieces that are drawn (forecourts, lanes, creek walks) over a finer grid
and lowers each point only as far as it needs. Drawing only: the car's ground is untouched.

Sampled with `stone-ground.ts` over 121 km of stone streets (63 km on random valley stages, 58 km on endless roads incl. valleys):

| | before (82 km) | now (121 km) |
|---|---|---|
| Slivers of ground over paving | 183 | 1 (3 cm, endless sakura 23, sample 6164) |
| Dips | about 6,800 places | 2, both 0.35 m, right at the limit that counts |

The audit was corrected too where it cried wolf: undersides of steps, slabs and slopes inside houses are no longer counted.
Touge seed 28, sample 2828, is gone.

Found and fixed on the way: a row of market stalls and a house standing in the creek of an endless street, and
town laid out past the finish that is never drawn.

### What it costs

Worst single step of work in ms, alpha8 (86c624f) against now, deno on the same machine (`endless-cost.ts`, `street-cost.ts`):

| | alpha8 | now |
|---|---|---|
| Valley hills, per step | - | 0.2 |
| One ground tile of a stone street, longest step | 40-43 | 14-21 |
| One ground tile of a stone street, in all | 42-43 | 177-185, spread over frames |
| Houses of 250 m of street, longest step | 23-36 (all in one frame) | 11-14 |
| Houses of 250 m of street, in all | 23-36 | 37-58, longer and fuller streets |
| Whole frame of road making, worst | 40-45 | 17-25 |

In the browser, touge 39 driven through at up to 94 km/h: 99 % of frames under 23 ms, longest 36 ms. Before the houses were spread
over frames there was one of 55-70 ms every 250 m. That was so on alpha8's onsen streets too, though shorter.
Triangles at the worst spot (sakura 23, winter, sample 5260): **1.29 M**, a little over the 1.25 M target.

Files outside the list of round 4: `setpieces.ts`, `nippon.ts`, `townKitMesh.ts` and `nipponStreet.ts` (`yield`s only, so that
houses can be built in steps; what is built is the same to the last number).

### Checks

| Check, on the final code | Result |
|---|---|
| tsc | clean |
| town-audit 2: sakura, touge, ironworks, docks | 0 faults |
| era2-check 6 | 0 fails |
| era2-fixed verify | all match, no fixed stage moved |
| crash-bench, trail-fingerprint | identical to `docs/baselines` |
| era-check, fingerprint 120 (stages, and endless roads of the other lands) | identical to alpha8 |
| endless-valley check, 7 roads made step by step and at once | same road and land, but for 3 points |

The last line in full: 3 of about 33,000 points differ, by 0.2 m at most. Alpha8 has such points too (17 on sakura 1, up to 1.0 m).
The town audits of ironworks and docks and the stage half of the ground sample ran before the last commit, which touches
only endless Japan.

### Looked at, and not

- Driven in the browser from open road through the street and out again: sakura 23 in winter, touge 39 in autumn. The car never
  left the road.
- The browser drives were made before the last fixes to stalls, creek ends and the road past the finish.
- Not looked at: spring and summer, night and rain, a valley with changing landscapes, a phone, low graphics.
- The new ground was looked at in those two valleys only, not on the fixed stages.

Shots: `endless-winter-valley`, `endless-winter-street`, `endless-autumn-approach`.

## Round 3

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
- `stonePaving.ts`: `PavedGround` (now `FineGround`, see round 4) lowers the drawn ground wherever it would rise through paving. Physics is untouched.
- `valley.ts`: `Valley` limits how far land leaves the street's level and adds the hills. It is applied last to the terrain.
- `districts.ts`: pace `onsen` is onsen street, then an old quarter of 170-260 m, then onsen street.
- `seasons.ts` `snowedIn`: the deep-snow look for valleys only. Grip and verges are those of the light Japanese winter.
- Pace note kind `onsen` at the start of each onsen town. `main.ts` has one entry for it in `KIND_CALL`, with the same text as
  `claude/knock-kei-06c159`, so expect a small conflict there and at the kind union in `stage.ts`.
- New rolls come from their own streams (`VALLEY_SALT` and others), so older seeds outside Japan do not move.

## Checks of round 3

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

A dip on touge seed 28, slivers of ground on other seeds, and no valleys in endless: that is what round 4 fixed.

## Not checked

- A phone, and low graphics settings.
- Frame rate; only triangles were counted.
- Spring and summer valleys by eye.
- A whole run of either new stage from start to finish, and whether their target times are fair.
- The pace note audio (knock-kei's part).

## Shots (`onsen-valley-shots/`)

`yukiakari-street-night`, `yukiakari-valley-night`, `kohaku-valley-sunset`, `kohaku-narrows-sunset`, `builder-winter-noon`, `builder-row`.

# Trail WP7 · Cacti fall over (hand-over)

Branch `claude/trail-wp7-cactus`, from `trail/wp0` at 3de18c8. Not pushed or merged.

Playtest: "cacti should be knocked over when user runs into it and car loses some speed and can be damaged".
Before, a trail cactus was a solid `tree` obstacle: the buggy stopped dead against it (89–100% of its speed gone,
up to 0.94 front damage at 90 km/h).

## What it does now
- **Falls over.** The cactus tips over from its base, away from the car, slides on a metre or so with it, bounces
  once and lies on the ground (the angle follows the slope under its top). It lies there until a restart, which
  stands it up again. A big saguaro falls the same way, only slower: it is taller. Arms don't break off; that
  would be a looks round.
- **Speed and damage.** `cactusLoss(s, sp)` = 15% + up to 10% for size (scale 0.7 → 1.4) + up to 5% for speed
  (8 → 25 m/s), so 15–30%. Damage is one `post` knock on the nose at 0.42 × the car's speed (× 0.8–1.15 for size):
  - 30 km/h: nothing
  - 60 km/h: a small dent (front 0.12–0.14)
  - 90 km/h: a noticeable one (front 0.22–0.26)

  Bushes cost less, and a solid tree stops the car.
- **Sound.** `OffroadAudio.cactusHit` on the jump bus: a dull low thump, two to four sharp cracks of the woody ribs,
  then a chopped, low, wet crunch. `cactus.ts` calls `cactusKnock(strength)`, which queues the hit; the next
  `OffroadAudio.update` plays it (the queue is cleared when off-road audio goes inactive). The hit sets no
  `car.impact` (the kind's `impact: 0`), so there is no crash sound or rumble on top. It is wired up and runs, but
  I haven't listened to it: the browser pane has no audio. It is worth a listen in the next playtest.
- **Where.** Every trail cactus, by the line and in the background: `TrailTrack.addObstacle` flags all of them.
  Of the trail landscapes only the desert has cacti (Dune Run, Dry Wash, desert builder and endless trails).
  Moor, alpine and jungle have none.

## How
| file | change |
|---|---|
| `src/trail/cactus.ts` (new) | knock kind `cactus`: the hit (speed, damage, sound) and `CactusFalls`, the fallen copies |
| `src/trail/track.ts` | `addObstacle`: `o.knock = true` for `tree`/`cactus` (2 lines) |
| `src/trail/view.ts` | `treesDrawn` override registers cacti with knock.ts; `cacti` attach / update / detach next to `rubble` |
| `src/sound/offroad.ts` | `cactusKnock()` queue + `cactusHit()` |
| `src/stage.ts` | `Obstacle.knock?` (default off) |
| `src/vehicle.ts` | the obstacle test skips `o.knock` as it skips `post` (one condition) |
| `src/knock.ts` | `KindSpec.breaks` is also handed the item's `parts`; `KindSpec.impact?` and `KindSpec.reset?` (restart hook) |
| `src/stageMesh.ts` | `instancedCards` returns its meshes and keeps `mesh.userData.cards` (which list item each instance draws) |
| `src/endlessMesh.ts` | `addTrees` calls a new no-op hook `treesDrawn(group, all, meshes)` |
| `scripts/trail-physics-bench.ts` | `cactus` mode |
| `scripts/trail-bench.ts` | the autopilot drive registers cacti with a `Knockables` as the game does (logs any it knocks over) |

**Hiding the standing cactus.** Cacti stay in the shared tree-card `InstancedMesh`; knock.ts hides one instance
with a zero matrix (as for smoke sticks) and puts it back on restart. A cactus already knocked over stays hidden
when its tile is rebuilt by streaming: `CactusFalls.down` remembers where cacti are down.

**Fallen copies.** One `InstancedMesh` of 16 per card material, built from its own cross card. Each copy takes the
card rectangle, size and tint of the instance it replaces. When a pool is full, the oldest copy is reused. The pool
is a draw call only while one is down (`visible` off otherwise).

## Checks
- Typecheck: OK.
- Rally era check, tire bench, crash bench and fingerprint-120: byte-identical to `docs/baselines`. Rally cacti
  stay solid, because only `TrailTrack` sets `knock` and `EndlessView.treesDrawn` does nothing.
- Trail fingerprint: identical to 3de18c8, streaming mismatches 0.
- Trail bench drive: identical to 3de18c8, 0 fails and the buggy has 0 resets. The autopilot's line never touches a
  cactus, so the one rally reset on Rock Garden is unchanged.
- Draw calls, Dune Run at phone size (375×812) in the browser pane: 155.2 with nothing down (WP9's figure) and
  156.2 with a cactus down, so +1 while any lie there.
- Browser check (Dune Run):
  - The buggy coasting at 72 km/h into a scale-1.32 cactus slowed to 52 km/h (28%), drove on, and the cactus fell
    forward and lay beside the line.
  - Restart: standing again, fallen copy gone. No console errors.

Bench (`deno run -A --unstable-sloppy-imports scripts/trail-physics-bench.ts cactus`), steady speed into a cactus:

```
car    scale km/h  how   | before -> after (lost)  | through | damage total (front)
buggy    0.8    30  solid |    30 ->     0 (100%) | NO      | 0.09 (0.26)
buggy    0.8    90  solid |    89 ->    10 ( 89%) | NO      | 0.31 (0.94)
buggy    0.8    30  knock |    30 ->    25 ( 17%) | yes     | 0.00 (0.00)
buggy    0.8    60  knock |    60 ->    48 ( 19%) | yes     | 0.04 (0.12)
buggy    0.8    90  knock |    89 ->    70 ( 21%) | yes     | 0.07 (0.22)
buggy    1.3    30  knock |    30 ->    23 ( 24%) | yes     | 0.01 (0.03)
buggy    1.3    60  knock |    60 ->    44 ( 26%) | yes     | 0.05 (0.14)
buggy    1.3    90  knock |    89 ->    64 ( 29%) | yes     | 0.09 (0.26)
rally    1.3    90  solid |    89 ->     9 ( 89%) | NO      | 0.30 (0.90)
```

## Notes for whoever is next
- Below 1 m/s, knock.ts doesn't test hits, so a creeping car rolls into a cactus without knocking it. It knocks it
  over as soon as the car is moving faster than that.
- The fallen card is the same three-plane cross as the standing one. Close up, lying down, the planes show as a
  flat star. A real mesh, or broken-off arms, would be for a looks round.
- Tuning is in `cactus.ts`:
  - `LOSS_MIN`, `LOSS_SIZE`, `LOSS_FAST` set the speed lost.
  - `DENT` sets the damage.
  - The kind's `r` and `h` set the reach and height.

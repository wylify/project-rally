# WP7 reliability hand-over: gates, holes, false resets and WRONG WAY

Branch `claude/trail-wp7-reliability`, cut from `trail/wp0` at 2afdd3b. Committed there, not pushed or merged.

## What the playtest hit, in plain words

> "the smoke gates and the finish gate would not always load or register my crossing"
> "sometimes the items would not load at all or there were invisible ground (holes)"
> "multiple times I was reset as the car approached out of bounds area"
> WRONG WAY · TURN AROUND on High Pasture while heading the right way

All four came from **one root problem**, plus three smaller ones.

**The root problem: the game lost track of where the car was on the trail.** The game keeps a counter of how far
along the trail the car is. It only updated that counter when the car was within about **40 m** of the trail, and
only if the new place was less than 150 m along from the old one. A player who took their own line more than 40 m
off the trail (normal on open ground) froze the counter where they left the trail, sometimes for the rest of the
run. Everything hangs off that counter:

- **the trail ahead stopped being built**: no new gates, no finish, no rocks, trees or props ("items would not load");
- **gates could not register**, because a gate only exists once it has been built;
- **the finish could not register**, because it waits for the counter to reach the finish;
- **ground stopped being built**, so the low background land showed instead, a few metres under where the car
  actually drives ("invisible ground"), with the edge of the built ground standing up as a wall;
- **out of bounds measured from the frozen spot**, so a car on a perfectly good line was suddenly "150 m off" and reset;
- **WRONG WAY compared the car with the trail's direction at the frozen spot**, which on a winding trail can point
  the other way.

The new bench reproduced this on **every** trail: before the fixes, 82 of 84 player-style drives failed (Dune Run
already lost track 2.8 km in on plain straight lines between gates; High Pasture at 1.7 km).

**The smaller ones:**

1. **Ground beside the car not built where the trail loops back.** A patch of ground was only built once every
   stretch of trail passing near it had been laid out, so a patch beside the car waited for a stretch kilometres
   on (switchbacks, a loop round a hill). The low background land showed through with a step at its edge. This is
   the "vertical grass wall" in screenshots 2 and 3 (see the note below).
2. **A missed gate thrown away.** Drive more than ~600 m past a gate you missed and the gate (and the ground round
   it) was cleared away as "behind you"; coming back, it was gone and could never be passed.
3. **WRONG WAY when no next gate was known yet** (counted as "heading away from it"), and while turning round to
   take a missed gate from the right side.

## What changed

All in trail code, except two small hooks in shared files that rally never uses (rally output is byte-identical).

- **The car is followed wherever it goes** (`TrailRun.follow`, `src/trail/mode.ts`; used by `main.ts` for trail
  runs only). Near the trail it works as before; further off, or across a bend, it takes the nearest point of the
  trail within 600 m of where the car was. The trail ahead, gates, finish and ground keep being built.
- **Out of bounds measures against the corridor too** (`TrailRun.offBy`): the trail itself, **or** the straight
  line from the last gate passed to the next gate (or the finish), 40 m either side of it, whichever is nearer.
  The limit is still 150 m, so a detour up to ~190 m off the straight gate-to-gate line is fine.
- **Ground is built along those corridors** (`TrailTrack.reachWay`, `src/trail/track.ts`, called when a gate is
  decided), not only round the trail, so wherever the car is in bounds there is real ground under it. Measured:
  the straight line between two gates never strays more than ~125 m from the trail.
- **Ground near the car is built as soon as the first stretch of trail reaching it is laid out**
  (`TrailView.tileReady`, `src/trail/view.ts`, within 450 m of the car). A later stretch passing near it rebuilds
  it, long before the car gets there.
- **The next gate still to pass is kept** however far on the car goes (`TrailRun.keepFrom` feeds
  `EndlessView.keepFrom`), so a missed gate is still there, smoke and all, when you come back.
- **WRONG WAY only when you really are going the wrong way** (`TrailRun.wrongWay`): against the trail's direction,
  **and** more than ~120° away from the next gate, **and** more than 80 m from it, **and** not already past it
  (past a missed gate, the HUD's "GATE n MISSED · GO BACK" says what to do instead), **and** moving nose first
  (backing off a rock isn't going the wrong way). Never while no gate ahead is known yet.
- **The "driven back too far" auto-reset** now measures from the last gate passed, not the furthest point reached,
  so a line that runs close to an earlier part of the trail no longer trips it (`TrailRun.backLimit`).

Unchanged: how a gate crossing is judged (`gates.ts`: the move between two physics steps must cross the line
between the sticks, near side to far side, at any angle; it was already correct), every gate mandatory and in
order, R never past the next gate, the 150 m limit, and how trails are generated (the trail fingerprint is
byte-identical before and after: same stages, same gates).

Files: `src/trail/mode.ts`, `src/trail/view.ts`, `src/trail/track.ts` (one small helper + two calls),
`src/main.ts` (trail branch in the progress update, WRONG WAY and streaming), `src/endless.ts` (`reach` split so a
point can be reached; same behaviour), `src/endlessMesh.ts` (`keepFrom`, default: no effect).

## The new bench: `scripts/trail-player-bench.ts`

    deno run -A --unstable-sloppy-imports scripts/trail-player-bench.ts
    (TRAILS=high,dune and ROUTES=straight,detour pick some; quick runs two routes)

Builds the real `TrailView` headless (`scripts/headless-dom.ts` gives it a blank canvas), streams the trail exactly
as the game does (60 fps, 2.5 ms streaming budget per frame) and judges the drive with the game's own rules. The car
is moved along player-like routes (physics isn't the question here). 14 trails: the 6 stages, 3 seeded trails, a
finite and a forever endless trail, 3 builder codes. 6 routes each:

- `straight`: straight lines from gate to gate;
- `steep`: into every gate 55° off its facing at 145 km/h;
- `detour`: 50–150 m out to the side between gates (at most 3/4 of the gap, so the line never heads away from the gate);
- `missed`: past every third gate beside it, on 80 m, round and back through it;
- `ahead`: a gate skipped, on through the next two, back along the trail for it;
- `wrong`: back down the trail 250 m after a gate: WRONG WAY **must** show there (checks it still works).

It checks: every gate and the finish built while the car is within 250 m of it; every gate registered once, in
order, where the route drove through it; the gates as streamed match the ones planned (the HUD's total); no
out-of-bounds or driven-back reset; no WRONG WAY except on `wrong`; the ground under the car and every ground patch
within 200 m of it built.

| | before | after |
|---|---|---|
| drives failing | 82 of 84 | 0 of 84 |
| gates/finish never registered | 146 | 0 |
| false resets | 237 | 0 |
| false WRONG WAY | 209 | 0 |
| gate/finish not built near the car | 347 | 0 |
| missing ground near the car | 5136 | 0 |
| WRONG WAY missing on the real wrong-way route | 1 | 0 |

## Checks

- typecheck clean; `trail-gates-test` 47/47, `trail-recover-test` 0 fails, `trail-codes-check` 0 fails
- `trail-fingerprint`: 0 streaming mismatches, output byte-identical to `trail/wp0`
- `trail-bench drive`: every gate on all 6 stages, 0 buggy resets, fails 0
- Rally baselines byte-identical: era-check, tire-bench, crash-bench, `fingerprint.ts 120`
- **In the real game** (dev server): a script glided the buggy along player-style lines (straight to each gate,
  60–140 m detours, past a gate beside it and back), with the game's own rules judging every move.
  - **High Pasture**: 25/25 gates and the finish; "GATE n MISSED · GO BACK" shown three times and each gate then
    taken; no out-of-bounds. One WRONG WAY early on came from the script's own detour wider than the gap to the
    gate (it really did drive away from the gate; the same thing the bench taught me to cap).
  - **Dune Run** (on the final code): 23/23 gates and the finish (5:48), three missed gates shown and come back
    for, no WRONG WAY, no out-of-bounds. A first try had found the one remaining false WRONG WAY: the buggy stuck
    on a rock and sliding backwards; WRONG WAY now ignores reversing, and the retry at the same rock showed none.
  - Twice the script's buggy wedged on a tree or rock and pressed R, as a player would; that is the script's
    driving, not a game fault.

## Screenshots 2 and 3 (the grass wall)

The wall is where built ground meets ground that wasn't built yet: the background land is drawn 3 m lower, and the
built patch's edge hangs down to hide the gap, which reads as a sheer grass wall. The bench found such unbuilt
patches right beside the car (for example at the start of Heather Tracks, where the trail comes back 2.4 km later),
and none after the fix. I can't be certain both screenshots are this rather than the generator's own ground shape:
the generator cuts shelf roads into slopes (a bank on one side, a drop on the other), and screenshot 2 sits by a
lake where the generator session already changed causeway sides. If the user still sees a wall **on this branch**,
it is the generator's ground shape, for the generator session.

## Follow-up after the reshaped stages (Heather Tracks finish)

After the generator rework was merged into `trail/wp0`, the bench failed one
drive: Heather Tracks with detours. All 23 gates counted, but the finish was
never built and never counted.

**Why.** The reshaped Heather Tracks winds back close to an earlier part of
itself near the end. When the car was well off the trail (more than ~40 m),
the game looked for "where along the trail am I" anywhere within 600 m
either way, and the earlier pass of the trail was nearer. The car's place
slid back to about two thirds of the way along, so the game stopped building
the trail ahead, and the finish line, 2.7 km further on by the trail, never
appeared and could not count.

**Fix** (`src/trail/mode.ts`, one line in `src/main.ts`):
- Off the trail, the car's place is only looked for from a little before the
  last gate passed (60 m) onward. A gate already passed is behind you, so an
  earlier stretch of trail can no longer hold you back. Driving back along
  the trail itself (the WRONG WAY case) works as before.
- If the car is right on the trail somewhere between the last gate and just
  past the next one, that place is taken at once, even if it is a long way
  along (a corner cut across a long bend).
- Once every gate is passed, driving through the finish gantry (between its
  posts) always counts, however the car's place along the trail was judged.

**Checks after the fix:** player bench 84/84 (0 fails), typecheck clean,
trail-gates-test 47/47, trail-codes-check 0 fails, trail-recover-test only the
known High Pasture steep-bank case (left alone), trail-fingerprint identical
to `docs/baselines/trail-fingerprint-wip.txt` with 0 streaming mismatches,
trail-bench every gate on all 6 stages with 0 buggy resets, rally baselines
(era, tire, crash, fingerprint 120) byte-identical. `TRACEP=1` on the player
bench now prints every jump of the car's place along the trail.

## Things to know

- **A little more streaming work.** More ground patches get built (along gate corridors and earlier near the car),
  and the trail now keeps streaming for players off the line (before, it quietly stopped). The bench shows nothing
  left unbuilt within the game's per-frame budget, but a frame-time check on a weak phone wouldn't hurt.
- **Progress can now jump** to a different part of the trail if the car really is nearest it (a line cut across
  a hairpin). That only affects streaming, the "GATE MISSED" hint and where R puts the car; gate rules don't use it.
- `game.trailRun.offBy`, `follow`, `wrongWay`, `keepFrom` are the places to look if any of this comes back.

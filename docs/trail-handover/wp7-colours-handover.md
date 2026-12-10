# WP7 colours: a colour picker for the Baja Bug (branch claude/trail-wp7-colours-679610)

TRAIL menu → **BUGGY** (first row under GAME, right above TRAIL STAGES) opens rally's car-picker screen
(same `cars` overlay, same turntable camera and lighting, same stepper rows) with the one buggy model repainted
in each colourway. ◀ ▶ on the first row (keys, pad, touch arrows) or NEXT / PREVIOUS step; DRIVE THESE COLOURS
saves `settings.trailBuggyColor`; BACK / Esc puts the saved colours back. The choice is used by every trail run,
the trail menu backdrop (same model) and the trail ghost (tinted from the chosen colours, rebuilt in place).

## Colourways (append-only list in `src/trail/liveries.ts`; the first five kept their ids and colours)
1. TANGERINE: cream and teal hockey-stick stripe, cream fenders
2. LAGOON: surf two-tone, cream wave along the doors with an orange pinstripe
3. LEMON DROP: chequered band down the sides and across the nose
4. CHERRY BOMB: hot-rod flames off the nose (sides and bonnet), gold wheels
5. NIGHT GRAPE: matt purple, lime lightning bolt and nose chevron, lime wheels and plates
6. SANDSTORM: desert camouflage all over, olive bars, black wheels, matt
7. SUN-FADED: chalky faded paint, primer patches, red-oxide left door, rust freckles, matt
8. QUICKSILVER: metal finish (sky reflection), black fenders, blue pinstripes, bonnet roundel, blue wheels
9. DUNE RAID: white with red/navy rally-raid slashes, "DUNE·X" sponsor strip over the number, bonnet chevrons, red bars, yellow plates
10. MINT JULEP: fifties cream scallops outlined in red, cream wheels

## How (no new meshes, no new draw calls)
- Model and shape unchanged. Colours still go through `BuggyColors` (new optional `plate`, `art`, `finish`).
- Decals (`src/trail/liveryArt.ts`) are drawn in metres onto the views of the bug's existing dirt atlas
  (`buggyGrime.ts`, reached through `aGrime`), then the shared dirt is drawn over them: every colourway keeps the
  same mud and wear. Each bug owns one canvas the dirt atlas's size (0.5 MB, half on ULTRA LOW). Number plates are
  cleared so they keep their own paint.
- Finish (gloss / matt / metal) is just the paint material's uReflect/uSpec/uGloss uniforms.
- Rally code untouched; `main.ts` edits are one block next to `openCarMenu` plus 3 one-liners; `mode.ts`: one line
  (buggyKit builds in the chosen colours).

## Checked
- Typecheck passes.
- Rally baselines byte-identical: era-check, tire-bench, crash-bench and `fingerprint.ts 120` (no diff).
- `scripts/trail-fingerprint.ts`: output identical to `trail/wp0` (cfd3213), streaming mismatches 0.
- Draw calls in a run (wp7 perf harness, phone 375x812, HIGH, 16 spots), `trail/wp0` vs this branch with
  CHERRY BOMB chosen: Dune Run 154.6 vs **154.6**, High Pasture 94.9 vs **94.9**, the same at every spot
  (triangles too: 243k, 163k). The styling costs no draw calls.
- In the browser: all 10 on the turntable at desktop (1280x720) and phone (375x812); keyboard and touch stepping,
  choosing, and backing out without choosing. The chosen colours show on the trail menu backdrop
  (`menu-backdrop-cherry.png`) and in a run (`run-cherry-start.jpg`, `run-cherry-side.jpg`, Dune Run).
  All shots in `wp7-colours-shots/`.

## Left / notes
- Not looked at: the ghost in a run (it is tinted from the chosen colours, washed towards white as before) and
  a replay.
- A decal also lands on anything facing the same view at that spot (kept off sills, roof rack, engine).
  Decals take a little shine off the paint (the dirt shader treats atlas alpha as matt).
- Escape from the picker lands on GAME rather than BUGGY: rally's car picker does the same (pre-existing).

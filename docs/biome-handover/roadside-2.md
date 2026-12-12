# Roadside 2: mirrors, cables, things on slopes, crowd spots (era-2 lands)

Branch `claude/roadside-2-2824ae` (from `biomes/wp0` 6cee4e1). Not merged, not pushed. Old 16 landscapes unchanged.
Screenshots: `roadside-2-shots/` (`before-crowd` / `after-crowd` and `before-street` / `after-street` are the same
seed and camera).

## What changed

| Issue | Fix |
| --- | --- |
| #4 orange poles | They are corner mirrors. The mirrors at alley mouths (`nipponLayout.ts`, `nipponLanes.ts`) and the random pass ones are gone. `Nippon.mirrors()` places them only at a side street's mouth (two dishes) or inside a corner turning 0.9 rad or more in 24 m (one dish), 350 m or more apart (under 3 per km), off the road, side streets and plots, on level ground. `cornerMirror()` is now a round convex dish on an orange pole, turned to the driver coming up. |
| #8 cables | The crossarms ran along the road, so the outer strands hung in the air beside the pole: they now run across it and the strands sit on them. Lines bridge gaps up to 66 m and run on across endless stretches. A line's last pole has a stay wire with a yellow guard (`Pole.stay`, `fabric.ts`). House drops end on a drawn house's front wall, or are not strung. The lone plot-corner utility poles (wired to nothing) are gone. Industrial pylons bring their wires down to anchor blocks behind each tower. |
| #9 slopes | New `src/roadside.ts` `evenGround()`: slope round the spot, height against the road, no drop between. Used for Jizō, hokora, bus stop (tries other distances first), persimmon, verge lantern, picnic, shrine steps, chevrons, start boards, billboards and substations. |
| #12 crowds | Era 2 only, stages and endless: `crowdStand()` picks the asked side 5.5 m back, else closer, else the other side, else no crowd; then each spectator and tape post is checked. |

`scripts/roadside-audit.ts` (4 seeds per land), before → after: Sakura Pass spectators below the road or on steep
ground 25–45 % → 0; Sakura Valley up to 26 % → 0; industrial 0–6 people → 0. Pass crowds are now 20–40 % smaller.
Poles on the road 0, unstayed line ends 0.

## Files another session may also touch

- `nipponLayout.ts`: three small spots (mirror and utility-pole props removed, their random draws kept; `JpProp`).
- `nipponLanes.ts`: the mirror at lane mouths removed (draws kept).
- `fabric.ts`: the poles and wires blocks, `Pole.stay`, `FabricOptions.priorPole` / `open`.
- `nippon.ts`: `level()` / `verge()`, `mirrors()`, `turnAt()`, ground checks in the fringe, avenue, cedar, terraces.
- `nipponMesh.ts` (pole, wires, `houseWall`), `stage.ts` / `endless.ts` (crowd, chevron, board), `industryDistricts.ts`.

## Checks

- tsc clean; `era2-check.ts 6` fails 0; `era2-fixed.ts verify` all match; `era-check` bad 0, moved 0.
- Crash bench and trail fingerprint identical; 120-seed fingerprint (endless rows and builder landscapes cut to 16)
  differs only by the 12 WP6 rows missing from the baseline.
- Browser: stages above, endless Sakura Valley and Rust Yards start, no console errors.

## Open

- Small slot things (vending machines, bins, crates in `townKit.placeSlots`) have no slope check (town layout's area).
- Pylon anchors, billboard and substation checks were not looked at in the browser.
- A stage with no side street and no tight corner has no mirror at all.
- The thick slung cable bundle (radius 0.14) still looks heavy from a low camera; not changed.

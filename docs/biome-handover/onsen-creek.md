# Onsen street, round 2: the sunken creek, its bridges, the stone street

Branch `claude/old-town-132b43`, from biomes/wp0 f72462d (0.28.0-alpha6). Not pushed or merged.

## What changed for the player

- The creek lies 1.6 m below the street between rough stone banks, with a paved walk on both sides, rocks,
  small falls, plants, mineral stains and steam.
- A low stone kerb with posts and chains stops the car. On the outside of fast bends the kerb is low, without
  posts: there the car can drop into 0.3 m of water. R puts it back at once, and it is reset by itself after 4 s
  of standing in the creek (`main.ts`: the creek counts as "stuck" although it is closer than 8 m to the road).
- Creeks run in whole stretches, and every end has a reason: a culvert mouth under a paved crossing, a hot
  spring among rocks with a timber trough, or the road's own bridge at a hairpin.
- Footbridges stand on abutments and land on the walks. The hairpin bridge is level with the road.
- The stone street is one sheet of flagstones, starting and stopping at a straight granite band. Side streets off
  it start in the same stone and change to tarmac 6 m in, at a straight band; their lines start there too.

## What was wrong

| Fault | Cause | Fix |
|---|---|---|
| Double tiling | a quad per slab, each textured with a picture of many slabs | one draped sheet, texture laid by the map (`GB.paveW`, `Drape`) |
| Abrupt ends | every sample accepted or rejected alone | whole runs: gaps up to 20 m bridged, runs under 40 m dropped, an end kind each |
| Water over the street | built up as a tank | sunken bed, see below |
| Things in the creek | slots, bales, marker posts and growth never asked | one query, `creekCovers`, plus boxes in the fabric index |
| Floating bridges | decks set over the old coping | `bridgeDeck` works from the walks' ground |
| Grass on the walks | the road's verge band is drawn over the ground with a depth bias | no verge along a creek (`alongCreek`) |

## Cross-section (`CREEK_SECTION` in `nipponStream.ts`)

From the road's edge outward, in metres (narrowed in round 3, see `onsen-valley.md`): walk 1.0, kerb 0.3, bank 0.85,
water 2.1, bank 0.85, kerb 0.3, far walk 2.3. Plots stand 7.7 from the road's edge (`S_SETBACK`), right behind the far
walk. Nothing may dig in the far walk: it hides ground that is drawn lowered. Water is 1.6 below the walks, the bed 1.85.
At a hairpin the creek runs down the middle between the legs, with walks no wider than beside a street.

Queries for later work, all in `nipponStream.ts`:
- `creekCovers(host, x, z, margin)`: on the creek, its walks or the paved caps at its ends. Ask this before placing anything.
- `inChannel(host, x, z, r)`: in the sunken part itself.
- `creekFront`, `streamSetback`: where plots and forecourts start.
- `pavedAt(host, i)`: is road sample i stone? Also on the road object as `road.pavedAt?.(i)`.
- `noGrowth(road, x, z)`: no plants or marker posts here.

Only `planCreeks` creates creeks, before anything else is laid. Every other query only reads.

## Ground: three layers that agree

1. The 2.5 m height grid is set to the walks' level across the whole creek (`streamFloors`).
2. `heightAt` answers with the bed and banks inside the channel, so the car and its wheels feel the real shape.
3. Only for drawing, grid points near the channel are lowered (`creekMeshY`) so no terrain shows through; the
   walks, caps and a strip behind them cover the dip.

## Endless

Endless **is carved too**, the same way as the stages. It already re-levels its tiles for the town's floors, so
no shallow version was needed. Hairpin creeks are for stages only. Runs stay 16 m clear of the 250 m marks.

## Checks

`scripts/town-audit.ts [n] sakura touge` now ends with a creek section: things in the channel, ends without
ground, footbridge ends off the walk, terrain through the bed, pits beside the walks, paving runs, and the same for
endless roads. **0 faults** over 5 seeds per land, the three fixed stages with an
onsen street, and 5 endless runs per land (5 of the 10 have a creek).

Also run, all clean: tsc; era2-check 6 (0 fails); era2-fixed verify (all match); crash bench and trail fingerprint
identical to the baselines; era-check identical to f72462d (bad 0, moved 0); fingerprint 120 against f72462d: 232 of
235 rows identical.

**Fixed stages that change:** `sakura-oldtown`, `sakura-hanami`, `touge-momiji`, the three with an onsen street. Only
the last fingerprint column differs; their roads are the same. Seeded and endless Japan runs with an onsen street
change the same way.

In the browser (sakura-oldtown): driven at 15 m/s over the low kerb at sample 2078, the car landed on the bed, stayed
upright and was put back on the road by the automatic reset; R does it at once.

Triangles at the hairpin of sakura-oldtown, same spots and same method: 1.378 M at the worst (sample 310) against 1.392 M before;
elsewhere round it within 3 % (up to 1.01 M against 0.98 M).

## Not done, not checked

- Endless: looked at one creek (sakura, seed 4323, sample 6078); nobody has driven into one there.
- Low graphics and phones: fewer posts, chains and rocks, but not looked at.
- Autumn (touge) and winter were not looked at.
- A side street whose mouth straddles the start of the stone street gets the look of its middle sample
  (1 found, seed 56 touge: the audit's "mouths at a threshold").
- The willows are `nipponOldMesh.ts`'s and unchanged; they look blocky next to the new banks.

## Shots (`onsen-creek-shots/`)

`creek-day`, `creek-night`, `hairpin`, `creek-end`, `stone-tarmac`.

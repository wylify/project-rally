# Japan towns 2: houses, konbini fronts, shop trades, the great temple (alpha5 playtest)

Branch `claude/japan-towns-2` (from `biomes/wp0` 7060a9c). Not merged, not pushed. Lands: Sakura Valley (B19),
Sakura Pass (B18). Old 16 landscapes untouched.

Shots: `japan-towns-2-shots/`. `before-*` is 7060a9c, `after-*` this branch, with the same seed, spot,
camera and time. Before shots of the town spots are by day only (the old fronts there were unlit shop units).

| Shot | Where |
| --- | --- |
| temple-day / temple-night | `seed:8019+B18E2` (Sakura Pass), warp 370, `look(400,-1,22,4,2,6,6)` |
| after-temple-road-day | the same great torii from the road, coming up |
| konbini-day / -night | `seed:15938+B19E2`, warp 1110, `look(1131,1,9,2.5,14,3,2.5)` |
| shops-day / -night | same stage, warp 1470, `look(1496,1,9,2.5,16,3,3)` (pachinko, walk-up flats behind) |
| house-day / -night | same stage, warp 550, `look(575,1,10,3,16,3,3)` |

(`look` is the browser helper from earlier sessions: camera across the road at sample i, looking into the
plot.)

## 1. Residential variety

- **`houseRow()`** (`nipponLayout.ts`) is used for the sparse town plots (75 %), for back rows of the core
  (35 %) and for the outskirt houses. It places detached houses side by side with 1.1–2.2 m gaps and
  gardens in front.
- **New building kind `house`** (`nipponHouses.ts`), with four forms:
  - two storeys with a balcony (washing on some);
  - a one-storey bungalow;
  - an L: a two-storey block with a one-storey wing in front;
  - two storeys beside a one-storey annex (lean-to or gable).
- Each form gets a gable or hip roof, in tile or metal.
- Eight colour schemes: siding, plaster or concrete, each with a trim colour.
- Details: corner trims, amado shutter boxes, a door canopy and step, AC units on the side walls, and solar
  panels on some street-side slopes.
- **Neighbours differ.** `BuildingPart.v` carries the colour scheme and the form. In a row, and in the old unit
  rows (`dress()`), a unit never repeats its neighbour's scheme, nor a house its neighbour's form.
- **Around the houses:**
  - carports (new kind `carport`: posts, a sheet roof, a pad), with a car under most;
  - block walls (`bwall`): grey block, block with a hedge on top, stone-faced, or rendered with a tile cap.
    They run along the front with a gap at the door and none across a carport mouth. There are none where
    the pad has steps up from the street;
  - walls between houses;
  - laundry poles (`laundry`) behind, plus pots, shrubs, small trees and mailboxes.
- **Low apartment blocks:** a walk-up version of `apart`, with open walkways on the street face, steel doors,
  a steel switchback stair at one end and a covered top walkway. Houses rows include one now and then; in the
  unit rows, half the `apart` blocks use it.
- House shapes roll on their own stream, so a house is the same by day and by night. Lit windows draw more
  numbers at night, which first made the annex differ.

Counts over 6 seeds and the fixed stages per land (`scripts/jp-towns-stats.ts 6`):
- Sakura: house 274, carport 32. Forms 72 / 61 / 78 / 63.
- Pass: house 120, carport 12.

## 2. Konbini and shop fronts

- **Konbini look:** `BuildingPart.kon` (0 | 1 | 2), drawn by `konbiniFace()` (exported, `nipponHouses.ts`):
  - 0: green over white over blue bands;
  - 1: a blue band with white panels;
  - 2: white with orange, green and red stripes.
  - Mark panels are only coloured blocks: no names, letters or logos.
- **The rest of the front:**
  - The glass shows lit shelves, with posters and mullions, and an automatic door right of centre.
  - The fascia and glass are in the window (unlit) builder, so they glow at night. At night a pool of light
    lies on the ground in front.
- **Standalone or ground floor:** a standalone `konbini` box has its band wrapping round the front corners. Any
  `apart` or `shop` with `kon` set gets the store on its ground floor (18 % of front-row apartment blocks in
  the core).
- **`konbiniFront(out, b, seed, room)`** (exported, `nipponLayout.ts`) adds the things in front, on its own
  salt: bins, an ATM-style box by the door, nobori flags, and a sign pylon when `room >= 4`.
- **Interface for town-layout:** agreed in the shared notes (`japan-towns-2-konbini.md`). town-layout places
  the standalone lots and parking; drawing needs no call.
- **Shop trades:** `BuildingPart.shop` is set per shop unit by `dress()`:
  - ramen and izakaya: dark timber, amber lattice, noren, big red lanterns by the door, a string of small ones
    (izakaya), a cedar ball, a tile eave;
  - pharmacy: a bright glazed front and a green band with a white cross panel;
  - bakery: a striped awning and warm glass;
  - pachinko: a front-row unit 6.4–7.4 m tall with a flat roof. Its whole face is a lit panel of colour bands
    with bulb chasers, and nobori flags stand along its front.
  - Two neighbours never share a trade.
  - Counts in Sakura: plain 395, ramen 127, izakaya 131, pharmacy 81, bakery 82, pachinko 6.

## 3. The great temple

- **Layout:** `grandTemple()` (`nipponLayout.ts`) puts down a single giant torii, 10–12 m tall, at the street
  end of a 3.2 m stone approach (sandō). Pairs of stone lanterns and cedars line the approach. At the end:
  - a censer;
  - a new two-roofed main hall (`grandHall`: podium, verandah of timber columns, lattice doors, skirt roof,
    upper body, great hip-and-gable roof, porch, offering box);
  - a pagoda beside it on wide plots, else a bell house;
  - a plastered wall round the sides and back. The front stays open to the street.
- **Torii:** a solid collider on each pillar (`pillar` props, about 1.3 m square). The beam ends are kept inside
  the plot (total width 1.19 × height), so the torii never reaches over the road. Paint is vermilion, natural
  wood or dark bronze.
- **Which plots (`grandSlot`):** front-row shrine compounds at least 15 m wide and 17 m deep (19 on the flat),
  in landmark windows (the first 60 samples of every 120, sides taking turns).
  - Of those, 55 % qualify on hilly ground (pad over 1.2 m above the street or its ground: mostly the Pass)
    and 14 % on the flat.
  - Over 6 seeds and the fixed stages: Pass 6, Sakura 6. The Pass has fewer large shrine plots, so its rate
    per plot is about twice Sakura's.
  - Temples stand at least about 100 samples apart.
- **Footprint test:** `scripts/jp-towns-stats.ts` samples every torii's whole box (beams included, +0.25 m)
  against:
  - the road (its half width + 0.5 m);
  - every pole;
  - every building of every other plot.
  
  Result: 0 faults on Pass and Sakura (6 seeds + 3 fixed stages each). Inside its own plot, every piece is
  placed through `clear()`.

## Randomness and old lands

- New rolls are on new salts: `JP2_SALT` (looks, houses, trades, temple), `KON_SALT` (konbini dressing),
  `HOUSE_SALT ^ 0x5a17` (house shapes). The old `JP_SALT` stream draws as before in the unit rows. Plots that
  now become house rows or great temples change completely.
- Only Japanese plots come here, so the old 16 landscapes are untouched.
- Era-2 Japanese towns change, fixed stages included. Their roads do not change (`era2-fixed verify`).

## Checks

- tsc clean.
- `era2-check.ts 6`: fails 0.
- `era2-fixed.ts verify`: all match their seeds. No fixed road changed; their towns do change.
- `era-check`: bad 0, moved 0. The output is byte-identical to 7060a9c's.
- crash-bench and trail-fingerprint: identical to `docs/baselines/`.
- `jp-towns-stats.ts 6`: torii footprint faults 0.
- Browser: the shots above. No console errors.
- Not run: the 120-seed fingerprint (it was not asked for, and only Japanese layout changed).

## Budgets

Everything merges into the existing gb, win and metal builders, so there are no new draw calls. Not measured
in frame this round. Triangles per house are a little above the old `modern` unit. The great hall and the
walk-up stair are the heaviest new parts, and both are rare.

## Open

- An L-shaped house's collider is its whole box, including the notch in front.
- The konbini light pool lies on the pad. On a forecourt lower than the pad (town-layout's lots), it may need
  draping.
- Night lighting draws more numbers than day in the older drawers (machiya, shop and others), so small details
  (AC units, a balcony) can still differ between day and night there. The house drawer is fixed; the others
  could take the same split.
- The utility pole and vending slot in front of the Pass temple come from fabric slots and poles (other
  sessions' areas), not from the temple.
- LOW graphics not checked in the browser.

## Files

Mine: `nipponLayout.ts`, `nipponHouses.ts`, `nipponFixtures.ts`, `scripts/jp-towns-stats.ts` (new).
Shared, additive: `townKit.ts`, which gains `BuildingPart.v`, `kon` and `shop`, plus the `ShopKind` import.

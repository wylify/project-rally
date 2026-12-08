# WP3 buggy model: hand-over (branch claude/trail-wp3-buggy-2fdb53)

Files: src/trail/buggy.ts, src/trail/buggyParts.ts, src/trail/buggyPreview.ts, buggy.html (dev page, no vite.config change).
Screenshot: wp3-buggy-sheet.jpg (this folder).

## API
`new BuggyModel(colors = DEFAULT_BUGGY_COLORS)` implements VehicleModel. Members as CarModel: root, body, wheels, parts,
exhaust, shadow, update, updateShadow, restShadow, updateRigid, setLamps, lightsOn (set), braking, triangles. Plus `colors`.
`BUGGY_LAYOUT` (exported from buggy.ts).

## For WP2 (physics)
- Mounts the model was designed round: x ±0.88, y 0.14, front z 1.42, rear z -1.38 (rally Vehicle hardcodes ±0.79 / 0.02 / 1.27 / -1.25).
  The model follows WheelState.wheelPos, but with rally mounts it would ride 0.12 m lower and the tyres would sit 9 cm further in.
- restLength 0.62, wheelRadius 0.46; stands with wheel centre 0.48 below the mount, ground at y = -0.80 (rally: -0.58).
- Roof about y 0.98, light bar 1.09; Vehicle.bodyPoints top out at 0.75, side 0.88, ends ±2.05 (model: ±0.86 pods, tyres ±1.06, z -2.1..2.1).

## For WP6 (integration)
- No `spec` (CarSpec). Code keyed on model.spec (e.g. a cache by spec.id) needs its own key.
- `Wreck(car: CarModel)` and `Flames.update(car: CarModel)` are typed on the class (private fields), so cast
  `model as unknown as CarModel`, or widen those to Pick<CarModel, 'parts'|'setLamps'> / Pick<CarModel,'body'|'exhaust'>.
  MenuBackdrop.setCar(CarModel) too (uses root only). Menu/garage ground height must be BUGGY_LAYOUT.groundY.
- ULTRA LOW is read once in the constructor (halfTextures), as CarModel: rebuild on change.
- Ghost model (cars/ghostModel.ts) not looked at.

## Damage part names (damage.ts / wreck.ts unchanged)
wing = roof light bar (rear/roof damage) · bumperR = spare tyre (rear) · bumperF = bash bar (front) ·
bonnet = nose panel · mirrorL/mirrorR = side pods · shell, trim, under, lensR dent only.
Gaps: nose panel only pops loose, never comes off (Damage never returns 2 for bonnet); pods use mirror rules, so a fairly
light side hit (>~5 m/s) or hard front-corner hit drops one, with no loose state; no windscreen/glass/flaps/fitF/fitR/lensF;
Damage.effects: losing `wing` (here the light bar) cuts downforce and rear grip; light bar also breaks on rear hits.
Suspension damage has no visual (same as rally). Damage's wheel proximity test assumes |z|≈1.26 (buggy 1.4): close enough.

# WP3 trail car: hand-over (Baja Bug rework, branch claude/trail-wp3-bajabug-c6c212)

Files: src/trail/buggy.ts, buggyParts.ts, buggyGlass.ts, liveries.ts, buggyPreview.ts, buggy.html (dev page).
Preview: `?sheet`, `?liveries`, `?livery=<index|id>`, `?knock`, `?damage`, `?low`, `?lights`.

## API
`new BuggyModel(colors = DEFAULT_BUGGY_COLORS)` implements VehicleModel. Members as CarModel: root, body, wheels, parts,
exhaust, shadow, update, updateShadow, restShadow, updateRigid, setLamps, lightsOn (set), braking, triangles.
Plus `colors` and `setColors(colors)`. Exports `BUGGY_LAYOUT`, `BUGGY_LIVERIES`, `DEFAULT_BUGGY_COLORS`.

## Paint
`BuggyColors {body, accent, stripe, wheel, cage}`. Colours in buggyParts.ts are palette slots (`Slot`), not hex:
the slot is stored in the UV and looked up in a small texture (four rows; only the two tread slots differ by row). Add a colour by adding a slot in liveries.ts.
Vertex colours stay white, so Wreck's scuffs and repair work whatever the livery.

## Geometry
Mounts x ±0.95, y 0.14, front z 1.42, rear z -1.38; restLength 0.62, wheelRadius 0.51; ground at y = -0.85.
Fender edges reach x ±0.99 (tyres ±1.14), roof y 1.05, rack and its lamps about 1.27, z -2.13..2.26. BUGGY_GEOMETRY.halfL is 2.2.
Past 7 cm of wheel rise the drawn body lifts and pitches (`BUMP_ROOM`, buggy.ts), so tyres never enter the fenders.

## Damage part names (damage.ts / wreck.ts unchanged)
wing = roof light bar · bumperF = bull bar + skid plate · bumperR = cage round the engine ·
bonnet = nose lid (pops loose only) · mirrorL/mirrorR = front fenders with headlamps · shell, trim, under, lensR dent only.
glassL/glassR = smoked side windows (crack, then break).
Losing `wing` still cuts downforce and rear grip (Damage.effects).

## Windscreen and rear window (buggyGlass.ts)
Not in `parts`: both panes are one mesh under the shell that shares its vertex buffers (dents and repair follow) and
indexes the painted pane quads. `BuggyWreck` (use it instead of `Wreck`) drives them from `Damage.part('windscreen')`
and `part('rearGlass')`: intact, starburst towards the blow, smashed. One atlas for all bugs. ULTRA LOW: hidden until
damaged, no shards. A front hit alone only cracks the windscreen (damage.ts thresholds); smashing it takes a roof hit.

## Gaps
No `spec` (CarSpec); Wreck is typed on CarModel, so mode.ts casts. ULTRA LOW is read in the constructor.
Follow-ups are listed in docs/trail-mode-plan.md, "WP3 rework".

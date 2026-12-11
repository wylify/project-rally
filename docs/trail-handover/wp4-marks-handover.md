# WP4 hand-over: trail marks (branch claude/trail-wp4-marks-c417da, not pushed or merged)

Files: src/trail/{marks,smoke,tyreTracks,marksPreview}.ts, marks.html, scripts/marks-check.ts
Screenshots: wp4-shots/ next to this note (far, orbit, drive, road, knocked, thick-fog).

## API
marks.ts
- buildGateSticks(owner, gates: Gate[], road: {xs,zs,dxs,dzs}, ground: (x,z)=>number, palette: TrailBiome['smoke']): Stick[]
  (registers 'smokeStick' knock-downs itself; Stick = {x,y,z,color,side,gate,part}; Stick[] goes straight into SmokeField.build)
- buildCairns(owner, at: Inst[]): Part[]
- buildFlags(owner, at: Inst[], color = 0xff5a1a): Part[]
- buildBrokenBushes(owner, at: Inst[]): Part[]   (lie toward local +z: rot = atan2(dx,dz))
- marksShared(): (BufferGeometry|Material)[]; STICK_HEIGHT, SMOKE_BASE
smoke.ts
- new SmokeField(map?)   .build(owner, columns: {x,y,z,color,part?}[]): InstancedMesh|null
  .update(cameraPosition, dt)   .shared: Material[]   .wind: Vector2   .animated   .dispose()
  SMOKE_ANIMATED = 6, SMOKE_HEIGHT = 11
tyreTracks.ts
- tyreTrackGeometry(line: {x,z}[], ground: HeightSource | (x,z)=>y, opts): BufferGeometry|null
  opts: width 0.55, gauge 1.8, strength, step 2, wander, gaps 0.18, seed, s0, s1, fadeStart 6, fadeEnd 6
- tyreTrackMaterial(tone?), tyreTrackMesh(geo, mat), flatSource(y), WHEEL_GAP

## Draw calls (measured in marks.html, renderer.info)
1 per builder call for each of: sticks, smoke, cairns, flags, bushes, tyre tracks.
Per piece with all of them: at most 6. Triangles: stick 80, column 12, cairn 120, flag 14, bush 54,
tracks ~230-530 per 100 m of one pair (flat-hilly).

## WP6 wiring
1. View setup: one `smoke = new SmokeField()`, one `trackMat = tyreTrackMaterial()` (reuse across runs, or dispose both).
2. Add to kit.shared so disposeObj spares them: trackMat, ...smoke.shared, ...marksShared().
   Call the marksShared() add AGAIN after each buildGateSticks: coloured loose-stick geometries are made on first use.
3. EndlessView.dressPiece(pc, group) (group is at the origin, as knock needs):
     const sticks = buildGateSticks(group, tr.gatesIn(pc.a, pc.b), tr, (x,z)=>tr.heightAt(x,z), tr.trailBiome.smoke);
     smoke.build(group, sticks);
     line: for i = pc.a..pc.b step 2 (include pc.b): o = tr.lineAt(i); {x: tr.xs[i] - tr.dzs[i]*o, z: tr.zs[i] + tr.dxs[i]*o}
     g = tyreTrackGeometry(line, tr, {seed: tr.spec.seed, s0: pc.a, s1: pc.b, fadeStart: 0, fadeEnd: 0});
     if (g) group.add(tyreTrackMesh(g, trackMat));
   Corner-cutting trap sets: a second call with its own short line and default fades.
   Disposal needs nothing extra: knock.forget + InstancedMesh.dispose (disposeObj already does both) remove sticks and columns.
4. Each frame (also while paused, if smoke should keep moving): smoke.update(camera.position, dt). Optional: set smoke.wind from the weather.
5. knock.update already runs in the game; reset() stands sticks up and their smoke returns on the next smoke.update.
6. Natural marks: no placement rules yet. Suggested: cairns + broken bushes on singleLane just outside halfAt, flags where clarity is low.

## Watch out
- SIDE CONVENTION: (-dz, dx) is the driver's RIGHT (+x is left when heading +z). types.ts says TrailSample.line is "+ left";
  lineAt() actually returns an offset along (-dz,dx), i.e. + right. Use the formula above; fix the comment. Gate HUD arrows too.
- Check gatesIn(pc.a, pc.b) is complete when a piece is meshed (gates are decided only once stretches settle). Not verified here.
- Cairns, flags, bushes have no collision. They return Part[], so knock.add can be used (register a kind first); a knocked
  loose copy loses instance tint (flags would turn white).
- marks.ts adds to the stick knock Part a stand-in mesh object (knockPart) so loose sticks keep colour without extra draw calls.
  It relies on knock.ts using only geometry, material, setMatrixAt and instanceMatrix of an instanced Part.
- stageMesh `instanced()` with a huge cell still splits at x=0 / z=0; marks use their own single-mesh helper.
- Not checked: night, snow ground, ULTRA LOW, phone size, frame time, inside the real EndlessView (WP9).

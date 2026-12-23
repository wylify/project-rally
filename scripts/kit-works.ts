// Checks a whole works as the kit draws it (src/siteWorksMesh.ts), without a browser:
// - all ground is covered, no corner of any mesh is nonsense, markers and loose things stand on something;
// - nothing solid stands in the driven line;
// - a car driven through every loose thing, cone and tape knocks it away, loses little speed, and a restart puts all back;
// - it is built in small parts; what area, marker, loose thing and machine cost.
// deno run -A --unstable-sloppy-imports scripts/kit-works.ts [works.json ...]   (a SiteWorks with its `buildings`)

import './headless-dom.ts';
import * as THREE from 'three';
const S = (f: string) => import(`../src/${f}.ts`);
const { BIOMES } = await S('biomes');
const { envOf } = await S('siteKit');
const { WorksMesh, worksLoose, worksSolids } = await S('siteWorksMesh');
const { sampleWorks } = await S('siteSamples');
const { areaY } = await S('siteGround');
const { insideOf, isWorks } = await S('siteLevels');
const { knock } = await S('knock');
const env = envOf(BIOMES.find((b: any) => b.id === 'ironworks'));
let faults = 0;
const fault = (s: string) => (faults++, console.log('FAULT', s));

const sets: [string, any, any[]][] = [];
{
  const s = sampleWorks();
  sets.push(['by hand', s.works, s.buildings]);
}
for (const f of Deno.args) {
  const w = JSON.parse(await Deno.readTextFile(f));
  sets.push([f.split('/').pop()!, w, w.buildings]);
}

for (const [name, w, buildings] of sets) {
  const own = name === 'by hand';
  const m = new WorksMesh(w, buildings, env, { knock });
  let parts = 0;
  while (!m.ready(0)) parts++;
  const slow = m.slow.sort((a: any, b: any) => b[1] - a[1]).slice(0, 5).map((q: any) => q.join(' ')).join(', ');
  m.update({ x: w.wear[0][0], y: 2, z: w.wear[0][2] });

  // ---- meshes
  let bad = 0;
  m.group.traverse((o: any) => {
    const p = o.geometry?.getAttribute?.('position');
    if (p) for (let i = 0; i < p.array.length; i++) if (!Number.isFinite(p.array[i])) { bad++; break; }
  });
  if (bad) fault(`${name}: ${bad} meshes with nonsense corners`);

  // ---- what stands on what
  const { pieces, tapes } = worksLoose(w);
  const under = (x: number, y: number, z: number) => w.areas.some((a: any) => insideOf(a.poly, x, z, 0.4) && Math.abs(areaY(a, x, z) - y) < 0.35) || buildings.some((b: any) => {
    const [c, s] = [Math.cos(b.rot), Math.sin(b.rot)];
    const [dx, dz] = [x - b.x, z - b.z];
    return isWorks(b) && Math.abs(dx * c - dz * s) < b.w / 2 + 0.3 && Math.abs(dx * s + dz * c) < b.d / 2 + 0.3;
  });
  const low = pieces.filter((p: any) => !['railing', 'panel-top'].includes(p.k) && !pieces.some((q: any) => q !== p && q.y < p.y - 0.1 && q.y > p.y - 1.2 && Math.hypot(q.x - p.x, q.z - p.z) < 0.5));
  const lost = low.filter((p: any) => !under(p.x, p.y, p.z));
  if (own && lost.length) fault(`${name}: ${lost.length} things stand on nothing, first ${lost[0].k} ${lost[0].x.toFixed(1)} ${lost[0].y.toFixed(1)} ${lost[0].z.toFixed(1)}`);

  // ---- the way
  const solids = worksSolids(w, buildings);
  const hit = new Set<string>();
  for (const q of solids) {
    if (![q.x, q.z, q.rot, q.hw, q.hd, q.y0, q.y1].every(Number.isFinite)) fault(`${name}: a collider is nonsense`);
    const [c, s] = [Math.cos(q.rot), Math.sin(q.rot)];
    for (const [x, y, z] of w.wear) {
      if (y + 0.3 > q.y1 || y + 1.5 < q.y0) continue;
      const [dx, dz] = [x - q.x, z - q.z];
      if (Math.abs(dx * c - dz * s) < q.hw + 0.9 && Math.abs(dx * s + dz * c) < q.hd + 0.9) hit.add(`${q.kind} at ${q.x.toFixed(1)}, ${q.y0.toFixed(1)}, ${q.z.toFixed(1)}`);
    }
  }
  // (In a works of the generator's this is a note: its line may lead over an edge on purpose.)
  if (hit.size) own ? fault(`${name}: in the way: ${[...hit].slice(0, 4).join('; ')}`) : console.log(`  note ${name}: ${hit.size} solids near the driven line: ${[...hit].slice(0, 4).join('; ')}`);

  // ---- a car through everything loose
  const stage = { heightAt: () => -50, height: () => -50, sample: () => ({ y: -50 }) };
  const car = (x: number, y: number, z: number): any => ({ p: new THREE.Vector3(x, y, z), v: new THREE.Vector3(0, 0, 15), q: new THREE.Quaternion(), w: new THREE.Vector3(), up: new THREE.Vector3(0, 1, 0), geometry: { halfW: 0.9, halfL: 2.1 }, params: { mass: 1250 }, hits: [], softImpact: 0, softVolume: 0, impact: 0 });
  let [most, missed] = [0, 0];
  const items = () => [...(knock as any).grid.values()].flat().filter((i: any) => pieces.some((p: any) => p.knock === i.name && p.x === i.x && p.z === i.z));
  const all = items();
  if (all.length < pieces.length) fault(`${name}: ${pieces.length - all.length} of ${pieces.length} loose things cannot be hit`);
  for (const l of w.loose) {
    const c = car(l.x, l.y + 0.55, l.z - 4);
    for (let i = 0; i < 40; i++) c.p.z += 0.25, (knock as any).hitTest(c);
    most = Math.max(most, 1 - c.v.length() / 15);
  }
  for (const it of all) if (!it.knocked) {
    (knock as any).hitTest(car(it.x, it.y + 0.55, it.z));
    if (!it.knocked) missed++;
  }
  if (missed) fault(`${name}: ${missed} loose things stay when driven into`);
  const runs = [...(knock as any).tapeGrid.values()].flat();
  let whole = 0;
  for (const t of runs as any[]) {
    (knock as any).hitTest(car((t.ax + t.bx) / 2, t.ground((t.ax + t.bx) / 2, (t.az + t.bz) / 2) + 0.55, (t.az + t.bz) / 2));
    // (Along the tape a car only brushes it: once more from the side.)
    if (t.cutK < 0) {
      const c = car((t.ax + t.bx) / 2, t.ground((t.ax + t.bx) / 2, (t.az + t.bz) / 2) + 0.55, (t.az + t.bz) / 2);
      c.q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.PI / 2);
      c.v.set(15, 0, 0);
      (knock as any).hitTest(c);
    }
    if (t.cutK < 0) whole++, console.log('  untorn', [t.ax, t.az, t.bx, t.bz, t.ground(t.ax, t.az), t.ground(t.bx, t.bz)].map((v: number) => v.toFixed(2)).join(' '), 'over', t.hA, t.hB);
  }
  if (runs.length !== tapes.length || whole) fault(`${name}: ${whole} of ${tapes.length} lengths of tape do not tear`);
  knock.reset();
  if (items().some((i: any) => i.knocked)) fault(`${name}: a restart leaves things lying`);
  void stage;
  const [n, tri] = [m.halls.length, m.triangles];
  console.log(`${name}: ${n} buildings, ${w.areas.length} areas, ${w.markers.length} markers, ${pieces.length} loose pieces, ${w.machines.length} machines, ${solids.length} colliders. ${parts} parts, ${Math.round(m.spent)} ms in all, slowest ${slow || 'under 8 ms'}. ${tri} triangles besides the buildings. A pile takes ${Math.round(most * 100)} % of the speed at most.`);
  m.dispose();
}

// ---- cost of each thing
{
  const { markerPieces, loosePieces, drawPiece } = await S('siteMarkers');
  const { drawMachine } = await S('siteMachines');
  const { Skin } = await S('siteSkin');
  const { Ground, drawAreas } = await S('siteGround');
  const { works: w } = sampleWorks();
  const out: string[] = [];
  const cost = (label: string, unit: number, f: (sk: any) => number) => {
    let t = 0;
    let best = Infinity;
    for (let k = 0; k < 20; k++) {
      const sk = new Skin();
      const t0 = performance.now();
      t = f(sk);
      best = Math.min(best, performance.now() - t0);
    }
    out.push(`  ${label.padEnd(18)} ${(t / unit).toFixed(1).padStart(8)} triangles  ${((best / unit) * 1000).toFixed(1).padStart(7)} us`);
  };
  for (const kind of ['tape', 'cones', 'plastic', 'concrete', 'rail', 'tires', 'board'] as const) cost(`${kind}, a metre`, 30, (sk) => {
    for (const p of markerPieces({ kind, solid: false, pts: [[0, 0, 0], [30, 0, 0]] }, w.style, 1).pieces) drawPiece(sk, new Skin(), p);
    return sk.triangles;
  });
  for (const kind of ['pallets', 'barrels', 'boxes', 'partition', 'crates', 'sacks'] as const) cost(`${kind}, 4`, 1, (sk) => (loosePieces({ kind, x: 0, y: 0, z: 0, rot: 0, n: 4, seed: 5 }).forEach((p: any) => drawPiece(sk, new Skin(), p)), sk.triangles));
  for (const q of w.machines) cost(q.kind, 1, (sk) => drawMachine(sk, q, null, true).movers.reduce((s: number, v: any) => s + v.sk.triangles, sk.triangles));
  cost('area, 1000 m2', w.areas.length, () => {
    const g = new Ground();
    drawAreas(g, w, 5);
    return g.triangles;
  });
  console.log(out.join('\n'));
}
console.log(faults ? `${faults} FAULTS` : 'kit-works ok');
Deno.exit(faults ? 1 : 0);

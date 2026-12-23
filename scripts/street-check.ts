// The streets, stalls, bridges and parked cars of the industrial towns (package V1), over many seeds:
//   deno run -A --unstable-sloppy-imports scripts/street-check.ts [seeds a land, default 16] [first seed, default 1000]
// What is drawn is tested, triangle by triangle, against what is planned and what is driven on.
import './_headless.ts';
import { Stage } from '../src/stage.ts';
import { TRACKS, TRIAL_TRACKS, biomeById, specFromSeed, withLevels } from '../src/tracks.ts';
import { applySeason } from '../src/seasons.ts';
import { ERA } from '../src/biomes.ts';
import { Drape } from '../src/ground.ts';
import { GB } from '../src/structures.ts';
import { settings } from '../src/settings.ts';
import { sideStreet } from '../src/streetMesh.ts';
import { alongAxis, atMouth, axisOf, levelAt, onAxis, onStreet, WALK } from '../src/sideStreets.ts';
import { carStance, fabricHalf, layoutPlot, linkSupports, placeSlots, toLocal } from '../src/townKit.ts';
import { LINK_TOP, wallTop } from '../src/linkEnds.ts';
import { drawCar, type CarModel } from '../src/parkedCars.ts';
import { drawVehicle } from '../src/cityCars.ts';
import { marketStall, slabCanopy, wallAwning } from '../src/awnings.ts';
import type { Kit } from '../src/townKitMesh.ts';

const seeds = Number(Deno.args[0] ?? 16);
const first = Number(Deno.args[1] ?? 1000);
const faults = new Map<string, string[]>();
const bad = (kind: string, where: string) => (faults.get(kind) ?? faults.set(kind, []).get(kind)!).push(where);

// ------------------------------------------------------------------ parked cars: closed from all sides, wheels in the body

type T = number[];
const trisOf = (...gs: GB[]): T[] => gs.flatMap((g) => Array.from({ length: g.pos.length / 9 }, (_, i) => g.pos.slice(i * 9, i * 9 + 9)));
/** Where a ray along axis `n` through (p, q) of the two other axes meets the triangles. */
function hits(ts: T[], n: 0 | 1 | 2, p: number, q: number): number[] {
  const [a, b] = n === 0 ? [1, 2] : n === 1 ? [0, 2] : [0, 1];
  const out: number[] = [];
  for (const t of ts) {
    const [x0, y0, x1, y1, x2, y2] = [t[a], t[b], t[3 + a], t[3 + b], t[6 + a], t[6 + b]];
    const d = (x1 - x0) * (y2 - y0) - (x2 - x0) * (y1 - y0);
    if (Math.abs(d) < 1e-9) continue;
    const u = ((p - x0) * (y2 - y0) - (x2 - x0) * (q - y0)) / d;
    const v = ((x1 - x0) * (q - y0) - (p - x0) * (y1 - y0)) / d;
    if (u >= 0 && v >= 0 && u + v <= 1) out.push(t[n] + (t[3 + n] - t[n]) * u + (t[6 + n] - t[n]) * v);
  }
  return out;
}
const models: [string, (g: GB, w: GB) => void][] = (['keiWagon', 'keiVan', 'keiTruck', 'kei4x4', 'hatch', 'minivan', 'taxi', 'delivery', 'pickup'] as CarModel[]).map((model) => [model, (g, w) => drawCar(g, w, false, { model, paint: 0x808080 })]);
for (const city of ['tokyo', 'hongkong'] as const) for (const model of ['cab', 'minibus'] as const) models.push([`${city} ${model}`, (g, w) => drawVehicle(g, w, false, city, { model, x: 0, y: -0.01, z: 0, rot: 0, gx: 0, gz: 0, seed: 0 } as never)]);
for (const level of ['high', 'low'] as const) {
  settings.graphics = level;
  for (const [name, draw] of models) {
    const [g, w] = [new GB(), new GB()];
    draw(g, w);
    const ts = trisOf(g, w);
    const z = ts.flatMap((t) => [t[2], t[5], t[8]]);
    const [z0, z1] = [Math.min(...z) + 0.25, Math.max(...z) - 0.25];
    const low = Math.min(...ts.flatMap((t) => [t[1], t[4], t[7]]));
    if (Math.abs(low) > 0.02) bad('car hovers or sinks', `${name} ${level}: ${low.toFixed(2)}`);
    for (let u = 0; u <= 24; u++) {
      const zz = z0 + ((z1 - z0) * u) / 24 + 0.003;
      // From the side, all the way up from its sill; from below and from above.
      for (const y of [0.45, 0.55, 0.64, 0.7]) if (!hits(ts, 0, y, zz).length) bad('car open at the side', `${name} ${level} z ${zz.toFixed(1)} y ${y}`);
      for (const x of [-0.5, -0.2, 0.203, 0.5]) {
        const v = hits(ts, 1, x, zz);
        if (!v.length || Math.min(...v) > 0.5) bad('car open underneath', `${name} ${level} z ${zz.toFixed(1)} x ${x}`);
        if (!v.length || Math.max(...v) < 0.6) bad('car open on top', `${name} ${level} z ${zz.toFixed(1)} x ${x}`);
      }
    }
    for (const x of [-0.5, -0.2, 0.203, 0.5]) for (const y of [0.45, 0.55, 0.65]) {
      const v = hits(ts, 2, x, y);
      if (!v.some((q) => q < z0 + 0.1)) bad('car open behind', `${name} ${level} x ${x} y ${y}`);
      if (!v.some((q) => q > z1 - 0.1)) bad('car open in front', `${name} ${level} x ${x} y ${y}`);
    }
  }
}
settings.graphics = 'high';

// ------------------------------------------------------------------ stalls and awnings: held up, with an edge

/** Do these triangles hang together, and does the lot reach `base`? (Pieces within 6 cm count as joined.) */
function held(name: string, ts: T[], base: (t: T) => boolean): void {
  const box = ts.map((t) => [0, 1, 2].map((n) => [Math.min(t[n], t[3 + n], t[6 + n]) - 0.03, Math.max(t[n], t[3 + n], t[6 + n]) + 0.03]));
  const todo = ts.flatMap((t, i) => (base(t) ? [i] : []));
  const got = new Set(todo);
  while (todo.length) {
    const i = todo.pop()!;
    box.forEach((b, j) => {
      if (!got.has(j) && b.every((r, n) => r[0] <= box[i][n][1] && r[1] >= box[i][n][0])) got.add(j), todo.push(j);
    });
  }
  if (got.size < ts.length) bad('part of a stall or awning floats', `${name}: ${ts.length - got.size} triangles`);
}
for (const d of [1.5, 1.8, 2.1]) {
  const g = new GB();
  marketStall(g, 2.8, d, 0xff0000, [1, 2, 3]);
  const ts = trisOf(g);
  held(`stall ${d}`, ts, (t) => Math.min(t[1], t[4], t[7]) < 0.03);
  for (const x of [-1, 1]) for (const z of [-1, 1]) if (!ts.some((t) => Math.min(t[1], t[4], t[7]) < 0.03 && t[0] * x > 1.1 && t[2] * z > d / 2 - 0.3)) bad('stall without a post', `${d} ${x} ${z}`);
}
for (const [name, draw] of [['awning', (g: GB) => wallAwning(g, 0, 3, 0, 6, 1.2, 0xff0000)], ['canopy', (g: GB) => slabCanopy(g, 0, 3, 0, 6, 1.7, 0xff0000)]] as const) {
  const g = new GB();
  draw(g);
  held(name, trisOf(g), (t) => Math.min(t[2], t[5], t[8]) < 0.05);
}

// ------------------------------------------------------------------ the towns

const count = { stages: 0, streets: 0, yard: 0, square: 0, gate: 0, links: 0, cars: 0, points: 0 };
let worst = 0;
const specs = [
  ...[...TRACKS, ...TRIAL_TRACKS].filter((t) => t.biome === 'ironworks' || t.biome === 'docks'),
  ...['ironworks', 'docks'].flatMap((b) => Array.from({ length: seeds }, (_, k) => specFromSeed(first + k * 7919, { biome: b }, ERA))),
].map((t) => withLevels(t));
for (const spec of specs) {
  const st = new Stage(applySeason(biomeById(spec.biome), spec.season), spec);
  const f = st.fabric;
  if (!f) continue;
  count.stages++;
  const name = `${spec.biome} ${spec.id}`;
  for (const s of f.streets) {
    const m = s.mouth!;
    const q = axisOf(s);
    const at = `${name} street ${s.i}`;
    count.streets++;
    count[m.head.kind]++;
    // Drawn as in the game.
    const k = { gb: new GB(), win: new GB(), metal: new GB(), paint: new GB(), b: st.biome, fam: 'industrial', night: false, road: st, surface: null, tar: new Drape(st as never, 0.05, [3, 2], 0.018) } as unknown as Kit;
    for (const _ of sideStreet(k, s));
    const tar = k.tar!;
    const cells = new Map<string, T[]>();
    const put = (t: T) => {
      for (let x = Math.floor(Math.min(t[0], t[3], t[6])); x <= Math.max(t[0], t[3], t[6]); x++)
        for (let z = Math.floor(Math.min(t[2], t[5], t[8])); z <= Math.max(t[2], t[5], t[8]); z++) (cells.get(`${x},${z}`) ?? cells.set(`${x},${z}`, []).get(`${x},${z}`)!).push(t);
    };
    for (let i = 0; i < tar.idx.length; i += 3) put([0, 1, 2].flatMap((e) => tar.pos.slice(tar.idx[i + e] * 3, tar.idx[i + e] * 3 + 3)));
    const own = new Map(cells);
    cells.clear();
    trisOf(k.gb).forEach(put);
    const top = (map: Map<string, T[]>, x: number, z: number, under = Infinity) => Math.max(-Infinity, ...hits(map.get(`${Math.floor(x)},${Math.floor(z)}`) ?? [], 1, x, z).filter((y) => y < under));
    const inn = st.nearestIndex(onAxis(q, s.run!.mouth, 0).x, onAxis(q, s.run!.mouth, 0).z);
    // The mouth and the first of the street, every 0.6 m.
    for (let t = Math.min(...m.tc) - 14; t < Math.min(m.full + 8, m.head.t - 1); t += 0.6)
      for (let o = -16; o <= 16; o += 0.6) {
        const p = onAxis(q, t, o);
        const e = atMouth(st, s.i, q, m, p.x, p.z);
        if (e.a < 0.05 || e.i < m.a + 0.3 || e.i > m.e - 0.3 || e.f > WALK - 0.1) continue;
        count.points++;
        const g = st.heightAt(p.x, p.z);
        if (e.f < -0.05) {
          // (A point right on the line between two triangles may miss both: a centimetre to the side then.)
          const y = Math.max(top(own, p.x, p.z), top(own, p.x + 0.01, p.z + 0.007));
          if (y === -Infinity) bad('gap in the mouth', `${at} at ${t.toFixed(1)}, ${o.toFixed(1)}`);
          else if (Math.abs(y - g) > 0.12) bad('drawn off the driven ground', `${at} ${(y - g).toFixed(2)}`);
          // Next to it, half a metre on: no step in what is driven.
          for (const [dx, dz] of [[0.5, 0], [0, 0.5]]) {
            const w = atMouth(st, s.i, q, m, p.x + dx, p.z + dz);
            if (w.f > 0 && w.a > 0) continue;
            const step = Math.abs(st.heightAt(p.x + dx, p.z + dz) - g);
            worst = Math.max(worst, step);
            if (step > 0.2) bad('step in the mouth', `${at} at ${t.toFixed(1)}, ${o.toFixed(1)}: ${step.toFixed(2)} m in half a metre`);
          }
        } else if (e.f > 0.05) {
          const y = Math.max(top(cells, p.x, p.z, g + 0.6), top(cells, p.x + 0.01, p.z + 0.007, g + 0.6));
          if (y === -Infinity) bad('gap in the pavement', `${at} at ${t.toFixed(1)}, ${o.toFixed(1)}`);
          else if (y < g - 0.02) bad('pavement under the ground', `${at} ${(y - g).toFixed(2)}`);
          else if (y > g + 0.35) bad('pavement in the air', `${at} ${(y - g).toFixed(2)}`);
        }
      }
    // Its level where it leaves the road, and its slopes.
    const off = Math.abs(st.ys[inn] - levelAt(s.run!, s.run!.mouth));
    if (off > 0.45) bad('off the road\'s level', `${at}: ${off.toFixed(2)}`);
    for (let t = 1; t < s.run!.lv.length; t++) if (Math.abs(s.run!.lv[t] - s.run!.lv[t - 1]) > 0.125) bad('too steep', `${at} at ${t}`);
    // Nothing stands on the tarmac, but the rally's own closure.
    const stands = (x: number, z: number, r: number) => {
      const { t, off } = alongAxis(q, x, z);
      if (t < Math.min(...m.tc) - 14 || t > m.head.t - 0.5 || Math.abs(off) > 16) return false;
      const e = atMouth(st, s.i, q, m, x, z);
      return e.a > 0 && e.i > m.a && e.i < m.e && e.f < -Math.min(0.2, r);
    };
    for (const p of st.props) if (stands(p.x, p.z, 0.4)) bad('something stands in it', `${at}: ${p.kind}`);
    for (const p of f.poles) if (stands(p.x, p.z, 0)) bad('something stands in it', `${at}: a pole`);
    for (const r of st.rails) for (const p of r.pts) if (stands(p.x, p.z, 0)) bad('something stands in it', `${at}: a ${r.kind}`);
    for (const o of st.obstacles) if (!o.box && stands(o.x, o.z, o.r)) bad('something stands in it', `${at}: ${o.kind}`);
    // It leads somewhere: straight on past its end there is room.
    if (m.head.kind !== 'gate')
      for (let t = m.head.t; t < m.head.t + 6; t++) {
        const p = onAxis(q, t, 0);
        for (const o of st.obstaclesNear(p.x, p.z, [])) {
          const b = o.box;
          const [dx, dz] = b ? [p.x - b.cx, p.z - b.cz] : [0, 0];
          if (b ? Math.abs(dx * b.ux + dz * b.uz) < b.hw + 0.8 && Math.abs(-dx * b.uz + dz * b.ux) < b.hd + 0.8 : Math.hypot(o.x - p.x, o.z - p.z) < o.r + 0.8) bad('it runs at a wall', `${at} at ${t}`);
        }
      }
  }
  // Bridges end in a wall, on a roof or on the ground, and stand on neither road nor street.
  const half = fabricHalf(f, st);
  for (const l of f.links) {
    if (!(l.kind in LINK_TOP)) continue;
    count.links++;
    for (const e of [l.a, l.b]) {
      const p = f.plots.find((v) => v.id === e.plot);
      const o = p && toLocal(p, e.x, e.z);
      const b = p && layoutPlot(p, 'industrial').buildings.find((v) => Math.abs(o!.lx - v.lx) < v.w / 2 && Math.abs(o!.lz - v.lz) < v.d / 2);
      if (!b) bad('a bridge ends in the air', `${name} ${l.kind}`);
      else if (e.cap === undefined && e.y + LINK_TOP[l.kind]! > p!.y + wallTop(p!, b)) bad('a bridge ends over a roof', `${name} ${l.kind}`);
    }
    for (const u of linkSupports(l, st, half)) if (f.streets.some((s) => onStreet(s, st, u.x, u.z, 0))) bad('a bridge stands in a street', `${name} ${l.kind}`);
  }
  // Parked cars: every wheel on what they stand on (leant as townKitMesh.ts does).
  for (const c of placeSlots(f, 'industrial', st)) {
    if (c.thing !== 'car') continue;
    count.cars++;
    const p = f.plots.find((v) => v.id === c.plot)!;
    const { off } = carStance(p, st, c.x, c.y, c.z, c.yaw);
    if (off > 0.14) bad('a parked car hovers or sinks', `${name}: ${off.toFixed(2)}`);
    for (const s of f.streets) if (onStreet(s, st, c.x, c.z, 0.5)) bad('something stands in it', `${name} street ${s.i}: a parked car`);
  }
}
console.log(JSON.stringify(count), `largest step in half a metre ${worst.toFixed(2)} m`);
for (const [kind, list] of faults) console.log(`FAULT ${kind}: ${list.length}\n   ${list.slice(0, 4).join('\n   ')}`);
console.log(faults.size ? 'faults found' : 'no faults');
if (faults.size) Deno.exit(1);

// Does the ground show through paving, or grass stand on it? Everything is taken as it is drawn: the ground's own
// triangles (with their level of detail), the verge, the road, and every surface of the town.
//   deno run -A --unstable-sloppy-imports scripts/grass-check.ts <land | stage id | fixed:land | endless:land> [seeds, default 4] [first seed, default 1000] [low]
// Looked at from above, every 0.35 m over all planned paving (fronts, kerbs, side streets and their ends, stone streets):
//   under   ground over the paving      close   ground less than 1 cm below it      bare   no paving drawn there at all
//   grass   a tuft, bush or crop standing on paving
import './headless-dom.ts';
import { Stage } from '../src/stage.ts';
import { TRACKS, biomeById, specById, specFromSeed, withLevels } from '../src/tracks.ts';
import { applySeason } from '../src/seasons.ts';
import { ERA } from '../src/biomes.ts';
import { Nippon } from '../src/nippon.ts';
import { Industry } from '../src/industry.ts';
import { buildStageScene } from '../src/stageMesh.ts';
import { pavedTown } from '../src/kerbRuns.ts';
import { PAVEMENT, pavingAt } from '../src/stonePaving.ts';
import { creekWalkY } from '../src/nipponStream.ts';
import { onStreet, WALK } from '../src/sideStreets.ts';
import { hasFront, setbackAt, toLocal, toWorld } from '../src/townKit.ts';
import { GB } from '../src/structures.ts';
import { EndlessTrack } from '../src/endless.ts';
import { EndlessView } from '../src/endlessMesh.ts';
import { settings } from '../src/settings.ts';

// TAG=1 (with RAW=1): which function drew the paving at each spot (slow).
const drew: { x: number; y: number; z: number; by: string }[] = [];
if (Deno.env.get('TAG')) {
  const triW = GB.prototype.triW;
  GB.prototype.triW = function (a, b, c, hex, k) {
    const by = (new Error().stack ?? '').split('\n').slice(2, 10).map((l) => l.trim().split(' ')[1]).filter((n) => n && !/GB\.|^file/.test(n)).slice(0, 3).join('<');
    drew.push({ x: (a[0] + b[0] + c[0]) / 3, y: (a[1] + b[1] + c[1]) / 3, z: (a[2] + b[2] + c[2]) / 3, by });
    return triW.call(this, a, b, c, hex, k);
  };
}
// deno-lint-ignore no-explicit-any
type Any = any;
const R = 0.35;
const key = (i: number, j: number) => (i + 1e5) * 1e6 + j + 1e5;
const [what, n, first, level] = [Deno.args[0], Number(Deno.args[1] ?? 4), Number(Deno.args[2] ?? 1000), Deno.args[3]];
const SEASONS = ['spring', 'summer', 'autumn', 'winter'];
const more = Deno.env.get('MORE');
if (level === 'low') settings.graphics = 'ultra' in settings ? settings.graphics : 'low';

const endless = what.startsWith('endless:');
const specs: Any[] = endless ? Array.from({ length: n }, (_, k) => ({ id: `endless ${first + k}`, seed: first + k, biome: what.slice(8), season: SEASONS[(first + k) % 4] })) : what.startsWith('fixed:') ? TRACKS.filter((t) => t.biome === what.slice(6)) : TRACKS.some((t) => t.id === what) || what.includes(':') ? [specById(what)] : Array.from({ length: n }, (_, k) => specFromSeed(first + k * 7919, { biome: what } as Any, ERA));
/** An endless road, as it stands round the car once it has come to a town with fronts enough (`at`: the samples looked at). */
function road(b: Any, spec: Any): Any {
  const t: Any = new EndlessTrack({ biome: b, seed: spec.seed, time: 'noon', weather: 'clear', lengthKm: 16, sectorKm: 2, changing: false, biomeKm: 20, weatherRate: 1, levels: { twist: 2, hills: 2 + (spec.seed % 3), hairpins: 'mixed' }, era: ERA } as Any);
  t.view = new EndlessView(t, 1);
  t.sp = b.family === 'japan' ? new Nippon(t, b, spec.seed) : new Industry(t, b, spec.seed);
  for (let i = 60; i < 6000; i += 60) {
    while (!t.view.update(i, t.xs[i], t.zs[i], t.xs[i], t.zs[i], performance.now() + 1e6));
    t.sp.update(0.016, i, { x: t.xs[i], y: 0, z: t.zs[i] });
    t.at = [i - 40, i + 260];
    if (i > 300 && [...t.fabrics.values()].flatMap((f: Any) => f.plots).filter((p: Any) => hasFront(p) && p.i > t.at[0] && p.i < t.at[1]).length >= 24) break;
  }
  return t;
}
const joined = (t: Any): Any => { const l = [...t.fabrics.values()] as Any[]; const on = (i: number) => i > t.at[0] && i < t.at[1]; return l.length ? { plots: l.flatMap((f) => f.plots).filter((p) => on(p.i)), streets: l.flatMap((f) => f.streets).filter((p) => on(p.i)), kerbs: l.flatMap((f) => f.kerbs ?? []).filter((q) => on(q.a) && on(q.b)), poles: [], links: [], slots: [] } : null; };
const total: Record<string, number> = {};
for (const raw of specs) {
  const spec = endless ? raw : withLevels(raw);
  const b = applySeason(biomeById(spec.biome), spec.season);
  const st = (endless ? road(b, spec) : new Stage(b, spec)) as Any;
  const f = endless ? joined(st) : st.fabric;
  if (!f) { console.log(`${spec.id}: no town`); continue; }
  // ---- where paving is planned
  const seen = new Map<number, number>();
  const plain = { ...f, kerbs: [] };
  /** On a front, or on a kerb run (which narrows where it runs out)? */
  const fronts = (x: number, z: number): boolean => {
    if (pavedTown(plain, st, st.fabricIndex.plotsNear(x, z, 16), x, z)) return true;
    const i = st.nearestIndex(x, z), a = st.distanceToRoad(x, z) - st.halfAt(i);
    const side = Math.sign((x - st.xs[i]) * -st.dzs[i] + (z - st.zs[i]) * st.dxs[i]);
    return (f.kerbs ?? []).some((k: Any) => {
      if (k.front || k.side !== side || i < k.a || i > k.b) return false;
      const e = Math.min(1, k.outA ? (i - k.a) / (k.b - k.a) : 1, k.outB ? (k.b - i) / (k.b - k.a) : 1);
      return a < 0.12 + (WALK - 0.12) * e - 0.3;
    });
  };
  const spot = (i: number, j: number): number => {
    const k = key(i, j);
    let v = seen.get(k);
    if (v === undefined) {
      const [x, z] = [i * R, j * R];
      const r = st.nearestIndex(x, z);
      v = 0;
      if (r >= 0) {
        if (st.distanceToRoad(x, z) < st.halfAt(r) + 0.05) v = 1;
        else if (!st.siteOf?.(r) || !st.worksFloor?.(x, z)) {
          if (!Number.isNaN(pavingAt(st, x, z))) v = 2;
          else if (f.streets.some((s: Any) => s.mouth && Math.hypot(s.x0 - x, s.z0 - z) < 130 && onStreet(s, st, x, z, 0))) v = 3;
          else if (fronts(x, z)) v = 4;
        }
      }
      seen.set(k, v);
    }
    return v;
  };
  const cells = new Map<number, { x: number; z: number; kind: number; top: number; ground: number; verge: number }>();
  const box = (x0: number, z0: number, x1: number, z1: number) => {
    for (let i = Math.floor(x0 / R); i <= x1 / R; i++) for (let j = Math.floor(z0 / R); j <= z1 / R; j++) {
      const k = key(i, j), v = spot(i, j);
      if (v < 2 || cells.has(k)) continue;
      if (!spot(i + 1, j) || !spot(i - 1, j) || !spot(i, j + 1) || !spot(i, j - 1)) continue;
      cells.set(k, { x: i * R, z: j * R, kind: v, top: -1e9, ground: -1e9, verge: -1e9 });
    }
  };
  const round = (x: number, z: number, r: number) => box(x - r, z - r, x + r, z + r);
  for (let i = st.at?.[0] ?? 0; i < (st.at?.[1] ?? st.length); i += 3) if (st.pavedAt?.(i)) round(st.xs[i], st.zs[i], 16);
  for (const p of f.plots) if (hasFront(p)) for (let u = -p.w / 2 - 3; u <= p.w / 2 + 3; u += 3) { const s = setbackAt(p, st, u); if (!(s < 60)) continue; const q = toWorld(p.x, p.z, p.rot, u, p.d / 2 + s / 2); round(q.x, q.z, s / 2 + 2.5); }
  for (const q of f.kerbs ?? []) for (let i = Math.max(0, Math.floor(q.a)); i <= q.b; i += 3) round(st.xs[i], st.zs[i], st.halfAt(i) + 5);
  for (const s of f.streets) if (s.mouth && !s.run?.drop) { const l = Math.hypot(s.x1 - s.x0, s.z1 - s.z0) || 1; for (let t = 0; t < 110; t += 6) for (const o of [-12, 0, 12]) round(s.x0 + (s.x1 - s.x0) / l * t - (s.z1 - s.z0) / l * o, s.z0 + (s.z1 - s.z0) / l * t + (s.x1 - s.x0) / l * o, 9); }
  // ---- what is drawn there
  const put = (m: Any, to: 'top' | 'ground' | 'verge') => {
    const pos = m.geometry?.getAttribute('position');
    if (!pos || m.isInstancedMesh) return;
    m.updateWorldMatrix(true, false);
    const e = m.matrixWorld.elements, P = pos.array, ix = m.geometry.index?.array, c = ix ? ix.length : pos.count;
    const lift = to === 'top' && m.material?.polygonOffset ? 0.004 : 0;
    const at = (q: number) => { const [x, y, z] = [P[q], P[q + 1], P[q + 2]]; return [e[0] * x + e[4] * y + e[8] * z + e[12], e[1] * x + e[5] * y + e[9] * z + e[13], e[2] * x + e[6] * y + e[10] * z + e[14]]; };
    for (let q = 0; q + 2 < c; q += 3) {
      const [A, B, C] = [0, 1, 2].map((k) => at((ix ? ix[q + k] : q + k) * 3));
      const ux = B[0] - A[0], uz = B[2] - A[2], vx = C[0] - A[0], vz = C[2] - A[2], det = ux * vz - uz * vx;
      if (Math.abs(det) < 1e-7) continue;
      const [z0, z1] = [Math.min(A[2], B[2], C[2]), Math.max(A[2], B[2], C[2])];
      for (let i = Math.ceil(Math.min(A[0], B[0], C[0]) / R - 0.01); i <= Math.max(A[0], B[0], C[0]) / R + 0.01; i++) for (let j = Math.ceil(z0 / R - 0.01); j <= z1 / R + 0.01; j++) {
        const cell = cells.get(key(i, j));
        if (!cell) continue;
        const px = cell.x - A[0], pz = cell.z - A[2], s = (px * vz - pz * vx) / det, r = (ux * pz - uz * px) / det;
        if (s < -0.004 || r < -0.004 || s + r > 1.004) continue;
        const y = A[1] + s * (B[1] - A[1]) + r * (C[1] - A[1]) + lift;
        if (to !== 'top') cell[to] = Math.max(cell[to], y);
        else (cell as Any).ys ? (cell as Any).ys.push(y) : ((cell as Any).ys = [y]);
      }
    }
  };
  const cards: { x: number; y: number; z: number; w: number; h: number }[] = [];
  const beside = (o: Any) => {
    const d = o.material?.defines ?? {};
    if (o.isInstancedMesh) {
      if (!('FOLIAGE' in d)) return;
      o.geometry.computeBoundingBox();
      const bb = o.geometry.boundingBox;
      const card = o.geometry.attributes.aCard;
      for (let k = 0; k < o.count; k++) { const m = o.instanceMatrix.array.slice(k * 16, k * 16 + 16); const s = Math.hypot(m[0], m[1], m[2]), sy = Math.hypot(m[4], m[5], m[6]); if ((!card && bb.max.y < 0.9 * 3) || sy * (bb.max.y - bb.min.y) < 2.6) cards.push({ x: m[12], y: m[13], z: m[14], w: s * bb.max.x, h: sy * bb.max.y }); }
    } else if ('ROAD_EDGE' in d) put(o, 'top');
    else if ('TERRAIN' in d) put(o, o.material.polygonOffset ? 'verge' : 'ground');
  };
  if (endless) {
    st.view.root.updateMatrixWorld(true);
    st.view.root.traverse(beside);
  } else {
  const root = buildStageScene(st, level === 'low' ? 0.5 : 1) as Any;
  const T = root.userData.terrain as Any;
  for (const c of [...cells.values()].reduce((s: Set<Any>, q) => { for (const h of T.chunks) if (Math.abs(h.x - q.x) < 170 && Math.abs(h.z - q.z) < 170) s.add(h); return s; }, new Set<Any>())) {
    const steps = c.build();
    let r = steps.next();
    while (!r.done) r = steps.next();
    r.value.children.slice(0, 1).forEach((m: Any) => put(m, 'ground'));
  }
  const live = new Set(T.live.values());
  for (const o of root.children) if (!live.has(o) && !(('TERRAIN' in (o.material?.defines ?? {})) && !o.material.polygonOffset)) beside(o);
  }
  const sp = (endless ? st.sp : b.family === 'japan' ? new Nippon(st, b, spec.seed) : new Industry(st, b, spec.seed)) as Any;
  const built = new Set<Any>();
  for (let i = st.at?.[0] ?? 0; i < (st.at?.[0] ?? st.length + 200) + 1; i += 40) { sp.update(0.016, Math.min(i, st.length - 1), { x: 0, y: 0, z: 0 }); sp.forEachBuilt((s: Any) => { if (built.has(s.group)) return; built.add(s.group); s.group.traverse((m: Any) => put(m, 'top')); }); }
  // ---- compared
  const spots: { kind: string; x: number; z: number; d: number; text: string }[] = [];
  const names = ['', '', 'stone', 'street', 'front'];
  const part = (c: { x: number; z: number; kind: number }) => {
    if (c.kind !== 3) return names[c.kind];
    const s = f.streets.find((s: Any) => s.mouth && Math.hypot(s.x0 - c.x, s.z0 - c.z) < 130 && onStreet(s, st, c.x, c.z, 0));
    const l = Math.hypot(s.x1 - s.x0, s.z1 - s.z0) || 1, t = ((c.x - s.x0) * (s.x1 - s.x0) + (c.z - s.z0) * (s.z1 - s.z0)) / l;
    return t < s.mouth.full ? 'mouth' : t < s.mouth.head.t ? 'street' : `end-${s.mouth.head.kind}`;
  };
  let area = 0;
  for (const c of cells.values() as Iterable<Any>) {
    area += R * R;
    if (c.ground < -1e8) continue;
    const g = Math.max(c.ground, c.verge + 0.012);
    // (The walks of a creek and the floors of houses lie well over the ground drawn there; an awning is no paving.)
    const plan = pavingAt(st, c.x, c.z);
    const near = (c.ys ?? []).filter((y: number) => y > g - 0.8 && y < Math.max(g + 1.6, Number.isNaN(plan) ? -1e9 : plan + 0.6));
    const top = near.length ? Math.max(...near) : NaN;
    const kind = Number.isNaN(top) ? 'bare' : top < g ? 'under' : top < g + 0.01 ? 'close' : '';
    // (`pavingAt` reaches a little past the edges, over a creek's grass banks too: only where paving is really meant to be.)
    // (Nor under a house's raised foot, or in the hand's breadth past a forecourt that counts as paved for tufts.)
    if (kind === 'bare' && !(st.pavedAt?.(st.nearestIndex(c.x, c.z)) && st.distanceToRoad(c.x, c.z) - st.halfAt(st.nearestIndex(c.x, c.z)) < PAVEMENT - 0.1 && !st.fabricIndex.plotsNear(c.x, c.z, 0.15).length)) {
      const l = st.fabricIndex.plotsNear(c.x, c.z, 16).filter(hasFront).map((p: Any) => ({ p, ...toLocal(p, c.x, c.z) })).filter((q: Any) => Math.abs(q.lx) < q.p.w / 2);
      if (l.some((q: Any) => (Math.abs(q.lz) <= q.p.d / 2 + 0.05) || (q.lz > q.p.d / 2 + setbackAt(q.p, st, q.lx) && q.lz < q.p.d / 2 + setbackAt(q.p, st, q.lx) + 0.12))) continue;
    }
    if (kind && c.kind === 2) {
      const i = st.nearestIndex(c.x, c.z), out = st.distanceToRoad(c.x, c.z) - st.halfAt(i);
      const pad = kind !== 'bare' && st.fabricIndex.plotsNear(c.x, c.z, 0).some((p: Any) => hasFront(p));
      if (!pad && !(st.pavedAt(i) && out < PAVEMENT - 0.1) && !(st.creekHost && creekWalkY(st.creekHost, c.x, c.z) > -1e9) && !fronts(c.x, c.z)) continue;
    }
    if (kind && Deno.env.get('RAW')) console.log('RAW', kind, part(c), c.verge + 0.012 > c.ground ? 'V' : 'G', c.x.toFixed(2), c.z.toFixed(2), 'g', g.toFixed(2), 'plan', pavingAt(st, c.x, c.z).toFixed(2), 'all', (c.ys ?? []).map((y: number) => (y - g).toFixed(2)).join(','), 'out', (st.distanceToRoad(c.x, c.z) - st.halfAt(st.nearestIndex(c.x, c.z))).toFixed(1), 'plots', st.fabricIndex.plotsNear(c.x, c.z, 5).map((q: Any) => { const l = toLocal(q, c.x, c.z); return `${q.kind}${q.row}[side ${Math.abs(l.lx) - q.w / 2 < 0 ? 'in' : (Math.abs(l.lx) - q.w / 2).toFixed(1)} front ${(l.lz - q.d / 2).toFixed(1)} set ${setbackAt(q, st, Math.max(-q.w/2, Math.min(q.w/2, l.lx))).toFixed(1)} ${hasFront(q) ? 'F' : ''}]`; }).join(' '), drew.length ? drew.filter((d) => Math.abs(d.y - (Number.isNaN(top) ? g : top)) < 0.3).sort((p, q) => Math.hypot(p.x - c.x, p.z - c.z) - Math.hypot(q.x - c.x, q.z - c.z))[0]?.by : '');
    if (kind) spots.push({ kind: `${kind} ${part(c)}${c.verge + 0.012 > c.ground ? ' (verge)' : ''}`, x: c.x, z: c.z, d: g - top, text: '' });
  }
  for (const c of cards) {
    const q = cells.get(key(Math.round(c.x / R), Math.round(c.z / R))) as Any;
    if (!q) continue;
    const top = Math.max(-1e9, ...(q.ys ?? []).filter((y: number) => y < c.y + 1));
    if (c.y + c.h > top + 0.05) spots.push({ kind: `grass ${part(q)}`, x: c.x, z: c.z, d: c.h, text: '' });
  }
  // One line a kind; places at least 4 m apart.
  const by = new Map<string, typeof spots>();
  for (const s of spots) (by.get(s.kind) ?? by.set(s.kind, []).get(s.kind)!).push(s);
  console.log(`${spec.id} ${spec.biome} ${spec.season}: ${area.toFixed(0)} m2 of paving`);
  total.stages = (total.stages ?? 0) + 1;
  total.m2 = (total.m2 ?? 0) + Math.round(area);
  for (const [k, l] of [...by].sort((p, q) => q[1].length - p[1].length)) {
    const places: typeof spots = [];
    for (const s of l.sort((p, q) => q.d - p.d)) if (!places.some((p) => Math.hypot(p.x - s.x, p.z - s.z) < 4)) places.push(s);
    total[`${k} m2`] = +((total[`${k} m2`] ?? 0) + l.length * R * R).toFixed(1);
    total[`${k} places`] = (total[`${k} places`] ?? 0) + places.length;
    console.log(`  ${k}: ${l.length} spots, ${places.length} places: ${places.slice(0, more ? 40 : 4).map((s) => `${s.d.toFixed(2)}@${st.nearestIndex(s.x, s.z)} out ${(st.distanceToRoad(s.x, s.z) - st.halfAt(st.nearestIndex(s.x, s.z))).toFixed(1)} (${s.x.toFixed(1)},${s.z.toFixed(1)})`).join('  ')}`);
  }
}
console.log(`SUM ${JSON.stringify(total)}`);
Deno.exit(0); // (The works' planner may keep a worker open.)

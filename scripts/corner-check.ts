// Do the paved surfaces of a town meet properly where they join at sharp corners: side streets, stone streets, creek
// ends, the noses of hairpins? Everything is taken as it is drawn (as grass-check.ts), looked at from above every 0.2 m.
//   deno run -A --unstable-sloppy-imports scripts/corner-check.ts <land | stage id | fixed:land | endless:land> [seeds, default 4] [first seed, default 1000]
//   SEASON=winter  all in one season   RAW=1  each place   PIC=dir  pictures of the worst of each sort (PER, default 6)   AT=x,z  only a picture there (SIZE)   YS=x,z  the surfaces there
// Faults:
//   wedge   bare ground narrower than 1.4 m with paving on both sides: a tip, a slit, a hole in a nose
//   tip     paving narrower than 0.5 m that ends in a point
//   step    two paved surfaces side by side at levels more than 0.3 m apart
import './headless-dom.ts';
import { Stage } from '../src/stage.ts';
import { TRACKS, biomeById, specById, specFromSeed, withLevels } from '../src/tracks.ts';
import { applySeason } from '../src/seasons.ts';
import { ERA } from '../src/biomes.ts';
import { Nippon } from '../src/nippon.ts';
import { Industry } from '../src/industry.ts';
import { buildStageScene } from '../src/stageMesh.ts';
import { creekCovers, creekRuns, inChannel } from '../src/nipponStream.ts';
import { SURF } from '../src/atlas.ts';
import { axisOf, alongAxis } from '../src/sideStreets.ts';
import { hasFront } from '../src/townKit.ts';
import { EndlessTrack } from '../src/endless.ts';
import { EndlessView } from '../src/endlessMesh.ts';

// deno-lint-ignore no-explicit-any
type Any = any;
const R = 0.2;
/** How far beside the road is looked at (m). */
const SIDE = 13;
const [what, n, first] = [Deno.args[0], Number(Deno.args[1] ?? 4), Number(Deno.args[2] ?? 1000)];
const env = (k: string) => Deno.env.get(k);
const SEASONS = ['spring', 'summer', 'autumn', 'winter'];
const endless = what.startsWith('endless:');
const season = env('SEASON');
const specs: Any[] = endless ? Array.from({ length: n }, (_, k) => ({ id: `endless ${first + k}`, seed: first + k, biome: what.slice(8), season: season ?? SEASONS[(first + k) % 4] })) : what.startsWith('fixed:') ? TRACKS.filter((t) => t.biome === what.slice(6)) : TRACKS.some((t) => t.id === what) || what.includes(':') ? [specById(what)] : Array.from({ length: n }, (_, k) => specFromSeed(first + k * 61, { biome: what, season: season ?? SEASONS[k % 4] } as Any, ERA));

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
const joined = (t: Any): Any => { const l = [...t.fabrics.values()] as Any[]; const on = (i: number) => i > t.at[0] && i < t.at[1]; return l.length ? { plots: l.flatMap((f) => f.plots).filter((p) => on(p.i)), streets: l.flatMap((f) => f.streets).filter((p) => on(p.i)) } : null; };

/** A picture: rows of RGB. */
async function png(file: string, w: number, h: number, rgb: Uint8Array): Promise<void> {
  const raw = new Uint8Array(h * (w * 3 + 1));
  for (let y = 0; y < h; y++) raw.set(rgb.subarray(y * w * 3, (y + 1) * w * 3), y * (w * 3 + 1) + 1);
  const z = new Uint8Array(await new Response(new Blob([raw]).stream().pipeThrough(new CompressionStream('deflate'))).arrayBuffer());
  const crc = (d: Uint8Array) => { let c = ~0; for (const v of d) { c ^= v; for (let k = 0; k < 8; k++) c = c & 1 ? (c >>> 1) ^ 0xedb88320 : c >>> 1; } return ~c >>> 0; };
  const part = (t: string, d: Uint8Array) => { const o = new Uint8Array(d.length + 12), v = new DataView(o.buffer); v.setUint32(0, d.length); o.set(new TextEncoder().encode(t), 4); o.set(d, 8); v.setUint32(d.length + 8, crc(o.subarray(4, d.length + 8))); return o; };
  const H = new Uint8Array(13), v = new DataView(H.buffer);
  v.setUint32(0, w); v.setUint32(4, h); H.set([8, 2, 0, 0, 0], 8);
  Deno.writeFileSync(file, new Uint8Array(await new Blob([new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]), part('IHDR', H), part('IDAT', z), part('IEND', new Uint8Array())]).arrayBuffer()));
}

const dbg = env('YS')?.split(',').map(Number);
const OFF = 0, GROUND = 1, PAVED = 2, HOUSE = 3, WATER = 4;
interface Place { drew: string; id: string; kind: string; by: string; x: number; z: number; i: number; m2: number; long: number; pic: () => Promise<void> }
const all: Place[] = [];
const total: Record<string, number> = {};

for (const raw of specs) {
  const spec = endless ? raw : withLevels(raw);
  const b = applySeason(biomeById(spec.biome), spec.season);
  const st = (endless ? road(b, spec) : new Stage(b, spec)) as Any;
  const f = endless ? joined(st) : st.fabric;
  if (!f) { console.log(`${spec.id}: no town`); continue; }
  const [a0, a1] = st.at ?? [0, st.length];
  const streets = f.streets.filter((s: Any) => s.mouth && !s.run?.drop);
  // ---- the ground looked at: beside the road in town, and round the side streets' mouths
  const town = new Uint8Array(st.length);
  for (const p of f.plots) if (hasFront(p)) for (let i = Math.max(0, p.i - 25); i < Math.min(st.length, p.i + 25); i++) town[i] = 1;
  for (const s of streets) for (let i = Math.max(0, s.i - 30); i < Math.min(st.length, s.i + 30); i++) town[i] = 1;
  let [x0, z0, x1, z1] = [Infinity, Infinity, -Infinity, -Infinity];
  for (let i = a0; i < a1; i++) if (town[i]) (x0 = Math.min(x0, st.xs[i])), (x1 = Math.max(x1, st.xs[i])), (z0 = Math.min(z0, st.zs[i])), (z1 = Math.max(z1, st.zs[i]));
  if (x0 === Infinity) { console.log(`${spec.id}: no town`); continue; }
  const g0 = Math.floor((x0 - 40) / R), h0 = Math.floor((z0 - 40) / R), W = Math.ceil((x1 + 40) / R) - g0, H = Math.ceil((z1 + 40) / R) - h0;
  const near = new Uint8Array(W * H);
  const disc = (x: number, z: number, r: number) => { for (let j = Math.ceil((z - r) / R); j <= (z + r) / R; j++) { const w = Math.sqrt(Math.max(0, r * r - (j * R - z) ** 2)); if (j < h0 || j >= h0 + H) continue; for (let i = Math.max(g0, Math.ceil((x - w) / R)); i <= Math.min(g0 + W - 1, (x + w) / R); i++) near[(j - h0) * W + i - g0] = 1; } };
  for (let i = Math.max(0, a0); i < Math.min(a1, st.length); i++) if (town[i]) disc(st.xs[i], st.zs[i], st.halfAt(i) + SIDE);
  for (const s of streets) { const q = axisOf(s); for (let t = 0; t < s.mouth.full + 8; t += 2) disc(q.x0 + q.ux * t, q.z0 + q.uz * t, 8); }
  const top = new Float32Array(W * H).fill(-1e9), kind = new Uint8Array(W * H), rgb = new Uint32Array(W * H), who = new Uint8Array(W * H), gnd = new Float32Array(W * H).fill(-1e9), ref = new Float32Array(W * H);
  for (let k = 0; k < W * H; k++) if (near[k]) ref[k] = st.heightAt((g0 + (k % W)) * R, (h0 + Math.floor(k / W)) * R);
  // ---- what is drawn there, highest on top (nothing of what stands: no more than 0.4 m over the floor, paving 2 m: it may span a dip)
  const put = (m: Any, to: 'town' | 'ground' | 'verge' | 'road') => {
    const pos = m.geometry?.getAttribute('position');
    if (!pos || m.isInstancedMesh || (to === 'town' && m.material?.transparent)) return;
    m.updateWorldMatrix(true, false);
    const e = m.matrixWorld.elements, P = pos.array, ix = m.geometry.index?.array, c = ix ? ix.length : pos.count, cell = m.geometry.getAttribute('aCell')?.array, col = m.geometry.getAttribute('color');
    const lift = to === 'verge' ? 0.012 : to !== 'ground' && m.material?.polygonOffset ? 0.004 : 0;
    const at = (q: number) => { const [x, y, z] = [P[q], P[q + 1], P[q + 2]]; return [e[0] * x + e[4] * y + e[8] * z + e[12], e[1] * x + e[5] * y + e[9] * z + e[13], e[2] * x + e[6] * y + e[10] * z + e[14]]; };
    for (let q = 0; q + 2 < c; q += 3) {
      const v0 = ix ? ix[q] : q;
      const [A, B, C] = [0, 1, 2].map((k) => at((ix ? ix[q + k] : q + k) * 3));
      const ux = B[0] - A[0], uz = B[2] - A[2], vx = C[0] - A[0], vz = C[2] - A[2], det = ux * vz - uz * vx;
      if (Math.abs(det) < 1e-7) continue;
      const surf = cell ? cell[v0] : -1;
      // (Snow, plants and trodden verges lie on the ground: not paving.)
      const is = to === 'ground' || to === 'verge' || (to === 'town' && (surf === SURF.SNOW || surf === SURF.GRAIN)) ? GROUND : surf === SURF.GLASS || surf === SURF.DRYSTONE ? WATER : PAVED;
      if (to === 'town' && (surf === SURF.SNOW || surf === SURF.STEEL || surf === SURF.METAL || surf === SURF.TIMBER)) continue;
      // (Planters, rocks and the like.)
      if (to === 'town' && surf === SURF.GRAIN && Math.abs(det) < 5) continue;
      const hex = col ? ((Math.min(255, col.array[v0 * col.itemSize] * 255) << 16) | (Math.min(255, col.array[v0 * col.itemSize + 1] * 255) << 8) | Math.min(255, col.array[v0 * col.itemSize + 2] * 255)) : 0x808080;
      for (let j = Math.max(h0, Math.ceil(Math.min(A[2], B[2], C[2]) / R)); j <= Math.min(h0 + H - 1, Math.max(A[2], B[2], C[2]) / R); j++) for (let i = Math.max(g0, Math.ceil(Math.min(A[0], B[0], C[0]) / R)); i <= Math.min(g0 + W - 1, Math.max(A[0], B[0], C[0]) / R); i++) {
        const k = (j - h0) * W + i - g0;
        if (!near[k]) continue;
        const px = i * R - A[0], pz = j * R - A[2], s = (px * vz - pz * vx) / det, r = (ux * pz - uz * px) / det;
        if (s < -0.004 || r < -0.004 || s + r > 1.004) continue;
        const y = A[1] + s * (B[1] - A[1]) + r * (C[1] - A[1]) + lift;
        if (dbg && Math.abs(i * R - dbg[0]) < 0.11 && Math.abs(j * R - dbg[1]) < 0.11) console.log('YS', to, surf, y.toFixed(3), 'floor', ref[k].toFixed(3), 'area', (Math.abs(det) / 2).toFixed(2));
        if (is === GROUND && to !== 'town') gnd[k] = Math.max(gnd[k], y);
        if (to === 'town' && surf === SURF.GRAIN && y > ref[k] + 0.07) continue;
        if (y <= top[k] || y > ref[k] + (surf === SURF.STONE || surf === SURF.CONCRETE || (to === 'town' && surf < 0) ? 2.2 : 0.4)) continue;
        top[k] = y;
        kind[k] = is;
        who[k] = to === 'ground' ? 100 : to === 'verge' ? 101 : to === 'road' ? 102 : surf + 1;
        rgb[k] = hex;
      }
    }
  };
  const beside = (o: Any) => {
    const d = o.material?.defines ?? {};
    if (o.isInstancedMesh) return;
    if ('ROAD_EDGE' in d) put(o, 'road');
    else if ('TERRAIN' in d) put(o, o.material.polygonOffset ? 'verge' : 'ground');
  };
  if (endless) {
    st.view.root.updateMatrixWorld(true);
    st.view.root.traverse(beside);
  } else {
    const root = buildStageScene(st, 1) as Any;
    const T = root.userData.terrain as Any;
    for (const c of T.chunks) {
      if (c.x + 90 < x0 - 40 || c.x - 90 > x1 + 40 || c.z + 90 < z0 - 40 || c.z - 90 > z1 + 40) continue;
      const steps = c.build();
      let r = steps.next();
      while (!r.done) r = steps.next();
      r.value.children.slice(0, 1).forEach((m: Any) => put(m, 'ground'));
    }
    const live = new Set(T.live.values());
    for (const o of root.children) if (!live.has(o) && !('TERRAIN' in (o.material?.defines ?? {}) && !o.material.polygonOffset)) beside(o);
  }
  const sp = (endless ? st.sp : b.family === 'japan' ? new Nippon(st, b, spec.seed) : new Industry(st, b, spec.seed)) as Any;
  const built = new Set<Any>();
  for (let i = a0; i < (endless ? a0 + 1 : st.length + 200); i += 40) { sp.update(0.016, Math.min(Math.max(0, i), st.length - 1), { x: 0, y: 0, z: 0 }); sp.forEachBuilt((s: Any) => { if (built.has(s.group)) return; built.add(s.group); s.group.traverse((m: Any) => put(m, 'town')); }); }
  // Houses, whatever is drawn there; the creek's bed.
  const box = (p: { x: number; z: number; rot: number }, hw: number, hd: number) => { const r = Math.hypot(hw, hd), cs = Math.cos(p.rot), sn = Math.sin(p.rot); for (let j = Math.max(h0, Math.ceil((p.z - r) / R)); j <= Math.min(h0 + H - 1, (p.z + r) / R); j++) for (let i = Math.max(g0, Math.ceil((p.x - r) / R)); i <= Math.min(g0 + W - 1, (p.x + r) / R); i++) { const dx = i * R - p.x, dz = j * R - p.z; if (Math.abs(dx * cs - dz * sn) < hw && Math.abs(dx * sn + dz * cs) < hd) kind[(j - h0) * W + i - g0] = HOUSE; } };
  for (const p of f.plots) box(p, p.w / 2, p.d / 2);
  for (const s of streets) for (const h of s.homes ?? []) box(h, h.w / 2, h.d / 2);
  if (st.creekHost && creekRuns(st.creekHost).length) for (let k = 0; k < W * H; k++) if (near[k]) { const x = (g0 + (k % W)) * R, z = (h0 + Math.floor(k / W)) * R; if (creekCovers(st.creekHost, x, z, 0.5) && inChannel(st.creekHost, x, z, 0.1)) kind[k] = WATER; }
  for (let k = 0; k < W * H; k++) if (!near[k]) kind[k] = OFF;
  // ---- narrow parts: what no disc of radius r fits into
  const narrow = (inside: (k: number) => boolean, r: number): Uint8Array => {
    const c = r / R, d: number[] = [];
    for (let j = -Math.floor(c); j <= c; j++) for (let i = -Math.floor(c); i <= c; i++) if (i * i + j * j <= c * c) d.push(j * W + i);
    const m = Math.ceil(c), wide = new Uint8Array(W * H), out = new Uint8Array(W * H);
    for (let j = m; j < H - m; j++) for (let i = m; i < W - m; i++) { const k = j * W + i; if (near[k] && inside(k) && d.every((o) => inside(k + o))) for (const o of d) wide[k + o] = 1; }
    for (let k = 0; k < W * H; k++) if (near[k] && inside(k) && !wide[k]) out[k] = 1;
    return out;
  };
  const eight = [1, -1, W, -W, W + 1, W - 1, -W + 1, -W - 1];
  const groups = (m: Uint8Array): number[][] => { const out: number[][] = []; for (let k = 0; k < W * H; k++) if (m[k]) { const l = [k]; m[k] = 0; for (let q = 0; q < l.length; q++) for (const o of eight) if (m[l[q] + o]) (m[l[q] + o] = 0), l.push(l[q] + o); out.push(l); } return out; };
  const pos = (k: number) => ({ x: (g0 + (k % W)) * R, z: (h0 + Math.floor(k / W)) * R });
  const byWhat = (x: number, z: number): string => {
    for (const s of streets) { const { t, off } = alongAxis(axisOf(s), x, z); if (t > -14 && t < s.mouth.full + 3 && Math.abs(off) < 14) return 'mouth'; }
    if (st.creekHost) for (const run of creekRuns(st.creekHost)) { for (const q of [run.pts[0], run.pts[run.pts.length - 1]]) if (Math.hypot(q.x - x, q.z - z) < 12) return run.side === 0 ? 'hairpin creek end' : 'creek end'; if (run.pts.some((q: Any) => Math.hypot(q.x - x, q.z - z) < 7)) return 'creek'; }
    const i = st.nearestIndex(x, z);
    if (st.pavedAt?.(i) && !(st.pavedAt(i - 8) && st.pavedAt(i + 8))) return 'end of stone';
    for (let k = 25; k < 90; k++) for (const j of [i - k, i + k]) if (j >= 0 && j < st.length && Math.hypot(st.xs[j] - x, st.zs[j] - z) < st.halfAt(j) + SIDE) return 'nose';
    return st.pavedAt?.(i) ? 'along stone' : 'along';
  };
  const pic = (x: number, z: number, file: string, size = 26) => async () => {
    const N = 520, out = new Uint8Array(N * N * 3);
    for (let v = 0; v < N; v++) for (let u = 0; u < N; u++) {
      const i = Math.round((x - size / 2 + (u / N) * size) / R) - g0, j = Math.round((z - size / 2 + (v / N) * size) / R) - h0, k = j * W + i;
      if (i < 0 || j < 0 || i >= W || j >= H || kind[k] === OFF) continue;
      const base = kind[k] === GROUND ? 0xf0f0ff : kind[k] === HOUSE ? 0x5a3030 : kind[k] === WATER ? 0x2060a0 : rgb[k];
      const sh = 1 + Math.max(-0.4, Math.min(0.4, (top[k] - (top[k - W - 1] ?? 0)) * 3));
      for (let c = 0; c < 3; c++) out[(v * N + u) * 3 + c] = Math.min(255, ((base >> (16 - 8 * c)) & 255) * sh * (kind[k] === PAVED ? 1.25 : 1));
    }
    await png(file, N, N, out);
  };
  if (env('AT')) { const [x, z] = env('AT')!.split(',').map(Number); await pic(x, z, `${env('PIC') ?? '.'}/${spec.id.replace(/\W+/g, '_')}_${Math.round(x)}_${Math.round(z)}.png`, Number(env('SIZE') ?? 26))(); continue; }
  const found: Place[] = [];
  const add = (l: number[], name: string, least: number) => {
    const m2 = l.length * R * R;
    if (m2 < least) return;
    const c = pos(l[l.length >> 1]), by = who[l[l.length >> 1]] === 100 ? 'ground' : who[l[l.length >> 1]] === 101 ? 'verge' : `town ${who[l[l.length >> 1]] - 1}`;
    let long = 0;
    for (const k of l) { const p = pos(k), q = pos(l[0]); long = Math.max(long, Math.hypot(p.x - q.x, p.z - q.z)); }
    const i = st.nearestIndex(c.x, c.z);
    if (i < 0) return;
    found.push({ drew: by, id: spec.id, kind: name, by: byWhat(c.x, c.z), x: c.x, z: c.z, i, m2, long, pic: pic(c.x, c.z, `${env('PIC')}/${byWhat(c.x, c.z).replace(/ /g, '-')}_${String(spec.id).replace(/\W+/g, '_')}_${i}_${name}.png`) });
  };
  // Both its sides paved: paving on opposite sides of some of it, less than 1.6 m apart (a house's foot is none).
  const between = (l: number[]) => { let n = 0; for (const k of l) for (const [dx, dz] of [[1, 0], [0, 1], [1, 1], [1, -1]]) { const hit = (s: number) => { for (let q = 1; q <= 8; q++) { const v = kind[k + s * q * (dx + dz * W)]; if (v === PAVED) { for (let g = 1; g <= 4; g++) if (kind[k + s * (q + g) * (dx + dz * W)] === HOUSE) return false; return true; } if (v !== GROUND) return false; } return false; }; if (hit(1) && hit(-1)) { n++; break; } } return n; };
  for (const l of groups(narrow((k) => kind[k] === GROUND || kind[k] === HOUSE || kind[k] === WATER || kind[k] === OFF, 0.7))) {
    const g = l.filter((k) => kind[k] === GROUND);
    // (Not the strip before a house, or the gap between two, that only ends at paving.)
    const b = between(g);
    if (b * R * R > 0.12 && b > g.length * 0.4) add(g, 'wedge', 0.16);
  }
  for (const l of groups(narrow((k) => kind[k] !== GROUND, 0.3))) { const p = l.filter((k) => kind[k] === PAVED); if (p.length) add(p, 'tip', 0.2); }
  const steps = new Uint8Array(W * H);
  for (let k = W; k < W * H - W; k++) if (kind[k] === PAVED) for (const o of [1, W]) if (kind[k + o] === PAVED && Math.abs(top[k + o] - top[k]) > 0.3) steps[k] = 1;
  for (const l of groups(steps)) if (l.length > 8) add(l, 'step', 0.3);
  total.stages = (total.stages ?? 0) + 1;
  for (const p of found) { const k = `${p.kind} ${p.by}`; total[k] = (total[k] ?? 0) + 1; total[`${k} m2`] = +((total[`${k} m2`] ?? 0) + p.m2).toFixed(1); total[`${p.kind} m2`] = +((total[`${p.kind} m2`] ?? 0) + p.m2).toFixed(1); }
  all.push(...found);
  console.log(`${spec.id} ${spec.biome} ${spec.season}: ${streets.length} streets; ${['wedge', 'tip', 'step'].map((k) => `${k} ${found.filter((p) => p.kind === k).length}`).join(', ')}`);
  if (env('RAW')) for (const p of found.sort((p, q) => q.m2 - p.m2)) console.log(`   ${p.kind} ${p.by} @${p.i} ${p.drew} ${p.m2.toFixed(2)} m2 long ${p.long.toFixed(1)} (${p.x.toFixed(1)},${p.z.toFixed(1)})`);
}
if (env('PIC')) {
  const per = Number(env('PER') ?? 6);
  const many: Record<string, number> = {};
  for (const p of all.filter((p) => p.kind !== 'step').sort((p, q) => q.m2 - p.m2)) {
    if ((many[p.by] = (many[p.by] ?? 0) + 1) > per) continue;
    await p.pic();
    console.log('PIC', p.by, p.kind, p.id, p.i, p.m2.toFixed(1), `(${p.x.toFixed(1)},${p.z.toFixed(1)})`);
  }
}
console.log(`SUM ${JSON.stringify(Object.fromEntries(Object.entries(total).sort()))}`);
Deno.exit(0); // (The works' planner may keep a worker open.)

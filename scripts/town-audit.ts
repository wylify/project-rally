// Town layout audit (era 2): how high the plots stand over the street in front
// of them, where the side streets meet the road, and the parked cars.
//   deno run -A --unstable-sloppy-imports scripts/town-audit.ts [seeds per land] [land ids...]
import { Stage } from '../src/stage.ts';
import { specById, specFromSeed, withLevels, biomeById } from '../src/tracks.ts';
import { applySeason } from '../src/seasons.ts';
import { BIOMES, ERA } from '../src/biomes.ts';
import { hasFront, placeSlots, toWorld } from '../src/townKit.ts';

const n = Number(Deno.args[0] ?? 4);
const only = Deno.args.slice(1).filter((a) => !a.startsWith('ids='));
/** `ids=seed:12+B19H1,...`: the flights, streets and creeks of these stages only. */
const IDS = Deno.args.find((a) => a.startsWith('ids='))?.slice(4).split(',');
const lands = BIOMES.filter((b) => b.era === 2 && (!only.length || only.includes(b.id)));
for (const b of lands) {
  let plots = 0, high = 0, tall = 0, back = 0, cars = 0, km = 0, streets = 0, lift = 0;
  const worst: string[] = [];
  for (let k = 0; k < n; k++) {
    const seed = 100 + k * 7919;
    const spec = withLevels(specFromSeed(seed, { biome: b.id }, ERA));
    const st = new Stage(applySeason(biomeById(spec.biome), spec.season), spec);
    const f = st.fabric!;
    km += (st.finishIndex - st.startIndex) / 1000;
    for (const p of f.plots) {
      plots++;
      // Ground along the front edge, and the street it faces.
      let gf = 0;
      for (let a = 0; a <= 4; a++) {
        const q = toWorld(p.x, p.z, p.rot, (a / 4 - 0.5) * p.w, p.d / 2);
        gf += st.heightAt(q.x, q.z) / 5;
      }
      const street = p.row === 0 ? Math.max(gf, st.ys[p.i]) : gf;
      const face = p.y - Math.min(street, gf);
      let gmax = -1e9;
      for (let a = 0; a <= 4; a++) for (let e = 0; e <= 4; e++) {
        const q = toWorld(p.x, p.z, p.rot, (a / 4 - 0.5) * p.w, (e / 4 - 0.5) * p.d);
        gmax = Math.max(gmax, st.heightAt(q.x, q.z));
      }
      if (gmax - p.y > 2.5) back++;
      if (face > 1.6) high++;
      if (face > 3) {
        tall++;
        if (worst.length < 6) worst.push(`${spec.id}@${p.i}s${p.side}r${p.row} ${p.kind} face ${face.toFixed(1)}`);
      }
    }
    for (const s of f.streets) {
      streets++;
      const g = st.heightAt(s.x0, s.z0);
      if (Math.abs(s.y - g) > 0.6) lift++;
    }
    cars += placeSlots(f, b.family!, st).filter((t) => t.thing === 'car').length;
  }
  console.log(`${b.id.padEnd(9)} ${km.toFixed(1)} km  plots ${plots}  face>1.6 ${high}  face>3 ${tall}  hill>2.5 over pad ${back}  streets ${streets} (mouth off ground ${lift})  roadside cars ${cars} (${(cars / km).toFixed(1)}/km)`);
  for (const w of worst) console.log('   ', w);
}

// ---- parked cars: what stands in their footprint (stage obstacles only: the set pieces add theirs when drawn)
import { CAR_L, CAR_W, layoutPlot, lotCars } from '../src/townKit.ts';
import type { Obstacle } from '../src/stage.ts';
console.log('\ncars hit by something solid (trees, posts, poles, rails, walls):');
for (const b of lands) {
  let total = 0, hit = 0;
  const kinds: Record<string, number> = {};
  const ex: string[] = [];
  for (let k = 0; k < n; k++) {
    const seed = 100 + k * 7919;
    const spec = withLevels(specFromSeed(seed, { biome: b.id }, ERA));
    const st = new Stage(applySeason(biomeById(spec.biome), spec.season), spec);
    const f = st.fabric!;
    const cars: { x: number; z: number; yaw: number; plot: number }[] = [];
    for (const t of placeSlots(f, b.family!, st)) if (t.thing === 'car') cars.push(t);
    for (const p of f.plots) for (const c of lotCars(p, layoutPlot(p, b.family!))) cars.push({ ...c, plot: p.id });
    const tmp: Obstacle[] = [];
    for (const c of cars) {
      total++;
      const ux = Math.cos(c.yaw), uz = -Math.sin(c.yaw);
      const vx = Math.sin(c.yaw), vz = Math.cos(c.yaw);
      let what = '';
      for (const o of st.obstaclesNear(c.x, c.z, tmp)) {
        if (o.box) continue; // buildings, pads, fences, the cars themselves
        const dx = o.x - c.x, dz = o.z - c.z;
        const a = Math.abs(dx * ux + dz * uz) - CAR_W / 2;
        const l = Math.abs(dx * vx + dz * vz) - CAR_L / 2;
        const d = Math.hypot(Math.max(0, a), Math.max(0, l));
        if (d < o.r * o.scale - 0.05) { what = o.kind + (o.sp ? ':' + o.sp : '') + (o.tx !== undefined ? ':rail' : '') + (o.h ? ':h' + o.h.toFixed(1) : '') + ':r' + o.r.toFixed(2); break; }
      }
      if (what) {
        hit++;
        kinds[what] = (kinds[what] ?? 0) + 1;
        if (ex.length < 3) ex.push(`${spec.id}@${st.nearestIndex(c.x, c.z)} ${what}`);
      }
    }
  }
  console.log(`${b.id.padEnd(9)} cars ${total}  hit ${hit}  ${JSON.stringify(kinds)}  ${ex.join(', ')}`);
}

// ---- town-layout-4: the flights and what stands near the road, as drawn (set pieces built headless)
import './_headless.ts';
import { boxesMeet, flightBox, townLog, walkedAt } from '../src/townKit.ts';
import type { GateBox } from '../src/townKit.ts';
import { Nippon } from '../src/nippon.ts';
import { Industry } from '../src/industry.ts';
import { TRACKS } from '../src/tracks.ts';

/** Every stage to audit: the seeds per land and the fixed era-2 stages. */
function* auditStages(): Generator<{ id: string; land: string; st: Stage }> {
  if (IDS) {
    for (const id of IDS) {
      const spec = withLevels(specById(id));
      yield { id, land: spec.biome, st: new Stage(applySeason(biomeById(spec.biome), spec.season), spec) };
    }
    return;
  }
  for (const b of lands) {
    for (let k = 0; k < n; k++) {
      const spec = withLevels(specFromSeed(100 + k * 7919, { biome: b.id }, ERA));
      yield { id: spec.id, land: b.id, st: new Stage(applySeason(biomeById(spec.biome), spec.season), spec) };
    }
    for (const t of TRACKS.filter((t) => t.biome === b.id)) {
      const spec = withLevels(t);
      yield { id: t.id, land: b.id, st: new Stage(applySeason(biomeById(spec.biome), spec.season), spec) };
    }
  }
}

type Group_ = { traverse(f: (o: Mesh_) => void): void };
const built = new Set<Group_>();
/** Builds every stretch of the stage's set pieces with the log on. */
function drawn(st: Stage): void {
  townLog.on = true;
  townLog.flights.length = 0;
  townLog.things.length = 0;
  const b = st.biome;
  const sp = b.family === 'japan' ? new Nippon(st as never, b, st.spec.seed) : new Industry(st as never, b, st.spec.seed);
  built.clear();
  for (let i = st.startIndex; i < st.finishIndex + 200; i += 40) {
    sp.update(0.016, Math.min(i, st.length - 1), { x: 0, y: 0, z: 0 } as never);
    if (st.pavedAt) (sp as unknown as { forEachBuilt(f: (s: { group: Group_ }) => void): void }).forEachBuilt((s) => built.add(s.group));
  }
  townLog.on = false;
}

/** The stone streets (stoneStreet.ts): how level and wide they are, and grass or ground over the paving drawn beside them. */
import { PAVEMENT, pavingAt } from '../src/stonePaving.ts';
import { streetFaults } from './_street.ts';
import { SURF } from '../src/atlas.ts';
import { isOld } from '../src/nipponOld.ts';
const stoneSum: Record<string, number> = {};
const stoneEx: string[] = [];
const PAVED = new Set<number>([SURF.STONE, SURF.CONCRETE]);
type Mesh_ = { geometry?: { getAttribute(n: string): { array: ArrayLike<number>; count: number } | undefined; index: { array: ArrayLike<number> } | null }; isInstancedMesh?: boolean };
/** The drawn terrain at (x, z): the grid's vertices as lowered for the drawing. */
function drawnGround(st: Stage, x: number, z: number): number {
  const gx = (x - st.ox) / 2.5, gz = (z - st.oz) / 2.5;
  const i = Math.floor(gx), j = Math.floor(gz), tx = gx - i, tz = gz - j;
  const V = (a: number, b: number) => { const y = st.height[b * st.nx + a]; return st.meshY ? st.meshY(st.ox + a * 2.5, st.oz + b * 2.5, y) : y; };
  const A = V(i, j), B = V(i + 1, j), C = V(i, j + 1), D = V(i + 1, j + 1);
  return tx + tz <= 1 ? A + (B - A) * tx + (C - A) * tz : D + (C - D) * (1 - tx) + (B - D) * (1 - tz);
}
function streets(id: string, land: string, st: Stage): void {
  if (!st.pavedAt || st.biome.family !== 'japan') return;
  const add = (k: string, v: number) => (stoneSum[k] = (stoneSum[k] ?? 0) + v);
  for (const d of (st.fullness?.districts ?? []).filter((q) => isOld(q.kind))) {
    const r = streetFaults(st as never, d.from, d.to);
    add('metres', r.n);
    for (const [k, v] of Object.entries(r.faults)) add(k, v);
    for (const e of r.ex) if (stoneEx.length < 8) stoneEx.push(`${id} ${d.kind}: ${e}`);
  }
  // Paving: every level piece of stone or concrete drawn within 9 m of a stone street.
  let seen = 0, over = 0;
  for (const g of built) g.traverse((m) => {
    const pos = m.geometry?.getAttribute('position'), cell = m.geometry?.getAttribute('aCell');
    if (!pos || !cell || m.isInstancedMesh) return;
    const P = pos.array, ix = m.geometry!.index?.array, n = ix ? ix.length : pos.count;
    for (let t = 0; t + 2 < n; t += 3) {
      const [a, b, c] = [0, 1, 2].map((q) => (ix ? ix[t + q] : t + q));
      if (!PAVED.has(cell.array[a])) continue;
      const ux = P[b * 3] - P[a * 3], uy = P[b * 3 + 1] - P[a * 3 + 1], uz = P[b * 3 + 2] - P[a * 3 + 2];
      const vx = P[c * 3] - P[a * 3], vy = P[c * 3 + 1] - P[a * 3 + 1], vz = P[c * 3 + 2] - P[a * 3 + 2];
      const ny = uz * vx - ux * vz, l = Math.hypot(uy * vz - uz * vy, ny, ux * vy - uy * vx);
      if (l < 0.3 || ny / l < 0.95) continue;
      const cx = (P[a * 3] + P[b * 3] + P[c * 3]) / 3, cz = (P[a * 3 + 2] + P[b * 3 + 2] + P[c * 3 + 2]) / 3;
      const i = st.nearestIndex(cx, cz);
      if (i < 0 || !st.pavedAt!(i) || st.distanceToRoad(cx, cz) > st.halfAt(i) + 9) continue;
      // (Under a flight of steps: each step's upper ones cover it.)
      if (townLog.things.some((q) => q.kind === 'flight' && boxesMeet(q.box, { x: cx, z: cz, rot: 0, hw: 0.05, hd: 0.05 }))) continue;
      seen++;
      let most = 0;
      for (const [p, q, r] of [[1 / 3, 1 / 3, 1 / 3], [0.8, 0.1, 0.1], [0.1, 0.8, 0.1], [0.1, 0.1, 0.8], [0.45, 0.45, 0.1], [0.45, 0.1, 0.45], [0.1, 0.45, 0.45]]) {
        const x = P[a * 3] * p + P[b * 3] * q + P[c * 3] * r, y = P[a * 3 + 1] * p + P[b * 3 + 1] * q + P[c * 3 + 1] * r, z = P[a * 3 + 2] * p + P[b * 3 + 2] * q + P[c * 3 + 2] * r;
        most = Math.max(most, drawnGround(st, x, z) - y);
      }
      // (A small stone top with no paving planned there: a plinth or a step set into a slope, not a walk.)
      if (l / 2 < 1.6 && most < 0.1 && Number.isNaN(pavingAt(st as never, cx, cz))) continue;
      if (most > 0.02 && most < 1) {
        over++;
        if (stoneEx.length < 30) stoneEx.push(`${id}: ground ${most.toFixed(2)} over paving at sample ${i}, ${(st.distanceToRoad(cx, cz) - st.halfAt(i)).toFixed(1)} m off the road, surf ${cell.array[a]} area ${(l / 2).toFixed(1)}`);
      }
    }
  });
  add('pieces', seen);
  add('ground over paving', over);
  void land;
}

const TOL = 0.05;
console.log('\nflights (both ends on what they serve within 5 cm, no side in the air) and things near the road (gates, flights, footbridge feet) against rails, posts, props, poles and each other:');
const sum: Record<string, Record<string, number>> = {};
const shown: Record<string, number> = {};
for (const { id, land, st } of auditStages()) {
  drawn(st);
  const plots = st.fabric!.plots;
  const surface = (x: number, z: number) => walkedAt(plots, st, x, z);
  const S = (sum[land] ??= {});
  const bad = (what: string, note: string) => {
    S[what] = (S[what] ?? 0) + 1;
    if ((shown[what] = (shown[what] ?? 0) + 1) <= 3) console.log(`    ${what} ${id}@${note}`);
  };
  const at = (x: number, z: number) => st.nearestIndex(x, z);
  for (const f of townLog.flights) {
    S[f.kind] = (S[f.kind] ?? 0) + 1;
    // Out from each end by 0.15 m, onto what it serves.
    const ux = f.top.x - f.foot.x, uz = f.top.z - f.foot.z;
    const ul = Math.hypot(ux, uz) || 1;
    const fx = f.foot.x - (ux / ul) * 0.15, fz = f.foot.z - (uz / ul) * 0.15;
    const tx = f.top.x + (ux / ul) * 0.15, tz = f.top.z + (uz / ul) * 0.15;
    const fs = surface(fx, fz);
    const ts = surface(tx, tz);
    if (Math.abs(fs - f.foot.y) > TOL) bad(`${f.kind}:foot-off`, `${at(fx, fz)} ${(f.foot.y - fs).toFixed(2)} (${fx.toFixed(1)},${fz.toFixed(1)})`);
    // (A footbridge's top is its deck, over the road.)
    if (f.kind !== 'footbridge' && Math.abs(ts - f.top.y) > TOL) bad(`${f.kind}:top-off`, `${at(tx, tz)} ${(f.top.y - ts).toFixed(2)}`);
    for (const [e, out] of [[f.foot, -0.15], [f.top, 0.15]] as const) {
      if (f.kind === 'footbridge' && e === f.top) continue;
      for (const s of [-1, 1]) {
        const g = surface(e.x + e.ax * s * 0.95 + (ux / ul) * out, e.z + e.az * s * 0.95 + (uz / ul) * out);
        if (g < e.bottom - TOL) { bad(`${f.kind}:end-in-air`, `${at(e.x, e.z)} ${(e.bottom - g).toFixed(2)}`); break; }
      }
    }
    let air = 0;
    for (const q of f.sides) air = Math.max(air, q.y - surface(q.x, q.z));
    if (air > TOL) bad(`${f.kind}:side-in-air`, `${at(f.foot.x, f.foot.z)} ${air.toFixed(2)}`);
  }
  streets(id, land, st);
  // Things against the road's rails, posts, props and the fabric's poles, and against each other.
  const near: { x: number; z: number; r: number; what: string; rail?: boolean }[] = [];
  for (const r of st.rails) for (let k = 0; k + 1 < r.pts.length; k++) {
    const a = r.pts[k], c = r.pts[k + 1];
    const m = Math.max(1, Math.ceil(Math.hypot(c.x - a.x, c.z - a.z) / 0.5));
    for (let j = 0; j <= m; j++) near.push({ x: a.x + ((c.x - a.x) * j) / m, z: a.z + ((c.z - a.z) * j) / m, r: 0.15, what: 'rail:' + r.kind });
  }
  for (const o of st.obstacles) if (!o.box && o.kind !== 'house' && o.kind !== 'tree') near.push({ x: o.x, z: o.z, r: Math.min(o.r * o.scale, 0.8), what: 'obstacle:' + o.kind, rail: o.tx !== undefined });
  for (const p of st.props) if (p.kind !== 'spectator' && p.kind !== 'umbrella') near.push({ x: p.x, z: p.z, r: 0.35, what: 'prop:' + p.kind });
  for (const q of st.fabric!.poles) near.push({ x: q.x, z: q.z, r: 0.2, what: 'pole' });
  const things = townLog.things;
  for (let a = 0; a < things.length; a++) {
    const t = things[a];
    S['thing:' + t.kind] = (S['thing:' + t.kind] ?? 0) + 1;
    let hit = '';
    for (const o of near) {
      // (A footbridge's own stair colliders.)
      if (t.kind === 'footbridge-foot' && o.what === 'obstacle:wall' && !o.rail) continue;
      if ((o.x - t.box.x) ** 2 + (o.z - t.box.z) ** 2 > (t.box.hw + t.box.hd + o.r + 1) ** 2) continue;
      if (boxesMeet(t.box, { x: o.x, z: o.z, rot: 0, hw: o.r, hd: o.r })) { hit = o.what; break; }
    }
    for (let c = 0; !hit && c < things.length; c++) {
      if (c === a) continue;
      const u = things[c];
      if (t.plots.some((p) => p >= 0 && u.plots.includes(p))) continue;
      // A gate over its own flight (on its line) is meant.
      const pair = t.kind === 'gate' ? [t, u] : u.kind === 'gate' ? [u, t] : null;
      if (pair && pair[1].kind !== 'gate') {
        const [g, fl] = pair as [typeof t, typeof t];
        const lat = Math.abs((g.box.x - fl.box.x) * Math.cos(fl.box.rot) - (g.box.z - fl.box.z) * Math.sin(fl.box.rot));
        if (lat < 1) continue;
      }
      if (boxesMeet(t.box, u.box)) hit = u.kind;
    }
    if (hit) bad(`clash:${t.kind}~${hit}`, `${at(t.box.x, t.box.z)}`);
  }
}
for (const [land, s] of Object.entries(sum)) {
  const counts = Object.entries(s).filter(([k]) => !k.includes(':') || k.startsWith('thing:')).map(([k, v]) => `${k.replace('thing:', '')} ${v}`).join(', ');
  const faults = Object.entries(s).filter(([k]) => k.includes(':') && !k.startsWith('thing:'));
  console.log(`${land.padEnd(9)} ${counts} | faults ${faults.reduce((a, [, v]) => a + v, 0)} ${JSON.stringify(Object.fromEntries(faults))}`);
}
void flightBox;
if (stoneSum.metres) {
  const { metres, pieces, ...f } = stoneSum;
  console.log(`\nstone streets: ${metres} m, ${pieces} pieces of paving beside them | faults ${Object.values(f).reduce((x, y) => x + y, 0)} ${JSON.stringify(f)}`);
  for (const e of stoneEx) console.log('    ', e);
}

// ---- the onsen street's creek (nipponStream.ts): what lies in its channel, its ends, its footbridges,
// the terrain mesh round it, and where the stone street starts and stops
import { bridgeDeck, creekBridges, creekCovers, creekProfile, creekReach, S_CAP_VERGE, S_VERGE, creekRuns, inChannel, pavedAt, S_BRIDGE, S_CAP, S_EDGE, S_FAR, S_HALF, S_KERB_UP, S_OFF, type StreamHost } from '../src/nipponStream.ts';
import { densityAt, districtAt } from '../src/districts.ts';
import type { Obstacle, TrackSpec } from '../src/stage.ts';
import { EndlessTrack } from '../src/endless.ts';
const G25 = 2.5;
const creekLands = lands.filter((b) => b.family === 'japan');
if (creekLands.length) {
  console.log('\nonsen creeks (every count after the lengths must be 0):');
  const specs: TrackSpec[] = [];
  for (const b of creekLands) {
    // Seeds with an onsen street, and every fixed stage with one.
    for (let s = 1, got = 0; got < n && s < 4000; s++) {
      const sp = withLevels(specFromSeed(s, { biome: b.id }, ERA));
      if (sp.pace !== 'town' && sp.pace !== 'onsen' && s % 7) continue;
      const st = new Stage(applySeason(biomeById(sp.biome), sp.season), sp);
      if (!st.fullness?.districts.some((d) => d.kind === 'onsenstreet')) continue;
      specs.push(sp);
      got++;
    }
    for (const t of TRACKS) if (t.biome === b.id) specs.push(withLevels(t));
  }
  if (IDS) specs.splice(0, Infinity, ...IDS.map((id) => withLevels(specById(id))));
  let bad = 0;
  for (const sp of specs) {
    const st = new Stage(applySeason(biomeById(sp.biome), sp.season), sp);
    const full = st.fullness;
    if (!full) continue;
    const h: StreamHost = { road: st, districtAt: (i) => districtAt(full, i), density: (i) => densityAt(full, i), stage: true };
    const runs = creekRuns(h);
    const c = { things: 0, ends: 0, bridges: 0, poke: 0, pit: 0, paving: 0, streets: 0 };
    const ex: string[] = [];
    const hit = (what: string, x: number, z: number) => {
      c.things++;
      if (ex.length < 6) ex.push(`${what} at ${x.toFixed(0)},${z.toFixed(0)} (sample ${st.nearestIndex(x, z)})`);
    };
    if (runs.length) {
      const f = st.fabric!;
      for (const p of f.plots) for (let a = 0; a <= 4; a++) for (let e = 0; e <= 4; e++) {
        const q = toWorld(p.x, p.z, p.rot, (a / 4 - 0.5) * p.w, (e / 4 - 0.5) * p.d);
        if (inChannel(h, q.x, q.z)) { hit('plot', q.x, q.z); a = e = 9; }
      }
      for (const s of f.streets) for (let t = 0; t <= 20; t++) {
        const x = s.x0 + ((s.x1 - s.x0) * t) / 20, z = s.z0 + ((s.z1 - s.z0) * t) / 20;
        if (inChannel(h, x, z, s.half)) { hit('street', x, z); break; }
      }
      for (const t of placeSlots(f, 'japan', st)) if (inChannel(h, t.x, t.z, t.thing === 'car' ? 1.6 : 0.4)) hit('slot ' + t.thing, t.x, t.z);
      for (const p of f.poles) if (inChannel(h, p.x, p.z, 0.15)) hit('pole', p.x, p.z);
      for (const o of st.obstacles) if (inChannel(h, o.x, o.z)) hit('obstacle ' + o.kind, o.x, o.z);
      for (const o of st.props) if (inChannel(h, o.x, o.z)) hit('prop ' + o.kind, o.x, o.z);
      for (const o of st.decor as { x: number; z: number; kind?: string }[]) if (inChannel(h, o.x, o.z)) hit('decor ' + o.kind, o.x, o.z);
    }
    let len = 0, soft = 0, bridges = 0;
    const mesh = (x: number, z: number): number => {
      // The drawn terrain: the lowered vertices, on the grid's own diagonal.
      const gx = (x - st.ox) / G25, gz = (z - st.oz) / G25;
      const i = Math.floor(gx), j = Math.floor(gz), tx = gx - i, tz = gz - j;
      const V = (a: number, b: number) => st.meshY!(st.ox + a * G25, st.oz + b * G25, st.height[b * st.nx + a]);
      const A = V(i, j), B = V(i + 1, j), C = V(i, j + 1), D = V(i + 1, j + 1);
      return tx + tz <= 1 ? A + (B - A) * tx + (C - A) * tz : D + (C - D) * (1 - tx) + (B - D) * (1 - tz);
    };
    // Ground drawn well under where the car drives, with nothing of the creek's paving over it.
    const pit = (x: number, z: number) => {
      // (Another creek's cap and the paving beyond it may lie here, or the pavement along the street.)
      if (creekCovers(h, x, z, 2.9) || st.distanceToRoad(x, z) < st.halfAt(st.nearestIndex(x, z)) + (st.pavedAt?.(st.nearestIndex(x, z)) ? PAVEMENT : 1)) return;
      // (A plot, or the forecourt drawn before its front, covers it.)
      if (st.fabric!.plots.some((p) => {
        const dx = x - p.x, dz = z - p.z;
        return hasFront(p) && Math.abs(dx * Math.cos(p.rot) - dz * Math.sin(p.rot)) < p.w / 2 + 3.6 && Math.abs(dx * Math.sin(p.rot) + dz * Math.cos(p.rot)) < p.d / 2 + 3;
      })) return;
      if (st.heightAt(x, z) - mesh(x, z) > 0.35) {
        c.pit++;
        if (ex.length < 6) ex.push(`pit ${(st.heightAt(x, z) - mesh(x, z)).toFixed(2)} at sample ${st.nearestIndex(x, z)}, ${(st.distanceToRoad(x, z) - st.halfAt(st.nearestIndex(x, z))).toFixed(1)} m off the road`);
      }
    };
    for (const run of runs) {
      const P = run.pts;
      len += (P.length - 1) * 2;
      soft += run.soft.filter(Boolean).length * 2;
      // Ends: the cap beyond is ground at the walks' level (or the road), and no other creek opens within it.
      for (const [k, dir] of [[0, -1], [P.length - 1, 1]] as const) {
        const ux = run.nz[k] * dir, uz = -run.nx[k] * dir;
        for (const s of [0.6, 2, S_CAP - 0.2]) {
          const x = P[k].x + ux * s, z = P[k].z + uz * s;
          const ni = st.nearestIndex(x, z);
          const onRoad = st.distanceToRoad(x, z) < st.halfAt(ni) + 1.8;
          if (inChannel(h, x, z) || (!onRoad && Math.abs(st.heightAt(x, z) - (P[k].y + (P[k].y - P[k - dir].y) * (s / 2))) > 0.35)) {
            c.ends++;
            if (ex.length < 6) ex.push(`end ${run.ends[dir < 0 ? 0 : 1]} at sample ${P[k].i}: ground ${(st.heightAt(x, z) - P[k].y).toFixed(2)} from the walk, ${s} m out`);
            break;
          }
        }
      }
      // Footbridges: both deck ends a step at most over the walk's ground, clear over the kerbs, near level.
      for (const k of creekBridges(run)) {
        bridges++;
        const d = bridgeDeck(run, k, (x, z) => st.heightAt(x, z));
        const over = [-1, 1].map((s) => d.yAt(s * S_EDGE) - (P[k].y + S_KERB_UP));
        if (d.ends.some((y) => Math.abs(y - P[k].y) > 0.3) || over.some((v) => v < -0.03) || d.yAt(S_BRIDGE) - d.ends[1] > 0.3) {
          c.bridges++;
          if (ex.length < 6) ex.push(`footbridge ${d.kind} at sample ${P[k].i}: ends ${d.ends.map((y) => (y - P[k].y).toFixed(2))} over kerb ${over.map((v) => v.toFixed(2))}`);
        }
      }
      // The terrain mesh: never through the bed, banks or water; no pit beyond what the walks and caps cover.
      for (let k = 0; k + 1 < P.length; k++) {
        for (let lat = -S_HALF + 0.1; lat < S_HALF; lat += 0.4) {
          const x = P[k].x + run.nx[k] * lat, z = P[k].z + run.nz[k] * lat;
          if (mesh(x, z) > P[k].y + Math.max(creekProfile(lat), -1.6) + 0.02) c.poke++;
        }
        // (Just past the verge behind the far walk.)
        if (run.side !== 0) pit(P[k].x + run.nx[k] * run.side * (S_EDGE + S_FAR + S_VERGE + 0.1), P[k].z + run.nz[k] * run.side * (S_EDGE + S_FAR + S_VERGE + 0.1));
      }
      // Round the caps.
      for (const [k, dir] of [[0, -1], [P.length - 1, 1]] as const) {
        const ux = run.nz[k] * dir, uz = -run.nx[k] * dir;
        const [l, r] = creekReach(run, k);
        for (let t = 0; t <= 10; t++) {
          const lat = -r + ((l + r) * t) / 10;
          if (run.ends[dir < 0 ? 0 : 1] !== 'road') pit(P[k].x + run.nx[k] * lat + ux * (S_CAP + S_CAP_VERGE + 0.1), P[k].z + run.nz[k] * lat + uz * (S_CAP + S_CAP_VERGE + 0.1));
        }
      }
    }
    void S_OFF;
    // The stone street: whole runs (40 m or more, gaps 30 m or more), so each start and stop is one threshold.
    let from = -1, last = -1e9, stone = 0;
    for (let i = 0; i < st.xs.length; i += 2) {
      const on = !!st.pavedAt?.(i);
      if (on) stone += 2;
      if (on && from < 0) {
        from = i;
        if (i - last < 30) c.paving++;
      } else if (!on && from >= 0) {
        if (i - from < 40) c.paving++;
        last = i;
        from = -1;
      }
    }
    // Side streets whose mouth is half on the stone.
    if (st.pavedAt) for (const s of st.fabric!.streets) if (st.pavedAt(s.i - 6) !== st.pavedAt(s.i + 6)) c.streets++;
    if (!runs.length && !stone) continue;
    const sum = c.things + c.ends + c.bridges + c.poke + c.pit + c.paving;
    bad += sum;
    console.log(`${sum ? 'BAD ' : 'ok  '} ${sp.id.padEnd(26)} creek ${len} m in ${runs.length} runs (${runs.filter((r) => r.side === 0).length} hairpin), gives on ${soft} m, footbridges ${bridges}, stone ${stone} m | in channel ${c.things}  ends ${c.ends}  bridge ends ${c.bridges}  ground through ${c.poke}  pits ${c.pit}  paving ${c.paving}  | mouths at a threshold ${c.streets}`);
    for (const e of ex) console.log('      ', e);
  }
  // The endless road: the same creeks in its 250 m stretches, laid as the road is generated.
  for (const b of creekLands) for (let seed = 1; seed <= n; seed++) {
    const t = new EndlessTrack({ biome: applySeason(b, 'spring'), seed: 4320 + seed, time: 'noon', weather: 'clear', lengthKm: 14, sectorKm: 2, changing: false, biomeKm: 20, weatherRate: 1, levels: { twist: 2, hills: 2, hairpins: 'mixed' }, era: ERA } as never);
    for (let i = 0; i < 900 && !t.complete; i++) t.advance(t.length, 6000, performance.now() + 1e6);
    if (!t.creekHost) {
      console.log(`--   endless ${b.id} ${4320 + seed}: no creek`);
      continue;
    }
    const h = t.creekHost;
    const c = { things: 0, ends: 0, poke: 0, bed: 0 };
    let len = 0;
    const seen: Obstacle[] = [];
    const G = (x: number, z: number) => (t as unknown as { sample(k: string, x: number, z: number): number }).sample('height', x, z);
    const runs = creekRuns(h);
    for (const pc of t.pieces) for (const o of pc?.props ?? []) if (inChannel(h, o.x, o.z)) c.things++;
    for (const f of t.fabrics.values()) for (const q of f.poles) if (inChannel(h, q.x, q.z, 0.15)) c.things++;
    for (const p of t.fabricIndex.plots) for (let a = 0; a <= 4; a++) for (let e = 0; e <= 4; e++) {
      const q = toWorld(p.x, p.z, p.rot, (a / 4 - 0.5) * p.w, (e / 4 - 0.5) * p.d);
      if (inChannel(h, q.x, q.z)) { c.things++; a = e = 9; }
    }
    for (const run of runs) {
      const P = run.pts;
      len += (P.length - 1) * 2;
      for (let k = 0; k < P.length; k++) {
        seen.length = 0;
        for (const o of t.obstaclesNear(P[k].x, P[k].z, seen)) if (inChannel(h, o.x, o.z)) c.things++;
        // (Not the ends' own points, which lie on their faces.)
        if (k > 0 && k + 1 < P.length && Math.abs(t.heightAt(P[k].x, P[k].z) - (P[k].y - 1.85)) > 0.15) c.bed++;
        for (let lat = -S_HALF + 0.1; k + 1 < P.length && lat < S_HALF; lat += 0.4) {
          const x = P[k].x + run.nx[k] * lat, z = P[k].z + run.nz[k] * lat;
          const gx = x / G25, gz = z / G25, i = Math.floor(gx), j = Math.floor(gz), tx = gx - i, tz = gz - j;
          const V = (a: number, e: number) => t.meshY!(a * G25, e * G25, G(a * G25, e * G25));
          const A = V(i, j), B = V(i + 1, j), C = V(i, j + 1), D = V(i + 1, j + 1);
          const m = tx + tz <= 1 ? A + (B - A) * tx + (C - A) * tz : D + (C - D) * (1 - tx) + (B - D) * (1 - tz);
          if (m > P[k].y + Math.max(creekProfile(lat), -1.6) + 0.02) c.poke++;
        }
      }
      for (const [k, dir] of [[0, -1], [P.length - 1, 1]] as const) {
        const x = P[k].x + run.nz[k] * dir * 2, z = P[k].z - run.nx[k] * dir * 2;
        if (inChannel(h, x, z) || (t.distanceToRoad(x, z) > t.halfAt(t.nearestIndex(x, z)) + 1.8 && Math.abs(t.heightAt(x, z) - (P[k].y + (P[k].y - P[k - dir].y))) > 0.35)) c.ends++;
      }
    }
    const sum = c.things + c.ends + c.poke + c.bed;
    bad += sum;
    console.log(`${sum ? 'BAD ' : 'ok  '} endless ${b.id} ${4320 + seed}: creek ${len} m in ${runs.length} runs | in channel ${c.things}  ends ${c.ends}  ground through ${c.poke}  bed off ${c.bed}`);
  }
  void pavedAt;
  console.log(bad ? `creeks: ${bad} faults` : 'creeks: 0 faults');
}

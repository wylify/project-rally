// Town layout audit (era 2): how high the plots stand over the street in front
// of them, where the side streets meet the road, and the parked cars.
//   deno run -A --unstable-sloppy-imports scripts/town-audit.ts [seeds per land] [land ids...]
import { Stage } from '../src/stage.ts';
import { specFromSeed, withLevels, biomeById } from '../src/tracks.ts';
import { applySeason } from '../src/seasons.ts';
import { BIOMES, ERA } from '../src/biomes.ts';
import { placeSlots, toWorld } from '../src/townKit.ts';

const n = Number(Deno.args[0] ?? 4);
const only = Deno.args.slice(1);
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
import { boxesMeet, flightBox, frontY, hasFront, setbackAt, toLocal, townLog, townSurface } from '../src/townKit.ts';
import type { GateBox } from '../src/townKit.ts';
import { Nippon } from '../src/nippon.ts';
import { Industry } from '../src/industry.ts';
import { TRACKS } from '../src/tracks.ts';

/** Every stage to audit: the seeds per land and the fixed era-2 stages. */
function* auditStages(): Generator<{ id: string; land: string; st: Stage }> {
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

/** Builds every stretch of the stage's set pieces with the log on. */
function drawn(st: Stage): void {
  townLog.on = true;
  townLog.flights.length = 0;
  townLog.things.length = 0;
  const b = st.biome;
  const sp = b.family === 'japan' ? new Nippon(st as never, b, st.spec.seed) : new Industry(st as never, b, st.spec.seed);
  for (let i = st.startIndex; i < st.finishIndex + 200; i += 40) sp.update(0.016, Math.min(i, st.length - 1), { x: 0, y: 0, z: 0 } as never);
  (globalThis as Record<string, unknown>).lastPieces = sp;
  townLog.on = false;
}

const TOL = 0.05;
console.log('\nflights (both ends on what they serve within 5 cm, no side in the air) and things near the road (gates, flights, footbridge feet) against rails, posts, props, poles and each other:');
const sum: Record<string, Record<string, number>> = {};
const shown: Record<string, number> = {};
for (const { id, land, st } of auditStages()) {
  drawn(st);
  const plots = st.fabric!.plots;
  const fronts = plots.filter(hasFront);
  /** What is walked on: a pad, a forecourt as drawn (`frontY`), else the ground. */
  const surface = (x: number, z: number) => {
    const y = townSurface(plots, st, x, z);
    if (y > st.heightAt(x, z) + 0.01) return y;
    for (const p of fronts) {
      const { lx, lz } = toLocal(p, x, z);
      if (Math.abs(lx) > p.w / 2 + 0.3 || lz < p.d / 2 - 0.01 || lz > p.d / 2 + setbackAt(p, st, lx)) continue;
      return frontY(p, st, x, z);
    }
    return y;
  };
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

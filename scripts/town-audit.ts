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

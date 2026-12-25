// Checks what the factory kit draws in real stages (industryKit.ts, industryHall.ts, industrySky.ts):
// - plot buildings, houses, furnaces, chimneys and docks: nothing floats, nothing sticks out of the
//   footprint that is their collider by more than eaves and steps do;
// - halls over the road: nothing floats, nothing in the car's way under HALL_ROOF;
// - skyline: nothing floats, and all of it keeps its distance from every part of the road.
//   deno run -A --unstable-sloppy-imports scripts/kit-stage-check.ts [ids, or land:seed ...]
import './headless-dom.ts';
import { Stage } from '../src/stage.ts';
import { biomeById, specById, specFromSeed, withLevels } from '../src/tracks.ts';
import { ERA } from '../src/biomes.ts';
import { applySeason } from '../src/seasons.ts';
import { layoutPlot } from '../src/townKit.ts';
import { stream } from '../src/noise.ts';
import { drawPlotDock, drawPlotSite, kitPen, plotChimney, plotFurnace, plotSite, terraceHouse } from '../src/industryKit.ts';
import { furnacePlot } from '../src/industryPlots.ts';
import { roadHall } from '../src/industryHall.ts';
import { ROOM, skyline } from '../src/industrySky.ts';
import type { Landmark } from '../src/industrySky.ts';
import { Skin } from '../src/siteSkin.ts';
import { HALL_ROOF, HALL_WALL } from '../src/yards.ts';
import { floating, points, triangles } from './kit-pieces.ts';

// deno-lint-ignore no-explicit-any
type Any = any;
const ids = Deno.args.length ? Deno.args : ['ironworks-power', 'ironworks-quarry', 'docks-drydock'];
let faults = 0;
const fault = (s: string) => ++faults <= 40 && console.log('FAULT', s);

for (const id of ids) {
  const [land, sd] = id.split(':');
  const spec = sd ? withLevels(specFromSeed(Number(sd), { biome: land }, ERA)) : withLevels(specById(id));
  const biome = applySeason(biomeById(spec.biome), spec.season);
  const st: Any = new Stage(biome, spec);
  let [plots, tris, sky, nearest] = [0, 0, 0, 1e9];
  for (const p of st.fabric!.plots) {
    if (p.kind !== 'building' && p.kind !== 'compound') continue;
    for (const bp of layoutPlot(p, 'industrial').buildings) {
      const pen = kitPen(biome);
      const at = `${id} plot ${p.id} ${p.district} ${bp.w.toFixed(0)}x${bp.d.toFixed(0)}`;
      const full = p.row === 0;
      // (As the town hooks in industryTown.ts choose.)
      if (p.district === 'estate' || (!p.district && bp.w < 13 && bp.h > 4)) terraceHouse(pen, p, bp, full);
      else if (furnacePlot(p, bp)) plotFurnace(pen, p, bp, []);
      else {
        const b = plotSite(p, bp);
        drawPlotSite(pen, b, full);
        if (b.w > 20 && b.d > 12) plotChimney(pen, b, stream(bp.seed, 7), []);
      }
      const house = [...triangles(pen.sk), ...triangles(pen.dec)];
      drawPlotDock(pen, p, bp);
      const all = [...triangles(pen.sk), ...triangles(pen.dec)];
      plots++;
      tris += all.length;
      for (const f of floating(all, p.y + 0.3)) fault(`${at}: ${f}`);
      const [c, s] = [Math.cos(p.rot), Math.sin(p.rot)];
      let out = 0;
      for (const t of house) for (let k = 0; k < 9; k += 3) {
        const [dx, dz] = [t[k] - p.x, t[k + 2] - p.z];
        if (t[k + 1] < p.y + 3) out = Math.max(out, Math.abs(dx * c - dz * s - bp.lx) - bp.w / 2, Math.abs(dx * s + dz * c - bp.lz) - bp.d / 2);
      }
      if (out > 0.95) fault(`${at}: reaches ${out.toFixed(2)} m out of its footprint near the ground`);
    }
  }
  const halls = st.yards?.halls ?? [];
  for (const h of halls) {
    const pen = kitPen(biome);
    // In the stretches the game builds it in.
    for (let k = Math.floor(h.a / 250); k * 250 <= h.b; k++) for (const _ of roadHall(pen, st, h, k * 250, (k + 1) * 250, { beams: [], patches: [], shade: [] }));
    const all = [...triangles(pen.sk), ...triangles(pen.dec)];
    console.log(`  hall ${h.a}-${h.b}: ${all.length} triangles`);
    for (const f of floating(all, Math.max(...st.ys.slice(h.a, h.b)) + 0.3)) fault(`${id} hall ${h.a}: ${f}`);
    let bad = 0;
    for (const t of all) for (const [x, y, z] of points(t, 0.8)) {
      let [best, i] = [1e9, 0];
      for (let j = h.a - 3; j <= h.b + 3; j++) {
        const d = (st.xs[j] - x) ** 2 + (st.zs[j] - z) ** 2;
        if (d < best) [best, i] = [d, j];
      }
      const side = Math.abs((x - st.xs[i]) * -st.dzs[i] + (z - st.zs[i]) * st.dxs[i]);
      const up = y - st.ys[i];
      if (side < st.halfAt(i) + HALL_WALL - 0.25 && up > (side < st.halfAt(i) ? 0.12 : 0.6) && up < HALL_ROOF - 0.02 && !bad++) fault(`${id} hall ${h.a}: something ${side.toFixed(1)} m from the middle, ${up.toFixed(1)} m up, at ${i}`);
    }
  }
  const stand: Landmark[] = [];
  const pen = kitPen(biome);
  for (let k = 0; k * 250 < st.length; k++) {
    const ctx: Any = { k, a: k * 250, e: Math.min((k + 1) * 250, st.length - 1), biome, rng: stream(k * 77 + 5, 9), fabric: st.fabric };
    for (const _ of skyline(pen.env, ctx, st, (i) => st.fullness?.density?.[i] ?? 0.6, stand, null, false, () => {}, (_, sk) => {
      sky++;
      const t = triangles(sk);
      tris += t.length;
      // Each part of it stands on ground of its own height.
      for (const f of floating(t, 1e9)) fault(`${id} skyline: ${f}`);
      for (const q of t) for (let i = 0; i < st.length; i += 5) nearest = Math.min(nearest, Math.hypot(q[0] - st.xs[i], q[2] - st.zs[i]));
      const low = t.reduce((a, q) => (q[1] < a[1] ? q : a));
      if (low[1] > st.heightAt(low[0], low[2])) fault(`${id} skyline: stands in the air`);
    }));
  }
  if (nearest < ROOM * 0.55) fault(`${id} skyline comes within ${nearest.toFixed(0)} m of the road`);
  console.log(`${id}: ${plots} plot buildings, ${halls.length} halls, ${sky} landmarks (nearest ${nearest.toFixed(0)} m), ${Math.round(tris / 1000)}k triangles in all`);
}
console.log(faults ? `${faults} FAULTS` : 'kit-stage-check ok');
Deno.exit(faults ? 1 : 0);

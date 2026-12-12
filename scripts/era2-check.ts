// Builds stages and endless runs in each era-2 landscape (docs/new-biomes-plan.md)
// and prints what came out: pace shape, length, season, how full the road is and
// its districts. Fails loudly if any of them doesn't build.
//   deno run -A --unstable-sloppy-imports scripts/era2-check.ts [seeds per landscape]
import { Stage } from '../src/stage.ts';
import { specFromSeed, withLevels, biomeById } from '../src/tracks.ts';
import { applySeason } from '../src/seasons.ts';
import { EndlessTrack } from '../src/endless.ts';
import { BIOMES, ERA, newerBiome } from '../src/biomes.ts';
import type { Obstacle } from '../src/stage.ts';
import { CORE, districtAt } from '../src/districts.ts';
import { crossedByRoad, layoutPlot, toWorld } from '../src/townKit.ts';
import { emptyYards, FOOT_OFF, FOOT_RUN, FOOT_W, SHED_REACH, SHED_RISE, yardColliders, type YardPlan } from '../src/yards.ts';
import type { Plot } from '../src/fabric.ts';

const n = Number(Deno.args[0] ?? 6);
const era2 = BIOMES.filter((b) => b.era === 2);
let fails = 0;

/** A shed stands against a hill; a footbridge's stairs keep off the road and the plots. */
function japanStructures(y: YardPlan, r: Stage | EndlessTrack, plots: Plot[], tag: string): void {
  const beside = (i: number, side: number, off: number) => ({ x: r.xs[i] - r.dzs[i] * side * off, z: r.zs[i] + r.dxs[i] * side * off });
  for (const h of y.sheds) {
    const wall = -(h.side ?? 1);
    for (let i = h.a; i <= h.b; i++) {
      let rise = -99;
      for (const off of [6, 9, 12, SHED_REACH]) {
        const p = beside(i, wall, off);
        rise = Math.max(rise, r.heightAt(p.x, p.z) - r.ys[i]);
      }
      // (An endless road's carve differs by a whisker from the one predicted.)
      if (rise < SHED_RISE - (tag ? 0.5 : 0.05)) throw new Error(`${tag}shed ${h.a}: no hill at ${i} (${rise.toFixed(1)} m)`);
    }
  }
  for (const c of yardColliders({ ...emptyYards(), footbridges: y.footbridges }, r, 0, r.xs.length)) {
    const i = r.nearestIndex(c.x, c.z);
    if (i >= 0 && r.distanceToRoad(c.x, c.z) - c.r < r.halfAt(i) + 0.3) throw new Error(`${tag}footbridge stairs on the road at ${i}`);
  }
  for (const f of y.footbridges) {
    const roof = r.ceilingAt!(r.xs[f.i], r.zs[f.i]) - r.ys[f.i];
    if (!(roof > 4.5 && roof < 6)) throw new Error(`${tag}footbridge ${f.i}: deck ${roof.toFixed(1)} m over the road`);
    // No plot under the deck or the stairs (they run forward on side +1, back on side -1).
    for (const side of [1, -1])
      for (let k = -1; k <= FOOT_RUN; k++)
        for (const off of [FOOT_OFF - FOOT_W / 2, FOOT_OFF, FOOT_OFF + FOOT_W / 2]) {
          const i = f.i + side * k;
          const p = beside(i, side, r.halfAt(i) + off);
          for (const q of plots) {
            const dx = p.x - q.x;
            const dz = p.z - q.z;
            const lx = dx * Math.cos(q.rot) - dz * Math.sin(q.rot);
            const lz = dx * Math.sin(q.rot) + dz * Math.cos(q.rot);
            if (Math.abs(lx) < q.w / 2 && Math.abs(lz) < q.d / 2) throw new Error(`${tag}footbridge ${f.i}: stairs in plot ${q.id} (${q.kind})`);
          }
        }
  }
}

for (const b of era2) {
  console.log(`\n== ${b.id} (${b.name})`);
  for (let k = 0; k < n; k++) {
    const seed = 100 + k * 7919;
    try {
      const spec = withLevels(specFromSeed(seed, { biome: b.id }, ERA));
      const st = new Stage(applySeason(biomeById(spec.biome), spec.season), spec);
      const f = st.fullness!;
      let full = 0;
      let core = 0;
      for (const d of f.density) {
        full += d;
        if (d >= CORE) core++;
      }
      const km = ((st.finishIndex - st.startIndex) / 1000).toFixed(2);
      console.log(
        `${spec.id.padEnd(12)} ${spec.season.padEnd(6)} ${f.shape.padEnd(9)} ${km} km  mean ${(full / f.density.length).toFixed(2)}  core ${((core / f.density.length) * 100).toFixed(0).padStart(3)}%  ${f.districts.map((d) => `${d.kind}:${d.to - d.from}`).join(' ')}`,
      );
      // Square turns and hairpins per km, in the districts and outside them.
      const tight = (inside: boolean) => {
        let n = 0;
        let m = 0;
        for (const nt of st.notes) if (!nt.kind && (inside === !!districtAt(f, nt.index)) && (nt.shape === 'square' || nt.shape === 'hairpin' || nt.shape === 'acute')) n++;
        for (let i = st.startIndex; i < st.finishIndex; i++) if (inside === !!districtAt(f, i)) m++;
        return m > 200 ? ((n / m) * 1000).toFixed(1) : '-';
      };
      const fab = st.fabric!;
      const links: Record<string, number> = {};
      for (const l of fab.links) links[l.kind] = (links[l.kind] ?? 0) + 1;
      const rows = [0, 1, 2].map((r) => fab.plots.filter((p) => p.row === r).length).join('/');
      const walls = fab.plots.filter((p) => p.drop > 1.5).length;
      console.log(`             tight/km in districts ${tight(true)} elsewhere ${tight(false)} · plots ${fab.plots.length} (rows ${rows}, walls ${walls}) streets ${fab.streets.length} poles ${fab.poles.length} slots ${fab.slots.length} links ${JSON.stringify(links)}`);
      // Nothing of the fabric may lie on the road.
      for (const p of fab.plots)
        for (let a = -0.5; a <= 0.5; a += 0.05)
          for (let e = -0.5; e <= 0.5; e += 0.1) {
            const c = Math.cos(p.rot);
            const sn = Math.sin(p.rot);
            const x = p.x + a * p.w * c + e * p.d * sn;
            const z = p.z - a * p.w * sn + e * p.d * c;
            if (st.distanceToRoad(x, z) < st.halfAt(st.nearestIndex(x, z))) throw new Error(`plot ${p.id} (${p.kind}, ${p.w.toFixed(0)}x${p.d.toFixed(0)} m) reaches onto the road`);
          }
      // Yard features: counts, and their checks.
      const y = st.yards;
      if (y) {
        const grade = (a: number, b: number) => {
          let g = 0;
          for (let i = a; i < b; i++) g = Math.max(g, Math.abs(st.ys[i + 1] - st.ys[i]));
          return g;
        };
        console.log(`             yards: halls ${y.halls.map((h) => `${h.b - h.a}m`).join(',') || 0} pads ${y.pads.map((p) => p.half.toFixed(1)).join(',') || 0} rails ${y.rails.map((r) => r.tracks).join(',') || 0} raised ${y.raised.map((r) => `${r.h.toFixed(1)}m/${r.ramp}`).join(',') || 0} spills ${y.spills.length} gates ${st.notes.filter((n) => n.kind === 'gate').length} canyon ${y.canyons.map((c) => `${c.b - c.a}m`).join(',') || 0} quay ${y.quays.map((q) => `${q.b - q.a}m`).join(',') || 0} · calls ${st.notes.filter((n) => n.kind === 'hall' || n.kind === 'rails' || n.kind === 'ramp' || n.kind === 'canyon' || n.kind === 'quay').map((n) => n.extra ?? n.kind).join(' | ')}`);
        // Canyon walls and bollards stand clear of the road.
        for (const c of yardColliders({ ...y, halls: [], sheds: [], torii: [] }, st, st.startIndex, st.finishIndex)) {
          const i = st.nearestIndex(c.x, c.z);
          if (st.distanceToRoad(c.x, c.z) - c.r < st.halfAt(i) + 0.3) throw new Error(`docks collider at ${i} on the road`);
        }
        for (const p of y.spills) {
          // On the road, and slippery there.
          if (st.distanceToRoad(p.x, p.z) > st.halfAt(p.i)) throw new Error(`spill at ${p.i} off the road`);
          if (st.surfaceAt(p.x, p.z).surface.name !== 'oil') throw new Error(`spill at ${p.i} not slippery`);
        }
        for (const h of y.halls) {
          // Level inside, under its roof, with nothing of the road through its walls.
          if (grade(h.a, h.b) > 0.08) throw new Error(`hall ${h.a} too steep inside (${grade(h.a, h.b).toFixed(3)})`);
          for (let i = h.a; i <= h.b; i += 3) if (!(st.ceilingAt(st.xs[i], st.zs[i]) < 1e5)) throw new Error(`hall ${h.a}: no roof at ${i}`);
        }
        const walls = st.obstacles.filter((o) => o.kind === 'wall' && o.h === 7.5);
        for (const w of walls) {
          const i = st.nearestIndex(w.x, w.z);
          if (st.distanceToRoad(w.x, w.z) < st.halfAt(i) + 1) throw new Error(`hall wall on the road at ${i}`);
        }
        for (const p of y.pads) if (grade(p.a, p.b) > 0.12) throw new Error(`pad ${p.i} not flat (${grade(p.a, p.b).toFixed(3)})`);
        for (const r of y.raised) if (grade(r.a, r.b) > 0.2) throw new Error(`raised yard ${r.a} ramp too steep (${grade(r.a, r.b).toFixed(3)})`);
        if (b.family === 'japan')
          console.log(`             japan: torii ${y.torii.map((t) => `${t.b - t.a}m`).join(',') || 0} sheds ${y.sheds.map((h) => `${h.b - h.a}m`).join(',') || 0} gutters ${y.gutters.length} dykes ${y.dykes.map((d) => `${d.b - d.a}m/${st.halfAt((d.a + d.b) >> 1).toFixed(1)}`).join(',') || 0} ladder ${st.switchbacks ? `${st.switchbacks.legs.length} legs` : '-'} footbridges ${y.footbridges.length}`);
        for (const h of y.sheds) for (let i = h.a; i <= h.b; i += 3) if (!(st.ceilingAt(st.xs[i], st.zs[i]) < 1e5)) throw new Error(`shed ${h.a}: no roof at ${i}`);
        japanStructures(y, st, fab.plots, '');
        for (const g of y.gutters) {
          // A wheel on a lip rides up, one in the channel between doesn't, nor one on the road.
          const i = (g.a + g.b) >> 1;
          const at = (off: number) => st.physicsHeightAt(st.xs[i] - st.dzs[i] * g.side * off, st.zs[i] + st.dxs[i] * g.side * off, 0) - st.heightAt(st.xs[i] - st.dzs[i] * g.side * off, st.zs[i] + st.dxs[i] * g.side * off);
          if (at(st.halfAt(i) + 0.06) < 0.08 || Math.abs(at(st.halfAt(i) + 0.3)) > 0.005 || Math.abs(at(st.halfAt(i) - 0.5)) > 0.01) throw new Error(`gutter ${g.a}: lips wrong (${at(st.halfAt(i) + 0.06).toFixed(3)} / ${at(st.halfAt(i) + 0.3).toFixed(3)})`);
        }
      } else console.log('             yards: none');
      if (b.id === 'touge' && spec.ladder && !st.switchbacks) console.log('             (ladder asked for, none laid)');
      const onPlot = st.obstacles.filter((o) => (o.kind === 'tree' || o.kind === 'rock') && st.fabricIndex.covers(o.x, o.z));
      if (onPlot.length) throw new Error(`${onPlot.length} trees or rocks on plots`);
      // The town kit (WP3a): every building of a front or second row is solid.
      const tmp: Obstacle[] = [];
      let solid = 0;
      for (const p of fab.plots) {
        if (p.row > 1) continue;
        for (const bp of layoutPlot(p, st.biome.family!).buildings) {
          const c = toWorld(p.x, p.z, p.rot, bp.lx, bp.lz);
          if (!st.obstaclesNear(c.x, c.z, tmp).some((o) => o.box && Math.hypot(o.box.cx - c.x, o.box.cz - c.z) < 0.01)) throw new Error(`plot ${p.id}: a building has no collider`);
          solid++;
        }
      }
      console.log(`             town kit: ${solid} solid buildings`);
    } catch (e) {
      fails++;
      console.log(`seed ${seed}: FAILED`, e);
    }
  }
  try {
    const t = new EndlessTrack({ biome: applySeason(b, b.blossom ? 'spring' : 'summer'), seed: 4321, time: 'noon', weather: 'clear', lengthKm: 10, sectorKm: 2, changing: false, biomeKm: 3, weatherRate: 1, levels: { twist: 2, hills: 2, hairpins: 'mixed' }, era: ERA } as never);
    for (let i = 0; i < 600 && !t.complete; i++) t.advance(t.length, 6000, performance.now() + 1e6);
    const seen = new Set<string>();
    const shapes: string[] = [];
    for (let i = t.startIndex; i < t.length; i += 500) {
      seen.add(t.biomeAt(i).id);
      const f = t.fullnessAt(i);
      if (f && shapes[shapes.length - 1] !== `${f.from}:${f.shape}`) shapes.push(`${f.from}:${f.shape}`);
    }
    console.log(`endless 10 km: ${(t.length / 1000).toFixed(1)} km, lands ${[...seen].join(' > ')}, blocks ${shapes.join(' ')}`);
    const ep = t.fabricIndex.plots;
    const crossed = ep.filter((p) => crossedByRoad(p, t)).length;
    console.log(`               plots the finished road crosses: ${crossed}`);
    console.log(`               fabric: ${t.fabrics.size} stretches, ${ep.length} plots, ${[...t.fabrics.values()].reduce((a, f) => a + f.links.length, 0)} links`);
    const ty = t.yards;
    console.log(`               yards: halls ${ty.halls.length} pads ${ty.pads.length} rails ${ty.rails.length} raised ${ty.raised.length} torii ${ty.torii.length} sheds ${ty.sheds.length} gutters ${ty.gutters.length} dykes ${ty.dykes.length} footbridges ${ty.footbridges.length} spills ${ty.spills.length} canyons ${ty.canyons.length} quays ${ty.quays.length} gates ${t.notesIn(0, t.length).filter((n) => n.kind === 'gate').length}`);
    if (b.family === 'japan') japanStructures(ty, t, ep, 'endless ');
    for (const h of ty.halls) {
      for (let i = h.a; i <= h.b; i += 3) if (!(t.ceilingAt(t.xs[i], t.zs[i]) < 1e5)) throw new Error(`endless hall ${h.a}: no roof at ${i}`);
      let g = 0;
      for (let i = h.a; i < h.b; i++) g = Math.max(g, Math.abs(t.ys[i + 1] - t.ys[i]));
      if (g > 0.08) throw new Error(`endless hall ${h.a} too steep inside (${g.toFixed(3)})`);
    }
    for (const p of ep)
      for (const h of ty.halls) if (p.i > h.a - 10 && p.i < h.b + 10 && t.distanceToRoad(p.x, p.z) < t.halfAt(p.i) + 3) throw new Error(`endless plot ${p.id} inside hall ${h.a}`);
  } catch (e) {
    fails++;
    console.log('endless: FAILED', e);
  }
}

// How often new seeds roll each era-2 landscape.
const N = 20000;
const count: Record<string, number> = {};
for (let k = 0; k < N; k++) {
  const b = newerBiome(k * 7919 + 3, ERA);
  if (b?.era === 2) count[b.id] = (count[b.id] ?? 0) + 1;
}
console.log('\nshare of new seeds:', Object.fromEntries(Object.entries(count).map(([id, c]) => [id, (c / N).toFixed(3)])));
console.log(`fails: ${fails}`);
if (fails) Deno.exit(1);

// One line per stage that changes as soon as anything of it does: the road, its works
// (all their data), the land and what stands on it, and (with `mesh`) every corner drawn
// of them. For showing that work on one landscape has left another exactly as it was:
//   deno run -A --unstable-sloppy-imports scripts/works-fingerprint.ts land=docks [seeds=12] [from=0] [mesh=0] > before.txt
// Several shares (`from`) can run side by side.

import './headless-dom.ts';
import * as THREE from 'three';
import { applySeason } from '../src/seasons.ts';
import { envOf } from '../src/siteKit.ts';
import { WorksMesh } from '../src/siteWorksMesh.ts';
import { Stage } from '../src/stage.ts';
import { biomeById, specFromSeed, withLevels } from '../src/tracks.ts';

const text = (k: string, d: string) => Deno.args.find((a) => a.startsWith(k + '='))?.split('=')[1] ?? d;
const [SEEDS, FROM, MESH] = [Number(text('seeds', '12')), Number(text('from', '0')), Number(text('mesh', '0'))];
const f = new Float64Array(1);
const u = new Int32Array(f.buffer);
let h = 0;
const mix = (v: number) => {
  h = Math.imul(h ^ (v | 0), 16777619) >>> 0;
  h = (h ^ (h >>> 13)) >>> 0;
};
const num = (v: number) => ((f[0] = v), mix(u[0]), mix(u[1]));
const of = (run: () => void): string => ((h = 2166136261), run(), h.toString(16).padStart(8, '0'));

for (const land of text('land', 'docks').split(','))
  for (let q = FROM; q < FROM + SEEDS; q++) {
    const seed = 1000 + q * 7919;
    const spec = withLevels(specFromSeed(seed, { biome: land }));
    const st = new Stage(applySeason(biomeById(spec.biome), spec.season), spec);
    const road = of(() => [st.xs, st.zs, st.ys, st.hw].forEach((l) => l.forEach(num)));
    const works = of(() => {
      for (const s of st.sites) for (const c of JSON.stringify([s.kind, s.variant, s.buildings, s.props, s.goods, s.works, s.fence, s.style, s.notes, s.left, s.right])) mix(c.charCodeAt(0));
    });
    const ground = of(() => {
      for (const o of st.obstacles) (num(o.x), num(o.z), num(o.r));
      for (let i = 0; i < st.length; i += 7) for (const d of [-60, -25, 25, 60]) {
        const p = st.sideOf(i, 1, d);
        num(st.groundAt(p.x, p.z));
      }
    });
    const drawn = q - FROM >= MESH ? '' : of(() => {
      for (const s of st.sites) {
        const w = new WorksMesh(s.works, s.buildings, envOf(st.biome), { smoke: false });
        w.ready();
        for (const b of w.halls) while (b.prepareStep(0));
        w.group.traverse((o) => o instanceof THREE.Mesh && Object.keys(o.geometry.attributes).forEach((k) => (o.geometry.attributes[k].array as Float32Array).forEach(num)));
        w.dispose();
      }
    });
    console.log(land, seed, road, works, ground, drawn, st.sites.map((s) => s.kind).join('+'));
  }

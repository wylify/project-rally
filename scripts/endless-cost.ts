// What an endless road costs to make while it is driven: the view is updated frame by frame with the game's own
// time budget, and each frame's work is timed.
//   deno run -A --unstable-sloppy-imports scripts/endless-cost.ts <land> <seed> <from m> <to m> [season]
import './headless-dom.ts';
import { EndlessTrack } from '../src/endless.ts';
import { EndlessView } from '../src/endlessMesh.ts';
import { ERA } from '../src/biomes.ts';
import { biomeById } from '../src/tracks.ts';
import { applySeason } from '../src/seasons.ts';

// deno-lint-ignore no-explicit-any
type Any = any;
const [land, sd, a, b, season = 'autumn'] = Deno.args;
const seed = Number(sd);
const t: Any = new EndlessTrack({ biome: applySeason(biomeById(land), season as Any), seed, time: 'noon', weather: 'clear', lengthKm: 16, sectorKm: 2, changing: false, biomeKm: 20, weatherRate: 1, levels: { twist: 2, hills: 2 + (seed % 3), hairpins: 'mixed' }, era: ERA } as Any);
const v: Any = new EndlessView(t, 1);
const from = Number(a), to = Number(b);
const at = (i: number, ms: number) => v.update(i, t.xs[i], t.zs[i], t.xs[i], t.zs[i], performance.now() + ms);
// Warm up on the road before.
at(Math.max(60, from - 1500), 1e9); // (the loading screen)
for (let i = Math.max(60, from - 1500); i < from; i += 10) at(i, 1e9);
const steps: Record<string, number[]> = {};
const wrap = (o: Any, name: string) => {
  if (!o[name]) return;
  const f = o[name].bind(o);
  o[name] = (...q: Any[]) => {
    const t0 = performance.now();
    const r = f(...q);
    (steps[name] ??= []).push(performance.now() - t0);
    return r;
  };
};
for (const n of ['settleValley', 'finalizeChunk', 'layFabricStretch', 'placePiece', 'generateSegment', 'stamp', 'ensureHeights']) wrap(t, n);
wrap(v, 'buildFar');
const gen = (name: string) => {
  const f = v[name].bind(v);
  v[name] = function* (...q: Any[]) {
    const it = f(...q);
    let whole = 0;
    for (;;) {
      const t0 = performance.now();
      const r = it.next();
      const d = performance.now() - t0;
      whole += d;
      (steps[name + ' step'] ??= []).push(d);
      if (r.done) {
        (steps[name + ' whole'] ??= []).push(whole);
        return;
      }
      yield r.value;
    }
  };
};
gen('buildPiece');
gen('buildTile');
const frames: number[] = [];
// 30 m/s at 60 frames a second, 4 ms of making a frame.
for (let i = from; i < to; i += 0.5) {
  const t0 = performance.now();
  at(Math.floor(i), 4);
  frames.push(performance.now() - t0);
}
const q = (l: number[], p: number) => l.slice().sort((x, y) => x - y)[Math.min(l.length - 1, Math.floor(l.length * p))];
const row = (n: string, l: number[]) => console.log(`${n.padEnd(20)} ${String(l.length).padStart(6)}  sum ${l.reduce((x, y) => x + y, 0).toFixed(0).padStart(6)}  p50 ${q(l, 0.5).toFixed(2)}  p99 ${q(l, 0.99).toFixed(1)}  max ${q(l, 1).toFixed(1)}`);
console.log(`== ${land} ${seed} ${from}-${to} ${season} (ms)`);
row('frame', frames);
for (const [n, l] of Object.entries(steps)) row(n, l);
// (The thread that plans the works would keep this running.)
Deno.exit(0);

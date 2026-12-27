// Each kind of ship laid out many times on its own: does it find its place, how long, how many tries.
//   deno run -A --unstable-sloppy-imports scripts/ship-lay.ts [n=60]
import { stream } from '../src/noise.ts';
import { Lay } from '../src/worksLay.ts';
import { tightest } from '../src/worksRoute.ts';
import { Front } from '../src/worksHarbor.ts';
import { HARBOR_KINDS } from '../src/worksHarborKinds.ts';
import { FRONTS, HARBOR_SPACES } from '../src/worksHarborSpaces.ts';
const N = Number(Deno.args.find((a) => a.startsWith('n='))?.slice(2) ?? 60);
for (const name of ['aboard', 'linerTwo', 'linerThree', 'cargoShip', 'cargoDeep', 'wreck']) {
  let ok = 0;
  const len: number[] = [];
  const tight: number[] = [];
  const said: Record<string, number> = {};
  for (let i = 0; i < N; i++) {
    const L = new Lay(stream(i, 5), HARBOR_KINDS.ship!);
    L.s = i % 2 ? 1 : -1;
    const F = new Front(L, L.n(46, 66), L.n(30, 46));
    F.store = (...a) => FRONTS.ship!.store(F, ...a);
    L.used.push(name);
    L.pad(-4, -5, 4, 0, 'slab');
    if (!HARBOR_SPACES[name].put(F)) continue;
    ok++;
    tight.push(tightest(L.pts));
    len.push(L.pts.reduce((s, p, k) => s + (k ? Math.hypot(p.x - L.pts[k - 1].x, p.z - L.pts[k - 1].z) : 0), 0));
    for (const c of L.calls) if (c.kind === 'jump' || c.text.includes('SPIRAL')) said[c.text.replace(', KEEP STRAIGHT', '')] = (said[c.text.replace(', KEEP STRAIGHT', '')] ?? 0) + 1;
  }
  console.log(`${name}: ${ok} of ${N}, tightest turn ${Math.min(...tight).toFixed(1)} m, way ${Math.min(...len).toFixed(0)} to ${Math.max(...len).toFixed(0)} m, ${Object.entries(said).map(([k, n]) => `${k} ${n}`).join(', ')}`);
}

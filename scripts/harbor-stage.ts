// Docklands stages: which works they got, how long laying them out took, and whether the water lies where it should.
//   deno run -A --unstable-sloppy-imports scripts/harbor-stage.ts [n=8] [from=0] [seed=N] [id=trial-docks]
import { applySeason } from '../src/seasons.ts';
import { HARBOR } from '../src/worksHarborKinds.ts';
import { toWorldAt } from '../src/sites.ts';
import { Stage } from '../src/stage.ts';
import { TRACKS, TRIAL_TRACKS, biomeById, specFromSeed, withLevels } from '../src/tracks.ts';
const text = (k: string, d: string) => Deno.args.find((a) => a.startsWith(k + '='))?.split('=')[1] ?? d;
const [N, FROM, SEED, ID] = [Number(text('n', '8')), Number(text('from', '0')), Number(text('seed', '-1')), text('id', '')];
const count: Record<string, number> = {};
const times: number[] = [];
let faults = 0;
for (let q = 0; q < (SEED >= 0 || ID ? 1 : N); q++) {
  const seed = SEED >= 0 ? SEED : 1000 + (q + FROM) * 7919;
  const spec = withLevels(ID ? [...TRACKS, ...TRIAL_TRACKS].find((t) => t.id === ID)! : specFromSeed(seed, { biome: 'docks' }));
  const t = performance.now();
  const st = new Stage(applySeason(biomeById(spec.biome), spec.season), spec);
  const ms = performance.now() - t;
  times.push(ms);
  const bad: string[] = [];
  for (const s of st.sites) {
    count[s.kind] = (count[s.kind] ?? 0) + 1;
    if (!s.harbor) continue;
    const { quay, side } = s.harbor;
    let [dry, n, open] = [0, 0, 0];
    for (let v = -quay.hd + 4; v < quay.hd - 4; v += 12) {
      let reach = 0;
      for (let u = 6; u < 300; u += 6) {
        const p = toWorldAt(quay, u * side, v);
        const wet = st.groundAt(p.x, p.z) < -0.5;
        if (u < 78) (n++, wet || dry++);
        if (wet && reach === u - 6) reach = u;
      }
      if (reach > 250) open++;
      const p = toWorldAt(quay, -5 * side, v);
      if (!s.harbor.docks.length && Math.abs(st.heightAt(p.x, p.z) - 3.2) > 1.6 && !s.harbor.wets.slice(0).some(() => false)) void 0;
    }
    if (dry) bad.push(`${s.kind}: ${dry} of ${n} spots before the quay are land`);
    if (!open) bad.push(`${s.kind}: its basin has no way out to the sea`);
    for (const d of s.harbor.docks) for (const a of [-0.8, 0, 0.8]) if (!st.dryPit(...Object.values(toWorldAt(d, a * d.hw, a * d.hd)) as [number, number])) bad.push('dock not dry');
  }
  faults += bad.length;
  console.log(`${spec.id} ${seed}: ${st.length} m, ${ms.toFixed(0)} ms, ${st.sites.map((s) => `${s.kind}${HARBOR.has(s.kind) ? '*' : ''} ${s.xs.length}`).join(', ')}  ${st.schedule?.sites.map((s) => s.kind).join(' ')}${bad.length ? '\n   ' + bad.join('\n   ') : ''}`);
}
times.sort((a, b) => a - b);
console.log(count, `middle ${times[times.length >> 1].toFixed(0)} ms, slowest ${times.at(-1)!.toFixed(0)} ms, faults ${faults}`);

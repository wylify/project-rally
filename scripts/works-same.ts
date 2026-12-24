// Hashes of whole stages (road, works with all their parts, colliders, land), to prove that a change leaves other
// landscapes exactly as they were:
//   deno run -A --unstable-sloppy-imports scripts/works-same.ts > before.txt   ... and again after; the two must be equal.
import { applySeason } from '../src/seasons.ts';
import { Stage } from '../src/stage.ts';
import { TRACKS, TRIAL_TRACKS, biomeById, specFromSeed, withLevels } from '../src/tracks.ts';

let h = 0;
const add = (v: unknown): void => {
  const s = typeof v === 'string' ? v : JSON.stringify(v, (_k, q) => (typeof q === 'number' ? Math.round(q * 1e4) / 1e4 : q));
  for (let i = 0; i < s.length; i++) h = (Math.imul(h, 31) + s.charCodeAt(i)) | 0;
};
const one = (name: string, st: Stage): void => {
  h = 7;
  add([...st.xs]), add([...st.zs]), add([...st.ys]), add(st.notes);
  const road = h;
  h = 7;
  for (const s of st.sites) add(s.kind), add(s.variant), add(s.parts), add(s.H), add(s.notes);
  const works = h;
  h = 7;
  add(st.obstacles.map((o) => [o.x, o.z, o.r, o.kind, o.y0 ?? 0, o.y1 ?? 0]));
  const things = h;
  h = 7;
  for (let i = 0; i < st.length; i += 25) for (const o of [-60, -20, 0, 20, 60]) add(st.groundAt(st.xs[i] + o, st.zs[i] + o * 0.6));
  console.log(name, road, works, things, h);
};
const make = (biome: string, seed: number) => {
  const spec = withLevels(specFromSeed(seed, { biome }));
  return new Stage(applySeason(biomeById(spec.biome), spec.season), spec);
};
for (let q = 0; q < 12; q++) one(`ironworks ${1000 + q * 7919}`, make('ironworks', 1000 + q * 7919));
for (const b of ['coast', 'beach', 'alpine', 'farmland']) for (const s of [11, 4711]) one(`${b} ${s}`, make(b, s));
for (const t of [...TRACKS, ...TRIAL_TRACKS]) if (t.biome === 'ironworks' || t.coast) {
  const w = withLevels(t);
  if (w.biome !== 'docks') one(t.id, new Stage(applySeason(biomeById(w.biome), w.season), w));
}

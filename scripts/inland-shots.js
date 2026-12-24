// Pictures of the inland kinds of works in the running game, space by space, with scripts/works-drive.js.
//   const s = await import('/scripts/inland-shots.js');
//   await s.load(['power', 'foundry'], 5, 4200, 'noon', 'clear');      // a stage of these works
//   await s.spaces(['towerFoot'], (jpeg) => ...);                       // two pictures from the car in each
import * as d from '/scripts/works-drive.js';
const T = await import('/src/tracks.ts');
const g = window.game;
/** The one copy of the driver there may be: two would each hold back the other's frames. */
export { d };

/** A stage of just these works; null: whatever its seed gives. */
export async function load(works, seed, length, time = 'noon', weather = 'clear', season = 'summer') {
  await d.load('ironworks', seed, time, weather);
  if (works) {
    const spec = T.withLevels({ ...T.specFromSeed(seed, { biome: 'ironworks' }), season, sites: 0.8, works, length });
    g.load(spec, { time, weather });
  }
  return g.stage.sites.map((s) => `${s.kind} ${s.a}-${s.b} ${s.variant}`);
}
/** Which space each metre of a works belongs to: [name, first sample, last sample]. */
export function parts(s) {
  const names = s.variant.split(': ').slice(1).join(': ').replace(/pit\(.*\)/, 'pit').split(' ');
  const out = [];
  s.parts.on.forEach((p, i) => {
    const n = names[s.parts.pads[p].space - 1] ?? 'gate';
    const last = out[out.length - 1];
    if (last && last[0] === n) last[2] = s.a + i;
    else out.push([n, s.a + i, s.a + i]);
  });
  return out.filter((q) => q[2] - q[1] > 6);
}
/** One picture from the driving camera, coming up to sample i at speed. */
export async function shot(i, w = 460) {
  const jump = g.stage.sites.flatMap((s) => s.jumps).find((j) => j > i - 75 && j < i + 5);
  g.warp(Math.max(g.stage.startIndex, jump ? jump - 110 : i - 45));
  g.sites().ready({ x: g.car.p.x, z: g.car.p.z }, 4000);
  await d.drive({ to: i });
  d.step();
  const c = document.createElement('canvas');
  const s = g.renderer.domElement;
  c.width = w;
  c.height = Math.round((w * s.height) / s.width);
  c.getContext('2d').drawImage(s, 0, 0, c.width, c.height);
  return c;
}
const seen = new Set();
/** Pictures of these spaces (left out: of every one not yet seen). */
export async function spaces(only, at = [0.02, 0.45], most = 99) {
  const out = [];
  for (const s of g.stage.sites)
    for (const [n, a, b] of parts(s)) {
      if (only ? !only.includes(n) : n === 'gate' || seen.has(n)) continue;
      if (out.length >= most) return out;
      seen.add(n);
      for (const t of at) out.push([await shot(Math.round(a + (b - a) * t)), `${s.kind} ${n} ${Math.round(a + (b - a) * t)}`]);
    }
  return out;
}

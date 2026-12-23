// Pictures of a harbor stage, sent to a receiver on this machine (see docs/industry-handover/h1.md):
//   const h = await import('/scripts/harbor-shots.js'); await h.go(null, 'trial-docks', 'noon', 'clear'); h.cars(0, 12, 'name')
export const d = await import('/scripts/works-drive.js');
export const post = (n, v) => fetch('http://127.0.0.1:5264/?n=' + n, { method: 'POST', body: typeof v === 'string' ? v : JSON.stringify(v, null, 1) });
export const go = (...q) => d.load(...q);
/** From the car, `n` times along works `k`. */
export async function cars(k, n, name, from = 0, to = 1) {
  const s = game.stage.sites[k];
  await post(name, await d.shots(Array.from({ length: n }, (_, q) => [Math.round(s.a + (s.b - s.a) * (from + ((to - from) * (q + 0.5)) / n)), s.kind]), { cols: 3, w: 600 }));
}
/** Looked at from (u, y, v) to (u, y, v) in a good's own frame. */
export function by(g, a, b, w = 900) {
  // (Land is only drawn about the car.)
  const st = game.stage;
  let n = 0;
  for (let i = 0; i < st.length; i += 5) if (Math.hypot(st.xs[i] - g.x, st.zs[i] - g.z) < Math.hypot(st.xs[n] - g.x, st.zs[n] - g.z)) n = i;
  if (Math.abs(game.progress - n) > 60) game.warp(n), d.step();
  const [c, s] = [Math.cos(g.rot), Math.sin(g.rot)];
  const at = ([u, y, v]) => [g.x + u * c + v * s, g.y + y, g.z - u * s + v * c];
  return d.look([...at(a), ...at(b)], w);
}
export const good = (k, name) => game.stage.sites[k].goods.find((g) => g.k === name);
export async function above(name) {
  await post(name, d.sheet(game.stage.sites.map((s, k) => (game.warp((s.a + s.b) >> 1), d.step(), [d.above(k, 900, s.harbor ? (s.harbor.side > 0 ? 1.2 : -1.2) : 0.7, 0.6, 0.62), s.kind])), 2));
}
/** Whole drives one after the other; what they took ends up in `name`.txt. */
export async function drives(list, name) {
  d.runs.length = 0;
  await d.all(list);
  await post(name, d.runs);
}

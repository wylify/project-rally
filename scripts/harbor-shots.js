// Pictures of a harbor stage, sent to a receiver on this machine (see docs/industry-handover/h1.md):
//   const h = await import('/scripts/harbor-shots.js'); await h.go(null, 'docks-ferry', 'noon', 'clear'); h.cars(0, 12, 'name')
export const d = await import('/scripts/works-drive.js');
export const post = (n, v) => fetch(`http://127.0.0.1:${window.shotPort ?? 5264}/?n=` + n, { method: 'POST', body: typeof v === 'string' ? v : JSON.stringify(v, null, 1) });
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
/** Two samples of works `k` worth a look: `keys` name goods the way passes, 'sea' and 'land' where it is farthest out and in. */
export function spots(k, keys) {
  const st = game.stage;
  const s = st.sites[k];
  const q = s.harbor.quay;
  const out = (i) => ((st.xs[i] - q.x) * Math.cos(q.rot) - (st.zs[i] - q.z) * Math.sin(q.rot)) * s.harbor.side;
  return keys.map((n) => {
    const g = s.goods.find((o) => o.k === n);
    let [best, at] = [Infinity, s.a + 40];
    for (let i = s.a + 40; i < s.b - 30; i++) {
      const v = n === 'sea' ? -out(i) : n === 'land' ? out(i) : g ? Math.hypot(st.xs[i] - g.x, st.zs[i] - g.z) : 0;
      if (v < best) [best, at] = [v, i];
    }
    return n === 'sea' || n === 'land' ? at : at - 14;
  });
}
/** A card of works `k` (works-drive.js `card`), sent as `name`. */
export const card = async (n, k, keys, light, name) => post(name, await d.card(n, k, spots(k, keys), { light, turn: game.stage.sites[k].harbor.side > 0 ? 1.2 : -1.2, near: 0.62, high: 0.6 }));

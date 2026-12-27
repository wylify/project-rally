// Pictures of the ships one drives through, sent to the receiver of harbor-shots.js:
//   const p = await import('/scripts/ship-shots.js'); await p.outside('name'); await p.aboard('name'); await p.jumps('name');
export const h = await import('/scripts/harbor-shots.js');
const ship = () => game.stage.sites.find((s) => s.kind === 'ship');
const G = (k) => ship().goods.find((g) => g.k === k);
/** Her two ends; the small ferry is one piece. */
function ends() {
  const f = G('ferry');
  if (!f) return [(G('shipstern') ?? G('wreckstern')), G('shipbow') ?? G('wreckbow')];
  const at = (k) => ({ ...f, x: f.x + (Math.sin(f.rot) * k * f.d) / 2, z: f.z + (Math.cos(f.rot) * k * f.d) / 2 });
  return [at(-1), at(1)];
}
/** Bow, stern and side from the water and from the quay. */
export function outside(name) {
  const [stern, bow] = ends();
  const D = Math.hypot(stern.x - bow.x, stern.z - bow.z);
  // (Which side the sea is on: away from the works' middle.)
  const s = ship();
  const q = (s.claim.x - bow.x) * Math.cos(bow.rot) - (s.claim.z - bow.z) * Math.sin(bow.rot) > 0 ? -1 : 1;
  return h.post(name, h.d.sheet([
    [h.by(bow, [q * 42, 9, 62], [0, 7, -12]), 'bow'],
    [h.by(stern, [q * 44, 10, -56], [0, 7, 14]), 'stern'],
    [h.by(bow, [q * 118, 12, -D / 2], [0, 8, -D / 2]), 'side'],
    [h.by(bow, [-q * 40, 5, 44], [0, 9, -14]), 'from the quay'],
  ], 2));
}
/** The samples of the way aboard. */
export function span() {
  const s = ship(), st = game.stage;
  const [stern, bow] = ends();
  const D = Math.hypot(stern.x - bow.x, stern.z - bow.z);
  const [c, n] = [Math.cos(stern.rot), Math.sin(stern.rot)];
  let [a, b] = [1e9, -1];
  for (let i = s.a; i < s.b; i++) {
    const [dx, dz] = [st.xs[i] - stern.x, st.zs[i] - stern.z];
    const [u, v] = [dx * c - dz * n, dx * n + dz * c];
    if (Math.abs(u) < stern.w / 2 && v > -20 && v < D + 30) (a = Math.min(a, i)), (b = Math.max(b, i));
  }
  return [a, b];
}
export async function aboard(name, n = 15) {
  const s = ship();
  const [a, b] = span();
  await h.cars(game.stage.sites.indexOf(s), n, name, (a - s.a) / (s.b - s.a), (b - s.a) / (s.b - s.a));
}
/** Each jump of hers: from the car before the lip and in the air, and from beside it. */
export async function jumps(name) {
  const s = ship(), st = game.stage;
  const list = [];
  for (const j of s.jumps) list.push([j - 9, 'before'], [j + 7, 'over it']);
  await h.post(name, await h.d.shots(list, { cols: 2, w: 640 }));
  const beside = [];
  for (const j of s.jumps) {
    const g = { x: st.xs[j], z: st.zs[j], y: st.ys[j], rot: Math.atan2(st.dxs[j], st.dzs[j]) };
    for (const q of [1, -1]) beside.push([h.by(g, [q * 15, 7, -10], [0, 0, 5], 640), 'beside ' + j]);
  }
  await h.post(name + '-side', h.d.sheet(beside, 2));
}

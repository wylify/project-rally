// A generated works drawn from above as SVG: for looking layouts through
// (scripts/works-variety.ts), not for the game.

import { terraceHeights, lift } from './worksGround';
import { toWorldAt } from './sites';
import type { Works } from './worksPlan';
import type { FloorKind } from './siteTypes';

const FLOOR: Record<FloorKind, string> = { slab: '#b9b7b0', polished: '#d3d6d6', broken: '#a39c90', gravel: '#c2b28f', cinder: '#857c78', dirt: '#a98d68', sand: '#dcc68f', coal: '#5e5b5b', plate: '#8fa3ae', grating: '#9fb0b4', cobbles: '#a89484', tarmac: '#8c8f94', grass: '#8fae6a' };
const LOOK: Record<string, string> = { brick: '#a4553f', steel: '#5f7886', concrete: '#8a8a86', modern: '#e8ecee', ruin: '#7d6350' };

/** The works as an SVG group `size` units wide and high, with its name and numbers under it. */
export function mapOf(w: Works, size: number, title: string): string {
  const { parts } = w.closed;
  const H = terraceHeights(parts, () => 0);
  const s = lift(parts, H);
  let [x0, x1, z0, z1] = [Infinity, -Infinity, Infinity, -Infinity];
  for (const a of s.areas) for (const [x, z] of a.poly) [x0, x1, z0, z1] = [Math.min(x0, x), Math.max(x1, x), Math.min(z0, z), Math.max(z1, z)];
  for (const b of s.buildings) [x0, x1, z0, z1] = [Math.min(x0, b.x - b.w / 2), Math.max(x1, b.x + b.w / 2), Math.min(z0, b.z - b.d / 2), Math.max(z1, b.z + b.d / 2)];
  const k = (size - 40) / Math.max(x1 - x0, z1 - z0);
  // (Ahead is up, the driver's right to the right.)
  const X = (x: number) => (size / 2 - (x - (x0 + x1) / 2) * k).toFixed(1);
  const Z = (z: number) => (size / 2 - (z - (z0 + z1) / 2) * k).toFixed(1);
  const poly = (p: readonly (readonly [number, number])[], style: string) => `<polygon points="${p.map(([x, z]) => `${X(x)},${Z(z)}`).join(' ')}" ${style}/>`;
  const box = (o: { x: number; z: number; rot: number; w: number; d: number }, style: string) => poly([[-1, -1], [-1, 1], [1, 1], [1, -1]].map(([a, b]): [number, number] => { const q = toWorldAt(o, (a * o.w) / 2, (b * o.d) / 2); return [q.x, q.z]; }), style);
  const out: string[] = [`<rect width="${size}" height="${size + 34}" fill="#e6ead9"/>`];
  const byLevel = [...s.areas].sort((a, b) => (a.level ?? 0) - (b.level ?? 0));
  for (const a of byLevel.filter((q) => (q.level ?? 0) <= 0)) out.push(poly(a.poly, `fill="${FLOOR[a.kind]}"${(a.level ?? 0) < 0 ? ' stroke="#222" stroke-width=".6" fill-opacity=".8"' : ''}`));
  for (const b of s.buildings) out.push(box(b, b.lane ? `fill="${LOOK[b.look]}" fill-opacity=".34" stroke="${LOOK[b.look]}" stroke-width="2.4"` : `fill="${LOOK[b.look]}" stroke="#333" stroke-width=".5"`));
  for (const g of [...s.goods, ...s.props]) {
    const round = 'k' in g ? ['heap', 'sand', 'holder'].includes(g.k) : ['heap', 'tank', 'stack'].includes(g.kind);
    if (round) out.push(`<circle cx="${X(g.x)}" cy="${Z(g.z)}" r="${((Math.max(g.w, g.d) / 2) * k).toFixed(1)}" fill="#6b5a44"/>`);
    else out.push(box(g, 'k' in g || g.kind !== 'bridge' ? 'fill="#4d4a44"' : 'fill="none" stroke="#222"'));
  }
  for (const a of byLevel.filter((q) => (q.level ?? 0) > 0)) out.push(poly(a.poly, 'fill="#f2b84a" fill-opacity=".55" stroke="#a36a00" stroke-width=".5"'));
  for (const q of s.spirals) out.push(`<circle cx="${X(q.x)}" cy="${Z(q.z)}" r="${(q.r * k).toFixed(1)}" fill="none" stroke="#f2b84a" stroke-opacity=".7" stroke-width="${(q.half * 2 * k).toFixed(1)}"/>`);
  for (const f of s.fence) out.push(`<line x1="${X(f.x0)}" y1="${Z(f.z0)}" x2="${X(f.x1)}" y2="${Z(f.z1)}" stroke="#333" stroke-width="1" stroke-dasharray="3 1.5"/>`);
  for (const m of s.markers) out.push(`<polyline points="${m.pts.map((p) => `${X(p[0])},${Z(p[2])}`).join(' ')}" fill="none" stroke="${m.solid ? '#c0282d' : m.kind === 'board' ? '#111' : '#ff8c1a'}" stroke-width="${m.solid ? 1.8 : m.kind === 'board' ? 2.4 : 1.4}"${m.solid || m.kind === 'board' ? '' : ' stroke-dasharray="2 2"'}/>`);
  const y = w.way;
  out.push(`<polyline points="${y.xs.map((x, i) => `${X(x)},${Z(y.zs[i])}`).join(' ')}" fill="none" stroke="#1652d6" stroke-width="1.6"/>`);
  out.push(`<circle cx="${X(y.xs[0])}" cy="${Z(y.zs[0])}" r="5" fill="#1a9c3a"/><circle cx="${X(y.xs.at(-1)!)}" cy="${Z(y.zs.at(-1)!)}" r="5" fill="#111"/>`);
  const halls = new Set(w.closed.halls.map((h) => h.id)).size;
  out.push(`<text x="8" y="${size + 13}" font-size="13" font-family="Helvetica" font-weight="bold">${title}</text>`);
  out.push(`<text x="8" y="${size + 28}" font-size="10" font-family="Helvetica">${y.xs.length} m, ${halls} buildings through, ${w.levels}, ${Math.round(x1 - x0)}x${Math.round(z1 - z0)} m, ${w.closed.shut} shut${w.closed.open.length ? `, OPEN ${w.closed.open.map((v) => v.toFixed(1))}` : ''}</text>`);
  return out.join('\n');
}

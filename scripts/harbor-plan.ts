// Harbor works from above as an SVG, several of a kind side by side, and how laying them out went.
//   deno run -A --unstable-sloppy-imports scripts/harbor-plan.ts out.svg [kind=terminal] [n=6] [from=0] [len=900]
//   … out.svg stage=504,8552: the harbor works of these seeds as the stage has them (black figures: stage metres)
import { harborSolids } from '../src/worksHarborGoods.ts';
import './headless-dom.ts';
import { planSite } from '../src/sites.ts';
import { applySeason } from '../src/seasons.ts';
import { Stage } from '../src/stage.ts';
import { biomeById, specFromSeed, withLevels } from '../src/tracks.ts';
import { HARBOR } from '../src/worksHarborKinds.ts';
import type { SiteKind } from '../src/siteTypes.ts';

const text = (k: string, d: string) => Deno.args.find((a) => a.startsWith(k + '='))?.split('=')[1] ?? d;
const kind = text('kind', 'terminal') as SiteKind;
const [N, FROM, LEN] = [Number(text('n', '6')), Number(text('from', '0')), Number(text('len', '900'))];
const FLOOR: Record<string, string> = { slab: '#c8c4b8', polished: '#d8d6d0', broken: '#b0a898', gravel: '#b8ac94', cinder: '#8a8078', dirt: '#a08a68', plate: '#8fa0b0', grating: '#9aa8b0', cobbles: '#b0a49a', tarmac: '#9a9a9c', sand: '#d8c898', coal: '#444' };
const STAGES = text('stage', '').split(',').filter(Boolean).map(Number);
/** The first harbor works of a seed's stage, as it was asked for. */
const inStage = (seed: number) => {
  const spec = withLevels(specFromSeed(seed, { biome: 'docks' }));
  // deno-lint-ignore no-explicit-any
  const s = new Stage(applySeason(biomeById('docks'), spec.season), spec).sites.find((e) => HARBOR.has(e.kind)) as any;
  if (!s) return null;
  const P = s.works.areas.flatMap((a: { poly: [number, number][] }) => a.poly);
  const [x0, x1, z0, z1] = [0, 1].flatMap((k) => [Math.min(...P.map((p: number[]) => p[k])), Math.max(...P.map((p: number[]) => p[k]))]);
  return { ...s, claim: { x: (x0 + x1) / 2, z: (z0 + z1) / 2, hw: (x1 - x0) / 2, hd: (z1 - z0) / 2 }, parts: { floors: s.works.areas, markers: s.works.markers } };
};
let out = '';
let x = 0;
let high = 0;
for (let q = 0; q < (STAGES.length || N); q++) {
  const t = performance.now();
  const s = STAGES.length ? inStage(STAGES[q]) : planSite(kind, { seed: 1000 + (q + FROM) * 7919, len: LEN, mirror: q % 2 === 1 });
  const ms = performance.now() - t;
  if (!s) {
    console.log(`${q + FROM}: none (${ms.toFixed(0)} ms)`);
    continue;
  }
  console.log(`${q + FROM}: ${s.xs.length} m, ${ms.toFixed(0)} ms, shut ${s.past.shut}, open ${s.past.open.map((v) => v.toFixed(1))}, ${s.variant}`);
  const c = s.claim;
  const [w, h] = [c.hw * 2 + 20, c.hd * 2 + 40];
  const X = (u: number) => (x + (c.hw + 10) - (u - c.x)).toFixed(1);
  const Y = (v: number) => (30 + c.hd * 2 - (v - c.z + c.hd)).toFixed(1);
  const rect = (o: { x: number; z: number; rot: number; hw: number; hd: number }, fill: string, extra = '') => {
    const [n, e] = [Math.sin(o.rot), Math.cos(o.rot)];
    const p = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([a, b]) => `${X(o.x + a * o.hw * e + b * o.hd * n)},${Y(o.z - a * o.hw * n + b * o.hd * e)}`);
    return `<polygon points="${p.join(' ')}" fill="${fill}" ${extra}/>`;
  };
  for (const o of s.harbor?.wets ?? []) out += rect(o, '#7ab0d0');
  for (const f of [...s.parts.floors].sort((a, b) => (a.level ?? 0) * 100 + a.y - ((b.level ?? 0) * 100 + b.y))) out += `<polygon points="${f.poly.map(([a, b]) => `${X(a)},${Y(b)}`).join(' ')}" fill="${FLOOR[f.kind]}" fill-opacity="${(f.level ?? 0) < 0 ? 0.6 : 1}" stroke="#0003" stroke-width=".2"/>`;
  for (const b of s.buildings) out += rect({ ...b, hw: b.w / 2, hd: b.d / 2 }, b.lane ? '#d88a5044' : '#8a4a38', 'stroke="#422" stroke-width=".4"');
  for (const g of s.goods ?? []) {
    const parts = harborSolids(g);
    const col = g.k === 'boxes' ? '#3a7a9a' : g.k === 'cargo' || g.k === 'ferry' || (g.k.startsWith('ship') && g.k !== 'shiptower' && g.k !== 'shipcrane') || g.k === 'holddeck' || g.k === 'cargotop' ? '#33445588' : g.k === 'hull' ? '#aa4433' : g.solid ? '#667733' : '#88888844';
    if (parts) for (const r of parts) { const [n, e] = [Math.sin(g.rot), Math.cos(g.rot)]; out += rect({ x: g.x + r.u * e + r.v * n, z: g.z - r.u * n + r.v * e, rot: g.rot, hw: r.hw, hd: r.hd }, col); }
    else out += rect({ ...g, hw: g.w / 2, hd: g.d / 2 }, col);
    if (g.k === 'boxes') out += `<text x="${X(g.x)}" y="${Y(g.z)}" font-size="4" fill="#fff">${Math.round(g.h / 2.6)}</text>`;
  }
  for (const m of s.parts.markers) out += `<polyline points="${m.pts.map((p) => `${X(p[0])},${Y(p[2])}`).join(' ')}" fill="none" stroke="${m.kind === 'chain' ? '#111' : m.kind === 'kerb' ? '#a80' : m.kind === 'rail' ? '#fff' : m.solid ? '#e22' : '#f80'}" stroke-width="${m.solid ? 0.8 : 0.5}"/>`;
  for (const f of s.fence) out += `<line x1="${X(f.x0)}" y1="${Y(f.z0)}" x2="${X(f.x1)}" y2="${Y(f.z1)}" stroke="#080" stroke-width=".6"/>`;
  s.xs.forEach((u: number, i: number) => {
    if (i % 3) return;
    out += `<circle cx="${X(u)}" cy="${Y(s.zs[i])}" r="${s.hw[i].toFixed(1)}" fill="#ffd80030"/>${i % 6 ? '' : `<circle cx="${X(u)}" cy="${Y(s.zs[i])}" r="${i % 60 ? 0.7 : 1.6}" fill="#000"/>`}`;
  });
  if (STAGES.length) s.xs.forEach((u: number, i: number) => { if (i % 60 === 0) out += `<text x="${X(u - 4)}" y="${Y(s.zs[i])}" font-size="6">${i + s.a}</text>`; });
  out += `<text x="${x + 4}" y="14" font-size="9">${kind} ${q + FROM}  ${s.xs.length} m</text>`;
  x += w;
  high = Math.max(high, h);
}
Deno.writeTextFileSync(Deno.args[0], `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${x.toFixed(0)} ${high.toFixed(0)}" width="${(x * 2).toFixed(0)}" height="${(high * 2).toFixed(0)}"><rect width="100%" height="100%" fill="#e8eee0"/>${out}</svg>`);

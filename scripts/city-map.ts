// Draws the plan of a city test stage as a map (SVG): lots by kind, fronts red, closures blue and green.
//   OUT=/tmp deno run -A --unstable-sloppy-imports scripts/city-map.ts trial-harbor
import { applySeason } from '../src/seasons.ts';
import { Stage } from '../src/stage.ts';
import { TRIAL_TRACKS, biomeById, withLevels } from '../src/tracks.ts';
const out = (Deno.env.get('OUT') ?? '.') + '/';
for (const id of Deno.args) {
  const s = withLevels(TRIAL_TRACKS.find((t) => t.id === id)!);
  const t0 = performance.now();
  const st = new Stage(applySeason(biomeById(s.biome), s.season), s);
  const c = st.city!; const k = c.kit!;
  console.log(id, (performance.now() - t0).toFixed(0), 'ms', st.length, 'm; streets', c.streets.length, 'mouths', c.streets.reduce((a, s) => a + s.mouths.length, 0), 'lots', c.lots.length, 'parts', k.parts.length, 'signs', k.signs.length, 'cars', k.vehicles.length, 'trees', k.trees.length, k.forest.length, 'closures', k.closures.map(c=>c.at[0]+(c.b-c.a)).join(' '));
  let [x0,x1,z0,z1]=[1e9,-1e9,1e9,-1e9];
  for (let i=0;i<st.length;i++){x0=Math.min(x0,st.xs[i]-70);x1=Math.max(x1,st.xs[i]+70);z0=Math.min(z0,st.zs[i]-70);z1=Math.max(z1,st.zs[i]+70);}
  const col: Record<string,string> = {office:'#8fa8c8',tower:'#6a86b8',mansion:'#c8a888',pencil:'#d88a78',tonglau:'#d8b070',slab:'#b8a0c0',old:'#6a4a34',garden:'#8ab070',terrace:'#a8a890',villa:'#f0e8d0',woods:'#5a8a4a',low:'#888'};
  let g='';
  const poly=(p:any[],f:string,e='')=>g+=`<polygon points="${p.map(q=>`${(-q.x).toFixed(1)},${(-q.z).toFixed(1)}`).join(' ')}" fill="${f}" ${e}/>`;
  for (const s of c.streets) g+=`<polyline points="${s.pts.map(p=>`${-p[0]},${-p[1]}`).join(' ')}" fill="none" stroke="#777" stroke-width="${s.half*2}"/>`;
  const e=[-1,1].map(s=>{const W=s<0?st.walls!.left:st.walls!.right;return Array.from({length:st.length},(_,i)=>({x:st.xs[i]-st.dzs[i]*s*W[i],z:st.zs[i]+st.dxs[i]*s*W[i]}));});
  poly([...e[0],...e[1].reverse()],'#ccc');
  g+=`<polyline points="${Array.from({length:st.length},(_,i)=>`${-st.xs[i]},${-st.zs[i]}`).join(' ')}" fill="none" stroke="#444" stroke-width="5"/>`;
  for (const q of c.squares) poly(q.pts,'#ffe070');
  for (const p of k.parts){ if(p.yard) poly(p.yard,'#ddd','stroke="#999" stroke-width=".2"'); poly(p.pts,col[p.kind],`stroke="#222" stroke-width=".3" opacity="${p.lod===0?1:p.lod===1?.75:.5}"`); for(const f of p.faces) if(f.role==='road'){g+=`<line x1="${-(f.x+f.nz*f.half)}" y1="${-(f.z-f.nx*f.half)}" x2="${-(f.x-f.nz*f.half)}" y2="${-(f.z+f.nx*f.half)}" stroke="red" stroke-width=".7"/>`;} }
  for (const s of c.sites){const [r,f]=[[s.fz,-s.fx],[s.fx,s.fz]];poly([[-1,1],[1,1],[1,-1],[-1,-1]].map(([a,b])=>({x:s.x+r[0]*a*s.half+f[0]*b*s.deep,z:s.z+r[1]*a*s.half+f[1]*b*s.deep})),'#f8c8c8');}
  for (const b of k.closures){const W=b.side<0?st.walls!.left:st.walls!.right;g+=`<polyline points="${Array.from({length:b.b-b.a+1},(_,q)=>{const i=b.a+q;return `${-(st.xs[i]-st.dzs[i]*b.side*W[i])},${-(st.zs[i]+st.dxs[i]*b.side*W[i])}`}).join(' ')}" fill="none" stroke="${b.at==='mouth'?'#00f':'#0c0'}" stroke-width="1"/>`;}
  for (const v of k.vehicles) g+=`<circle cx="${-v.x}" cy="${-v.z}" r="1.5" fill="#f0f"/>`;
  for (const v of [...k.trees,...k.forest]) g+=`<circle cx="${-v.x}" cy="${-v.z}" r="1.2" fill="#0a0"/>`;
  const w=x1-x0,h=z1-z0;
  Deno.writeTextFileSync(out+id+'.svg',`<svg xmlns="http://www.w3.org/2000/svg" viewBox="${-x1} ${-z1} ${w} ${h}" width="${Math.round(1500*Math.min(1,w/h))}" height="${Math.round(1500*Math.min(1,h/w))}"><rect x="${-x1}" y="${-z1}" width="${w}" height="${h}" fill="#f6f6f2"/>${g}</svg>`);
}

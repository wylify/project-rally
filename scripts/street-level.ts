// Old quarters: how level, wide and smooth the stone street is. deno run -A --unstable-sloppy-imports scripts/street-level.ts <id>
import { Stage } from '../src/stage.ts';
import { specById, biomeById, withLevels } from '../src/tracks.ts';
import { applySeason } from '../src/seasons.ts';
import { isOld } from '../src/nipponOld.ts';
const id = Deno.args[0];
const spec = withLevels(specById(id));
const st: any = new Stage(applySeason(biomeById(spec.biome), spec.season), spec);
for (const d of (st.fullness?.districts ?? []).filter((d: any) => isOld(d.kind))) {
  let n=0,w=0,wmin=9,wmax=0,bank=0,bank3=0,rough=0,rmax=0,dy2=0,cross=0,crossMax=0,at=0,worst=0,wi=0,grade=0,twist=0,ti=0; let prev=NaN;
  for (let i = d.from; i < d.to; i++) {
    if (!st.pavedAt?.(i)) continue;
    n++; const h=st.hw[i]; w+=h; wmin=Math.min(wmin,h); wmax=Math.max(wmax,h);
    const b=Math.abs(st.bank[i]); bank=Math.max(bank,b); if(b>0.03)bank3++;
    rmax=Math.max(rmax,st.rough[i]); if(st.rough[i]>0.3)rough++;
    const Y=(j:number,o:number)=>{const p=st.sideOf(j,1,o-st.hw[j]);return st.heightAt(p.x,p.z)};
    const c=(Y(i,2)-Y(i,-2))/4; crossMax=Math.max(crossMax,Math.abs(c)); cross+=Math.abs(c);
    const v=Math.abs(Y(i+3,1)-2*Y(i,1)+Y(i-3,1)); if(v>worst){worst=v;wi=i}
    if(!Number.isNaN(prev)&&Math.abs(c-prev)>twist){twist=Math.abs(c-prev);ti=i} prev=c;
    grade=Math.max(grade,Math.abs(st.ys[i+3]-st.ys[i-3])/6);
  }
  if(!n) continue;
  const nt=st.notes.filter((q:any)=>q.index>=d.from&&q.index<d.to&&(q.crest||q.bump||q.kind==='crest'||q.kind==='jump')).map((q:any)=>q.kind+'@'+q.index);
  console.log(id,d.kind,d.from+'-'+d.to,'n',n,'| full width',(2*w/n).toFixed(1),(2*wmin).toFixed(1)+'-'+(2*wmax).toFixed(1),'| bank max',bank.toFixed(3),'share>3%',(100*bank3/n).toFixed(0)+'%','| cross max',crossMax.toFixed(3),'mean',(cross/n).toFixed(3),'| broken',(100*rough/n).toFixed(0)+'%','| kink m',worst.toFixed(2)+'@'+wi,'| twist/m',twist.toFixed(3)+'@'+ti,'| grade',grade.toFixed(2),nt.join(' '));
}

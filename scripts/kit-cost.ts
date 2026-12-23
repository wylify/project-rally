// What buildings of generated works cost: build time by step, triangles by thing. deno run -A --unstable-sloppy-imports scripts/kit-cost.ts
const R='../src/';
const {drawSite,envOf,indoorLight}=await import(R+'siteKit.ts');const {BIOMES}=await import(R+'biomes.ts');const {deepHall,typeSamples}=await import(R+'siteSamples.ts');
const {Skin}=await import(R+'siteSkin.ts');const {Ground}=await import(R+'siteGround.ts');const {sitePlan}=await import(R+'siteKitPlan.ts');const {beamsOf}=await import(R+'siteBeams.ts');const {drawItems,DRAW}=await import(R+'siteInside.ts');
const env=envOf(BIOMES.find((b:any)=>b.id==='ironworks'));
for(let k=0;k<3;k++){const b=deepHall(k);
let t=performance.now();const lap=(n:string)=>{const u=performance.now();if(k==2)console.log(n,(u-t).toFixed(1));t=performance.now()};
const p=sitePlan(b);lap('plan');const {beams,patches}=beamsOf(p,env,b.rot);lap('beams '+beams.length+' '+patches.length);const L=indoorLight(p,env,patches);lap('light');
for(const lod of [0,1,2]){const [s,d,g]=[new Skin(),new Skin(),new Ground()];drawSite(b,env,lod,s,d,L,[],{ground:g,inlays:[]});lap('lod'+lod+' '+(s.triangles+d.triangles)+' ground '+g.triangles+' corners '+s.corners.length/3);
const s2=new Skin();drawSite(b,env,lod,s2,new Skin(),()=>[1,1,1],[],{ground:new Ground(),inlays:[]});lap(' unlit')}
if(k==2){const m=new Map();for(const i of [...p.inside,...p.outside]){const s=new Skin();DRAW[i.k]({p,sk:s,dec:new Skin(),env,light:null,smoke:[]},i,Math.random);const e=m.get(i.k)??[0,0];e[0]++;e[1]+=s.triangles;m.set(i.k,e)}console.log([...m].sort((a,b)=>b[1][1]-a[1][1]).map(([k,[n,t]])=>`${k} ${n}x${Math.round(t/n)}=${t}`).join('\n'))}}
const seen=new Map();for(const b of typeSamples(2)){const p=sitePlan(b);for(const i of p.inside){const s=new Skin();DRAW[i.k]({p,sk:s,dec:new Skin(),env,light:null,smoke:[]},i,Math.random);seen.set(i.k,s.triangles)}}
console.log([...seen].sort((a,b)=>b[1]-a[1]).slice(0,30).map(q=>q.join(' ')).join(', '));

// Where the ground is drawn over a paved surface that lies just behind it, seen as the player sees it: at the picture's
// own resolution, from the driving camera (scripts/grass-check.ts looks at the same from above, up close).
//   const b = await import('/scripts/ground-bleed.js');
//   await b.probe('docks', [504, 1007]);      // dots of the picture per seed, the worst places, triangles
//   b.marks();                                // the dots of the view there is now: [x, y, m away, 1 ground 2 verge]
import * as d from './works-drive.js';
export { d };
const g = window.game;
const T = await import(performance.getEntriesByType('resource').map((e) => e.name).find((n) => /deps\/three\.js/.test(n)));
const [W, H] = [690, 320];
const made = new Map();
const flatMaterial = (kind, m) => {
  const key = [kind, m.polygonOffset ? m.polygonOffsetFactor : 0, m.polygonOffset ? m.polygonOffsetUnits : 0, m.side].join();
  if (!made.has(key)) made.set(key, new T.ShaderMaterial({
    side: m.side, polygonOffset: m.polygonOffset, polygonOffsetFactor: m.polygonOffsetFactor, polygonOffsetUnits: m.polygonOffsetUnits, uniforms: { c: { value: kind } },
    vertexShader: 'varying float z; void main() { vec4 v = modelViewMatrix * vec4(position, 1.0); z = -v.z; gl_Position = projectionMatrix * v; }',
    fragmentShader: 'uniform float c; varying float z; void main() { gl_FragColor = vec4(z, c, 0.0, 1.0); }',
  }));
  return made.get(key);
};
/** 1 ground, 2 verge, 3 what stands on it, 4 road, 0 left out. */
const kindOf = (o) => {
  const m = o.material;
  if (!o.isMesh || o.isInstancedMesh || Array.isArray(m) || m.alphaTest > 0 || m.transparent || m.blending !== 1 || !m.depthWrite || !m.depthTest || m.side === T.BackSide || o.renderOrder < 0) return 0;
  const f = m.defines ?? {};
  return 'TERRAIN' in f ? (m.polygonOffset ? 2 : 1) : 'WATER' in f ? 0 : 'ROAD_EDGE' in f ? 4 : 3;
};
const rt = new T.WebGLRenderTarget(W, H, { type: T.FloatType, magFilter: T.NearestFilter, minFilter: T.NearestFilter });
function pass(bare) {
  const undo = [];
  g.scene.traverse((o) => {
    if (!(o.isMesh || o.isPoints || o.isLine || o.isSprite)) return;
    undo.push([o, o.material, o.visible]);
    const k = kindOf(o);
    if (!k || (bare && k < 3)) o.visible = false;
    else o.material = flatMaterial(k, o.material);
  });
  const cam = g.chase.camera.clone();
  cam.aspect = W / H;
  cam.updateProjectionMatrix();
  const r = g.renderer;
  const [c, a] = [r.getClearColor(new T.Color()), r.getClearAlpha()];
  r.setClearColor(0, 0);
  r.setRenderTarget(rt);
  r.clear();
  r.render(g.scene, cam);
  const b = new Float32Array(W * H * 4);
  r.readRenderTargetPixels(rt, 0, 0, W, H, b);
  r.setRenderTarget(null);
  r.setClearColor(c, a);
  for (const [o, m, v] of undo) [o.material, o.visible] = [m, v];
  return b;
}
export function marks() {
  const [a, b] = [pass(false), pass(true)];
  const out = [];
  for (let y = 1; y < H - 2; y++)
    for (let x = 0; x < W; x++) {
      const p = (y * W + x) * 4;
      const [z, up] = [b[p], b[p + W * 4]];
      // (A floor: going farther off from row to row.)
      if ((a[p + 1] !== 1 && a[p + 1] !== 2) || b[p + 1] !== 3 || b[p + W * 4 + 1] !== 3 || !(up > z * 1.002 && up < z * 1.35)) continue;
      if (((z - a[p]) * 2.2) / a[p] < 0.2 && a[p] > 10) out.push([x, H - 1 - y, Math.round(a[p]), a[p + 1]]);
    }
  return out;
}
export async function probe(land, seeds, step = 55) {
  const [all, tris] = [[], []];
  for (const seed of seeds) {
    await d.load(land, seed, 'noon', 'clear');
    const st = g.stage;
    let [t, n] = [0, 0];
    for (let i = 60; i < st.finishIndex - 60; i += step) {
      if (st.siteOf(i)) continue;
      await d.shots([[i, '']], { cols: 1, w: 64 });
      (t += d.step().tris), n++;
      const m = marks();
      all.push([m.length, seed, i, m.filter((q) => q[2] < 60).length]);
    }
    tris.push(`${seed}: ${Math.round(t / n / 1000)}k`);
  }
  all.sort((p, q) => q[0] - p[0]);
  return { dots: all.reduce((s, q) => s + q[0], 0), near: all.reduce((s, q) => s + q[3], 0), views: all.length, worst: all.slice(0, 8).map((q) => q.join('/')), tris };
}

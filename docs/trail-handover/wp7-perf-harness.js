// Temporary perf harness (not committed). Paste-load with: await import('/_h.js?' + Date.now())
// Takes over the game's frame loop: every frame is pumped by hand (MessageChannel between frames),
// so it works with the pane hidden. Counts every render pass of a frame (info.autoReset off).
const g = window.game, r = g.renderer;
r.info.autoReset = false;
let pending = null;
if (!window.__origRAF) window.__origRAF = window.requestAnimationFrame.bind(window);
window.requestAnimationFrame = (cb) => { if (cb.name === 'frame') { pending = cb; return 1; } return window.__origRAF(cb); };
const mc = new MessageChannel(); let tick = null; mc.port1.onmessage = () => { const t = tick; tick = null; t && t(); };
const macro = () => new Promise((res) => { tick = res; mc.port2.postMessage(0); });
const kick = () => new Promise((res) => { const iv = setInterval(() => { if (pending) { clearInterval(iv); res(); } }, 5); });
async function step() {
  if (!pending) await kick();
  const cb = pending; pending = null;
  r.info.reset();
  cb(performance.now());
  const c = r.info.render.calls, t = r.info.render.triangles;
  await macro();
  return [c, t];
}
const sleep = (ms) => new Promise((res) => setTimeout(res, ms));
async function ready() { const t0 = performance.now(); while (!['countdown', 'running'].includes(g.state) && performance.now() - t0 < 30000) await step(); await pumpFor(1500); }
async function pumpFor(ms) { const t0 = performance.now(); while (performance.now() - t0 < ms) await step(); }
// Trail with mandatory gates: count every gate before the spot as passed, so warp lands there.
const warp = (i) => { const run = g.trailRun; if (run && 'lastGate' in run) run.lastGate = Math.max(run.lastGate, i - 2); g.warp(i); };
const H = {
  step, pumpFor,
  async spots(n = 16, len = 1000, from = 100, settle = 45, frames = 8) {
    const s = g.endless.track.startIndex;
    const out = [];
    for (let k = 0; k < n; k++) {
      const i = s + from + Math.round((k * len) / n);
      for (let f = 0; f < settle; f++) { warp(i); await step(); }
      let c = 0, t = 0;
      for (let f = 0; f < frames; f++) { warp(i); const [cc, tt] = await step(); c += cc; t += tt; }
      out.push([i - s, c / frames, t / frames, Math.round(g.progress - s)]);
    }
    const calls = out.reduce((a, b) => a + b[1], 0) / n, tris = out.reduce((a, b) => a + b[2], 0) / n;
    return { calls: +calls.toFixed(1), ktris: +(tris / 1000).toFixed(0), per: out.map((o) => Math.round(o[1])).join(' '), at: out.map((o) => o[3]).join(' ') };
  },
  async trail(idx) {
    const SP = await import('/src/trail/specs.ts');
    g.view = null; g.startTrail(SP.TRAIL_STAGES[idx]);
    await pumpFor(300); await ready();
    return { stage: SP.TRAIL_STAGES[idx].id, ...(await H.spots()) };
  },
  async rally(biome) {
    g.view = null; g.endlessRun(biome, 'summer', 1234, 8);
    await pumpFor(300); await ready();
    return { rally: biome, ...(await H.spots()) };
  },
};
window.H = H;
export default H;
// Tally one frame's draw calls by the object drawn: its name chain (up to the scene) and material.
H.tally = async (i) => {
  warp(i); for (let f = 0; f < 45; f++) { warp(i); await step(); }
  const orig = r.renderBufferDirect.bind(r); const m = new Map();
  const label = (o) => { const ch = []; for (let p = o; p && p.type !== 'Scene'; p = p.parent) ch.push(p.name || p.type); return ch.reverse().slice(0, 3).join('/'); };
  r.renderBufferDirect = (cam, scene, geo, mat, obj, group) => { const k = label(obj) + ' [' + (mat.name || mat.type) + ']'; m.set(k, (m.get(k) || 0) + 1); return orig(cam, scene, geo, mat, obj, group); };
  warp(i); await step(); r.renderBufferDirect = orig;
  return [...m.entries()].sort((a, b) => b[1] - a[1]);
};
H.tally2 = async (i) => {
  const v = g.endless.view, kit = v.kit;
  const names = new Map();
  const scan = (obj, pre) => { for (const k of Object.keys(obj)) { const x = obj[k]; if (x && (x.isMaterial || x.isBufferGeometry || x.isTexture)) names.set(x, pre + k); else if (Array.isArray(x)) x.forEach((y, j) => { if (y && (y.isMaterial || y.isBufferGeometry)) names.set(y, pre + k + j); }); } };
  scan(kit, 'kit.'); scan(v, 'view.'); if (v.smoke) scan(v.smoke, 'smoke.');
  const M = await import('/src/trail/marks.ts'); (M.marksShared?.() ?? []).forEach((m, j) => names.set(m, 'marks' + j));
  const owner = new Map();
  for (const [k, o] of v.pieceViews) (o.obj ?? o).traverse?.((c) => owner.set(c, 'piece'));
  for (const [k, o] of v.tileViews) (o.obj ?? o).traverse?.((c) => owner.set(c, 'tile'));
  warp(i); for (let f = 0; f < 45; f++) { warp(i); await step(); }
  const orig = r.renderBufferDirect.bind(r); const m = new Map();
  r.renderBufferDirect = (cam, scene, geo, mat, obj, group) => {
    const own = owner.get(obj) || (obj.parent?.name || obj.parent?.type || '') + '>' + (obj.name || obj.type);
    const what = names.get(mat) || names.get(geo) || (mat.name || '?mat') + '/' + (obj.isInstancedMesh ? 'I' + obj.count : 'M' + (geo.index ? geo.index.count / 3 : geo.attributes.position.count / 3));
    const k = own + ' : ' + what; m.set(k, (m.get(k) || 0) + 1); return orig(cam, scene, geo, mat, obj, group); };
  warp(i); await step(); r.renderBufferDirect = orig;
  return [...m.entries()].sort((a, b) => b[1] - a[1]);
};
H.startTrail = async (idx) => { const SP = await import('/src/trail/specs.ts'); g.view = null; g.startTrail(SP.TRAIL_STAGES[idx]); await pumpFor(300); await ready(); };
H.startRally = async (b) => { g.view = null; g.endlessRun(b, 'summer', 1234, 8); await pumpFor(300); await ready(); };
// Drawn tile meshes by how deep in the fog they start (distance - radius, as a fraction of the fog range).
H.fogDepth = async (i) => {
  const v = g.endless.view; const R = await import('/src/retro.ts'); const U = R.retroUniforms;
  const owner = new Map(); for (const [k, o] of v.tileViews) (o.obj ?? o).traverse?.((c) => owner.set(c, 'tile'));
  for (const o of v.pieceViews.values()) (o.obj ?? o).traverse?.((c) => owner.set(c, 'piece'));
  warp(i); for (let f = 0; f < 45; f++) { warp(i); await step(); }
  const cam = g.chase.camera; const out = [];
  const orig = r.renderBufferDirect.bind(r); const THREE = await import('/node_modules/.vite/deps/three.js'); const sph = new THREE.Sphere();
  r.renderBufferDirect = (c, s, geo, mat, obj, gr) => {
    const w = owner.get(obj); if (w) { if (obj.isInstancedMesh) { obj.computeBoundingSphere(); sph.copy(obj.boundingSphere); } else sph.copy(geo.boundingSphere); sph.applyMatrix4(obj.matrixWorld);
      const d = Math.hypot(sph.center.x - cam.position.x, sph.center.z - cam.position.z) - sph.radius; out.push([w + (mat === v.kit.terrainMat ? 'T' : 'C'), +((d - U.uFogNear.value) / U.uFogFar.value).toFixed(2)]); }
    return orig(c, s, geo, mat, obj, gr); };
  warp(i); await step(); r.renderBufferDirect = orig;
  return { near: U.uFogNear.value, far: U.uFogFar.value, out };
};
// One frame's canvas, read straight after it is drawn.
H.grab = async () => {
  if (!pending) await kick();
  const cb = pending; pending = null; cb(performance.now());
  const gl = r.getContext(), w = gl.drawingBufferWidth, h = gl.drawingBufferHeight, px = new Uint8Array(w * h * 4);
  gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, px); await macro();
  return { w, h, px };
};
H.tileCull = (on) => { for (const v of g.endless.view.tileViews.values()) { const o = v.obj; if (!on) { if (o.userData.details) { o.userData._d = o.userData.details; o.userData.details = []; for (const d of o.userData._d) d.mesh.visible = true; } } else if (o.userData._d) { o.userData.details = o.userData._d; delete o.userData._d; } } };
H.save = async (name, f) => { const c = document.createElement('canvas'); c.width = f.w; c.height = f.h; const x = c.getContext('2d'); const id = x.createImageData(f.w, f.h); for (let y = 0; y < f.h; y++) id.data.set(f.px.subarray((f.h - 1 - y) * f.w * 4, (f.h - y) * f.w * 4), y * f.w * 4); x.putImageData(id, 0, 0); const b = await new Promise((res) => c.toBlob(res, 'image/jpeg', 0.9)); await fetch('http://127.0.0.1:5208/?n=' + name, { method: 'POST', body: b }); };
// Before (no tile cull) and after (cull) at sample i: saves both, returns the pixel difference.
H.ab = async (name, i) => {
  for (let f = 0; f < 60; f++) { warp(i); await step(); }
  H.tileCull(false); for (let f = 0; f < 3; f++) { warp(i); await step(); } warp(i); const a = await H.grab(); const ca = r.info.render.calls;
  H.tileCull(true); for (let f = 0; f < 3; f++) { warp(i); await step(); } warp(i); const b = await H.grab(); const cb2 = r.info.render.calls;
  let n = 0, mx = 0; for (let k = 0; k < a.px.length; k += 4) { const d = Math.max(Math.abs(a.px[k] - b.px[k]), Math.abs(a.px[k + 1] - b.px[k + 1]), Math.abs(a.px[k + 2] - b.px[k + 2])); if (d > 24) n++; mx = Math.max(mx, d); }
  await H.save(name + '-before.jpg', a); await H.save(name + '-after.jpg', b);
  return { name, callsBefore: ca, callsAfter: cb2, diffPx: n, ofPx: a.px.length / 4, maxDiff: mx };
};
H.all = async (rally = true) => { const res = []; if (rally) for (const b of ['desert', 'moor', 'alpine', 'jungle']) { const x = await H.rally(b); res.push([b, x.calls, x.ktris]); } for (let k = 0; k < 6; k++) { const x = await H.trail(k); res.push([x.stage, x.calls, x.ktris, x.per]); } return res; };
H.bg = (f) => { window.__r = null; f().then((x) => (window.__r = x), (e) => (window.__r = 'ERR ' + e)); return 'started'; };
H.wait = async () => { for (let k = 0; k < 40 && !window.__r; k++) await new Promise((r) => setTimeout(r, 1000)); return JSON.stringify(window.__r); };

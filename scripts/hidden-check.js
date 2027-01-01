// Checks src/hidden.ts (Settings > HIDDEN SCENERY) in the running game: does anything
// pop in, and what does it save?
// In the browser's console on the dev server:
//   const h = await import('/scripts/hidden-check.js');
//   await h.drive('docks-containers', { lat: 2, dt: 1 / 60, len: 900 }); // every frame against the same one drawn in full
//   await h.spots('docks-containers', 6);                                // what a frame takes, skipped and in full
// (Close the tab afterwards.)

// works-drive.js, but letting the page have its turn after every frame: what
// comes back from the graphics card is only seen then.
let src = await (await fetch('/scripts/works-drive.js?text')).text();
src = src.replace('frames % 40 === 0', 'true').replace(/(["'])\/src\//g, `$1${location.origin}/src/`);
const d = await import(/* @vite-ignore */ URL.createObjectURL(new Blob([src], { type: 'text/javascript' })));

const g = window.game;
const r = g.renderer;
const gl = r.getContext();
const pl = g.pipeline;

// Grids are held back until they are `lat` frames old, as on a slow graphics card.
let lat = 0;
let now = 0;
const born = new WeakMap();
const fence = gl.fenceSync.bind(gl);
const status = gl.getSyncParameter.bind(gl);
gl.fenceSync = (...a) => {
  const s = fence(...a);
  born.set(s, now);
  return s;
};
gl.getSyncParameter = (s, p) => (now - (born.get(s) ?? -99) >= lat ? status(s, p) : gl.UNSIGNALED);

const turn = () => new Promise((ok) => {
  const c = new MessageChannel();
  c.port1.onmessage = () => (c.port1.close(), ok());
  c.port2.postMessage(0);
});
const mean = (a) => a.reduce((x, y) => x + y, 0) / a.length;
const middle = (a) => [...a].sort((x, y) => x - y)[a.length >> 1];
const read = (p) => gl.readPixels(0, 0, gl.drawingBufferWidth, gl.drawingBufferHeight, gl.RGBA, gl.UNSIGNED_BYTE, p);
const load = (id, o = {}) => (Array.isArray(id) ? d.endless(...id) : d.load(null, id, o.time ?? 'noon', o.weather ?? 'clear'));

export async function drive(id, { lat: l = 2, dt = 1 / 60, len = 900, from = 0, ...o } = {}) {
  lat = l;
  pl.setSkipHidden(true, r);
  await load(id, o);
  const start = g.stage.startIndex;
  if (from) {
    while (g.state === 'countdown') d.step(1 / 30);
    g.warp(start + from);
  }
  let [a, b] = [new Uint8Array(0), new Uint8Array(0)];
  const s = { calls: [], full: [], tris: [], fullTris: [], off: 0, over: 0, longest: 0, most: 0, mostAt: 0, where: [] };
  let run = 0;
  const each = (at) => {
    now++;
    const n = gl.drawingBufferWidth * gl.drawingBufferHeight * 4;
    if (a.length !== n) [a, b] = [new Uint8Array(n), new Uint8Array(n)];
    read(a);
    s.calls.push(r.info.render.calls);
    s.tris.push(r.info.render.triangles / 1000);
    pl.render(r, g.scene, g.chase.camera);
    read(b);
    s.full.push(r.info.render.calls);
    s.fullTris.push(r.info.render.triangles / 1000);
    let bad = 0;
    for (let k = 0; k < n; k += 4) if (Math.abs(a[k] - b[k]) + Math.abs(a[k + 1] - b[k + 1]) + Math.abs(a[k + 2] - b[k + 2]) > 12) bad++;
    if (bad) s.off++;
    // (60 dots of 182,000: about what one could notice.)
    if (bad > 60) {
      s.over++;
      s.longest = Math.max(s.longest, ++run);
      if (s.where.length < 15) s.where.push(`${at - start}: ${bad}`);
    } else run = 0;
    if (bad > s.most) [s.most, s.mostAt] = [bad, at - start];
  };
  const res = await d.drive({ to: start + from + len, dt, each });
  return { frames: s.calls.length, calls: Math.round(mean(s.calls)), full: Math.round(mean(s.full)), ktris: Math.round(mean(s.tris)), fullKtris: Math.round(mean(s.fullTris)), off: s.off, over: s.over, longest: s.longest, most: s.most, mostAt: s.mostAt, where: s.where, errors: res.errors, gl: gl.getError() };
}

export async function spots(id, n = 6, o = {}) {
  lat = 0;
  pl.setSkipHidden(true, r);
  await load(id, o);
  while (g.state === 'countdown') d.step(1 / 30);
  const st = g.stage;
  const pixel = new Uint8Array(4);
  const finish = () => gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);
  const out = [];
  for (let k = 0; k < n; k++) {
    const at = Math.round(((k + 0.5) / n) * (st.finishIndex - st.startIndex));
    g.warp(st.startIndex + at);
    for (let f = 0; f < 50; f++) d.step(1 / 60), await turn();
    const t = { on: [], off: [], onCpu: [], offCpu: [] };
    let [calls, full] = [0, 0];
    for (let f = 0; f < 120; f++) {
      const on = f % 4 > 0; // (Three to one: it needs its frames in a row.)
      finish();
      const a = performance.now();
      pl.render(r, g.scene, g.chase.camera, on);
      const b = performance.now();
      finish();
      const c = performance.now();
      if (on) calls = r.info.render.calls;
      else full = r.info.render.calls;
      t[on ? 'on' : 'off'].push(c - a);
      t[on ? 'onCpu' : 'offCpu'].push(b - a);
      await turn();
    }
    out.push({ at, calls, full, ms: +mean(t.on).toFixed(2), fullMs: +mean(t.off).toFixed(2), cpu: +mean(t.onCpu).toFixed(2), fullCpu: +mean(t.offCpu).toFixed(2), mid: +middle(t.on).toFixed(2), fullMid: +middle(t.off).toFixed(2) });
  }
  return out;
}

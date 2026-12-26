// What a megacity stage costs, in the running game (dev server, console):
//   const c = await import('/scripts/city-cost.js');
//   await c.cost('trial-quarter', 'night', 'precip');   // 40 places, 3.6 m up; then driven start to finish with the graphics card waited for
const W = await import('/scripts/works-drive.js');
const g = window.game;
const mid = (a) => [...a].sort((x, y) => x - y)[a.length >> 1];
export async function cost(id, time, weather, { drive = true, places = 40 } = {}) {
  const l = await W.load(null, id);
  const t = performance.now();
  g.load(g.stage.spec, { time, weather });
  const load = Math.round(performance.now() - t);
  const s = g.stage;
  const tris = [];
  const calls = [];
  for (let k = 0; k < places; k++) {
    const i = Math.round(s.startIndex + ((s.finishIndex - s.startIndex - 40) * k) / (places - 1));
    const j = i + 30;
    g.view = [s.xs[i], s.ys[i] + 3.6, s.zs[i], s.xs[j], s.ys[j] + 2.6, s.zs[j]];
    for (let n = 0; n < 3; n++) W.step(1 / 60);
    // (ULTRA LOW draws every second one.)
    const f = [W.step(1 / 60), W.step(1 / 60)].sort((a, b) => b.tris - a.tris)[0];
    tris.push(f.tris);
    calls.push(f.calls);
  }
  g.view = null;
  const out = { id, time, weather, load: [l.took, load], calls: [mid(calls), Math.max(...calls)], tris: [mid(tris), Math.max(...tris)].map((v) => Math.round(v / 1000) + 'k'), at: Math.round(s.startIndex + ((s.finishIndex - s.startIndex - 40) * tris.indexOf(Math.max(...tris))) / (places - 1)) };
  if (!drive) return out;
  g.load(s.spec, { time, weather });
  W.withGpu(true);
  // The longest frames, but for those the page had its turn after (every 40th).
  const all = [];
  let last = 0;
  let n = 0;
  const r = await W.drive({ each: () => {
    const now = performance.now();
    if (n++ % 40 !== 0 && g.state === 'running') all.push(now - last);
    last = now;
  } });
  all.sort((a, b) => b - a);
  W.withGpu(false);
  return { ...out, frame: [r.middle, r.p99], longest: all.slice(0, 4).map((v) => +v.toFixed(1)), slowest: r.slowest.slice(0, 4), driven: [r.most, r.calls], hits: r.hits.length, state: r.state, errors: r.errors };
}

/** The work of each frame alone (the graphics card is waited for before it, outside the count): middle, 99 %, the longest with where. */
export async function work(id, time, weather, to = Infinity) {
  await W.load(null, id);
  g.load(g.stage.spec, { time, weather });
  const gl = g.renderer.getContext();
  const px = new Uint8Array(4);
  const all = [];
  let last = 0;
  let n = 0;
  const r = await W.drive({ to, each: (i) => {
    const now = performance.now();
    if (n++ % 40 !== 0 && g.state === 'running') all.push([+(now - last).toFixed(1), i]);
    gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
    last = performance.now();
  } });
  all.sort((a, b) => b[0] - a[0]);
  return { id, time, middle: all[all.length >> 1][0], p99: all[Math.floor(all.length / 100)][0], longest: all.slice(0, 5).map((v) => v.join(' at ')), over8: all.filter((v) => v[0] > 8).length, of: all.length, state: r.state };
}

/** Several, one after the other; look at `runs` meanwhile. */
export const runs = [];
export async function all(list, opt) {
  for (const q of list) runs.push(await cost(...q, opt).catch((e) => String(e.stack)));
  runs.push('done');
}

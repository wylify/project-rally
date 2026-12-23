// Drives the industrial stages by script in the running game, faster than real time, and measures it.
// In the browser's console on the dev server:
//   const d = await import('/scripts/works-drive.js');
//   await d.load('ironworks', 1000, 'noon', 'clear');      // or d.load(null, 'trial-steelworks')
//   await d.drive();                                        // start to finish: frames, triangles, hits, splits
//   await d.shots([[600, 'a'], [900, 'b']], post);          // pictures from the driving camera at road samples
const g = window.game;
const T = await import('/src/tracks.ts');
let queue = [];
let clock = performance.now();
let held = false;
const raf = window.requestAnimationFrame.bind(window);

/** Takes the frame loop over: from now on frames come from `step`. */
async function hold() {
  if (held) return;
  held = true;
  window.requestAnimationFrame = (f) => (queue.push(f), 1);
  while (!queue.length) await new Promise((r) => setTimeout(r, 10));
  g.renderer.info.autoReset = false;
}
export function release() {
  held = false;
  window.requestAnimationFrame = raf;
  for (const f of queue.splice(0)) raf(f);
}

/** One frame of `dt` seconds; what it took (ms) and drew. */
export function step(dt = 1 / 60) {
  const list = queue.splice(0);
  g.renderer.info.reset();
  clock += dt * 1000;
  const t = performance.now();
  for (const f of list) f(clock);
  return { ms: performance.now() - t, tris: g.renderer.info.render.triangles, calls: g.renderer.info.render.calls };
}

const errors = [];
window.addEventListener('error', (e) => errors.push(e.message));
const oldError = console.error;
console.error = (...a) => (errors.push(a.map(String).join(' ').slice(0, 300)), oldError(...a));

export async function load(biome, seed, time, weather, season) {
  await hold();
  const spec = biome ? T.withLevels(T.specFromSeed(seed, season ? { biome, season } : { biome })) : T.withLevels([...T.TRACKS, ...T.TRIAL_TRACKS].find((t) => t.id === seed));
  if (season) spec.season = season;
  const t = performance.now();
  g.load(spec, time ? { time, weather: weather ?? 'clear' } : undefined);
  const took = performance.now() - t;
  speeds = null;
  const st = g.stage;
  return { took: Math.round(took), sites: st.sites.map((s) => `${s.kind} ${s.a}-${s.b} ${s.variant}`), length: st.finishIndex - st.startIndex, start: st.startIndex, finish: st.finishIndex };
}

let speeds = null;
function plan(grip) {
  const st = g.stage;
  const n = st.length;
  const v = (speeds = new Float64Array(n));
  for (let i = 0; i < n; i++) v[i] = Math.min(48, Math.sqrt((grip * 9.81 * (st.siteOf(i) ? 0.8 : 0.7)) / Math.max(1e-4, st.curvature(i, 5))));
  for (let i = n - 2; i >= 0; i--) v[i] = Math.min(v[i], Math.sqrt(v[i + 1] ** 2 + 2 * 5 * Math.min(1, grip)));
}
/** What a careful driver does now. */
function pilot() {
  const { stage: st, car, progress: i } = g;
  const n = st.length;
  const ahead = Math.min(n - 1, i + Math.round(4 + car.speed * 0.35));
  const q = car.q;
  let e = Math.atan2(st.xs[ahead] - car.p.x, st.zs[ahead] - car.p.z) - Math.atan2(2 * (q.x * q.z + q.w * q.y), 1 - 2 * (q.x * q.x + q.y * q.y));
  e = Math.atan2(Math.sin(e), Math.cos(e));
  const over = car.speed - speeds[Math.min(n - 1, i + 3)];
  return { steer: Math.max(-1, Math.min(1, -e * 2.6)), throttle: over < 0 ? Math.min(1, -over * 0.5 + 0.15) : 0, brake: over > 1 ? Math.min(1, over * 0.25) : 0, handbrake: 0 };
}

/** What should be there by now and is not: halls near by without their finest level, works close ahead not all built. */
function late() {
  const out = [];
  const { p } = g.car;
  for (const { s, mesh } of g.sites()?.works ?? []) {
    if (Math.hypot(s.claim.x - p.x, s.claim.z - p.z) > s.claim.hw + s.claim.hd + 60) continue;
    for (const h of mesh.halls) if (h.b.lane && h.distance(p) < 45 && h.triangles[0] === undefined) out.push(`hall ${h.b.id} of ${s.kind} at ${h.distance(p).toFixed(0)} m`);
    const near = mesh.todo.filter((j) => j.d < Math.hypot(mesh.at.x - p.x, mesh.at.z - p.z) + 60);
    if (near.length) out.push(`${near.length} parts of ${s.kind}`);
  }
  return out;
}

/** Drives on to sample `to` (left out: the finish). `each`: called every frame. */
export async function drive({ to = Infinity, grip = 0.75, dt = 1 / 60, each } = {}) {
  const st = g.stage;
  plan(grip);
  const own = g.input.update.bind(g.input);
  g.input.update = (d) => ({ ...own(d), ...(g.state === 'running' ? pilot() : { steer: 0, throttle: 0, brake: 0, handbrake: 0 }) });
  const slow = [];
  const all = [];
  let most = 0, mostAt = 0, calls = 0, hits = [], still = 0, resets = [], frames = 0, last = -9, tardy = [], known = 0, made = g.renderer.info.programs.length;
  const from = g.progress;
  while (g.progress < Math.min(to, st.finishIndex) && frames < 60 * 900) {
    const f = step(dt);
    frames++;
    if (g.state === 'running') {
      all.push(f.ms);
      const jobs = (g.sites()?.works ?? []).flatMap((w) => w.mesh.slow);
      const shaders = g.renderer.info.programs.length;
      if (f.ms > 20) slow.push([Math.round(f.ms), g.progress, jobs.slice(known).map((j) => j.join(' ')).join(', '), shaders - made ? `${shaders - made} shaders` : '']);
      [known, made] = [jobs.length, shaders];
      if (f.tris > most) [most, mostAt] = [f.tris, g.progress];
      calls = Math.max(calls, f.calls);
      if (g.car.impact > 3 && g.raceTime - last > 1) hits.push(g.progress), (last = g.raceTime);
      still = g.car.speed < 1 && g.raceTime > 3 ? still + dt : 0;
      if (still > 2.5) resets.push(g.progress), g.warp(g.progress + 8), (still = 0);
    }
    if (frames % 10 === 0) for (const l of late()) if (tardy.length < 12) tardy.push(`${g.progress}: ${l}`);
    each?.(g.progress);
    if (frames % 40 === 0) await new Promise((r) => setTimeout(r));
  }
  g.input.update = own;
  all.sort((a, b) => b - a);
  slow.sort((a, b) => b[0] - a[0]);
  return { from, at: g.progress, finish: st.finishIndex, state: g.state, time: Math.round(g.raceTime), frames: all.length, slowest: slow.slice(0, 8), over25: slow.filter((s) => s[0] > 25).length, middle: +all[all.length >> 1]?.toFixed(1), p99: +all[Math.floor(all.length / 100)]?.toFixed(1), most: Math.round(most / 1000) + 'k', mostAt, calls, hits, resets, late: tardy, errors: errors.splice(0) };
}

const cut = (w) => {
  const c = document.createElement('canvas');
  const s = g.renderer.domElement;
  c.width = w;
  c.height = Math.round((w * s.height) / s.width);
  c.getContext('2d').drawImage(s, 0, 0, c.width, c.height);
  return c;
};
/** Pictures at these road samples while driving: [sample, label]. Put together into one sheet. */
export async function shots(list, { cols = 3, w = 620, lead = 45, grip = 0.75 } = {}) {
  const out = [];
  for (const [i, name] of [...list].sort((a, b) => a[0] - b[0])) {
    if (g.progress > i || g.progress < i - 260) g.warp(Math.max(g.stage.startIndex, i - lead));
    // (After a jump there everything near is built first.)
    g.scene && g.sites?.()?.ready({ x: g.car.p.x, z: g.car.p.z }, 4000);
    await drive({ to: i, grip });
    out.push([cut(w), `${name ?? ''} ${i} ${Math.round(g.car.speed * 3.6)} km/h`]);
  }
  return sheet(out, cols);
}
/** The same place from anywhere: [x, y, z, target x, y, z]. */
export function look(v, w = 620, sun) {
  g.view = v;
  g.sites()?.ready({ x: v[3], z: v[5] }, 8000);
  for (let k = 0; k < 4; k++) step(1 / 60);
  const c = cut(w);
  g.view = null;
  return c;
}
/** A whole works from above at an angle. */
export function above(k, w = 620, turn = 0.7, high = 0.62, near = 1) {
  const s = g.stage.sites[k];
  let [x0, x1, z0, z1] = [Infinity, -Infinity, Infinity, -Infinity];
  for (const r of s.rects) [x0, x1, z0, z1] = [Math.min(x0, r.x - r.hw), Math.max(x1, r.x + r.hw), Math.min(z0, r.z - r.hd), Math.max(z1, r.z + r.hd)];
  const [x, z] = [(x0 + x1) / 2, (z0 + z1) / 2];
  const R = (Math.hypot(x1 - x0, z1 - z0) / 2) * 1.15 * near + 30;
  return look([x + Math.sin(turn) * R, s.y + R * high, z + Math.cos(turn) * R, x, s.y, z], w);
}
export function sheet(list, cols = 3) {
  const [w, h] = [list[0][0].width, Math.max(...list.map((c) => c[0].height))];
  const c = document.createElement('canvas');
  c.width = cols * w;
  c.height = Math.ceil(list.length / cols) * h;
  const x = c.getContext('2d');
  x.font = 'bold 15px Helvetica';
  list.forEach(([q, t], i) => {
    const [a, b] = [(i % cols) * w, Math.floor(i / cols) * h];
    x.drawImage(q, a, b);
    if (!t) return;
    x.fillStyle = '#000a';
    x.fillRect(a, b, x.measureText(t).width + 12, 22);
    x.fillStyle = '#fff';
    x.fillText(t, a + 6, b + 16);
  });
  return c.toDataURL('image/jpeg', 0.86);
}

/** Whole stages one after the other: [landscape, seed, time, weather, season] each. Results collect in `runs`. */
export const runs = [];
export async function all(list, grip) {
  for (const q of list) {
    const l = await load(...q);
    const r = await drive({ grip });
    runs.push({ stage: q.join(' '), took: l.took, ...r });
  }
  runs.push('done');
}

// Drives the industrial stages by script in the running game, faster than real time, and measures it.
// In the browser's console on the dev server:
//   const d = await import('/scripts/works-drive.js');
//   await d.load('ironworks', 1000, 'noon', 'clear');      // or d.load(null, 'ironworks-quarry')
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
  // (In a hidden pane that may take minutes: time must not run backwards then.)
  clock = performance.now();
  g.renderer.info.autoReset = false;
}
export function release() {
  held = false;
  window.requestAnimationFrame = raf;
  for (const f of queue.splice(0)) raf(f);
}

let gpu = false;
const pixel = new Uint8Array(4);
/** Count what the graphics card takes with the frames from now on? */
export const withGpu = (on) => (gpu = on);

/** One frame of `dt` seconds; what it took (ms) and drew. */
export function step(dt = 1 / 60) {
  const list = queue.splice(0);
  g.renderer.info.reset();
  clock += dt * 1000;
  const t = performance.now();
  for (const f of list) f(clock);
  // (Waits for the graphics card too: what a frame really takes.)
  if (gpu) {
    const gl = g.renderer.getContext();
    gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);
  }
  return { ms: performance.now() - t, tris: g.renderer.info.render.triangles, calls: g.renderer.info.render.calls };
}

const errors = [];
window.addEventListener('error', (e) => errors.push(e.message));
const oldError = console.error;
console.error = (...a) => (errors.push(a.map(String).join(' ').slice(0, 300)), oldError(...a));

export async function load(biome, seed, time, weather, season) {
  await hold();
  const spec = biome?.biome ? T.withLevels(biome) : biome ? T.withLevels(T.specFromSeed(seed, season ? { biome, season } : { biome })) : T.withLevels([...T.TRACKS, ...T.TRIAL_TRACKS].find((t) => t.id === seed));
  if (season) spec.season = season;
  const t = performance.now();
  g.load(spec, time ? { time, weather: weather ?? 'clear' } : undefined);
  const took = performance.now() - t;
  speeds = null;
  const st = g.stage;
  return { took: Math.round(took), sites: st.sites.map((s) => `${s.kind} ${s.a}-${s.b} ${s.variant}`), length: st.finishIndex - st.startIndex, start: st.startIndex, finish: st.finishIndex };
}

/** An endless run: landscape, season, seed, km, km between changes of landscape. */
export async function endless(biome, season = 'summer', seed = 1234, km = 16, biomeKm = 0) {
  await hold();
  const t = performance.now();
  g.endlessRun(biome, season, seed, km, biomeKm);
  speeds = null;
  return { took: Math.round(performance.now() - t), sites: g.stage.sites.map((s) => `${s.kind} ${s.a}-${s.b}`), finish: g.stage.finishIndex };
}

let speeds = null;
let endlessGrip = 0;
const curved = (st, i) => {
  if (st.curvature) return st.curvature(i, 5);
  const [a, b] = [Math.max(0, i - 5), Math.min(st.xs.length - 1, i + 5)];
  return Math.abs(Math.asin(Math.max(-1, Math.min(1, st.dxs[a] * st.dzs[b] - st.dzs[a] * st.dxs[b])))) / (b - a);
};
const bend = (st, i, grip) => Math.min(48, Math.sqrt((grip * 9.81 * (st.siteOf(i) ? 0.8 : 0.7)) / Math.max(1e-4, curved(st, i))));
/** (An endless road is not all there: only what lies just ahead is looked at.) */
function speedAt(i) {
  if (speeds) return speeds[Math.min(speeds.length - 1, i)];
  const st = g.stage;
  let v = 48;
  for (let d = 0; d < 230; d += 3) if (i + d < st.final - 6) v = Math.min(v, Math.sqrt(bend(st, i + d, endlessGrip) ** 2 + 2 * 5 * Math.min(1, endlessGrip) * d));
  return v;
}
function plan(grip) {
  const st = g.stage;
  endlessGrip = grip;
  if (g.endless) return void (speeds = null);
  const n = st.length;
  const v = (speeds = new Float64Array(n));
  for (let i = 0; i < n; i++) v[i] = bend(st, i, grip);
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
  const over = car.speed - speedAt(i + 3);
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

/** Lets the page have its turn. (Not a timer: those run once a second while the page is out of sight.) */
const breath = () => new Promise((r) => {
  const c = new MessageChannel();
  c.port1.onmessage = () => (c.port1.close(), r());
  c.port2.postMessage(0);
});

/** Drives on to sample `to` (left out: the finish). `each`: called every frame. */
export async function drive({ to = Infinity, grip = 0.75, dt = 1 / 60, limit = 420, each } = {}) {
  const st = g.stage;
  plan(grip);
  const own = g.input.update.bind(g.input);
  g.input.update = (d) => ({ ...own(d), ...(g.state === 'running' ? pilot() : { steer: 0, throttle: 0, brake: 0, handbrake: 0 }) });
  const slow = [];
  const all = [];
  let most = 0, mostAt = 0, calls = 0, hits = [], still = 0, resets = [], frames = 0, last = -9, tardy = [], known = 0, top = g.progress, moved = g.raceTime, made = g.renderer.info.programs.length;
  const from = g.progress;
  while (g.progress < Math.min(to, st.finishIndex) && frames < 60 * limit) {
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
      if (still > 2.5 || g.raceTime - moved > 25) resets.push(g.progress), g.warp(g.progress + 12), (still = 0), (moved = g.raceTime);
      if (g.progress > top) [top, moved] = [g.progress, g.raceTime];
    }
    if (frames % 10 === 0) for (const l of late()) if (tardy.length < 12) tardy.push(`${g.progress}: ${l}`);
    each?.(g.progress);
    if (frames % 40 === 0) await breath();
  }
  g.input.update = own;
  all.sort((a, b) => b - a);
  slow.sort((a, b) => b[0] - a[0]);
  return { from, at: g.progress, finish: st.finishIndex, state: g.state, time: Math.round(g.raceTime), frames: all.length, slowest: slow.slice(0, 8), over25: slow.filter((s) => s[0] > 25).length, longest: +all[0]?.toFixed(1), middle: +all[all.length >> 1]?.toFixed(1), p99: +all[Math.floor(all.length / 100)]?.toFixed(1), most: Math.round(most / 1000) + 'k', mostAt, calls, hits, resets, late: tardy, errors: errors.splice(0) };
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
    // (With run enough for a jump on the way there.)
    const jump = g.stage.sites.flatMap((s) => s.jumps).find((j) => j > i - lead - 30 && j < i + 5);
    if (g.progress > i || g.progress < i - 260) g.warp(Math.max(g.stage.startIndex, jump ? jump - 110 : i - lead));
    // (After a jump there everything near is built first.)
    g.scene && g.sites?.()?.ready({ x: g.car.p.x, z: g.car.p.z }, 4000);
    await drive({ to: i, grip });
    // (The canvas may have been emptied while `drive` waited.)
    step();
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
/** Puts the car back on the way at every 15th metre of the works: is it on the right floor, and does it stay there? */
export function resets(every = 15) {
  const st = g.stage;
  const bad = [];
  let n = 0;
  while (g.state === 'countdown') step(1 / 30);
  for (const s of st.sites)
    for (let i = s.a + s.gates[0]; i < s.b - s.gates[0]; i += every) {
      if (s.jumps.some((j) => i > j - 8 && i < j + 12)) continue;
      g.warp(i);
      for (let k = 0; k < 40; k++) step(1 / 60);
      n++;
      const dy = g.car.p.y - st.ys[g.progress];
      if (Math.abs(dy) > 1.3 || Math.abs(g.progress - i) > 14) bad.push(`${i} (${s.kind}, up ${(st.ys[i] - s.y).toFixed(1)}): ${dy.toFixed(1)} over it, counted at ${g.progress}`);
    }
  return { spots: n, bad };
}
/** A drive off the clean line: whatever is knocked over must come to rest on a floor near the height it stood at. */
export async function rough(...q) {
  await load(...q);
  const { knock } = await import('/src/knock.ts');
  const st = g.stage;
  const hit = new Map();
  const r = await drive({ grip: 1.15, each: (i) => {
    // (A nudge now and then, so that it runs along the sides.)
    if (i % 60 < 12) g.car.v.addScaledVector({ x: -st.dzs[i], y: 0, z: st.dxs[i] }, (Math.floor(i / 60) % 2 ? 1 : -1) * 0.35);
    for (const it of knock.down) if (it.body) hit.set(it, { x: it.body.group.position.x, y: it.body.group.position.y, z: it.body.group.position.z });
  } });
  const bad = [];
  let up = 0, under = 0;
  for (const [it, p] of hit) {
    const s = st.sites.find((e) => Math.hypot(e.claim.x - p.x, e.claim.z - p.z) < e.claim.hw + e.claim.hd);
    if (!s) continue;
    st.level = p.y + 0.3;
    const y = st.heightAt(p.x, p.z);
    if (it.y > s.y + 3.5) up++;
    if (it.y < s.y - 3) under++;
    if (p.y - y > 1.6 || p.y < y - 0.5 || p.y > it.y + 3) bad.push(`${it.name} stood at ${it.y.toFixed(1)}, lies at ${p.y.toFixed(1)}, floor ${y.toFixed(1)}`);
  }
  st.level = NaN;
  return { hit: hit.size, up, under, bad: bad.slice(0, 8), n: bad.length, resets: r.resets.length, state: r.state, errors: r.errors };
}
/** Two runs of the same stage: does the ghost drive on the floors, and are all splits taken? */
export async function ghost(...q) {
  await load(...q);
  const one = await drive({ grip: 0.7 });
  const first = [...g.splits];
  for (let k = 0; k < 30; k++) step(1 / 30);
  await load(...q);
  const st = g.stage;
  let most = 0, seen = 0, up = 0, where = 0;
  const two = await drive({ grip: 0.7, each: (i) => {
    const r = g.ghost.root;
    if (!r.visible || g.state !== 'running') return;
    seen++;
    st.level = r.position.y + 0.6;
    const off = Math.abs(r.position.y - st.heightAt(r.position.x, r.position.z));
    const s = st.siteOf(i);
    if (s && r.position.y > s.y + 3) up++;
    if (off > most && !(s && s.jumps.some((j) => Math.abs(j - i) < 40))) [most, where] = [off, i];
  } });
  return { times: [one.time, two.time], splits: [first.map(Math.round), [...g.splits].map(Math.round)], ghost: { frames: seen, upstairs: up, most: +most.toFixed(2), where } };
}
/** One works on a card 1280 wide: from above, and twice from the driving camera. `spots`: road samples. */
export async function card(n, k, spots, { light = '', turn = 0.7, near = 0.8, high = 0.6, top = null } = {}) {
  const st = g.stage;
  const s = st.sites[k];
  top ??= above(k, 853, turn, high, near);
  const two = [];
  for (const i of spots) {
    const jump = s.jumps.find((j) => j > i - 75 && j < i + 5);
    g.warp(Math.max(st.startIndex, jump ? jump - 110 : i - 60));
    g.sites().ready({ x: g.car.p.x, z: g.car.p.z }, 4000);
    await drive({ to: i });
    two.push(cut(427));
  }
  const c = document.createElement('canvas');
  c.width = 1280;
  c.height = 480 + 30;
  const x = c.getContext('2d');
  x.fillStyle = '#16181a';
  x.fillRect(0, 0, c.width, c.height);
  x.drawImage(top, 0, 30);
  two.forEach((q, i) => x.drawImage(q, 853, 30 + i * 240));
  const most = s.parts.up.reduce((a, v) => Math.max(a, v), 0);
  const deep = s.kind === 'quarry' ? Math.max(...s.H) - Math.min(...s.H) : -s.parts.up.reduce((a, v) => Math.min(a, v), 0);
  const floors = 1 + (most > 4 ? Math.round(most / 5.6) : 0) + (s.kind !== 'quarry' && deep > 3 ? 1 : 0);
  const levels = s.kind === 'quarry' ? `pit ${deep.toFixed(0)} m deep` : `${floors === 1 ? 'one level' : `${floors} levels`}${deep > 3 ? ', one under ground' : ''}`;
  const through = new Set(s.halls.map((h) => h.id)).size;
  const land = st.biome.id === 'docks' ? 'Docklands' : 'Rust Yards';
  x.font = 'bold 15px Helvetica';
  x.fillStyle = '#fff';
  x.fillText(`${n}  ${s.kind.toUpperCase()}  ${s.b - s.a} m of way · ${s.buildings.length ? `${s.buildings.length} buildings, ${through || 'none'} driven through` : 'no buildings'} · ${levels}`, 10, 20);
  x.font = '13px Helvetica';
  x.fillStyle = '#b8bcc0';
  const t = `${land} ${st.spec.seed} · ${light}`;
  x.fillText(t, 1270 - x.measureText(t).width, 20);
  return c.toDataURL('image/jpeg', 0.84);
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

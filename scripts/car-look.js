// The same car in the same places under all kinds of light and weather, for comparing how it looks (docs/industry-handover/v4.md).
// In the browser's console on the dev server:
//   const c = await import('/scripts/car-look.js');
//   await c.scene('rain');                   // one place: the driving camera, and close by from the front, the side and behind
//   await c.cost();                          // what the car's shader costs with the car filling the picture
import { drive, load, step } from '/scripts/works-drive.js';
export { drive, load, step };

const g = window.game;

/** [track, time, weather, season, road sample to stop at (from the start), driven from there]. */
export const PLACES = {
  noon: ['farm-spring', 'noon', 'clear', 420, 380],
  sunset: ['lakes-summer', 'sunset', 'clear', 620, 380],
  rain: ['forest-autumn', 'noon', 'precip', 460, 400],
  town: ['trial-harbor', 'night', 'clear', 420, 300],
  onsen: ['sakura-oldtown', 'night', 'clear', 900, 250],
  desert: ['desert-spring', 'golden', 'clear', 700, 380],
  tunnel: ['coast-sea', 'noon', 'clear', 0, 90],
  ford: ['beach-summer', 'noon', 'clear', 0, 110],
  neon: ['trial-expressway', 'night', 'precip', 500, 300],
  hall: ['trial-steelworks', 'noon', 'clear', 0, 200],
  hallnight: ['trial-steelworks', 'night', 'clear', 0, 200],
};

const cut = (w = 640, k = 1) => {
  const c = document.createElement('canvas');
  const s = g.renderer.domElement;
  [c.width, c.height] = [w, Math.round((w * s.height) / s.width)];
  const x = c.getContext('2d');
  x.imageSmoothingEnabled = false;
  if (k > 1) x.drawImage(s, s.width * (0.5 - 0.5 / k), s.height * (0.74 - 0.5 / k), s.width / k, s.height / k, 0, 0, c.width, c.height);
  else x.drawImage(s, 0, 0, c.width, c.height);
  return c;
};

/** A camera fixed to the car: metres to its left, up and ahead of it. */
export function from(x, y, z, at = [0, 0.1, 0]) {
  const m = g.carMesh.root.children.length && g.carMesh.body.matrixWorld;
  const V = g.car.p.constructor;
  const a = new V(x, 0, z).applyMatrix4(m);
  const b = new V(...at).applyMatrix4(m);
  g.view = [a.x, b.y + y, a.z, b.x, b.y, b.z];
}

/** Close pictures of the car as it stands; time hardly moves. */
export function around(w = 640) {
  // (What the player sees, and the car in it enlarged three times.)
  const out = [cut(w), cut(w, 3)];
  for (const v of [[2.5, 1.1, 3.7], [3.9, 0.6, 0.1], [-2.2, 1.4, -3.8], [2.2, 2.6, -3]]) {
    from(...v);
    step(1e-3);
    step(1e-3);
    out.push(cut(w));
  }
  g.view = null;
  step(1e-3);
  return out;
}

export function strip(list, label = '', cols = 4) {
  const [w, h] = [list[0].width, list[0].height];
  const c = document.createElement('canvas');
  [c.width, c.height] = [w * Math.min(cols, list.length), h * Math.ceil(list.length / cols)];
  const x = c.getContext('2d');
  list.forEach((q, i) => x.drawImage(q, (i % cols) * w, Math.floor(i / cols) * h));
  if (label) {
    x.font = 'bold 18px Helvetica';
    x.fillStyle = '#000a';
    x.fillRect(0, 0, x.measureText(label).width + 16, 28);
    x.fillStyle = '#fff';
    x.fillText(label, 8, 20);
  }
  return c;
}

/** Drives to a place and looks at the car there. */
export async function scene(name, o = {}) {
  const [track, time, weather, to, lead] = o.place ?? PLACES[name];
  const l = await load(null, track, time, weather);
  const st = g.stage;
  let i = st.startIndex + to;
  if (track === 'trial-steelworks' && !to) {
    // In the middle of the longest hall.
    const s = st.sites[0];
    const roofed = [];
    for (let k = s.a; k < s.b; k++) if (g.sites().lightAt(st.xs[k], st.ys[k] + 0.8, st.zs[k])) roofed.push(k);
    let [best, a] = [[0, 0], roofed[0]];
    roofed.forEach((k, q) => {
      if (q && k !== roofed[q - 1] + 1) a = k;
      if (k - a > best[1] - best[0]) best = [a, k];
    });
    i = (best[0] + best[1]) >> 1;
  }
  if (name === 'tunnel') i = (st.tunnels[0].a + st.tunnels[0].b) >> 1;
  if (name === 'ford') i = st.fords[0].i + 14;
  while (g.state === 'countdown') step(1 / 30);
  if (i - lead > st.startIndex) g.warp(i - lead);
  g.sites?.()?.ready({ x: g.car.p.x, z: g.car.p.z }, 4000);
  const r = await drive({ to: i, each: o.each });
  step();
  return { shots: around(o.w), at: i, l, hits: r.hits.length, errors: r.errors };
}

/** What the car's own shader costs: only the car drawn, `n` times over, filling the picture (240 to 540 lines), as it is and with
 *  the paint it had before (the same materials without this part of the shader). Milliseconds a frame, the middle of `rounds`. */
export function cost({ n = 60, rounds = 7, w = 960, h = 540, eye = [1.3, 0.75, 2.3] } = {}) {
  const { renderer, scene, carMesh, chase } = g;
  const gl = renderer.getContext();
  const px = new Uint8Array(4);
  const cam = chase.camera.clone();
  const m = carMesh.body.matrixWorld;
  const V = g.car.p.constructor;
  cam.position.copy(new V(...eye).applyMatrix4(m));
  cam.lookAt(new V(0, 0, 0.4).applyMatrix4(m));
  cam.updateMatrixWorld();
  const hidden = [];
  for (const o of scene.children) if (o !== carMesh.root && o.visible) (o.visible = false), hidden.push(o);
  const target = g.pipeline.target.clone();
  target.setSize(w, h);
  const mats = new Set();
  carMesh.root.traverse((o) => o.material?.defines && 'CARQ' in o.material.defines && mats.add(o.material));
  const draw = (k) => {
    renderer.setRenderTarget(target);
    const t = performance.now();
    for (let i = 0; i < k; i++) renderer.render(scene, cam);
    gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
    const e = performance.now() - t;
    renderer.setRenderTarget(null);
    return e / k;
  };
  const all = { before: [], now: [] };
  const kept = new Map([...mats].map((x) => [x, { ...x.defines }]));
  const use = (old) => {
    for (const x of mats) {
      x.defines = { ...kept.get(x) };
      if (old) {
        delete x.defines.CARQ;
        delete x.defines.CARK;
        x.defines.REFLECT = '';
      }
      x.needsUpdate = true;
    }
    draw(8);
  };
  for (let r = 0; r < rounds; r++) for (const k of ['before', 'now']) use(k === 'before'), all[k].push(draw(n));
  // Share of the picture the car covers.
  renderer.setRenderTarget(target);
  const old = renderer.getClearAlpha();
  const buf = new Uint8Array(w * h * 4);
  renderer.setClearColor(0xff00ff, 1);
  renderer.clear();
  renderer.render(scene, cam);
  gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, buf);
  let on = 0;
  for (let q = 0; q < buf.length; q += 4) if (!(buf[q] > 250 && buf[q + 1] < 5 && buf[q + 2] > 250)) on++;
  renderer.setClearColor(g.scene.fog?.color ?? 0x000000, old);
  renderer.setRenderTarget(null);
  for (const o of hidden) o.visible = true;
  target.dispose();
  const mid = (l) => +l.sort((a, b) => a - b)[l.length >> 1].toFixed(3);
  return { covers: +(on / (w * h)).toFixed(2), before: mid(all.before), now: mid(all.now) };
}

/** Several places one after the other, each picture handed to `post(name, blob)`; what happened on the way. */
export async function save(names, post, o = {}) {
  const log = [];
  for (const n of names) {
    const r = await scene(n, o);
    const c = strip(r.shots, `${o.tag ?? ''} ${n}`, 2);
    await post(n, await new Promise((f) => c.toBlob(f, 'image/jpeg', 0.9)));
    const l = g.carLook;
    log.push([n, r.at, `hits ${r.hits}`, ...r.errors.slice(0, 2), l ? `film ${l.film.toFixed(2)} drops ${l.drops.toFixed(2)} soak ${l.soak.toFixed(2)} dust ${l.dust.toFixed(2)}` : ''].join(' · '));
  }
  return log;
}

/** Consecutive frames of the car as the player sees it, for judging whether anything crawls or flickers; `each`: before every frame. */
export function film(n = 8, dt = 1 / 60, skip = 1, k = 3, each) {
  const out = [];
  for (let i = 0; i < n * skip; i++) {
    each?.(i);
    step(dt);
    if (i % skip === 0) out.push(cut(480, k));
  }
  return out;
}

/** How much the car's own pixels change from frame to frame while it stands still (0..255; the mean, the busiest twentieth and
 *  hundredth). Take falling rain out of the scene first, else that is what is measured. */
export function restless(n = 40, dt = 1 / 60) {
  const s = g.renderer.domElement;
  let was = null;
  const d = [];
  for (let i = 0; i < n; i++) {
    step(dt);
    const c = document.createElement('canvas');
    [c.width, c.height] = [160, 120];
    const x = c.getContext('2d');
    x.drawImage(s, s.width * 0.42, s.height * 0.62, s.width * 0.16, s.height * 0.2, 0, 0, 160, 120);
    const p = x.getImageData(0, 0, 160, 120).data;
    if (was) for (let q = 1; q < p.length; q += 4) d.push(Math.abs(p[q] - was[q]));
    was = p;
  }
  d.sort((a, b) => b - a);
  return { mean: +(d.reduce((a, b) => a + b, 0) / d.length).toFixed(2), top5: d[Math.floor(d.length / 20)], top1: d[Math.floor(d.length / 100)] };
}

/** Drives on along any road (trails and endless ones too, which `drive` cannot plan) at about `speed` m/s, for `seconds`. */
export async function roam(seconds, speed = 14, each) {
  const own = g.input.update.bind(g.input);
  g.input.update = (d) => {
    const { stage: st, car, progress: i } = g;
    const k = i + Math.round(5 + car.speed * 0.4);
    const q = car.q;
    let e = Math.atan2((st.xs[k] ?? 0) - car.p.x, (st.zs[k] ?? 0) - car.p.z) - Math.atan2(2 * (q.x * q.z + q.w * q.y), 1 - 2 * (q.x * q.x + q.y * q.y));
    e = Math.atan2(Math.sin(e), Math.cos(e));
    const v = speed * Math.max(0.4, 1 - Math.abs(e));
    return { ...own(d), steer: Math.max(-1, Math.min(1, -e * 2.4)), throttle: car.speed < v ? 0.7 : 0, brake: car.speed > v + 4 ? 0.5 : 0, handbrake: 0 };
  };
  const from = g.progress;
  for (let f = 0; f < seconds * 60; f++) {
    step(1 / 60);
    each?.(f / 60);
    if (f % 40 === 0) await new Promise((r) => setTimeout(r));
  }
  g.input.update = own;
  return { from, at: g.progress, speed: +g.car.speed.toFixed(1), state: g.state };
}

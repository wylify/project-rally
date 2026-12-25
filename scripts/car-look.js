// The same car in the same places under all kinds of light and weather, for comparing how it looks (docs/industry-handover/v4.md).
// In the browser's console on the dev server:
//   const c = await import('/scripts/car-look.js');
//   await c.scene('rain');                   // one place: the driving camera, and close by from the front, the side and behind
//   await c.cost();                          // what the car's shader costs with the car filling the picture
import { drive, load, step } from '/scripts/works-drive.js';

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

/** Milliseconds a frame, each followed by a read of the picture: with the car filling it, and without the car. */
export function cost(n = 60, v = [1.5, 0.75, 2.6]) {
  const gl = g.renderer.getContext();
  const px = new Uint8Array(4);
  const run = () => {
    const t = [];
    for (let k = 0; k < n; k++) {
      const a = performance.now();
      step(1e-3);
      gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
      t.push(performance.now() - a);
    }
    return t.sort((a, b) => a - b)[n >> 1];
  };
  from(...v);
  run();
  const car = run();
  g.carMesh.body.visible = false;
  const none = run();
  g.carMesh.body.visible = true;
  g.view = null;
  return { car: +car.toFixed(2), none: +none.toFixed(2), only: +(car - none).toFixed(2) };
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

// Heading-up minimap: the car sits low, the road ahead runs upward.
// Drawn on a coarse grid and scaled up with hard pixel edges to match the
// game's retro look; the road's faded ends are ordered-dithered.

import type { SiteRect } from './sites';
import type { Track } from './stage';
import type { Vehicle } from './vehicle';

const AHEAD = 180; // m of road drawn in front of the car (one sample ≈ 1 m)
const BEHIND = 40;
const GRID = 70; // map pixels across the disc

// 4×4 Bayer matrix, as thresholds in (0, 1).
const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5].map((v) => (v + 0.5) / 16);

const BG: [number, number, number, number] = [8, 8, 10, 184];
const SEA: [number, number, number, number] = [30, 78, 118, 205];
const WHITE: [number, number, number, number] = [255, 255, 255, 255];
/** Buildings of a works: solid ones, and those the road runs through. */
const HOUSE: [number, number, number, number] = [84, 86, 94, 215];
const HALL: [number, number, number, number] = [44, 46, 54, 205];

type Layer = { canvas: HTMLCanvasElement; g: CanvasRenderingContext2D };

function layer(): Layer {
  const canvas = document.createElement('canvas');
  return { canvas, g: canvas.getContext('2d', { willReadFrequently: true })! };
}

export class Minimap {
  private readonly ctx: CanvasRenderingContext2D;
  // Sea, road (fade encoded in its colour) and markers/car, composited by hand.
  private readonly sea = layer();
  private readonly road = layer();
  private readonly top = layer();
  private readonly out = layer();
  private img?: ImageData;

  /** On-screen size, kept up to date by the browser: asking for it every frame
   *  would make it lay the page out in the middle of the HUD update. */
  private cssW = 0;
  private cssH = 0;

  constructor(private readonly canvas: HTMLCanvasElement) {
    this.ctx = canvas.getContext('2d')!;
    new ResizeObserver(() => {
      this.cssW = canvas.clientWidth;
      this.cssH = canvas.clientHeight;
    }).observe(canvas);
  }

  draw(track: Track, car: Vehicle, progress: number): void {
    const c = this.canvas;
    // Match the backing store to the on-screen size (CSS differs on phones).
    const w = this.cssW || c.clientWidth;
    const h = this.cssH || c.clientHeight;
    if (!w || !h) return;
    const dpr = Math.min(2, devicePixelRatio || 1);
    const W = Math.round(w * dpr);
    const H = Math.round(h * dpr);
    if (c.width !== W || c.height !== H) {
      c.width = W;
      c.height = H;
    }
    // Whole device pixels per map pixel, so every map pixel is the same size.
    const P = Math.max(2, Math.round(Math.min(W, H) / GRID));
    const N = Math.floor(Math.min(W, H) / P);
    for (const l of [this.sea, this.road, this.top, this.out]) {
      if (l.canvas.width !== N) l.canvas.width = l.canvas.height = N;
      l.g.setTransform(1, 0, 0, 1, 0, 0);
      l.g.clearRect(0, 0, N, N);
    }
    if (!this.img || this.img.width !== N) this.img = this.out.g.createImageData(N, N);

    const r = N / 2;
    const cx = N / 2;
    const cy = N * 0.66;
    const scale = cy / (AHEAD * 0.8);
    const fl = Math.hypot(car.forward.x, car.forward.z) || 1;
    const fx = car.forward.x / fl;
    const fz = car.forward.z / fl;
    const px = (x: number, z: number) => cx + ((x - car.p.x) * -fz + (z - car.p.z) * fx) * scale;
    const py = (x: number, z: number) => cy - ((x - car.p.x) * fx + (z - car.p.z) * fz) * scale;

    const a = Math.max(0, progress - BEHIND);
    const b = Math.min(track.length - 1, progress + AHEAD);

    const coast = track.coast;
    // Only read back when there is water on the map (a readback is a fresh array each frame).
    let wet = false;
    if (coast) {
      wet = true;
      // The sea, out from the shoreline to well past the edge of the map.
      const g = this.sea.g;
      g.beginPath();
      for (let z = car.p.z - 360; z <= car.p.z + 360; z += 18) g.lineTo(px(coast.shoreX(z), z), py(coast.shoreX(z), z));
      for (let z = car.p.z + 360; z >= car.p.z - 360; z -= 90) g.lineTo(px(coast.shoreX(z) + coast.side * 900, z), py(coast.shoreX(z) + coast.side * 900, z));
      g.closePath();
      g.fillStyle = '#fff';
      g.fill();
      // A harbor works has made its own shore: land up to the quay, water before it.
      const patch = (q: SiteRect, u0: number, u1: number, hd: number) => {
        const [c, n] = [Math.cos(q.rot), Math.sin(q.rot)];
        g.beginPath();
        for (const [u, v] of [[u0, -hd], [u1, -hd], [u1, hd], [u0, hd]]) g.lineTo(px(q.x + u * c + v * n, q.z - u * n + v * c), py(q.x + u * c + v * n, q.z - u * n + v * c));
        g.closePath();
        g.fill();
      };
      for (const s of track.sites ?? []) {
        if (!s.harbor || progress < s.a - AHEAD || progress > s.b + AHEAD) continue;
        const { quay, side, wets } = s.harbor;
        g.globalCompositeOperation = 'destination-out';
        patch(quay, 0, -side * 260, quay.hd + 30);
        g.globalCompositeOperation = 'source-over';
        for (const w of wets) patch(w, -w.hw, w.hw, w.hd);
        patch(quay, side * 20, side * 400, quay.hd - 10);
        // (And its piers out there.)
        g.globalCompositeOperation = 'destination-out';
        for (const p of s.parts.pads) if (((p.x - quay.x) * Math.cos(quay.rot) - (p.z - quay.z) * Math.sin(quay.rot)) * side > 4) patch(p, -p.hw, p.hw, p.hd);
        g.globalCompositeOperation = 'source-over';
      }
    }

    // Rivers, drawn as water too (their width to scale, never thinner than a line).
    if (track.rivers?.length && track.biome.water) {
      const g = this.sea.g;
      g.strokeStyle = '#fff';
      g.lineCap = 'round';
      g.lineJoin = 'round';
      for (const rv of track.rivers) {
        if (rv.dry) continue;
        // Segment by segment: rivers widen downstream.
        for (let k = 0; k + 3 < rv.pts.length; k += 3) {
          const p = rv.pts[k];
          const q = rv.pts[k + 3];
          if (Math.abs(p.x - car.p.x) > 420 || Math.abs(p.z - car.p.z) > 420) continue;
          wet = true;
          g.lineWidth = Math.max(1.5, p.w * 2 * scale);
          g.beginPath();
          g.moveTo(px(p.x, p.z), py(p.x, p.z));
          g.lineTo(px(q.x, q.z), py(q.x, q.z));
          g.stroke();
        }
      }
    }

    // Fade along the road at both ends, and towards the rim of the disc.
    const alphaAt = (i: number) => {
      const along = Math.min((i - (progress - BEHIND)) / (BEHIND * 0.9), (progress + AHEAD - i) / (AHEAD * 0.4));
      const d = Math.hypot(px(track.xs[i], track.zs[i]) - r, py(track.xs[i], track.zs[i]) - r) / r;
      return Math.max(0, Math.min(1, along, (0.92 - d) / 0.3));
    };

    // The road, drawn opaque with its fade in the red channel.
    {
      const g = this.road.g;
      g.lineWidth = 1.5;
      g.lineCap = 'round';
      g.lineJoin = 'round';
      // The buildings of a works, in the green channel.
      const site = track.sites?.find((s) => progress > s.a - AHEAD && progress < s.b + BEHIND);
      for (const h of site?.buildings ?? []) {
        if ((h.x - car.p.x) ** 2 + (h.z - car.p.z) ** 2 > 260 ** 2) continue;
        const [c, n] = [Math.cos(h.rot), Math.sin(h.rot)];
        g.fillStyle = h.lane ? 'rgb(0,120,0)' : 'rgb(0,255,0)';
        g.beginPath();
        for (const [u, v] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
          const [a1, b1] = [(u * h.w) / 2, (v * h.d) / 2];
          g.lineTo(px(h.x + a1 * c + b1 * n, h.z - a1 * n + b1 * c), py(h.x + a1 * c + b1 * n, h.z - a1 * n + b1 * c));
        }
        g.closePath();
        g.fill();
      }
      const STEP = 3;
      // (From the far end, so that the nearer stretch lies on top; what is on another floor than the car only faintly.)
      for (let i = b - ((b - a) % STEP || STEP); i >= a; i -= STEP) {
        const j = Math.min(b, i + STEP);
        const f = alphaAt(Math.round((i + j) / 2)) * (site && Math.abs(track.ys[i] - car.p.y) > 3 ? 0.4 : 1);
        if (f <= 0.02) continue;
        g.strokeStyle = `rgb(${Math.round(f * 255)},0,0)`;
        g.beginPath();
        g.moveTo(px(track.xs[i], track.zs[i]), py(track.xs[i], track.zs[i]));
        g.lineTo(px(track.xs[j], track.zs[j]), py(track.xs[j], track.zs[j]));
        g.stroke();
      }
    }

    // Checkpoints, fords, tunnels and the finish: small blocks on the road.
    const g = this.top.g;
    const dot = (i: number, colour: string) => {
      if (i < a || i > b || alphaAt(i) < 0.5) return;
      const x = Math.round(px(track.xs[i], track.zs[i]));
      const y = Math.round(py(track.xs[i], track.zs[i]));
      g.fillStyle = colour;
      g.fillRect(x - 1, y - 1, 2, 2);
    };
    for (const f of track.fords ?? []) dot(f.i, '#4ac8ff');
    for (const t of track.tunnels ?? []) {
      dot(t.a, '#9a9aaa');
      dot(t.b, '#9a9aaa');
    }
    for (const i of track.checkpoints) dot(i, '#e8e8e8');
    dot(track.finishIndex, '#ff5a4a');

    // The car: a blue arrow pointing up.
    const s = N / 48;
    const ax = Math.round(cx);
    const ay = Math.round(cy);
    g.beginPath();
    g.moveTo(ax, ay - 4 * s);
    g.lineTo(ax + 3.5 * s, ay + 3.5 * s);
    g.lineTo(ax, ay + 1.5 * s);
    g.lineTo(ax - 3.5 * s, ay + 3.5 * s);
    g.closePath();
    g.fillStyle = '#3d9bff';
    g.fill();

    // Composite: hard-edged disc, thresholded shapes, dithered road fade.
    // (Written straight into the output: no per-pixel arrays, as this runs every frame.)
    const sea = wet ? this.sea.g.getImageData(0, 0, N, N).data : null;
    const road = this.road.g.getImageData(0, 0, N, N).data;
    const top = this.top.g.getImageData(0, 0, N, N).data;
    const o = this.img.data;
    const put = (k: number, c: ArrayLike<number>) => {
      o[k] = c[0];
      o[k + 1] = c[1];
      o[k + 2] = c[2];
      o[k + 3] = c[3];
    };
    for (let y = 0; y < N; y++) {
      for (let x = 0; x < N; x++) {
        const k = (y * N + x) * 4;
        const dx = x + 0.5 - r;
        const dy = y + 0.5 - r;
        if (dx * dx + dy * dy > r * r) {
          o[k + 3] = 0;
          continue;
        }
        if (top[k + 3] > 110) {
          o[k] = top[k];
          o[k + 1] = top[k + 1];
          o[k + 2] = top[k + 2];
          o[k + 3] = 255;
        } else if (road[k + 3] > 90 && road[k] / 255 > BAYER[(x & 3) + (y & 3) * 4]) put(k, WHITE);
        else if (road[k + 3] > 200 && road[k] < 40 && road[k + 1] > 60) put(k, road[k + 1] > 180 ? HOUSE : HALL);
        else if (sea && sea[k + 3] > 127) put(k, SEA);
        else put(k, BG);
      }
    }
    this.out.g.putImageData(this.img, 0, 0);

    const m = this.ctx;
    m.setTransform(1, 0, 0, 1, 0, 0);
    m.clearRect(0, 0, W, H);
    m.imageSmoothingEnabled = false;
    m.drawImage(this.out.canvas, Math.floor((W - N * P) / 2), Math.floor((H - N * P) / 2), N * P, N * P);
  }
}

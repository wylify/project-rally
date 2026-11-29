// Heading-up minimap: the car sits low, the road ahead runs upward.

import type { Track } from './stage';
import type { Vehicle } from './vehicle';

const AHEAD = 180; // m of road drawn in front of the car (one sample ≈ 1 m)
const BEHIND = 40;

export class Minimap {
  private readonly ctx: CanvasRenderingContext2D;

  constructor(private readonly canvas: HTMLCanvasElement) {
    this.ctx = canvas.getContext('2d')!;
  }

  draw(track: Track, car: Vehicle, progress: number): void {
    const c = this.canvas;
    // Match the backing store to the on-screen size (CSS differs on phones).
    const w = c.clientWidth;
    const h = c.clientHeight;
    if (!w || !h) return;
    const dpr = Math.min(2, devicePixelRatio || 1);
    if (c.width !== Math.round(w * dpr) || c.height !== Math.round(h * dpr)) {
      c.width = Math.round(w * dpr);
      c.height = Math.round(h * dpr);
    }
    const g = this.ctx;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, w, h);

    const cx = w / 2;
    const cy = h * 0.74; // low, but inside the solid part of the faded edge
    const scale = (cy - 8) / (AHEAD * 0.85);
    const fl = Math.hypot(car.forward.x, car.forward.z) || 1;
    const fx = car.forward.x / fl;
    const fz = car.forward.z / fl;
    const px = (x: number, z: number) => cx + ((x - car.p.x) * -fz + (z - car.p.z) * fx) * scale;
    const py = (x: number, z: number) => cy - ((x - car.p.x) * fx + (z - car.p.z) * fz) * scale;

    const a = Math.max(0, progress - BEHIND);
    const b = Math.min(track.length - 1, progress + AHEAD);
    const road = (width: number, colour: string) => {
      g.beginPath();
      for (let i = a; i <= b; i += 3) g.lineTo(px(track.xs[i], track.zs[i]), py(track.xs[i], track.zs[i]));
      g.lineTo(px(track.xs[b], track.zs[b]), py(track.xs[b], track.zs[b]));
      g.lineWidth = width;
      g.strokeStyle = colour;
      g.stroke();
    };
    g.lineCap = g.lineJoin = 'round';
    const coast = track.coast;
    if (coast) {
      // The sea, out from the shoreline to well past the edge of the map.
      g.beginPath();
      for (let z = car.p.z - 360; z <= car.p.z + 360; z += 18) g.lineTo(px(coast.shoreX(z), z), py(coast.shoreX(z), z));
      for (let z = car.p.z + 360; z >= car.p.z - 360; z -= 90) g.lineTo(px(coast.shoreX(z) + coast.side * 900, z), py(coast.shoreX(z) + coast.side * 900, z));
      g.closePath();
      g.fillStyle = 'rgba(46, 128, 190, 0.75)';
      g.fill();
    }
    road(8, '#000');
    road(4, '#fff');

    // Checkpoints and finish: a bar across the road.
    const bar = (i: number, colour: string) => {
      if (i < a || i > b) return;
      const x = track.xs[i];
      const z = track.zs[i];
      const ox = track.dzs[i] * 9;
      const oz = -track.dxs[i] * 9;
      g.beginPath();
      g.moveTo(px(x + ox, z + oz), py(x + ox, z + oz));
      g.lineTo(px(x - ox, z - oz), py(x - ox, z - oz));
      g.lineWidth = 4;
      g.strokeStyle = colour;
      g.stroke();
    };
    for (const f of track.fords ?? []) bar(f.i, '#4ac8ff');
    for (const t of track.tunnels ?? []) {
      bar(t.a, '#7a7a8a');
      bar(t.b, '#7a7a8a');
    }
    for (const i of track.checkpoints) bar(i, '#8ad');
    bar(track.finishIndex, '#ff5a4a');

    // The car: an arrow pointing up.
    g.beginPath();
    g.moveTo(cx, cy - 8);
    g.lineTo(cx + 6, cy + 6);
    g.lineTo(cx, cy + 3);
    g.lineTo(cx - 6, cy + 6);
    g.closePath();
    g.lineWidth = 3;
    g.strokeStyle = '#000';
    g.stroke();
    g.fillStyle = '#ffd23a';
    g.fill();
  }
}

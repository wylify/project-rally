// The look at a stage before starting it: its line on a map (with the sea,
// surface changes and set pieces) and its height profile underneath.

import type { Stage } from './stage';

const ROAD = { tarmac: '#c8ccd6', gravel: '#d9a860', sand: '#f2de9a', concrete: '#c2beb2', cobbles: '#a89a90', snow: '#ffffff', hardpack: '#d9a860' };
const SEA = '#1f5f8a';

/** What the map needs of a stage, or of a whole trail built for it. */
export type Mapped = Pick<Stage, 'arches' | 'biome' | 'coast' | 'finishIndex' | 'fords' | 'length' | 'startIndex' | 'tunnels' | 'xs' | 'ys' | 'zs'>
  & Partial<Pick<Stage, 'paving' | 'roadKindAt' | 'town'>>;

export function drawPreview(canvas: HTMLCanvasElement, st: Mapped): void {
  const w = canvas.clientWidth || 360;
  const h = canvas.clientHeight || 190;
  const dpr = Math.min(2, devicePixelRatio || 1);
  canvas.width = Math.round(w * dpr);
  canvas.height = Math.round(h * dpr);
  const g = canvas.getContext('2d')!;
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
  g.clearRect(0, 0, w, h);
  const mapH = Math.round(h * 0.68);
  const a = st.startIndex;
  const b = st.finishIndex;

  // Turn the map so that the start is on the left and the finish to the right.
  const turn = -Math.atan2(st.zs[b] - st.zs[a], st.xs[b] - st.xs[a]);
  const c = Math.cos(turn);
  const s = Math.sin(turn);
  // y grows downward on screen, which mirrors the world: flip it back.
  const flat = (x: number, z: number): [number, number] => [x * c - z * s, x * s + z * c];
  let x0 = Infinity;
  let x1 = -Infinity;
  let y0 = Infinity;
  let y1 = -Infinity;
  for (let i = a; i <= b; i += 5) {
    const [x, y] = flat(st.xs[i], st.zs[i]);
    x0 = Math.min(x0, x);
    x1 = Math.max(x1, x);
    y0 = Math.min(y0, y);
    y1 = Math.max(y1, y);
  }
  const pad = 14;
  const scale = Math.min((w - pad * 2) / (x1 - x0 || 1), (mapH - pad * 2) / (y1 - y0 || 1));
  const ox = w / 2 - ((x0 + x1) / 2) * scale;
  const oy = mapH / 2 + ((y0 + y1) / 2) * scale;
  const at = (x: number, z: number): [number, number] => {
    const [u, v] = flat(x, z);
    return [ox + u * scale, oy - v * scale];
  };

  g.save();
  g.beginPath();
  g.rect(0, 0, w, mapH);
  g.clip();
  g.fillStyle = 'rgba(70, 100, 60, 0.35)';
  g.fillRect(0, 0, w, mapH);
  const coast = st.coast;
  if (coast) {
    let lo = Infinity;
    let hi = -Infinity;
    for (let i = 0; i < st.length; i += 10) {
      lo = Math.min(lo, st.zs[i]);
      hi = Math.max(hi, st.zs[i]);
    }
    g.beginPath();
    for (let z = lo - 900; z <= hi + 900; z += 20) g.lineTo(...at(coast.shoreX(z), z));
    for (let z = hi + 900; z >= lo - 900; z -= 300) g.lineTo(...at(coast.shoreX(z) + coast.side * 3000, z));
    g.closePath();
    g.fillStyle = SEA;
    g.fill();
  }
  g.lineCap = g.lineJoin = 'round';
  const line = (from: number, to: number, width: number, colour: string) => {
    g.beginPath();
    for (let i = from; i < to; i += 4) g.lineTo(...at(st.xs[i], st.zs[i]));
    g.lineTo(...at(st.xs[to], st.zs[to]));
    g.lineWidth = width;
    g.strokeStyle = colour;
    g.stroke();
  };
  line(a, b, 5, '#000');
  // Coloured by surface.
  const marks = [a, ...(st.paving ?? []).map((p) => p.from).filter((i) => i > a && i < b), b];
  const own = st.biome.roadKind;
  for (let k = 0; k < marks.length - 1; k++) line(marks[k], marks[k + 1], 2.6, ROAD[st.roadKindAt?.(marks[k]) ?? own]);
  for (const t of st.tunnels) line(t.a, t.b, 3.4, '#3a3a46');
  const dot = (i: number, r: number, colour: string) => {
    g.beginPath();
    g.arc(...at(st.xs[i], st.zs[i]), r, 0, Math.PI * 2);
    g.fillStyle = colour;
    g.fill();
    g.lineWidth = 1.5;
    g.strokeStyle = '#000';
    g.stroke();
  };
  for (const f of st.fords) dot(f.i, 3.2, '#4ac8ff');
  for (const i of st.arches) dot(i, 2.6, '#b89878');
  if (st.town) line(st.town[0], st.town[1], 3.4, '#ff9a4a');
  dot(a, 4.5, '#5cff7a');
  dot(b, 4.5, '#ff5a4a');
  g.restore();

  // Height profile.
  let lo = Infinity;
  let hi = -Infinity;
  for (let i = a; i <= b; i += 4) {
    lo = Math.min(lo, st.ys[i]);
    hi = Math.max(hi, st.ys[i]);
  }
  const span = Math.max(40, hi - lo); // a flat stage looks flat
  const top = mapH + 6;
  const bottom = h - 2;
  const px = (i: number) => pad + ((i - a) / (b - a)) * (w - pad * 2);
  const py = (y: number) => bottom - ((y - lo) / span) * (bottom - top - 12);
  g.beginPath();
  g.moveTo(px(a), bottom);
  for (let i = a; i <= b; i += 4) g.lineTo(px(i), py(st.ys[i]));
  g.lineTo(px(b), bottom);
  g.closePath();
  g.fillStyle = 'rgba(255, 210, 58, 0.3)';
  g.fill();
  g.beginPath();
  for (let i = a; i <= b; i += 4) g.lineTo(px(i), py(st.ys[i]));
  g.lineWidth = 1.6;
  g.strokeStyle = '#ffd23a';
  g.stroke();
  for (const f of st.fords) {
    g.fillStyle = '#4ac8ff';
    g.fillRect(px(f.i) - 1.5, py(st.ys[f.i]) - 4, 3, 6);
  }
  let climbed = 0;
  for (let i = a + 10; i <= b; i += 10) climbed += Math.max(0, st.ys[i] - st.ys[i - 10]);
  g.font = '700 10px ui-monospace, Menlo, monospace';
  g.fillStyle = '#fff';
  g.textAlign = 'left';
  g.fillText(`▲ ${Math.round(climbed)} M CLIMBING · ${Math.round(hi - lo)} M HIGH TO LOW`, pad, top + 8);
}

// The end of a Japanese side street that does not just stop (package V2): it bends away between the houses
// or narrows into a lane that curves out of sight. Laid on from the end of the straight part, as a turn of
// radius R through `ang` and a straight piece after it. Pure numbers, in the frame of the street: `a` metres on
// past the end of its straight part, `b` to its right.

/** Pavement and half width go over from one value to the other in this many metres. */
const NARROW = 6;

export interface Tail {
  /** +1: it turns right. */
  turn: 1 | -1;
  R: number;
  ang: number;
  /** Its length along its middle. */
  len: number;
  half: [number, number];
  walk: [number, number];
  /** Its level at each metre. */
  lv: number[];
}

const share = (w: number) => {
  const k = Math.max(0, Math.min(1, w / NARROW));
  return k * k * (3 - 2 * k);
};
export const tailHalf = (t: Tail, w: number): number => t.half[0] + (t.half[1] - t.half[0]) * share(w);
export const tailWalk = (t: Tail, w: number): number => t.walk[0] + (t.walk[1] - t.walk[0]) * share(w);
export function tailLevel(t: Tail, w: number): number {
  const k = Math.max(0, Math.min(t.lv.length - 1, w));
  const i = Math.max(0, Math.min(t.lv.length - 2, Math.floor(k)));
  return t.lv.length > 1 ? t.lv[i] + (t.lv[i + 1] - t.lv[i]) * (k - i) : t.lv[0];
}

/** The point `w` m along it and `o` to its right, with its heading there. */
export function tailPoint(t: Pick<Tail, 'turn' | 'R' | 'ang'>, w: number, o: number): { a: number; b: number; da: number; db: number } {
  const g = t.turn;
  const f = Math.min(t.ang, w / t.R);
  const on = Math.max(0, w - t.R * t.ang);
  const [da, db] = [Math.cos(f), g * Math.sin(f)];
  return { a: t.R * Math.sin(f) + da * on - db * o, b: g * t.R * (1 - Math.cos(f)) + db * on + da * o, da, db };
}

/** Where (a, b) lies on it: `w` along, `o` to its right; null: not beside it. */
export function tailAt(t: Tail, a: number, b: number): { w: number; o: number } | null {
  const g = t.turn;
  const e = tailPoint(t, t.R * t.ang, 0);
  const on = (a - e.a) * e.da + (b - e.b) * e.db;
  if (on >= 0) return { w: t.R * t.ang + on, o: -(a - e.a) * e.db + (b - e.b) * e.da };
  if (a < 0) return null;
  const f = Math.atan2(a, t.R - g * b);
  if (f < 0 || f > t.ang) return null;
  return { w: f * t.R, o: (t.R - Math.hypot(a, t.R - g * b)) * g };
}

/** How far (a, b) lies outside its pavements (below 0: on it), and how far along. */
export function besideTail(t: Tail, a: number, b: number): { out: number; w: number } {
  const p = tailAt(t, a, b);
  if (!p) return { out: Infinity, w: 0 };
  return { out: Math.max(Math.abs(p.o) - tailHalf(t, p.w) - tailWalk(t, p.w), p.w - t.len), w: p.w };
}

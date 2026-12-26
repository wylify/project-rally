// Lamps, signs and fires the car drives past, noted by whoever builds them while they are lit, so that their light can fall
// on it and slide over it (carLook.ts). Places and numbers only: nothing here is drawn, and nothing in the world reads it.

export interface PassLamp {
  x: number;
  y: number;
  z: number;
  /** Its light in red, green and blue: over the squared distance (m) plus `soft`. */
  c: readonly [number, number, number];
  soft: number;
}

const CELL = 24;
const cells = new Map<number, Map<number, PassLamp>>();
const keyOf = (x: number, z: number): number => (Math.floor(x / CELL) + 8192) * 16384 + Math.floor(z / CELL) + 8192;

/** A lamp of a colour, giving `k` at a metre or two under it. Told twice of the same one it keeps the first. */
export function passLamp(x: number, y: number, z: number, hex: number, k: number, soft = 8): void {
  const id = keyOf(x, z);
  let l = cells.get(id);
  if (!l) cells.set(id, (l = new Map()));
  const own = (Math.floor(x * 2) & 1023) * 1048576 + (Math.floor(z * 2) & 1023) * 1024 + (Math.floor(y) & 1023);
  if (l.has(own)) return;
  const s = (k * soft) / 255;
  l.set(own, { x, y, z, soft, c: [((hex >> 16) & 255) * s, ((hex >> 8) & 255) * s, (hex & 255) * s] });
}

/** Another road: none of its lamps are known yet. */
export function forgetLamps(): void {
  cells.clear();
}

/** Lamps that move (trams): whoever moves them keeps them here, places up to date. */
export const movingLamps: PassLamp[] = [];

/** Those within some 24 to 48 m of (x, z), into `out`. */
export function lampsNear(x: number, z: number, out: PassLamp[]): PassLamp[] {
  out.length = 0;
  for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (const l of cells.get(keyOf(x + i * CELL, z + j * CELL))?.values() ?? []) out.push(l);
  for (const l of movingLamps) if (Math.abs(l.x - x) + Math.abs(l.z - z) < 48) out.push(l);
  return out;
}

/** Endless roads: lets go of those far behind. */
export function dropLamps(x: number, z: number, beyond: number): void {
  for (const [k, l] of cells) {
    const q = l.values().next().value;
    if (!q || Math.hypot(q.x - x, q.z - z) > beyond) cells.delete(k);
  }
}

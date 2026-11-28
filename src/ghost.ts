// Ghost recording/playback, stored per stage in localStorage.

import * as THREE from 'three';

const HZ = 20;
const STRIDE = 7; // px py pz qx qy qz qw

export interface BestRun {
  time: number;
  splits: number[];
  frames: number[];
}

export class GhostRecorder {
  frames: number[] = [];
  private acc = 0;

  reset(): void {
    this.frames = [];
    this.acc = 0;
  }

  record(dt: number, p: THREE.Vector3, q: THREE.Quaternion): void {
    this.acc += dt;
    while (this.acc >= 1 / HZ || this.frames.length === 0) {
      this.acc = Math.max(0, this.acc - 1 / HZ);
      this.frames.push(+p.x.toFixed(2), +p.y.toFixed(2), +p.z.toFixed(2), +q.x.toFixed(4), +q.y.toFixed(4), +q.z.toFixed(4), +q.w.toFixed(4));
    }
  }
}

export function sampleGhost(frames: number[], t: number, p: THREE.Vector3, q: THREE.Quaternion): boolean {
  const n = frames.length / STRIDE;
  if (n < 2) return false;
  const f = t * HZ;
  const i = Math.floor(f);
  if (i >= n - 1) return false;
  const a = Math.max(0, i) * STRIDE;
  const b = a + STRIDE;
  const k = f - i;
  p.set(
    frames[a] + (frames[b] - frames[a]) * k,
    frames[a + 1] + (frames[b + 1] - frames[a + 1]) * k,
    frames[a + 2] + (frames[b + 2] - frames[a + 2]) * k,
  );
  const qa = new THREE.Quaternion(frames[a + 3], frames[a + 4], frames[a + 5], frames[a + 6]);
  const qb = new THREE.Quaternion(frames[b + 3], frames[b + 4], frames[b + 5], frames[b + 6]);
  q.slerpQuaternions(qa, qb, k);
  return true;
}

const key = (id: string) => `retro-rally:best:${id}`;

export function loadBest(id: string): BestRun | null {
  try {
    const s = localStorage.getItem(key(id));
    return s ? (JSON.parse(s) as BestRun) : null;
  } catch {
    return null;
  }
}

export function saveBest(id: string, run: BestRun): void {
  try {
    localStorage.setItem(key(id), JSON.stringify(run));
  } catch {
    /* storage full or disabled: ignore */
  }
}

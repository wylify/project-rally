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

const qa = new THREE.Quaternion();
const qb = new THREE.Quaternion();

export function sampleGhost(frames: number[], t: number, p: THREE.Vector3, q: THREE.Quaternion): boolean {
  const n = frames.length / STRIDE;
  if (n < 2) return false;
  const f = t * HZ;
  const i = Math.floor(f);
  if (i >= n - 1) return false;
  const i1 = Math.max(0, i);
  const a = i1 * STRIDE;
  const b = a + STRIDE;
  const a0 = Math.max(0, i1 - 1) * STRIDE;
  const b1 = Math.min(n - 1, i1 + 2) * STRIDE;
  const k = f - i;
  // Catmull-Rom through the 20 Hz samples: a smooth path with no kinks every 50 ms.
  const cr = (o: number) => {
    const p0 = frames[a0 + o];
    const p1 = frames[a + o];
    const p2 = frames[b + o];
    const p3 = frames[b1 + o];
    return 0.5 * (2 * p1 + (-p0 + p2) * k + (2 * p0 - 5 * p1 + 4 * p2 - p3) * k * k + (-p0 + 3 * p1 - 3 * p2 + p3) * k * k * k);
  };
  p.set(cr(0), cr(1), cr(2));
  qa.set(frames[a + 3], frames[a + 4], frames[a + 5], frames[a + 6]);
  qb.set(frames[b + 3], frames[b + 4], frames[b + 5], frames[b + 6]);
  q.slerpQuaternions(qa, qb, k);
  return true;
}

const key = (id: string) => `project-rally:best:${id}`;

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

/** Forgets one record: its best time, splits and ghost. */
export function deleteBest(id: string): void {
  try {
    localStorage.removeItem(key(id));
  } catch {
    /* storage disabled: ignore */
  }
}

function removeKeys(match: (k: string) => boolean): void {
  try {
    for (const k of Object.keys(localStorage).filter(match)) localStorage.removeItem(k);
  } catch {
    /* storage disabled: ignore */
  }
}

/** Championship records are kept among the others, as "champ:<id>". */
const isChampBest = (k: string) => k.startsWith(key('champ:'));

/** Forgets every stage and endless record with its ghost. */
export function deleteStageTimes(): void {
  removeKeys((k) => k.startsWith(key('')) && !isChampBest(k));
}

/** Forgets every championship: progress, round times and records. */
export function deleteChampionships(): void {
  removeKeys((k) => k.startsWith('project-rally:champ:') || isChampBest(k));
}

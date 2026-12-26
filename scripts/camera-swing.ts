// How far the camera stands aside of its place straight behind the car on the
// works, and whether it had to: a car weaves gently along the way through every
// site, as a player would. Printed for halls, below ground and the open yards:
// how many degrees the camera stands off, and the share of frames where it is over
// 4 degrees off although its own place was free and had a clear view of the car.
//   deno run -A --unstable-sloppy-imports scripts/camera-swing.ts [stage=docks-ferry] [mode=chase] [show=5]

import * as THREE from 'three';
import { ChaseCamera, type CamMode } from '../src/camera.ts';
import { applySeason } from '../src/seasons.ts';
import { Stage, type Obstacle } from '../src/stage.ts';
import { TRACKS, TRIAL_TRACKS, biomeById, specFromSeed, withLevels } from '../src/tracks.ts';

const text = (k: string, d: string) => Deno.args.find((a) => a.startsWith(k + '='))?.split('=')[1] ?? d;
const DT = 1 / 60;
const only = text('stage', '');
const list = only ? [only] : ['ironworks-quarry', 'docks-ferry', 'ironworks#1000', 'ironworks#32676', 'docks#1000', 'docks#72271'];
const all = new Map<string, { off: number[]; idle: number; at: string[] }>();

for (const id of list) {
  const m = id.match(/^(\w+)#(\d+)$/);
  const t = withLevels(m ? specFromSeed(Number(m[2]), { biome: m[1] }) : [...TRACKS, ...TRIAL_TRACKS].find((q) => q.id === id)!);
  const st = new Stage(applySeason(biomeById(t.biome), t.season), t);
  const obs: Obstacle[] = [];
  const solid = (x: number, y: number, z: number, pad: number): boolean => {
    obs.length = 0;
    for (const o of st.obstaclesNear(x, z, obs)) {
      if (o.soft || o.knock || (o.y0 ?? -1e9) > y || (o.y1 ?? -1e9) < y) continue;
      if (o.box) {
        const [dx, dz] = [x - o.box.cx, z - o.box.cz];
        if (Math.abs(dx * o.box.ux + dz * o.box.uz) < o.box.hw + pad && Math.abs(dx * -o.box.uz + dz * o.box.ux) < o.box.hd + pad) return true;
      } else if (Math.hypot(o.x - x, o.z - z) < o.r + pad) return true;
    }
    return false;
  };
  for (const site of st.sites) {
    const chase = new ChaseCamera(16 / 9);
    chase.mode = text('mode', 'chase') as CamMode;
    const p = new THREE.Vector3(), q = new THREE.Quaternion(), mat = new THREE.Matrix4();
    const f = new THREE.Vector3(), up = new THREE.Vector3(), right = new THREE.Vector3(), was = new THREE.Vector3();
    const car = { p, q, v: new THREE.Vector3(), speed: 0, forwardSpeed: 0, drifting: false, forward: f, up, right, impact: 0 };
    const avg = (a: ArrayLike<number>, i: number, w: number) => { let s = 0; for (let d = -w; d <= w; d++) s += a[i + d]; return s / (2 * w + 1); };
    const mix = (a: ArrayLike<number>, s: number, w: number) => { const i = Math.floor(s); return avg(a, i, w) + (avg(a, i + 1, w) - avg(a, i, w)) * (s - i); };
    const spot = (s: number, out: THREE.Vector3) => {
      const [hx, hz] = [mix(st.dxs, s, 3), mix(st.dzs, s, 3)];
      const l = Math.hypot(hx, hz) || 1;
      const o = Math.sin(s / 11) * Math.min(1.6, Math.max(0, st.halfAt(Math.floor(s)) - 1.4));
      return out.set(mix(st.xs, s, 2) - (hz / l) * o, mix(st.ys, s, 2) + 0.55, mix(st.zs, s, 2) + (hx / l) * o);
    };
    let v = 12;
    for (let s = Math.max(12, site.a - 20); s < Math.min(st.length - 14, site.b + 10); ) {
      let bend = 0;
      for (let d = 0; d < 26; d += 4) { const i = Math.min(st.length - 9, Math.floor(s) + d); bend = Math.max(bend, Math.abs(st.dxs[i] * st.dzs[i + 6] - st.dzs[i] * st.dxs[i + 6]) / 6); }
      v += Math.max(-9 * DT, Math.min(5 * DT, Math.min(27, Math.sqrt(7 / Math.max(bend, 1e-3))) - v));
      spot(s, was);
      s += v * DT;
      spot(s, p);
      f.subVectors(p, was).normalize();
      right.set(f.z, 0, -f.x).normalize();
      up.crossVectors(f, right).normalize();
      q.setFromRotationMatrix(mat.makeBasis(right, up, f));
      car.v.subVectors(p, was).divideScalar(DT);
      car.speed = car.forwardSpeed = v;
      (st as unknown as { level: number }).level = p.y;
      chase.update(DT, car as never, st as never, 0);
      const i = Math.floor(s);
      if (i < site.a + 5 || i > site.b - 5) continue;
      const c = chase.camera.position;
      const yaw = (chase as unknown as { yaw: number }).yaw;
      const D = Math.hypot(c.x - p.x, c.z - p.z);
      const e = Math.atan2(p.x - c.x, p.z - c.z) - yaw;
      const off = Math.abs((Math.atan2(Math.sin(e), Math.cos(e)) * 180) / Math.PI);
      const key = st.ys[i] - site.y < -20 ? 'pit' : site.parts.up[i - site.a] < -0.4 ? 'below ground' : site.halls.some((h) => i >= h.a && i <= h.b) ? 'hall' : 'yard';
      const g = all.get(key) ?? all.set(key, { off: [], idle: 0, at: [] }).get(key)!;
      g.off.push(off);
      if (off < 4) continue;
      let free = true;
      for (let u = 0.15; u <= 1.001 && free; u += 0.085) {
        const [x, z] = [p.x - Math.sin(yaw) * D * u, p.z - Math.cos(yaw) * D * u];
        const y = p.y + 0.5 + (c.y - p.y - 0.5) * u;
        free = !solid(x, y, z, 0.6 * u) && y > st.heightAt(x, z) + 0.3;
      }
      if (!free) continue;
      g.idle++;
      if (g.at.length < Number(text('show', '4')) && !g.at.some((w) => Math.abs(Number(w.split('@')[1].split(' ')[0]) - i) < 40)) g.at.push(`${id}@${i} ${off.toFixed(0)}°`);
    }
  }
}
for (const [k, g] of all) {
  g.off.sort((a, b) => a - b);
  const at = (u: number) => g.off[Math.floor(u * (g.off.length - 1))].toFixed(1).padStart(5);
  console.log(`${k.padEnd(13)} ${String(g.off.length).padStart(6)} frames  aside ${at(0.5)}° half the time, ${at(0.9)}° at 90 %, ${at(1)}° at most   needlessly ${((g.idle * 100) / g.off.length).toFixed(1).padStart(5)} %  ${g.at.join(', ')}`);
}

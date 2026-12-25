// The camera with the car hard against either side of every covered or walled
// stretch of the works (tunnels, sunken lanes, basements, halls, decks): driving
// along the wall, nose turned to it and away from it, sliding, and reversing.
// Printed per kind of stretch and manner: how often the camera is in or behind
// something, how far the view turns off the way, how much of it is free, how near
// it comes to the car, and its hardest jerks (as camera-bench.ts).
//   deno run -A --unstable-sloppy-imports scripts/camera-sides.ts [mode=chase] [stage=ironworks-quarry] [show=3]

import * as THREE from 'three';
import { ChaseCamera, type CamMode } from '../src/camera.ts';
import { applySeason } from '../src/seasons.ts';
import { Stage, type Obstacle } from '../src/stage.ts';
import { TRACKS, TRIAL_TRACKS, biomeById, specFromSeed, withLevels } from '../src/tracks.ts';

const text = (k: string, d: string) => Deno.args.find((a) => a.startsWith(k + '='))?.split('=')[1] ?? d;
const MODE = text('mode', 'chase') as CamMode;
const SHOW = Number(text('show', '2'));
const DT = 1 / 60;
const only = text('stage', '');
const list = only ? [only] : ['ironworks-quarry', 'docks-ferry', 'ironworks#1000', 'ironworks#32676', 'docks#1000', 'docks#16838', 'docks#72271'];

function build(id: string): Stage {
  const m = id.match(/^(\w+)#(\d+)$/);
  const t = withLevels(m ? specFromSeed(Number(m[2]), { biome: m[1] }) : [...TRACKS, ...TRIAL_TRACKS].find((q) => q.id === id)!);
  return new Stage(applySeason(biomeById(t.biome), t.season), t);
}
interface Got { n: number; inside: number; hidden: number; turn: number; far: number; shut: number; near: number; side: number; yaw: number; nod: number; up: number; at: string[]; worst: string }
const all = new Map<string, Got>();

for (const id of list) {
  const st = build(id);
  const obs: Obstacle[] = [];
  /** Is (x, y, z) in something solid (grown by `pad`)? */
  const solid = (x: number, y: number, z: number, pad: number): boolean => {
    for (const o of st.obstaclesNear(x, z, ((obs.length = 0), obs))) {
      if (o.soft || o.knock || (o.y0 ?? -1e9) > y || (o.y1 ?? -1e9) < y) continue;
      if (o.box) {
        const [dx, dz] = [x - o.box.cx, z - o.box.cz];
        if (Math.abs(dx * o.box.ux + dz * o.box.uz) < o.box.hw + pad && Math.abs(dx * -o.box.uz + dz * o.box.ux) < o.box.hd + pad) return true;
      } else if (Math.hypot(o.x - x, o.z - z) < o.r + pad) return true;
    }
    return false;
  };
  const spots: { kind: string; a: number; b: number }[] = [];
  for (const s of st.sites) {
    const run = (kind: string, f: (i: number) => boolean) => {
      for (let i = s.a + 5; i < s.b - 5; i++) {
        if (!f(i)) continue;
        let e = i;
        while (e < s.b - 5 && f(e + 1)) e++;
        if (e - i > 8) spots.push({ kind, a: i, b: e });
        i = e;
      }
    };
    const up = (i: number) => s.parts.up[i - s.a];
    const hall = (i: number) => s.halls.some((h) => i >= h.a && i <= h.b);
    run('below ground', (i) => up(i) < -0.4);
    run('hall', (i) => up(i) >= -0.4 && hall(i));
    run('up on a deck', (i) => up(i) > 1.5 && !hall(i));
    if ((s as unknown as { pit?: unknown }).pit) run('pit', (i) => st.ys[i] < s.y - 4);
  }
  for (const s of spots)
    for (const side of [-1, 1])
      for (const [how, kmh, nose, swing] of [['along', 70, 0, 0], ['nose in', 45, 28, 0], ['nose out', 45, -28, 0], ['sliding', 60, 0, 40], ['reversing', 18, 0, 0]] as [string, number, number, number][]) {
        const key = `${s.kind}|${how}`;
        const g = all.get(key) ?? all.set(key, { n: 0, inside: 0, hidden: 0, turn: 0, far: 0, shut: 0, near: 99, side: 0, yaw: 0, nod: 0, up: 0, at: [], worst: '' }).get(key)!;
        const back = how === 'reversing';
        const chase = new ChaseCamera(16 / 9);
        chase.mode = MODE;
        const v = kmh / 3.6;
        const [from, to] = [Math.max(12, s.a - 24), Math.min(st.length - 12, s.b + 24)];
        const site = st.siteOf(s.a)!;
        // As far over as its flank allows, from a line smoothed over 12 m.
        const room = (i: number) => {
          let m = 99;
          for (let d = -5; d <= 5; d++) {
            const k = Math.max(0, Math.min(site.b - site.a, i + d - site.a));
            m = Math.min(m, side > 0 ? site.right[k] : site.left[k], 5.2);
          }
          return Math.max(0, m - 1.12);
        };
        const off = new Float32Array(st.length);
        for (let i = from - 8; i <= to + 8; i++) off[i] = room(i);
        const smooth = (a: ArrayLike<number>, i: number, k: number, w: number) => { let t = 0; for (let d = -w; d <= w; d++) t += a[i + d] + (a[i + d + 1] - a[i + d]) * k; return t / (2 * w + 1); };
        const p = new THREE.Vector3(), q = new THREE.Quaternion(), m = new THREE.Matrix4();
        const f = new THREE.Vector3(), up = new THREE.Vector3(), right = new THREE.Vector3();
        const car = { p, q, v: new THREE.Vector3(), speed: v, forwardSpeed: back ? -v : v, drifting: false, forward: f, up, right, impact: 0 };
        const rows: { side: number; yaw: number; h: number; pitch: number; s: number }[] = [];
        let turned = NaN;
        const jumps = site.jumps;
        let t = 0;
        for (let d = 0; d < to - from; d += v * DT, t += DT) {
          const at = back ? to - d : from + d;
          const [i, k] = [Math.floor(at), at - Math.floor(at)];
          const [hx, hz] = [smooth(st.dxs, i, k, 3), smooth(st.dzs, i, k, 3)];
          const l = Math.hypot(hx, hz);
          const o = smooth(off, i, k, 6) * side;
          const y = smooth(st.ys, i, k, 2);
          const rise = (smooth(st.ys, i + 1, k, 2) - smooth(st.ys, i - 1, k, 2)) / 2;
          p.set(st.xs[i] + (st.xs[i + 1] - st.xs[i]) * k - (hz / l) * o, y + 0.55, st.zs[i] + (st.zs[i + 1] - st.zs[i]) * k + (hx / l) * o);
          const lean = ((nose * side + swing * Math.sin(t * 2.4)) * Math.PI) / 180;
          // (Turned about: to the right lowers the heading.)
          const h = Math.atan2(hx, hz) - lean;
          f.set(Math.sin(h), rise * Math.cos(lean), Math.cos(h)).normalize();
          right.set(f.z, 0, -f.x).normalize();
          up.crossVectors(f, right).normalize();
          m.makeBasis(right, up, f);
          q.setFromRotationMatrix(m);
          car.v.set(hx / l, rise, hz / l).multiplyScalar(back ? -v : v);
          car.drifting = Math.abs(lean) > 0.25;
          (st as unknown as { level: number }).level = p.y;
          chase.update(DT, car as never, st as never, 0);
          const c = chase.camera.position;
          const e = new THREE.Vector3(0, 0, -1).applyQuaternion(chase.camera.quaternion);
          const w0 = Math.atan2(e.x, e.z) - (Number.isNaN(turned) ? 0 : turned);
          turned = (Number.isNaN(turned) ? 0 : turned) + Math.atan2(Math.sin(w0), Math.cos(w0));
          rows.push({ side: (c.x - p.x) * (hz / l) - (c.z - p.z) * (hx / l), yaw: (turned * 180) / Math.PI, h: c.y - p.y, pitch: (Math.asin(e.y) * 180) / Math.PI, s: at });
          if (at < s.a || at > s.b || jumps.some((j) => at > j - 6 && at < j + 22) || t < 0.5) continue;
          g.n++;
          const why: string[] = [];
          if (text('trace', '') === `${id}@${Math.floor(at)}` && how === 'along') console.log(`${side} ${at.toFixed(1)} aside ${rows[rows.length - 1].side.toFixed(2)} yaw ${rows[rows.length - 1].yaw.toFixed(1)} up ${rows[rows.length - 1].h.toFixed(2)} tuck ${(chase as any).tuckS.x.toFixed(2)} limits ${st.walls!.left[Math.floor(at)].toFixed(1)} ${st.walls!.right[Math.floor(at)].toFixed(1)} car ${(off[i] * side).toFixed(2)}`);
          st.level = p.y;
          const roof = Math.min(st.ceilingAt(c.x, c.z), Infinity);
          if (solid(c.x, c.y, c.z, 0.12) || c.y < st.heightAt(c.x, c.z) + 0.2 || (c.y > roof - 0.05 && c.y < roof + 1.2)) (g.inside++, why.push('in something'));
          let hid = false;
          for (let u = 0.15; u < 0.86 && !hid; u += 0.07) hid = solid(p.x + (c.x - p.x) * u, p.y + 0.5 + (c.y - p.y - 0.5) * u, p.z + (c.z - p.z) * u, 0);
          if (hid) (g.hidden++, why.push('car hidden'));
          const off0 = Math.atan2(e.x, e.z) - Math.atan2(hx, hz);
          const turn = Math.abs((Math.atan2(Math.sin(off0), Math.cos(off0)) * 180) / Math.PI);
          g.turn = Math.max(g.turn, turn);
          if (turn > 32) g.far++;
          // What is free straight ahead of the camera, past the car, at the height of the bonnet.
          const n = Math.hypot(e.x, e.z);
          let free = 5;
          while (free < 18 && !solid(c.x + (e.x / n) * free, p.y + 0.4, c.z + (e.z / n) * free, 0)) free += 1;
          if (free < 14) g.shut++;
          g.near = Math.min(g.near, Math.hypot(c.x - p.x, c.y - p.y, c.z - p.z));
          if (why.length && g.at.length < SHOW) g.at.push(`${id}@${Math.round(at)} side ${side} ${why.join(', ')} (${rows[rows.length - 1].side.toFixed(1)} aside, ${rows[rows.length - 1].h.toFixed(1)} up)`);
        }
        const acc = (z: (r: (typeof rows)[number]) => number, i: number) => Math.abs(z(rows[i + 3]) - 2 * z(rows[i]) + z(rows[i - 3])) / (9 * DT * DT);
        for (let i = 33; i < rows.length - 3; i++) {
          if (rows[i].s < s.a || rows[i].s > s.b || jumps.some((j) => rows[i].s > j - 8 && rows[i].s < j + 25)) continue;
          const js = acc((r) => r.side, i);
          if (js > g.side) (g.side = js), (g.worst = `${id}@${Math.round(rows[i].s)} side ${side}`);
          g.yaw = Math.max(g.yaw, acc((r) => r.yaw, i));
          g.nod = Math.max(g.nod, acc((r) => r.pitch, i));
          g.up = Math.max(g.up, acc((r) => r.h, i));
        }
      }
}
let bad = 0;
for (const [k, g] of [...all].sort((a, b) => a[0].localeCompare(b[0]))) {
  const pc = (n: number) => `${((n * 100) / Math.max(1, g.n)).toFixed(1).padStart(5)} %`;
  bad += g.inside + g.hidden;
  console.log(`${k.replace('|', ', ').padEnd(24)} ${String(g.n).padStart(6)} frames  in something ${pc(g.inside)}  hidden ${pc(g.hidden)}  view off by up to ${g.turn.toFixed(0).padStart(3)}°, over 32° ${pc(g.far)}  wall ahead ${pc(g.shut)}  nearest ${g.near.toFixed(1)} m  jerk side ${g.side.toFixed(0).padStart(4)} up ${g.up.toFixed(0).padStart(3)} yaw ${g.yaw.toFixed(0).padStart(5)} nod ${g.nod.toFixed(0).padStart(4)} worst ${g.worst}${g.at.length ? '\n      ' + g.at.join('\n      ') : ''}`);
}
console.log(`${bad} bad frames`);

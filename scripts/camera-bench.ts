// The camera under and past what hangs over the road, frame by frame: a car
// led along the middle of the road at a steady 40, 80 and 130 km/h passes every
// hall, gate, bridge, tunnel and footbridge of some stages. Printed per kind and
// speed, on the way in and on the way out: the hardest push on the camera up and
// down (m/s²) and along the road (against the car, m/s²), the hardest nod
// (°/s²), the hardest push sideways and turn of the view, how often it turns between rising and sinking, and how close it gets
// to what is above it. `line=wide`: the car near the road's edge and sliding, its
// nose turned in by 14°.
//   deno run -A --unstable-sloppy-imports scripts/camera-bench.ts [mode=chase] [line=wide] [stage=id] [trace=sample kmh=80]

import * as THREE from 'three';
import { ChaseCamera, type CamMode } from '../src/camera.ts';
import { applySeason } from '../src/seasons.ts';
import { Stage } from '../src/stage.ts';
import { TRACKS, TRIAL_TRACKS, biomeById, specFromSeed, withLevels } from '../src/tracks.ts';

const arg = (k: string, d: string) => Deno.args.find((a) => a.startsWith(k + '='))?.split('=')[1] ?? d;
const MODE = arg('mode', 'chase') as CamMode;
const TRACE = Number(arg('trace', '-1'));
const WIDE = arg('line', 'mid') === 'wide';
const DT = 1 / 60;
const NEW: [string, number][] = [['ironworks', 1234], ['ironworks', 8919], ['docks', 1000], ['docks', 48514]];
const READY = ['ironworks-quarry', 'ironworks-power', 'docks-containers', 'docks-ferry', 'touge-shrine', 'touge-snow', 'sakura-lanes', 'touge-kohaku', 'coast-sea', 'alpine-ultra', 'trial-harbor'];
const only = arg('stage', '');

interface Spot { kind: string; a: number; b: number; h: number }
interface Got { up: number; along: number; nod: number; side: number; yaw: number; turns: number; gap: number; n: number; at: string }

function build(id: string): Stage {
  const m = id.match(/^(\w+)#(\d+)$/);
  const t = withLevels(m ? specFromSeed(Number(m[2]), { biome: m[1] }) : [...TRACKS, ...TRIAL_TRACKS].find((q) => q.id === id || q.id.startsWith(id + '~'))!);
  return new Stage(applySeason(biomeById(t.biome), t.season), t);
}

// deno-lint-ignore no-explicit-any
function spotsOf(st: any): Spot[] {
  const out: Spot[] = [];
  for (const s of st.sites) {
    for (const h of s.halls) {
      const up = st.decks?.on(h.a) || st.decks?.on(h.b) ? 'gallery hall' : 'ground hall';
      const h0 = s.roofs.find((r: { a: number; b: number; walled: boolean }) => r.walled && r.a === h.a)?.h ?? 9;
      out.push({ kind: up, a: h.a, b: h.b, h: h0 });
    }
    for (const r of s.roofs) if (!r.walled && !s.halls.some((h: { a: number; b: number }) => r.a >= h.a - 2 && r.b <= h.b + 2)) out.push({ kind: 'under a bridge or board', a: r.a, b: r.b, h: r.h });
    for (const [a, b] of s.decks) out.push({ kind: 'deck and its ramps', a, b, h: Infinity });
  }
  const y = st.yards;
  for (const t of y?.torii ?? []) out.push({ kind: 'torii', a: t.a, b: t.b, h: 9 });
  for (const t of y?.sheds ?? []) out.push({ kind: 'rock shed', a: t.a, b: t.b, h: 9 });
  for (const t of y?.halls ?? []) out.push({ kind: 'old hall', a: t.a, b: t.b, h: 9 });
  for (const f of y?.footbridges ?? []) out.push({ kind: 'footbridge', a: f.i - 2, b: f.i + 2, h: 9 });
  for (const t of st.tunnels ?? []) out.push({ kind: 'tunnel', a: t.a, b: t.b, h: 9 });
  for (const s of (st.city?.kit?.signs ?? []).filter((q: { over: boolean; y0: number; i: number }) => q.over && q.y0 - st.ys[q.i] < 7)) out.push({ kind: 'city sign', a: s.i, b: s.i, h: s.y0 - st.ys[s.i] });
  return out;
}

const all = new Map<string, Got>();
const note = (key: string, g: Omit<Got, 'n'>) => {
  const o = all.get(key);
  if (!o) return void all.set(key, { ...g, n: 1 });
  const hard = (q: Omit<Got, 'n'>) => q.up / 10 + q.nod / 150 + q.yaw / 250;
  if (hard(g) > hard(o)) o.at = g.at;
  o.up = Math.max(o.up, g.up);
  o.along = Math.max(o.along, g.along);
  o.nod = Math.max(o.nod, g.nod);
  o.side = Math.max(o.side, g.side);
  o.yaw = Math.max(o.yaw, g.yaw);
  o.turns = Math.max(o.turns, g.turns);
  o.gap = Math.min(o.gap, g.gap);
  o.n++;
};

for (const id of only ? [only] : [...NEW.map(([b, s]) => `${b}#${s}`), ...READY]) {
  const st = build(id);
  const S = st as unknown as { xs: number[]; ys: number[]; zs: number[]; dxs: number[]; dzs: number[]; length: number; finishIndex: number };
  const spots = spotsOf(st);
  const jumps = st.sites.flatMap((q) => q.jumps);
  for (const kmh of TRACE >= 0 ? [Number(arg('kmh', '80'))] : [40, 80, 130]) {
    const v = kmh / 3.6;
    // Stretches with something on them, joined; the camera settles 90 m before each.
    const runs: [number, number][] = [];
    for (const s of TRACE >= 0 ? [{ a: TRACE, b: TRACE }] : [...spots].sort((p, q) => p.a - q.a)) {
      const [a, b] = [Math.max(12, s.a - 90 - v), Math.min(S.length - 12, s.b + 60 + v * 1.5)];
      if (runs.length && a <= runs[runs.length - 1][1]) runs[runs.length - 1][1] = Math.max(b, runs[runs.length - 1][1]);
      else runs.push([a, b]);
    }
    for (const [from, to] of runs) {
      const chase = new ChaseCamera(16 / 9);
      chase.mode = MODE;
      const p = new THREE.Vector3(), q = new THREE.Quaternion(), m = new THREE.Matrix4();
      const f = new THREE.Vector3(), up = new THREE.Vector3(), right = new THREE.Vector3();
      const car = { p, q, v: new THREE.Vector3(), speed: v, forwardSpeed: v, drifting: false, forward: f, up, right, impact: 0 };
      const rows: { side: number; yaw: number; s: number; h: number; along: number; pitch: number; cs: number }[] = [];
      // No faster through a bend than a car could go.
      const pace = new Float64Array(S.length).fill(v);
      for (let i = 0; i < S.length; i++) pace[i] = Math.min(v, Math.sqrt(8 / Math.max(1e-4, (st as unknown as { curvature(i: number, w: number): number }).curvature(i, 6))));
      for (let i = S.length - 2; i >= 0; i--) pace[i] = Math.min(pace[i], Math.sqrt(pace[i + 1] ** 2 + 12));
      for (let i = 1; i < S.length; i++) pace[i] = Math.min(pace[i], Math.sqrt(pace[i - 1] ** 2 + 8));
      let turned = NaN;
      for (let s = from; s < to; s += pace[Math.floor(s)] * DT) {
        const v = (car.speed = car.forwardSpeed = pace[Math.floor(s)]);
        const i = Math.floor(s), k = s - i;
        // The road as wheels and springs would pass it on: averaged over a car's length.
        const smooth = (a: ArrayLike<number>) => { let t = 0; for (let d = -2; d <= 2; d++) t += a[i + d] + (a[i + d + 1] - a[i + d]) * k; return t / 5; };
        const [hx, hz] = [smooth(S.dxs), smooth(S.dzs)];
        const l = Math.hypot(hx, hz);
        const y = smooth(S.ys);
        const rise = (smooth({ length: 0, ...Object.fromEntries([-3, -2, -1, 0, 1, 2, 3, 4].map((d) => [i + d, S.ys[i + d + 1] - S.ys[i + d]])) } as ArrayLike<number>));
        f.set(hx / l, rise, hz / l).normalize();
        right.set(f.z, 0, -f.x).normalize();
        up.crossVectors(f, right).normalize();
        m.makeBasis(right, up, f);
        q.setFromRotationMatrix(m);
        // Wide: swinging slowly from 2 m on one side of the middle to 2 m on the other.
        // (Off the middle by a line smoothed over 14 m: a car does not step sideways where a bend begins.)
        let [nx, nz] = [0, 0];
        for (let d = -7; d <= 7; d++) for (const [j, w] of [[i + d, 1 - k], [i + d + 1, k]]) (nx += S.dzs[j] * w * (8 - Math.abs(d))), (nz -= S.dxs[j] * w * (8 - Math.abs(d)));
        const nl = Math.hypot(nx, nz);
        const o = WIDE ? Math.sin(s / 45) * 2 : 0;
        p.set(S.xs[i] + (S.xs[i + 1] - S.xs[i]) * k + (nx / nl) * o, y + 0.55, S.zs[i] + (S.zs[i + 1] - S.zs[i]) * k + (nz / nl) * o);
        car.v.copy(f).multiplyScalar(v);
        if (WIDE) {
          const turn = new THREE.Quaternion().setFromAxisAngle(up, (-Math.sin(s / 45) * 14 * Math.PI) / 180);
          q.premultiply(turn);
          f.applyQuaternion(turn);
          right.applyQuaternion(turn);
          car.drifting = Math.abs(Math.sin(s / 45)) > 0.5;
        }
        // (Which level of a deck stage the car is on: vehicle.ts says so in the game.)
        (st as unknown as { level: number }).level = p.y;
        chase.update(DT, car as never, st as never, 0);
        const c = chase.camera;
        const d = new THREE.Vector3(0, 0, -1).applyQuaternion(c.quaternion);
        const [ex, ez] = [c.position.x - p.x, c.position.z - p.z];
        // (Unwrapped.)
        const w0 = Math.atan2(d.x, d.z) - (Number.isNaN(turned) ? 0 : turned);
        turned = (Number.isNaN(turned) ? 0 : turned) + Math.atan2(Math.sin(w0), Math.cos(w0));
        rows.push({ side: (ex * hz - ez * hx) / l, yaw: (turned * 180) / Math.PI, s, h: c.position.y - p.y, along: Math.hypot(c.position.x - p.x, c.position.z - p.z), pitch: (Math.asin(d.y) * 180) / Math.PI, cs: s - Math.hypot(c.position.x - p.x, c.position.z - p.z) });
        if (TRACE >= 0 && rows.length % Number(arg('every', '3')) === 0) {
          const r = rows[rows.length - 1];
          // deno-lint-ignore no-explicit-any
          const h = chase as any;
          console.log(`${s.toFixed(1)}  up ${r.h.toFixed(2)}  back ${r.along.toFixed(2)}  pitch ${r.pitch.toFixed(1)}  side ${r.side.toFixed(2)} yaw ${r.yaw.toFixed(1)}  duck ${h.duckS.x.toFixed(2)} room ${h.roomS.x.toFixed(2)} gate ${h.gateS.x.toFixed(2)} tuck ${h.tuckS.x.toFixed(2)} lift ${h.liftS.x.toFixed(2)} rise ${h.rise.toFixed(2)}`);
        }
      }
      if (TRACE >= 0) continue;
      const acc = (g: (r: (typeof rows)[number]) => number, i: number) => Math.abs(g(rows[i + 3]) - 2 * g(rows[i]) + g(rows[i - 3])) / (9 * DT * DT);
      for (const s of spots) {
        if (s.a < from || s.b > to) continue;
        for (const [way, lo, hi] of [['in', s.a - 15 - v * 1.5, s.a + 12], ['out', s.b - 6, s.b + 12 + v * 1.5]] as const) {
          const g = { up: 0, along: 0, nod: 0, side: 0, yaw: 0, turns: 0, gap: Infinity, at: '' };
          let dir = 0, turn = NaN, top = 0;
          for (let i = 3; i < rows.length - 3; i++) {
            const r = rows[i];
            // (Not where a car would take off: this one is glued to the road.)
            if (r.s < lo || r.s > hi || jumps.some((j) => r.s > j - 8 && r.s < j + 25)) continue;
            const a = acc((t) => t.h, i);
            g.up = Math.max(g.up, a);
            const swing = acc((t) => t.yaw, i);
            g.yaw = Math.max(g.yaw, swing);
            const sum = a / 10 + acc((t) => t.pitch, i) / 150 + swing / 250;
            if (sum > top) (top = sum), (g.at = `${id}@${Math.round(r.s)}`);
            g.side = Math.max(g.side, acc((t) => t.side, i));
            g.along = Math.max(g.along, acc((t) => t.along, i));
            g.nod = Math.max(g.nod, acc((t) => t.pitch, i));
            // A turn counts from 6 cm of movement the other way.
            if (Number.isNaN(turn)) turn = r.h;
            if (dir >= 0 ? r.h > turn : r.h < turn) turn = r.h;
            else if (Math.abs(r.h - turn) > 0.06) (dir !== 0 && g.turns++), (dir = r.h > turn ? 1 : -1), (turn = r.h);
            if (r.cs >= s.a && r.cs <= s.b && Number.isFinite(s.h)) {
              const j = Math.floor(r.cs);
              g.gap = Math.min(g.gap, S.ys[j] + s.h - (r.h + S.ys[Math.floor(r.s)] + 0.55));
            }
          }
          note(`${s.kind}|${way}|${String(kmh).padStart(3)}`, g);
        }
      }
    }
  }
}
for (const [k, g] of [...all].sort((a, b) => a[0].localeCompare(b[0]))) {
  const [kind, way, kmh] = k.split('|');
  console.log(`${kind.padEnd(24)} ${way.padEnd(3)} ${kmh} km/h  n ${String(g.n).padStart(3)}  up/down ${g.up.toFixed(1).padStart(5)}  along ${g.along.toFixed(1).padStart(5)}  nod ${g.nod.toFixed(0).padStart(4)}  side ${g.side.toFixed(1).padStart(5)}  yaw ${g.yaw.toFixed(0).padStart(4)}  turns ${g.turns}  ${Number.isFinite(g.gap) && g.gap < 8 ? `clear by ${g.gap.toFixed(2)}` : ''}  worst ${g.at}`);
}

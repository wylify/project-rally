// Builds a car from its spec, in the style of a turn-of-the-millennium console
// rally game: a smooth lofted body with wheel-arch cut-outs, see-through glass
// over a cabin with seats, cage and crew, modelled wheels and bolt-on details,
// all skinned with a painted texture.
//
// Bumpers, bonnet, glass, lamps, wing, mirrors and the rest are their own
// meshes so a damage system can bend, break, loosen or drop them one by one.
//
// Same public surface as the old CarMesh (`root`, `body`, `wheels`, `update`,
// `updateShadow`, `updateRigid`, `lightsOn`, `braking`).

import * as THREE from 'three';
import { retroMaterial } from '../retro';
import { CarShadow } from './shadow';
import { buildHayate, hayateWheel } from './hayate';
import type { Built } from './hayate';
import { ARM_REACH, ARM_X, ARM_Y, buildArm, buildFlatUnderside, buildUnderside, flatUndersideTexture } from './underside';
import { halfTextures } from '../textures';
import type { ShadowGround } from './shadow';
import type { Vehicle } from '../vehicle';
import type { CarSpec, P2 } from './specs';
import { Mesher, tint, v, refine } from './geom';
import type { UV, V } from './geom';
import { ARCH_R, FLOOR, SHOULDER_IN, WHEEL_R, WHEEL_X, WHEEL_Y, WHEEL_Z, cabinRange, extentsOf, flareAt, lowEdge, roofHalf, roofLine, section } from './shape';
import type { Extents } from './shape';
import { ATLAS_H, ATLAS_W, RECT, carTexture, glassTexture, mapping } from './paint';
import type { Region, ToPx } from './paint';

const DARK = 0x18181b;
/** The floor pan, light enough for the gear under it to stand out. */
const PAN = 0x4a4e57;
const CABIN = 0x2a2b30;

export type PartName =
  | 'shell'
  | 'bonnet'
  | 'bumperF'
  | 'bumperR'
  // What shows once a bumper or the bonnet is gone (hidden until then).
  | 'innerF'
  | 'innerR'
  | 'innerB'
  /** Things mounted on a bumper, which leave with it. */
  | 'fitF'
  | 'fitR'
  | 'wing'
  | 'mirrorL'
  | 'mirrorR'
  | 'flaps'
  | 'trim'
  /** Skid plates, driveline and exhaust under the floor. */
  | 'under'
  | 'interior'
  | 'windscreen'
  | 'rearGlass'
  | 'glassL'
  | 'glassR'
  | 'lensF'
  | 'lensR'
  | 'headL'
  | 'headR'
  // Flip-up headlamp pods.
  | 'popL'
  | 'popR'
  | 'tailL'
  | 'tailR';

/** The longest edge in a lamp's mesh. */
const LAMP_EDGE = 0.05;

/** Parts that only show once the one over them has come off. */
export const INNER = ['innerF', 'innerR', 'innerB'] as const;

/** Atlas pixel → texture coordinate. */
const uvPx = (x: number, y: number): UV => [x / ATLAS_W, 1 - y / ATLAS_H];
const BLANK = uvPx(RECT.white.x + 4, RECT.white.y + 4);
const rectUv = (r: { x: number; y: number; w: number; h: number }, u: number, t: number): UV => uvPx(r.x + u * r.w, r.y + t * r.h);

export interface Ctx {
  spec: CarSpec;
  ext: Extents;
  to: Record<Region, ToPx>;
  get: (name: PartName) => Mesher;
  /** ULTRA LOW: fewer triangles and fewer meshes. */
  low: boolean;
}

/** Picks the planar view that best matches a face, as the painter drew it. */
function viewUv(c: Ctx, p: V[]): (q: V) => UV {
  const n = new THREE.Vector3().subVectors(p[1], p[0]).cross(new THREE.Vector3().subVectors(p[2], p[0]));
  if (n.lengthSq() < 1e-11 && p[3]) n.subVectors(p[3], p[1]).cross(new THREE.Vector3().subVectors(p[2], p[1]));
  const mid = p.reduce((a, q) => a.add(q), new THREE.Vector3()).divideScalar(p.length);
  const ax = Math.abs(n.x);
  const ay = Math.abs(n.y);
  const az = Math.abs(n.z);
  const endDist = Math.min(c.ext.zMax - mid.z, mid.z - c.ext.zMin);
  if (az > ax && az > ay * 0.8 && (endDist < 0.6 || mid.y > 0.2)) {
    const region: Region = mid.z > 0 ? 'front' : 'rear';
    return (q) => uvPx(...c.to[region](q.x, q.y));
  }
  if (ax > ay) {
    const region: Region = mid.x > 0 ? 'sideL' : 'sideR';
    return (q) => uvPx(...c.to[region](q.z, q.y));
  }
  return (q) => uvPx(...c.to.top(q.z, q.x));
}

function painted(c: Ctx, m: Mesher, p: [V, V, V, V], inside: V): void {
  // Orientation does not matter to the view choice: it only compares magnitudes.
  const uv = viewUv(c, p);
  m.quad(p, p.map(uv) as [UV, UV, UV, UV], inside);
}

// ------------------------------------------------------------------ body

/** Right half of a body cross-section, underside centre → deck centre (x, y). */
const smooth = (t: number) => {
  const k = Math.min(1, Math.max(0, t));
  return k * k * (3 - 2 * k);
};

/** How far the rear wings have risen into the spoiler at z. */
function haunchAt(s: CarSpec, z: number): number {
  const q = s.haunch;
  return q ? q.h * smooth((q.from - z) / (q.from - q.full)) : 0;
}

/**
 * How far the deck is lifted behind the rear window: a small lip across the
 * tail, then the vent sloping up from it so it can be seen from behind.
 */
function sillAt(s: CarSpec, ext: Extents, z: number): number {
  if (!s.haunch) return 0;
  const back = z - ext.zMin;
  return back < 0.2 ? 0.045 + 0.055 * smooth((back - 0.03) / 0.17) : 0.1 * smooth((0.5 - back) / 0.3);
}

function ring(s: CarSpec, ext: Extents, z: number): P2[] {
  const { belt, deck, hw } = section(s, z);
  const sunk = s.haunch ? haunchAt(s, z) / s.haunch.h : 0;
  const mix = (a: number, b: number) => a + (b - a) * sunk;
  // Just behind the rear window the deck sweeps up to meet it in one slope.
  const meet = s.haunch ? smooth((z - (cabinRange(s)[0] - 0.34)) / 0.34) : 0;
  const rise = (y: number) => y + (belt + 0.004 - y) * meet + sillAt(s, ext, z);
  // The front wings carry their crown, and the headlamps, out towards the sides.
  const out = s.frontWings ? smooth((z - 0.8) / 0.6) : 0;
  const hump = (s.frontWings ?? 0) * smooth((z - 0.8) / 0.6) * smooth((ext.zMax - z) / 0.28);
  const low = Math.min(lowEdge(s, z), belt - 0.05);
  const f = flareAt(s, z);
  const front = z > 0;
  const end = front ? ext.zMax - z : z - ext.zMin;
  const bumper = front ? s.bumperF : s.bumperR;
  // The crease follows the bumper's top edge near the ends.
  const crease = end < 0.55 ? bumper : -0.05;
  const y5 = Math.min(Math.max(crease, low + 0.035), belt - 0.06);
  const y7 = Math.max(belt - 0.045, y5 + 0.01);
  return [
    [0, FLOOR],
    [0.56, FLOOR],
    [0.56, low],
    [hw - 0.045 + f, low],
    [hw - 0.008 + f, low + 0.022],
    [hw + 0.006 + f, y5],
    [hw + 0.004 + f * 0.92, y5 + (y7 - y5) * 0.55],
    [hw - 0.022 + f * 0.7, y7 + hump * 0.35],
    [hw - SHOULDER_IN + f * 0.25, belt + hump * 0.5],
    // Between the rear wings the deck lies flat, its edge tucked inside them.
    [mix(hw * (0.66 + 0.11 * out), hw - SHOULDER_IN - 0.07), rise(mix(belt + (deck - belt) * (s.crown ?? 0.6) + 0.012 + hump, deck + 0.012))],
    [hw * 0.33, rise(deck + 0.008 + hump * 0.08)],
    [0, rise(deck + 0.012)],
  ];
}

function stations(s: CarSpec, ext: Extents): number[] {
  const [c0, c1] = cabinRange(s);
  const zs = new Set<number>([...s.profile.map((k) => k[0]), c0, c1]);
  for (const wz of WHEEL_Z) {
    for (let i = 0; i <= 14; i++) zs.add(wz + Math.cos((i / 14) * Math.PI) * (s.archR ?? ARCH_R) * 0.999);
    for (const d of s.boxFlares ? [ARCH_R + 0.06, ARCH_R + 0.13] : [ARCH_R + 0.14, ARCH_R + 0.28]) zs.add(wz - d).add(wz + d);
  }
  zs.add(ext.zMax - 0.55).add(ext.zMin + 0.55).add(ext.zMax - 0.1).add(ext.zMin + 0.1);
  const sorted = [...zs].filter((z) => z >= ext.zMin && z <= ext.zMax).sort((a, b) => a - b);
  const out: number[] = [sorted[0]];
  for (let i = 1; i < sorted.length; i++) {
    const a = out[out.length - 1];
    const b = sorted[i];
    if (b - a < 0.022 && i < sorted.length - 1) continue;
    const n = Math.ceil((b - a) / 0.12);
    for (let k = 1; k <= n; k++) out.push(a + ((b - a) * k) / n);
  }
  return out;
}

/**
 * The rear wings that carry the spoiler: each a closed solid standing on the
 * body, so there is no side of it that can be seen through.
 */
function buildRearWings(c: Ctx, zs: number[]): void {
  const { spec, ext } = c;
  const m = c.get('shell');
  const [cab0] = cabinRange(spec);
  const top = spec.haunch!.from;
  /** Outer foot, outer shoulder, crest, inner crest, inner foot. */
  const cut = (z: number, s: number): V[] => {
    const h = haunchAt(spec, z);
    const R = ring(spec, ext, z);
    const [x7, y7] = R[7];
    const [x8, belt] = R[8];
    // Thin beside the rear window, a broad pillar behind it.
    const t = 0.03 + 0.13 * smooth((cab0 + 0.06 - z) / 0.3);
    const rise = Math.max(h, 0.004);
    return [
      v((x7 + 0.002) * s, y7, z),
      v((x8 + 0.024) * s, belt + rise * 0.8, z),
      v((x8 - 0.008) * s, belt + rise + 0.003, z),
      v((x8 - t) * s, belt + rise - 0.012, z),
      v((x8 - t - 0.03) * s, Math.min(belt, section(spec, z).deck) - 0.04, z),
    ];
  };
  // Slats across the grille.
  const deckAt = (z: number) => section(spec, z).deck + 0.012 + sillAt(spec, ext, z);
  for (let k = 0; k < 3; k++) {
    const [z0, z1] = [ext.zMin + 0.07 + k * 0.058, ext.zMin + 0.086 + k * 0.058];
    m.quad([v(-0.46, deckAt(z0) + 0.009, z0), v(-0.46, deckAt(z1) + 0.009, z1), v(0.46, deckAt(z0) + 0.009, z0), v(0.46, deckAt(z1) + 0.009, z1)], null, v(0, -1, z0), 0x3a3d47);
  }
  // The top of the lip reaches out to the bowed edge of the tail face.
  const lid = deckAt(ext.zMin);
  for (let n = 0; n < 8; n++) {
    const [x0, x1] = [-0.6 + n * 0.15, -0.45 + n * 0.15];
    const edge = (x: number) => ext.zMin - Math.max(0, 1 - (x / 0.75) ** 2) * 0.045;
    const q: [V, V, V, V] = [v(x0, lid, edge(x0)), v(x0, lid, ext.zMin), v(x1, lid, edge(x1)), v(x1, lid, ext.zMin)];
    m.quad(q, q.map((w) => uvPx(...c.to.rear(w.x, lid - 0.02))) as [UV, UV, UV, UV], v((x0 + x1) / 2, lid - 1, ext.zMin));
  }
  const along = zs.filter((z) => z <= top);
  const centre = (p: V[]) => p.reduce((a, q) => a.add(q), v(0, 0, 0)).divideScalar(p.length);
  for (const s of [1, -1]) {
    for (let i = 0; i < along.length - 1; i++) {
      const A = cut(along[i], s);
      const B = cut(along[i + 1], s);
      const inside = centre([A[0], A[1], A[3], A[4], B[0], B[1], B[3], B[4]]);
      for (let k = 0; k < A.length - 1; k++) {
        const p: [V, V, V, V] = [A[k], A[k + 1], B[k], B[k + 1]];
        // Outer faces take the flank's paint; the crest and inner face are plain.
        if (k < 2) painted(c, m, p, inside);
        else m.quad(p, p.map((q) => uvPx(...c.to.top(q.z, q.x))) as [UV, UV, UV, UV], inside);
      }
    }
    // The flat face at the tail.
    const E = cut(ext.zMin, s);
    const mid = centre(E);
    for (let k = 0; k < E.length; k++) {
      const p: [V, V, V] = [E[k], E[(k + 1) % E.length], mid];
      m.tri(p, p.map((q) => uvPx(...c.to.rear(q.x, q.y))) as [UV, UV, UV], v(mid.x, mid.y, mid.z + 0.3));
    }
  }
}

/** The colours behind a lost bumper, and of the bay under a lost bonnet. */
const BEHIND = 0x17181c;
const BAY = 0x222329;
/** How deep those sit behind the panel that covered them. */
const BEHIND_DEPTH = 0.13;
const BAY_DEPTH = 0.12;

/**
 * A bumper point pushed back into the body: not at all along the bumper's top
 * edge and where it meets the flank, so what is left stays closed to the shell.
 */
function recess(c: Ctx, q: V, front: boolean): V {
  const { spec, ext } = c;
  const under = smooth(((front ? spec.bumperF : spec.bumperR) - q.y) / 0.07);
  const end = front ? ext.zMax - q.z : q.z - ext.zMin;
  const deep = under * smooth((0.55 - end) / 0.14);
  // Only the last stretch moves along the car; the flanks move inwards.
  const along = BEHIND_DEPTH * deep * smooth((0.2 - end) / 0.2);
  return v(q.x * (1 - 0.12 * deep), q.y, q.z + (front ? -along : along));
}

/** The dark skin left behind a bumper: the same quad, set back. */
function behind(c: Ctx, front: boolean, p: [V, V, V, V], inside: V): void {
  c.get(front ? 'innerF' : 'innerR').quad(p.map((q) => recess(c, q, front)) as [V, V, V, V], null, inside, BEHIND);
}

/**
 * What lies in the bay under the bonnet, so it reads as open: the engine in
 * most cars, a fuel cell in the nose of those with the engine further back.
 * All of it stays below where the bonnet was.
 */
function fillBay(c: Ctx, from: number, to: number): void {
  const m = c.get('innerB');
  const z = from + (to - from) * 0.5;
  const len = (to - from) * 0.5;
  const y = section(c.spec, z).deck + 0.012 - BAY_DEPTH;
  if (c.spec.engine) {
    m.box(0.46, 0.07, len * 0.7, 0, y + 0.035, z, 0x9a9ea8);
    for (const x of [-0.13, 0.13]) m.box(0.03, 0.012, len * 0.7, x, y + 0.074, z, 0x101013);
    m.add(new THREE.CylinderGeometry(0.055, 0.055, 0.025, 10).translate(0, y + 0.08, z + len * 0.18), 0x101013);
  } else {
    m.box(0.4, 0.06, len, 0, y + 0.03, z, 0x70747e);
    m.box(0.22, 0.03, len * 0.85, 0, y + 0.072, z, c.spec.colors.second);
    for (const s of [1, -1]) {
      // Intake pipe and a suspension turret each side.
      m.tube(v(0.11 * s, y + 0.06, z + len * 0.3), v(0.33 * s, y + 0.04, z + len * 0.55), 0.028, 0xc8ccd4, 6);
      m.add(new THREE.CylinderGeometry(0.075, 0.09, 0.05, 10).translate(0.46 * s, y + 0.025, from + 0.14), 0x8a8f99);
    }
  }
  // Strut brace across the back of the bay.
  m.tube(v(-0.46, y + 0.065, from + 0.14), v(0.46, y + 0.065, from + 0.14), 0.018, 0xd8dce4, 6);
}

function buildBody(c: Ctx): void {
  const { spec, ext } = c;
  const zs = stations(spec, ext);
  const rings = zs.map((z) => ring(spec, ext, z));
  const [cab0, cab1] = cabinRange(spec);
  // Where the bonnet starts and ends.
  const lidded = zs.filter((z, i) => i < zs.length - 1 && (z + zs[i + 1]) / 2 > cab1 && (z + zs[i + 1]) / 2 < ext.zMax - 0.1);
  const bay = [lidded[0], zs[zs.indexOf(lidded[lidded.length - 1]) + 1]];

  for (let i = 0; i < zs.length - 1; i++) {
    const za = zs[i];
    const zb = zs[i + 1];
    const zm = (za + zb) / 2;
    const A = rings[i];
    const B = rings[i + 1];
    const inside = v(0, -0.05, zm);
    for (let k = 0; k < A.length - 1; k++)
      for (const s of [1, -1]) {
        const p: [V, V, V, V] = [v(A[k][0] * s, A[k][1], za), v(A[k + 1][0] * s, A[k + 1][1], za), v(B[k][0] * s, B[k][1], zb), v(B[k + 1][0] * s, B[k + 1][1], zb)];
        if (k < 3) {
          c.get('shell').quad(p, null, k === 2 ? v(0, 2, zm) : inside, k === 0 ? PAN : k === 1 ? 0x0c0c0e : DARK);
          continue;
        }
        // Under the greenhouse the deck is open: that is the cabin.
        if (k >= 8 && zm > cab0 && zm < cab1) continue;
        const y = (A[k][1] + A[k + 1][1] + B[k][1] + B[k + 1][1]) / 4;
        let part: PartName = 'shell';
        if (k < 5 && zm > ext.zMax - 0.55 && y < spec.bumperF + 0.005) part = 'bumperF';
        else if (k < 5 && zm < ext.zMin + 0.55 && y < spec.bumperR + 0.005) part = 'bumperR';
        else if (k >= 9 && zm > cab1 && zm < ext.zMax - 0.1) part = 'bonnet';
        // Between the rear wings the deck itself carries the tail's painted lip and,
        // ahead of it, the dark engine grille. Nothing is layered, so nothing flickers.
        const back = zm - ext.zMin;
        if (spec.haunch && k >= 9 && back < 0.22) {
          const uv = back < 0.045 ? (p.map((q) => uvPx(...c.to.rear(q.x, q.y - 0.02))) as [UV, UV, UV, UV]) : null;
          c.get(part).quad(p, uv, v(0, -1, zm), uv ? undefined : 0x101116);
        } else painted(c, c.get(part), p, k >= 8 ? v(0, -1, zm) : inside);
        if (part === 'bumperF' || part === 'bumperR') behind(c, part === 'bumperF', p, inside);
        else if (part === 'bonnet') {
          // A shallow bay: sunk inside the bonnet's edges, level with them all round.
          const sunk = (q: V, at: number, z: number) => (at > 9 && z > bay[0] && z < bay[1] ? v(q.x, q.y - BAY_DEPTH, q.z) : q);
          c.get('innerB').quad([sunk(p[0], k, za), sunk(p[1], k + 1, za), sunk(p[2], k, zb), sunk(p[3], k + 1, zb)], null, v(0, -1, zm), BAY);
        }
      }
  }

  // A wall where the deck behind sits lower than the foot of the rear window.
  if (spec.haunch) {
    const R = ring(spec, ext, cab0);
    const top = section(spec, cab0).belt + 0.004;
    for (let k = 8; k < R.length - 1; k++)
      for (const s of [1, -1]) {
        const p: [V, V, V, V] = [v(R[k][0] * s, R[k][1] - 0.004, cab0), v(R[k][0] * s, Math.max(top, R[k][1]), cab0), v(R[k + 1][0] * s, R[k + 1][1] - 0.004, cab0), v(R[k + 1][0] * s, Math.max(top, R[k + 1][1]), cab0)];
        c.get('shell').quad(p, null, v(p[0].x, p[0].y, cab0 + 1), spec.colors.body);
        // Seen from the cabin side too.
        c.get('shell').quad(p, null, v(p[0].x, p[0].y, cab0 - 1), spec.colors.body);
      }
  }

  fillBay(c, bay[0], bay[1]);

  // Nose and tail: horizontal strips across each end section.
  for (const [i, dz] of [
    [0, -1],
    [zs.length - 1, 1],
  ] as const) {
    const z = zs[i];
    const front = dz > 0;
    // Under an open spoiler the tail face stops at the deck; the rear wings close the rest.
    const lid = !front && spec.haunch ? section(spec, z).deck + 0.012 + sillAt(spec, ext, z) : Infinity;
    const R = rings[i].map(([x, y], k): P2 => [x, k < 8 ? y : Math.min(y, lid)]);
    const bumper = front ? spec.bumperF : spec.bumperR;
    const inside = v(0, 0, z - dz);
    for (let k = 3; k < R.length - 1; k++) {
      const y = (R[k][1] + R[k + 1][1]) / 2;
      const part: PartName = y < bumper + 0.005 && k < 6 ? (front ? 'bumperF' : 'bumperR') : 'shell';
      // A slight bow so the nose and tail are rounded in plan view.
      const bow = (u: number) => (1 - u * u) * 0.045 * dz;
      for (let n = 0; n < 8; n++) {
        const u0 = -1 + n / 4;
        const u1 = u0 + 0.25;
        const p: [V, V, V, V] = [v(R[k][0] * u0, R[k][1], z + bow(u0)), v(R[k + 1][0] * u0, R[k + 1][1], z + bow(u0)), v(R[k][0] * u1, R[k][1], z + bow(u1)), v(R[k + 1][0] * u1, R[k + 1][1], z + bow(u1))];
        const region: Region = front ? 'front' : 'rear';
        c.get(part).quad(p, p.map((q) => uvPx(...c.to[region](q.x, q.y))) as [UV, UV, UV, UV], inside);
        if (part === 'shell') continue;
        behind(c, front, p, inside);
        // And the floor of the recess, out to the lip that stays.
        if (k === 3) c.get(front ? 'innerF' : 'innerR').quad([p[0], p[2], recess(c, p[0], front), recess(c, p[2], front)], null, v(0, 2, z - dz), BEHIND);
      }
    }
    // Close the bottom of the end.
    c.get('shell').quad([v(R[3][0], R[3][1], z), v(0.56, FLOOR, z), v(-R[3][0], R[3][1], z), v(-0.56, FLOOR, z)], null, inside, DARK);
  }

  // Crash bars behind the bumpers, seen once those are torn off.
  for (const [z, top, front] of [[ext.zMax - 0.09, spec.bumperF, true], [ext.zMin + 0.09, spec.bumperR, false]] as const) {
    const w = section(spec, z).hw * 1.4;
    c.get(front ? 'innerF' : 'innerR').box(w, 0.09, 0.07, 0, Math.min(top - 0.09, -0.12), z, 0x5a5d64);
  }

  if (spec.haunch) buildRearWings(c, zs);

  // Raised lips round the wheel arches.
  for (const wz of WHEEL_Z)
    for (const s of [1, -1]) {
      const N = 14;
      const width = spec.boxFlares ? 0.085 : 0.05;
      for (let i = 0; i < N; i++) {
        const pt = (k: number, r: number, out: number): V => {
          const a = 0.06 + (k / N) * (Math.PI - 0.12);
          const z = wz + Math.cos(a) * r;
          const y = WHEEL_Y + Math.sin(a) * r;
          return v((section(spec, z).hw + flareAt(spec, z) + out) * s, y, z);
        };
        const centre = v(0, WHEEL_Y, wz);
        const R = spec.archR ?? ARCH_R;
        painted(c, c.get('shell'), [pt(i, R, 0.03), pt(i, R + width, 0.004), pt(i + 1, R, 0.03), pt(i + 1, R + width, 0.004)], centre);
        c.get('shell').quad([pt(i, R - 0.004, -0.06), pt(i, R, 0.03), pt(i + 1, R - 0.004, -0.06), pt(i + 1, R, 0.03)], null, v(0.8 * s, 2, wz), 0x222226);
      }
    }
}

// ------------------------------------------------------------------ greenhouse

/** Sample positions along the cabin, including every window and pillar edge. */
function cabinColumns(s: CarSpec): number[] {
  const [a, b] = cabinRange(s);
  const g = s.cabin;
  const raw = [a, b, ...g.line.map((p) => p[0]), ...g.windows.flat(), ...g.backlight, ...g.screen, g.screen[0] + 0.11, g.screen[1] - 0.05, g.backlight[1] - 0.05];
  const sorted = [...new Set(raw)].filter((z) => z >= a && z <= b).sort((x, y) => x - y);
  const out = [sorted[0]];
  for (let i = 1; i < sorted.length; i++) {
    const from = out[out.length - 1];
    const to = sorted[i];
    if (to - from < 0.015 && i < sorted.length - 1) continue;
    const n = Math.ceil((to - from) / 0.08);
    for (let k = 1; k <= n; k++) out.push(from + ((to - from) * k) / n);
  }
  return out;
}

function buildGreenhouse(c: Ctx, glass: (name: PartName) => Mesher): void {
  const { spec } = c;
  const g = spec.cabin;
  const zs = cabinColumns(spec);
  const glassUv = (a: number, b: number): UV => [a * 0.55, b * 0.9];

  // Heights of the rows up one side at z: belt, glass bottom, glass top, roof edge.
  const column = (z: number): number[] => {
    const belt = section(spec, z).belt;
    const top = roofLine(spec, z);
    const lo = Math.min(belt + 0.03, top);
    const hi = Math.max(lo, top - 0.055);
    const rows = spec.glassBulge ? 4 : 1;
    return [belt, ...Array.from({ length: rows + 1 }, (_, i) => lo + ((hi - lo) * i) / rows), top];
  };
  const sidePoint = (z: number, y: number, s: number): V => {
    const { belt, hw } = section(spec, z);
    const top = roofLine(spec, z);
    const t = top - belt < 0.002 ? 0 : (y - belt) / (top - belt);
    const base = hw - SHOULDER_IN + flareAt(spec, z) * 0.25;
    const x = base + (roofHalf(spec, z) - base) * t + Math.sin(t * Math.PI) * (spec.glassBulge ?? 0.005);
    return v(x * s, y, z);
  };

  for (let i = 0; i < zs.length - 1; i++) {
    const za = zs[i];
    const zb = zs[i + 1];
    const zm = (za + zb) / 2;
    const A = column(za);
    const B = column(zb);
    const open = g.windows.some(([a, b]) => zm > a && zm < b);
    const between = zm > g.windows[0][0] && zm < g.windows[g.windows.length - 1][1];
    for (const s of [1, -1])
      for (let k = 0; k < A.length - 1; k++) {
        const pane = k > 0 && k < A.length - 2;
        const p: [V, V, V, V] = [sidePoint(za, A[k], s), sidePoint(za, A[k + 1], s), sidePoint(zb, B[k], s), sidePoint(zb, B[k + 1], s)];
        const inside = v(0, 0.2, zm);
        if (pane && open) {
          glass(s > 0 ? 'glassL' : 'glassR').quad(p, p.map((q) => glassUv(q.z * s, q.y)) as [UV, UV, UV, UV], inside, 0xffffff);
        } else if ((pane || k === 0) && between) {
          c.get('shell').quad(p, null, inside, 0x121214); // black pillars and window rubbers
        } else painted(c, c.get('shell'), p, inside);
      }
  }

  // Roof, windscreen and rear window.
  const us = [-1, -0.93, -0.7, -0.4, -0.13, 0.13, 0.4, 0.7, 0.93, 1];
  const top = Math.max(...g.line.map((p) => p[1]));
  const over = (z: number, u: number): V => {
    const belt = section(spec, z).belt;
    const y = roofLine(spec, z);
    const t = Math.min(1, (y - belt) / (top - belt));
    const round = 1 - u * u;
    // The screens bow outwards towards their bases.
    let bow = 0;
    if (z > g.screen[0]) bow = (1 - t) * 0.055;
    if (z < g.backlight[1]) bow = -(1 - t) * 0.025;
    return v(u * roofHalf(spec, z), y + 0.022 * round * Math.min(1, t * 4), z + bow * round);
  };
  for (let i = 0; i < zs.length - 1; i++) {
    const za = zs[i];
    const zb = zs[i + 1];
    const zm = (za + zb) / 2;
    const screen = zm > g.screen[0] && zm < g.screen[1];
    const back = zm > g.backlight[0] && zm < g.backlight[1];
    for (let k = 0; k < us.length - 1; k++) {
      const p: [V, V, V, V] = [over(za, us[k]), over(za, us[k + 1]), over(zb, us[k]), over(zb, us[k + 1])];
      const inside = v(0, -0.4, zm);
      const edge = k === 0 || k === us.length - 2;
      if ((screen || back) && !edge) {
        if (screen && zm < g.screen[0] + 0.11) {
          // Sun strip with the sponsor, painted on the top of the windscreen.
          const uv = (q: V, u: number): UV => rectUv(RECT.screen, (u + 0.93) / 1.86, (q.z - g.screen[0]) / 0.13);
          c.get('shell').quad(p, [uv(p[0], us[k]), uv(p[1], us[k + 1]), uv(p[2], us[k]), uv(p[3], us[k + 1])], inside);
        } else if ((screen && zm > g.screen[1] - 0.05) || (back && zm > g.backlight[1] - 0.05)) {
          c.get('shell').quad(p, null, inside, 0x121214);
        } else glass(screen ? 'windscreen' : 'rearGlass').quad(p, p.map((q) => glassUv(q.x, q.z)) as [UV, UV, UV, UV], inside, 0xffffff);
      } else if (screen || back) c.get('shell').quad(p, null, inside, zm > g.screen[1] - 0.02 ? DARK : 0x121214);
      else painted(c, c.get('shell'), p, inside);
    }
  }
}

// ------------------------------------------------------------------ cabin

function buildInterior(c: Ctx): void {
  const { spec } = c;
  const m = c.get('interior');
  const g = spec.cabin;
  const [a, b] = cabinRange(spec);
  const floor = -0.08;
  const n = c.low ? 4 : 14;
  for (let i = 0; i < n; i++) {
    const za = a + ((b - a) * i) / n;
    const zb = a + ((b - a) * (i + 1)) / n;
    const A = section(spec, za);
    const B = section(spec, zb);
    const xa = A.hw - SHOULDER_IN;
    const xb = B.hw - SHOULDER_IN;
    m.quad([v(-xa, floor, za), v(xa, floor, za), v(-xb, floor, zb), v(xb, floor, zb)], null, v(0, -2, (za + zb) / 2), CABIN);
    // Door cards, seen from inside.
    for (const s of [1, -1]) m.quad([v(xa * s, floor, za), v(xa * s, A.belt, za), v(xb * s, floor, zb), v(xb * s, B.belt, zb)], null, v(2 * s, 0, (za + zb) / 2), 0x3a3c44);
  }
  for (const [z, dir] of [
    [a, -1],
    [b, 1],
  ] as const) {
    const q = section(spec, z);
    const x = q.hw - SHOULDER_IN;
    m.quad([v(-x, floor, z), v(-x, q.belt, z), v(x, floor, z), v(x, q.belt, z)], null, v(0, 0, z + dir), CABIN);
  }

  const roofTop = Math.max(...g.line.map((p) => p[1]));
  const seatZ = Math.max(a + 0.45, -0.25);
  // ULTRA LOW: only the crew's helmets, behind the smoked glass.
  if (c.low) {
    m.ball(0.12, 0.125, 0.13, 0.33, roofTop - 0.27, seatZ, spec.colors.third, 6);
    m.ball(0.12, 0.125, 0.13, -0.33, roofTop - 0.27, seatZ, spec.colors.second, 6);
    return;
  }

  // Parcel shelf / dashboard top.
  const screenBase = section(spec, b).belt;
  m.box(1.36, 0.06, 0.26, 0, screenBase - 0.06, b - 0.18, 0x17181c);
  m.box(0.3, 0.07, 0.07, 0.3, screenBase - 0.02, b - 0.27, 0x0e0e10);
  // Steering wheel on the left.
  m.add(new THREE.TorusGeometry(0.15, 0.022, 6, 14).rotateX(-0.4).translate(0.33, screenBase - 0.02, b - 0.42), 0x101012);

  for (const [s, suit, helmet] of [
    [1, spec.colors.second, spec.colors.third],
    [-1, spec.colors.third, spec.colors.second],
  ] as const) {
    const x = 0.33 * s;
    m.box(0.4, 0.55, 0.12, x, 0.18, seatZ - 0.17, 0x16161a, -0.12);
    m.box(0.12, 0.2, 0.1, x - 0.2, 0.37, seatZ - 0.16, 0x16161a);
    m.box(0.12, 0.2, 0.1, x + 0.2, 0.37, seatZ - 0.16, 0x16161a);
    m.ball(0.17, 0.18, 0.11, x, 0.25, seatZ - 0.04, suit);
    m.ball(0.12, 0.125, 0.13, x, roofTop - 0.27, seatZ, helmet, 12);
    m.box(0.17, 0.05, 0.04, x, roofTop - 0.275, seatZ + 0.115, 0x101016);
    m.box(0.05, 0.3, 0.02, x - 0.08, 0.27, seatZ + 0.07, 0xc82020);
    m.box(0.05, 0.3, 0.02, x + 0.08, 0.27, seatZ + 0.07, 0xc82020);
    m.tube(v(x + 0.1 * s, 0.28, seatZ), v(x + 0.02 * s, screenBase - 0.04, b - 0.42), 0.035, suit);
  }

  // Roll cage: A-pillar bars, main hoop, roof diagonals and rear stays.
  const cage = 0xc9ccd2;
  const front = g.screen[0] - 0.02;
  const hoop = seatZ - 0.27;
  const yAt = (z: number) => roofLine(spec, z) - 0.06;
  const xAt = (z: number) => roofHalf(spec, z) - 0.07;
  for (const s of [1, -1]) {
    const foot = b - 0.14;
    m.tube(v((section(spec, foot).hw - 0.15) * s, screenBase - 0.05, foot), v(xAt(front) * s, yAt(front), front), 0.022, cage);
    m.tube(v(xAt(front) * s, yAt(front), front), v(xAt(hoop) * s, yAt(hoop), hoop), 0.022, cage);
    m.tube(v(xAt(hoop) * s, yAt(hoop), hoop), v(xAt(hoop) * 1.12 * s, floor, hoop), 0.022, cage);
    m.tube(v(xAt(hoop) * s, yAt(hoop), hoop), v(xAt(hoop) * 0.9 * s, floor + 0.2, Math.max(a + 0.08, hoop - 0.55)), 0.02, cage);
  }
  m.tube(v(xAt(front), yAt(front), front), v(-xAt(front), yAt(front), front), 0.022, cage);
  m.tube(v(xAt(hoop), yAt(hoop), hoop), v(-xAt(hoop), yAt(hoop), hoop), 0.022, cage);
  m.tube(v(xAt(front), yAt(front), front), v(-xAt(hoop), yAt(hoop), hoop), 0.018, cage);
}

// ------------------------------------------------------------------ add-ons

function buildWing(c: Ctx): void {
  const { spec, ext } = c;
  const m = c.get('wing');
  const { body, third, second } = spec.colors;
  const tail = ext.zMin;
  const deck = section(spec, tail + 0.22).deck;
  const g = spec.cabin;
  const roofEnd = g.backlight[1];
  const roofY = roofLine(spec, roofEnd);
  /** Aerofoil section: leading edge at z0 (forward), trailing edge raised. */
  const blade = (z: number, y: number, chord: number, rise: number, half: number, hex: number) =>
    m.prism(
      [
        [z + chord / 2, y],
        [z + chord * 0.32, y + 0.026],
        [z - chord / 2, y + rise + 0.014],
        [z - chord / 2, y + rise],
        [z + chord * 0.2, y - 0.018],
      ],
      -half,
      half,
      hex,
    );
  const plates = (half: number, outline: [number, number][], hex: number) => {
    for (const s of [1, -1]) m.prism(outline, (half - 0.012) * s, (half + 0.016) * s, hex);
  };
  const strut = (x: number, z0: number, y0: number, z1: number, y1: number, w = 0.13) => {
    for (const s of [1, -1])
      m.prism(
        [
          [z0 + w / 2, y0],
          [z1 + w * 0.3, y1],
          [z1 - w * 0.4, y1],
          [z0 - w / 2, y0],
        ],
        (x - 0.022) * s,
        (x + 0.022) * s,
        DARK,
      );
  };
  switch (spec.wing) {
    case 'none':
      if (spec.haunch) {
        const R = ring(spec, ext, tail + 0.08);
        // Its ends are buried in the wings.
        const half = R[8][0] - 0.07;
        const top = R[8][1] + spec.haunch.h;
        const N = 14;
        /** [z from the tail, height against the wing crests], round the section. */
        const sect: [number, number][] = [[0.11, -0.012], [0.06, 0.003], [-0.002, 0.003], [-0.01, -0.012], [-0.012, -0.027], [0.05, -0.033]];
        const paintOf = [spec.colors.body, spec.colors.body, spec.colors.second, 0xc9a24a, third, third];
        const at = (i: number, j: number): V => {
          const u = -1 + (2 * i) / N;
          const [dzz, dy] = sect[j % sect.length];
          // The underside drops into a fillet where the blade meets each wing.
          const fillet = dy < -0.025 ? 0.05 * smooth((Math.abs(u) - 0.7) / 0.3) : 0;
          // The leading edge sweeps forward at the ends, flowing into the wings.
          const sweep = dzz > 0.02 ? 0.22 * smooth((Math.abs(u) - 0.4) / 0.6) * (dzz / 0.11) : 0;
          return v(u * half, top + dy - fillet + (1 - u * u) * 0.01, tail + dzz + sweep - (1 - u * u) * 0.04);
        };
        for (let i = 0; i < N; i++)
          for (let j = 0; j < sect.length; j++) {
            const mid = -1 + (2 * i + 1) / N;
            const q: [V, V, V, V] = [at(i, j), at(i, j + 1), at(i + 1, j), at(i + 1, j + 1)];
            // The top takes the body's own paint, so it matches the panels round it.
            const uv = j < 2 ? (q.map((w) => uvPx(...c.to.top(w.z, w.x))) as [UV, UV, UV, UV]) : null;
            m.quad(q, uv, v(mid * half, top - 0.05, tail + 0.09), paintOf[j]);
          }
      }
      break;
    case 'tall':
      blade(tail + 0.19, deck + 0.21, 0.36, 0.06, 0.77, body);
      m.box(1.52, 0.03, 0.015, 0, deck + 0.285, tail + 0.012, DARK);
      plates(0.77, [[tail + 0.52, deck - 0.03], [tail + 0.24, deck + 0.27], [tail - 0.02, deck + 0.32], [tail + 0.02, deck + 0.17], [tail + 0.18, deck + 0.15], [tail + 0.3, deck - 0.03]], body);
      break;
    case 'focus':
      // A big blade on the roof edge plus a small lip under the window.
      blade(roofEnd - 0.24, roofY + 0.03, 0.36, 0.05, 0.62, second);
      plates(0.63, [[roofEnd - 0.04, roofY - 0.02], [roofEnd - 0.1, roofY + 0.07], [roofEnd - 0.45, roofY + 0.11], [roofEnd - 0.47, roofY - 0.08], [roofEnd - 0.28, roofY - 0.04]], second);
      strut(0.24, roofEnd - 0.08, roofY - 0.03, roofEnd - 0.24, roofY + 0.04, 0.09);
      blade(tail + 0.08, section(spec, tail + 0.1).belt + 0.03, 0.14, 0.03, 0.56, third);
      break;
    case 'hatch':
      blade(roofEnd - 0.19, roofY + 0.005, 0.34, 0.06, 0.56, spec.colors.roof);
      plates(0.57, [[roofEnd, roofY - 0.03], [roofEnd - 0.04, roofY + 0.04], [roofEnd - 0.39, roofY + 0.11], [roofEnd - 0.37, roofY - 0.08]], third);
      break;
    case 'ducktail':
      m.prism([[tail + 0.28, deck - 0.005], [tail - 0.03, deck + 0.085], [tail - 0.04, deck + 0.05], [tail + 0.02, deck - 0.03]], -0.73, 0.73, third);
      break;
    case 'giant':
      strut(0.66, tail + 0.36, deck - 0.02, tail + 0.14, deck + 0.3, 0.17);
      blade(tail + 0.08, deck + 0.31, 0.5, 0.11, 0.86, second);
      blade(tail - 0.13, deck + 0.45, 0.13, 0.05, 0.86, third);
      plates(0.87, [[tail + 0.38, deck + 0.24], [tail + 0.3, deck + 0.42], [tail - 0.22, deck + 0.55], [tail - 0.22, deck + 0.26], [tail + 0.12, deck + 0.2]], third);
      blade(roofEnd - 0.12, roofY - 0.005, 0.2, 0.03, 0.55, third);
      break;
    case 'double':
      strut(0.3, tail + 0.32, deck - 0.02, tail + 0.2, deck + 0.22, 0.1);
      blade(tail + 0.24, deck + 0.1, 0.22, 0.025, 0.74, body);
      blade(tail + 0.16, deck + 0.24, 0.34, 0.07, 0.76, body);
      plates(0.76, [[tail + 0.48, deck - 0.03], [tail + 0.3, deck + 0.33], [tail - 0.02, deck + 0.36], [tail + 0.04, deck + 0.2], [tail + 0.1, deck - 0.03]], body);
      break;
  }
}

function buildMirror(c: Ctx, s: number): void {
  const { spec } = c;
  const m = c.get(s > 0 ? 'mirrorL' : 'mirrorR');
  const z = Math.min(spec.cabin.screen[1] - 0.16, 0.86);
  const { belt, hw } = section(spec, z);
  const x = hw + 0.11;
  m.tube(v((hw - 0.08) * s, belt + 0.03, z), v((x - 0.04) * s, belt + 0.1, z), 0.018, DARK);
  const y = belt + 0.115;
  m.prism([[z + 0.07, y - 0.025], [z + 0.03, y + 0.06], [z - 0.06, y + 0.065], [z - 0.06, y - 0.055], [z + 0.02, y - 0.05]], (x - 0.085) * s, (x + 0.085) * s, spec.colors.body);
  m.box(0.135, 0.085, 0.01, x * s, belt + 0.115, z - 0.072, 0x7e98b4);
}

// ------------------------------------------------------------------ flush headlamps

/** Lays an oval (or a ring of one) onto the front wing, `proud` of the paint. */
function lampSkin(at: [number, number], s: number, from: number, to: number, proud: number, surface: (x: number, y: number, z: number, d: V) => V | null, lower = 0): THREE.BufferGeometry {
  const lean = 0.78;
  const n = v(0.12 * s, Math.cos(lean), Math.sin(lean)).normalize();
  const across = v(1, 0, 0).addScaledVector(n, -n.x).normalize();
  const along = new THREE.Vector3().crossVectors(n, across).normalize();
  if (along.y < 0) along.negate();
  const centre = surface(at[0] * s, 2, at[1], v(0, -1, 0)) ?? v(at[0] * s, 0.3, at[1]);
  const point = (r: number, a: number): V => {
    const p = centre.clone().addScaledVector(across, Math.cos(a) * r * 0.108).addScaledVector(along, Math.sin(a) * r * 0.152 - lower);
    const o = p.clone().addScaledVector(n, 0.6);
    const hit = surface(o.x, o.y, o.z, n.clone().negate());
    return (hit ?? p).addScaledVector(n, proud);
  };
  const m = new Mesher([0, 0]);
  const SEG = 24;
  const rings = 4;
  const inside = centre.clone().addScaledVector(n, -0.6);
  for (let k = 0; k < rings; k++) {
    const r0 = from + ((to - from) * k) / rings;
    const r1 = from + ((to - from) * (k + 1)) / rings;
    for (let i = 0; i < SEG; i++) {
      const a = (i / SEG) * Math.PI * 2;
      const b = ((i + 1) / SEG) * Math.PI * 2;
      m.quad([point(r0, a), point(r1, a), point(r0, b), point(r1, b)], null, inside);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(m.pos, 3));
  g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array((m.pos.length / 3) * 2), 2));
  g.computeVertexNormals();
  return g;
}

function buildHeadlamps(c: Ctx, surface: (x: number, y: number, z: number, d: V) => V | null): void {
  const at = c.spec.headPods!;
  const m = c.get('lensF');
  for (const s of [1, -1]) {
    // Body-colour lip, dark surround, smoked lens, then the projector low in it.
    m.add(lampSkin(at, s, 1.04, 1.16, 0.012, surface), c.spec.colors.body);
    m.add(lampSkin(at, s, 0.9, 1.05, 0.016, surface), 0x17181e);
    m.add(lampSkin(at, s, 0, 0.91, 0.014, surface), 0x55677f);
    m.add(lampSkin(at, s, 0, 0.44, 0.024, surface, 0.02), 0xaebdd0);
    m.add(lampSkin(at, s, 0, 0.2, 0.034, surface, 0.02), 0xf6faff);
    m.add(lampSkin(at, s, 0, 0.17, 0.028, surface, -0.084), 0xf6faff);
  }
}

// ------------------------------------------------------------------ cabin

// ------------------------------------------------------------------ wraparound tail light

/** A strip laid on the bodywork: up one rear quarter, across the tail and down the other. */
function tailBand(c: Ctx, side: number, y0: number, y1: number, proud: number, surface: (x: number, y: number, z: number, d: V) => V | null): THREE.BufferGeometry {
  const { ext, spec } = c;
  const reach = spec.tailBand!.reach;
  /** Points from the front end of the strip to the middle of the tail, at one height. */
  const path = (y: number): V[] => {
    const out: V[] = [];
    const corner = section(spec, ext.zMin + 0.02).hw;
    for (let i = 0; i <= 10; i++) {
      const z = ext.zMin + reach - ((reach - 0.012) * i) / 10;
      const hit = surface(3 * side, y, z, v(-side, 0, 0)) ?? v(section(spec, z).hw * side, y, z);
      out.push(hit.setX(hit.x + proud * side));
    }
    for (let i = 0; i <= 10; i++) {
      const x = (corner - 0.025) * (1 - i / 10) * side;
      const hit = surface(x, y, -5, v(0, 0, 1)) ?? v(x, y, ext.zMin);
      out.push(hit.setZ(hit.z - proud));
    }
    return out;
  };
  const low = path(y0);
  const high = path(y1);
  const m = new Mesher([0, 0]);
  for (let i = 0; i < low.length - 1; i++) {
    const mid = low[i].clone().add(high[i + 1]).multiplyScalar(0.5);
    m.quad([low[i], high[i], low[i + 1], high[i + 1]], null, v(0, mid.y, Math.max(mid.z + 0.5, ext.zMin + 0.6)));
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(m.pos, 3));
  g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array((m.pos.length / 3) * 2), 2));
  g.computeVertexNormals();
  return g;
}

/** The unlit strip: a dark surround and a ribbed red lens. */
function buildTailBand(c: Ctx, surface: (x: number, y: number, z: number, d: V) => V | null): void {
  const { y0, y1 } = c.spec.tailBand!;
  const m = c.get('lensR');
  for (const s of [1, -1]) {
    m.add(tailBand(c, s, y0 - 0.016, y1 + 0.016, 0.01, surface), 0x141419);
    m.add(tailBand(c, s, y0, y1, 0.018, surface), 0x9c1a14);
    m.add(tailBand(c, s, y1 - 0.014, y1 - 0.004, 0.022, surface), 0xe0574a);
  }
}

function buildTrim(c: Ctx, surface: (x: number, y: number, z: number, dir: V) => V | null): void {
  const { spec, ext } = c;
  const m = c.get('trim');
  const g = spec.cabin;
  const { body, roof, second } = spec.colors;
  const down = v(0, -1, 0);
  const round = c.low ? 8 : 16;
  const onTop = (x: number, z: number) => surface(x, 2, z, down)?.y ?? section(spec, z).deck;
  const [, cab1] = cabinRange(spec);

  // Bonnet scoop and vents.
  if (spec.bonnetScoop === 'big') {
    const z = cab1 + 0.36;
    const y = onTop(0, z);
    m.prism([[z + 0.24, y - 0.03], [z + 0.21, y + 0.085], [z + 0.12, y + 0.095], [z - 0.3, y - 0.01]], -0.25, 0.25, body);
    m.box(0.42, 0.055, 0.012, 0, y + 0.045, z + 0.228, 0x0a0a0c, -0.2);
  }
  if (spec.bonnetScoop === 'twin') {
    const z = cab1 + 0.62;
    const y = onTop(0, z);
    m.prism([[z + 0.12, y - 0.02], [z + 0.1, y + 0.04], [z - 0.2, y]], -0.3, 0.3, body);
    for (const x of [-0.14, 0.14]) m.box(0.22, 0.028, 0.012, x, y + 0.018, z + 0.114, 0x0a0a0c, -0.15);
  }
  for (const [z, x] of spec.bonnetVents ?? [])
    for (const s of [1, -1]) {
      const y = onTop(x * s, z);
      const pitch = Math.atan2(onTop(x * s, z - 0.1) - onTop(x * s, z + 0.1), 0.2);
      m.box(0.2, 0.012, 0.2, x * s, y + 0.006, z, 0x101013, pitch);
      if (!c.low) for (let k = -1; k <= 1; k++) m.box(0.18, 0.01, 0.018, x * s, y + 0.016 - k * 0.06 * Math.sin(pitch), z + k * 0.06, 0x55575f, pitch);
    }
  if (spec.bonnetPins && !c.low) for (const x of [-0.42, 0.42]) m.add(new THREE.CylinderGeometry(0.025, 0.03, 0.04, 8).translate(x, onTop(x, ext.zMax - 0.17) + 0.015, ext.zMax - 0.17), 0xd8dae0);
  if (spec.deckLouvres)
    for (let k = 0; k < 6; k++) {
      const z = ext.zMin + 0.36 + k * 0.08;
      if (z < cabinRange(spec)[0] - 0.02) m.box(0.9, 0.025, 0.035, 0, onTop(0, z) + 0.012, z, 0x17171b, 0.3);
    }

  // Roof scoop, aerials.
  const rz = g.screen[0] - 0.2;
  const ry = onTop(0, rz);
  if (spec.roofScoop) {
    m.prism([[rz + 0.16, ry - 0.02], [rz + 0.14, ry + 0.07], [rz + 0.05, ry + 0.075], [rz - 0.2, ry - 0.005]], -0.14, 0.14, roof);
    m.box(0.22, 0.04, 0.012, 0, ry + 0.035, rz + 0.153, 0x0a0a0c, -0.15);
  }
  const az = g.backlight[1] + 0.18;
  // A roof rack takes the roof, so the aerials move to the rear wings.
  if (!c.low)
    for (const [x, len, z] of spec.roofRack ? [[0.7, 0.3, -1.72], [-0.7, 0.18, -1.72]] : [[-0.24, 0.46, az], [0.2, 0.24, az]]) {
      const y = onTop(x, z);
      if (spec.roofRack) m.add(new THREE.CylinderGeometry(0.018, 0.028, 0.03, 8).translate(x, y + 0.01, z), 0x17181c);
      m.tube(v(x, y, z), v(x, y + len, z - len * 0.28), 0.007, 0x0c0c0e, 5);
    }

  // Wipers, door handles and fuel cap: too small to matter on ULTRA LOW.
  if (!c.low) {
    // Wipers lying on the windscreen.
    for (const [x0, x1] of [[0.02, 0.5], [-0.52, -0.06]]) {
      const z0 = cab1 - 0.04;
      const z1 = cab1 - 0.17;
      const p0 = surface(x0, 2, z0, down);
      const p1 = surface(x1, 2, z1, down);
      if (p0 && p1) m.tube(p0.setY(p0.y + 0.018), p1.setY(p1.y + 0.018), 0.009, 0x0c0c0e, 4);
    }

    // Door handles and fuel cap.
    const doorBack = g.windows[g.windows.length - 1][0];
    for (const s of [1, -1]) {
      const z = doorBack + 0.17;
      const hit = surface(2 * s, section(spec, z).belt - 0.085, z, v(-s, 0, 0));
      if (hit) m.box(0.022, 0.032, 0.14, hit.x + 0.006 * s, hit.y, z, 0x14141a);
    }
    const cap = surface(-2, 0.22, -1.02, v(1, 0, 0));
    if (cap) m.add(new THREE.CylinderGeometry(0.075, 0.075, 0.02, 12).rotateZ(Math.PI / 2).translate(cap.x - 0.008, cap.y, cap.z), 0xb8bcc4);
  }

  if (spec.sideIntake)
    for (const s of [1, -1]) {
      const hw = section(spec, -0.6).hw;
      const x0 = (hw - 0.04) * s;
      const x1 = (hw + 0.11) * s;
      m.prism([[-0.4, 0.16], [-0.82, 0.24], [-0.82, -0.14], [-0.5, -0.12]], x0, x1, second);
      m.box(0.09, 0.24, 0.012, (hw + 0.055) * s, 0.02, -0.43, 0x0a0a0c, 0, -0.25 * s);
    }

  // Side skirts.
  for (const s of [1, -1]) {
    const x = section(spec, 0).hw - 0.01;
    m.prism([[0.82, -0.385], [0.82, -0.31], [-0.82, -0.31], [-0.82, -0.385]], (x - 0.1) * s, (x + 0.012) * s, DARK);
  }

  if (spec.cladding) {
    // Black arch extensions, rocker guards and bright skid plates.
    const r = spec.archR ?? ARCH_R;
    for (const wz of WHEEL_Z)
      for (const s of [1, -1]) {
        const n = c.low ? 6 : 14;
        const at = (i: number, rad: number): [number, number] => [wz + Math.cos((i / n) * Math.PI) * rad, WHEEL_Y + Math.sin((i / n) * Math.PI) * rad];
        for (let i = 0; i < n; i++) {
          const z = at(i + 0.5, r)[0];
          const x = section(spec, z).hw + flareAt(spec, z);
          m.prism([at(i, r - 0.012), at(i, r + 0.062), at(i + 1, r + 0.062), at(i + 1, r - 0.012)], (x - 0.05) * s, (x + 0.04) * s, 0x1b1c1f);
        }
      }
    for (const s of [1, -1]) {
      const x = section(spec, 0).hw;
      m.prism([[0.8, -0.34], [0.8, -0.2], [-0.78, -0.2], [-0.78, -0.34]], (x - 0.04) * s, (x + 0.065) * s, 0x1b1c1f);
      m.tube(v((x + 0.085) * s, -0.3, 0.78), v((x + 0.085) * s, -0.3, -0.76), 0.028, 0xb8bcc4, 8);
    }
    c.get('fitF').prism([[ext.zMax + 0.07, -0.2], [ext.zMax + 0.05, -0.15], [ext.zMax - 0.3, -0.34], [ext.zMax - 0.3, -0.38]], -0.42, 0.42, 0xc4c8d0);
    c.get('fitR').prism([[ext.zMin - 0.06, -0.21], [ext.zMin - 0.05, -0.16], [ext.zMin + 0.3, -0.34], [ext.zMin + 0.3, -0.38]], -0.34, 0.34, 0xc4c8d0);
  }
  if (spec.roofRack) {
    // A low basket that follows the roof, with a wind fairing and two sand ladders.
    const z0 = g.backlight[1] - 0.1;
    const z1 = g.screen[0] - 0.02;
    const w = 0.47;
    const N = c.low ? 3 : 7;
    const zAt = (i: number) => z0 + ((z1 - z0) * i) / N;
    const roofAt = (z: number) => onTop(0, z);
    const rail = (z: number) => roofAt(z) + 0.085;
    const ALU = 0x2b2d33;
    for (const x of [-w, w]) {
      for (let i = 0; i < N; i++) m.tube(v(x, rail(zAt(i)), zAt(i)), v(x, rail(zAt(i + 1)), zAt(i + 1)), 0.022, ALU);
      // The rails curve down into the roof at both ends.
      m.tube(v(x, rail(z0), z0), v(x, onTop(x, z0 - 0.09), z0 - 0.09), 0.022, ALU);
      m.tube(v(x, rail(z1), z1), v(x, onTop(x, z1 + 0.09), z1 + 0.09), 0.022, ALU);
      for (const z of [zAt(1), zAt(N - 1)]) m.box(0.07, 0.085, 0.11, x, rail(z) - 0.05, z, 0x17181c);
    }
    for (const z of [z0, (z0 + z1) / 2, z1]) m.tube(v(-w, rail(z), z), v(w, rail(z), z), 0.016, ALU);
    // Fairing across the front.
    const top = rail(z1);
    m.prism([[z1 + 0.11, top - 0.045], [z1 + 0.015, top + 0.035], [z1 - 0.03, top + 0.035], [z1 - 0.01, top - 0.045]], -w, w, 0x17181c);
    m.box(0.5, 0.012, 0.012, 0, top + 0.038, z1 - 0.008, 0xc9a24a);
    // Sand ladders, strapped flat.
    for (const x of [-0.2, 0.2])
      for (let i = 0; i < N; i++) {
        const z = (zAt(i) + zAt(i + 1)) / 2;
        const pitch = Math.atan2(rail(zAt(i)) - rail(zAt(i + 1)), (z1 - z0) / N);
        // Two slim edges and rungs between them, so the roof shows through.
        const len = ((z1 - z0) / N) * 1.02;
        for (const dx of [-0.075, 0.075]) m.box(0.03, 0.024, len, x + dx, rail(z) + 0.026, z, 0xd9691c, pitch);
        m.box(0.15, 0.016, len * 0.4, x, rail(z) + 0.022, z, 0xd9691c, pitch);
      }
    for (const z of [zAt(2), zAt(N - 2)]) m.box(w * 2 - 0.06, 0.012, 0.04, 0, rail(z) + 0.05, z, 0x17181c);
  }

  if (spec.bonnetLamps) {
    // Standing proud of the nose, where the whole lens shows.
    const z = ext.zMax + 0.095;
    const r = 0.095;
    const y = onTop(0, ext.zMax - 0.08) + 0.012;
    m.box(0.74, 0.03, 0.04, 0, y - 0.055, z - 0.07, DARK);
    for (const x of [-0.31, -0.105, 0.105, 0.31]) {
      m.add(new THREE.CylinderGeometry(r, 0.065, 0.09, round).rotateX(Math.PI / 2).translate(x, y, z), 0x15151a);
      m.add(new THREE.CircleGeometry(0.065, round).rotateY(Math.PI).translate(x, y, z - 0.046), 0x15151a);
      if (!c.low) m.add(new THREE.TorusGeometry(r - 0.006, 0.01, 6, 16).translate(x, y, z + 0.06), 0xd8dae0);
      m.add(new THREE.CircleGeometry(r - 0.012, round).translate(x, y, z + 0.058), 0xf4e6a4);
      if (!c.low) m.add(new THREE.CircleGeometry(0.036, 12).translate(x, y, z + 0.07), 0xfffdf0);
    }
  }

  // Splitter, tow hooks, exhaust and rear diffuser.
  const nose = surface(0, -0.255, 5, v(0, 0, -1))?.z ?? ext.zMax;
  const hwF = section(spec, ext.zMax - 0.12).hw;
  c.get('fitF').prism([[nose + 0.025, -0.31], [nose + 0.015, -0.29], [nose - 0.2, -0.27], [nose - 0.2, -0.315]], -hwF * 0.8, hwF * 0.8, DARK);
  // Tow hooks.
  if (!c.low) for (const [z, x, dir] of [[ext.zMax, 0.44, 1], [ext.zMin, -0.5, -1]])
    c.get(dir > 0 ? 'fitF' : 'fitR').add(new THREE.TorusGeometry(0.045, 0.012, 6, 10).translate(x, -0.24, z + dir * 0.07), 0xd8261c);
  m.add(new THREE.CylinderGeometry(0.062, 0.062, 0.24, c.low ? 6 : 12, 1, true).rotateX(Math.PI / 2).translate(-0.4, -0.31, ext.zMin + 0.02), 0x9a9ca4);
  m.add(new THREE.CircleGeometry(0.052, c.low ? 6 : 12).rotateY(Math.PI).translate(-0.4, -0.31, ext.zMin - 0.08), 0x08080a);
  c.get('fitR').box(1.0, 0.07, 0.12, 0.08, -0.31, ext.zMin + 0.14, DARK);

  if (spec.lampPod) {
    // A bar of four spotlights ahead of the nose.
    const y = spec.id === 'montara' ? 0.13 : 0.09;
    const z = (surface(0, y, 5, v(0, 0, -1))?.z ?? ext.zMax) + 0.08;
    m.tube(v(-0.6, y - 0.12, z - 0.07), v(0.6, y - 0.12, z - 0.07), 0.018, DARK);
    for (const x of [-0.44, -0.15, 0.15, 0.44]) {
      const r = Math.abs(x) > 0.3 ? 0.112 : 0.128;
      m.add(new THREE.CylinderGeometry(r, r * 0.7, 0.11, round, 1, true).rotateX(Math.PI / 2).translate(x, y, z), 0x15151a);
      m.add(new THREE.CircleGeometry(r * 0.7, round).rotateY(Math.PI).translate(x, y, z - 0.055), 0x15151a);
      if (!c.low) m.add(new THREE.TorusGeometry(r - 0.008, 0.012, 6, 16).translate(x, y, z + 0.055), 0xd8dae0);
      m.add(new THREE.CircleGeometry(r - 0.012, round).translate(x, y, z + 0.052), 0xcfdde8);
      if (!c.low) m.add(new THREE.CircleGeometry(r * 0.45, 12).translate(x - 0.012, y + 0.015, z + 0.054), 0xf6faff);
    }
  }

  // Fog lamps in the bumper.
  for (const [fx, fy, r] of spec.face.fogs)
    for (const s of [1, -1]) {
      const hit = surface(fx * s, fy, 5, v(0, 0, -1));
      if (!hit) continue;
      const m = c.get('fitF');
      if (!c.low) m.add(new THREE.TorusGeometry(r, 0.014, 6, 16).translate(hit.x, hit.y, hit.z + 0.008), 0x101014);
      m.add(new THREE.CircleGeometry(r, round).translate(hit.x, hit.y, hit.z + 0.012), 0xe8e6d0);
      if (!c.low) m.add(new THREE.CircleGeometry(r * 0.4, 10).translate(hit.x - 0.01, hit.y + 0.012, hit.z + 0.015), 0xffffff);
    }

  // Number plates, standing on the surface.
  for (const [y, dir] of [[spec.plateF, 1], [spec.plateR, -1]]) {
    let z = dir > 0 ? -9 : 9;
    for (const [x, dy] of [[0, 0], [0.22, 0], [-0.22, 0], [0, 0.045], [0, -0.045]]) {
      const hit = surface(x, y + dy, 5 * dir, v(0, 0, -dir));
      if (hit) z = dir > 0 ? Math.max(z, hit.z) : Math.min(z, hit.z);
    }
    if (Math.abs(z) > 8) continue;
    z += dir * 0.016;
    const p: [V, V, V, V] = [v(-0.24 * dir, y + 0.052, z), v(-0.24 * dir, y - 0.052, z), v(0.24 * dir, y + 0.052, z), v(0.24 * dir, y - 0.052, z)];
    const r = dir > 0 ? RECT.plate : RECT.plateRear;
    const uv: [UV, UV, UV, UV] = [rectUv(r, 0, 0), rectUv(r, 0, 1), rectUv(r, 1, 0), rectUv(r, 1, 1)];
    const onBumper = dir > 0 ? y < spec.bumperF + 0.02 : y < spec.bumperR + 0.02;
    (onBumper ? c.get(dir > 0 ? 'fitF' : 'fitR') : m).quad(p, uv, v(0, y, z - dir));
  }
}

function buildFlaps(c: Ctx): void {
  const m = c.get('flaps');
  for (const wz of WHEEL_Z)
    for (const s of [1, -1]) {
      const z = wz - (c.spec.archR ?? ARCH_R) - 0.035;
      const x0 = (WHEEL_X - 0.16) * s;
      const x1 = (WHEEL_X + 0.15) * s;
      for (const dir of [1, -1]) {
        const p: [V, V, V, V] = [v(x0, -0.24, z + dir * 0.008), v(x0, -0.5, z - 0.03 + dir * 0.008), v(x1, -0.24, z + dir * 0.008), v(x1, -0.5, z - 0.03 + dir * 0.008)];
        // Mirror the UVs where needed so the lettering always reads the right way.
        const flip = s * dir < 0;
        const uv = (u: number, t: number) => rectUv(RECT.flap, flip ? 1 - u : u, t);
        m.quad(p, [uv(0, 0), uv(0, 1), uv(1, 0), uv(1, 1)], v(x0, -0.37, z - dir));
      }
    }
}

// ------------------------------------------------------------------ lamps

/**
 * Lays outlines over the curved nose or tail, skinned from that end view, so a
 * swept-back lamp keeps its shape however the panel under it slopes.
 */
function decals(m: Mesher, c: Ctx, outlines: P2[][], dir: number, surface: (x: number, y: number, z: number, d: V) => V | null): void {
  const region: Region = dir > 0 ? 'front' : 'rear';
  const cache = new Map<string, V | null>();
  const at = (p: P2): V | null => {
    const key = `${p[0].toFixed(4)},${p[1].toFixed(4)}`;
    let hit = cache.get(key);
    if (hit === undefined) {
      hit = surface(p[0], p[1], 5 * dir, v(0, 0, -dir));
      if (hit) hit.z += dir * 0.01;
      cache.set(key, hit);
    }
    return hit;
  };
  const half = (a: P2, b: P2): P2 => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
  const fill = (a: P2, b: P2, d: P2, depth: number) => {
    if (depth > 0) {
      const ab = half(a, b);
      const bd = half(b, d);
      const da = half(d, a);
      fill(a, ab, da, depth - 1);
      fill(ab, b, bd, depth - 1);
      fill(da, bd, d, depth - 1);
      fill(ab, bd, da, depth - 1);
      return;
    }
    const p = [at(a), at(b), at(d)];
    if (p.some((q) => !q)) return;
    const pts = p as [V, V, V];
    // A ray that slipped past an edge lands far behind: skip that sliver.
    if (Math.max(...pts.map((q) => q.z)) - Math.min(...pts.map((q) => q.z)) > 0.3) return;
    m.tri(pts, [a, b, d].map((q) => uvPx(...c.to[region](q[0], q[1]))) as [UV, UV, UV], v(pts[0].x, pts[0].y, pts[0].z - dir));
  };
  for (const outline of outlines) {
    // Grow a touch so the painted dark surround comes along.
    const cx = outline.reduce((s, p) => s + p[0], 0) / outline.length;
    const cy = outline.reduce((s, p) => s + p[1], 0) / outline.length;
    const grown = outline.map((p): P2 => [p[0] + Math.sign(p[0] - cx) * 0.01, p[1] + Math.sign(p[1] - cy) * 0.01]);
    const faces = THREE.ShapeUtils.triangulateShape(grown.map((p) => new THREE.Vector2(p[0], p[1])), []);
    for (const f of faces) fill(grown[f[0]], grown[f[1]], grown[f[2]], c.low ? 2 : 3);
  }
}

/** Glowing faces that follow the bodywork, for headlights and brake lights. */
function lampGlow(outlines: P2[][], s: number, dir: number, hex: number, surface: (x: number, y: number, z: number, d: V) => V | null): THREE.BufferGeometry | null {
  const pos: number[] = [];
  const at = (x: number, y: number) => {
    const p = surface(x, y, 5 * dir, v(0, 0, -dir));
    if (p) p.z += dir * 0.024;
    return p;
  };
  for (const outline of outlines) {
      const cx = outline.reduce((a, p) => a + p[0], 0) / outline.length;
      const cy = outline.reduce((a, p) => a + p[1], 0) / outline.length;
      const mid = at(cx * s, cy);
      if (!mid) continue;
      for (let i = 0; i < outline.length; i++) {
        const shrink = (p: P2) => at((cx + (p[0] - cx) * 0.9) * s, cy + (p[1] - cy) * 0.86);
        const a = shrink(outline[i]);
        const b = shrink(outline[(i + 1) % outline.length]);
        if (!a || !b) continue;
        const [p, q] = (a.x - mid.x) * (b.y - mid.y) - (a.y - mid.y) * (b.x - mid.x) > 0 === dir > 0 ? [a, b] : [b, a];
        pos.push(mid.x, mid.y, mid.z, p.x, p.y, p.z, q.x, q.y, q.z);
      }
    }
  if (!pos.length) return null;
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(pos.map((_, i) => (i % 3 === 2 ? dir : 0)), 3));
  g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array((pos.length / 3) * 2), 2));
  return tint(g, hex);
}

// ------------------------------------------------------------------ wheels

/** Tyre with rounded shoulders and a blocky tread, and a modelled rim facing +x. */
function wheelGeometry(spec: CarSpec, low: boolean): THREE.BufferGeometry {
  const m = new Mesher([0, 0]);
  const SEG = low ? 12 : 28;
  const round = (n: number) => (low ? Math.min(n, 12) : n);
  // [radius, offset along the axle]
  const prof: P2[] = low
    ? [[0.228, -0.105], [0.33, -0.095], [0.33, 0.095], [0.228, 0.105]]
    : [[0.228, -0.105], [0.27, -0.118], [0.31, -0.11], [0.33, -0.082], [0.33, 0.082], [0.31, 0.11], [0.27, 0.118], [0.228, 0.105]];
  const at = (i: number, k: number, r = prof[k][0]): V => {
    const a = (i / SEG) * Math.PI * 2;
    return v(prof[k][1], Math.cos(a) * r, Math.sin(a) * r);
  };
  for (let i = 0; i < SEG; i++)
    for (let k = 0; k < prof.length - 1; k++) {
      const tread = low ? k === 1 : k >= 2 && k <= 4;
      const r = (j: number) => (!low && j >= 3 && j <= 4 && i % 2 ? prof[j][0] - 0.009 : prof[j][0]);
      // Dusty rubber: the tread blocks pick up the road, the grooves stay dark.
      const hex = !tread ? 0x24221f : low ? 0x24201c : i % 2 ? 0x121110 : 0x35312c;
      // Point just inside this band of the profile, so each face (the steep
      // sidewalls too) is wound to face out of the tyre.
      const dr = prof[k + 1][0] - prof[k][0];
      const dx = prof[k + 1][1] - prof[k][1];
      const len = Math.hypot(dr, dx);
      const mid = (i + 0.5) / SEG * Math.PI * 2;
      const ir = (prof[k][0] + prof[k + 1][0]) / 2 - (dx / len) * 0.05;
      const ix = (prof[k][1] + prof[k + 1][1]) / 2 + (dr / len) * 0.05;
      m.quad([at(i, k, r(k)), at(i, k + 1, r(k + 1)), at(i + 1, k, r(k)), at(i + 1, k + 1, r(k + 1))], null, v(ix, Math.cos(mid) * ir, Math.sin(mid) * ir), hex);
    }
  const face = (g: THREE.BufferGeometry, x: number) => g.rotateY(Math.PI / 2).translate(x, 0, 0);
  // Lettering band on the sidewall, inner side cap.
  if (!low) for (const a of [0.2, Math.PI + 0.2]) m.add(face(new THREE.RingGeometry(0.262, 0.284, 10, 1, a, 1.5), 0.1192), 0xb8b8b4);
  m.add(new THREE.CircleGeometry(0.228, round(20)).rotateY(-Math.PI / 2).translate(-0.095, 0, 0), 0x121214);

  const wheel = spec.colors.wheel;
  const shade = new THREE.Color(wheel).multiplyScalar(0.62).getHex();
  // Barrel, brake disc and caliper seen between the spokes.
  m.add(face(new THREE.CircleGeometry(0.228, round(24)), 0.02), 0x161618);
  m.add(face(new THREE.CircleGeometry(0.175, round(24)), 0.04), 0x77777c);
  if (!low) {
    m.add(face(new THREE.CircleGeometry(0.08, 14), 0.045), 0x35353a);
    m.box(0.03, 0.09, 0.15, 0.055, 0.135, 0, 0xc0281e);
  }
  // Rim lip. `at0` picks the point each barrel face is turned away from.
  const at0 = (i: number) => (low ? (i / SEG) * Math.PI * 2 : i);
  m.add(face(new THREE.RingGeometry(0.2, 0.232, SEG), 0.108), wheel);
  for (let i = 0; i < SEG; i++) {
    const p = (k: number, x: number, r: number): V => v(x, Math.cos((k / SEG) * Math.PI * 2) * r, Math.sin((k / SEG) * Math.PI * 2) * r);
    m.quad([p(i, 0.108, 0.2), p(i, 0.03, 0.194), p(i + 1, 0.108, 0.2), p(i + 1, 0.03, 0.194)], null, v(0.07, Math.cos(at0(i)), Math.sin(at0(i))), shade);
  }
  // Spokes.
  const spoke = (angle: number, inner: number, outer: number, sweep = 0) => {
    const shape = (r: number, half: number, a: number): [number, number] => [Math.cos(a) * r - Math.sin(a) * half, Math.sin(a) * r + Math.cos(a) * half];
    const pts = [shape(0.05, -inner, angle), shape(0.205, -outer, angle + sweep), shape(0.205, outer, angle + sweep), shape(0.05, inner, angle)];
    // prism() extrudes a (z, y) outline across x, which is exactly a spoke.
    m.prism(pts.map(([a, b]) => [a, b]), 0.062, 0.098, shade, wheel);
  };
  const ring = (n: number, fn: (a: number) => void) => {
    for (let i = 0; i < n; i++) fn((i / n) * Math.PI * 2);
  };
  if (spec.rim === 'rally') ring(7, (a) => spoke(a, 0.024, 0.04));
  if (spec.rim === 'six') ring(6, (a) => spoke(a, 0.022, 0.034));
  if (spec.rim === 'five') ring(5, (a) => spoke(a, 0.036, 0.042));
  if (spec.rim === 'ten') ring(10, (a) => spoke(a, 0.012, 0.016));
  if (spec.rim === 'twinFive') ring(5, (a) => { spoke(a - 0.08, 0.013, 0.015, -0.17); spoke(a + 0.08, 0.013, 0.015, 0.17); });
  if (spec.rim === 'mesh') {
    ring(9, (a) => { spoke(a, 0.008, 0.008, 0.3); spoke(a, 0.008, 0.008, -0.3); });
  }
  if (spec.rim === 'steel') {
    m.add(face(new THREE.RingGeometry(0.07, 0.205, SEG), 0.09), wheel);
    ring(8, (a) => m.add(face(new THREE.CircleGeometry(0.033, low ? 6 : 10), 0.093).translate(0, Math.sin(a) * 0.14, Math.cos(a) * 0.14), 0x141416));
  }
  m.add(new THREE.CylinderGeometry(0.062, 0.07, 0.05, low ? 8 : 14).rotateZ(-Math.PI / 2).translate(0.09, 0, 0), wheel);
  m.add(face(new THREE.CircleGeometry(0.028, low ? 6 : 10), 0.117), spec.colors.second);
  if (!low) ring(5, (a) => m.add(face(new THREE.CircleGeometry(0.008, 6), 0.117).translate(0, Math.sin(a) * 0.046, Math.cos(a) * 0.046), 0x303036));

  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(m.pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(m.col, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(m.uv, 2));
  // Wide gravel rubber that fills the arch.
  g.scale(1.18, spec.tyre ?? 1, spec.tyre ?? 1);
  g.computeVertexNormals();
  return g;
}

// ------------------------------------------------------------------ car

export class CarModel {
  readonly spec: CarSpec;
  /** The tip of the tailpipe, in body space. */
  readonly exhaust = new THREE.Vector3();
  /** Every tailpipe mouth, on a car with more than one. */
  pipes?: THREE.Vector3[];
  /** Where a hurt engine smokes from, in body space. */
  readonly smokeVent = new THREE.Vector3();
  body = new THREE.Group();
  wheels: THREE.Group[] = [];
  root = new THREE.Group();
  shadow: THREE.Mesh | null = null;
  /** Panels by name, each with its pivot at its own centre. */
  parts: Partial<Record<PartName, THREE.Mesh>> = {};
  private spinQ = new THREE.Quaternion();
  private steerQ = new THREE.Quaternion();
  private axisX = new THREE.Vector3(1, 0, 0);
  private axisY = new THREE.Vector3(0, 1, 0);
  /** Left and right lamp glows, and whether each bulb still works. */
  private head: (THREE.Mesh | null)[] = [];
  private tail: (THREE.Mesh | null)[] = [];
  /** Tail glow geometry: bright for the brake lights, dim for the night running lights. */
  private tailBright: (THREE.BufferGeometry | null)[] = [];
  private tailDim: (THREE.BufferGeometry | null)[] = [];
  private working = [true, true, true, true];
  private lit = false;
  private stopping = false;

  /** The painted atlas, and the racing number on it. */
  private readonly paint: THREE.CanvasTexture;
  private number: number;

  /** Paints another racing number on the car (the player's pick). */
  setNumber(n: number): void {
    if (n === this.number) return;
    this.number = n;
    this.paint.image = carTexture({ ...this.spec, number: n }, extentsOf(this.spec)).image;
    this.paint.needsUpdate = true;
  }

  constructor(spec: CarSpec) {
    this.spec = spec;
    const ext = extentsOf(spec);
    this.exhaust.set(-0.4, -0.31, ext.zMin - 0.1);
    // Out from under the bonnet, the vents behind the seats, or the tail's grille.
    const smokeZ = spec.engine === 'rear' ? ext.zMin + 0.3 : spec.engine === 'mid' ? -0.95 : 1.6;
    this.smokeVent.set(0, spec.engine ? section(spec, smokeZ).deck + 0.05 : 0.35, smokeZ);
    // Satin paint: a soft likeness of sky and ground on it, sharp only when wet (carSkin.ts).
    this.number = spec.number;
    this.paint = carTexture(spec, ext);
    // A single deep colour wants a harder shine than a stickered rally car.
    const mat = retroMaterial({ map: this.paint, texGain: 1, spec: spec.coach ? 0.32 : 0.12, gloss: spec.coach ? 34 : 24, car: 'paint' });
    // Nearly opaque smoked glass: the crew are only a hint behind it.
    const glassMat = retroMaterial({ map: glassTexture(), texGain: 1, opacity: 0.9, car: 'glass' });

    const meshers = new Map<PartName, Mesher>();
    const glassers = new Map<PartName, Mesher>();
    const pick = (map: Map<PartName, Mesher>) => (name: PartName) => {
      let m = map.get(name);
      if (!m) map.set(name, (m = new Mesher(BLANK)));
      return m;
    };
    // ULTRA LOW (read once: the car is rebuilt when the setting changes).
    const low = halfTextures();
    const ctx: Ctx = { spec, ext, to: mapping(ext), get: pick(meshers), low };
    const glass = pick(glassers);

    const attach = (name: PartName, m: Mesher, material: THREE.Material, crease: number) => {
      if (m.empty) return;
      const { geo, pivot } = m.build(crease);
      const mesh = new THREE.Mesh(geo, material);
      mesh.position.copy(pivot);
      mesh.name = name;
      this.parts[name] = mesh;
      this.body.add(mesh);
    };

    let coach: Built | null = null;
    if (spec.coach) coach = buildHayate({ c: ctx, glass, painted });
    else {
      buildBody(ctx);
      buildGreenhouse(ctx, glass);
    }
    // (A sculpted body keeps its creases sharper.)
    for (const [name, m] of meshers) attach(name, m, mat, coach ? 0.72 : 0.6);
    for (const name of INNER) if (this.parts[name]) this.parts[name]!.visible = false;
    const panelled = new Map(meshers);
    for (const [name, m] of glassers) {
      attach(name, m, glassMat, 0.6);
      this.parts[name]!.renderOrder = 2;
    }
    meshers.clear();

    // Everything bolted on is placed on the finished bodywork by casting rays at it.
    this.body.updateMatrixWorld(true);
    const panels = [this.parts.shell, this.parts.bonnet, this.parts.bumperF, this.parts.bumperR, this.parts.windscreen].filter((p): p is THREE.Mesh => !!p);
    const ray = new THREE.Raycaster();
    const surface = (x: number, y: number, z: number, dir: V): V | null => {
      // `x, y, z` is a point outside the car; the coordinate along `dir` sets the ray start.
      ray.set(v(x, y, z), dir);
      return ray.intersectObjects(panels, false)[0]?.point ?? null;
    };

    buildInterior(ctx);
    if (!coach) {
      buildWing(ctx);
      buildMirror(ctx, 1);
      buildMirror(ctx, -1);
      buildTrim(ctx, surface);
      buildFlaps(ctx);
    }
    // ULTRA LOW: one flat painted panel instead of the modelled gear (and no swinging arms).
    if (low) {
      const m = new Mesher(BLANK);
      buildFlatUnderside(m, ext);
      attach('under', m, retroMaterial({ map: flatUndersideTexture(spec, ext), texGain: 1, spec: 0.06, gloss: 16, car: 'under' }), 0.6);
    } else buildUnderside(ctx.get('under'), spec, ext);
    const both = (outline: P2[]) => [outline, outline.map(([x, y]): P2 => [-x, y]).reverse()];
    decals(ctx.get('lensF'), ctx, spec.face.head.flatMap(both), 1, surface);
    if (spec.headPods) buildHeadlamps(ctx, surface);
    for (const opening of spec.face.grille) {
      const low = Math.max(...opening.map((p) => p[1])) < spec.bumperF + 0.02;
      decals(ctx.get(low ? 'fitF' : 'lensF'), ctx, [opening], 1, surface);
    }
    if (spec.tailBand) buildTailBand(ctx, surface);
    else if (!coach) decals(ctx.get('lensR'), ctx, both(spec.face.tail), -1, surface);
    for (const [name, m] of meshers) attach(name, m, mat, 0.75);
    // The lenses lie on the paint: fine enough to crumple with it.
    for (const name of ['lensF', 'lensR'] as const) {
      const lens = this.parts[name];
      if (lens) lens.geometry = refine(lens.geometry, LAMP_EDGE);
    }

    const lampMat = retroMaterial({ unlit: true });
    const glow = (name: PartName, g: THREE.BufferGeometry | null) => {
      if (!g) return null;
      const mesh = new THREE.Mesh(g, lampMat);
      mesh.visible = false;
      mesh.name = name;
      this.parts[name] = mesh;
      this.body.add(mesh);
      return mesh;
    };
    const headGlow = (s: number) => (coach ? coach.head[s > 0 ? 0 : 1] : spec.headPods ? tint(lampSkin(spec.headPods, s, 0, 0.85, 0.042, surface), 0xfff4c8) : lampGlow(spec.face.head, s, 1, 0xfff4c8, surface));
    const fine = (g: THREE.BufferGeometry | null) => g && refine(g, LAMP_EDGE);
    this.head = [glow('headL', fine(headGlow(1))), glow('headR', fine(headGlow(-1)))];
    const tailGlow = (s: number, hex: number) => {
      if (coach) return (hex === bright ? coach.tailBright : coach.tailDim)[s > 0 ? 0 : 1];
      const band = spec.tailBand;
      return band ? tint(tailBand(ctx, s, band.y0, band.y1, 0.027, surface), hex) : lampGlow([spec.face.tail], s, -1, hex, surface);
    };
    // A wraparound strip stays clearly lit with the lights on, not only under braking.
    const [bright, dim] = spec.tailBand || coach ? [0xff4330, 0xd8201a] : [0xff3020, 0x8a1208];
    this.tailBright = [fine(tailGlow(1, bright)), fine(tailGlow(-1, bright))];
    this.tailDim = [fine(tailGlow(1, dim)), fine(tailGlow(-1, dim))];
    // One shape in two colours: a crash that bends one bends the other.
    this.tailDim.forEach((g, i) => {
      const from = this.tailBright[i];
      if (g && from) for (const n of ['position', 'normal']) g.setAttribute(n, from.getAttribute(n));
    });
    this.tail = [glow('tailL', this.tailBright[0]), glow('tailR', this.tailBright[1])];
    // ULTRA LOW: fewer draw calls, by joining meshes that always stay together.
    // Done last, as the rays above are cast at the panels as first built.
    if (low)
      for (const [from, into] of [['trim', 'shell'], ['fitF', 'bumperF'], ['fitR', 'bumperR']] as const) {
        const add = meshers.get(from);
        const base = panelled.get(into);
        const extra = this.parts[from];
        const mesh = this.parts[into];
        if (!add || !base || !extra || !mesh) continue;
        base.pos = base.pos.concat(add.pos);
        base.col = base.col.concat(add.col);
        base.uv = base.uv.concat(add.uv);
        const { geo, pivot } = base.build(0.65);
        mesh.geometry.dispose();
        mesh.geometry = geo;
        mesh.position.copy(pivot);
        extra.removeFromParent();
        extra.geometry.dispose();
        delete this.parts[from];
      }
    // A lifted body: everything on it moves up, the wheels and arms stay.
    const lift = spec.lift ?? 0;
    for (const part of this.body.children) part.position.y += lift;
    this.exhaust.y += lift;
    if (spec.engine) this.smokeVent.y += lift;
    if (coach) {
      this.exhaust.copy(coach.exhaust);
      this.pipes = coach.pipes;
      this.popAngle = coach.popAngle;
      for (const { name, hinge } of coach.pops) {
        const mesh = this.parts[name];
        if (mesh) this.pops.push({ mesh, at: mesh.position.clone(), hinge });
      }
    }
    this.root.add(this.body);

    // Wheels: one geometry, turned round for the right-hand side.
    const left = coach ? hayateWheel(low, spec.colors.wheel) : wheelGeometry(spec, low);
    const right = left.clone().rotateY(Math.PI);
    const wheelMat = retroMaterial({ spec: 0.14, gloss: 30, car: 'metal' });
    for (let i = 0; i < 4; i++) {
      const g = new THREE.Group();
      g.add(new THREE.Mesh(i % 2 ? right : left, wheelMat));
      this.wheels.push(g);
      this.root.add(g);
    }

    // Suspension arms, one per corner, swinging with the wheels.
    for (let i = 0; i < (low ? 0 : 4); i++) {
      const side = i % 2 ? -1 : 1;
      const m = new Mesher(BLANK);
      buildArm(m, spec, side, i >= 2 || !spec.rearDrive);
      const { geo, pivot } = m.build(0.75);
      geo.translate(pivot.x, pivot.y, pivot.z);
      const arm = new THREE.Mesh(geo, mat);
      arm.position.set(ARM_X * side, ARM_Y, WHEEL_Z[i < 2 ? 0 : 1]);
      this.arms.push(arm);
      this.body.add(arm);
    }

    // Drop shadow.
    this.contact = new CarShadow(ext.zMin, ext.zMax);
    this.shadow = this.contact.mesh;
    this.root.add(this.shadow);
    // The car draws after its shadow (order 1), glass after the rest of the car.
    this.root.traverse((o) => {
      if (o !== this.shadow) o.renderOrder = o.renderOrder === 2 ? 3 : 2;
    });
  }
  private contact: CarShadow | null = null;
  /** Flip-up lamp pods: where each sits closed, and the line it swings about. */
  private pops: { mesh: THREE.Mesh; at: THREE.Vector3; hinge: THREE.Vector3 }[] = [];
  private popAngle = 0;
  /** Where the pods are now, and when `update` last ran (they only swing while it does). */
  private popNow = 0;
  private popTick = 0;
  private arms: THREE.Mesh[] = [];
  private hub = new THREE.Vector3();
  private invQ = new THREE.Quaternion();

  private shift = new THREE.Vector3();

  /** A larger tyre has its axle higher, and a wide body sets its wheels further out. */
  private wheelShift(q: THREE.Quaternion, i: number): THREE.Vector3 {
    const out = (this.spec.track ?? 0) * (i % 2 ? -1 : 1);
    return this.shift.set(out, WHEEL_R * ((this.spec.tyre ?? 1) - 1), 0).applyQuaternion(q);
  }

  /** Swings each arm to meet its wheel, wherever the springs have put it. */
  private swingArms(): void {
    this.invQ.copy(this.body.quaternion).invert();
    this.arms.forEach((arm, i) => {
      const y = this.hub.copy(this.wheels[i].position).sub(this.body.position).applyQuaternion(this.invQ).y;
      const travel = Math.min(0.16, Math.max(-0.22, y - WHEEL_Y));
      arm.rotation.z = Math.atan2(travel, ARM_REACH) * (i % 2 ? -1 : 1);
    });
  }

  /** Triangles in the whole car, for the garage readout. */
  get triangles(): number {
    let n = 0;
    this.root.traverse((o) => {
      const g = (o as THREE.Mesh).geometry;
      if (g && o !== this.shadow && ![...this.head, ...this.tail].includes(o as THREE.Mesh)) n += (g.index ? g.index.count : g.getAttribute('position').count) / 3;
    });
    return n;
  }

  /** Moves the pods on towards open or shut, in about a third of a second. */
  private swingPops(): void {
    const now = performance.now();
    const step = (Math.min(50, now - this.popTick) / 350) * Math.abs(this.popAngle);
    this.popTick = now;
    const goal = this.lit ? this.popAngle : 0;
    if (this.popNow === goal) return;
    this.popNow = Math.abs(goal - this.popNow) <= step ? goal : this.popNow + Math.sign(goal - this.popNow) * step;
    this.glowState();
  }

  update(car: { p: THREE.Vector3; q: THREE.Quaternion }, wheels?: Vehicle['wheels']): void {
    if (this.pops.length) this.swingPops();
    this.body.position.copy(car.p);
    this.body.quaternion.copy(car.q);
    if (!wheels) return;
    for (let i = 0; i < 4; i++) {
      const w = wheels[i];
      const g = this.wheels[i];
      g.position.copy(w.wheelPos).add(this.wheelShift(car.q, i));
      this.steerQ.setFromAxisAngle(this.axisY, -w.steer);
      this.spinQ.setFromAxisAngle(this.axisX, w.spin);
      g.quaternion.copy(car.q).multiply(this.steerQ).multiply(this.spinQ);
    }
    this.swingArms();
  }

  /**
   * Lays the shadow on the ground for the car's pose. Call after `update` or
   * `updateRigid`, which place the wheels.
   */
  updateShadow(ground: ShadowGround, p: THREE.Vector3, q: THREE.Quaternion): void {
    this.contact?.update(ground, p, q, this.wheels);
  }

  /** The shadow of a car standing level at the origin (showroom and garage). */
  restShadow(y: number): void {
    const flat: ShadowGround = {
      heightAt: () => y,
      normalAt: (_x, _z, out) => {
        out.x = out.z = 0;
        out.y = 1;
      },
    };
    this.updateShadow(flat, new THREE.Vector3(), new THREE.Quaternion());
  }

  /** For the showroom and garage: wheels at fixed offsets under the body. */
  updateRigid(p: THREE.Vector3, q: THREE.Quaternion, spin: number): void {
    this.body.position.copy(p);
    this.body.quaternion.copy(q);
    for (let i = 0; i < 4; i++) {
      const g = this.wheels[i];
      g.position.set(i % 2 ? -WHEEL_X : WHEEL_X, WHEEL_Y, WHEEL_Z[i < 2 ? 0 : 1]).applyQuaternion(q).add(p).add(this.wheelShift(q, i));
      this.spinQ.setFromAxisAngle(this.axisX, spin);
      g.quaternion.copy(q).multiply(this.spinQ);
    }
    this.swingArms();
  }

  set lightsOn(on: boolean) {
    this.lit = on;
    this.glowState();
  }

  get braking(): boolean {
    return this.stopping;
  }

  set braking(on: boolean) {
    this.stopping = on;
    this.glowState();
  }

  /** Which bulbs survive: headlamp left/right, tail lamp left/right. */
  setLamps(headL: boolean, headR: boolean, tailL: boolean, tailR: boolean): void {
    this.working = [headL, headR, tailL, tailR];
    this.glowState();
  }

  private glowState(): void {
    const goal = this.lit ? this.popAngle : 0;
    // A car nobody is animating (the showroom) has them there at once.
    if (performance.now() - this.popTick > 250) this.popNow = goal;
    const open = this.popNow;
    for (const { mesh, at, hinge } of this.pops) {
      mesh.position.copy(at).sub(hinge).applyAxisAngle(this.axisX, open).add(hinge);
      mesh.rotation.x = open;
    }
    // The glow is shaped for open pods, so it waits for them.
    this.head.forEach((m, i) => m && (m.visible = this.lit && this.working[i] && open === goal));
    // Tail lamps: dim whenever the lights are on, bright under braking.
    this.tail.forEach((m, i) => {
      if (!m) return;
      m.visible = (this.stopping || this.lit) && this.working[i + 2];
      const g = this.stopping ? this.tailBright[i] : this.tailDim[i];
      if (g && m.geometry !== g) m.geometry = g;
    });
  }
}


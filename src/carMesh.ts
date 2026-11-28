// An original late-90s / early-00s style rally sedan: lofted body with
// tucked sills under flared arches, a tall rear wing, bonnet scoop, roof vent,
// mudflaps, multi-spoke wheels and painted-on livery bands. Glossy paint
// reflects the sky. Car local axes: +x left, +y up, +z forward; origin at
// the centre of mass.

import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { colorGeo } from './stageMesh';
import { retroMaterial } from './retro';
import type { Vehicle } from './vehicle';
import type { Track as Stage } from './stage';
import { blobTexture } from './textures';

export interface CarLivery {
  body: number;
  stripe: number;
  accent: number;
  roof?: number;
  wheel?: number;
  pattern?: 'sweep' | 'band' | 'split';
  number?: number;
}

export const LIVERIES: CarLivery[] = [
  { body: 0xf2efe6, stripe: 0xc8202a, accent: 0x1f3c8a, roof: 0xf2efe6, wheel: 0xe8e8e8, pattern: 'sweep', number: 4 },
  { body: 0x1f3c8a, stripe: 0xf2c21a, accent: 0xf2efe6, roof: 0x1f3c8a, wheel: 0xd8b040, pattern: 'band', number: 7 },
  { body: 0x2e7a44, stripe: 0xf2efe6, accent: 0x111111, roof: 0xf2efe6, wheel: 0xe8e8e8, pattern: 'split', number: 2 },
];

// ------------------------------------------------------------------ geometry helpers

type Pt = [number, number];

/** Averages normals across faces that meet at a shallow angle (crease shading). */
function smoothNormals(geo: THREE.BufferGeometry, creaseCos = 0.55): void {
  const pos = geo.getAttribute('position');
  const n = pos.count;
  const fn = new Float32Array(n * 3);
  const a = new THREE.Vector3();
  const b = new THREE.Vector3();
  const c = new THREE.Vector3();
  for (let i = 0; i < n; i += 3) {
    a.fromBufferAttribute(pos, i);
    b.fromBufferAttribute(pos, i + 1);
    c.fromBufferAttribute(pos, i + 2);
    b.sub(a);
    c.sub(a);
    b.cross(c).normalize();
    for (let k = 0; k < 3; k++) fn.set([b.x, b.y, b.z], (i + k) * 3);
  }
  const groups = new Map<string, number[]>();
  for (let i = 0; i < n; i++) {
    const key = `${Math.round(pos.getX(i) * 500)},${Math.round(pos.getY(i) * 500)},${Math.round(pos.getZ(i) * 500)}`;
    let g = groups.get(key);
    if (!g) groups.set(key, (g = []));
    g.push(i);
  }
  const out = new Float32Array(n * 3);
  for (const g of groups.values())
    for (const i of g) {
      let x = 0;
      let y = 0;
      let z = 0;
      for (const j of g) {
        const d = fn[i * 3] * fn[j * 3] + fn[i * 3 + 1] * fn[j * 3 + 1] + fn[i * 3 + 2] * fn[j * 3 + 2];
        if (d < creaseCos) continue;
        x += fn[j * 3];
        y += fn[j * 3 + 1];
        z += fn[j * 3 + 2];
      }
      const l = Math.hypot(x, y, z) || 1;
      out.set([x / l, y / l, z / l], i * 3);
    }
  geo.setAttribute('normal', new THREE.BufferAttribute(out, 3));
}

class Builder {
  pos: number[] = [];
  col: number[] = [];
  private c = new THREE.Color();
  tri(a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3, hex: number, out?: THREE.Vector3): void {
    if (out) {
      // Flip so the face points away from `out` (a point inside the shape).
      const n = new THREE.Vector3().subVectors(b, a).cross(new THREE.Vector3().subVectors(c, a));
      const m = new THREE.Vector3().addVectors(a, b).add(c).divideScalar(3).sub(out);
      if (n.dot(m) < 0) [b, c] = [c, b];
    }
    this.pos.push(a.x, a.y, a.z, b.x, b.y, b.z, c.x, c.y, c.z);
    this.c.set(hex);
    for (let k = 0; k < 3; k++) this.col.push(this.c.r, this.c.g, this.c.b);
  }
  quad(a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3, d: THREE.Vector3, hex: number, out?: THREE.Vector3): void {
    this.tri(a, b, c, hex, out);
    this.tri(b, d, c, hex, out);
  }
  geometry(smooth = 0.55): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array((this.pos.length / 3) * 2), 2));
    smoothNormals(g, smooth);
    return g;
  }
}

interface Station {
  z: number;
  ring: Pt[]; // right half, bottom centre → top centre
}

/** Lofts mirrored rings along z. `colorOf` paints each face (livery bands). */
function loft(bd: Builder, st: Station[], colorOf: (seg: number, z: number, x: number, y: number) => number, caps: boolean, centreY: number): void {
  const v = (p: Pt, z: number, s: number) => new THREE.Vector3(p[0] * s, p[1], z);
  for (let i = 0; i < st.length - 1; i++) {
    const A = st[i];
    const B = st[i + 1];
    const zm = (A.z + B.z) / 2;
    for (let k = 0; k < A.ring.length - 1; k++) {
      const xm = (A.ring[k][0] + A.ring[k + 1][0] + B.ring[k][0] + B.ring[k + 1][0]) / 4;
      const ym = (A.ring[k][1] + A.ring[k + 1][1] + B.ring[k][1] + B.ring[k + 1][1]) / 4;
      const hex = colorOf(k, zm, xm, ym);
      for (const s of [1, -1]) {
        const inside = new THREE.Vector3(0, centreY, zm);
        bd.quad(v(A.ring[k], A.z, s), v(A.ring[k + 1], A.z, s), v(B.ring[k], B.z, s), v(B.ring[k + 1], B.z, s), hex, inside);
      }
    }
  }
  if (!caps) return;
  for (const [S, dz] of [
    [st[0], -1],
    [st[st.length - 1], 1],
  ] as const) {
    const centre = new THREE.Vector3(0, S.ring.reduce((a, p) => a + p[1], 0) / S.ring.length, S.z);
    const inside = centre.clone().setZ(S.z - dz);
    for (let k = 0; k < S.ring.length - 1; k++)
      for (const s of [1, -1]) {
        const ym = (S.ring[k][1] + S.ring[k + 1][1]) / 2;
        bd.tri(centre, v(S.ring[k], S.z, s), v(S.ring[k + 1], S.z, s), colorOf(-1, S.z, Math.abs(S.ring[k][0]), ym), inside);
      }
  }
}

/** Inserts linearly interpolated stations so painted bands have enough faces. */
function densify(st: Station[], maxStep: number): Station[] {
  const out: Station[] = [];
  for (let i = 0; i < st.length - 1; i++) {
    const a = st[i];
    const b = st[i + 1];
    const n = Math.max(1, Math.ceil((b.z - a.z) / maxStep));
    for (let k = 0; k < n; k++) {
      const t = k / n;
      out.push({ z: a.z + (b.z - a.z) * t, ring: a.ring.map((p, j) => [p[0] + (b.ring[j][0] - p[0]) * t, p[1] + (b.ring[j][1] - p[1]) * t]) });
    }
  }
  out.push(st[st.length - 1]);
  return out;
}

// Body stations: z, sill y, shoulder y, deck y (bonnet/boot top), shoulder half-width, sill half-width.
const BODY_KEYS: [number, number, number, number, number, number][] = [
  [-2.14, -0.2, 0.12, 0.2, 0.78, 0.74],
  [-2.06, -0.3, 0.2, 0.33, 0.86, 0.84],
  [-1.8, -0.34, 0.22, 0.36, 0.88, 0.86],
  [-1.7, -0.34, 0.22, 0.355, 0.885, 0.86],
  [-1.62, -0.34, 0.22, 0.35, 0.885, 0.56],
  [-1.38, -0.34, 0.215, 0.3, 0.89, 0.56],
  [-0.88, -0.34, 0.205, 0.26, 0.89, 0.56],
  [-0.8, -0.34, 0.2, 0.26, 0.89, 0.87],
  [0.82, -0.34, 0.2, 0.26, 0.89, 0.87],
  [0.9, -0.34, 0.2, 0.27, 0.89, 0.56],
  [0.98, -0.34, 0.2, 0.28, 0.885, 0.56],
  [1.64, -0.33, 0.17, 0.215, 0.875, 0.56],
  [1.72, -0.32, 0.16, 0.205, 0.87, 0.85],
  [1.95, -0.3, 0.1, 0.15, 0.85, 0.83],
  [2.06, -0.27, 0.04, 0.1, 0.82, 0.8],
  [2.14, -0.22, -0.01, 0.05, 0.76, 0.74],
];

function bodyRing(yb: number, ys: number, yt: number, w: number, wl: number): Pt[] {
  const y1 = yb + 0.1;
  const side = [0.4, 0.75].map((t): Pt => [wl + (w - wl) * Math.pow(t, 0.7), y1 + (ys - y1) * t]);
  return [
    [0, yb],
    [wl * 0.9, yb],
    [wl, y1],
    ...side,
    [w, ys],
    [w * 0.92, ys + (yt - ys) * 0.65],
    [w * 0.7, yt - 0.004],
    [w * 0.4, yt + 0.004],
    [w * 0.26, yt + 0.007],
    [w * 0.12, yt + 0.009],
    [0, yt + 0.01],
  ];
}

// Cabin: belt → roof edge → roof centre. z, roof y, roof half-width.
const CABIN_KEYS: [number, number, number][] = [
  [-1.4, 0.3, 0.82],
  [-0.82, 0.8, 0.64],
  [-0.3, 0.83, 0.65],
  [-0.2, 0.83, 0.65],
  [0.28, 0.82, 0.64],
  [0.98, 0.29, 0.82],
];

function cabinRing(z: number, yRoof: number, wR: number): Pt[] {
  const yBelt = z < -1.38 ? 0.3 : z < 0.98 ? 0.26 + Math.max(0, (-1.0 - z) * 0.1) : 0.28;
  return [
    [0.84, yBelt],
    [wR, yRoof],
    [wR * 0.86, yRoof + 0.018],
    [wR * 0.45, yRoof + 0.035],
    [0, yRoof + 0.04],
  ];
}

/** Number roundel for doors and roof. */
function numberTexture(n: number, accent: number): THREE.Texture {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#' + new THREE.Color(accent).getHexString();
  ctx.fillRect(0, 0, 64, 64);
  ctx.fillStyle = '#f6f4ee';
  ctx.beginPath();
  ctx.roundRect(4, 4, 56, 56, 10);
  ctx.fill();
  ctx.fillStyle = '#111';
  ctx.font = 'bold 44px Impact, "Arial Black", sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(String(n), 32, 35);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.NoColorSpace;
  t.anisotropy = 4;
  return t;
}

/** Multi-spoke rally rim: white spokes (tinted per livery) over dark gaps. */
function rimTexture(): THREE.Texture {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#1a1a1c';
  ctx.fillRect(0, 0, 64, 64);
  ctx.translate(32, 32);
  ctx.fillStyle = '#e8e8e8';
  ctx.beginPath();
  ctx.arc(0, 0, 31, 0, Math.PI * 2);
  ctx.arc(0, 0, 26, 0, Math.PI * 2, true);
  ctx.fill();
  for (let k = 0; k < 6; k++) {
    ctx.save();
    ctx.rotate((k * Math.PI) / 3);
    ctx.fillStyle = '#e8e8e8';
    ctx.beginPath();
    ctx.moveTo(-3, 0);
    ctx.lineTo(-6.5, -27);
    ctx.lineTo(6.5, -27);
    ctx.lineTo(3, 0);
    ctx.fill();
    ctx.restore();
  }
  ctx.fillStyle = '#c8c8c8';
  ctx.beginPath();
  ctx.arc(0, 0, 9, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#555';
  for (let k = 0; k < 5; k++) {
    const a = (k * Math.PI * 2) / 5;
    ctx.fillRect(Math.cos(a) * 5.5 - 1, Math.sin(a) * 5.5 - 1, 2, 2);
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.NoColorSpace;
  return t;
}

export class CarMesh {
  body = new THREE.Group();
  wheels: THREE.Group[] = [];
  root = new THREE.Group();
  shadow: THREE.Mesh | null = null;
  private spinQ = new THREE.Quaternion();
  private steerQ = new THREE.Quaternion();
  private axisX = new THREE.Vector3(1, 0, 0);
  private axisY = new THREE.Vector3(0, 1, 0);
  private lights: THREE.Mesh;
  private brakeGlow: THREE.Mesh;

  constructor(livery: CarLivery, opacity = 1) {
    const L = livery;
    const roof = L.roof ?? L.body;
    const glass = 0x141c26;
    const dark = 0x1c1c20;
    const pattern = L.pattern ?? 'sweep';

    // ---- painted livery: colour of a body face from its position
    const paint = (z: number, x: number, y: number, top: boolean): number => {
      if (top) {
        if (pattern === 'sweep' && Math.abs(x) > 0.1 && Math.abs(x) < 0.24 && z > 0.9) return L.stripe;
        if (pattern === 'split' && z > 1.2) return L.stripe;
        if (pattern === 'band' && Math.abs(x) < 0.16 && z > 0.9) return L.stripe;
        return L.body;
      }
      if (pattern === 'sweep') {
        const line = -0.18 + (2.1 - z) * 0.11;
        if (Math.abs(y - line) < 0.055) return L.stripe;
        if (Math.abs(y - line - 0.085) < 0.022) return L.accent;
      } else if (pattern === 'band') {
        const line = -0.06 + Math.sin(z * 1.3) * 0.04;
        if (y < line) return L.stripe;
        if (y < line + 0.035) return L.accent;
      } else {
        const edge = 0.35 - (y + 0.3) * 1.4;
        if (z > edge + 0.07) return L.stripe;
        if (z > edge) return L.accent;
      }
      return L.body;
    };

    const bd = new Builder();
    // Lower body
    const bodySt = densify(
      BODY_KEYS.map(([z, yb, ys, yt, w, wl]) => ({ z, ring: bodyRing(yb, ys, yt, w, wl) })),
      0.12,
    );
    loft(
      bd,
      bodySt,
      (seg, z, x, y) => {
        if (seg === 0 || seg === 1) return dark; // underside and sill
        if (seg === -1) {
          // End caps: bumpers
          if (y < -0.05) return dark;
          return z > 0 ? L.body : paint(z, x, y, false);
        }
        if (y < -0.24 && (z < -1.95 || z > 1.95)) return dark; // lower bumper lips
        return paint(z, x, y, seg >= 6);
      },
      true,
      0,
    );
    // Cabin / greenhouse
    const cabSt = densify(
      CABIN_KEYS.map(([z, yr, wr]) => ({ z, ring: cabinRing(z, yr, wr) })),
      0.1,
    );
    loft(
      bd,
      cabSt,
      (seg, z) => {
        const pillarB = z > -0.32 && z < -0.18;
        if (seg === 0) {
          if (z < -0.86 || pillarB) return L.body; // C and B pillars
          return glass;
        }
        if (seg === 1) return roof; // roof rails / A pillars
        // Windscreen and rear window, with a sun strip at the top of the screen.
        if (z > 0.28) return z < 0.4 ? L.accent : glass;
        if (z < -0.82) return glass;
        return roof;
      },
      false,
      0.3,
    );

    // Wheel arches with flared lips and dark liners.
    for (const wz of [1.27, -1.25]) {
      for (const s of [1, -1]) {
        const cy = -0.25;
        const rIn = 0.43;
        const rOut = 0.52;
        const xin = 0.6;
        const xmid = 0.86;
        const xout = 0.96;
        const N = 10;
        for (let k = 0; k < N; k++) {
          const a0 = (k / N) * Math.PI;
          const a1 = ((k + 1) / N) * Math.PI;
          const P = (x: number, r: number, a: number) => new THREE.Vector3(x * s, cy + Math.sin(a) * r, wz + Math.cos(a) * r);
          const centre = new THREE.Vector3(xmid * s, cy, wz);
          // Outer lip face (looking sideways)
          bd.quad(P(xout, rIn, a0), P(xout, rIn, a1), P(xout - 0.02, rOut, a0), P(xout - 0.02, rOut, a1), paint(wz, xout, cy + rOut * Math.sin((a0 + a1) / 2), false), new THREE.Vector3(0, cy, wz));
          // Top of the flare
          bd.quad(P(xmid, rOut + 0.02, a0), P(xmid, rOut + 0.02, a1), P(xout - 0.02, rOut, a0), P(xout - 0.02, rOut, a1), paint(wz, xout, cy + rOut, true), centre.clone().setY(cy - 1));
          // Liner
          bd.quad(P(xin, rIn, a0), P(xin, rIn, a1), P(xout, rIn, a0), P(xout, rIn, a1), 0x0e0e10, new THREE.Vector3(0.75 * s, cy + 2, wz));
        }
      }
    }

    // ---- bolt-on parts (boxes)
    const parts: THREE.BufferGeometry[] = [bd.geometry()];
    const box = (w: number, h: number, l: number, x: number, y: number, z: number, c: number, rx = 0) => {
      const g = new THREE.BoxGeometry(w, h, l);
      if (rx) g.rotateX(rx);
      parts.push(colorGeo(g.translate(x, y, z), c));
    };
    // Rear wing: struts, blade, end plates
    for (const s of [1, -1]) {
      box(0.05, 0.24, 0.16, 0.52 * s, 0.47, -1.92, dark);
      box(0.025, 0.2, 0.44, 0.8 * s, 0.6, -1.98, L.accent);
    }
    box(1.6, 0.05, 0.36, 0, 0.6, -1.98, L.accent, -0.12);
    box(1.6, 0.03, 0.08, 0, 0.64, -2.14, L.stripe, -0.3); // gurney lip
    // Bonnet scoop and vents
    box(0.46, 0.06, 0.34, 0, 0.24, 1.42, L.body, 0.06);
    box(0.4, 0.04, 0.03, 0, 0.25, 1.6, dark);
    for (const s of [1, -1]) box(0.22, 0.012, 0.3, 0.45 * s, 0.215, 1.62, dark, 0.08);
    // Roof vent and aerial
    box(0.28, 0.06, 0.26, 0, 0.87, 0.12, roof);
    box(0.22, 0.035, 0.02, 0, 0.875, 0.25, dark);
    box(0.015, 0.4, 0.015, -0.25, 1.05, -0.7, dark);
    // Mirrors
    for (const s of [1, -1]) {
      box(0.07, 0.04, 0.06, 0.88 * s, 0.33, 0.82, dark);
      box(0.12, 0.1, 0.07, 0.95 * s, 0.37, 0.8, L.body);
    }
    // Front: intake, grille, number plate, tow strap
    box(1.1, 0.16, 0.04, 0, -0.14, 2.135, dark);
    box(0.9, 0.08, 0.03, 0, 0.02, 2.1, dark);
    box(0.4, 0.1, 0.02, 0, -0.04, 2.14, 0xf2f2f2);
    box(0.06, 0.1, 0.02, 0.62, -0.2, 2.15, 0xd82020);
    // Rear: diffuser, number plate, exhaust, tow strap
    box(1.3, 0.1, 0.06, 0, -0.27, -2.12, dark);
    box(0.4, 0.11, 0.02, 0, 0.0, -2.145, 0xf2f2f2);
    parts.push(colorGeo(new THREE.CylinderGeometry(0.05, 0.05, 0.2, 8).rotateX(Math.PI / 2).translate(-0.48, -0.3, -2.12), 0x555558));
    box(0.06, 0.1, 0.02, -0.62, -0.18, -2.15, 0xf2c21a);
    // Mudflaps behind each wheel
    for (const wz of [1.27, -1.25])
      for (const s of [1, -1]) box(0.34, 0.3, 0.02, 0.76 * s, -0.42, wz - 0.5, wz < 0 ? L.stripe : dark);
    // Lamps (lit lenses when off)
    for (const s of [1, -1]) {
      box(0.3, 0.12, 0.03, 0.56 * s, 0.04, 2.075, 0xc8ccd0);
      parts.push(colorGeo(new THREE.CylinderGeometry(0.075, 0.075, 0.05, 10).rotateX(Math.PI / 2).translate(0.38 * s, -0.12, 2.14), 0xd8dce0));
      box(0.32, 0.1, 0.03, 0.6 * s, 0.17, -2.11, 0x6a1010);
    }
    const geo = mergeGeometries(parts)!;
    const paintMat = retroMaterial({ opacity, reflect: 0.55, spec: 1.1, gloss: 90 });
    this.body.add(new THREE.Mesh(geo, paintMat));

    // Door and roof numbers
    const numTex = numberTexture(L.number ?? 1, L.accent);
    const decals: THREE.BufferGeometry[] = [];
    for (const s of [1, -1])
      decals.push(colorGeo(new THREE.PlaneGeometry(0.46, 0.34).rotateY((s * Math.PI) / 2).translate(0.9 * s, 0.0, -0.15), 0xffffff));
    decals.push(colorGeo(new THREE.PlaneGeometry(0.42, 0.42).rotateX(-Math.PI / 2).rotateY(Math.PI).translate(0, 0.875, -0.45), 0xffffff));
    this.body.add(new THREE.Mesh(mergeGeometries(decals)!, retroMaterial({ map: numTex, texGain: 1, opacity, reflect: 0.3, spec: 0.8, gloss: 90 })));

    // Glowing lamps (night) and brake lights
    const lampMat = retroMaterial({ unlit: true, opacity });
    const lampGeo = mergeGeometries([
      colorGeo(new THREE.BoxGeometry(0.3, 0.12, 0.04).translate(0.56, 0.04, 2.085), 0xfff6d0),
      colorGeo(new THREE.BoxGeometry(0.3, 0.12, 0.04).translate(-0.56, 0.04, 2.085), 0xfff6d0),
      colorGeo(new THREE.CylinderGeometry(0.075, 0.075, 0.06, 10).rotateX(Math.PI / 2).translate(0.38, -0.12, 2.15), 0xfff6d0),
      colorGeo(new THREE.CylinderGeometry(0.075, 0.075, 0.06, 10).rotateX(Math.PI / 2).translate(-0.38, -0.12, 2.15), 0xfff6d0),
    ])!;
    this.lights = new THREE.Mesh(lampGeo, lampMat);
    this.lights.visible = false;
    this.body.add(this.lights);
    const brakeGeo = mergeGeometries([
      colorGeo(new THREE.BoxGeometry(0.32, 0.1, 0.03).translate(0.6, 0.17, -2.12), 0xff2a1a),
      colorGeo(new THREE.BoxGeometry(0.32, 0.1, 0.03).translate(-0.6, 0.17, -2.12), 0xff2a1a),
    ])!;
    this.brakeGlow = new THREE.Mesh(brakeGeo, retroMaterial({ unlit: true, opacity }));
    this.brakeGlow.visible = false;
    this.body.add(this.brakeGlow);
    this.root.add(this.body);

    // Wheels: chunky gravel tyre plus textured multi-spoke rims on both faces.
    const tyre = colorGeo(new THREE.CylinderGeometry(0.33, 0.33, 0.23, 16, 1, true).rotateZ(Math.PI / 2), 0x1a1a1a);
    const wall = (x: number) =>
      colorGeo(
        new THREE.RingGeometry(0.21, 0.33, 16)
          .rotateY(x > 0 ? Math.PI / 2 : -Math.PI / 2)
          .translate(x, 0, 0),
        0x222224,
      );
    const tyreGeo = mergeGeometries([tyre, wall(0.115), wall(-0.115)])!;
    const rim = (x: number) =>
      colorGeo(
        new THREE.CircleGeometry(0.215, 14)
          .rotateY(x > 0 ? Math.PI / 2 : -Math.PI / 2)
          .translate(x, 0, 0),
        L.wheel ?? 0xe8e8e8,
      );
    const rimGeo = mergeGeometries([rim(0.105), rim(-0.105)])!;
    const tyreMat = retroMaterial({ opacity, spec: 0.08, gloss: 8 });
    const rimMat = retroMaterial({ map: rimTexture(), texGain: 1, opacity, reflect: 0.3, spec: 0.9, gloss: 60 });
    for (let i = 0; i < 4; i++) {
      const g = new THREE.Group();
      g.add(new THREE.Mesh(tyreGeo, tyreMat), new THREE.Mesh(rimGeo, rimMat));
      this.wheels.push(g);
      this.root.add(g);
    }

    // Soft drop shadow (not for the transparent ghost).
    if (opacity >= 1) {
      const mat = new THREE.ShaderMaterial({
        uniforms: { uMap: { value: blobTexture() }, uK: { value: 0.6 } },
        vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
        fragmentShader: `uniform sampler2D uMap; uniform float uK; varying vec2 vUv; void main(){ gl_FragColor = vec4(0.0,0.0,0.0, texture2D(uMap, vUv).a * uK); }`,
        transparent: true,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -2,
        polygonOffsetUnits: -2,
      });
      this.shadow = new THREE.Mesh(new THREE.PlaneGeometry(2.5, 4.9).rotateX(-Math.PI / 2), mat);
      this.shadow.renderOrder = 1;
      this.root.add(this.shadow);
    }
  }

  update(car: { p: THREE.Vector3; q: THREE.Quaternion }, wheels?: Vehicle['wheels']): void {
    this.body.position.copy(car.p);
    this.body.quaternion.copy(car.q);
    if (!wheels) return;
    for (let i = 0; i < 4; i++) {
      const w = wheels[i];
      const g = this.wheels[i];
      g.position.copy(w.wheelPos);
      this.steerQ.setFromAxisAngle(this.axisY, -w.steer);
      this.spinQ.setFromAxisAngle(this.axisX, w.spin);
      g.quaternion.copy(car.q).multiply(this.steerQ).multiply(this.spinQ);
    }
  }

  private sn = { x: 0, y: 1, z: 0 };
  private tq = new THREE.Quaternion();
  private tv = new THREE.Vector3();
  private fwd = new THREE.Vector3();

  /** Lays the drop shadow on the ground under the car, fading with height. */
  updateShadow(stage: Stage, p: THREE.Vector3, q: THREE.Quaternion): void {
    const s = this.shadow;
    if (!s) return;
    const gy = stage.heightAt(p.x, p.z);
    if (Number.isNaN(gy)) {
      s.visible = false;
      return;
    }
    s.visible = true;
    stage.normalAt(p.x, p.z, this.sn);
    const up = this.tv.set(this.sn.x, this.sn.y, this.sn.z);
    this.fwd.set(0, 0, 1).applyQuaternion(q);
    const yaw = Math.atan2(this.fwd.x, this.fwd.z);
    this.tq.setFromUnitVectors(this.axisY, up);
    s.quaternion.setFromAxisAngle(this.axisY, yaw).premultiply(this.tq);
    s.position.set(p.x, gy + 0.05, p.z);
    const h = p.y - gy;
    (s.material as THREE.ShaderMaterial).uniforms.uK.value = 0.62 * Math.max(0, 1 - Math.max(0, h - 0.55) / 2.5);
  }

  /** For ghosts: place wheels at fixed offsets under the body. */
  updateRigid(p: THREE.Vector3, q: THREE.Quaternion, spin: number): void {
    this.body.position.copy(p);
    this.body.quaternion.copy(q);
    const offs = [
      [0.79, -0.25, 1.27],
      [-0.79, -0.25, 1.27],
      [0.79, -0.25, -1.25],
      [-0.79, -0.25, -1.25],
    ];
    for (let i = 0; i < 4; i++) {
      const g = this.wheels[i];
      g.position.set(offs[i][0], offs[i][1], offs[i][2]).applyQuaternion(q).add(p);
      this.spinQ.setFromAxisAngle(this.axisX, spin);
      g.quaternion.copy(q).multiply(this.spinQ);
    }
  }

  set lightsOn(v: boolean) {
    this.lights.visible = v;
  }

  set braking(v: boolean) {
    this.brakeGlow.visible = v;
  }
}

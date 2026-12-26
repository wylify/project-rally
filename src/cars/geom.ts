// Small geometry kit for the car models: a triangle collector with explicit
// orientation, prisms for aerofoils and add-ons, and crease-aware normals.

import * as THREE from 'three';

export type V = THREE.Vector3;
export type UV = [number, number];
export const v = (x: number, y: number, z: number): V => new THREE.Vector3(x, y, z);

/** Collects textured, coloured triangles. Untextured ones point at `blank`. */
export class Mesher {
  pos: number[] = [];
  col: number[] = [];
  uv: number[] = [];
  private c = new THREE.Color();
  private blank: UV;

  constructor(blank: UV) {
    this.blank = blank;
  }

  get empty(): boolean {
    return this.pos.length === 0;
  }

  private push(p: V, uv: UV): void {
    this.pos.push(p.x, p.y, p.z);
    this.uv.push(uv[0], uv[1]);
    this.col.push(this.c.r, this.c.g, this.c.b);
  }

  /** One triangle, wound so it faces away from `inside`. */
  tri(p: [V, V, V], uv: [UV, UV, UV] | null, inside: V, hex = 0xffffff): void {
    const n = new THREE.Vector3().subVectors(p[1], p[0]).cross(new THREE.Vector3().subVectors(p[2], p[0]));
    if (n.lengthSq() < 1e-11) return;
    const m = new THREE.Vector3().addVectors(p[0], p[1]).add(p[2]).divideScalar(3).sub(inside);
    const order = n.dot(m) < 0 ? [0, 2, 1] : [0, 1, 2];
    this.c.set(hex);
    for (const i of order) this.push(p[i], uv ? uv[i] : this.blank);
  }

  /** Quad given as two edges: a-b and c-d (a joins c, b joins d). */
  quad(p: [V, V, V, V], uv: [UV, UV, UV, UV] | null, inside: V, hex = 0xffffff): void {
    this.tri([p[0], p[1], p[2]], uv && [uv[0], uv[1], uv[2]], inside, hex);
    this.tri([p[1], p[3], p[2]], uv && [uv[1], uv[3], uv[2]], inside, hex);
  }

  /** Any three.js geometry in one flat colour. */
  add(geo: THREE.BufferGeometry, hex: number): void {
    const g = geo.index ? geo.toNonIndexed() : geo;
    const p = g.getAttribute('position');
    this.c.set(hex);
    for (let i = 0; i < p.count; i++) this.push(v(p.getX(i), p.getY(i), p.getZ(i)), this.blank);
  }

  box(w: number, h: number, l: number, x: number, y: number, z: number, hex: number, rx = 0, ry = 0): void {
    const g = new THREE.BoxGeometry(w, h, l);
    if (rx) g.rotateX(rx);
    if (ry) g.rotateY(ry);
    this.add(g.translate(x, y, z), hex);
  }

  ball(rx: number, ry: number, rz: number, x: number, y: number, z: number, hex: number, seg = 10): void {
    this.add(new THREE.SphereGeometry(1, seg, Math.max(6, seg - 2)).scale(rx, ry, rz).translate(x, y, z), hex);
  }

  /** A round bar from a to b. */
  tube(a: V, b: V, r: number, hex: number, seg = 6): void {
    const d = new THREE.Vector3().subVectors(b, a);
    const len = d.length();
    const g = new THREE.CylinderGeometry(r, r, len, seg, 1, true);
    g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(v(0, 1, 0), d.divideScalar(len)));
    this.add(g.translate((a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2), hex);
  }

  /** An outline in the (z, y) plane extruded across x: aerofoils, end plates, scoops. */
  prism(outline: [number, number][], x0: number, x1: number, hex: number, capHex = hex): void {
    const n = outline.length;
    const cz = outline.reduce((s, p) => s + p[0], 0) / n;
    const cy = outline.reduce((s, p) => s + p[1], 0) / n;
    const mid = v((x0 + x1) / 2, cy, cz);
    for (let i = 0; i < n; i++) {
      const a = outline[i];
      const b = outline[(i + 1) % n];
      this.quad([v(x0, a[1], a[0]), v(x1, a[1], a[0]), v(x0, b[1], b[0]), v(x1, b[1], b[0])], null, mid, hex);
    }
    const faces = THREE.ShapeUtils.triangulateShape(outline.map((p) => new THREE.Vector2(p[0], p[1])), []);
    for (const x of [x0, x1])
      for (const f of faces) this.tri(f.map((i) => v(x, outline[i][1], outline[i][0])) as [V, V, V], null, mid, capHex);
  }

  /** Geometry centred on its own pivot (returned), so parts can be moved, bent or dropped. */
  build(crease = 0.7): { geo: THREE.BufferGeometry; pivot: V } {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    smoothNormals(g, crease);
    g.computeBoundingBox();
    const pivot = g.boundingBox!.getCenter(new THREE.Vector3());
    g.translate(-pivot.x, -pivot.y, -pivot.z);
    return { geo: g, pivot };
  }
}

/**
 * The same shape in triangles no longer than `maxEdge`, so that a thin overlay
 * can follow the panel under it when that crumples. Non-indexed geometry only.
 */
export function refine(geo: THREE.BufferGeometry, maxEdge: number): THREE.BufferGeometry {
  const names = Object.keys(geo.attributes);
  const size = names.map((n) => geo.getAttribute(n).itemSize);
  const at = names.indexOf('position');
  const out: number[][] = names.map(() => []);
  type Corner = number[][];
  const split = (t: Corner[]): void => {
    // Halve the longest edge: neighbours halve the same edge at the same point.
    let long = 0;
    let len = maxEdge;
    for (let i = 0; i < 3; i++) {
      const a = t[i][at];
      const b = t[(i + 1) % 3][at];
      const d = Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
      if (d > len) {
        len = d;
        long = i + 1;
      }
    }
    if (!long) {
      for (const corner of t) corner.forEach((v, k) => out[k].push(...v));
      return;
    }
    const [a, b, c] = [t[long - 1], t[long % 3], t[(long + 1) % 3]];
    const mid = a.map((v, k) => v.map((x, j) => (x + b[k][j]) / 2));
    split([a, mid, c]);
    split([mid, b, c]);
  };
  const count = geo.getAttribute('position').count;
  for (let i = 0; i < count; i += 3)
    split([0, 1, 2].map((c) => names.map((n, k) => Array.from({ length: size[k] }, (_, j) => geo.getAttribute(n).getComponent(i + c, j)))));
  const fine = new THREE.BufferGeometry();
  names.forEach((n, k) => fine.setAttribute(n, new THREE.Float32BufferAttribute(out[k], size[k])));
  return fine;
}

/** Averages normals across faces that meet at a shallow angle (crease shading). */
export function smoothNormals(geo: THREE.BufferGeometry, creaseCos: number): void {
  geo.computeVertexNormals(); // non-indexed: one flat normal per face
  const pos = geo.getAttribute('position');
  const flat = Float32Array.from(geo.getAttribute('normal').array);
  const groups = new Map<string, number[]>();
  for (let i = 0; i < pos.count; i++) {
    const key = `${Math.round(pos.getX(i) * 500)},${Math.round(pos.getY(i) * 500)},${Math.round(pos.getZ(i) * 500)}`;
    let g = groups.get(key);
    if (!g) groups.set(key, (g = []));
    g.push(i);
  }
  const out = geo.getAttribute('normal');
  for (const g of groups.values())
    for (const i of g) {
      let x = 0;
      let y = 0;
      let z = 0;
      for (const j of g) {
        const d = flat[i * 3] * flat[j * 3] + flat[i * 3 + 1] * flat[j * 3 + 1] + flat[i * 3 + 2] * flat[j * 3 + 2];
        if (d < creaseCos) continue;
        x += flat[j * 3];
        y += flat[j * 3 + 1];
        z += flat[j * 3 + 2];
      }
      const l = Math.hypot(x, y, z) || 1;
      out.setXYZ(i, x / l, y / l, z / l);
    }
}

/** Gives a geometry one vertex colour, keeping its normals and UVs. */
export function tint(g: THREE.BufferGeometry, hex: number): THREE.BufferGeometry {
  const out = g.index ? g.toNonIndexed() : g;
  const c = new THREE.Color(hex);
  const col = new Float32Array(out.getAttribute('position').count * 3);
  for (let i = 0; i < col.length; i += 3) col.set([c.r, c.g, c.b], i);
  out.setAttribute('color', new THREE.BufferAttribute(col, 3));
  return out;
}

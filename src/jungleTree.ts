// Rainforest giants as real low-poly 3D trees, not crossed cards.
//
// A card this big (13 × 19 m) flattens to a sticker when seen from the side,
// pops as its planes swap order, and drags its whole picture around in the
// wind. Here a pale trunk on buttress fins carries a layered umbrella of
// lumpy leaf clumps, shaded with baked light (bright tops, dark undersides),
// so it keeps its volume from every angle. Two variants, one instanced draw
// per part per cell: ~700 triangles a tree.

import * as THREE from 'three';
import type { Biome } from './biomes';
import { mulberry32 } from './noise';
import { retroMaterial } from './retro';
import { halfTextures, makeCanvas, thinCardTexture, toTexture } from './textures';

/** ULTRA LOW: jungle giants stay painted cards (the 3D trees cost too much there). */
export const jungleAsCards = (): boolean => halfTextures();

export interface JungleKit {
  /** Trunk + crown geometry of each variant. */
  trunks: THREE.BufferGeometry[];
  crowns: THREE.BufferGeometry[];
  /** Hanging creepers per variant (null: a clean tree). */
  lianas: (THREE.BufferGeometry | null)[];
  lianaMat: THREE.ShaderMaterial;
  trunkMat: THREE.ShaderMaterial;
  crownMat: THREE.ShaderMaterial;
}


/** Tileable leaf-litter detail, grey so vertex colour sets the hue. */
function leafTexture(seed: number): THREE.Texture {
  const S = 128;
  const [c, ctx] = makeCanvas(S, S);
  const rnd = mulberry32(seed);
  ctx.fillStyle = 'rgb(120,120,120)';
  ctx.fillRect(0, 0, S, S);
  for (let i = 0; i < 420; i++) {
    const x = rnd() * S;
    const y = rnd() * S;
    const l = 70 + rnd() * 150;
    const w = 3 + rnd() * 5;
    const a = rnd() * Math.PI;
    ctx.fillStyle = `rgb(${l},${l},${l})`;
    // Wrapped copies keep it tileable.
    for (const ox of [-S, 0, S])
      for (const oy of [-S, 0, S]) {
        if (ox && (x + ox < -10 || x + ox > S + 10)) continue;
        if (oy && (y + oy < -10 || y + oy > S + 10)) continue;
        ctx.beginPath();
        ctx.ellipse(x + ox, y + oy, w, w * 0.45, a, 0, Math.PI * 2);
        ctx.fill();
      }
  }
  const t = toTexture(c, true);
  t.anisotropy = 2;
  return t;
}

/** Tileable furrowed bark, grey so vertex colour sets the tone. */
function barkTexture(seed: number): THREE.Texture {
  const W = 64;
  const H = 128;
  const [c, ctx] = makeCanvas(W, H);
  const rnd = mulberry32(seed);
  ctx.fillStyle = 'rgb(150,150,150)';
  ctx.fillRect(0, 0, W, H);
  for (let i = 0; i < 70; i++) {
    const x = rnd() * W;
    const y = rnd() * H;
    const len = 14 + rnd() * 40;
    const l = rnd() < 0.55 ? 70 + rnd() * 30 : 185 + rnd() * 50;
    ctx.fillStyle = `rgb(${l},${l},${l})`;
    for (const oy of [-H, 0, H]) for (const ox of [-W, 0, W]) ctx.fillRect(x + ox, y + oy, 1 + rnd() * 1.5, len);
  }
  // Lichen-pale patches and the odd horizontal scar.
  for (let i = 0; i < 10; i++) {
    ctx.fillStyle = 'rgba(210,210,200,0.25)';
    ctx.fillRect(rnd() * W, rnd() * H, 6 + rnd() * 10, 3 + rnd() * 5);
  }
  const t = toTexture(c, true);
  t.anisotropy = 2;
  return t;
}

/** Three hanging creepers on one card: wavy strands of different lengths with leaf tufts, light so vertex colour tints them. */
function lianaTexture(seed: number): THREE.Texture {
  const W = 96;
  const H = 256;
  const [c, ctx] = makeCanvas(W, H);
  const rnd = mulberry32(seed);
  ctx.lineCap = 'round';
  const lens = [0.95, 0.7, 0.85];
  for (let k = 0; k < 3; k++) {
    const x0 = 16 + k * 32 + (rnd() - 0.5) * 6;
    const len = H * lens[k];
    const ph = rnd() * 6;
    const xAt = (y: number) => x0 + Math.sin(y * 0.035 + ph) * 5 + Math.sin(y * 0.09 + ph * 2) * 1.5;
    ctx.strokeStyle = 'rgb(150,142,118)';
    ctx.lineWidth = 3.2;
    ctx.beginPath();
    for (let y = 0; y <= len; y += 4) (y ? ctx.lineTo(xAt(y), y) : ctx.moveTo(xAt(y), y));
    ctx.stroke();
    // Leaf tufts along the strand, heavier toward the free end.
    for (let y = 14; y < len; y += 7 + rnd() * 9) {
      const side = rnd() < 0.5 ? -1 : 1;
      const l = 190 + rnd() * 60;
      ctx.fillStyle = `rgb(${l * 0.82},${l},${l * 0.6})`;
      ctx.beginPath();
      ctx.ellipse(xAt(y) + side * 5, y + 2, 7 + rnd() * 3, 3 + rnd() * 1.5, side * (0.5 + rnd() * 0.6), 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.fillStyle = 'rgb(205,225,160)';
    ctx.beginPath();
    ctx.ellipse(xAt(len), len + 3, 6, 9, 0, 0, Math.PI * 2);
    ctx.fill();
  }
  return thinCardTexture(c);
}

/** Hanging creepers: crossed strips (each a gently bent 4-part ribbon) dropping from the crown's underside. */
function lianaGeo(rnd: () => number, hangers: [number, number, number, number][], tint: THREE.Color): THREE.BufferGeometry | null {
  if (!hangers.length) return null;
  const a: Arr = { pos: [], nor: [], uv: [], col: [], idx: [] };
  const SEG = 4;
  for (const [x, y, z, len] of hangers) {
    const yaw = rnd() * Math.PI;
    const bendA = (rnd() - 0.5) * 1.2;
    for (const off of [0, Math.PI / 2]) {
      const cx = Math.cos(yaw + off);
      const cz = Math.sin(yaw + off);
      const base = a.pos.length / 3;
      for (let s = 0; s <= SEG; s++) {
        const t = s / SEG; // 0 at the branch, 1 at the free end
        const bend = Math.sin(t * 2.2) * bendA * t;
        for (const side of [-1, 1]) {
          a.pos.push(x + cx * side * 0.65 + cz * bend, y - t * len, z + cz * side * 0.65 - cx * bend);
          a.nor.push(0, 0.4, 1);
          a.uv.push(side < 0 ? 0 : 1, 1 - t);
          const k = 0.75 + 0.25 * (1 - t);
          a.col.push(tint.r * k, tint.g * k, tint.b * k);
        }
      }
      for (let s = 0; s < SEG; s++) {
        const o = base + s * 2;
        a.idx.push(o, o + 1, o + 2, o + 1, o + 3, o + 2);
      }
    }
  }
  return finish(a);
}

type Arr = { pos: number[]; nor: number[]; uv: number[]; col: number[]; idx: number[] };

function toGeo(a: Arr): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(a.pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(a.nor, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(a.uv, 2));
  g.setAttribute('color', new THREE.Float32BufferAttribute(a.col, 3));
  return g;
}

/** Lumpy squashed ball, smooth-shaded, with light baked into the colours. */
function clump(a: Arr, rnd: () => number, cx: number, cy: number, cz: number, r: number, squash: number, c1: THREE.Color, c2: THREE.Color, crownTop: number, crownMid: number): void {
  const SEG = 9;
  const RING = 6;
  const base = a.pos.length / 3;
  const lump = rnd() * 100;
  const tint = new THREE.Color().copy(c1).lerp(c2, rnd());
  const p = new THREE.Vector3();
  const n = new THREE.Vector3();
  for (let j = 0; j <= RING; j++) {
    const v = j / RING;
    const phi = v * Math.PI;
    for (let i = 0; i <= SEG; i++) {
      const u = i / SEG;
      const th = u * Math.PI * 2;
      n.set(Math.sin(phi) * Math.cos(th), Math.cos(phi), Math.sin(phi) * Math.sin(th));
      // Bumps on the surface, wrapping at the seam.
      const bump = 1 + 0.22 * Math.sin(th * 3 + lump) * Math.sin(phi * 2.5 + lump * 0.7) + 0.1 * Math.sin(th * 5 - phi * 3 + lump * 1.9);
      p.set(n.x * r * bump, n.y * r * squash * bump, n.z * r * bump);
      const wx = cx + p.x;
      const wy = cy + p.y;
      const wz = cz + p.z;
      a.pos.push(wx, wy, wz);
      // Normals bulge outward from the crown's heart, so a clump on the
      // rim reads as part of one big canopy rather than a separate ball.
      const nn = new THREE.Vector3(n.x, n.y * 1.1 + 0.15, n.z).normalize();
      a.nor.push(nn.x, nn.y, nn.z);
      a.uv.push(u * 2.2 + cx * 0.05, v * 1.6 + cz * 0.05);
      // Baked light: bright on top, deep green underneath and at the heart.
      const up = (wy - crownMid) / Math.max(1, crownTop - crownMid);
      const radial = Math.hypot(wx, wz);
      let k = 0.62 + 0.38 * nn.y + 0.22 * Math.min(1, Math.max(-1, up));
      k *= 0.82 + 0.3 * Math.min(1, radial / 6);
      k *= 0.9 + 0.2 * Math.sin(th * 4 + lump) * Math.sin(phi * 3);
      a.col.push(tint.r * k, tint.g * k, tint.b * k);
    }
  }
  const idx = (j: number, i: number) => base + j * (SEG + 1) + i;
  const tri: number[] = [];
  for (let j = 0; j < RING; j++)
    for (let i = 0; i < SEG; i++) {
      const a0 = idx(j, i);
      const b0 = idx(j, i + 1);
      const c0 = idx(j + 1, i);
      const d0 = idx(j + 1, i + 1);
      if (j > 0) tri.push(a0, c0, b0);
      if (j < RING - 1) tri.push(b0, c0, d0);
    }
  a.idx.push(...tri);
}

/** A tapered tube along a bent line, vertex-coloured. */
function tube(a: Arr, pts: THREE.Vector3[], radii: number[], sides: number, colour: (t: number, i: number) => THREE.Color): void {
  const base = a.pos.length / 3;
  const up = new THREE.Vector3(0, 1, 0);
  let run = 0;
  for (let s = 0; s < pts.length; s++) {
    const t = s / (pts.length - 1);
    if (s) run += pts[s].distanceTo(pts[s - 1]);
    const dir = (s < pts.length - 1 ? pts[s + 1].clone().sub(pts[s]) : pts[s].clone().sub(pts[s - 1])).normalize();
    const side = new THREE.Vector3().crossVectors(dir, Math.abs(dir.y) > 0.95 ? new THREE.Vector3(1, 0, 0) : up).normalize();
    const fwd = new THREE.Vector3().crossVectors(side, dir).normalize();
    for (let k = 0; k <= sides; k++) {
      const ang = (k / sides) * Math.PI * 2;
      const nx = Math.cos(ang);
      const nz = Math.sin(ang);
      const nrm = side.clone().multiplyScalar(nx).add(fwd.clone().multiplyScalar(nz));
      a.pos.push(pts[s].x + nrm.x * radii[s], pts[s].y + nrm.y * radii[s], pts[s].z + nrm.z * radii[s]);
      a.nor.push(nrm.x, nrm.y, nrm.z);
      a.uv.push((k / sides) * Math.max(1, Math.round(radii[s] * 2.2)), run / 3);
      const c = colour(t, k);
      a.col.push(c.r, c.g, c.b);
    }
  }
  const tri: number[] = [];
  for (let s = 0; s < pts.length - 1; s++)
    for (let k = 0; k < sides; k++) {
      const i0 = base + s * (sides + 1) + k;
      const i1 = i0 + 1;
      const i2 = i0 + sides + 1;
      const i3 = i2 + 1;
      tri.push(i0, i1, i2, i1, i3, i2);
    }
  a.idx.push(...tri);
}

/** A buttress: a curved sail of wood sweeping from high on the trunk down to a flared foot on the ground. */
function fin(a: Arr, rnd: () => number, ang: number, reach: number, high: number, col: THREE.Color, lean: THREE.Vector3): void {
  const dx = Math.cos(ang);
  const dz = Math.sin(ang);
  const sx = -dz;
  const sz = dx;
  const ROWS = 6;
  const base = a.pos.length / 3;
  const wob = (rnd() - 0.5) * 0.5;
  const nrmUp = new THREE.Vector3();
  for (let r = 0; r <= ROWS; r++) {
    const t = r / ROWS; // 0 at the trunk, 1 at the foot
    // Concave top edge: steep near the trunk, sweeping out low at the foot.
    const d = 0.35 + reach * Math.pow(t, 1.25);
    const top = high * Math.pow(1 - t, 2.1) + 0.12;
    const bump = Math.sin(t * 5 + wob * 6) * 0.08;
    const lx = lean.x * Math.pow(top / 14, 2);
    const lz = lean.z * Math.pow(top / 14, 2);
    // Thickness: broad at the foot, slim up the trunk.
    const th = 0.1 + 0.32 * t;
    const px = dx * d + lx + sx * bump;
    const pz = dz * d + lz + sz * bump;
    for (const [side, y, w] of [
      [-1, -0.35, th * 2.2],
      [0, top, 0],
      [1, -0.35, th * 2.2],
    ] as [number, number, number][]) {
      a.pos.push(px + sx * side * w, y, pz + sz * side * w);
      // Sloping flanks face out and up; the ridge faces up.
      nrmUp.set(sx * side * 0.8, side === 0 ? 1 : 0.5, sz * side * 0.8).normalize();
      a.nor.push(nrmUp.x, nrmUp.y, nrmUp.z);
      a.uv.push(side * 0.5 + 1 + t * 0.2, (y + 0.35) / 3);
      // Pale on the ridge, dirty and mossy where it meets the ground.
      const g = side === 0 ? 0.85 : 0.68;
      const dirt = Math.max(y < 0.6 ? 0.5 : 0, 0.4 * t);
      const c = col.clone().multiplyScalar(g * (0.85 + 0.2 * (1 - t))).lerp(new THREE.Color(0x4a3e24), dirt).lerp(new THREE.Color(0x4a5a2a), 0.18 * t);
      a.col.push(c.r, c.g, c.b);
    }
  }
  for (let r = 0; r < ROWS; r++) {
    const o = base + r * 3;
    const n = o + 3;
    a.idx.push(o, n, o + 1, n, n + 1, o + 1, o + 1, n + 1, o + 2, n + 1, n + 2, o + 2);
  }
}

/** A root snaking out over the ground from the foot of the trunk. */
function root(a: Arr, rnd: () => number, ang: number, len: number, col: THREE.Color): void {
  const pts: THREE.Vector3[] = [];
  const radii: number[] = [];
  let x = Math.cos(ang) * 0.6;
  let z = Math.sin(ang) * 0.6;
  let dir = ang;
  const n = 5;
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    pts.push(new THREE.Vector3(x, 0.05 + 0.25 * (1 - t) * (1 - t) - t * 0.15, z));
    radii.push(0.32 * (1 - t) + 0.07);
    dir += (rnd() - 0.5) * 0.7;
    x += Math.cos(dir) * (len / n);
    z += Math.sin(dir) * (len / n);
  }
  tube(a, pts, radii, 5, (t) => col.clone().multiplyScalar(0.8).lerp(new THREE.Color(0x4a4a24), t * 0.5));
}

function finish(a: Arr): THREE.BufferGeometry {
  const g = toGeo(a);
  g.setIndex(a.idx);
  const flat = g.toNonIndexed();
  g.dispose();
  return flat;
}

/** One tree: [trunk, crown] geometries, roughly 12 m across and 19.5 m high, base at y = 0. */
function buildTree(seed: number, leaf1: THREE.Color, leaf2: THREE.Color, bark: THREE.Color, hangs: number): [THREE.BufferGeometry, THREE.BufferGeometry, THREE.BufferGeometry | null] {
  const rnd = mulberry32(seed);
  const tr: Arr = { pos: [], nor: [], uv: [], col: [], idx: [] };
  const cr: Arr = { pos: [], nor: [], uv: [], col: [], idx: [] };
  const lean = new THREE.Vector3((rnd() - 0.5) * 2.2, 0, (rnd() - 0.5) * 2.2);
  const H = 15.5;
  // Trunk: gentle bend, wide at the foot, slim and pale up top.
  const pts: THREE.Vector3[] = [];
  const radii: number[] = [];
  const N = 12;
  for (let s = 0; s <= N; s++) {
    // Rings crowd near the foot, where the trunk flares.
    const t = Math.pow(s / N, 1.6);
    pts.push(new THREE.Vector3(lean.x * t * t, t * H, lean.z * t * t));
    radii.push(0.46 + 0.28 * (1 - t) + 0.75 * Math.exp(-t * H / 1.1));
  }
  const pale = bark.clone().lerp(new THREE.Color(0xb8b0a0), 0.35);
  tube(tr, pts, radii, 10, (t, i) => {
    const k = (0.85 + 0.2 * t) * (0.92 + 0.16 * Math.sin(i * 2.1 + t * 9));
    // Mossy, earth-stained foot fading to clean pale bark.
    const c = pale.clone().multiplyScalar(k);
    return c.lerp(new THREE.Color(0x4a5a2a), Math.max(0, 0.4 - t * 3)).lerp(new THREE.Color(0x4a3a24), Math.max(0, 0.35 - t * 10));
  });
  // Buttresses, and roots creeping out between them.
  const fins = 5 + Math.floor(rnd() * 2);
  const a0 = rnd() * 6.28;
  for (let f = 0; f < fins; f++) {
    const ang = a0 + (f / fins) * Math.PI * 2 + (rnd() - 0.5) * 0.4;
    fin(tr, rnd, ang, 1.6 + rnd() * 1.2, 3.6 + rnd() * 2.6, pale.clone().multiplyScalar(0.9), lean);
    if (rnd() < 0.8) root(tr, rnd, ang + Math.PI / fins + (rnd() - 0.5) * 0.3, 2.4 + rnd() * 2, pale);
  }
  // Limbs reaching out under the crown.
  const top = pts[N];
  const limbs = 3 + Math.floor(rnd() * 2);
  const crownC = new THREE.Vector3(top.x, 16.4, top.z);
  const centres: [number, number, number, number, number][] = []; // x y z r squash
  centres.push([crownC.x, 17.3, crownC.z, 4.6, 0.62]);
  for (let l = 0; l < limbs; l++) {
    const ang = rnd() * 6.28;
    const reach = 3.5 + rnd() * 2.6;
    const y1 = 14.8 + rnd() * 2.2;
    const end = new THREE.Vector3(top.x + Math.cos(ang) * reach, y1, top.z + Math.sin(ang) * reach);
    const mid = new THREE.Vector3((top.x + end.x) / 2, (H - 1 + y1) / 2 - 0.6, (top.z + end.z) / 2);
    tube(tr, [new THREE.Vector3(top.x, H - 2.2, top.z), mid, end], [0.34, 0.26, 0.14], 5, (t) => pale.clone().multiplyScalar(0.7 + 0.1 * t));
  }
  // The crown: a flat umbrella of clumps, a ring of big ones around a high
  // centre, a few small ones spilling lower and outwards.
  const ring = 6 + Math.floor(rnd() * 2);
  for (let k = 0; k < ring; k++) {
    const ang = (k / ring) * Math.PI * 2 + (rnd() - 0.5) * 0.5;
    const rr = 4.2 + rnd() * 1.6;
    centres.push([crownC.x + Math.cos(ang) * rr, 15.6 + rnd() * 1.6, crownC.z + Math.sin(ang) * rr, 3.3 + rnd() * 1.1, 0.58 + rnd() * 0.12]);
  }
  for (let k = 0; k < 3; k++) {
    const ang = rnd() * 6.28;
    const rr = 2 + rnd() * 3;
    centres.push([crownC.x + Math.cos(ang) * rr, 18.4 + rnd() * 0.7, crownC.z + Math.sin(ang) * rr, 2.6 + rnd() * 0.8, 0.7]);
  }
  for (let k = 0; k < 3; k++) {
    const ang = rnd() * 6.28;
    const rr = 5.5 + rnd() * 1.8;
    centres.push([crownC.x + Math.cos(ang) * rr, 14 + rnd() * 1.3, crownC.z + Math.sin(ang) * rr, 2.1 + rnd() * 0.7, 0.7]);
  }
  for (const [x, y, z, r, sq] of centres) clump(cr, rnd, x, y, z, r, sq, leaf1, leaf2, 20, 14);
  // Creepers hang from the underside of the outer clumps; some trees have none.
  const hangers: [number, number, number, number][] = [];
  const outer = centres.filter((c) => Math.hypot(c[0] - crownC.x, c[2] - crownC.z) > 3);
  for (let k = 0; k < hangs && outer.length; k++) {
    const [x, y, z, r, sq] = outer[Math.floor(rnd() * outer.length)];
    const ang = rnd() * 6.28;
    const hx = x + Math.cos(ang) * r * 0.6;
    const hz = z + Math.sin(ang) * r * 0.6;
    const hy = y - r * sq * 0.65;
    hangers.push([hx, hy, hz, Math.min(hy - 3, 3.5 + rnd() * 4.5)]);
  }
  return [finish(tr), finish(cr), lianaGeo(rnd, hangers, leaf2.clone().lerp(new THREE.Color(0xffffff), 0.1).multiplyScalar(0.85))];
}

/** Meshes and materials for the jungle trees of one biome. */
export function buildJungleKit(b: Biome): JungleKit {
  const l1 = new THREE.Color(b.leafColor);
  const l2 = new THREE.Color(b.leafColor2);
  const bark = new THREE.Color(b.trunkColor);
  const trunks: THREE.BufferGeometry[] = [];
  const crowns: THREE.BufferGeometry[] = [];
  const lianas: (THREE.BufferGeometry | null)[] = [];
  // Two of the three shapes carry creepers, one lightly, so they come and go through the wood.
  const hangs = [7, 0, 4];
  for (let v = 0; v < 3; v++) {
    const [t, c, l] = buildTree(b.seed + 140 + v * 7, v % 2 ? l1 : l2, v % 2 ? l2 : l1, bark, hangs[v]);
    trunks.push(t);
    crowns.push(c);
    lianas.push(l);
  }
  const trunkMat = retroMaterial({ map: barkTexture(b.seed + 160), foliage: true, side: THREE.DoubleSide, texGain: 1.55, wind: 0.25 });
  const crownMat = retroMaterial({ map: leafTexture(b.seed + 150), foliage: true, side: THREE.DoubleSide, texGain: 2.0, wind: 0.25 });
  const lianaMat = retroMaterial({ map: lianaTexture(b.seed + 170), alphaTest: true, foliage: true, side: THREE.DoubleSide, texGain: 1.05, wind: 0.25 });
  return { trunks, crowns, lianas, trunkMat, crownMat, lianaMat };
}

export function disposeJungleKit(k: JungleKit): void {
  for (const g of [...k.trunks, ...k.crowns, ...k.lianas]) g?.dispose();
  (k.lianaMat.uniforms.uMap?.value as THREE.Texture | null)?.dispose();
  k.lianaMat.dispose();
  (k.crownMat.uniforms.uMap?.value as THREE.Texture | null)?.dispose();
  (k.trunkMat.uniforms.uMap?.value as THREE.Texture | null)?.dispose();
  k.crownMat.dispose();
  k.trunkMat.dispose();
}

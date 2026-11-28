// Turns Stage data into the world: blended-texture terrain (with a far,
// low-detail ring of mountains), lakes, the road ribbon, forests of
// alpha-cut tree cards, grass and flowers that sway, rocks, rally dressing
// (chevrons, bales, spectators behind tape), gantries and the sky dome.

import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { ROAD_HALF, Stage } from './stage';
import type { Biome } from './biomes';
import { retroMaterial, skyMaterial } from './retro';
import { fbm, mulberry32, smoothstep } from './noise';
import * as T from './textures';

const CHUNK = 32; // cells per terrain chunk side
const CELL = 2.5;
const FAR_CELL = 25;

export function colorGeo(geo: THREE.BufferGeometry, hex: number): THREE.BufferGeometry {
  const g = geo.index ? geo.toNonIndexed() : geo;
  const c = new THREE.Color(hex);
  const n = g.getAttribute('position').count;
  const arr = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    arr[i * 3] = c.r;
    arr[i * 3 + 1] = c.g;
    arr[i * 3 + 2] = c.b;
  }
  g.setAttribute('color', new THREE.BufferAttribute(arr, 3));
  if (!g.getAttribute('uv')) g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(n * 2), 2));
  return g;
}

/** Crossed vertical cards; normals lean away from the trunk for rounded shading. */
export function crossCard(w: number, h: number, planes = 3): THREE.BufferGeometry {
  const pos: number[] = [];
  const nor: number[] = [];
  const uv: number[] = [];
  const idx: number[] = [];
  const n = new THREE.Vector3();
  for (let k = 0; k < planes; k++) {
    const a = (k * Math.PI) / planes;
    const cx = Math.cos(a);
    const cz = Math.sin(a);
    const base = pos.length / 3;
    for (const [s, v] of [
      [-1, 0],
      [1, 0],
      [-1, 1],
      [1, 1],
    ]) {
      pos.push((cx * s * w) / 2, v * h, (cz * s * w) / 2);
      n.set(cx * s * 0.9, v * 0.9 - 0.2, cz * s * 0.9).normalize();
      nor.push(n.x, n.y, n.z);
      uv.push((s + 1) / 2, v);
    }
    idx.push(base, base + 1, base + 2, base + 1, base + 3, base + 2);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  return colorGeo(g, 0xffffff);
}

export interface Inst {
  x: number;
  y: number;
  z: number;
  rot: number;
  s: number;
  sy?: number;
  tint?: THREE.Color;
  bright?: number;
}

/** Instanced meshes split into spatial cells so they can be frustum-culled. */
export function instanced(root: THREE.Object3D, geo: THREE.BufferGeometry, mat: THREE.Material, list: Inst[], cell = 160): void {
  const groups = new Map<number, Inst[]>();
  for (const it of list) {
    const k = (Math.floor(it.x / cell) + 500) * 1000 + Math.floor(it.z / cell) + 500;
    let g = groups.get(k);
    if (!g) groups.set(k, (g = []));
    g.push(it);
  }
  const m4 = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const s = new THREE.Vector3();
  const p = new THREE.Vector3();
  const up = new THREE.Vector3(0, 1, 0);
  const c = new THREE.Color();
  for (const g of groups.values()) {
    const mesh = new THREE.InstancedMesh(geo, mat, g.length);
    g.forEach((it, i) => {
      q.setFromAxisAngle(up, it.rot);
      s.set(it.s, it.s * (it.sy ?? 1), it.s);
      p.set(it.x, it.y, it.z);
      mesh.setMatrixAt(i, m4.compose(p, q, s));
      if (it.tint) mesh.setColorAt(i, it.tint);
      else mesh.setColorAt(i, c.setScalar(it.bright ?? 1));
    });
    mesh.computeBoundingSphere();
    root.add(mesh);
  }
}

/** Places `geo` at each transform and merges into one geometry. */
export function placeMerged(geo: THREE.BufferGeometry, xs: { x: number; y: number; z: number; rot: number; s?: number }[]): THREE.BufferGeometry | null {
  if (!xs.length) return null;
  const m4 = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const up = new THREE.Vector3(0, 1, 0);
  const parts = xs.map((t) => {
    q.setFromAxisAngle(up, t.rot);
    return geo.clone().applyMatrix4(m4.compose(new THREE.Vector3(t.x, t.y, t.z), q, new THREE.Vector3().setScalar(t.s ?? 1)));
  });
  return mergeGeometries(parts);
}

export type Species = 'pine' | 'leafy' | 'birch' | 'cactus' | 'shrub';

export const TREE_DIM: Record<Species, [number, number]> = {
  pine: [5.2, 9.8],
  leafy: [6.4, 8.6],
  birch: [4.6, 9.0],
  cactus: [2.6, 5.4],
  shrub: [2.6, 1.7],
};

/** A lumpy boulder (unit-ish size, base at y≈0). */
export function rockGeometry(seed: number, color: number): THREE.BufferGeometry {
  const g = new THREE.IcosahedronGeometry(1.3, 1);
  const p = g.getAttribute('position');
  const uvs = new Float32Array(p.count * 2);
  const v = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    const k = 0.75 + (fbm(v.x * 0.9 + seed, v.z * 0.9, seed, 2) * 0.5 + 0.5) * 0.5;
    v.multiplyScalar(k);
    v.y *= 0.65;
    p.setXYZ(i, v.x, v.y + 0.35, v.z);
    uvs[i * 2] = (v.x + v.z) * 0.35;
    uvs[i * 2 + 1] = v.y * 0.5;
  }
  g.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  g.computeVertexNormals();
  return colorGeo(g, color);
}

/** Start / split / finish gantry across the road, facing the approaching car
 *  once placed at a centreline point with yaw atan2(dx, dz) + PI. */
export function gantryGroup(color: number, label: string): THREE.Group {
  const g = new THREE.Group();
  const post = colorGeo(new THREE.BoxGeometry(0.4, 5, 0.4).translate(0, 2.5, 0), 0x333338);
  const w = ROAD_HALF * 2 + 2.4;
  const beam = colorGeo(new THREE.BoxGeometry(w, 1.1, 0.3).translate(0, 5, 0), color);
  const mat = retroMaterial({ spec: 0.3, gloss: 30 });
  const l = new THREE.Mesh(post, mat);
  l.position.x = -w / 2;
  const r = new THREE.Mesh(post, mat);
  r.position.x = w / 2;
  g.add(l, r, new THREE.Mesh(beam, mat));
  const hex = '#' + new THREE.Color(color).getHexString();
  const tex = T.bannerTexture(label, hex);
  const sign = new THREE.Mesh(
    colorGeo(new THREE.PlaneGeometry(w * 0.9, 0.9).translate(0, 5, 0.17), 0xffffff),
    retroMaterial({ map: tex, unlit: true, side: THREE.DoubleSide, texGain: 1 }),
  );
  g.add(sign);
  return g;
}

export function buildStageScene(stage: Stage, quality = 1): THREE.Group {
  const root = new THREE.Group();
  const b = stage.biome;
  const rng = mulberry32(b.seed * 17 + 1);
  const sun = new THREE.Vector3(...b.sunDir).normalize();
  const water = stage.waterLevel;
  const dry = (x: number, z: number, margin = 0.4) => water === null || stage.heightAt(x, z) > water + margin;

  // ---------------------------------------------------------------- vegetation lists
  const speciesList = (Object.keys(b.species) as Species[]).filter((k) => (b.species[k] ?? 0) > 0);
  const weights = speciesList.map((k) => b.species[k] ?? 0);
  const wsum = weights.reduce((a, c) => a + c, 0);
  const pick = (r: number): Species => {
    let acc = 0;
    for (let i = 0; i < speciesList.length; i++) {
      acc += weights[i] / wsum;
      if (r <= acc) return speciesList[i];
    }
    return speciesList[speciesList.length - 1];
  };
  const trees: (Inst & { sp: Species })[] = [];
  for (const o of stage.obstacles) {
    if (o.kind !== 'tree') continue;
    const h = ((o.x * 13.1 + o.z * 7.7) % 1 + 1) % 1;
    trees.push({ x: o.x, z: o.z, y: stage.heightAt(o.x, o.z) - 0.15, rot: h * 6.28, s: o.scale, sp: pick(h), bright: 0.85 + h * 0.3 });
  }
  // Background forest: dense patches with clearings, no collision.
  const W = (stage.nx - 1) * CELL;
  const H = (stage.nz - 1) * CELL;
  const bgCount = Math.round(12000 * b.forest * quality);
  const nrm = { x: 0, y: 1, z: 0 };
  for (let k = 0, placed = 0; k < bgCount * 6 && placed < bgCount; k++) {
    const x = stage.ox + rng() * W;
    const z = stage.oz + rng() * H;
    const f = stage.forestAt(x, z);
    if (rng() > f * 0.98 + 0.006) continue;
    if (stage.distanceToRoad(x, z) < 13) continue;
    stage.normalAt(x, z, nrm);
    if (nrm.y < 0.8 || !dry(x, z)) continue;
    const r = rng();
    const sp: Species = b.species.pine ? (r < 0.8 ? 'pine' : pick(rng())) : pick(r);
    trees.push({ x, z, y: stage.heightAt(x, z) - 0.15, rot: rng() * 6.28, s: 0.85 + rng() * 0.75, sp, bright: 0.75 + rng() * 0.35 });
    placed++;
  }
  // Desert / open scrub scattered everywhere.
  if (b.species.shrub || b.species.cactus) {
    const n = Math.round(3200 * quality);
    for (let k = 0; k < n; k++) {
      const x = stage.ox + rng() * W;
      const z = stage.oz + rng() * H;
      if (stage.distanceToRoad(x, z) < ROAD_HALF + 5 || !dry(x, z)) continue;
      trees.push({ x, z, y: stage.heightAt(x, z) - 0.1, rot: rng() * 6.28, s: 0.7 + rng() * 0.7, sp: pick(rng()), bright: 0.8 + rng() * 0.3 });
    }
  }

  // ---------------------------------------------------------------- shadow field
  // Soft tree/prop shadows baked into the ground colour.
  const shade = new Float32Array(stage.nx * stage.nz).fill(1);
  const sunOff = new THREE.Vector2(-sun.x, -sun.z).multiplyScalar(1 / Math.max(0.35, sun.y));
  const shadowK = b.shadow ?? 1;
  const addShadow = (x: number, z: number, r: number, height: number, k0: number) => {
    const k = Math.min(0.9, k0 * shadowK);
    const cx = x + sunOff.x * Math.min(8, height * 0.45);
    const cz = z + sunOff.y * Math.min(8, height * 0.45);
    const i0 = Math.floor((cx - r - stage.ox) / CELL);
    const j0 = Math.floor((cz - r - stage.oz) / CELL);
    const i1 = Math.ceil((cx + r - stage.ox) / CELL);
    const j1 = Math.ceil((cz + r - stage.oz) / CELL);
    for (let j = Math.max(0, j0); j <= Math.min(stage.nz - 1, j1); j++)
      for (let i = Math.max(0, i0); i <= Math.min(stage.nx - 1, i1); i++) {
        const dx = stage.ox + i * CELL - cx;
        const dz = stage.oz + j * CELL - cz;
        const d = Math.sqrt(dx * dx + dz * dz) / r;
        if (d >= 1) continue;
        const idx = j * stage.nx + i;
        shade[idx] = Math.max(0.42, shade[idx] * (1 - k * (1 - d * d)));
      }
  };
  for (const t of trees) {
    const [w, h] = TREE_DIM[t.sp];
    addShadow(t.x, t.z, w * 0.5 * t.s, h * t.s, t.sp === 'shrub' ? 0.3 : 0.4);
  }
  for (const o of stage.obstacles) if (o.kind === 'rock') addShadow(o.x, o.z, 1.6 * o.scale, 1.2, 0.35);
  for (const p of stage.props) if (p.kind === 'spectator' || p.kind === 'bale') addShadow(p.x, p.z, 1, 1.5, 0.25);
  const shadeAt = (x: number, z: number) => {
    const i = Math.round((x - stage.ox) / CELL);
    const j = Math.round((z - stage.oz) / CELL);
    if (i < 0 || j < 0 || i >= stage.nx || j >= stage.nz) return 1;
    return shade[j * stage.nx + i];
  };

  // ---------------------------------------------------------------- terrain colours
  const ca = new THREE.Color(b.groundColor);
  const cb = new THREE.Color(b.groundColor2);
  const c3 = new THREE.Color(b.groundColor3);
  const rock = new THREE.Color(b.rockColor);
  const verge = new THREE.Color(b.roadColor2).lerp(ca, 0.45);
  const floor = b.groundKind === 'snow' ? ca.clone().multiplyScalar(0.88) : new THREE.Color(b.treeColor2).lerp(ca, 0.45).multiplyScalar(0.85);
  const white = new THREE.Color(0xf4f7fa);
  const shore = new THREE.Color(b.roadColor).lerp(ca, 0.3);
  /** Writes the ground colour into `out` and returns [rockMix, dirtMix]. */
  const groundAt = (x: number, z: number, y: number, ny: number, d: number, out: THREE.Color): [number, number] => {
    const n = fbm(x / 30, z / 30, b.seed + 5, 2) * 0.5 + 0.5;
    out.copy(ca).lerp(cb, n);
    out.lerp(c3, smoothstep(-0.05, 0.45, fbm(x / 260, z / 260, b.seed + 21, 3)) * 0.7);
    const f = stage.forestAt(x, z);
    if (f > 0) out.lerp(floor, f * 0.6);
    const steep = smoothstep(0.86, 0.64, ny);
    out.lerp(rock, steep);
    if (y > b.snowLine) out.lerp(white, smoothstep(b.snowLine, b.snowLine + 50, y) * (1 - steep * 0.45));
    if (water !== null && y < water + 1.5) out.lerp(shore, smoothstep(water + 1.5, water + 0.2, y) * 0.8);
    let dirt = smoothstep(0.25, 0.6, fbm(x / 14, z / 14, b.seed + 41, 2)) * 0.35;
    if (d < ROAD_HALF + 4) {
      const v = smoothstep(ROAD_HALF + 4, ROAD_HALF + 1, d);
      out.lerp(verge, v);
      dirt = Math.max(dirt, v * 0.95);
    }
    return [steep, dirt];
  };

  const groundTex = T.groundTexture(b.groundKind, b.seed);
  const terrainMat = retroMaterial({
    map: groundTex,
    texGain: 1.65,
    terrain: { map2: T.dirtTexture(b.seed + 2), map3: T.rockTexture(b.seed + 3) },
  });

  // ---------------------------------------------------------------- terrain (near)
  const tmp = new THREE.Color();
  for (let cj = 0; cj < stage.nz - 1; cj += CHUNK) {
    for (let ci = 0; ci < stage.nx - 1; ci += CHUNK) {
      const w = Math.min(CHUNK, stage.nx - 1 - ci);
      const h = Math.min(CHUNK, stage.nz - 1 - cj);
      const vx = w + 1;
      const vz = h + 1;
      const pos = new Float32Array(vx * vz * 3);
      const nor = new Float32Array(vx * vz * 3);
      const col = new Float32Array(vx * vz * 3);
      const mix = new Float32Array(vx * vz * 2);
      for (let j = 0; j < vz; j++)
        for (let i = 0; i < vx; i++) {
          const gi = ci + i;
          const gj = cj + j;
          const x = stage.ox + gi * CELL;
          const z = stage.oz + gj * CELL;
          const y = stage.height[gj * stage.nx + gi];
          const k = (j * vx + i) * 3;
          pos[k] = x;
          pos[k + 1] = y;
          pos[k + 2] = z;
          stage.normalAt(x, z, nrm);
          nor[k] = nrm.x;
          nor[k + 1] = nrm.y;
          nor[k + 2] = nrm.z;
          const [m0, m1] = groundAt(x, z, y, nrm.y, stage.dist[gj * stage.nx + gi], tmp);
          tmp.multiplyScalar(shade[gj * stage.nx + gi]);
          col[k] = tmp.r;
          col[k + 1] = tmp.g;
          col[k + 2] = tmp.b;
          mix[(j * vx + i) * 2] = m0;
          mix[(j * vx + i) * 2 + 1] = m1;
        }
      const idx: number[] = [];
      for (let j = 0; j < h; j++)
        for (let i = 0; i < w; i++) {
          const a = j * vx + i;
          const b2 = a + 1;
          const c = a + vx;
          const d = c + 1;
          // Diagonal b–c matches Stage.cellSample triangulation.
          idx.push(a, c, b2, b2, c, d);
        }
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      geo.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
      geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
      geo.setAttribute('aMix', new THREE.BufferAttribute(mix, 2));
      geo.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(vx * vz * 2), 2));
      geo.setIndex(idx);
      geo.computeBoundingSphere();
      root.add(new THREE.Mesh(geo, terrainMat));
    }
  }
  // Curtain around the near terrain so no gap shows where the far ring meets it.
  {
    const pos: number[] = [];
    const edge = (i0: number, j0: number, di: number, dj: number, n: number) => {
      for (let k = 0; k < n; k++) {
        const ia = i0 + di * k;
        const ja = j0 + dj * k;
        const ib = ia + di;
        const jb = ja + dj;
        const xa = stage.ox + ia * CELL;
        const za = stage.oz + ja * CELL;
        const xb = stage.ox + ib * CELL;
        const zb = stage.oz + jb * CELL;
        const ya = stage.height[ja * stage.nx + ia];
        const yb = stage.height[jb * stage.nx + ib];
        pos.push(xa, ya, za, xb, yb, zb, xa, ya - 12, za, xb, yb, zb, xb, yb - 12, zb, xa, ya - 12, za);
      }
    };
    edge(0, 0, 1, 0, stage.nx - 1);
    edge(0, stage.nz - 1, 1, 0, stage.nx - 1);
    edge(0, 0, 0, 1, stage.nz - 1);
    edge(stage.nx - 1, 0, 0, 1, stage.nz - 1);
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    const n = pos.length / 3;
    geo.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(n * 3).map((_, i) => (i % 3 === 1 ? 1 : 0)), 3));
    colorGeo(geo, new THREE.Color(b.groundColor2).multiplyScalar(0.8).getHex());
    geo.setAttribute('aMix', new THREE.BufferAttribute(new Float32Array(n * 2), 2));
    root.add(new THREE.Mesh(geo, retroMaterial({ side: THREE.DoubleSide })));
  }

  // ---------------------------------------------------------------- terrain (far ring)
  // Out to beyond the haze distance; mountains grow with distance from the stage.
  const x0 = stage.ox;
  const z0 = stage.oz;
  const x1 = stage.ox + W;
  const z1 = stage.oz + H;
  const ext = b.fogFar * 2;
  const fx0 = Math.floor((x0 - ext) / FAR_CELL) * FAR_CELL;
  const fz0 = Math.floor((z0 - ext) / FAR_CELL) * FAR_CELL;
  const fnx = Math.ceil((x1 + ext - fx0) / FAR_CELL) + 1;
  const fnz = Math.ceil((z1 + ext - fz0) / FAR_CELL) + 1;
  {
    const hs = new Float32Array(fnx * fnz);
    const inside = new Uint8Array(fnx * fnz);
    for (let j = 0; j < fnz; j++)
      for (let i = 0; i < fnx; i++) {
        const x = fx0 + i * FAR_CELL;
        const z = fz0 + j * FAR_CELL;
        const dx = Math.max(x0 - x, 0, x - x1);
        const dz = Math.max(z0 - z, 0, z - z1);
        const out = Math.hypot(dx, dz);
        const k = j * fnx + i;
        if (x > x0 && x < x1 && z > z0 && z < z1) {
          inside[k] = 1;
          hs[k] = stage.heightAt(x, z) - 3;
        } else hs[k] = stage.farHeight(x, z, out);
      }
    const CH = 24;
    for (let cj = 0; cj < fnz - 1; cj += CH)
      for (let ci = 0; ci < fnx - 1; ci += CH) {
        const w = Math.min(CH, fnx - 1 - ci);
        const h = Math.min(CH, fnz - 1 - cj);
        const vx = w + 1;
        const vz = h + 1;
        const pos = new Float32Array(vx * vz * 3);
        const nor = new Float32Array(vx * vz * 3);
        const col = new Float32Array(vx * vz * 3);
        const mix = new Float32Array(vx * vz * 2);
        const idx: number[] = [];
        const nv = new THREE.Vector3();
        for (let j = 0; j < vz; j++)
          for (let i = 0; i < vx; i++) {
            const gi = ci + i;
            const gj = cj + j;
            const x = fx0 + gi * FAR_CELL;
            const z = fz0 + gj * FAR_CELL;
            const g = gj * fnx + gi;
            const y = hs[g];
            const hl = hs[gj * fnx + Math.max(0, gi - 1)];
            const hr = hs[gj * fnx + Math.min(fnx - 1, gi + 1)];
            const hd = hs[Math.max(0, gj - 1) * fnx + gi];
            const hu = hs[Math.min(fnz - 1, gj + 1) * fnx + gi];
            nv.set(hl - hr, 2 * FAR_CELL, hd - hu).normalize();
            const k = (j * vx + i) * 3;
            pos[k] = x;
            pos[k + 1] = y;
            pos[k + 2] = z;
            nor[k] = nv.x;
            nor[k + 1] = nv.y;
            nor[k + 2] = nv.z;
            const [m0, m1] = groundAt(x, z, y, nv.y, 1e9, tmp);
            // Distant forest patches read as darker ground.
            const f = stage.forestAt(x, z);
            if (f > 0) tmp.lerp(new THREE.Color(b.treeColor), f * 0.7 * (b.groundKind === 'snow' ? 0.6 : 1));
            col[k] = tmp.r;
            col[k + 1] = tmp.g;
            col[k + 2] = tmp.b;
            mix[(j * vx + i) * 2] = m0;
            mix[(j * vx + i) * 2 + 1] = m1;
          }
        for (let j = 0; j < h; j++)
          for (let i = 0; i < w; i++) {
            const g = (cj + j) * fnx + ci + i;
            if (inside[g] && inside[g + 1] && inside[g + fnx] && inside[g + fnx + 1]) continue;
            const a = j * vx + i;
            idx.push(a, a + vx, a + 1, a + 1, a + vx, a + vx + 1);
          }
        if (!idx.length) continue;
        const geo = new THREE.BufferGeometry();
        geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
        geo.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
        geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
        geo.setAttribute('aMix', new THREE.BufferAttribute(mix, 2));
        geo.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(vx * vz * 2), 2));
        geo.setIndex(idx);
        geo.computeBoundingSphere();
        root.add(new THREE.Mesh(geo, terrainMat));
      }
  }

  // ---------------------------------------------------------------- water
  if (water !== null && b.water) {
    const geo = colorGeo(new THREE.PlaneGeometry(fnx * FAR_CELL, fnz * FAR_CELL).rotateX(-Math.PI / 2), b.water.color);
    const m = new THREE.Mesh(geo, retroMaterial({ water: true, gloss: b.water.ice ? 0.15 : 1 }));
    m.position.set(fx0 + (fnx * FAR_CELL) / 2, water, fz0 + (fnz * FAR_CELL) / 2);
    root.add(m);
  }

  // ---------------------------------------------------------------- road ribbon
  {
    const half = ROAD_HALF + 0.9;
    const cols = [-half, -ROAD_HALF, -ROAD_HALF * 0.45, 0, ROAD_HALF * 0.45, ROAD_HALF, half];
    const step = 2;
    const rows = Math.floor((stage.length - 1) / step) + 1;
    const pos: number[] = [];
    const nor: number[] = [];
    const col: number[] = [];
    const uv: number[] = [];
    const rc = new THREE.Color(b.roadColor);
    const rc2 = new THREE.Color(b.roadColor2);
    const iceCol = new THREE.Color(0xb8cede);
    for (let r = 0; r < rows; r++) {
      const i = r * step;
      const px = stage.xs[i];
      const pz = stage.zs[i];
      const sx = -stage.dzs[i];
      const sz = stage.dxs[i];
      for (let c = 0; c < cols.length; c++) {
        const x = px + sx * cols[c];
        const z = pz + sz * cols[c];
        const edge = c === 0 || c === cols.length - 1;
        pos.push(x, stage.heightAt(x, z) + (edge ? 0.02 : 0.07), z);
        stage.normalAt(x, z, nrm);
        nor.push(nrm.x, nrm.y, nrm.z);
        const n = fbm(x / 12, z / 12, b.seed + 11, 2) * 0.5 + 0.5;
        tmp.copy(rc).lerp(rc2, n);
        if (edge) tmp.lerp(verge, 0.7);
        else if (stage.iceAt(x, z)) tmp.lerp(iceCol, 0.5);
        tmp.multiplyScalar(shadeAt(x, z));
        col.push(tmp.r, tmp.g, tmp.b);
        uv.push((cols[c] + half) / (2 * half), i / 18);
      }
    }
    const idx: number[] = [];
    const C = cols.length;
    for (let r = 0; r < rows - 1; r++)
      for (let c = 0; c < C - 1; c++) {
        const a = r * C + c;
        const b2 = a + 1;
        const cc = a + C;
        const d = cc + 1;
        idx.push(a, b2, cc, b2, d, cc);
      }
    // Wet roads (and ice) pick up sky reflections.
    const sheen = Math.max((b.wet ?? 0) * 0.35, b.ice ? 0.12 : 0);
    const roadMat = retroMaterial({ map: T.roadTexture(b.seed + 1, b.roadKind), texGain: 1.65, reflect: sheen, spec: sheen * 1.4, gloss: 40 });
    const piece = 60;
    for (let r0 = 0; r0 < rows - 1; r0 += piece) {
      const r1 = Math.min(rows - 1, r0 + piece);
      const geo = new THREE.BufferGeometry();
      const sl = (arr: number[], n: number) => new Float32Array(arr.slice(r0 * C * n, (r1 + 1) * C * n));
      geo.setAttribute('position', new THREE.BufferAttribute(sl(pos, 3), 3));
      geo.setAttribute('normal', new THREE.BufferAttribute(sl(nor, 3), 3));
      geo.setAttribute('color', new THREE.BufferAttribute(sl(col, 3), 3));
      geo.setAttribute('uv', new THREE.BufferAttribute(sl(uv, 2), 2));
      const pidx: number[] = [];
      for (let k = r0 * (C - 1) * 6; k < r1 * (C - 1) * 6; k++) pidx.push(idx[k] - r0 * C);
      geo.setIndex(pidx);
      geo.computeBoundingSphere();
      root.add(new THREE.Mesh(geo, roadMat));
    }
  }

  // ---------------------------------------------------------------- trees & bushes
  {
    const cards: Record<Species, () => THREE.Texture[]> = {
      pine: () => [
        T.pineCard(b.seed + 1, b.treeColor, b.treeColor2, b.trunkColor, b.snowCaps),
        T.pineCard(b.seed + 2, b.treeColor2, b.treeColor, b.trunkColor, b.snowCaps),
      ],
      leafy: () => [T.leafyCard(b.seed + 3, 0x4f7a2e, 0x3a6224, b.trunkColor, false), T.leafyCard(b.seed + 4, 0x6a8a32, 0x4a6e28, b.trunkColor, false)],
      birch: () => [T.leafyCard(b.seed + 5, 0x7a9a3a, 0x5a7e2c, b.trunkColor, true)],
      cactus: () => [T.cactusCard(b.seed + 6)],
      shrub: () => [T.shrubCard(b.seed + 7, 0x6a7040, true), T.shrubCard(b.seed + 8, 0x7a7a48, true)],
    };
    for (const sp of Object.keys(cards) as Species[]) {
      const list = trees.filter((t) => t.sp === sp);
      if (!list.length) continue;
      const texs = cards[sp]();
      const [w, h] = TREE_DIM[sp];
      const geo = crossCard(w, h, sp === 'shrub' ? 2 : 3);
      texs.forEach((tex, vi) => {
        const mat = retroMaterial({ map: tex, alphaTest: true, foliage: true, side: THREE.DoubleSide, texGain: 1, wind: sp === 'cactus' ? 0 : 0.35 });
        instanced(root, geo, mat, list.filter((_, i) => i % texs.length === vi));
      });
    }
    // Small undergrowth bushes along forest edges.
    if (b.species.leafy || b.species.pine) {
      const list: Inst[] = [];
      const n = Math.round(1800 * quality * (b.groundKind === 'snow' ? 0.4 : 1));
      for (let k = 0; k < n; k++) {
        const i = Math.floor(rng() * stage.length);
        const side = rng() < 0.5 ? -1 : 1;
        const off = ROAD_HALF + 3 + Math.pow(rng(), 1.3) * 40;
        const x = stage.xs[i] - stage.dzs[i] * side * off + (rng() - 0.5) * 3;
        const z = stage.zs[i] + stage.dxs[i] * side * off + (rng() - 0.5) * 3;
        if (stage.distanceToRoad(x, z) < ROAD_HALF + 2.5 || !dry(x, z)) continue;
        list.push({ x, z, y: stage.heightAt(x, z) - 0.1, rot: rng() * 6.28, s: 0.6 + rng() * 0.7, bright: 0.75 + rng() * 0.35 });
      }
      const tex = T.shrubCard(b.seed + 9, b.groundKind === 'snow' ? 0x3a4a3a : 0x46682a, false);
      instanced(root, crossCard(2.4, 1.6, 2), retroMaterial({ map: tex, alphaTest: true, foliage: true, side: THREE.DoubleSide, texGain: 1, wind: 0.6 }), list);
    }
  }

  // ---------------------------------------------------------------- grass & flowers
  {
    const n = Math.round(18000 * quality * b.grass);
    const plain: Inst[] = [];
    const flowery: Inst[] = [];
    for (let k = 0; k < n; k++) {
      const i = Math.floor(rng() * stage.length);
      const side = rng() < 0.5 ? -1 : 1;
      const far = rng() < 0.3;
      const off = ROAD_HALF + 0.8 + (far ? 10 + rng() * 50 : Math.pow(rng(), 1.7) * 14);
      const x = stage.xs[i] - stage.dzs[i] * side * off + (rng() - 0.5) * 2;
      const z = stage.zs[i] + stage.dxs[i] * side * off + (rng() - 0.5) * 2;
      if (stage.distanceToRoad(x, z) < ROAD_HALF + 0.6 || !dry(x, z, 0.2)) continue;
      stage.normalAt(x, z, nrm);
      if (nrm.y < 0.75) continue;
      // Thin out under dense forest.
      if (rng() < stage.forestAt(x, z) * 0.6) continue;
      const it = { x, z, y: stage.heightAt(x, z) - 0.05, rot: rng() * 3.14, s: 0.6 + rng() * 0.8, sy: 0.7 + rng() * 0.6, bright: 0.62 + rng() * 0.35 };
      if (b.flowers && rng() < 0.18) flowery.push(it);
      else plain.push(it);
    }
    const geo = crossCard(0.8, 0.5, 2);
    const mk = (flowers: boolean, seed: number) =>
      retroMaterial({ map: T.tuftCard(seed, b.grassColor, flowers), alphaTest: true, foliage: true, side: THREE.DoubleSide, texGain: 1, wind: 1.6 });
    instanced(root, geo, mk(false, b.seed + 31), plain, 120);
    if (flowery.length) instanced(root, geo, mk(true, b.seed + 32), flowery, 120);
  }

  // ---------------------------------------------------------------- rocks
  {
    const rockGeo = (seed: number) => rockGeometry(seed, b.rockColor);
    const mat = retroMaterial({ map: T.rockTexture(b.seed + 50), texGain: 1.6 });
    const big: Inst[] = [];
    for (const o of stage.obstacles)
      if (o.kind === 'rock') big.push({ x: o.x, z: o.z, y: stage.heightAt(o.x, o.z) - 0.3, rot: (o.x * 1.7) % 6.28, s: o.scale, bright: 0.85 + ((o.z * 3.1) % 1 + 1) % 1 * 0.3 });
    // Pebbles and small stones in the verge (no collision).
    const small: Inst[] = [];
    const ns = Math.round(1400 * quality * (b.groundKind === 'snow' ? 0.3 : 1));
    for (let k = 0; k < ns; k++) {
      const i = Math.floor(rng() * stage.length);
      const side = rng() < 0.5 ? -1 : 1;
      const off = ROAD_HALF + 1.2 + rng() * 9;
      const x = stage.xs[i] - stage.dzs[i] * side * off;
      const z = stage.zs[i] + stage.dxs[i] * side * off;
      if (stage.distanceToRoad(x, z) < ROAD_HALF + 1) continue;
      small.push({ x, z, y: stage.heightAt(x, z) - 0.2, rot: rng() * 6.28, s: 0.12 + rng() * 0.25, bright: 0.8 + rng() * 0.4 });
    }
    instanced(root, rockGeo(1), mat, big.filter((_, i) => i % 2 === 0));
    instanced(root, rockGeo(7), mat, big.filter((_, i) => i % 2 === 1));
    instanced(root, rockGeo(3), mat, small);
  }

  // ---------------------------------------------------------------- marker poles
  {
    const poleGeo = colorGeo(new THREE.BoxGeometry(0.12, 1.2, 0.12).translate(0, 0.6, 0), 0xf2f2f2);
    const tipGeo = colorGeo(new THREE.BoxGeometry(0.14, 0.25, 0.14).translate(0, 1.15, 0), 0xd83a2a);
    const refl = colorGeo(new THREE.BoxGeometry(0.15, 0.08, 0.15).translate(0, 0.9, 0), 0x202020);
    const geo = mergeGeometries([poleGeo, tipGeo, refl])!;
    const list: Inst[] = [];
    for (let i = 10; i < stage.length; i += 16) {
      for (const side of [-1, 1]) {
        const x = stage.xs[i] - stage.dzs[i] * side * (ROAD_HALF + 1.4);
        const z = stage.zs[i] + stage.dxs[i] * side * (ROAD_HALF + 1.4);
        list.push({ x, z, y: stage.heightAt(x, z), rot: 0, s: 1 });
      }
    }
    instanced(root, geo, retroMaterial(), list, 300);
  }

  // ---------------------------------------------------------------- rally dressing
  {
    const groundY = (x: number, z: number) => stage.heightAt(x, z);
    const props = stage.props;
    // Chevron boards
    const board = new THREE.PlaneGeometry(1.7, 0.8).translate(0, 1.25, 0.06);
    const boardL = board.clone();
    const uvL = boardL.getAttribute('uv');
    for (let i = 0; i < uvL.count; i++) uvL.setX(i, 1 - uvL.getX(i));
    const chevTex = T.chevronTexture();
    for (const [dir, g] of [
      [1, board],
      [-1, boardL],
    ] as const) {
      const list = props.filter((p) => p.kind === 'chevron' && p.dir === dir).map((p) => ({ x: p.x, y: groundY(p.x, p.z), z: p.z, rot: p.rot }));
      const merged = placeMerged(colorGeo(g, 0xffffff), list);
      if (merged) root.add(new THREE.Mesh(merged, retroMaterial({ map: chevTex, texGain: 1, side: THREE.DoubleSide })));
    }
    const postGeo = mergeGeometries([
      colorGeo(new THREE.BoxGeometry(0.08, 1.6, 0.08).translate(-0.6, 0.8, 0), 0x3a3a3a),
      colorGeo(new THREE.BoxGeometry(0.08, 1.6, 0.08).translate(0.6, 0.8, 0), 0x3a3a3a),
    ])!;
    const posts = placeMerged(
      postGeo,
      props.filter((p) => p.kind === 'chevron' || p.kind === 'board').map((p) => ({ x: p.x, y: groundY(p.x, p.z), z: p.z, rot: p.rot, s: p.kind === 'board' ? 1.6 : 1 })),
    );
    if (posts) root.add(new THREE.Mesh(posts, retroMaterial()));

    // Start-area boards
    const boards = props.filter((p) => p.kind === 'board').map((p) => ({ x: p.x, y: groundY(p.x, p.z), z: p.z, rot: p.rot, s: 1.6 }));
    const bgeo = placeMerged(colorGeo(new THREE.PlaneGeometry(2.4, 0.6).translate(0, 1.55 / 1.6 + 0.4, 0.07), 0xffffff), boards);
    if (bgeo) root.add(new THREE.Mesh(bgeo, retroMaterial({ map: T.bannerTexture('RETRO RALLY', '#1f3c8a', '#f2c21a'), texGain: 1, side: THREE.DoubleSide })));

    // Straw bales
    const bales = props.filter((p) => p.kind === 'bale').map((p) => ({ x: p.x, z: p.z, y: groundY(p.x, p.z) - 0.05, rot: p.rot, s: 1, bright: 0.85 + (p.seed % 7) * 0.04 }));
    if (bales.length) {
      const g = colorGeo(new THREE.CylinderGeometry(0.62, 0.62, 1.25, 10).rotateX(Math.PI / 2).translate(0, 0.6, 0), 0xd8c07a);
      instanced(root, g, retroMaterial({ map: T.strawTexture(b.seed + 60), texGain: 1.6 }), bales, 300);
    }

    // Spectators: clothes take the instance colour; heads/legs stay natural.
    const people = props.filter((p) => p.kind === 'spectator');
    if (people.length) {
      const legs = colorGeo(new THREE.BoxGeometry(0.36, 0.82, 0.22).translate(0, 0.41, 0), 0x2a3040);
      const head = colorGeo(new THREE.BoxGeometry(0.24, 0.26, 0.24).translate(0, 1.6, 0), 0xd8a888);
      const hair = colorGeo(new THREE.BoxGeometry(0.26, 0.08, 0.26).translate(0, 1.74, 0), 0x3a2a1a);
      const rest = mergeGeometries([legs, head, hair])!;
      const torso = colorGeo(new THREE.BoxGeometry(0.46, 0.62, 0.28).translate(0, 1.13, 0), 0xffffff);
      const armsDown = mergeGeometries([
        colorGeo(new THREE.BoxGeometry(0.12, 0.58, 0.14).translate(0.3, 1.12, 0), 0xffffff),
        colorGeo(new THREE.BoxGeometry(0.12, 0.58, 0.14).translate(-0.3, 1.12, 0), 0xffffff),
      ])!;
      const armsUp = mergeGeometries([
        colorGeo(new THREE.BoxGeometry(0.12, 0.6, 0.14).translate(0.3, 1.7, 0), 0xffffff),
        colorGeo(new THREE.BoxGeometry(0.12, 0.58, 0.14).translate(-0.3, 1.12, 0), 0xffffff),
      ])!;
      const jackets = [0xc8202a, 0x1f4aa0, 0xf2c21a, 0x2e8a4a, 0xe8e4da, 0x222222, 0xe86a1a, 0x7a3a9a];
      const restList: Inst[] = [];
      const down: Inst[] = [];
      const up: Inst[] = [];
      for (const p of people) {
        const s = 0.92 + (p.seed % 13) / 13 * 0.16;
        const base = { x: p.x, z: p.z, y: groundY(p.x, p.z), rot: p.rot, s };
        restList.push({ ...base, bright: 0.85 + (p.seed % 5) * 0.05 });
        const it = { ...base, tint: new THREE.Color(jackets[p.seed % jackets.length]) };
        (p.seed % 4 === 0 ? up : down).push(it);
      }
      const mat = retroMaterial();
      instanced(root, rest, mat, restList, 300);
      instanced(root, mergeGeometries([torso, armsDown])!, mat, down, 300);
      if (up.length) instanced(root, mergeGeometries([torso.clone(), armsUp])!, mat, up, 300);
    }

    // Tape posts and red/white tape
    const tposts = props.filter((p) => p.kind === 'tapePost').map((p) => ({ x: p.x, z: p.z, y: groundY(p.x, p.z), rot: 0, s: 1 }));
    if (tposts.length) instanced(root, colorGeo(new THREE.BoxGeometry(0.05, 1.0, 0.05).translate(0, 0.5, 0), 0x666666), retroMaterial(), tposts, 300);
    if (stage.tapes.length) {
      const pos: number[] = [];
      const col: number[] = [];
      const red = new THREE.Color(0xd8202a);
      const wht = new THREE.Color(0xf2f2f2);
      let flip = 0;
      for (const [ax, az, bx, bz] of stage.tapes) {
        const len = Math.hypot(bx - ax, bz - az);
        const n = Math.max(1, Math.round(len / 0.6));
        for (let k = 0; k < n; k++) {
          const t0 = k / n;
          const t1 = (k + 1) / n;
          const xa = ax + (bx - ax) * t0;
          const za = az + (bz - az) * t0;
          const xb = ax + (bx - ax) * t1;
          const zb = az + (bz - az) * t1;
          const sag = (t: number) => -0.12 * 4 * t * (1 - t);
          const ya = groundY(ax, az) * (1 - t0) + groundY(bx, bz) * t0 + 0.9 + sag(t0);
          const yb = groundY(ax, az) * (1 - t1) + groundY(bx, bz) * t1 + 0.9 + sag(t1);
          pos.push(xa, ya, za, xb, yb, zb, xa, ya - 0.08, za, xb, yb, zb, xb, yb - 0.08, zb, xa, ya - 0.08, za);
          const c = flip++ % 2 ? red : wht;
          for (let v = 0; v < 6; v++) col.push(c.r, c.g, c.b);
        }
      }
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
      const nn = pos.length / 3;
      geo.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(nn * 3).map((_, i) => (i % 3 === 1 ? 1 : 0)), 3));
      geo.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(nn * 2), 2));
      root.add(new THREE.Mesh(geo, retroMaterial({ side: THREE.DoubleSide })));
    }
  }

  // ---------------------------------------------------------------- gantries
  const gantry = (index: number, color: number, label: string) => {
    const g = gantryGroup(color, label);
    g.position.set(stage.xs[index], stage.ys[index], stage.zs[index]);
    g.rotation.y = Math.atan2(stage.dxs[index], stage.dzs[index]) + Math.PI;
    root.add(g);
  };
  gantry(stage.startIndex, 0x2a7a3a, 'START');
  stage.checkpoints.forEach((c, i) => gantry(c, 0x2a4a9a, `SPLIT ${i + 1}`));
  gantry(stage.finishIndex, 0xb02a2a, 'FINISH');

  return root;
}

export function buildSky(b: Biome): THREE.Mesh {
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(10, 32, 16), skyMaterial(b.cloudiness, b.cloudColor));
  mesh.renderOrder = -1;
  mesh.frustumCulled = false;
  return mesh;
}

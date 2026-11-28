// Turns Stage data into low-poly meshes: terrain chunks, road ribbon,
// instanced trees/rocks, marker poles, start/finish gantries and a sky dome.

import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { ROAD_HALF, Stage } from './stage';
import { noiseTexture, retroMaterial } from './retro';
import { fbm, smoothstep } from './noise';

const CHUNK = 32; // cells per terrain chunk side

function colorGeo(geo: THREE.BufferGeometry, hex: number): THREE.BufferGeometry {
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

export { colorGeo };

export function buildStageScene(stage: Stage): THREE.Group {
  const root = new THREE.Group();
  const b = stage.biome;
  const groundKind = b.id === 'alpine' ? 'snow' : b.id === 'desert' ? 'sand' : 'grass';
  const groundMat = retroMaterial({ map: noiseTexture(32, b.seed, groundKind), worldUv: true, uvScale: 1 / 6 });
  const roadMat = retroMaterial({ map: noiseTexture(32, b.seed + 1, 'gravel'), uvScale: 1 });

  // ---------------------------------------------------------------- terrain
  const ca = new THREE.Color(b.groundColor);
  const cb = new THREE.Color(b.groundColor2);
  const rock = new THREE.Color(b.rockColor);
  const verge = new THREE.Color(b.roadColor2).lerp(ca, 0.45);
  const tmp = new THREE.Color();
  const nrm = { x: 0, y: 1, z: 0 };
  const CELL = 2.5;
  for (let cj = 0; cj < stage.nz - 1; cj += CHUNK) {
    for (let ci = 0; ci < stage.nx - 1; ci += CHUNK) {
      const w = Math.min(CHUNK, stage.nx - 1 - ci);
      const h = Math.min(CHUNK, stage.nz - 1 - cj);
      const vx = w + 1;
      const vz = h + 1;
      const pos = new Float32Array(vx * vz * 3);
      const nor = new Float32Array(vx * vz * 3);
      const col = new Float32Array(vx * vz * 3);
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
          const n = fbm(x / 30, z / 30, b.seed + 5, 2) * 0.5 + 0.5;
          tmp.copy(ca).lerp(cb, n);
          const steep = smoothstep(0.82, 0.62, nrm.y);
          tmp.lerp(rock, steep);
          if (b.snowCaps && y > 18) tmp.lerp(new THREE.Color(0xffffff), smoothstep(18, 30, y) * (1 - steep * 0.6));
          const d = stage.dist[gj * stage.nx + gi];
          if (d < ROAD_HALF + 4) tmp.lerp(verge, smoothstep(ROAD_HALF + 4, ROAD_HALF + 1, d));
          col[k] = tmp.r;
          col[k + 1] = tmp.g;
          col[k + 2] = tmp.b;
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
      geo.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(vx * vz * 2), 2));
      geo.setIndex(idx);
      geo.computeBoundingSphere();
      root.add(new THREE.Mesh(geo, groundMat));
    }
  }

  // ---------------------------------------------------------------- road ribbon
  {
    const cols = [-ROAD_HALF - 0.9, -ROAD_HALF, 0, ROAD_HALF, ROAD_HALF + 0.9];
    const us = [0, 0.05, 0.5, 0.95, 1];
    const step = 2;
    const rows = Math.floor((stage.length - 1) / step) + 1;
    const pos: number[] = [];
    const nor: number[] = [];
    const col: number[] = [];
    const uv: number[] = [];
    const rc = new THREE.Color(b.roadColor);
    const rc2 = new THREE.Color(b.roadColor2);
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
        if (edge) tmp.lerp(ca, 0.55);
        col.push(tmp.r, tmp.g, tmp.b);
        uv.push(us[c], i / 7);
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
    // Split the ribbon into pieces so it can be frustum-culled.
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
      const m = new THREE.Mesh(geo, roadMat);
      root.add(m);
    }
  }

  // ---------------------------------------------------------------- trees & rocks
  {
    const sceneryMat = retroMaterial();
    const trunk = colorGeo(new THREE.CylinderGeometry(0.22, 0.3, 2.2, 5).translate(0, 1.1, 0), b.trunkColor);
    let crown: THREE.BufferGeometry;
    if (b.treeShape === 'pine') {
      const c1 = colorGeo(new THREE.ConeGeometry(2.2, 4, 6).translate(0, 3.6, 0), b.treeColor);
      const c2 = colorGeo(new THREE.ConeGeometry(1.6, 3.2, 6).translate(0, 5.6, 0), b.treeColor2);
      const parts = [c1, c2];
      if (b.snowCaps) parts.push(colorGeo(new THREE.ConeGeometry(0.8, 1.4, 6).translate(0, 7.0, 0), 0xf4f8fc));
      crown = mergeGeometries(parts)!;
    } else {
      crown = colorGeo(new THREE.IcosahedronGeometry(1.8, 0).translate(0, 3.4, 0), b.treeColor);
    }
    const treeGeo = mergeGeometries([trunk, crown])!;
    const rockGeo = colorGeo(new THREE.DodecahedronGeometry(1.3, 0).scale(1, 0.7, 1.1).translate(0, 0.4, 0), b.rockColor);

    const trees = stage.obstacles.filter((o) => o.kind === 'tree');
    const rocks = stage.obstacles.filter((o) => o.kind === 'rock');
    const m4 = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const s = new THREE.Vector3();
    const p = new THREE.Vector3();
    const up = new THREE.Vector3(0, 1, 0);
    const inst = (geo: THREE.BufferGeometry, list: typeof trees, tall: number) => {
      const mesh = new THREE.InstancedMesh(geo, sceneryMat, list.length);
      list.forEach((o, i) => {
        q.setFromAxisAngle(up, (o.x * 13.1 + o.z * 7.7) % 6.28);
        s.set(o.scale, o.scale * tall, o.scale);
        p.set(o.x, stage.heightAt(o.x, o.z) - 0.2, o.z);
        m4.compose(p, q, s);
        mesh.setMatrixAt(i, m4);
        const v = 0.8 + ((o.x * 3.7 + o.z * 1.3) % 1 + 1) % 1 * 0.4;
        mesh.setColorAt(i, tmp.setRGB(v, v, v));
      });
      mesh.computeBoundingSphere();
      return mesh;
    };
    if (trees.length) root.add(inst(treeGeo, trees, 1.1));
    if (rocks.length) root.add(inst(rockGeo, rocks, 1));
  }

  // ---------------------------------------------------------------- marker poles
  {
    const poleGeo = colorGeo(new THREE.BoxGeometry(0.12, 1.2, 0.12).translate(0, 0.6, 0), 0xf2f2f2);
    const tipGeo = colorGeo(new THREE.BoxGeometry(0.14, 0.25, 0.14).translate(0, 1.15, 0), 0xd83a2a);
    const geo = mergeGeometries([poleGeo, tipGeo])!;
    const positions: THREE.Vector3[] = [];
    for (let i = 10; i < stage.length; i += 16) {
      for (const side of [-1, 1]) {
        const x = stage.xs[i] - stage.dzs[i] * side * (ROAD_HALF + 1.4);
        const z = stage.zs[i] + stage.dxs[i] * side * (ROAD_HALF + 1.4);
        positions.push(new THREE.Vector3(x, stage.heightAt(x, z), z));
      }
    }
    const mesh = new THREE.InstancedMesh(geo, retroMaterial(), positions.length);
    const m4 = new THREE.Matrix4();
    positions.forEach((p, i) => mesh.setMatrixAt(i, m4.makeTranslation(p.x, p.y, p.z)));
    mesh.computeBoundingSphere();
    root.add(mesh);
  }

  // ---------------------------------------------------------------- verge tufts
  // Dense small detail right beside the road: the main cue for sensing speed.
  {
    const tuftColor = b.id === 'alpine' ? 0xc4ccd8 : b.id === 'desert' ? 0x8a7a40 : 0x3e6a26;
    const blade = (rot: number) =>
      colorGeo(new THREE.PlaneGeometry(0.9, 0.55).translate(0, 0.25, 0).rotateY(rot), tuftColor);
    const geo = mergeGeometries([blade(0), blade(Math.PI / 2)])!;
    const mat = retroMaterial({ side: THREE.DoubleSide });
    let seed = b.seed * 31 + 7;
    const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    const mats: THREE.Matrix4[] = [];
    const q = new THREE.Quaternion();
    const up = new THREE.Vector3(0, 1, 0);
    for (let i = 0; i < stage.length; i += 2 + rnd() * 2) {
      const k = Math.floor(i);
      for (const side of [-1, 1]) {
        const off = ROAD_HALF + 0.9 + rnd() * rnd() * 7;
        const x = stage.xs[k] - stage.dzs[k] * side * off;
        const z = stage.zs[k] + stage.dxs[k] * side * off;
        if (stage.distanceToRoad(x, z) < ROAD_HALF + 0.7) continue;
        const sc = 0.6 + rnd() * 0.9;
        q.setFromAxisAngle(up, rnd() * Math.PI);
        mats.push(new THREE.Matrix4().compose(new THREE.Vector3(x, stage.heightAt(x, z) - 0.05, z), q, new THREE.Vector3(sc, sc * (0.7 + rnd() * 0.6), sc)));
      }
    }
    const mesh = new THREE.InstancedMesh(geo, mat, mats.length);
    mats.forEach((m4, i) => {
      mesh.setMatrixAt(i, m4);
      const v = 0.75 + rnd() * 0.45;
      mesh.setColorAt(i, tmp.setRGB(v, v, v));
    });
    mesh.computeBoundingSphere();
    root.add(mesh);
  }

  // ---------------------------------------------------------------- gantries
  const gantry = (index: number, color: number, label: string) => {
    const g = new THREE.Group();
    const post = colorGeo(new THREE.BoxGeometry(0.4, 5, 0.4).translate(0, 2.5, 0), 0x333338);
    const w = ROAD_HALF * 2 + 2.4;
    const beam = colorGeo(new THREE.BoxGeometry(w, 1.1, 0.3).translate(0, 5, 0), color);
    const mat = retroMaterial();
    const l = new THREE.Mesh(post, mat);
    l.position.x = -w / 2;
    const r = new THREE.Mesh(post, mat);
    r.position.x = w / 2;
    g.add(l, r, new THREE.Mesh(beam, mat));
    // Banner text drawn on a canvas.
    const cv = document.createElement('canvas');
    cv.width = 128;
    cv.height = 16;
    const ctx = cv.getContext('2d')!;
    ctx.fillStyle = '#' + new THREE.Color(color).getHexString();
    ctx.fillRect(0, 0, 128, 16);
    ctx.fillStyle = '#fff';
    ctx.font = 'bold 13px monospace';
    ctx.textAlign = 'center';
    ctx.fillText(label, 64, 13);
    const tex = new THREE.CanvasTexture(cv);
    tex.magFilter = tex.minFilter = THREE.NearestFilter;
    tex.generateMipmaps = false;
    const sign = new THREE.Mesh(
      colorGeo(new THREE.PlaneGeometry(w * 0.9, 0.9).translate(0, 5, 0.17), 0xffffff),
      retroMaterial({ map: tex, unlit: true, side: THREE.DoubleSide, texGain: 1 }),
    );
    g.add(sign);
    const x = stage.xs[index];
    const z = stage.zs[index];
    g.position.set(x, stage.ys[index], z);
    g.rotation.y = Math.atan2(stage.dxs[index], stage.dzs[index]) + Math.PI;
    root.add(g);
  };
  gantry(stage.startIndex, 0x2a7a3a, 'START');
  stage.checkpoints.forEach((c, i) => gantry(c, 0x2a4a9a, `SPLIT ${i + 1}`));
  gantry(stage.finishIndex, 0xb02a2a, 'FINISH');

  return root;
}

export function buildSky(top: number, horizon: number, ground: number): THREE.Mesh {
  const geo = new THREE.SphereGeometry(900, 16, 10);
  const pos = geo.getAttribute('position');
  const col = new Float32Array(pos.count * 3);
  const ct = new THREE.Color(top);
  const ch = new THREE.Color(horizon);
  const cg = new THREE.Color(ground);
  const c = new THREE.Color();
  for (let i = 0; i < pos.count; i++) {
    const y = pos.getY(i) / 900;
    if (y >= 0) c.copy(ch).lerp(ct, Math.pow(y, 0.6));
    else c.copy(ch).lerp(cg, Math.min(1, -y * 4));
    col[i * 3] = c.r;
    col[i * 3 + 1] = c.g;
    col[i * 3 + 2] = c.b;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  const m = retroMaterial({ unlit: true, side: THREE.BackSide, fog: false });
  m.depthWrite = false;
  const mesh = new THREE.Mesh(geo, m);
  mesh.renderOrder = -1;
  mesh.frustumCulled = false;
  return mesh;
}

// Things to see from the road: windmills, a ruined castle, piers and a small
// harbour. Built from flat-shaded coloured triangles like the village houses.

import * as THREE from 'three';
import { SEA_LEVEL } from './coast';
import { boat } from './coastMesh';
import type { Landmark, RoadLike } from './features';
import { mulberry32 } from './noise';
import { retroMaterial } from './retro';
import { GB } from './structures';
import { SURF, surfaceAtlas } from './atlas';

function windmill(root: THREE.Object3D, gb: GB, stage: Pick<RoadLike, 'biome' | 'groundAt'>, m: Landmark): THREE.Object3D {
  const b = stage.biome;
  const y = stage.groundAt(m.x, m.z) - 0.4;
  const white = b.houseStyle === 'stone' ? 0x9a948a : 0xe8e2d4;
  const cap = b.houseStyle === 'med' ? 0xa8482e : 0x4a3a30;
  gb.at(m.x, y, m.z, m.rot);
  // An eight-sided tower, narrowing upward.
  const ring = (r: number, h: number) => Array.from({ length: 8 }, (_, k) => [Math.cos((k / 8) * Math.PI * 2) * r, h, Math.sin((k / 8) * Math.PI * 2) * r] as [number, number, number]);
  const low = ring(2.5, 0);
  const high = ring(1.6, 9);
  const tip = ring(1.85, 9);
  for (let k = 0; k < 8; k++) {
    const n = (k + 1) % 8;
    gb.surf = b.houseStyle === 'stone' ? SURF.STONE : SURF.PLASTER;
    gb.quad(low[k], low[n], high[n], high[k], white, 0.86 + (k % 3) * 0.07);
    gb.surf = SURF.SHINGLE;
    gb.tri(tip[k], tip[n], [0, 11.6, 0], cap, 0.85 + (k % 2) * 0.15);
  }
  gb.surf = SURF.STONE;
  gb.cylinder(0, 0, 2.7, -0.6, 0.5, 0x8a867e, 0, 0x8a867e, 8);
  gb.surf = SURF.BOARDS;
  gb.box(0, 1.1, 2.42, 1.1, 2.2, 0.16, 0x5a4030);
  gb.surf = SURF.GLASS;
  gb.box(0, 5.4, 1.95, 0.6, 0.8, 0.2, 0x2a3440);
  gb.surf = SURF.GRAIN;
  gb.box(0, 4.92, 2.0, 0.8, 0.08, 0.3, white);
  // Gallery round the cap.
  gb.surf = SURF.TIMBER;
  for (let k = 0; k < 8; k++) {
    const a = (k / 8) * Math.PI * 2;
    gb.box(Math.cos(a) * 2.05, 8.3, Math.sin(a) * 2.05, 0.08, 0.9, 0.08, 0x4a3a30);
  }
  // Sails on their own so they can turn.
  const sails = new GB();
  sails.at(0, 0, 0, 0);
  sails.surf = SURF.TIMBER;
  sails.box(0, 0, 0, 0.6, 0.6, 0.5, 0x3a2e26);
  for (let k = 0; k < 4; k++) {
    const a = (k * Math.PI) / 2;
    const c = Math.cos(a);
    const s = Math.sin(a);
    const at = (along: number, across: number): [number, number, number] => [c * along - s * across, s * along + c * across, 0.1];
    sails.surf = SURF.TIMBER;
    sails.quad(at(0.2, -0.08), at(6.4, -0.08), at(6.4, 0.08), at(0.2, 0.08), 0x5a4636);
    sails.surf = SURF.PLASTER;
    sails.quad(at(1.5, 0.08), at(6.3, 0.08), at(6.3, 1.25), at(1.5, 1.25), 0xe2d8c4, 0.95);
    sails.surf = SURF.TIMBER;
    for (let r = 1.9; r < 6.3; r += 1.1) sails.quad(at(r, 0.08), at(r + 0.09, 0.08), at(r + 0.09, 1.25), at(r, 1.25), 0x5a4636);
  }
  const wheel = new THREE.Mesh(sails.geometry()!, retroMaterial({ side: THREE.DoubleSide, atlas: surfaceAtlas() }));
  wheel.position.set(m.x + Math.sin(m.rot) * 2.25, y + 8.6, m.z + Math.cos(m.rot) * 2.25);
  wheel.rotation.order = 'YXZ';
  wheel.rotation.y = m.rot;
  wheel.rotation.z = (m.seed % 100) / 60;
  root.add(wheel);
  return wheel;
}

function ruin(gb: GB, stage: Pick<RoadLike, 'biome' | 'groundAt'>, m: Landmark): void {
  const b = stage.biome;
  const rng = mulberry32(m.seed);
  const stone = new THREE.Color(b.rockColor).lerp(new THREE.Color(0xa89c88), 0.45).getHex();
  const snow = b.groundKind === 'snow' ? 0xe8ecf2 : stone;
  const wall = (lx: number, lz: number, w: number, d: number, h: number) => {
    const c = Math.cos(m.rot);
    const s = Math.sin(m.rot);
    const x = m.x + lx * c + lz * s;
    const z = m.z - lx * s + lz * c;
    gb.at(x, stage.groundAt(x, z) - 0.8, z, m.rot);
    gb.surf = SURF.STONE;
    gb.box(0, (h + 0.8) / 2, 0, w, h + 0.8, d, stone, snow);
  };
  // Broken curtain walls of a square keep, each block a different height.
  const R = 7.5;
  for (const [ux, uz, along] of [
    [0, -1, true],
    [0, 1, true],
    [-1, 0, false],
    [1, 0, false],
  ] as const) {
    for (let t = -R + 1; t <= R - 1; t += 1.9) {
      if (rng() < 0.22 || (uz === 1 && Math.abs(t) < 2.4)) continue; // breaches and the gate
      wall(ux * R + (along ? t : 0), uz * R + (along ? 0 : t), along ? 1.95 : 1.1, along ? 1.1 : 1.95, 1.2 + rng() * 4.2);
    }
  }
  // One tower still standing, with its battlements.
  const H = 11 + rng() * 3;
  wall(-R, -R, 4.2, 4.2, H);
  for (const [px, pz] of [
    [-1.6, -1.6],
    [1.6, -1.6],
    [-1.6, 1.6],
    [1.6, 1.6],
  ]) wall(-R + px, -R + pz, 1, 1, H + 1.2);
  wall(R, -R, 3.4, 3.4, H * 0.5);
}

/** A wooden pier from (x, z) running `len` m along heading `rot`. */
function pier(gb: GB, stage: Pick<RoadLike, 'biome' | 'groundAt'>, x: number, z: number, rot: number, len: number): void {
  const deck = SEA_LEVEL + 0.9;
  gb.at(x, 0, z, rot);
  gb.surf = SURF.TIMBER;
  const s = Math.sin(rot);
  const c = Math.cos(rot);
  for (let t = -4; t < len; t += 1.4) gb.box(0, deck, t + 0.7, 2.6, 0.18, 1.3, 0x8a6e4e, 0x9a7e5a);
  for (let t = -2; t < len; t += 4)
    for (const off of [-1.2, 1.2]) {
      const bed = stage.groundAt(x + s * t + c * off, z + c * t - s * off) - 0.4;
      const top = deck + 0.7;
      gb.box(off, (bed + top) / 2, t, 0.26, top - bed, 0.26, 0x5a4634);
    }
}

function harbour(root: THREE.Object3D, gb: GB, stage: Pick<RoadLike, 'biome' | 'groundAt'>, m: Landmark): void {
  const rng = mulberry32(m.seed);
  const c = Math.cos(m.rot);
  const s = Math.sin(m.rot);
  /** Local (along the shore, out to sea) to world. */
  const at = (u: number, v: number) => ({ x: m.x + u * c + v * s, z: m.z - u * s + v * c });
  // Stone quay along the waterfront.
  gb.at(m.x, 0, m.z, m.rot);
  gb.surf = SURF.STONE;
  gb.box(0, SEA_LEVEL - 0.3, 0, 36, 2.6, 3.4, 0x8e887c, 0xa8a294);
  gb.surf = SURF.STEEL;
  for (let u = -16; u <= 16; u += 4) gb.box(u, SEA_LEVEL + 1.25, 1.4, 0.35, 0.5, 0.35, 0x2a2a30);
  for (const u of [-14, 2, 15]) {
    const p = at(u, 1.5);
    pier(gb, stage, p.x, p.z, m.rot, 15 + rng() * 6);
  }
  // A crane at one end.
  gb.at(m.x, 0, m.z, m.rot);
  gb.surf = SURF.STEEL;
  gb.box(-17, SEA_LEVEL + 4, -0.5, 0.6, 6.2, 0.6, 0xd8a020);
  gb.box(-17, SEA_LEVEL + 7, 2, 0.45, 0.45, 6.4, 0xd8a020);
  gb.box(-17, SEA_LEVEL + 5.6, 5, 0.08, 2.4, 0.08, 0x2a2a30);
  // Boat sheds on the landward side, and crates on the quay.
  const walls = [0xc8452e, 0x2e5a8a, 0xe8e2d4, 0xd8a040];
  for (let u = -12; u <= 13; u += 8.4) {
    const p = at(u, -7.5);
    const y = stage.groundAt(p.x, p.z) - 0.3;
    gb.at(p.x, y, p.z, m.rot);
    const h = 3 + rng() * 1.2;
    const wc = walls[Math.floor(rng() * walls.length)];
    gb.surf = SURF.BOARDS;
    gb.box(0, h / 2, 0, 5.4, h, 5, wc);
    gb.roof(5.4, 5, h, 0.55, 0.3, 0x4a3a34, wc, { roof: SURF.METAL, gable: SURF.BOARDS, fascia: 0xe8e2d4 });
    gb.box(0, 1.5, 2.52, 3.2, 3, 0.08, 0x3a3430);
  }
  gb.at(m.x, 0, m.z, m.rot);
  gb.surf = SURF.BOARDS;
  for (let k = 0; k < 9; k++) {
    const w = 0.6 + rng() * 0.5;
    gb.box(-10 + rng() * 22, SEA_LEVEL + 1 + w / 2, -0.8 + rng() * 1.4, w, w, w, 0x9a7a4e);
  }
  const mat = retroMaterial({ side: THREE.DoubleSide });
  for (let k = 0; k < 6; k++) {
    const p = at(-12 + k * 5.2 + rng() * 2, 8 + rng() * 9);
    const mesh = new THREE.Mesh(boat(Math.floor(rng() * 1000)), mat);
    mesh.position.set(p.x, SEA_LEVEL, p.z);
    mesh.rotation.y = m.rot + (rng() - 0.5) * 0.6;
    mesh.scale.setScalar(0.7 + rng() * 0.3);
    root.add(mesh);
  }
}

/** Adds every landmark of the stage; returns the wheels that should turn. */
export function addLandmarks(root: THREE.Object3D, stage: Pick<RoadLike, 'biome' | 'groundAt'>, landmarks: Landmark[]): THREE.Object3D[] {
  const gb = new GB();
  const spinners: THREE.Object3D[] = [];
  for (const m of landmarks) {
    if (m.kind === 'windmill') spinners.push(windmill(root, gb, stage, m));
    else if (m.kind === 'ruin') ruin(gb, stage, m);
    else if (m.kind === 'harbour') harbour(root, gb, stage, m);
    else {
      gb.at(0, 0, 0, 0);
      pier(gb, stage, m.x, m.z, m.rot, 14 + (m.seed % 9));
    }
  }
  const geo = gb.geometry();
  if (geo) root.add(new THREE.Mesh(geo, retroMaterial({ side: THREE.DoubleSide, atlas: surfaceAtlas() })));
  return spinners;
}

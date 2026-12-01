// The start and finish areas: the public roads a stage starts from and ends
// at, the service park before the start (tents, vans, cars, flags) and the
// stop control past the finish, and the signs where the stage road meets the
// public road.

import * as THREE from 'three';
import { SURF, surfaceAtlas } from './atlas';
import { Drape, onGround } from './ground';
import type { DV } from './ground';
import { mulberry32, smoothstep } from './noise';
import { retroMaterial } from './retro';
import type { Biome } from './biomes';
import type { HeightSource } from './ground';
import type { EndProp, Junction } from './stage';
import { GB } from './structures';
import * as T from './textures';

/** Team colours of the service tents and vans. */
const TEAMS = [0xc8202a, 0x1f4aa0, 0xf2c21a, 0x2e8a4a, 0xe86a1a, 0xe8e4da, 0x7a3a9a, 0x222428];

/** What the ends stand on: the fixed stage or the endless road. */
export interface EndsSource extends HeightSource {
  readonly biome: Biome;
  junctions: Junction[];
  endProps: EndProp[];
  /** Names the town on the signpost. */
  signSeed: number;
}

/** A public road: tarmac with white edge lines and a dashed centre line. */
function junctionRoad(stage: EndsSource, j: Junction, drape: Drape): void {
  const b = stage.biome;
  const snow = b.roadKind === 'snow';
  const road = new THREE.Color(snow ? 0xc4cad4 : 0x56565a);
  const line = new THREE.Color(snow ? 0xe0e6ee : 0xe8e8e2);
  const verge = new THREE.Color(b.roadColor2).lerp(new THREE.Color(b.groundColor), 0.5);
  const hw = j.hw;
  // Across the road: verge, edge line, lane, centre line, lane, edge line, verge.
  const cols = [-hw - 0.7, -hw, -hw + 0.18, -hw + 0.34, -0.07, 0.07, hw - 0.34, hw - 0.18, hw, hw + 0.7];
  const STEP = 1.5;
  const tmp = new THREE.Color();
  const row = (t: number): DV[] => {
    // Lines drawn in 3 m dashes along the middle; fainter under snow.
    const dash = Math.floor((t + 1000) / 3) % 2 === 0;
    return cols.map((o, c) => {
      tmp.copy(road);
      if (c === 0 || c === cols.length - 1) tmp.copy(verge);
      else if (c === 2 || c === 3 || c === 6 || c === 7) tmp.lerp(line, snow ? 0.25 : 0.9);
      else if ((c === 4 || c === 5) && dash) tmp.lerp(line, snow ? 0.2 : 0.85);
      // Wider and paler where it meets the stage road.
      const x = j.x + j.ux * t - j.uz * o;
      const z = j.z + j.uz * t + j.ux * o;
      return { x, z, a: [tmp.r, tmp.g, tmp.b, (o + hw + 0.7) / (2 * hw + 1.4), t / 18] };
    });
  };
  let prev = row(-j.a);
  for (let t = -j.a + STEP; t <= j.b + 1e-6; t += STEP) {
    const next = row(t);
    for (let c = 0; c < cols.length - 1; c++) {
      drape.tri(prev[c], prev[c + 1], next[c]);
      drape.tri(prev[c + 1], next[c + 1], next[c]);
    }
    prev = next;
  }
}

function tent(gb: GB, p: EndProp, y: number): void {
  const r = mulberry32(p.seed);
  const team = TEAMS[Math.floor(r() * TEAMS.length)];
  gb.at(p.x, y, p.z, p.rot);
  gb.surf = SURF.STEEL;
  for (const [x, z] of [[-2.5, -2.5], [2.5, -2.5], [-2.5, 2.5], [2.5, 2.5]]) gb.box(x, 1.25, z, 0.1, 2.5, 0.1, 0x9a9a9e);
  // A peaked canopy in the team's colour, with a white valance.
  gb.surf = SURF.PLASTER;
  const e = 2.65;
  const top: [number, number, number] = [0, 3.5, 0];
  const c: [number, number, number][] = [[-e, 2.5, -e], [e, 2.5, -e], [e, 2.5, e], [-e, 2.5, e]];
  for (let k = 0; k < 4; k++) gb.tri(c[k], c[(k + 1) % 4], top, team, 0.85 + (k % 2) * 0.15);
  for (let k = 0; k < 4; k++) {
    const a = c[k];
    const b = c[(k + 1) % 4];
    gb.quad([a[0], 2.2, a[2]], [b[0], 2.2, b[2]], b, a, 0xf2f0ea);
  }
  // Back wall, and a workbench and tyres inside.
  gb.quad([-e, 0, -e], [e, 0, -e], [e, 2.5, -e], [-e, 2.5, -e], team, 0.7);
  gb.surf = SURF.BOARDS;
  gb.box(-1.2, 0.45, -2, 2, 0.9, 0.7, 0x6a6a70);
  gb.surf = SURF.STEEL;
  for (let k = 0; k < 3; k++) gb.box(1.6, 0.17 + k * 0.32, -1.9, 0.62, 0.3, 0.62, 0x222224);
}

function van(gb: GB, p: EndProp, y: number): void {
  const r = mulberry32(p.seed);
  const team = TEAMS[Math.floor(r() * TEAMS.length)];
  gb.at(p.x, y, p.z, p.rot);
  gb.surf = SURF.METAL;
  // Box body behind a cab with a sloping windscreen.
  gb.box(0, 1.55, -0.6, 2.0, 2.3, 3.8, 0xe8e8e4);
  gb.box(0, 1.7, -0.6, 2.02, 0.5, 3.82, team);
  gb.box(0, 1.0, 1.9, 1.95, 1.3, 1.2, 0xe8e8e4);
  gb.surf = SURF.GLASS;
  gb.quad([-0.92, 1.65, 2.5], [0.92, 1.65, 2.5], [0.88, 2.35, 1.85], [-0.88, 2.35, 1.85], 0x28323e);
  gb.surf = SURF.STEEL;
  for (const [x, z] of [[-0.95, 1.7], [0.95, 1.7], [-0.95, -1.6], [0.95, -1.6]]) gb.box(x, 0.36, z, 0.3, 0.72, 0.72, 0x1c1c1e);
}

/** A rally car parked up: a low wedge on four wheels, in team colours. */
function car(gb: GB, p: EndProp, y: number): void {
  const r = mulberry32(p.seed);
  const body = TEAMS[Math.floor(r() * TEAMS.length)];
  gb.at(p.x, y, p.z, p.rot);
  gb.surf = SURF.METAL;
  gb.box(0, 0.62, 0, 1.75, 0.6, 4.0, body);
  gb.surf = SURF.GLASS;
  gb.quad([-0.75, 0.92, 0.7], [0.75, 0.92, 0.7], [0.65, 1.32, -0.1], [-0.65, 1.32, -0.1], 0x28323e);
  gb.box(0, 1.12, -0.75, 1.4, 0.4, 1.3, 0x28323e);
  gb.surf = SURF.METAL;
  gb.box(0, 1.34, -0.75, 1.36, 0.05, 1.3, body);
  gb.box(0, 1.05, -1.95, 1.5, 0.08, 0.35, 0x222224);
  gb.surf = SURF.STEEL;
  for (const [x, z] of [[-0.85, 1.3], [0.85, 1.3], [-0.85, -1.3], [0.85, -1.3]]) gb.box(x, 0.32, z, 0.26, 0.64, 0.64, 0x1c1c1e);
}

function flag(gb: GB, p: EndProp, y: number): void {
  const r = mulberry32(p.seed);
  gb.at(p.x, y, p.z, p.rot);
  gb.surf = SURF.STEEL;
  gb.box(0, 2.5, 0, 0.08, 5, 0.08, 0xd8d8dc);
  // A tall "feather" banner.
  gb.surf = SURF.PLASTER;
  const c = TEAMS[Math.floor(r() * TEAMS.length)];
  gb.quad([0.04, 1.4, 0], [0.04, 4.9, 0], [0.75, 4.6, 0], [0.7, 1.4, 0], c);
}

/** Adds the public roads and everything at the stage's ends. */
export function addEnds(root: THREE.Object3D, stage: EndsSource): void {
  const b = stage.biome;
  if (stage.junctions.length) {
    const drape = new Drape(stage, 0.04, [3, 2], 0.02);
    for (const j of stage.junctions) junctionRoad(stage, j, drape);
    const tarmac = b.roadKind !== 'snow';
    const wet = (b.wet ?? 0) * 0.5;
    const mat = onGround(retroMaterial({ map: T.roadTexture(b.seed + 4, tarmac ? 'tarmac' : 'snow'), texGain: 1.65, roadEdge: true, reflect: Math.max(wet, 0.05), spec: wet * 1.4 + 0.1, gloss: 40 }), 3);
    root.add(new THREE.Mesh(drape.geometry(['color', 'uv']), mat));
  }
  const gb = new GB();
  const y = (p: EndProp) => stage.heightAt(p.x, p.z);
  for (const p of stage.endProps) {
    if (p.kind === 'tent') tent(gb, p, y(p));
    else if (p.kind === 'van') van(gb, p, y(p));
    else if (p.kind === 'car') car(gb, p, y(p));
    else if (p.kind === 'flag') flag(gb, p, y(p));
    else {
      // Posts of the boards and signs.
      gb.at(p.x, y(p), p.z, p.rot);
      gb.surf = SURF.STEEL;
      gb.box(0, p.kind === 'sign' ? 1.3 : 1.0, 0, 0.09, p.kind === 'sign' ? 2.6 : 2.0, 0.09, 0x5a5a5e);
      if (p.kind === 'giveway') {
        // A red-rimmed triangle, point down.
        gb.surf = SURF.PLASTER;
        gb.tri([-0.5, 2.2, 0.06], [0.5, 2.2, 0.06], [0, 1.35, 0.06], 0xc82a22);
        gb.tri([-0.34, 2.12, 0.08], [0.34, 2.12, 0.08], [0, 1.55, 0.08], 0xf2f0ea);
      }
    }
  }
  const geo = gb.geometry();
  if (geo) root.add(new THREE.Mesh(geo, retroMaterial({ side: THREE.DoubleSide, atlas: surfaceAtlas() })));
  // Boards with writing on them.
  const boards = (kind: EndProp['kind'], w: number, h: number, lift: number, tex: THREE.Texture) => {
    const list = stage.endProps.filter((p) => p.kind === kind);
    if (!list.length) return;
    const mat = retroMaterial({ map: tex, texGain: 1, side: THREE.DoubleSide });
    for (const p of list) {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h).translate(0, lift, 0.06), mat);
      m.position.set(p.x, y(p), p.z);
      m.rotation.y = p.rot;
      root.add(m);
    }
  };
  boards('stop', 1.3, 0.9, 1.75, T.bannerTexture('STOP', '#c82a22', '#fff', 128, 88));
  boards('sign', 1.8, 0.42, 2.35, T.bannerTexture(signName(stage.signSeed), '#1f5a3a', '#fff', 192, 44));
  void smoothstep;
}

/** Where the public road goes: a made-up town. */
function signName(seed: number): string {
  const r = mulberry32(seed * 7 + 5);
  const a = ['NOR', 'SAL', 'MER', 'KIR', 'VAL', 'AST', 'RIV', 'COL', 'ELM', 'PEN'];
  const e = ['BURG', 'TON', 'ZANO', 'VIK', 'DORF', 'BRIDGE', 'MONT', 'HAM', 'OS', 'MOUTH'];
  return `${a[Math.floor(r() * a.length)]}${e[Math.floor(r() * e.length)]} ${2 + Math.floor(r() * 30)}`;
}

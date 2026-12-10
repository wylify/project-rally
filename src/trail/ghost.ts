// The trail ghost: a bare-bones Baja Bug in the rally ghost's style
// (cars/ghostModel.ts): one pale see-through mesh, wheels that do not turn.
// What has to read at a glance is the outline: the round cabin and tail, the
// flared fenders, the big tyres, the roof lamps and the stingers. It is tinted
// by the bug's livery.

import * as THREE from 'three';
import { GhostModel } from '../cars/ghostModel';
import { Mesher, v } from '../cars/geom';
import type { V } from '../cars/geom';
import { BAR, BUGGY_LAYOUT, STINGER } from './buggyParts';
import { settings } from '../settings';
import { buggyLivery } from './liveries';
import type { BuggyColors } from './types';

/** z, bottom, belt line, half-width at the belt, roof edge, its half-width, crown. */
type Section = [number, number, number, number, number, number, number];

/** Tail to nose: one sweep up the tail, a long round roof, an upright screen, a low nose. */
const BODY: Section[] = [
  [-1.83, 0.2, 0.31, 0.46, 0.36, 0.34, 0.38],
  [-1.55, 0.05, 0.43, 0.64, 0.57, 0.49, 0.66],
  [-1.17, -0.2, 0.47, 0.69, 0.8, 0.545, 0.91],
  [-0.66, -0.29, 0.47, 0.71, 0.936, 0.57, 1.04],
  [0.05, -0.29, 0.46, 0.71, 0.946, 0.57, 1.042],
  [0.52, -0.29, 0.46, 0.69, 0.89, 0.565, 0.955],
  [0.7, -0.28, 0.42, 0.665, 0.47, 0.6, 0.54],
  [1.5, -0.22, 0.3, 0.6, 0.41, 0.49, 0.545],
  [2.15, -0.09, 0.07, 0.37, 0.13, 0.27, 0.21],
];

/** Spans (by their first section) that are glass: side windows, and the windscreen. */
const SIDE_GLASS = [2, 3, 4];
const SCREEN = 5;

/** Half the tyre's width. */
const TYRE = 0.17;

function body(m: Mesher, pale: number, light: number): void {
  const ring = ([z, bottom, belt, w, edge, we, crown]: Section, s: number): V[] => [v((w - 0.07) * s, bottom, z), v(w * s, belt, z), v(we * s, edge, z), v(0, crown, z)];
  for (let i = 0; i < BODY.length - 1; i++) {
    const inside = v(0, 0, (BODY[i][0] + BODY[i + 1][0]) / 2);
    for (const s of [1, -1]) {
      const a = ring(BODY[i], s);
      const b = ring(BODY[i + 1], s);
      const hex = [pale, SIDE_GLASS.includes(i) ? light : pale, i === SCREEN ? light : pale];
      for (let k = 0; k < 3; k++) m.quad([a[k], a[k + 1], b[k], b[k + 1]], null, inside, hex[k]);
    }
  }
  for (const end of [BODY[0], BODY[BODY.length - 1]]) {
    const outline = [...ring(end, 1), ...ring(end, -1).slice(0, 3).reverse()];
    const inside = v(0, (end[1] + end[6]) / 2, 0);
    for (let k = 1; k < outline.length - 1; k++) m.tri([outline[0], outline[k], outline[k + 1]], null, inside, pale);
  }
}

/** A flared arch over a wheel, from angle `a0` to `a1` (0 = ahead, 90 = on top). */
function fender(m: Mesher, s: number, zc: number, a0: number, a1: number, pale: number, light: number): void {
  const y = -0.34;
  const n = 5;
  const at = (i: number, x: number, r: number): V => {
    const a = THREE.MathUtils.degToRad(a0 + ((a1 - a0) * i) / n);
    return v(x * s, y + Math.sin(a) * r, zc + Math.cos(a) * r);
  };
  for (let i = 0; i < n; i++) {
    m.quad([at(i, 0.66, 0.62), at(i, 0.99, 0.665), at(i + 1, 0.66, 0.62), at(i + 1, 0.99, 0.665)], null, v(0.8 * s, y, zc), pale);
    // The lit lip along the outside.
    m.quad([at(i, 0.99, 0.665), at(i, 0.99, 0.6), at(i + 1, 0.99, 0.665), at(i + 1, 0.99, 0.6)], null, v(0, y, zc), light);
  }
}

function buggyGhostGeometry(colors: BuggyColors): THREE.BufferGeometry {
  const m = new Mesher([0, 0]);
  const white = new THREE.Color(0xffffff);
  // Washed well towards white, so every livery still looks like a ghost.
  const pale = new THREE.Color(colors.body).lerp(white, 0.62).getHex();
  const light = new THREE.Color(colors.accent).lerp(white, 0.85).getHex();
  const L = BUGGY_LAYOUT;
  const wheelY = L.mountY - L.restDrop;

  body(m, pale, light);

  for (const s of [1, -1]) {
    fender(m, s, L.frontZ, 25, 165, pale, light);
    fender(m, s, L.rearZ, 10, 160, pale, light);
    // Running board.
    m.box(0.34, 0.05, 1.54, 0.76 * s, -0.215, 0.02, pale);
    // Wheels: eight-sided drums with only their outer face.
    for (const z of [L.frontZ, L.rearZ]) {
      const x = L.mountX * s;
      m.add(new THREE.CylinderGeometry(L.wheelRadius, L.wheelRadius, TYRE * 2, 8, 1, true).rotateZ(Math.PI / 2).translate(x, wheelY, z), pale);
      m.add(new THREE.CircleGeometry(L.wheelRadius, 8).rotateY((Math.PI / 2) * s).translate(x + TYRE * s, wheelY, z), light);
    }
    // Roof lamps on the front of the rack, and the stinger behind.
    for (const x of BAR.xs) m.add(new THREE.CylinderGeometry(BAR.r, BAR.r, 0.1, 8).rotateX(Math.PI / 2).translate(x * s, BAR.y, BAR.z), light);
    m.tube(v(STINGER.x * s, -0.12, -1.8), v(STINGER.x * s, STINGER.y, STINGER.z), 0.06, light, 5);
    // Rack rail.
    m.tube(v(0.5 * s, 1.1, -0.72), v(0.5 * s, 1.1, BAR.z), 0.025, light, 4);
  }
  for (const z of [-0.72, BAR.z]) m.tube(v(0.5, 1.1, z), v(-0.5, 1.1, z), 0.025, light, 4);

  const { geo, pivot } = m.build(0.75);
  return geo.translate(pivot.x, pivot.y, pivot.z);
}

let ghost: { model: GhostModel; key: string } | null = null;

/** The bug's ghost, tinted by a livery (the player's chosen one by default).
 *  There is one: another livery reshapes it in place, so a ghost already in
 *  the scene follows. */
export function buggyGhost(colors: BuggyColors = buggyLivery(settings.trailBuggyColor).colors): GhostModel {
  const key = `${colors.body}:${colors.accent}`;
  if (!ghost) ghost = { model: new GhostModel(buggyGhostGeometry(colors)), key };
  else if (ghost.key !== key) {
    ghost.model.root.geometry.dispose();
    ghost.model.root.geometry = buggyGhostGeometry(colors);
    ghost.key = key;
  }
  return ghost.model;
}

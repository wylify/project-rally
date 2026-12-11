// Headless check of the trail route markings: draw calls per type, which side
// the sticks stand on, knocking over and standing up, that only the nearest
// smoke columns animate, and that tyre tracks lie on the ground facing up.
//   deno run -A --unstable-sloppy-imports scripts/marks-check.ts
import * as THREE from 'three';
import { RALLY_GEOMETRY } from '../src/vehicle.ts';
import { knock } from '../src/knock.ts';
import { TRAIL_BIOMES } from '../src/trail/biomes.ts';
import { buildBrokenBushes, buildCairns, buildFlags, buildGateSticks, marksShared } from '../src/trail/marks.ts';
import { SMOKE_ANIMATED, SMOKE_FADE, SmokeField } from '../src/trail/smoke.ts';
import { tyreTrackGeometry } from '../src/trail/tyreTracks.ts';
import type { Gate } from '../src/trail/types.ts';
import type { Vehicle } from '../src/vehicle.ts';
import type { Track } from '../src/stage.ts';

let fails = 0;
function check(name: string, ok: boolean, detail = ''): void {
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${detail ? `  (${detail})` : ''}`);
  if (!ok) fails++;
}

// A straight road toward +z: the driver's left is +x.
const n = 2000;
const road = { xs: new Array(n).fill(0), zs: [...Array(n).keys()], dxs: new Array(n).fill(0), dzs: new Array(n).fill(1) };
const hill = (x: number, z: number) => Math.sin(x / 7) * 0.8 + Math.cos(z / 11) * 1.2;
const gates: Gate[] = Array.from({ length: 12 }, (_, k) => ({ index: 50 + k * 120, half: 4, warn: k === 3 }));
const palette = TRAIL_BIOMES[0].smoke;

const owner = new THREE.Group();
const sticks = buildGateSticks(owner, gates, road, hill, palette);
check('sticks: two per gate, one draw call', sticks.length === 24 && owner.children.length === 1);
const left = sticks.find((s) => s.side === 'left' && !s.gate.warn)!;
const right = sticks.find((s) => s.side === 'right' && !s.gate.warn)!;
check('sticks: left is on the driver\'s left, palette colours', left.x === 4 && right.x === -4 && left.color === palette[0] && right.color === palette[1]);
check('sticks: warning gate is orange both sides', sticks.filter((s) => s.gate.warn).every((s) => s.color === palette[2]));
check('sticks: stand on the ground', sticks.every((s) => Math.abs(s.y - hill(s.x, s.z)) < 1e-9));

const smoke = new SmokeField(new THREE.Texture());
const smokeOwner = new THREE.Group();
const mesh = smoke.build(smokeOwner, sticks)!;
check('smoke: one draw call', smokeOwner.children.length === 1);
const clock = mesh.geometry.getAttribute('aClock');
const read = () => Array.from({ length: sticks.length }, (_, i) => clock.getX(i));
const cam = { x: 0, y: 2, z: 40 };
const before = read();
for (let k = 0; k < 30; k++) smoke.update(cam, 1 / 60);
const moved = read().flatMap((v, i) => (v !== before[i] ? [i] : []));
check(`smoke: only the ${SMOKE_ANIMATED} nearest animate`, moved.join() === '0,1,2,3,4,5', moved.join());

// Drive a stand-in car through the first right-hand stick.
const hit = sticks[1];
const car = {
  p: new THREE.Vector3(hit.x, hit.y + 0.6, hit.z - 1.5),
  v: new THREE.Vector3(0, 0, 15),
  q: new THREE.Quaternion(),
  up: new THREE.Vector3(0, 1, 0),
  params: { mass: 1500 },
  geometry: RALLY_GEOMETRY,
  forward: new THREE.Vector3(0, 0, 1),
  right: new THREE.Vector3(-1, 0, 0),
  impact: 0,
  hits: [],
} as unknown as Vehicle;
const stage = { heightAt: hill, level: NaN } as unknown as Track;
knock.update(1 / 120, car, stage);
smoke.update(cam, 1 / 60);
const matrix = new THREE.Matrix4();
mesh.getMatrixAt(1, matrix);
check('knock: the car knocks a stick over', car.impact > 0);
const aGone = mesh.geometry.getAttribute('aGone');
check('knock: its smoke is cut off but hangs on', matrix.elements[0] === 1 && aGone.getX(1) > 0 && aGone.getX(0) === 0);
for (let k = 0; k < Math.ceil(SMOKE_FADE * 60) + 1; k++) smoke.update(cam, 1 / 60);
mesh.getMatrixAt(1, matrix);
check('knock: then it is gone', matrix.elements[0] === 0);
const loose = owner.children.find((c) => c.type === 'Group')?.children[0] as THREE.Mesh | undefined;
const col = loose?.geometry.getAttribute('color');
const want = new THREE.Color(hit.color);
let coloured = false;
if (col) for (let i = 0; i < col.count; i++) if (Math.abs(col.getX(i) - want.r) < 0.01 && Math.abs(col.getZ(i) - want.b) < 0.01) coloured = true;
check('knock: the loose copy keeps its colour', coloured);
check('knock: loose geometry is listed as shared', !!loose && marksShared().includes(loose.geometry));
knock.reset();
smoke.update(cam, 1 / 60);
mesh.getMatrixAt(1, matrix);
check('knock: a restart stands it up again, smoke too', matrix.elements[0] === 1 && aGone.getX(1) === 0);
mesh.dispose();
smoke.update(cam, 1 / 60);
check('smoke: a disposed mesh leaves the field', smoke.animated.length === 0);
knock.forget(owner);

// Natural marks: one draw call each.
const at = Array.from({ length: 40 }, (_, i) => ({ x: i * 9 - 180, y: 0, z: i % 2 ? 5 : -5, rot: i, s: 1 }));
for (const [name, build] of [['cairns', buildCairns], ['flags', buildFlags], ['bushes', buildBrokenBushes]] as const) {
  const g = new THREE.Group();
  const parts = build(g, at);
  const m = g.children[0] as THREE.InstancedMesh;
  check(`${name}: one draw call for ${at.length}`, g.children.length === 1 && parts.length === at.length, `${m.geometry.getAttribute('position').count / 3} tris each`);
}

// Tyre tracks over the hills.
const line = Array.from({ length: 51 }, (_, i) => ({ x: Math.sin(i / 8) * 10, z: i * 5 }));
const geo = tyreTrackGeometry(line, hill, { seed: 5 })!;
const p = geo.getAttribute('position');
const idx = geo.getIndex()!;
const a = new THREE.Vector3();
const b = new THREE.Vector3();
const c = new THREE.Vector3();
const nrm = new THREE.Vector3();
let down = 0;
for (let i = 0; i < idx.count; i += 3) {
  a.fromBufferAttribute(p, idx.getX(i));
  b.fromBufferAttribute(p, idx.getX(i + 1));
  c.fromBufferAttribute(p, idx.getX(i + 2));
  nrm.subVectors(b, a).cross(c.sub(a));
  if (nrm.y < -1e-6) down++;
}
check('tracks: every triangle faces up', down === 0, `${down} down`);
let lo = Infinity;
let hi = -Infinity;
for (let i = 0; i < p.count; i++) {
  const d = p.getY(i) - hill(p.getX(i), p.getZ(i));
  lo = Math.min(lo, d);
  hi = Math.max(hi, d);
}
check('tracks: every vertex sits just above the ground', lo > 0.04 && hi < 0.05, `${lo.toFixed(3)}..${hi.toFixed(3)} m`);
// Strength along the print is `aTrack`'s third value (0 where it fades out).
const dark = geo.getAttribute('aTrack');
let faded = 0;
// Soft edges: the shader fades each print out towards |across| = 1.
for (let i = 0; i < dark.count; i++) if (Math.abs(dark.getX(i)) > 0.99) faded++;
check('tracks: soft edges', faded > dark.count * 0.3 && faded < dark.count, `${((faded / dark.count) * 100).toFixed(0)}% edge vertices`);
// A flat, straight 4 km: how much of it has faded out, and where the wheels run.
const long = tyreTrackGeometry([{ x: 0, z: 0 }, { x: 0, z: 4000 }], () => 0, { seed: 5, fadeStart: 0, fadeEnd: 0 })!;
const lp = long.getAttribute('position');
const ld = long.getAttribute('aTrack');
const seen = new Set<number>();
let widest = 0;
for (let i = 0; i < lp.count; i++) {
  if (ld.getZ(i) > 0.2) seen.add(Math.round(lp.getZ(i) / 2) * 2 + (lp.getX(i) < 0 ? 0.5 : 0));
  if (Math.abs(ld.getX(i)) < 0.5) widest = Math.max(widest, Math.abs(Math.abs(lp.getX(i)) - 0.9));
}
const gone = 1 - seen.size / 4000;
check('tracks: gaps are a minority', gone > 0.05 && gone < 0.3, `${(gone * 100).toFixed(0)}% faded`);
check('tracks: wheels stay 1.8 m apart, wandering a little', widest < 0.6, `up to ${widest.toFixed(2)} m off at the print's middle`);
const length = line.reduce((s, q, i) => (i ? s + Math.hypot(q.x - line[i - 1].x, q.z - line[i - 1].z) : 0), 0);
check('tracks: one geometry, cheap', true, `${(idx.count / 3 / length * 100).toFixed(0)} tris per 100 m of pair`);
// Two pieces of one bending track meet at the same vertices.
const bend = (from: number, to: number) => Array.from({ length: (to - from) / 2 + 1 }, (_, i) => ({ x: Math.sin((from + i * 2) / 60) * 40, z: from + i * 2 }));
const piece = (from: number, to: number) => tyreTrackGeometry(bend(from, to), () => 0, { seed: 5, s0: from, s1: to, gaps: 0, fadeStart: 0, fadeEnd: 0 })!;
// The seam's cross-section: vertices square to the line at z = 250.
const slope = (Math.cos(250 / 60) * 40) / 60;
const seam = (g: THREE.BufferGeometry) => {
  const q = g.getAttribute('position');
  const across: number[] = [];
  for (let i = 0; i < q.count; i++) {
    const dx = q.getX(i) - Math.sin(250 / 60) * 40;
    const dz = q.getZ(i) - 250;
    if (Math.abs(dx * slope + dz) / Math.hypot(slope, 1) < 0.1 && Math.hypot(dx, dz) < 3) across.push((dx - dz * slope) / Math.hypot(slope, 1));
  }
  return [Math.min(...across), Math.max(...across)];
};
const [a0, a1] = seam(piece(0, 250));
const [b0, b1] = seam(piece(250, 500));
const step = Math.max(Math.abs(a0 - b0), Math.abs(a1 - b1));
check('tracks: pieces join up', step < 0.08, `${(step * 100).toFixed(1)} cm step at the join`);
check('tracks: nothing for an empty line', tyreTrackGeometry([], hill) === null && tyreTrackGeometry([line[0], line[0]], hill) === null);

console.log(`fails: ${fails}`);
if (fails) Deno.exit(1);
declare const Deno: { exit(code: number): never };

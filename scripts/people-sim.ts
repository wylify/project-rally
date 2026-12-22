// Drives a car at 30, 80 and 150 km/h past and into the people on real stages
// (peopleAside.ts) and counts anyone overlapping it: must be 0.
//   deno run -A --unstable-sloppy-imports scripts/people-sim.ts
// Spectators are the stage's own. The onsen guests are laid out by the mesh
// code, so here they are stand-ins: pairs on the free ground along the paved street.

import { Stage } from '../src/stage.ts';
import { biomeById, specById, withLevels } from '../src/tracks.ts';
import { applySeason } from '../src/seasons.ts';
import { PeopleAside, type CarState, type PeopleWorld } from '../src/peopleAside.ts';

const HW = 0.88;
const HL = 2.05;
/** Someone this close to the car's outline counts as overlapping it (m). */
const BODY = 0.25;

interface Person {
  x: number;
  z: number;
}

function crowdOf(stage: Stage, people: PeopleAside): { homes: Person[]; guests: number } {
  const ground = (x: number, z: number) => stage.heightAt(x, z);
  const homes: Person[] = [];
  for (const p of stage.props)
    if (p.kind === 'spectator') {
      homes.push({ x: p.x, z: p.z });
      people.add({ owner: stage, members: [{ x: p.x, z: p.z }], ground, yaw: p.rot, draw: () => {} });
    }
  let guests = 0;
  for (let i = 40; i < stage.length - 40; i += 5) {
    if (!stage.pavedAt?.(i)) continue;
    for (const side of [-1, 1]) {
      const off = stage.halfAt(i) + 1.15;
      const l = Math.hypot(stage.dxs[i], stage.dzs[i]) || 1;
      const x = stage.xs[i] - (stage.dzs[i] / l) * side * off;
      const z = stage.zs[i] + (stage.dxs[i] / l) * side * off;
      if (stage.distanceToRoad(x, z) < stage.halfAt(i) + 1 || stage.obstaclesNear(x, z, []).some((o) => (o.x - x) ** 2 + (o.z - z) ** 2 < (o.r + 0.6) ** 2)) continue;
      const yaw = Math.atan2(stage.dxs[i], stage.dzs[i]);
      const members = [-0.31, 0.31].map((d) => ({ x: x + d * Math.cos(yaw), z: z - d * Math.sin(yaw) }));
      homes.push(...members);
      guests += 2;
      people.add({ owner: stage, members, ground, yaw, guest: true, stroll: i % 3 === 0, draw: () => {} });
    }
  }
  return { homes, guests };
}

function run(id: string): boolean {
  const spec = withLevels(specById(id));
  const stage = new Stage(applySeason(biomeById(spec.biome), spec.season), spec);
  const world = stage as unknown as PeopleWorld;
  const people = new PeopleAside();
  const { homes, guests } = crowdOf(stage, people);
  console.log(`${id}: ${homes.length - guests} spectators, ${guests} guests`);
  let ok = true;

  // Where people are, along the road.
  const spots = [...new Set(homes.map((h) => Math.round(stage.nearestIndex(h.x, h.z) / 60) * 60))].filter((i) => i > 0).slice(0, 40);
  const drive = (name: string, kmh: number, fps: number, path: (spot: number) => (t: number) => { x: number; z: number } | null) => {
    let worst = 0;
    let frames = 0;
    let runs = 0;
    people.snaps = 0;
    people.hidden = 0;
    const dt = 1 / fps;
    for (const spot of spots) {
      people.reset();
      const at = path(spot);
      let prev = at(0);
      if (!prev) continue;
      runs++;
      const car: CarState = { x: prev.x, z: prev.z, vx: 0, vz: 0, fx: 0, fz: 1, halfW: HW, halfL: HL };
      let t = 0;
      for (;;) {
        t += dt;
        const p = at(t);
        if (!p) break;
        car.vx = (p.x - prev.x) / dt;
        car.vz = (p.z - prev.z) / dt;
        const l = Math.hypot(car.vx, car.vz);
        if (l > 0.3) {
          car.fx = car.vx / l;
          car.fz = car.vz / l;
        }
        car.x = p.x;
        car.z = p.z;
        prev = p;
        people.update(dt, car, world);
        let n = 0;
        people.each((x, z) => {
          const rx = x - car.x;
          const rz = z - car.z;
          if (Math.abs(rx * car.fx + rz * car.fz) < HL + BODY && Math.abs(rx * car.fz - rz * car.fx) < HW + BODY) n++;
        });
        worst = Math.max(worst, n);
        if (n) frames++;
      }
    }
    if (frames) ok = false;
    console.log(`  ${name.padEnd(22)} ${String(kmh).padStart(3)} km/h ${fps} fps: ${runs} runs, overlap frames ${frames} (most at once ${worst}), moved at once ${people.snaps}, dropped ${people.hidden}`);
  };

  // Along the road from 180 m before to 60 m after, `off` to the side (weaving by `weave`).
  const along = (kmh: number, off: number, weave = 0) => (spot: number) => {
    const v = kmh / 3.6;
    const i0 = Math.max(1, spot - 180);
    const i1 = Math.min(stage.length - 2, spot + 60);
    return (t: number) => {
      const i = i0 + v * t;
      if (i >= i1) return null;
      const k = Math.floor(i);
      const f = i - k;
      const l = Math.hypot(stage.dxs[k], stage.dzs[k]) || 1;
      const o = off + weave * Math.sin(t * 1.7);
      return {
        x: stage.xs[k] + (stage.xs[k + 1] - stage.xs[k]) * f - (stage.dzs[k] / l) * o,
        z: stage.zs[k] + (stage.zs[k + 1] - stage.zs[k]) * f + (stage.dxs[k] / l) * o,
      };
    };
  };
  // Straight off the road into someone, from `back` m before the road's edge.
  const into = (kmh: number) => (spot: number) => {
    const h = homes.find((p) => Math.abs(stage.nearestIndex(p.x, p.z) - spot) < 30);
    if (!h) return () => null;
    const i = Math.max(1, stage.nearestIndex(h.x, h.z) - 25);
    const d = Math.hypot(h.x - stage.xs[i], h.z - stage.zs[i]);
    const ux = (h.x - stage.xs[i]) / d;
    const uz = (h.z - stage.zs[i]) / d;
    const v = kmh / 3.6;
    return (t: number) => (v * t > d + 15 ? null : { x: stage.xs[i] + ux * v * t, z: stage.zs[i] + uz * v * t });
  };
  // Creeping up to someone, stopping, backing off.
  const creep = (spot: number) => {
    const at = into(12)(spot);
    return (t: number) => (t < 14 ? at(Math.min(t, 9)) : t < 20 ? at(9 - (t - 14)) : null);
  };

  const half = stage.halfAt(spots[0] ?? 100);
  for (const kmh of [30, 80, 150])
    for (const fps of kmh === 150 ? [60, 30] : [60]) {
      drive('centre line', kmh, fps, along(kmh, 0));
      for (const s of [-1, 1]) drive(`edge ${s < 0 ? 'right' : 'left'}`, kmh, fps, along(kmh, s * (half - 0.6)));
      for (const s of [-1, 1]) drive(`verge ${s < 0 ? 'right' : 'left'}`, kmh, fps, along(kmh, s * (half + 2)));
      drive('weaving', kmh, fps, along(kmh, 0, half + 3));
      drive('straight at them', kmh, fps, into(kmh));
    }
  drive('creep and reverse', 12, 60, creep);
  return ok;
}

let ok = true;
for (const id of Deno.args.length ? Deno.args : ['sakura-oldtown', 'sakura-hanami', 'forest-autumn']) ok = run(id) && ok;
console.log(ok ? 'OK: nobody ever overlapped the car' : 'FAIL');
if (!ok) Deno.exit(1);

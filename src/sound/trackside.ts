// Life beside the road, heard only from close by: spectators, a village church
// bell and the rush of air off something you nearly clip. Every sound has a
// place in the world; how far away it is sets how loud and how muffled it is,
// and beyond its range it is silent. Also works out what kind of place the car
// is in, which decides how the sound echoes.

import type { Obstacle, Track } from '../stage';
import { eastAsian } from '../biomes';
import { creekRuns, type StreamHost } from '../nipponStream';
import { tramNear } from '../cityTram';
import { people } from '../peopleAside';
import { noiseBuffer, noiseHit, noiseLoop } from './noiseBank';
import type { NoiseLoop } from './noiseBank';

export interface TracksideFrame {
  stage: Track;
  /** Road sample the car is at. */
  index: number;
  x: number;
  y: number;
  z: number;
  /** World velocity (ground plane). */
  vx: number;
  vz: number;
  /** World direction of the car's left side. */
  leftX: number;
  leftZ: number;
  /** Under the roof of a hall or a rock shed (era-2 lands only): the place rings hollow. */
  covered?: boolean;
}

/** 0..1 each: how much of each kind of echo the surroundings give back. */
export interface Echo {
  /** Short slaps off trees, walls and houses. */
  slap: number;
  /** The long roll between canyon walls and steep banks. */
  long: number;
  /** A short, hollow ring inside a hall or a rock shed (0 anywhere else). */
  hollow: number;
}

/** How far each thing carries, metres (`pass`: room beside the car). */
export const RANGE = { crowd: 45, church: 140, pass: 2.5, water: 32, geta: 22, onsenBell: 70, tram: 55 };
/** Peak levels of the onsen street's sounds (of the effects volume, before distance). */
export const LEVEL = { water: 0.055, geta: 0.045, temple: 0.05, tram: 0.075, tramBell: 0.035 };

const clamp01 = (v: number) => Math.min(1, Math.max(0, v));
/** 1 up close, falling smoothly to exactly 0 at the edge of the range. */
export const loudnessAt = (distance: number, range: number, near = 6) => clamp01((range - distance) / (range - near)) ** 2;
const PASSABLE = new Set<Obstacle['kind']>(['tree', 'rock', 'house', 'wall']);

/** A point in the world that can be heard: air muffling, then left or right. */
class Source {
  readonly input: BiquadFilterNode;
  private pan: StereoPannerNode;

  constructor(
    private ctx: BaseAudioContext,
    out: AudioNode,
  ) {
    this.input = ctx.createBiquadFilter();
    this.input.type = 'lowpass';
    this.pan = ctx.createStereoPanner();
    this.input.connect(this.pan).connect(out);
  }

  /** Puts the source where it is now relative to the car. */
  place(f: TracksideFrame, x: number, z: number, range: number): void {
    const dx = x - f.x;
    const dz = z - f.z;
    const d = Math.hypot(dx, dz);
    const t = this.ctx.currentTime;
    this.pan.pan.setTargetAtTime((-(dx * f.leftX + dz * f.leftZ) / (d || 1)) * 0.7, t, 0.12);
    // Far things lose their top end.
    this.input.frequency.setTargetAtTime(600 + 5400 * clamp01(1 - d / range) ** 2, t, 0.2);
  }
}

export class Trackside {
  readonly echo: Echo = { slap: 0.3, long: 0, hollow: 0 };
  private air: AudioBuffer;
  private crowdSource: Source;
  private churchSource: Source;
  private passSource: Source;
  private murmur: NoiseLoop[];
  /** Groups of spectators seen nearby. */
  private crowds: { x: number; z: number; n: number }[] = [];
  private church: { x: number; z: number } | null = null;
  private stage: Track | null = null;
  private scanTimer = 0;
  private bellTimer = 1;
  private cheerTimer = 0;
  private passCooldown = 0;
  private ahead = new Set<Obstacle>();
  private waterSource: Source;
  private getaSource: Source;
  private templeSource: Source;
  private water: NoiseLoop[];
  /** Nearest water of an onsen creek, or null. */
  private creek: { x: number; z: number; d: number } | null = null;
  private getaTimer = 0;
  private templeTimer = 6;
  private obs: Obstacle[] = [];
  private tramSource: Source;
  private tramRumble: NoiseLoop[];
  private tramBell = 2;

  constructor(
    private ctx: BaseAudioContext,
    out: AudioNode,
  ) {
    this.air = noiseBuffer(ctx, 'pink', 7);
    this.crowdSource = new Source(ctx, out);
    this.churchSource = new Source(ctx, out);
    this.passSource = new Source(ctx, out);
    // A crowd talking: two steady bands where voices sit.
    this.murmur = [480, 1100].map((hz) => noiseLoop(ctx, this.air, 'bandpass', hz, 1.8, this.crowdSource.input));
    this.waterSource = new Source(ctx, out);
    this.getaSource = new Source(ctx, out);
    this.templeSource = new Source(ctx, out);
    // A tram: wheels on old rails, low, and a light grinding over it.
    this.tramSource = new Source(ctx, out);
    this.tramRumble = [noiseLoop(ctx, this.air, 'bandpass', 95, 0.9, this.tramSource.input), noiseLoop(ctx, this.air, 'bandpass', 420, 1.6, this.tramSource.input)];
    // Running water: a low rush and a lighter trickle over it.
    this.water = [
      noiseLoop(ctx, this.air, 'bandpass', 700, 0.8, this.waterSource.input),
      noiseLoop(ctx, this.air, 'bandpass', 2600, 1.4, this.waterSource.input),
    ];
  }

  /** One rising and falling cheer. */
  private cheer(gain: number): void {
    for (const [hz, q, level] of [
      [620, 3, 1],
      [1250, 4, 0.6],
    ])
      noiseHit(this.ctx, this.crowdSource.input, this.air, 'bandpass', hz * (0.9 + Math.random() * 0.2), q, gain * level, 1.2, 0, 0.5);
  }

  /** A tram's bell: ding, ding. */
  private ding(gain: number): void {
    for (const at of [0, 0.24]) {
      const t = this.ctx.currentTime + at;
      for (const [hz, level, decay] of [[1570, 1, 0.7], [2360, 0.4, 0.4], [4100, 0.15, 0.2]]) {
        const o = this.ctx.createOscillator();
        const g = this.ctx.createGain();
        o.frequency.value = hz;
        g.gain.setValueAtTime(0, t);
        g.gain.linearRampToValueAtTime(gain * level, t + 0.004);
        g.gain.exponentialRampToValueAtTime(1e-5, t + decay);
        o.connect(g).connect(this.tramSource.input);
        o.start(t);
        o.stop(t + decay);
      }
    }
  }

  /** A single stroke of a church bell. */
  private bell(gain: number): void {
    const t = this.ctx.currentTime;
    for (const [ratio, level, decay] of [
      [1, 1, 3.2],
      [2, 0.35, 1.6],
      [2.4, 0.15, 0.9],
    ]) {
      const o = this.ctx.createOscillator();
      o.frequency.value = 330 * ratio;
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.0001, t);
      g.gain.linearRampToValueAtTime(gain * level, t + 0.01);
      g.gain.exponentialRampToValueAtTime(0.0005, t + decay);
      o.connect(g).connect(this.churchSource.input);
      o.start(t);
      o.stop(t + decay + 0.05);
    }
  }

  /** A wooden sandal's clack on stone, and the other foot after it. */
  private geta(gain: number, step: number): void {
    for (const [delay, hz] of [
      [0, 1750],
      [step, 1450],
    ]) {
      noiseHit(this.ctx, this.getaSource.input, this.air, 'bandpass', hz * (0.93 + Math.random() * 0.14), 7, gain * 3, 0.05, delay, 0.002);
    }
  }

  /** One stroke of a big temple bell, far off: low, with a long wavering tail. */
  private temple(gain: number): void {
    const t = this.ctx.currentTime;
    for (const [hz, level, decay] of [
      [112, 1, 7],
      [113.4, 0.7, 6],
      [268, 0.35, 4],
      [415, 0.15, 2.2],
    ]) {
      const o = this.ctx.createOscillator();
      o.frequency.value = hz;
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.0001, t);
      g.gain.linearRampToValueAtTime(gain * level, t + 0.03);
      g.gain.exponentialRampToValueAtTime(0.0004, t + decay);
      o.connect(g).connect(this.templeSource.input);
      o.start(t);
      o.stop(t + decay + 0.05);
    }
  }

  /** Where the nearest water of an onsen creek is. */
  private findCreek(f: TracksideFrame): void {
    const host = (f.stage as { creekHost?: StreamHost | null }).creekHost;
    this.creek = null;
    if (!host) return;
    let best = RANGE.onsenBell ** 2;
    for (const run of creekRuns(host))
      for (const p of run.pts) {
        const d = (p.x - f.x) ** 2 + (p.z - f.z) ** 2;
        if (d < best) {
          best = d;
          this.creek = { x: p.x, z: p.z, d: Math.sqrt(d) };
        }
      }
  }

  /** Looks up and down the road for people and surroundings (a few times a second). */
  private scan(f: TracksideFrame): void {
    const st = f.stage;
    const crowds: { x: number; z: number; n: number }[] = [];
    let houses = 0;
    let trees = 0;
    let walls = 0;
    const seen = new Set<Obstacle>();
    for (let k = -48; k <= 56; k += 8) {
      const i = Math.max(0, Math.min(st.length - 1, f.index + k));
      for (const off of [-11, 11]) {
        const x = st.xs[i] - st.dzs[i] * off;
        const z = st.zs[i] + st.dxs[i] * off;
        for (const o of st.obstaclesNear(x, z, this.obs)) {
          if (seen.has(o)) continue;
          seen.add(o);
          if (o.kind === 'person') {
            const g = crowds.find((c) => Math.hypot(c.x - o.x, c.z - o.z) < 18);
            if (g) {
              g.n++;
              g.x += (o.x - g.x) / g.n;
              g.z += (o.z - g.z) / g.n;
            } else crowds.push({ x: o.x, z: o.z, n: 1 });
          } else if (Math.hypot(o.x - f.x, o.z - f.z) < 34) {
            if (o.kind === 'house') houses++;
            else if (o.kind === 'tree') trees++;
            else if (o.kind === 'wall' || o.kind === 'rock') walls++;
          }
        }
      }
    }
    // A couple of people standing about don't make a crowd.
    this.crowds = crowds.filter((c) => c.n >= 4);

    // Ground rising on both sides makes a canyon. A slope on one side only
    // (any hillside) gives just a hint of it.
    const banks = [-1, 1].map((side) => {
      let rise = 0;
      for (const off of [16, 34, 60]) rise = Math.max(rise, st.heightAt(f.x + f.leftX * off * side, f.z + f.leftZ * off * side) - f.y);
      return clamp01((rise - 2.5) / 9);
    });
    // The canyon country's cliffs stand further off than this looks.
    const cliffs = (st as { biome?: { name: string } }).biome?.name.includes('Canyon') ? 0.4 : 0;
    this.echo.long = Math.max(cliffs, clamp01(Math.min(...banks) * 1.2 + Math.max(...banks) * 0.2));
    // Houses throw the most back, then trees; long low walls only a little.
    this.echo.slap = clamp01(0.05 + houses / 10 + trees / 18 + Math.min(0.25, walls / 400));
  }

  update(dt: number, f: TracksideFrame): void {
    if (f.stage !== this.stage) {
      this.stage = f.stage;
      this.ahead.clear();
      this.crowds = [];
      this.scanTimer = 0;
      const buildings = (f.stage as { buildings?: { kind: string; x: number; z: number }[] }).buildings;
      this.church = buildings?.find((b) => b.kind === 'church') ?? null;
      this.creek = null;
    }
    // Walks in and out of a roofed hall over about half a second.
    this.echo.hollow = Math.abs(this.echo.hollow - (f.covered ? 1 : 0)) < 0.01 ? (f.covered ? 1 : 0) : this.echo.hollow + ((f.covered ? 1 : 0) - this.echo.hollow) * Math.min(1, dt * 4);
    this.scanTimer -= dt;
    if (this.scanTimer <= 0) {
      this.scanTimer = 0.25;
      this.scan(f);
      this.findCreek(f);
    }

    // Spectators: only the nearest group, and only once you are close to it.
    let near: { x: number; z: number; n: number } | null = null;
    let best = Infinity;
    for (const c of this.crowds) {
      const d = Math.hypot(c.x - f.x, c.z - f.z);
      if (d < best) {
        best = d;
        near = c;
      }
    }
    let crowd = 0;
    if (near && best < RANGE.crowd) {
      this.crowdSource.place(f, near.x, near.z, RANGE.crowd);
      crowd = loudnessAt(best, RANGE.crowd) * clamp01(0.4 + near.n / 20);
    }
    this.murmur[0].set(crowd * 0.22);
    this.murmur[1].set(crowd * 0.11);
    this.cheerTimer -= dt;
    if (crowd > 0.35 && this.cheerTimer <= 0) {
      this.cheerTimer = 2.5 + Math.random() * 2;
      this.cheer(crowd * 0.4);
    }

    // The onsen street: its water, and sandals on the stone where someone is near.
    let water = 0;
    if (this.creek && this.creek.d < RANGE.water) {
      this.waterSource.place(f, this.creek.x, this.creek.z, RANGE.water);
      water = loudnessAt(this.creek.d, RANGE.water, 5);
    }
    this.water[0].set(water * LEVEL.water);
    this.water[1].set(water * LEVEL.water * 0.45);
    this.getaTimer -= dt;
    if (this.getaTimer <= 0) {
      const g = people.nearestGuest(f.x, f.z, RANGE.geta);
      if (g) {
        this.getaTimer = g.hurrying ? 0.35 : 0.9 + Math.random() * 0.8;
        this.getaSource.place(f, g.x, g.z, RANGE.geta);
        this.geta(LEVEL.geta * loudnessAt(g.d, RANGE.geta, 4), g.hurrying ? 0.16 : 0.42);
      } else this.getaTimer = 0.5;
    }

    // The nearest tram: as loud as it rolls; its bell, two light strokes, as it comes near and now and then.
    let tram = 0;
    if (tramNear.on && tramNear.d < RANGE.tram) {
      this.tramSource.place(f, tramNear.x, tramNear.z, RANGE.tram);
      tram = loudnessAt(tramNear.d, RANGE.tram) * clamp01(tramNear.v / 7);
      this.tramBell -= dt;
      if (this.tramBell <= 0) {
        this.tramBell = 7 + Math.random() * 9;
        this.ding(LEVEL.tramBell * loudnessAt(tramNear.d, RANGE.tram));
      }
    } else this.tramBell = Math.min(this.tramBell, 0.6);
    this.tramRumble[0].set(tram * LEVEL.tram);
    this.tramRumble[1].set(tram * LEVEL.tram * 0.3);

    // In Japan the hall by the road is a temple: its bell is deep and rare, and
    // an onsen street hears it from somewhere up the valley too.
    const temple = eastAsian((f.stage as unknown as { biome: Parameters<typeof eastAsian>[0] }).biome);
    this.templeTimer -= dt;
    if (temple && this.templeTimer <= 0) {
      const hall = this.church && Math.hypot(this.church.x - f.x, this.church.z - f.z) < RANGE.church ? this.church : null;
      if (hall || this.creek) {
        const at = hall ?? { x: f.x + 60, z: f.z + 40 };
        this.templeSource.place(f, at.x, at.z, 400);
        this.temple(LEVEL.temple * (hall ? Math.max(0.35, loudnessAt(Math.hypot(at.x - f.x, at.z - f.z), RANGE.church, 20)) : 0.45));
        this.templeTimer = 18 + Math.random() * 16;
      } else this.templeTimer = 1;
    }

    // The church strikes now and then while you are in earshot.
    this.bellTimer -= dt;
    if (!temple && this.church && this.bellTimer <= 0) {
      const d = Math.hypot(this.church.x - f.x, this.church.z - f.z);
      if (d < RANGE.church) {
        this.bellTimer = 4.5;
        this.churchSource.place(f, this.church.x, this.church.z, RANGE.church);
        this.bell(0.07 * loudnessAt(d, RANGE.church, 20));
      } else this.bellTimer = 0.5;
    }

    // Whoosh: only off something solid that passes very close, fast.
    this.passCooldown -= dt;
    const speed = Math.hypot(f.vx, f.vz);
    const next = new Set<Obstacle>();
    if (speed > 16) {
      for (const o of f.stage.obstaclesNear(f.x, f.z, this.obs)) {
        if (!PASSABLE.has(o.kind)) continue;
        const dx = o.x - f.x;
        const dz = o.z - f.z;
        // Room between the car's side and the object.
        const gap = Math.abs(dx * f.leftX + dz * f.leftZ) - o.r - 0.9;
        if (dx * f.vx + dz * f.vz > 0) next.add(o);
        else if (this.ahead.has(o) && gap < RANGE.pass && this.passCooldown <= 0) {
          this.passCooldown = 0.7;
          this.passSource.place(f, o.x, o.z, 20);
          const gain = 0.2 * clamp01((speed - 16) / 24) * clamp01(1 - gap / RANGE.pass);
          noiseHit(this.ctx, this.passSource.input, this.air, 'bandpass', 700, 0.7, gain, 0.2, 0, 0.07);
        }
      }
    }
    this.ahead = next;
  }

  silence(): void {
    for (const m of this.murmur) m.set(0);
    for (const m of this.water) m.set(0);
    for (const m of this.tramRumble) m.set(0);
  }
}

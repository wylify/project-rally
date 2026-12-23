// What the car does to the world around it: tyres on the surface, slides,
// water, wind, rain, scraping, landings and crashes. Deliberately sparse: a
// few soft, steady layers under the engine, and short sounds only for things
// that really happen. All noise is generated here; there are no sample files.

import { crashSamples, glassSamples } from './crash';
import { noiseBuffer, noiseHit, noiseLoop } from './noiseBank';
import type { NoiseLoop } from './noiseBank';

export type Ground = 'tarmac' | 'gravel' | 'sand' | 'soft' | 'snow' | 'ice' | 'water' | 'mud';

export function groundOf(surface: string): Ground {
  if (surface === 'puddle') return 'water';
  if (surface === 'mud pool') return 'mud';
  if (/tarmac|concrete|steel/.test(surface)) return 'tarmac';
  if (surface.includes('ice')) return 'ice';
  if (surface.includes('snow')) return 'snow';
  if (surface.includes('sand')) return 'sand';
  if (/grass|peat|scrub|mud|slush|crop|field|moss/.test(surface)) return 'soft';
  return 'gravel';
}

export interface WorldFrame {
  speed: number; // m/s
  /** Ground under each wheel that is touching. */
  ground: Ground[];
  slide: number; // 0..1
  wet: number; // 0..1
  rain: boolean;
  scrape: number; // m/s of bodywork dragging on the ground
}

export class WorldSound {
  private soft: AudioBuffer;
  private deep: AudioBuffer;
  private gravel: AudioBuffer;
  /** Tyres rolling: a low body and the texture of the surface on top. */
  private body: NoiseLoop;
  private texture: NoiseLoop;
  private slide: NoiseLoop;
  private squeal: NoiseLoop;
  private wind: NoiseLoop;
  private rain: NoiseLoop;
  private scrape: NoiseLoop;
  /** Mud churning round the tyres: a low, thick, wobbling suck. */
  private churn: NoiseLoop;
  private inWater = false;
  private inMud = false;
  private churnPhase = 0;

  constructor(
    private ctx: BaseAudioContext,
    private out: AudioNode,
    /** Where crashes go: louder than the steady layers. */
    private crashOut: AudioNode = out,
  ) {
    this.soft = noiseBuffer(ctx, 'pink', 11);
    this.deep = noiseBuffer(ctx, 'brown', 13);
    this.gravel = noiseBuffer(ctx, 'gravel', 17);
    const loop = (b: AudioBuffer, type: BiquadFilterType, hz: number, q: number) => noiseLoop(ctx, b, type, hz, q, out);
    this.body = loop(this.deep, 'lowpass', 180, 0.6);
    this.texture = loop(this.gravel, 'lowpass', 2000, 0.5);
    this.slide = loop(this.soft, 'bandpass', 900, 0.7);
    this.squeal = loop(this.soft, 'bandpass', 900, 14);
    this.wind = loop(this.soft, 'lowpass', 400, 0.4);
    this.rain = loop(this.soft, 'highpass', 1800, 0.4);
    this.scrape = loop(noiseBuffer(ctx, 'white', 3), 'bandpass', 900, 1.2);
    this.churn = loop(this.deep, 'bandpass', 260, 2.2);
  }

  update(f: WorldFrame): void {
    const n = Math.max(1, f.ground.length);
    const share = (g: Ground) => f.ground.filter((x) => x === g).length / n;
    const tarmac = share('tarmac');
    const gravel = share('gravel');
    const sand = share('sand');
    const soft = share('soft');
    const snow = share('snow');
    const ice = share('ice');
    const water = share('water');
    const mud = share('mud');
    const touching = f.ground.length / 4;
    const sp = Math.min(1, f.speed / 38);
    const roll = sp * touching;
    const slide = f.slide * touching;
    const hard = tarmac + ice * 0.3;
    const loose = 1 - hard;

    // Only loudness and brightness follow the speed: playing noise faster
    // makes it sound like a fast loop.
    this.body.set(roll * (gravel * 0.19 + soft * 0.2 + sand * 0.16 + snow * 0.11 + tarmac * 0.1 + ice * 0.05 + mud * 0.22), 110 + sp * 170 - mud * 40);
    this.texture.set(
      roll * (gravel * 0.13 + sand * 0.05 + soft * 0.04 + snow * 0.06 + tarmac * 0.025 + water * 0.2 + f.wet * 0.03),
      gravel * (1300 + sp * 1600) + (sand + soft) * 900 + snow * 700 + (tarmac + ice) * 800 + water * 3500,
    );
    // A slide is loose stuff spraying, or rubber complaining on a hard road.
    this.slide.set(slide * loose * 0.7, snow > 0.5 ? 700 : soft > 0.5 ? 600 : 1300);
    const screech = Math.max(0, slide - 0.4) * 1.6 * hard * Math.min(1, f.speed / 8) * (1 - 0.8 * f.wet);
    this.squeal.set(screech * 2.6, 760 + f.slide * 140);
    this.wind.set(sp * sp * 0.1, 250 + sp * 450);
    this.rain.set(f.rain ? 0.035 + sp * 0.02 : 0);
    this.scrape.set(Math.min(1, f.scrape / 12) * 0.18, 700 + Math.min(f.scrape, 20) * 30);

    if (water > 0 && !this.inWater && f.speed > 6) this.splash(Math.min(1, f.speed / 25));
    this.inWater = water > 0;
    // Mud: a wet slap going in, then the churn, swelling and sucking as the
    // tread turns (and more as the wheels spin).
    if (mud > 0 && !this.inMud && f.speed > 3) this.squelch(Math.min(1, f.speed / 22));
    this.inMud = mud > 0;
    this.churnPhase += Math.min(0.1, 0.016) * (3 + sp * 9);
    const wob = 0.65 + 0.35 * Math.sin(this.churnPhase) * Math.sin(this.churnPhase * 0.37 + 1.3);
    this.churn.set(mud * touching * (0.05 + Math.min(1, f.speed / 12) * 0.16 + f.slide * 0.12) * wob, 200 + sp * 160 + f.slide * 120);
  }

  private hit(buffer: AudioBuffer, type: BiquadFilterType, hz: number, q: number, gain: number, decay: number, delay = 0, attack = 0.004): void {
    noiseHit(this.ctx, this.out, buffer, type, hz, q, gain, decay, delay, attack);
  }

  splash(strength: number): void {
    this.hit(this.soft, 'lowpass', 2200, 0.5, 0.45 * strength, 0.5, 0, 0.03);
  }

  /** Into mud: the splash, lower and thicker, with a heavy slap under it. */
  squelch(strength: number): void {
    this.hit(this.soft, 'lowpass', 700, 0.9, 0.42 * strength, 0.45, 0, 0.02);
    this.hit(this.deep, 'lowpass', 240, 1.2, 0.6 * strength, 0.22, 0.02, 0.008);
  }

  /** Suspension taking a landing: a dull, short thud. */
  thump(strength: number): void {
    const s = Math.min(1, strength);
    this.hit(this.deep, 'lowpass', 160, 0.7, 0.8 * s, 0.2);
    this.hit(this.soft, 'lowpass', 600, 0.7, 0.18 * s, 0.09);
  }

  handbrake(): void {
    this.hit(this.soft, 'bandpass', 700, 2, 0.12, 0.06);
  }

  private play(samples: Float32Array<ArrayBuffer>, volume = 1): void {
    const buffer = this.ctx.createBuffer(1, samples.length, this.ctx.sampleRate);
    buffer.copyToChannel(samples, 0);
    const source = this.ctx.createBufferSource();
    source.buffer = buffer;
    const gain = this.ctx.createGain();
    gain.gain.value = volume;
    source.connect(gain).connect(this.crashOut);
    source.start();
  }

  /** Bodywork hitting something solid; `severity` 0..1. */
  impact(severity: number, volume = 1): void {
    this.play(crashSamples(this.ctx.sampleRate, severity) as Float32Array<ArrayBuffer>, volume);
  }

  /** A wheel over a rail of a crossing: a short ring of steel on steel. `pan` -1..1. */
  clank(strength: number, pan = 0): void {
    const s = Math.min(1, Math.max(0.15, strength));
    const t = this.ctx.currentTime;
    const out = this.ctx.createStereoPanner();
    out.pan.value = pan;
    out.connect(this.crashOut);
    // A ping of two inharmonic partials, and a bright tick for the strike.
    for (const [hz, level, decay] of [
      [520 + Math.random() * 60, 0.55, 0.16],
      [1380 + Math.random() * 120, 0.3, 0.09],
      [2710, 0.12, 0.05],
    ]) {
      const o = this.ctx.createOscillator();
      o.type = 'sine';
      o.frequency.setValueAtTime(hz, t);
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.0001, t);
      g.gain.linearRampToValueAtTime(0.5 * level * s, t + 0.002);
      g.gain.exponentialRampToValueAtTime(0.0003, t + decay);
      o.connect(g).connect(out);
      o.start(t);
      o.stop(t + decay + 0.03);
    }
    noiseHit(this.ctx, out, this.soft, 'bandpass', 3200, 1.5, 0.3 * s, 0.03, 0, 0.001);
    noiseHit(this.ctx, out, this.deep, 'lowpass', 220, 0.8, 0.35 * s, 0.07, 0, 0.002);
  }

  /** A hollow drum struck: a barrel or a traffic cone hit. */
  boom(strength: number): void {
    const s = Math.min(1, Math.max(0.2, strength));
    const t = this.ctx.currentTime;
    const o = this.ctx.createOscillator();
    o.type = 'sine';
    o.frequency.setValueAtTime(190, t);
    o.frequency.exponentialRampToValueAtTime(52, t + 0.28);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(0.85 * s, t + 0.006);
    g.gain.exponentialRampToValueAtTime(0.0005, t + 0.55);
    o.connect(g).connect(this.crashOut);
    o.start(t);
    o.stop(t + 0.6);
    // The shell ringing a little above, and the slap of the blow.
    const r = this.ctx.createOscillator();
    r.type = 'triangle';
    r.frequency.setValueAtTime(236, t);
    const rg = this.ctx.createGain();
    rg.gain.setValueAtTime(0.0001, t);
    rg.gain.linearRampToValueAtTime(0.16 * s, t + 0.004);
    rg.gain.exponentialRampToValueAtTime(0.0004, t + 0.4);
    r.connect(rg).connect(this.crashOut);
    r.start(t);
    r.stop(t + 0.45);
    noiseHit(this.ctx, this.crashOut, this.deep, 'lowpass', 320, 0.8, 0.7 * s, 0.22, 0, 0.003);
    noiseHit(this.ctx, this.crashOut, this.soft, 'bandpass', 1500, 1.2, 0.2 * s, 0.05, 0, 0.002);
  }

  glass(): void {
    this.play(glassSamples(this.ctx.sampleRate) as Float32Array<ArrayBuffer>);
  }

  silence(): void {
    for (const l of [this.body, this.texture, this.slide, this.squeal, this.wind, this.rain, this.scrape, this.churn]) l.set(0);
  }
}

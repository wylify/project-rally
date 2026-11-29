// Noise for the effects. Loops are long, seamless and always played at their
// own speed, so the ear never catches them repeating.

export type NoiseKind = 'white' | 'pink' | 'brown' | 'gravel';

const SEAM = 0.25; // seconds blended from the end back into the start

export function noiseBuffer(ctx: BaseAudioContext, kind: NoiseKind, seconds: number): AudioBuffer {
  const sr = ctx.sampleRate;
  const len = Math.round(sr * seconds);
  const seam = Math.round(sr * SEAM);
  const raw = new Float32Array(len + seam);
  let a = 0;
  let b = 0;
  let c = 0;
  let level = 0.4;
  let want = 0.4;
  for (let i = 0; i < raw.length; i++) {
    const w = Math.random() * 2 - 1;
    // Three one-pole filters summed give a good enough pink noise.
    a = 0.99765 * a + w * 0.099046;
    b = 0.963 * b + w * 0.2965164;
    c = 0.57 * c + w * 1.0526913;
    const pink = (a + b + c + w * 0.1848) * 0.2;
    if (kind === 'white') raw[i] = w;
    else if (kind === 'pink') raw[i] = pink;
    else if (kind === 'brown') {
      level = level * 0.996 + w * 0.04;
      raw[i] = level * 2.2;
    } else {
      // Gravel: a hiss whose loudness flickers unevenly, like stones under a
      // tyre, with no repeating rhythm and no tones.
      if (Math.random() < 90 / sr) want = 0.15 + Math.pow(Math.random(), 3) * 1.6;
      level += (want - level) * 0.02;
      want += (0.4 - want) * 0.002;
      raw[i] = pink * level * 2;
    }
  }
  const buf = ctx.createBuffer(1, len, sr);
  const d = buf.getChannelData(0);
  d.set(raw.subarray(0, len));
  for (let i = 0; i < seam; i++) {
    const t = i / seam;
    d[i] = raw[i] * Math.sqrt(t) + raw[len + i] * Math.sqrt(1 - t);
  }
  return buf;
}

export interface NoiseLoop {
  set(gain: number, hz?: number): void;
}

/** A steady layer: looping noise through one filter. */
export function noiseLoop(ctx: BaseAudioContext, buffer: AudioBuffer, type: BiquadFilterType, hz: number, q: number, out: AudioNode): NoiseLoop {
  const source = ctx.createBufferSource();
  source.buffer = buffer;
  source.loop = true;
  const filter = ctx.createBiquadFilter();
  filter.type = type;
  filter.frequency.value = hz;
  filter.Q.value = q;
  const gain = ctx.createGain();
  gain.gain.value = 0;
  source.connect(filter).connect(gain).connect(out);
  source.start(0, Math.random() * buffer.duration);
  return {
    set(g, f) {
      gain.gain.setTargetAtTime(g, ctx.currentTime, 0.12);
      if (f) filter.frequency.setTargetAtTime(f, ctx.currentTime, 0.2);
    },
  };
}

/** One short burst of noise that swells and dies away. */
export function noiseHit(
  ctx: BaseAudioContext,
  out: AudioNode,
  buffer: AudioBuffer,
  type: BiquadFilterType,
  hz: number,
  q: number,
  gain: number,
  decay: number,
  delay = 0,
  attack = 0.004,
): void {
  if (gain < 0.002) return;
  const t = ctx.currentTime + delay;
  const s = ctx.createBufferSource();
  s.buffer = buffer;
  s.loop = true;
  const f = ctx.createBiquadFilter();
  f.type = type;
  f.frequency.value = hz;
  f.Q.value = q;
  const g = ctx.createGain();
  g.gain.setValueAtTime(0.0001, t);
  g.gain.linearRampToValueAtTime(gain, t + attack);
  g.gain.exponentialRampToValueAtTime(0.0005, t + attack + decay);
  s.connect(f).connect(g).connect(out);
  s.start(t, Math.random() * buffer.duration);
  s.stop(t + attack + decay + 0.05);
}

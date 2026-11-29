// Crash sounds, built sample by sample: each hit is made fresh, so no two are
// alike. A car hitting something is a deep blow, a sharp crack, panels
// crumpling in ragged bites, the body ringing briefly and bits settling after.
// Pure functions with no browser APIs, so they can be rendered offline.

const TAU = Math.PI * 2;
const rnd = (a: number, b: number) => a + Math.random() * (b - a);

/** Biquad band-pass / low-pass / high-pass over a stretch of noise, added into `out`. */
function burst(
  out: Float32Array,
  sr: number,
  type: 'low' | 'band' | 'high',
  hz: number,
  q: number,
  at: number,
  attack: number,
  decay: number,
  gain: number,
): void {
  const w = (TAU * Math.min(hz, sr * 0.45)) / sr;
  const alpha = Math.sin(w) / (2 * q);
  const cos = Math.cos(w);
  const a0 = 1 + alpha;
  const b0 = (type === 'low' ? (1 - cos) / 2 : type === 'high' ? (1 + cos) / 2 : alpha) / a0;
  const b1 = (type === 'low' ? 1 - cos : type === 'high' ? -1 - cos : 0) / a0;
  const b2 = (type === 'band' ? -alpha : type === 'low' ? (1 - cos) / 2 : (1 + cos) / 2) / a0;
  const a1 = (-2 * cos) / a0;
  const a2 = (1 - alpha) / a0;
  let x1 = 0;
  let x2 = 0;
  let y1 = 0;
  let y2 = 0;
  const start = Math.round(at * sr);
  // Long enough to fall by 60 dB.
  const length = Math.round((attack + decay * 7) * sr);
  for (let i = 0; i < length && start + i < out.length; i++) {
    const t = i / sr;
    const x = Math.random() * 2 - 1;
    const y = b0 * x + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2;
    x2 = x1;
    x1 = x;
    y2 = y1;
    y1 = y;
    const env = t < attack ? t / attack : Math.exp(-(t - attack) / decay);
    out[start + i] += y * env * gain;
  }
}

/** Scales to the wanted peak, after rounding the loudest parts off. */
function finish(out: Float32Array, sr: number, drive: number, peak: number): Float32Array {
  let max = 0;
  for (let i = 0; i < out.length; i++) {
    out[i] = Math.tanh(out[i] * drive);
    max = Math.max(max, Math.abs(out[i]));
  }
  // Take the edge off the very top, which is what makes a crash unpleasant.
  const k = 1 - Math.exp((-TAU * 6500) / sr);
  let y = 0;
  const fade = Math.round(sr * 0.05);
  for (let i = 0; i < out.length; i++) {
    y += (out[i] - y) * k;
    const tail = Math.min(1, (out.length - i) / fade);
    out[i] = (y / (max || 1)) * peak * tail;
  }
  return out;
}

/** `severity` 0 (a scrape against something) .. 1 (a big one). */
export function crashSamples(sr: number, severity: number): Float32Array {
  const s = Math.min(1, Math.max(0, severity));
  const out = new Float32Array(Math.round(sr * (0.6 + s * 0.8)));

  // The blow: a low thud that drops in pitch, felt more than heard.
  let phase = 0;
  for (let i = 0; i < sr * 0.4 && i < out.length; i++) {
    const t = i / sr;
    phase += (45 + 95 * Math.exp(-t * 18)) / sr;
    out[i] += Math.sin(TAU * phase) * Math.exp(-t / (0.06 + s * 0.06)) * Math.min(1, t / 0.002) * 0.9;
  }
  burst(out, sr, 'low', 380, 0.8, 0, 0.002, 0.05 + s * 0.05, 2.4);
  // The crack of first contact.
  burst(out, sr, 'band', 2100, 0.7, 0, 0.001, 0.016, 1.3);

  // Panels crumpling: a quick ragged run of bites, thinning out.
  const bites = 5 + Math.round(s * 12);
  const span = 0.08 + s * 0.24;
  for (let i = 0; i < bites; i++) {
    const at = 0.008 + Math.pow(Math.random(), 1.6) * span;
    burst(out, sr, 'band', rnd(450, 2600), rnd(1.2, 3.5), at, 0.001, rnd(0.006, 0.028), rnd(0.5, 1.7) * (1 - (at / (span + 0.05)) * 0.55));
  }
  // The bodyshell ringing, too rough to be a note.
  for (const hz of [170, 310, 520]) burst(out, sr, 'band', hz * rnd(0.85, 1.15), 7, 0.012, 0.004, 0.05 + s * 0.07, 2.2 * (0.4 + s * 0.6));
  // Dirt and broken trim coming down afterwards.
  const bits = Math.round(s * s * 22);
  for (let i = 0; i < bits; i++) burst(out, sr, 'band', rnd(900, 3800), rnd(1.5, 4), rnd(0.12, 0.35 + s * 0.6), 0.001, rnd(0.004, 0.016), rnd(0.12, 0.45));

  return finish(out, sr, 0.9, 0.45 + s * 0.5);
}

/** Glass breaking: one crunching break and a short scatter of fragments. */
export function glassSamples(sr: number): Float32Array {
  const out = new Float32Array(Math.round(sr * 0.8));
  burst(out, sr, 'high', 2400, 0.7, 0, 0.001, 0.035, 0.8);
  burst(out, sr, 'band', 1300, 0.8, 0, 0.001, 0.03, 0.9);
  for (let i = 0; i < 45; i++) {
    const at = 0.02 + Math.pow(Math.random(), 2) * 0.5;
    burst(out, sr, 'band', rnd(2500, 6500), rnd(5, 14), at, 0.0008, rnd(0.003, 0.014), rnd(0.3, 1.4) * (1 - at));
  }
  return finish(out, sr, 0.9, 0.42);
}

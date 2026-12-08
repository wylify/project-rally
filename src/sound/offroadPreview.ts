// Dev page (offroad-audio.html): each off-road sound on a button, plus a made-up
// rough ride fed through update() the way the game would.

import { OffroadAudio } from './offroad';
import type { OffroadCar, OffroadFrame } from './offroad';
import type { WheelState } from '../vehicle';

const $ = (id: string) => document.getElementById(id) as HTMLElement;
const strength = () => Number(($('strength') as HTMLInputElement).value);

let ctx: AudioContext | null = null;
let audio: OffroadAudio | null = null;
let ride = false;
const held = { rattle: false, washboard: false, whoosh: false };
const tally: Record<string, number> = {};

function sound(): OffroadAudio {
  if (!ctx) {
    const low = ($('low') as HTMLInputElement).checked;
    ctx = new AudioContext(low ? { sampleRate: 24000 } : {});
  }
  void ctx.resume();
  // The game's effects trim (audio.ts: worldGain).
  if (!audio) {
    const out = ctx.createGain();
    out.gain.value = 0.6;
    out.connect(ctx.destination);
    audio = new OffroadAudio(ctx, out);
    steady();
  }
  return audio;
}

function steady(): void {
  const s = strength();
  audio?.levels(held.rattle ? s : 0, held.washboard ? s : 0, 20, held.whoosh ? s : 0, 22);
}

function button(row: string, label: string, press: (b: HTMLButtonElement) => void): void {
  const b = document.createElement('button');
  b.textContent = label;
  b.onclick = () => press(b);
  $(row).append(b);
}

button('hits', 'Thump', () => sound().thump(strength()));
button('hits', 'Bump-stop clunk', () => sound().clunk(strength()));
button('hits', 'Landing', () => sound().landing(strength()));
for (const key of ['rattle', 'washboard', 'whoosh'] as const) {
  button('loops', key[0].toUpperCase() + key.slice(1), (b) => {
    sound();
    held[key] = !held[key];
    b.setAttribute('aria-pressed', String(held[key]));
    steady();
  });
}
button('loops', 'Rough ride', (b) => {
  sound();
  ride = !ride;
  b.setAttribute('aria-pressed', String(ride));
  if (!ride) steady();
});
button('loops', 'Pause (setActive off)', (b) => {
  const off = b.getAttribute('aria-pressed') !== 'true';
  sound().setActive(!off);
  b.setAttribute('aria-pressed', String(off));
  if (!off) steady();
});
button('loops', 'Dispose', () => {
  audio?.dispose();
  audio = null;
  ride = false;
  for (const b of document.querySelectorAll('button')) b.removeAttribute('aria-pressed');
  held.rattle = held.washboard = held.whoosh = false;
});
$('strength').oninput = steady;

// Whoops with a jump every eight seconds.
const car: OffroadCar & { v: { y: number } } = {
  wheels: [0, 1, 2, 3].map(() => ({ compression: 0.15, contact: true, surface: null }) as WheelState),
  airborne: false,
  speed: 17,
  params: { restLength: 0.62, bumpStop: 0.1 },
  v: { y: 0 },
};
let last = performance.now();
let t = 0;
let frame: OffroadFrame | null = null;
function tick(now: number): void {
  requestAnimationFrame(tick);
  const dt = Math.min(0.1, (now - last) / 1000);
  last = now;
  if (ride && audio) {
    t += dt;
    const air = t % 8 > 7;
    car.airborne = air;
    car.v.y = air ? -9.8 * ((t % 8) - 7.4) : 0;
    car.wheels.forEach((w, i) => {
      w.contact = !air;
      w.compression = air ? 0 : 0.25 + 0.3 * Math.sin(t * 13 - (i > 1 ? 2.2 : 0) + i * 0.15) * (0.6 + 0.4 * Math.sin(t * 1.3));
    });
    frame = audio.update(dt, car) ?? frame;
    for (const e of frame?.events ?? []) tally[e.type] = (tally[e.type] ?? 0) + 1;
  }
  $('state').textContent = audio
    ? `context ${ctx!.state} ${ctx!.sampleRate} Hz\nvoices ${audio.voiceCount} / ${audio.maxVoices}\nride events ${JSON.stringify(tally)}`
    : 'no sound object (press a button)';
}
requestAnimationFrame(tick);

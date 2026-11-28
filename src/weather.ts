// Time of day and weather. Each run gets a copy of the biome with adjusted
// light, sky, fog and colours, plus surfaces whose grip reflects the
// conditions: wet gravel and mud, fresh snow, slush, and ice patches when it
// freezes. Temperature decides whether precipitation is rain or snow.

import type { Biome, Surface } from './biomes';
import { clamp } from './noise';

export type TimeOfDay = 'morning' | 'noon' | 'sunset' | 'night';
export type Weather = 'clear' | 'cloudy' | 'fog' | 'precip';
export const TIMES: TimeOfDay[] = ['morning', 'noon', 'sunset', 'night'];
export const WEATHERS: Weather[] = ['clear', 'cloudy', 'fog', 'precip'];
export const TIME_LABEL: Record<TimeOfDay, string> = { morning: 'MORNING', noon: 'MIDDAY', sunset: 'SUNSET', night: 'NIGHT' };
export const WEATHER_LABEL: Record<Weather, string> = { clear: 'CLEAR', cloudy: 'OVERCAST', fog: 'FOG', precip: 'RAIN / SNOW' };

export interface Conditions {
  time: TimeOfDay;
  weather: Weather;
  tempC: number;
  precip: 'rain' | 'snow' | null;
  /** Short HUD text, e.g. "-2°C · SNOW · NIGHT". */
  label: string;
  /** What it does to the driving, e.g. "ICE PATCHES". */
  grip: string;
}

const BASE_TEMP: Record<string, number> = { forest: 13, alpine: -3, desert: 31 };
const TIME_TEMP: Record<TimeOfDay, number> = { morning: -5, noon: 0, sunset: -3, night: -9 };
const WEATHER_TEMP: Record<Weather, number> = { clear: 0, cloudy: -2, fog: -3, precip: -4 };

export function conditionsFor(b: Biome, time: TimeOfDay, weather: Weather): Conditions {
  const tempC = Math.round((BASE_TEMP[b.id] ?? 12) + TIME_TEMP[time] + WEATHER_TEMP[weather]);
  const precip = weather === 'precip' ? (tempC <= 1 ? 'snow' : 'rain') : null;
  const w = precip ? (precip === 'snow' ? 'SNOW' : 'RAIN') : WEATHER_LABEL[weather];
  const c: Conditions = { time, weather, tempC, precip, label: `${tempC}°C · ${w} · ${TIME_LABEL[time]}`, grip: '' };
  const eff = applyConditions(b, c);
  const notes: string[] = [];
  const ratio = eff.road.grip / b.road.grip;
  if (eff.ice && eff.ice.amount > 0) notes.push(eff.ice.amount > 0.45 ? 'ICY' : 'ICE PATCHES');
  if (ratio < 0.83) notes.push('VERY SLIPPERY');
  else if (ratio < 0.95) notes.push('SLIPPERY');
  else if (ratio < 0.99) notes.push('DAMP');
  else if (ratio > 1.02) notes.push('GRIPPY');
  c.grip = notes.join(' · ') || 'DRY';
  return c;
}

/** Random but plausible conditions for a stage. */
export function randomConditions(b: Biome, rnd = Math.random): Conditions {
  const time = TIMES[Math.floor(rnd() * TIMES.length)];
  const r = rnd();
  const weather: Weather = r < 0.4 ? 'clear' : r < 0.65 ? 'cloudy' : r < 0.8 ? 'fog' : 'precip';
  return conditionsFor(b, time, weather);
}

// ------------------------------------------------------------------ colour helpers
function mix(a: number, b: number, t: number): number {
  const ch = (h: number, s: number) => (h >> s) & 255;
  const m = (s: number) => Math.round(ch(a, s) + (ch(b, s) - ch(a, s)) * t) << s;
  return m(16) | m(8) | m(0);
}
function scale(a: number, k: number): number {
  const m = (s: number) => Math.min(255, Math.round(((a >> s) & 255) * k)) << s;
  return m(16) | m(8) | m(0);
}
function surf(s: Surface, gripMul: number, extra: Partial<Surface> = {}): Surface {
  return { ...s, ...extra, grip: s.grip * gripMul };
}

const ICE: Surface = { name: 'ice', grip: 0.36, rolling: 0.01, slipPeak: 0.13, falloff: 0.9, bumpiness: 0.004 };

/** A copy of `b` dressed for the conditions. */
export function applyConditions(b: Biome, c: Conditions): Biome {
  const o: Biome = { ...b, species: { ...b.species }, water: b.water ? { ...b.water } : null };
  o.shadow = 1;
  o.headlights = 0;
  o.wet = 0;
  o.precip = c.precip;
  o.ice = null;
  const [sx, , sz] = b.sunDir;
  const flat = Math.hypot(sx, sz) || 1;
  const elevate = (y: number) => {
    const h = Math.sqrt(1 - y * y);
    o.sunDir = [(sx / flat) * h, y, (sz / flat) * h];
  };

  // ---- time of day
  switch (c.time) {
    case 'morning':
      elevate(0.3);
      o.sun = mix(b.sun, 0xffd2a4, 0.6);
      o.skyTop = mix(b.skyTop, 0x5a82c4, 0.3);
      o.skyHorizon = mix(b.skyHorizon, 0xf0dccb, 0.6);
      o.fog = mix(b.fog, 0xe2dad2, 0.5);
      o.ambient = mix(b.ambient, 0x7888a8, 0.3);
      o.cloudColor = mix(b.cloudColor, 0xffe6d0, 0.5);
      o.fogFar = b.fogFar * 0.7; // morning mist
      break;
    case 'sunset':
      elevate(0.11);
      o.sun = 0xffa25a;
      o.skyTop = 0x34487e;
      o.skyHorizon = 0xf0a06c;
      o.fog = 0xd49e84;
      o.ambient = 0x5e5a7c;
      o.groundAmb = 0x4a3a30;
      o.cloudColor = 0xf6b88e;
      o.shadow = 1.1;
      break;
    case 'night':
      elevate(0.5);
      o.sun = 0x3a4866; // moonlight
      o.skyTop = 0x02050f;
      o.skyHorizon = 0x111c32;
      o.fog = 0x0d1322;
      o.ambient = 0x1a2440;
      o.groundAmb = 0x0c0e16;
      o.cloudColor = 0x2a3244;
      o.fogFar = b.fogFar * 0.7;
      o.shadow = 0.35;
      o.night = true;
      o.headlights = 1;
      break;
  }
  const dark = c.time === 'night' ? 0.25 : c.time === 'sunset' ? 0.7 : 1;

  // ---- weather
  if (c.weather === 'cloudy' || c.weather === 'fog' || c.weather === 'precip') {
    const grey = scale(c.weather === 'precip' ? 0x8a9098 : 0xaab0b8, dark);
    o.cloudiness = c.weather === 'cloudy' ? 0.82 : 0.97;
    o.cloudColor = mix(o.cloudColor, scale(c.weather === 'precip' ? 0x7a8088 : 0xb8bcc2, dark), 0.75);
    o.skyTop = mix(o.skyTop, grey, 0.55);
    o.skyHorizon = mix(o.skyHorizon, grey, 0.5);
    o.fog = mix(o.fog, grey, 0.45);
    o.sun = scale(o.sun, c.weather === 'cloudy' ? 0.55 : 0.4);
    o.ambient = scale(o.ambient, 1.12);
    o.shadow = (o.shadow ?? 1) * 0.35;
    o.headlights = Math.max(o.headlights ?? 0, c.weather === 'cloudy' ? 0 : 0.4);
  }
  if (c.weather === 'fog') {
    o.fogNear = 0;
    o.fogFar = Math.min(o.fogFar, 230);
    o.wet = 0.25; // damp
  }
  if (c.precip === 'rain') {
    o.fogFar = o.fogFar * 0.42;
    o.wet = 1;
  }
  if (c.precip === 'snow') {
    o.fogFar = o.fogFar * 0.3;
    o.wet = b.groundKind === 'snow' ? 0 : 0.4;
    if (b.groundKind !== 'snow') {
      // A fresh covering of snow on grass, sand and gravel.
      o.groundColor = mix(b.groundColor, 0xe4e8ee, 0.6);
      o.groundColor2 = mix(b.groundColor2, 0xd8dee6, 0.6);
      o.groundColor3 = mix(b.groundColor3, 0xe4e8ee, 0.55);
      o.roadColor = mix(b.roadColor, 0xd0d4da, 0.45);
      o.roadColor2 = mix(b.roadColor2, 0xc0c6ce, 0.4);
      o.grassColor = mix(b.grassColor, 0xdde2e8, 0.35);
      o.snowCaps = true;
      o.flowers = false;
    }
  }
  if (o.wet) {
    o.roadColor = scale(o.roadColor, 1 - 0.28 * o.wet);
    o.roadColor2 = scale(o.roadColor2, 1 - 0.28 * o.wet);
    o.groundColor = scale(o.groundColor, 1 - 0.1 * o.wet);
    o.groundColor2 = scale(o.groundColor2, 1 - 0.1 * o.wet);
  }

  // ---- grip
  let road = 1;
  let verge = 1;
  let vergeRoll = 1;
  if (b.roadKind === 'snow') {
    // Very cold packed snow bites; near zero it turns to slush.
    road *= c.tempC < -8 ? 1.05 : c.tempC > -2 ? 0.9 : 1;
    if (c.precip === 'snow') road *= 0.93;
    if (c.precip === 'rain') road *= 0.82;
  } else {
    if (c.precip === 'rain') {
      road *= b.roadKind === 'hardpack' ? 0.76 : 0.86; // desert clay turns slick
      verge *= 0.76; // mud
      vergeRoll = 1.5;
    } else if (c.precip === 'snow') {
      road *= 0.82;
      verge *= 0.85;
    } else if (c.weather === 'fog') road *= 0.97;
    if (b.id === 'desert' && c.tempC > 30 && !c.precip) road *= 0.96; // dusty and loose
  }
  o.road = surf(b.road, road);
  o.verge = surf(b.verge, verge, { rolling: b.verge.rolling * vergeRoll });

  // Freezing: wet or snowy roads grow icy patches.
  if (c.tempC <= 0) {
    let amount = 0.12;
    if (c.precip) amount = 0.45;
    else if ((o.wet ?? 0) > 0.2) amount = 0.35;
    else if (b.roadKind === 'snow') amount = 0.25;
    amount *= clamp(0.6 + -c.tempC / 10, 0.6, 1.3);
    o.ice = { surface: ICE, amount: Math.min(0.6, amount) };
  }
  return o;
}

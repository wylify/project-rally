// How light and weather lie on the car: the part of the shared shader (retro.ts) only the car's own materials have, behind
// the define CARQ, and its settings. `carLook.ts` works those out every frame. Nothing in the world uses any of it.
//
// CARQ is how much of it is drawn: 3 on HIGH, 2 on LOW, 1 on ULTRA LOW. CARK is what the material is of (CarPart).

import * as THREE from 'three';

/** What a material of the car is of: painted body, glass, bare metal and wheels, the floor. */
export type CarPart = 'paint' | 'glass' | 'metal' | 'under';
const PART: Record<CarPart, string> = { paint: '0', glass: '1', metal: '2', under: '3' };

/** Lamps that are mirrored one by one (the nearest ones; all others only light the car as a whole). */
export const LAMPS = 4;

/** Shafts of sun in a hall that fall across the car one by one. */
export const SHAFTS = 4;

export const carUniforms = {
  /** From the world to the car: x to its left, y up, z ahead. */
  uCarInv: { value: new THREE.Matrix4() },
  /** Water: film all over, drops and streaks, soaked from below (0..1 each), and how far the streaks lean back. */
  uCarWet: { value: new THREE.Vector4(0, 0, 0, 0) },
  /** How far the streaks have run down and back (m), and the drops' own clock. */
  uCarRun: { value: new THREE.Vector3() },
  /** Dust: its colour, and how much. */
  uCarDust: { value: new THREE.Vector4(0.5, 0.44, 0.36, 0) },
  /** Share of the sunlight and of the sky's light that reaches the car; how bright the signs of a city street are. */
  uCarOpen: { value: new THREE.Vector3(1, 1, 0) },
  /** The ground round the car as it lies there, before light. */
  uCarGround: { value: new THREE.Color(0.42, 0.36, 0.28) },
  /** Light on the car that is not the sky's (halls, lamps, signs), by the way a face looks: left, right, up, down, ahead, back in the world. */
  uCarBox: { value: Array.from({ length: 6 }, () => new THREE.Vector3()) },
  /** The nearest lamps: place and softness, and their light. */
  uLampAt: { value: Array.from({ length: LAMPS }, () => new THREE.Vector4(0, 1e4, 0, 1)) },
  uLampCol: { value: Array.from({ length: LAMPS }, () => new THREE.Vector3()) },
  /** The nearest shafts of sun under a roof, three rows each (sunShafts.ts), and how strong each is (0: none). */
  uShaft: { value: Array.from({ length: SHAFTS * 3 }, () => new THREE.Vector4()) },
  uShaftK: { value: new THREE.Vector4() },
  /** Sideways lean of what runs over the faces that look up (across per length), by the way the car really goes. */
  uCarSide: { value: 0 },
};

const materials = new Set<THREE.ShaderMaterial>();
let quality = 3;

/** Makes a material one of the car's. */
export function carDefines(defines: Record<string, string>, part: CarPart): void {
  defines.CARQ = String(quality);
  defines.CARK = PART[part];
}
export function carMaterial(m: THREE.ShaderMaterial): void {
  materials.add(m);
  m.addEventListener('dispose', () => materials.delete(m));
}

/** 3 all of it, 2 fewer lamps and no skyline, 1 only gloss, light and dust. */
export function setCarQuality(q: 1 | 2 | 3): void {
  if (q === quality) return;
  quality = q;
  for (const m of materials) {
    m.defines.CARQ = String(q);
    m.needsUpdate = true;
  }
}

export const carVertexHead = /* glsl */ `
  #ifdef CARQ
    uniform mat4 uCarInv;
    varying vec3 vCarAt; // on the part itself: what clings to it stays put
    varying vec3 vCarN;
    varying vec3 vCarP; // on the car
  #endif
`;
export const carVertex = /* glsl */ `
    #ifdef CARQ
      vCarAt = position;
      vCarN = normal;
      vCarP = (uCarInv * world).xyz;
    #endif
`;

export const carHead = /* glsl */ `
  #ifdef CARQ
    uniform vec4 uCarWet;
    uniform float uCarSide;
    uniform vec3 uCarRun;
    uniform vec4 uCarDust;
    uniform vec3 uCarOpen;
    uniform vec3 uCarGround;
    uniform vec3 uCarBox[6];
    #if CARQ > 1
      #if CARQ > 2
        #define CAR_LAMPS ${LAMPS}
      #else
        #define CAR_LAMPS 2
      #endif
      uniform vec4 uLampAt[${LAMPS}];
      uniform vec3 uLampCol[${LAMPS}];
      #if CARQ > 2
        #define CAR_SHAFTS ${SHAFTS}
      #else
        #define CAR_SHAFTS 2
      #endif
      uniform vec4 uShaft[${SHAFTS * 3}];
      uniform vec4 uShaftK;
    #endif
    varying vec3 vCarAt;
    varying vec3 vCarN;
    varying vec3 vCarP;

    // The shafts of sun that fall in through a roof or window and slide over the car as it drives through: how much of
    // them reaches this spot.
    float carShaft() {
      float s = 0.0;
      #if CARQ > 1
        for (int i = 0; i < CAR_SHAFTS; i++) {
          float k = uShaftK[i];
          if (k <= 0.0) continue;
          vec4 p = vec4(vWorld, 1.0);
          vec2 a = abs(vec2(dot(uShaft[i * 3], p), dot(uShaft[i * 3 + 1], p)));
          float t = dot(uShaft[i * 3 + 2], p);
          float w = (1.0 - smoothstep(0.86, 1.06, a.x)) * (1.0 - smoothstep(0.86, 1.06, a.y)) * step(0.0, t) * (1.0 - smoothstep(1.0, 1.12, t));
          s = max(s, k * w);
        }
      #endif
      return s;
    }

    // Light that falls on the car from around it, for a face looking along n.
    vec3 carBox(vec3 n) {
      vec3 q = n * n;
      return q.x * (n.x > 0.0 ? uCarBox[0] : uCarBox[1]) + q.y * (n.y > 0.0 ? uCarBox[2] : uCarBox[3]) + q.z * (n.z > 0.0 ? uCarBox[4] : uCarBox[5]);
    }

    // What the paint mirrors along d: ground, a dark band of land, sky and the sun's glow; under a roof the light of the hall.
    // blur: 1 satin, 0 a mirror.
    vec3 carAround(vec3 d, float blur) {
      vec3 lit = uCarGround * (uAmbient * 0.75 + uSunColor * max(uSunDir.y, 0.0) * uCarOpen.x);
      float land = 0.07;
      #if CARQ > 2
        // Its outline rises and falls with the way it is seen, and drifts by as the car drives.
        vec2 a = d.xz / max(length(d.xz), 0.05);
        land += (rnoise(a * 2.3 + cameraPosition.xz * 0.03) - 0.3) * 0.2 * (1.0 - blur * 0.6);
      #endif
      float soft = mix(0.05, 0.5, blur);
      vec3 sky = mix(uSkyHorizon, uSkyTop, pow(max(d.y, 0.0), 0.55));
      #if CARQ > 2
        // Brighter and darker cloud, gliding over wet paint and glass.
        if (blur < 0.6 && d.y > 0.0) sky *= 1.0 + (rnoise(d.xz / (d.y + 0.3) * 1.7 + cameraPosition.xz * 0.045) - 0.45) * (0.7 - blur);
      #endif
      vec3 hills = mix(uFogColor, lit, 0.55) * mix(0.36, 0.62, blur);
      vec3 c = mix(lit * mix(0.55, 1.0, smoothstep(-0.9, -0.1, d.y)), hills, smoothstep(-0.12 - soft, 0.02, d.y));
      c = mix(c, sky, smoothstep(land - soft * 0.5, land + soft * 0.5, d.y));
      float s = max(dot(d, uSunDir), 0.0);
      float low = 1.0 - smoothstep(0.05, 0.42, uSunDir.y);
      c += uSunColor * uCarOpen.x * (pow(s, 6.0) * 0.18 + low * pow(s, 3.0) * 0.3);
      c = c * uCarOpen.y + carBox(d) * vec3(0.52, 0.5, 0.47);
      #if CARQ > 1
        if (uCarOpen.z > 0.0 && d.y > -0.1) {
          // The house fronts some 7 m to either side: where the mirrored ray meets them, a patch of one sign's colour.
          float far = 7.0 / max(length(d.xz), 0.2);
          vec3 hit = vWorld + d * far;
          vec2 s = vec2(hit.x + hit.z * 0.7, hit.y - vWorld.y);
          vec3 hue = vec3(rnoise(vec2(s.x * 0.42, 3.1)), rnoise(vec2(s.x * 0.42 + 21.0, 7.3)), rnoise(vec2(s.x * 0.42 + 47.0, 1.7)));
          hue = smoothstep(vec3(0.42), vec3(0.85), hue) + 0.06;
          float band = smoothstep(-0.4, 1.4, s.y) * (1.0 - smoothstep(6.0, 13.0, s.y)) * (0.45 + 0.75 * rnoise(vec2(s.x * 0.9, s.y * 0.5)));
          c += hue * (band * uCarOpen.z * mix(1.5, 0.5, blur));
        }
      #endif
      return c;
    }

    #if CARQ > 1
      // Rain on it: x how much a streak or drop covers here, y its bright rim. All sizes in metres; what is finer than a
      // pixel fades into an even shine instead of flickering.
      vec2 carRain(vec3 at, vec3 n) {
        vec3 an = abs(n);
        bool flat_ = an.y > max(an.x, an.z) * 0.9;
        // Across and along the way the water runs: down the sides and with the wind; over the faces that look up with the
        // wind, and by its own weight down the slope of the windows. A car that slides or turns has the wind from the
        // side. (Leaning is counted from the middle of each window, so that a change of it moves little there.)
        float slope = n.z > 0.22 ? -1.0 : n.z < -0.22 ? 1.0 : 0.0;
        vec2 q = flat_ ? vec2(at.x + (at.z - slope * -0.9) * uCarSide, at.z) : an.x > an.z ? vec2(at.z - at.y * uCarWet.w, at.y) : vec2(at.x + at.y * uCarSide * sign(n.z) * -0.6, at.y);
        float run = flat_ ? uCarRun.y + slope * uCarRun.x : uCarRun.x;
        float px = max(length(vec2(dFdx(q.x), dFdy(q.x))), 1e-4);
        float py = max(length(vec2(dFdx(q.y), dFdy(q.y))), 1e-4);
        // Streaks: one to a lane, a head with a tail thinning out behind it.
        const float LANE = 0.13;
        float lane = floor(q.x / LANE);
        float h = rhash(vec2(lane, 3.7));
        float t = fract((q.y + run * (0.6 + 0.8 * h)) / 0.8 + h * 7.0);
        float x = (fract(q.x / LANE) - 0.5) * LANE + sin(q.y * 9.0 + h * 40.0) * 0.014 + (h - 0.4) * 0.07;
        float w = max(0.013, px * 0.8);
        float streak = smoothstep(w, w * 0.3, abs(x)) * smoothstep(0.0, 0.04 + py, t) * pow(1.0 - t, 2.2) * step(h, 0.55) * min(1.0, 0.018 / w);
        // Drops: they gather, grow and run off, each in its own time.
        const float CELL = 0.1;
        vec2 id = floor(q / CELL);
        float g = rhash(id + 0.5);
        float life = fract(uCarRun.z * (0.05 + 0.06 * g) + g * 13.0);
        vec2 f = (fract(q / CELL) - 0.5 - (vec2(rhash(id + 7.1), g) - 0.5) * 0.45) * CELL;
        float size = 0.026 * (0.5 + 0.5 * g) * smoothstep(0.0, 0.25, life) * smoothstep(1.0, 0.93, life);
        float soft = max(px, py);
        float drop = smoothstep(size + soft * 0.5, size - soft * 0.5, length(f)) * step(rhash(id + 2.3), 0.42);
        float rim = drop * smoothstep(0.0, size, f.y + size * 0.2);
        // Too far off to tell drops apart.
        float seen = 1.0 - smoothstep(0.3, 0.75, soft / CELL);
        drop = mix(0.06, drop, seen);
        rim = mix(0.03, rim, seen);
        return vec2(max(streak, drop), max(streak * 0.8, rim)) * uCarWet.y;
      }
    #endif
  #endif
`;

/** Before the light: what lies on the paint. `carDull` (0..1) is how matt it makes it. */
export const carCoat = /* glsl */ `
    #ifdef CARQ
      float carHigh = dot(vWorld, uMudY.xyz) - uMudY.w;
      float carBlot = rnoise(vCarAt.zy * 5.0 + vCarAt.x * 3.0) * 0.6 + rnoise(vCarAt.xz * 17.0 + vCarAt.y * 9.0) * 0.4;
      #if CARK == 2
        float carRim = smoothstep(0.1, 0.26, dot(base, vec3(0.3, 0.59, 0.11)));
      #endif
      if (uCarDust.a > 0.004) {
        // Thickest low down and at the tail, a thin veil on what faces up.
        float k = 0.75 * (1.0 - smoothstep(0.05, 0.95, carHigh)) + 0.42 * smoothstep(0.2, -2.1, vCarP.z) + 0.22 * max(vCarN.y, 0.0) + 0.05;
        k *= (0.5 + 0.95 * carBlot) * uCarDust.a;
        #if CARK == 1
          k = min(k * 0.5, 0.34);
        #else
          k = min(k, 0.66);
        #endif
        // (Wet dust is dark.)
        base = mix(base, uCarDust.rgb * (0.82 + 0.36 * carBlot) * (1.0 - 0.4 * uCarWet.x), k);
        carDull = max(carDull, k * 1.25);
      }
      float carSoak = uCarWet.z * (1.0 - smoothstep(0.12, 0.72, carHigh + (carBlot - 0.5) * 0.35));
      base *= 1.0 - 0.36 * carSoak - 0.1 * uCarWet.x;
    #endif
`;

/** After the light: what the car mirrors. */
export const carShine = /* glsl */ `
      #ifdef CARQ
        vec3 R = reflect(V, N);
        float wet = clamp(max(uCarWet.x, carSoak), 0.0, 1.0);
        float shine = 1.0 - 0.88 * min(1.0, carDull * (1.0 - 0.35 * wet));
        #ifdef GRIME
          shine *= 1.0 - grime.a * 0.8;
        #endif
        float edge = pow(1.0 - max(dot(-V, N), 0.0), 4.0);
        #if CARK == 1
          float F = 0.1 + 0.62 * edge;
          float blur = 0.22;
        #else
          float F = mix(0.055 + 0.42 * edge, 0.17 + 0.78 * edge, wet) * uReflect;
          float blur = mix(1.0, 0.1, wet);
        #endif
        #if CARK == 3
          F *= 0.35;
        #endif
        #if CARQ > 1 && (CARK == 0 || CARK == 1)
          if (uCarWet.y > 0.01) {
            vec2 r = carRain(vCarAt, vCarN);
            #if CARK == 0
              r *= 0.95 * shine;
            #endif
            c *= 1.0 - 0.3 * r.x;
            F += 0.12 * r.x;
            c += (uSkyHorizon * uCarOpen.y * 0.5 + uCarBox[2] * 0.16 + c * 0.35) * r.y;
          }
        #endif
        vec3 seen = carAround(R, blur);
        #if CARK == 2
          // Bare rims and rods mirror in their own colour.
          c = mix(c, seen * base * 1.7, 0.45 * carRim * shine);
          F *= mix(0.4, 1.0, carRim);
        #endif
        F = clamp(F * shine, 0.0, 0.85);
        c = mix(c, seen, F);
        // The sun, broad on satin, sharp on water and glass.
        float sr = max(dot(R, uSunDir), 0.0);
        #if CARK == 1
          float glint = pow(sr, 90.0) * 0.9;
        #else
          float glint = mix(pow(sr, uGloss) * uSpec * 1.6, pow(sr, 110.0) * 1.1 + pow(sr, 22.0) * 0.16, wet);
        #endif
        c += uSunColor * (glint * shine * max(uCarOpen.x, carIn));
        // (A shaft of sun shows on any colour: the clear coat over it catches the light, most where it faces up.)
        c += uSunColor * (carIn * shine * (0.07 + 0.2 * max(N.y, 0.0) + 0.25 * edge));
        #if CARQ > 1
          // Lamps slide over it as it passes them.
          for (int i = 0; i < CAR_LAMPS; i++) {
            vec3 Lm = uLampAt[i].xyz - vWorld;
            float d2 = dot(Lm, Lm);
            float m = max(dot(R, Lm * inversesqrt(d2)), 0.0);
            #if CARK == 1
              float hot = pow(m, 60.0) * 1.5;
            #else
              float hot = mix(pow(m, 14.0) * 0.42, pow(m, 60.0) * 1.7 + pow(m, 12.0) * 0.26, wet);
            #endif
            c += uLampCol[i] * (hot * shine * uReflect / (d2 + uLampAt[i].w));
          }
        #endif
      #endif
`;

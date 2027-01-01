// "Late-90s console" rendering: per-pixel lighting with a sky/ground hemisphere,
// glossy paint that reflects the sky, alpha-tested foliage cards that sway,
// blended terrain textures and aerial-perspective haze. The frame is drawn to
// a low-res target and upscaled with nearest filtering, a light ordered dither
// and a soft glow, so it keeps the chunky pixels of the era.
// PS1 tricks (vertex snapping, affine textures) remain as options, both off:
// textures are mapped in true perspective, as affine mapping bends them on big
// triangles seen close (walls, ground, tree cards at the sides of the screen).

import * as THREE from 'three';
import { HiddenScenery } from './hidden';
import { ATLAS_CELLS, ATLAS_INSET, ATLAS_SPAN } from './atlas';
import { carCoat, carDefines, carHead, carMaterial, carShine, carUniforms, carVertex, carVertexHead } from './carSkin';
import type { CarPart } from './carSkin';

export const retroUniforms = {
  uSnapRes: { value: new THREE.Vector2(320, 240) },
  uSnap: { value: 0 },
  uAffine: { value: 0 },
  uSunDir: { value: new THREE.Vector3(0.4, 0.8, 0.3).normalize() },
  uSunColor: { value: new THREE.Color(1, 1, 1) },
  uAmbient: { value: new THREE.Color(0.4, 0.4, 0.45) }, // sky light
  uGroundAmb: { value: new THREE.Color(0.25, 0.22, 0.18) }, // bounce light
  uSkyTop: { value: new THREE.Color(0.3, 0.5, 0.8) },
  uSkyHorizon: { value: new THREE.Color(0.8, 0.85, 0.9) },
  uFogColor: { value: new THREE.Color(0.7, 0.75, 0.8) },
  uFogNear: { value: 40 },
  uFogFar: { value: 700 },
  uTime: { value: 0 },
  uNight: { value: 0 },
  // Car headlights: a beam from each of the two headlamps.
  uHeadPos: { value: new THREE.Vector3() }, // midway between the lamps
  uHeadDir: { value: new THREE.Vector3(0, 0, 1) },
  uHeadSide: { value: new THREE.Vector3(1, 0, 0) }, // towards the left lamp
  uHeadLamps: { value: new THREE.Vector2(1, 1) }, // left, right: 1 = whole
  uHead: { value: 0 },
  // Tail lamps: red light spilling behind the car, more of it under braking.
  uTailPos: { value: new THREE.Vector3() }, // midway between the lamps
  uTailDir: { value: new THREE.Vector3(0, 0, -1) }, // out of the back
  uTailSide: { value: new THREE.Vector3(1, 0, 0) }, // towards the left lamp
  uTailLamps: { value: new THREE.Vector2(1, 1) }, // left, right: 1 = whole
  uTail: { value: 0 },
  // Exhaust flames: a brief orange point light behind the car.
  uFlamePos: { value: new THREE.Vector3() },
  uFlame: { value: 0 },
  // A sea of cloud over the land (cloud.ts): 0 = none.
  uCloudOn: { value: 0 },
  uCloudBase: { value: -1e4 },
  uCloudTop: { value: -1e4 },
  uCloudLit: { value: new THREE.Color(1, 1, 1) }, // its top in the sun
  uCloudShade: { value: new THREE.Color(0.7, 0.72, 0.74) }, // inside and underneath
};

export const retroCommon = /* glsl */ `
  uniform vec3 uSunDir;
  uniform vec3 uSunColor;
  uniform vec3 uSkyTop;
  uniform vec3 uSkyHorizon;
  uniform vec3 uFogColor;
  uniform float uFogNear;
  uniform float uFogFar;
  vec3 skyColor(vec3 d) {
    float y = d.y;
    vec3 c = y > 0.0 ? mix(uSkyHorizon, uSkyTop, pow(y, 0.55)) : mix(uSkyHorizon, uFogColor * 0.55, min(1.0, -y * 3.0));
    float s = max(dot(d, uSunDir), 0.0);
    c += uSunColor * (pow(s, 6.0) * 0.18 + pow(s, 400.0) * 2.5);
    // Low sun (golden hour, sunset): a wide warm glow and a bright band along
    // the horizon on the sun's side.
    float low = 1.0 - smoothstep(0.05, 0.42, uSunDir.y);
    c += uSunColor * low * (pow(s, 3.0) * 0.24 + pow(s, 1.5) * 0.16 * (1.0 - smoothstep(0.0, 0.28, abs(y))));
    return c;
  }
  float fogAmount(float d, float worldY) {
    float t = max(d - uFogNear, 0.0) / uFogFar;
    float f = 1.0 - exp(-2.3 * pow(t, 1.5));
    // High ground pokes out of the haze a little (aerial perspective), but is
    // fully lost in it well before the far clip, so no hill is ever cut off.
    f *= 1.0 - 0.25 * smoothstep(40.0, 260.0, worldY - cameraPosition.y) * (1.0 - smoothstep(1.2, 1.9, t));
    return f;
  }
  vec3 fogColorFor(vec3 dir) {
    float s = max(dot(dir, uSunDir), 0.0);
    float low = 1.0 - smoothstep(0.05, 0.42, uSunDir.y);
    return uFogColor + uSunColor * (pow(s, 8.0) * 0.22 + pow(s, 3.0) * 0.18 * low);
  }
  uniform float uCloudOn;
  uniform float uCloudBase;
  uniform float uCloudTop;
  uniform vec3 uCloudLit;
  uniform vec3 uCloudShade;
  // How deep in the cloud height y is: thin at its top and underside, thickest in the middle.
  float cloudAt(float y) {
    float soft = max(4.0, min(40.0, (uCloudTop - uCloudBase) * 0.45));
    return smoothstep(uCloudBase - soft * 0.5, uCloudBase + soft, y) * (1.0 - smoothstep(uCloudTop - soft, uCloudTop + soft * 0.5, y));
  }
  // How many metres of cloud lie on the way from the camera to p (d metres off), sampled along it.
  float cloudPath(vec3 p, float d) {
    float y0 = cameraPosition.y;
    float sum = 0.0;
    for (int k = 0; k < 6; k++) sum += cloudAt(mix(y0, p.y, (float(k) + 0.5) / 6.0));
    return d * sum / 6.0;
  }
  // Seen through the cloud: its sunlit top from above, grey from in and under it;
  // and the land under it lies in its shade.
  vec3 cloudOver(vec3 c, vec3 p, float d) {
    if (uCloudOn <= 0.0) return c;
    c *= 1.0 - 0.28 * uCloudOn * (1.0 - smoothstep(uCloudBase - 6.0, uCloudBase + 6.0, p.y));
    float a = 0.86 * (1.0 - exp(-cloudPath(p, d) / 42.0));
    float above = smoothstep(uCloudTop - 10.0, uCloudTop + 10.0, cameraPosition.y);
    return mix(c, mix(uCloudShade, uCloudLit, above), a * uCloudOn);
  }
`;

const vertex = /* glsl */ `
  uniform vec2 uSnapRes;
  uniform float uSnap;
  uniform float uAffine;
  uniform float uUvScale;
  uniform float uTime;
  uniform float uWind;
  attribute vec3 color;
  #ifdef TERRAIN
    attribute vec2 aMix;
    varying vec2 vMix;
  #endif
  #ifdef KINDS
    attribute vec2 aKind;
    varying vec2 vKind;
  #endif
  #ifdef ATLAS
    attribute float aCell;
    varying float vCell;
  #endif
  #ifdef YARD
    attribute float aEdge;
    varying float vEdge;
  #endif
  #ifdef GROUND
    // Floors of generated works (siteGround.ts): the layer of the floor texture and how far its edge is broken away;
    // with FILM what lies on them: which kind of film and how much of it.
    attribute vec2 aFloor;
    varying vec2 vFloor;
  #endif
  #ifdef GRIME
    attribute vec2 aGrime;
    varying vec2 vGrime;
  #endif
  #ifdef MUD
    varying vec3 vMudAt;
  #endif
  #ifdef CARDS
    // Per tree: its picture's rectangle in the shared card texture, and its
    // width, height and how much it sways.
    attribute vec4 aCard;
    attribute vec3 aDim;
  #endif
  varying vec3 vColor;
  varying vec3 vNormal;
  varying vec3 vWorld;
  varying vec3 vUvw;
  ${carVertexHead}
  #ifdef SITE
    // Factory halls (siteKit.ts): the light worked out for this corner when it stands indoors, x under 0 outdoors.
    attribute vec3 aLight;
    varying vec3 vLight;
  #endif
  void main() {
    #ifdef SITE
      vLight = aLight;
    #endif
    #ifdef ATLAS
      vCell = aCell;
    #endif
    #ifdef YARD
      vEdge = aEdge;
    #endif
    #ifdef GROUND
      vFloor = aFloor;
    #endif
    #ifdef GRIME
      vGrime = aGrime;
    #endif
    #ifdef MUD
      vMudAt = position;
    #endif
    vec4 local = vec4(position, 1.0);
    #ifdef CARDS
      local.xz *= aDim.x;
      local.y *= aDim.y;
    #endif
    vec3 n = normal;
    #ifdef USE_INSTANCING
      local = instanceMatrix * local;
      n = mat3(instanceMatrix) * n;
    #endif
    vec4 world = modelMatrix * local;
${carVertex}    #ifdef WIND
      #ifdef CARDS
        float h = max(position.y * aDim.y, 0.0);
        float sway = uWind * aDim.z;
      #else
        float h = max(position.y, 0.0);
        float sway = uWind;
      #endif
      // The bend follows the plant's root, so a big tree sways as one body
      // instead of shearing; only the leaf flutter varies per vertex.
      #ifdef USE_INSTANCING
        vec3 org = (modelMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xyz;
      #else
        vec3 org = (modelMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xyz;
      #endif
      float ph = org.x * 0.21 + org.z * 0.17;
      float phv = world.x * 0.21 + world.z * 0.17;
      // Slow, gentle bend of the whole plant, swelling with passing gusts,
      // plus a small quick flutter of the leaves that differs per vertex.
      float gust = 0.55 + 0.45 * sin(uTime * 0.23 + ph * 0.5) * sin(uTime * 0.37 + ph * 0.3);
      float bend = sway * h * h * 0.0016 * gust;
      world.x += (sin(uTime * 0.8 + ph) + 0.18 * sin(uTime * 1.7 + ph * 1.7)) * bend;
      world.z += cos(uTime * 0.7 + ph * 1.3) * bend * 0.6;
      float lp = dot(position, vec3(3.1, 2.3, 4.7)) + phv * 5.0;
      float flutter = sway * min(h, 1.0) * 0.035 * (0.6 + gust) / (1.0 + h * 0.15);
      world.x += sin(uTime * 5.3 + lp) * flutter;
      world.y += sin(uTime * 6.7 + lp * 1.3) * flutter * 0.5;
      world.z += cos(uTime * 4.9 + lp * 0.8) * flutter;
    #endif
    #ifdef FLUTTER
      {
        float q = world.x * 2.3 + world.z * 1.9;
        float gust = 0.6 + 0.4 * sin(uTime * 0.9 + q * 0.05);
        world.xyz += vec3(sin(uTime * 7.1 + q), 0.5 * sin(uTime * 9.3 + q * 1.7), cos(uTime * 6.3 + q * 1.3)) * 0.035 * gust;
      }
    #endif
    vWorld = world.xyz;
    vNormal = normalize(mat3(modelMatrix) * n);
    vec3 col = color;
    #ifdef USE_INSTANCING_COLOR
      col *= instanceColor;
    #endif
    vColor = col;
    #ifdef TERRAIN
      vMix = aMix;
    #endif
    #ifdef KINDS
      vKind = aKind;
    #endif

    vec4 viewPos = viewMatrix * world;
    vec4 clip = projectionMatrix * viewPos;
    if (uSnap > 0.5) {
      vec2 grid = uSnapRes * 0.5;
      clip.xy = floor(clip.xy / clip.w * grid + 0.5) / grid * clip.w;
    }
    gl_Position = clip;

    #ifdef WORLD_UV
      vec2 tuv = world.xz * uUvScale;
    #elif defined(CARDS)
      vec2 tuv = aCard.xy + uv * aCard.zw;
    #else
      vec2 tuv = uv * uUvScale;
    #endif
    float w = uAffine > 0.5 ? clip.w : 1.0;
    vUvw = vec3(tuv * w, w);
  }
`;

/** Where a road's loose edge is eaten away: `e` is how far in from its outer edge a spot is, in widths of the ribbon.
 *  Under 0: no road there; else how loose it is (0 to 1). */
export const roadRim = /* glsl */ `
    float rhash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
    float rnoise(vec2 p) {
      vec2 i = floor(p), f = fract(p);
      f = f * f * (3.0 - 2.0 * f);
      return mix(mix(rhash(i), rhash(i + vec2(1, 0)), f.x), mix(rhash(i + vec2(0, 1)), rhash(i + vec2(1, 1)), f.x), f.y);
    }
    float roadRim(vec2 q, float e) {
      float n = rnoise(q * 0.3) * 0.5 + rnoise(q * 1.3) * 0.3 + rnoise(q * 5.0) * 0.12 + rhash(floor(q * 12.0)) * 0.08;
      float cut = 0.012 + n * 0.11;
      if (e < cut) return -1.0;
      // Beyond the solid edge, a fringe of loose stones thins out into the
      // verge: each little cell of ground either has a stone or doesn't.
      float fringe = smoothstep(cut + 0.09, cut, e);
      if (rnoise(q * 13.0 + 0.37) * 0.75 + rhash(floor(q * 24.0)) * 0.25 < fringe * 0.9) return -1.0;
      return fringe;
    }
`;

/** The light the player's car throws on a point with a normal: headlights, tail lamps, exhaust flames. */
export const carLights = /* glsl */ `
  uniform vec3 uHeadPos;
  uniform vec3 uHeadDir;
  uniform vec3 uHeadSide;
  uniform vec2 uHeadLamps;
  uniform float uHead;
  uniform vec3 uTailPos;
  uniform vec3 uTailDir;
  uniform vec3 uTailSide;
  uniform vec2 uTailLamps;
  uniform float uTail;
  uniform vec3 uFlamePos;
  uniform float uFlame;
  vec3 carLight(vec3 at, vec3 N) {
    vec3 light = vec3(0.0);
    if (uHead > 0.0) {
      vec3 Lh = uHeadPos - at;
      float dh = length(Lh);
      Lh /= dh;
      // The point as seen from the car: metres ahead, to the left and up.
      vec3 rel = at - uHeadPos;
      float ahead = dot(rel, uHeadDir);
      if (ahead > 0.0) {
        float inv = 1.0 / max(ahead, 0.1);
        float side = dot(rel, uHeadSide);
        float rise = dot(rel, cross(uHeadDir, uHeadSide)) * inv;
        // One beam per lamp, 0.55 m off centre and toed out a little, so
        // there are two pools just ahead of the car that soon merge.
        vec2 across = (side - vec2(0.55, -0.55)) * inv - vec2(0.075, -0.075);
        vec2 r = sqrt(across * across * 35.0 + rise * rise * 25.0);
        float beams = dot(1.0 - smoothstep(0.45, 1.3, r), uHeadLamps);
        // And a weak wide spill that keeps the verges readable.
        float spill = 1.0 - smoothstep(0.55, 1.25, length(vec2(side * inv * 1.5, rise * 2.2)));
        spill *= 0.5 * (uHeadLamps.x + uHeadLamps.y);
        float facing = 0.35 + 0.65 * max(dot(N, Lh), 0.0);
        light += vec3(1.0, 0.95, 0.82) * (uHead * (1.9 * beams + 0.9 * spill) * facing / (1.0 + dh * dh * 0.0035));
      }
    }
    if (uTail > 0.0) {
      vec3 rel = at - uTailPos;
      // Behind the lamps, easing in from just under the tail of the car.
      float back = smoothstep(-0.7, 0.8, dot(rel, uTailDir));
      if (back > 0.0) {
        vec3 off = uTailSide * 0.55;
        vec3 La = off - rel;
        vec3 Lb = -off - rel;
        float da = dot(La, La);
        float db = dot(Lb, Lb);
        float glow = uTailLamps.x * (0.35 + 0.65 * max(dot(N, La * inversesqrt(da)), 0.0)) / (1.0 + da * 0.2)
          + uTailLamps.y * (0.35 + 0.65 * max(dot(N, Lb * inversesqrt(db)), 0.0)) / (1.0 + db * 0.2);
        // Fades right out by about 10 m.
        glow *= back * (1.0 - smoothstep(25.0, 110.0, min(da, db)));
        // Washed out in daylight.
        float dusk = 1.0 - smoothstep(0.25, 1.1, dot(uSunColor, vec3(0.33)));
        light += vec3(1.0, 0.06, 0.02) * (uTail * (0.2 + 0.8 * dusk) * glow);
      }
    }
    if (uFlame > 0.0) {
      vec3 Lf = uFlamePos - at;
      float df = length(Lf);
      float lit = 0.3 + 0.7 * max(dot(N, Lf / max(df, 0.01)), 0.0);
      // Hardly shows in daylight; lights up the road at night.
      float dusk = 1.0 - smoothstep(0.25, 1.1, dot(uSunColor, vec3(0.33)));
      light += vec3(1.0, 0.45, 0.12) * (uFlame * (0.5 + 2.6 * dusk) * lit / (1.0 + df * df * 0.22));
    }
    return light;
  }
`;

/** The floors of generated works (siteGroundArt.ts), by the metre in their own frame. */
const floors = /* glsl */ `
        vec2 q = vWorld.xz;
        float n1 = rnoise(q * 0.37), n2 = rnoise(q * 1.6);
        float n = n1 * 0.45 + n2 * 0.33 + rnoise(q * 6.0) * 0.14 + rhash(floor(q * 14.0)) * 0.08;
        // Loose ground ends in tongues and crumbs, never on a line.
        if (vFloor.y > 0.01 && n < vFloor.y * 1.06 - 0.03) discard;
        float layer = floor(vFloor.x + 0.5);
        vec3 ft = texture(uFloors, vec3(uv, layer)).rgb;
        base *= ft * uTexGain * (0.78 + 0.3 * n1 + 0.14 * n2);
        base *= 1.0 - 0.22 * smoothstep(0.12, 0.0, n - vFloor.y) * step(0.02, vFloor.y);
        if (vLight.x < -0.5) {
          if (uGroundState.x > 0.0) {
            // Rain: darker all over, water standing in the hollows.
            float hollow = smoothstep(0.56, 0.64, n1 * 0.6 + rnoise(q * 0.9 + 4.7) * 0.4);
            base *= mix(1.0, 0.66, uGroundState.x) * (1.0 - 0.35 * hollow * uGroundState.x);
            wetness = uGroundState.x * (0.28 + 0.9 * hollow);
          }
          if (uGroundState.y > 0.0) {
            float lie = smoothstep(0.3, 0.42, n1 * 0.55 + n2 * 0.3 + rnoise(q * 5.0) * 0.15 + (uGroundState.y - 0.75));
            base = mix(base, texture(uFloors, vec3(uv, 14.0)).rgb * uTexGain, lie * uGroundState.y);
          }
        }
        // Sealed floors and tiles shine a little.
        if (layer == 1.0 || layer == 13.0) wetness = max(wetness, 0.35);
`;

/** What lies on those floors. `uv` runs from -1 to 1 across it, `vFloor.x` is its kind, `vFloor.y` how much there is. */
const film = /* glsl */ `
        vec2 q = vWorld.xz;
        float n1 = rnoise(q * 0.9), n2 = rnoise(q * 3.1), n3 = rnoise(q * 11.0);
        float rd = length(uv), much = vFloor.y;
        float edge = rd + (n1 * 0.55 + n2 * 0.3 + n3 * 0.15 - 0.5) * 0.75;
        if (vFloor.x < 0.5) { // Oil
          alpha = much * smoothstep(0.95, 0.35, edge) * 0.62;
          wetness = 0.6;
        } else if (vFloor.x < 1.5) { // Water
          float s = smoothstep(0.82, 0.74, edge);
          alpha = max(s * 0.72, smoothstep(1.05, 0.8, edge) * 0.4) * min(1.0, much * 1.6);
          wetness = 1.25 * s;
        } else if (vFloor.x < 2.5) { // Dust
          alpha = much * smoothstep(1.05, 0.1, edge) * (0.55 + 0.45 * n3);
        } else if (vFloor.x < 3.5) { // Wear along the driven line
          float a = abs(uv.x);
          float tracks = smoothstep(0.25, 0.1, abs(a - 0.52)) * (0.45 + 0.55 * n2);
          alpha = much * (tracks * 0.62 + smoothstep(1.0, 0.35, a + (n1 - 0.5) * 0.4) * 0.2) * (0.6 + 0.6 * n1);
        } else if (vFloor.x < 4.5) { // Shade at the foot of things
          vec2 e = smoothstep(vec2(0.0), vec2(0.5), 1.0 - abs(uv));
          alpha = much * e.x * e.y;
        } else if (vFloor.x < 5.5) { // Paint, worn
          alpha = much * smoothstep(0.2, 0.42, n1 * 0.3 + n2 * 0.35 + n3 * 0.35) * 0.9;
        } else { // Grime at the foot of walls and round drains
          alpha = much * smoothstep(1.0, 0.0, uv.y + (n1 * 0.6 + n2 * 0.4 - 0.5) * 0.7);
        }
        if (alpha < 0.012) discard;
`;

const fragment = /* glsl */ `
  uniform vec3 uAmbient;
  uniform vec3 uGroundAmb;
  uniform sampler2D uMap;
  uniform sampler2D uMap2;
  uniform sampler2D uMap3;
  uniform float uOpacity;
  uniform float uTexGain;
  uniform float uReflect;
  uniform float uSpec;
  uniform float uGloss;
  uniform float uLift;
  uniform float uTime;
  #ifdef TERRAIN
    varying vec2 vMix;
  #endif
  #ifdef KINDS
    // Ground textures blended across a biome change: [snow, sand] weights (the rest is uMap).
    uniform sampler2D uMap4;
    uniform sampler2D uMap5;
    varying vec2 vKind;
  #endif
  #ifdef ATLAS
    varying float vCell;
  #endif
  #ifdef YARD
    varying float vEdge;
  #endif
  #ifdef GROUND
    varying vec2 vFloor;
    #ifndef FILM
      uniform highp sampler2DArray uFloors;
    #endif
    uniform vec2 uGroundState; // wet by rain, covered by snow (0 to 1)
  #endif
  #ifdef GRIME
    uniform sampler2D uGrime;
    varying vec2 vGrime;
  #endif
  #ifdef MUD
    uniform float uMud;
    uniform vec4 uMudY; // the plane under the car: its up and height
    uniform vec3 uMudCol;
    varying vec3 vMudAt;
  #endif
  varying vec3 vColor;
  varying vec3 vNormal;
  varying vec3 vWorld;
  varying vec3 vUvw;
  #ifdef SELF
    uniform float uSelf;
    // How far it dims behind the HUD, and the picture's size in pixels.
    uniform float uSelfTop;
    uniform vec2 uSnapRes;
  #endif
  #ifdef STREET
    uniform vec3 uStreet;
  #endif
  #ifdef CITY
    // Windows of the megacities (cityArt.ts): uMap2 holds [light behind it, glass] per texel,
    // and every repeat of a tile is one window with a light of its own.
    uniform vec2 uCityNight; // how lit it is, share of the windows with a light on
    float chash(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
  #endif
  #ifdef SITE
    // Factory tiles (siteArt.ts): uMap2 holds [light behind it, glass, keeps its own colour] per texel;
    // every repeat of a window tile is one window with a light of its own.
    uniform vec2 uSiteNight; // how lit it is, share of the windows with a light on
    varying vec3 vLight;
    float shash(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
  #endif
  #if defined(ROAD_EDGE) || defined(TERRAIN) || defined(MUD) || defined(YARD) || defined(GROUND)
    ${roadRim}
  #endif
  ${carHead}
  void main() {
    vec3 base = vColor;
    #ifdef CARQ
      float carDull = 0.0;
    #endif
    vec2 uv = vUvw.xy / vUvw.z;
    #ifdef ROAD_EDGE
      // The road doesn't stop on a line: its loose edge is eaten away in
      // bays and scattered stones, letting the verge underneath show through.
      // u runs 0..1 across the ribbon, its outer metre or so being the edge.
      float rim = 0.0;
      {
        rim = roadRim(vWorld.xz, min(uv.x, 1.0 - uv.x));
        if (rim < 0.0) discard;
      }
    #endif
    #ifdef YARD
      // Paving ends in broken slabs and crumbs, and has holes where the ground shows.
      {
        vec2 q = vWorld.xz;
        float n = rnoise(q * 0.37) * 0.5 + rnoise(q * 1.6) * 0.3 + rhash(floor(q * 9.0)) * 0.2;
        if (vEdge > 0.02 && n < vEdge) discard;
        base *= 1.0 - 0.3 * smoothstep(0.14, 0.0, n - vEdge) * step(0.02, vEdge);
      }
    #endif
    float refl = 0.0;
    #ifdef CITY
      vec3 cityGlow = vec3(0.0);
      float cityGlass = 0.0;
    #endif
    #ifdef SITE
      vec3 siteGlow = vec3(0.0);
      float siteGlass = 0.0;
    #endif
    float alpha = uOpacity;
    #ifdef GROUND
      float wetness = 0.0;
      #ifdef FILM
        ${film}
      #else
        ${floors}
      #endif
    #endif
    #ifdef RETRO
      // Whole painted faces: gentler than a reflector, so the paint still reads.
      refl = 0.3;
    #endif
    #ifdef ATLAS
      // A seamless tile from the surface atlas: uv is in repeats, the cell
      // picks the tile. Gradients come from the unwrapped uv so mip selection
      // doesn't jump at the tile seams.
      {
        float cell = floor(vCell + 0.5);
        if (cell > 15.5) {
          refl = 1.0;
          cell -= 16.0;
        }
        vec2 cxy = vec2(mod(cell, ATLAS_N), floor(cell / ATLAS_N));
        vec2 auv = (cxy + ATLAS_INSET + fract(uv) * ATLAS_SPAN) / ATLAS_N;
        float k = ATLAS_SPAN / ATLAS_N;
        vec3 at = textureGrad(uMap, auv, dFdx(uv) * k, dFdy(uv) * k).rgb;
        base *= at * uTexGain;
        #ifdef CITY
          vec2 gm = textureGrad(uMap2, auv, dFdx(uv) * k, dFdy(uv) * k).rg;
          vec2 win = floor(uv);
          float h1 = chash(win + cell * 3.7);
          float h2 = chash(win.yx + cell * 1.3 + 5.1);
          // Offices (cells 10 to 14) light up in groups along a floor, homes window by window.
          float office = step(9.5, cell) * step(cell, 14.5);
          float on = mix(h1, chash(vec2(floor(win.x / 5.0), win.y) + 2.7) * 0.75 + h1 * 0.25, office);
          // Too small to tell apart, they blend into an even glow instead of flickering.
          float blur = smoothstep(0.3, 1.0, max(fwidth(uv.x), fwidth(uv.y)));
          float lit = mix(step(on, uCityNight.y), uCityNight.y, blur);
          vec3 lamp = office > 0.5 ? mix(vec3(0.86, 0.95, 1.0), vec3(1.0, 0.93, 0.76), h2) : h2 < 0.62 ? vec3(1.0, 0.78, 0.46) : h2 < 0.86 ? vec3(0.8, 0.98, 0.92) : vec3(1.0, 0.6, 0.42);
          cityGlow = lamp * (gm.r * lit * uCityNight.x * (0.55 + 0.6 * h1));
          cityGlass = gm.g;
          base *= 1.0 + gm.r * (h2 - 0.45) * 0.9 * (1.0 - blur);
        #endif
        #ifdef SITE
          vec3 sm = textureGrad(uMap2, auv, dFdx(uv) * k, dFdy(uv) * k).rgb;
          base = mix(base, at, sm.b);
          siteGlass = sm.g;
          if (sm.r > 0.01) {
            vec2 win = floor(uv);
            float h1 = shash(win + cell * 3.7);
            float h2 = shash(win.yx + cell * 1.3 + 5.1);
            // Too small to tell apart, they blend into an even glow instead of flickering.
            float blur = smoothstep(0.3, 1.0, max(fwidth(uv.x), fwidth(uv.y)));
            float lit = mix(step(h1, uSiteNight.y), uSiteNight.y, blur);
            siteGlow = (h2 < 0.75 ? vec3(1.0, 0.76, 0.42) : vec3(0.84, 0.96, 0.98)) * (sm.r * lit * uSiteNight.x * (0.55 + 0.5 * h1));
          }
        #endif
      }
    #endif
    #ifdef MAP
      vec4 t = texture2D(uMap, uv);
      #ifdef KINDS
        // Terrain samples one texel here as an overall tint: blend it too.
        t.rgb = mix(mix(t.rgb, texture2D(uMap4, uv).rgb, vKind.x), texture2D(uMap5, uv).rgb, vKind.y);
      #endif
      #ifdef ALPHATEST
        if (t.a < 0.3) discard;
      #endif
      base *= t.rgb * uTexGain;
    #endif
    #ifdef GRIME
      // Dirt over the paint (its own atlas); scuffs in the vertex colour stay.
      vec4 grime = texture2D(uGrime, vGrime);
      base = mix(base, vColor * grime.rgb, grime.a);
    #endif
    #ifdef MUD
      // Mud thrown up from the wheels: up the sides from the bottom, the
      // higher the more there is, in blotches fixed to the body.
      #if !defined(CARQ) || CARK != 1
      if (uMud > 0.002) {
        float blot = rnoise(vMudAt.xz * 7.0 + vMudAt.y * 4.0) * 0.6 + rnoise(vMudAt.zy * 19.0 + 3.1) * 0.4;
        float reach = 0.22 + 0.9 * uMud;
        float k = (1.0 - smoothstep(reach * 0.3, reach, dot(vWorld, uMudY.xyz) - uMudY.w + (blot - 0.5) * 0.45)) * smoothstep(0.0, 0.3, uMud);
        base = mix(base, uMudCol * (0.7 + 0.45 * blot), k * 0.92);
        #ifdef CARQ
          carDull = k;
        #endif
      }
      #endif
    #endif
${carCoat}    #ifdef ROAD_EDGE
      // Loose, shadowed stones along the broken edge.
      base *= 1.0 - rim * 0.18;
    #endif
    #ifdef TERRAIN
      vec2 p = vWorld.xz;
      vec3 g = texture2D(uMap, p * 0.16).rgb;
      // Break up tiling with a much larger sample of the same texture.
      g *= 0.7 + 0.6 * texture2D(uMap, p * 0.011).g;
      #ifdef KINDS
        if (vKind.x > 0.004) g = mix(g, texture2D(uMap4, p * 0.16).rgb * (0.7 + 0.6 * texture2D(uMap4, p * 0.011).g), vKind.x);
        if (vKind.y > 0.004) g = mix(g, texture2D(uMap5, p * 0.16).rgb * (0.7 + 0.6 * texture2D(uMap5, p * 0.011).g), vKind.y);
      #endif
      vec3 d = texture2D(uMap2, p * 0.2).rgb;
      d *= 0.75 + 0.5 * texture2D(uMap, p * 0.017 + 0.5).g;
      // Rock: the side projection plus a second, rotated one so slabs don't
      // line up in stripes along the slope.
      vec3 r = texture2D(uMap3, vec2(p.x + p.y, vWorld.y * 1.6) * 0.09).rgb;
      r *= 0.7 + 0.55 * texture2D(uMap3, vec2(p.x - p.y, vWorld.y) * 0.031 + 0.3).g;
      // Slabs and outcrops on gentler ground take the rock seen from above:
      // the side projection would smear into stripes there.
      vec3 rTop = texture2D(uMap3, p * 0.075 + 0.37).rgb * (0.75 + 0.5 * texture2D(uMap3, p * 0.019).g);
      r = mix(r, rTop, smoothstep(0.72, 0.93, normalize(vNormal).y));
      // Patchy transitions: grass grows into the dirt in tufts and the dirt
      // spreads into the grass in tongues, instead of a smooth gradient.
      float pn = rnoise(p * 0.45) * 0.55 + rnoise(p * 1.7) * 0.3 + rnoise(p * 6.0) * 0.15;
      float dm = smoothstep(0.0, 1.0, clamp((vMix.y - 0.5) * 1.6 + 0.5 + (pn - 0.5) * 0.9 * (1.0 - abs(vMix.y - 0.5)), 0.0, 1.0));
      // Rock ends in a ragged, fairly crisp edge, not a smear: grass and soil
      // creep over it in tongues and pockets.
      float rn = rnoise(p * 0.6 + 7.3) * 0.6 + rnoise(p * 2.3) * 0.4;
      float rm = smoothstep(0.0, 1.0, clamp((vMix.x - 0.5) * 2.4 + 0.5 + (rn - 0.5) * 1.1 * (1.0 - abs(vMix.x - 0.5)), 0.0, 1.0));
      rm *= step(0.02, vMix.x);
      vec3 tex = mix(mix(g, d, dm), r, rm);
      // Close-up grit: a fine sample of the verge dirt, gone in the distance
      // with the mipmaps (it averages to 1).
      tex *= mix(1.0, 0.86 + 0.25 * texture2D(uMap2, p * 0.93 + 0.21).g, 1.0 - rm);
      base *= tex * uTexGain;
    #endif

    vec3 N = normalize(vNormal);
    #if defined(DOUBLE_SIDED) && !defined(FOLIAGE)
      if (!gl_FrontFacing) N = -N;
    #endif
    vec3 V = normalize(vWorld - cameraPosition);
    float dist = length(vWorld - cameraPosition);

    #ifdef WATER
      vec2 q = vWorld.xz;
      vec2 wv = vec2(
        sin(q.x * 0.35 + uTime * 1.1) + sin(q.y * 0.53 - uTime * 0.9) * 0.6 + sin((q.x + q.y) * 1.7 + uTime * 2.3) * 0.25,
        cos(q.y * 0.41 + uTime * 1.3) + cos(q.x * 0.47 + uTime * 0.7) * 0.6 + cos((q.x - q.y) * 1.9 - uTime * 2.1) * 0.25);
      N = normalize(vec3(wv.x * 0.04 * uGloss, 1.0, wv.y * 0.04 * uGloss));
      vec3 R = reflect(V, N);
      R.y = abs(R.y);
      float fres = 0.04 + 0.96 * pow(1.0 - max(dot(-V, N), 0.0), 5.0);
      vec3 c = mix(base, skyColor(R), clamp(fres * 1.2 + 0.15, 0.0, 1.0));
      c += uSunColor * pow(max(dot(R, uSunDir), 0.0), 250.0) * 1.5;
    #else
      #ifdef FOLIAGE
        float diff = clamp(dot(N, uSunDir) * 0.6 + 0.45, 0.0, 1.0);
      #else
        float diff = max(dot(N, uSunDir), 0.0);
      #endif
      vec3 hemi = mix(uGroundAmb, uAmbient, N.y * 0.5 + 0.5);
      #ifdef UNLIT
        vec3 c = base;
      #else
        vec3 light = hemi + uSunColor * diff;
        #ifdef CARQ
          float carIn = carShaft();
          light = hemi * uCarOpen.y + uSunColor * (diff * uCarOpen.x) + carBox(N);
          if (carIn > 0.0) {
            // (Indoors it falls no flatter than this, siteBeams.ts sunFor; the bright floor round the car lights the rest of it.)
            vec3 L = normalize(vec3(uSunDir.x, max(uSunDir.y, 0.36), uSunDir.z));
            light += uSunColor * carIn * (0.32 + 1.5 * max(dot(N, L), 0.0));
          }
        #endif
        #ifdef SITE
          if (vLight.x > -0.5) light = vLight;
        #endif
        if (refl > 0.0 && uHead > 0.0) {
          // Reflectors send the light straight back: bright from far off,
          // anywhere in a narrow cone ahead.
          float dh = length(uHeadPos - vWorld);
          float ahead = dot(vWorld - uHeadPos, uHeadDir);
          if (ahead > 0.0) light += vec3(2.6 * refl) * (uHead * max(uHeadLamps.x, uHeadLamps.y) * smoothstep(0.86, 0.975, ahead / dh) / (1.0 + dh * dh * 0.00012));
        }
        #ifdef SITE
          // Indoors the headlights help where it is dark; what the hall's own light shows already they hardly change.
          vec3 beam = carLight(vWorld, N);
          if (vLight.x > -0.5) beam *= mix(0.72, 0.16, smoothstep(0.14, 0.6, max(vLight.r, vLight.g)));
          light += beam;
        #else
          light += carLight(vWorld, N);
        #endif
        vec3 c = base * light;
        #ifdef SITE
          // Pale concrete and white walls get bright, never so bright that they glare (the picture's glow begins at 0.86).
          float peak = max(c.r, max(c.g, c.b));
          if (peak > 0.55) c *= (0.55 + 0.26 * (1.0 - exp((0.55 - peak) / 0.4))) / peak;
        #endif
        #ifdef LIFT
          // A cool self-light that grows as the sun goes: none at noon (sun luminance 0.85), full at night.
          c += base * uLift * (1.0 - smoothstep(0.3, 0.75, dot(uSunColor, vec3(0.33)))) * vec3(0.55, 0.62, 0.8);
        #endif
        #ifdef STREET
          // Light thrown back by a street full of signs: strongest at its foot, gone some storeys up, its colour
          // drifting from amber to pink to blue along the way.
          float s1 = sin(vWorld.x * 0.061 + sin(vWorld.z * 0.043) * 1.7);
          float s2 = sin(vWorld.z * 0.071 + vWorld.x * 0.029);
          vec3 tint = mix(vec3(1.0, 0.64, 0.36), vec3(1.0, 0.38, 0.62), smoothstep(0.1, 0.9, s1));
          tint = mix(tint, vec3(0.36, 0.72, 1.0), smoothstep(0.3, 1.0, s2) * 0.7);
          c += base * tint * (uStreet.x * exp(-max(vWorld.y - uStreet.y, 0.0) / uStreet.z));
        #endif
      #endif
${carShine}
      #ifdef REFLECT
        vec3 R = reflect(V, N);
        float fres = 0.06 + 0.94 * pow(1.0 - max(dot(-V, N), 0.0), 4.0);
        #ifdef GRIME
          // Mud and dust are matt.
          float shine = 1.0 - grime.a * 0.85;
        #else
          float shine = 1.0;
        #endif
        c = mix(c, skyColor(R) * 0.95, fres * uReflect * shine);
        c += uSunColor * pow(max(dot(R, uSunDir), 0.0), uGloss) * uSpec * shine;
      #endif
    #endif

    #ifdef CITY
      if (cityGlass > 0.01) {
        vec3 Rg = reflect(V, N);
        c = mix(c, skyColor(Rg) * 0.95, cityGlass * (0.2 + 0.8 * pow(1.0 - max(dot(-V, N), 0.0), 3.0)));
      }
      c += cityGlow;
    #endif
    #ifdef SITE
      if (vLight.x > -0.5) {
        // Seen from inside, glass shows the sky behind it, dimmed by its dirt.
        c = mix(c, skyColor(normalize(vec3(V.x, max(V.y, 0.02), V.z))) * (0.5 + base.g * 1.3), min(1.0, siteGlass * 1.7));
      } else {
        if (siteGlass > 0.01) c = mix(c, skyColor(reflect(V, N)) * 0.95, siteGlass * (0.2 + 0.8 * pow(1.0 - max(dot(-V, N), 0.0), 3.0)));
        c += siteGlow;
      }
    #endif
    #ifdef GROUND
      if (wetness > 0.004) {
        // Water and wet ground mirror what is above: the sky, or indoors the light of the hall.
        vec3 Rw = reflect(V, normalize(N + vec3(sin(vWorld.x * 9.0 + uTime * 0.7), 0.0, cos(vWorld.z * 8.0 - uTime * 0.6)) * 0.012));
        Rw.y = abs(Rw.y);
        float f0 = 0.05 + 0.75 * pow(1.0 - max(dot(-V, N), 0.0), 3.0);
        vec3 above = vLight.x > -0.5 ? vLight * vec3(0.62, 0.66, 0.7) : skyColor(Rw);
        c = mix(c, above, min(0.85, f0 * wetness));
      }
    #endif
    #ifdef SELF
      c = mix(c, base, uSelf);
      vec2 onScreen = gl_FragCoord.xy / uSnapRes;
      c *= 1.0 - uSelfTop * smoothstep(0.8, 0.89, onScreen.y) * smoothstep(0.34, 0.42, onScreen.x);
    #endif

    #ifndef NOFOG
      c = mix(c, fogColorFor(V), fogAmount(dist, vWorld.y));
      c = cloudOver(c, vWorld, dist);
    #endif
    #if defined(CARQ) && CARK == 1
      alpha = mix(alpha, 1.0, F);
    #endif
    gl_FragColor = vec4(c, alpha);
  }
`;

export interface RetroOptions {
  map?: THREE.Texture | null;
  unlit?: boolean;
  uvScale?: number;
  worldUv?: boolean;
  opacity?: number;
  side?: THREE.Side;
  fog?: boolean;
  texGain?: number;
  /** Sky reflection strength (glossy paint, glass). */
  reflect?: number;
  /** Sun highlight strength and tightness. */
  spec?: number;
  gloss?: number;
  /** Self-light at dusk and night (0 by day): lifts a dark shape off the dark. */
  lift?: number;
  alphaTest?: boolean;
  /** Wrap lighting for leaves and grass cards (normals point away from the trunk). */
  foliage?: boolean;
  /** Sway amount; the geometry's local y is the height above the root. */
  wind?: number;
  /** Barricade tape: shivers a few centimetres on the spot. */
  flutter?: boolean;
  /** Terrain blend: uMap ground, map2 verge dirt, map3 rock, mix weights in `aMix`. */
  terrain?: { map2: THREE.Texture; map3: THREE.Texture };
  /** With `terrain`: snow and sand ground blended over uMap by the `aKind` weights. */
  kinds?: { snow: THREE.Texture; sand: THREE.Texture };
  water?: boolean;
  /** Road ribbon (u 0..1 across): break up its outer edge. */
  roadEdge?: boolean;
  /** Paving of an industrial yard: laid by world position, broken away where `aEdge` (0 whole .. 1 gone) says. */
  yard?: boolean;
  /** Floors of generated works (siteGround.ts), with `site` for their light indoors: the texture array of floor kinds, or
   *  null for the films lying on them. `state`: how wet by rain and how snowed over it is outdoors. */
  ground?: { floors: THREE.DataArrayTexture | null; state: { value: THREE.Vector2 } };
  /** Reflective all over (sign faces): headlights pick it out far off. With an
   *  atlas, single faces are marked instead, by 16 added to their `aCell`. */
  retro?: boolean;
  /** Surface atlas (see atlas.ts): geometry carries `aCell` and UVs in repeats. */
  atlas?: THREE.Texture;
  /** With `atlas`: the megacity's facade tiles; this holds their lit windows and glass (cityArt.ts). Look: `cityNight`. */
  city?: THREE.Texture;
  /** Factory buildings (siteKit.ts): geometry carries `aLight`; with `atlas` or `map`, `glow` is the tiles' light map
   *  (siteArt.ts) and `night` how brightly windows are lit and what share of them. */
  site?: { glow: THREE.Texture | null; night: { value: THREE.Vector2 } };
  /** Gives off its own colour, 0..1 of it (signs and shop windows at night), lit like anything else for the rest. */
  self?: { value: number };
  /** With `self`: how much of its light it loses at the top of the picture from the middle to the right,
   *  behind the map and the stage's name (0: none). */
  selfTop?: number;
  /** Stands in a street full of lit signs: `streetGlow`. */
  street?: boolean;
  /** Tree cards from one shared texture: instances carry `aCard` and `aDim` (sway is wind × aDim.z). */
  cards?: boolean;
  /** Dirt laid over the colour (the trail bug): geometry carries `aGrime`, the
   *  texture's alpha is how much dirt. */
  grime?: THREE.Texture;
  /** Part of the player's car: takes mud (`mudUniforms`), water, dust and the lights it passes (carSkin.ts). `reflect` is then
   *  how strongly it mirrors against satin paint (1), `spec` and `gloss` the sun on it when dry. */
  car?: CarPart;
}

/** How muddy the player's car is (shared by its materials): 0..1, the height
 *  of the ground under it, and the colour of the mud. */
export const mudUniforms = {
  uMud: { value: 0 },
  uMudY: { value: new THREE.Vector4(0, 1, 0, -1e4) },
  uMudCol: { value: new THREE.Color(0x4a3a2a) },
};

/** Megacity windows: how brightly they are lit (0 by day), and what share has a light on. */
export const cityNight = { value: new THREE.Vector2(0, 0.4) };

/** Light a street full of signs throws back: strength, street level, metres it takes to fade upward. */
export const streetGlow = { value: new THREE.Vector3(0, 0, 10) };

export function retroMaterial(opts: RetroOptions = {}): THREE.ShaderMaterial {
  const defines: Record<string, string> = {};
  if (opts.map) defines.MAP = '';
  if (opts.unlit) defines.UNLIT = '';
  if (opts.worldUv) defines.WORLD_UV = '';
  if (opts.fog === false) defines.NOFOG = '';
  if ((opts.reflect || opts.spec) && !opts.car) defines.REFLECT = '';
  if (opts.lift) defines.LIFT = '';
  if (opts.alphaTest) defines.ALPHATEST = '';
  if (opts.foliage) defines.FOLIAGE = '';
  if (opts.wind) defines.WIND = '';
  if (opts.flutter) defines.FLUTTER = '';
  if (opts.terrain) defines.TERRAIN = '';
  if (opts.terrain && opts.kinds) defines.KINDS = '';
  if (opts.water) defines.WATER = '';
  if (opts.roadEdge) defines.ROAD_EDGE = '';
  if (opts.cards) defines.CARDS = '';
  if (opts.grime) defines.GRIME = '';
  if (opts.car) {
    defines.MUD = '';
    carDefines(defines, opts.car);
  }
  if (opts.retro) defines.RETRO = '';
  if (opts.atlas) {
    defines.ATLAS = '';
    defines.ATLAS_N = ATLAS_CELLS.toFixed(1);
    defines.ATLAS_INSET = ATLAS_INSET.toFixed(6);
    defines.ATLAS_SPAN = ATLAS_SPAN.toFixed(6);
  }
  if (opts.city) defines.CITY = '';
  if (opts.site) defines.SITE = '';
  if (opts.yard) defines.YARD = '';
  if (opts.ground) defines.GROUND = '';
  if (opts.ground && !opts.ground.floors) defines.FILM = '';
  if (opts.self) defines.SELF = '';
  if (opts.street) defines.STREET = '';
  if (opts.side === THREE.DoubleSide) defines.DOUBLE_SIDED = '';
  const opacity = opts.opacity ?? 1;
  const m = new THREE.ShaderMaterial({
    uniforms: {
      ...retroUniforms,
      uMap: { value: opts.atlas ?? (opts.terrain ? opts.map : (opts.map ?? null)) },
      uMap2: { value: opts.terrain?.map2 ?? opts.city ?? opts.site?.glow ?? null },
      uMap3: { value: opts.terrain?.map3 ?? null },
      uMap4: { value: opts.kinds?.snow ?? null },
      uMap5: { value: opts.kinds?.sand ?? null },
      uUvScale: { value: opts.uvScale ?? 1 },
      uOpacity: { value: opacity },
      uTexGain: { value: opts.texGain ?? 1.6 },
      uReflect: { value: opts.reflect ?? (opts.car ? 1 : 0) },
      uSpec: { value: opts.spec ?? 0 },
      uGloss: { value: opts.gloss ?? 60 },
      uLift: { value: opts.lift ?? 0 },
      uWind: { value: opts.wind ?? 0 },
      ...(opts.grime ? { uGrime: { value: opts.grime } } : {}),
      ...(opts.car ? { ...mudUniforms, ...carUniforms } : {}),
      ...(opts.city ? { uCityNight: cityNight } : {}),
      ...(opts.site ? { uSiteNight: opts.site.night } : {}),
      ...(opts.ground ? { uFloors: { value: opts.ground.floors }, uGroundState: opts.ground.state } : {}),
      ...(opts.self ? { uSelf: opts.self, uSelfTop: { value: opts.selfTop ?? 0 } } : {}),
      ...(opts.street ? { uStreet: streetGlow } : {}),
    },
    defines,
    vertexShader: retroCommon + vertex,
    fragmentShader: retroCommon + carLights + fragment,
    transparent: opacity < 1,
    depthWrite: opacity >= 1,
    side: opts.side ?? THREE.FrontSide,
  });
  if (opts.car) carMaterial(m);
  return m;
}

/** Sky dome: gradient, sun disc and glow, and drifting procedural clouds. */
export function skyMaterial(cloudiness: number, cloudColor: number): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      ...retroUniforms,
      uCloud: { value: cloudiness },
      uCloudColor: { value: new THREE.Color(cloudColor) },
    },
    vertexShader: /* glsl */ `
      varying vec3 vDir;
      void main() {
        vDir = position;
        vec4 p = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        gl_Position = p.xyww;
      }`,
    fragmentShader:
      retroCommon +
      /* glsl */ `
      uniform float uTime;
      uniform float uCloud;
      uniform vec3 uCloudColor;
      uniform float uNight;
      varying vec3 vDir;
      float h21(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      float vn(vec2 p) {
        vec2 i = floor(p), f = fract(p);
        f = f * f * (3.0 - 2.0 * f);
        return mix(mix(h21(i), h21(i + vec2(1, 0)), f.x), mix(h21(i + vec2(0, 1)), h21(i + vec2(1, 1)), f.x), f.y);
      }
      float fbm(vec2 p) {
        float s = 0.0, a = 0.5;
        for (int i = 0; i < 5; i++) { s += vn(p) * a; p = p * 2.03 + 7.1; a *= 0.5; }
        return s;
      }
      void main() {
        vec3 d = normalize(vDir);
        vec3 c = skyColor(d);
        if (uNight > 0.0 && d.y > 0.0) {
          vec2 sp = floor(d.xz / (d.y + 0.3) * 180.0);
          float st = step(0.9965, h21(sp)) * (0.5 + 0.5 * h21(sp + 3.1));
          c += vec3(st) * uNight * smoothstep(0.02, 0.25, d.y);
        }
        if (d.y > 0.0) {
          vec2 p = d.xz / (d.y + 0.12) * 1.6 + vec2(uTime * 0.006, uTime * 0.002);
          float n = fbm(p);
          float cov = smoothstep(1.0 - uCloud, 1.0 - uCloud + 0.28, n);
          float lit = 0.75 + 0.35 * smoothstep(0.3, 0.9, fbm(p + uSunDir.xz * 0.15) - n + 0.5);
          float low = 1.0 - smoothstep(0.05, 0.42, uSunDir.y);
          float sd = max(dot(d, uSunDir), 0.0);
          // Clouds near a low sun get bright, warm rims.
          vec3 cc = uCloudColor * lit + uSunColor * (pow(sd, 12.0) * (0.4 + low * 0.6) + pow(sd, 3.0) * low * (1.0 - cov) * 0.5);
          c = mix(c, cc, cov * smoothstep(0.0, 0.18, d.y) * 0.92);
        }
        // Haze band at the horizon.
        c = mix(c, uFogColor, (1.0 - smoothstep(-0.02, 0.14, d.y)) * 0.85);
        if (uCloudOn > 0.0) {
          float cy = cameraPosition.y;
          float up = smoothstep(uCloudBase - 8.0, uCloudBase + 8.0, cy);
          float over = smoothstep(uCloudTop - 8.0, uCloudTop + 8.0, cy);
          // Under it, a low grey ceiling; in it, nothing but cloud; over it, the
          // cloud sea fills everything below the horizon.
          c = mix(c, uCloudShade * (0.92 + 0.08 * d.y), (1.0 - up) * smoothstep(-0.04, 0.2, d.y) * uCloudOn);
          c = mix(c, uCloudShade, up * (1.0 - over) * uCloudOn);
          c = mix(c, uCloudLit * (0.94 - 0.1 * smoothstep(-0.3, 0.0, d.y)), over * (1.0 - smoothstep(-0.1, 0.01, d.y)) * uCloudOn);
        }
        gl_FragColor = vec4(c, 1.0);
      }`,
    side: THREE.BackSide,
    depthWrite: false,
  });
}

/**
 * The top of the sea of cloud, seen from above: a wide disc kept under the
 * camera at the cloud's top, billowing, lit by the sun and fading into the
 * haze far off. Hidden (by the caller) once the camera is down in the cloud.
 */
export function cloudSeaMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: { ...retroUniforms },
    vertexShader: /* glsl */ `
      uniform float uTime;
      varying vec3 vWorld;
      float h21(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      float vn(vec2 p) {
        vec2 i = floor(p), f = fract(p);
        f = f * f * (3.0 - 2.0 * f);
        return mix(mix(h21(i), h21(i + vec2(1, 0)), f.x), mix(h21(i + vec2(0, 1)), h21(i + vec2(1, 1)), f.x), f.y);
      }
      void main() {
        vec4 w = modelMatrix * vec4(position, 1.0);
        vec2 q = w.xz / 140.0 + vec2(uTime * 0.004, uTime * 0.0015);
        // Billows rise a few metres; the far edge sinks a little so it meets the horizon.
        w.y += (vn(q) * 0.7 + vn(q * 2.7) * 0.3) * 9.0 - 3.0;
        vWorld = w.xyz;
        gl_Position = projectionMatrix * viewMatrix * w;
      }`,
    fragmentShader:
      retroCommon +
      /* glsl */ `
      uniform float uTime;
      varying vec3 vWorld;
      float h21(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      float vn(vec2 p) {
        vec2 i = floor(p), f = fract(p);
        f = f * f * (3.0 - 2.0 * f);
        return mix(mix(h21(i), h21(i + vec2(1, 0)), f.x), mix(h21(i + vec2(0, 1)), h21(i + vec2(1, 1)), f.x), f.y);
      }
      float fbm(vec2 p) {
        float s = 0.0, a = 0.5;
        for (int i = 0; i < 4; i++) { s += vn(p) * a; p = p * 2.07 + 5.3; a *= 0.5; }
        return s;
      }
      void main() {
        vec2 q = vWorld.xz / 90.0 + vec2(uTime * 0.006, uTime * 0.002);
        float n = fbm(q);
        // Lit on the sun's side of each billow, shaded in the hollows.
        float lit = 0.78 + 0.32 * smoothstep(0.25, 0.85, n - fbm(q - uSunDir.xz * 0.25) + 0.5);
        vec3 c = uCloudLit * lit * (0.9 + 0.12 * n);
        vec3 V = vWorld - cameraPosition;
        float dist = length(V);
        float low = 1.0 - smoothstep(0.05, 0.42, uSunDir.y);
        float sd = max(dot(normalize(V), uSunDir), 0.0);
        c += uSunColor * (pow(sd, 10.0) * 0.25 * (0.5 + low));
        c = mix(c, fogColorFor(V / max(dist, 0.01)), fogAmount(dist, vWorld.y) * 0.85);
        // Near the camera, and while it is barely over the cloud, the cloud is
        // left to the haze in every other surface (cloudOver): no hard plane.
        float a = smoothstep(uCloudTop + 6.0, uCloudTop + 40.0, cameraPosition.y) * smoothstep(40.0, 160.0, length(V.xz));
        gl_FragColor = vec4(c, a * uCloudOn);
      }`,
    transparent: true,
    depthWrite: false,
  });
}

/**
 * A colour multiplier of unchanged brightness: the light's own hue (weighted
 * by `own`) plus a lean towards `toward` (weighted by `warmth`).
 */
function tint(out: THREE.Vector3, light: number, toward: [number, number, number], own: number, warmth = 1): void {
  const r = ((light >> 16) & 255) / 255;
  const g = ((light >> 8) & 255) / 255;
  const b = (light & 255) / 255;
  const l = Math.max(0.05, 0.299 * r + 0.587 * g + 0.114 * b);
  const mul = (c: number, t: number) => Math.min(1.18, Math.max(0.84, 1 + (c / l - 1) * own + (t - 1) * warmth * 0.65));
  out.set(mul(r, toward[0]), mul(g, toward[1]), mul(b, toward[2]));
}

/** Low-resolution render target with a glow + dither upscale pass. */
export class RetroPipeline {
  target: THREE.WebGLRenderTarget;
  private scene = new THREE.Scene();
  private camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private material: THREE.ShaderMaterial;
  verticalRes = 320;
  dither = true;
  colorDepth = 64; // levels per channel
  glow = 0.3;
  /** Strength of the colour grade (0 = off). */
  grade = 1;
  /** Leaves out scenery behind other things; null: switched off. */
  hidden: HiddenScenery | null = null;

  constructor() {
    this.target = new THREE.WebGLRenderTarget(320, 240, {
      magFilter: THREE.LinearFilter,
      minFilter: THREE.LinearFilter,
      depthBuffer: true,
    });
    this.material = new THREE.ShaderMaterial({
      uniforms: {
        tDiffuse: { value: this.target.texture },
        uRes: { value: new THREE.Vector2(320, 240) },
        uDither: { value: 1 },
        uLevels: { value: 64 },
        uGlow: { value: 0.3 },
        uShadowTint: { value: new THREE.Vector3(1, 1, 1) },
        uHighTint: { value: new THREE.Vector3(1, 1, 1) },
        uGrade: { value: 1 },
      },
      vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`,
      fragmentShader: /* glsl */ `
        uniform sampler2D tDiffuse;
        uniform vec2 uRes;
        uniform float uDither;
        uniform float uLevels;
        uniform float uGlow;
        uniform vec3 uShadowTint;
        uniform vec3 uHighTint;
        uniform float uGrade;
        varying vec2 vUv;
        float bayer(vec2 p) {
          int x = int(mod(p.x, 4.0));
          int y = int(mod(p.y, 4.0));
          int i = x + y * 4;
          float m[16];
          m[0]=0.0; m[1]=8.0; m[2]=2.0; m[3]=10.0;
          m[4]=12.0; m[5]=4.0; m[6]=14.0; m[7]=6.0;
          m[8]=3.0; m[9]=11.0; m[10]=1.0; m[11]=9.0;
          m[12]=15.0; m[13]=7.0; m[14]=13.0; m[15]=5.0;
          for (int k = 0; k < 16; k++) if (k == i) return m[k] / 16.0 - 0.5;
          return 0.0;
        }
        vec3 bright(vec2 uv) {
          vec3 c = texture2D(tDiffuse, uv).rgb;
          return max(c - 0.86, 0.0) * 1.6;
        }
        void main() {
          vec2 px = floor(vUv * uRes);
          vec2 uv = (px + 0.5) / uRes;
          vec3 c = texture2D(tDiffuse, uv).rgb;
          if (uGlow > 0.0) {
            // Cheap glow: bright areas bleed into neighbours (sun, snow, lamps).
            // (Samples side by side and weaker outward: with gaps between them anything small shows as copies.)
            vec2 o = 1.0 / uRes;
            vec3 g = (bright(uv + vec2(o.x, 0.0)) + bright(uv - vec2(o.x, 0.0)) + bright(uv + vec2(0.0, o.y)) + bright(uv - vec2(0.0, o.y))) * 0.6 +
                     (bright(uv + o) + bright(uv - o) + bright(uv + vec2(o.x, -o.y)) + bright(uv + vec2(-o.x, o.y))) * 0.45 +
                     (bright(uv + vec2(o.x * 2.0, 0.0)) + bright(uv - vec2(o.x * 2.0, 0.0)) + bright(uv + vec2(0.0, o.y * 2.0)) + bright(uv - vec2(0.0, o.y * 2.0))) * 0.3 +
                     (bright(uv + o * vec2(3.0, 1.0)) + bright(uv + o * vec2(-1.0, 3.0)) + bright(uv + o * vec2(-3.0, -1.0)) + bright(uv + o * vec2(1.0, -3.0))) * 0.25;
            c += g * uGlow;
          }
          // Split toning: shadows take the colour of the sky light, bright
          // areas the colour of the sun.
          float lum = dot(c, vec3(0.299, 0.587, 0.114));
          c *= mix(vec3(1.0), mix(uShadowTint, uHighTint, smoothstep(0.08, 0.62, lum)), uGrade);
          // Gentle console-style grade: a little contrast and a soft vignette.
          c = mix(vec3(dot(c, vec3(0.299, 0.587, 0.114))), c, 1.08);
          c = (c - 0.5) * 1.05 + 0.5;
          vec2 vq = vUv - 0.5;
          c *= 1.0 - dot(vq, vq) * 0.35;
          if (uDither > 0.5) c += bayer(px) / uLevels;
          c = floor(c * uLevels + 0.5) / uLevels;
          gl_FragColor = vec4(c, 1.0);
        }
      `,
      depthTest: false,
      depthWrite: false,
    });
    const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.material);
    quad.frustumCulled = false;
    this.scene.add(quad);
  }

  /**
   * Colours the grade from the light of the moment (hex colours). `warmth` is
   * how much golden sunlight there is: 1 on a clear day, 0 at night.
   */
  setLight(sun: number, ambient: number, warmth: number): void {
    tint(this.material.uniforms.uShadowTint.value, ambient, [0.86, 0.97, 1.2], 0.3);
    tint(this.material.uniforms.uHighTint.value, sun, [1.09, 1.01, 0.86], 0.15 * warmth, warmth);
  }

  /**
   * `verticalRes` counts along the screen's shorter side, so turning a phone
   * keeps the same pixels: 320p is 690x320 in landscape and 320x690 in
   * portrait (rows alone would leave portrait at 150x320).
   */
  resize(width: number, height: number): void {
    const short = Math.min(width, height);
    const k = Math.min(this.verticalRes, short) / short;
    const w = Math.max(1, Math.round(width * k));
    const h = Math.max(1, Math.round(height * k));
    this.target.setSize(w, h);
    this.material.uniforms.uRes.value.set(w, h);
    retroUniforms.uSnapRes.value.set(w, h);
  }

  /** Switches leaving out hidden scenery on or off (it needs the picture's depth as a texture). */
  setSkipHidden(on: boolean, renderer: THREE.WebGLRenderer): void {
    if (on === !!this.hidden) return;
    this.hidden?.dispose(renderer);
    this.hidden = on ? new HiddenScenery() : null;
    // (Made again on the next frame, with the depth it is now to have.)
    this.target.dispose();
    this.target.depthTexture?.dispose();
    this.target.depthTexture = on ? new THREE.DepthTexture(this.target.width, this.target.height, THREE.UnsignedIntType) : null;
  }

  /** `skip`: may leave out scenery hidden behind other things, if that is switched on. */
  render(renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.Camera, skip = false): void {
    this.material.uniforms.uDither.value = this.dither ? 1 : 0;
    this.material.uniforms.uLevels.value = this.colorDepth;
    this.material.uniforms.uGlow.value = this.glow;
    this.material.uniforms.uGrade.value = this.grade;
    // Count the whole frame: left to itself the counter restarts at the second render below.
    renderer.info.autoReset = false;
    renderer.info.reset();
    renderer.setRenderTarget(this.target);
    renderer.clear();
    if (skip && this.hidden) {
      scene.updateMatrixWorld();
      if (!camera.parent) camera.updateMatrixWorld();
      const auto = scene.matrixWorldAutoUpdate;
      scene.matrixWorldAutoUpdate = false;
      this.hidden.before(renderer, scene, camera);
      renderer.render(scene, camera);
      scene.matrixWorldAutoUpdate = auto;
      this.hidden.after(renderer, this.target, camera);
    } else renderer.render(scene, camera);
    renderer.setRenderTarget(null);
    renderer.render(this.scene, this.camera);
  }
}

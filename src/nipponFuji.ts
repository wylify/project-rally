// Mount Fuji on the horizon (WP4, plan §2.3): a snow-capped volcano at a fixed
// far bearing, drawn with the sky (its depth is the far plane), so it is
// always behind everything and stays the same size however far you drive.
// Its colours come from the live sky uniforms: haze at its foot, the sun's
// colour on its snow, a pink glow at dawn and dusk, dark at night.
//
// It is one upright card: outline, gullies, snow and haze are all worked out
// per pixel, so it has no facets or bands.
//
// The bearing comes from the seed; on an endless road it swings slowly with
// the road's heading, so the mountain turns round the car over the run.

import * as THREE from 'three';
import { retroCommon, retroUniforms } from './retro';

/** The mountain, in metres at its drawing distance: half width at the foot, height of the summit. */
const FOOT = 470;
const HEIGHT = 186;
/** How far from the camera it is drawn (the depth is the far plane, so only the angle matters). */
export const FUJI_DIST = 1000;

/** An upright card facing the camera; the shader cuts the mountain out of it. */
function cardGeometry(): THREE.BufferGeometry {
  const g = new THREE.PlaneGeometry(FOOT * 2, HEIGHT + 30);
  g.translate(0, (HEIGHT + 30) / 2 - 20, 0);
  return g;
}

function fujiMaterial(snowLine: number, seed: number): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: { ...retroUniforms, uFade: { value: 1 }, uSnow: { value: snowLine }, uSeed: { value: seed } },
    vertexShader: /* glsl */ `
      varying vec2 vAt;
      varying vec3 vDir;
      varying vec3 vRight;
      varying vec3 vFront;
      void main() {
        vAt = vec2(position.x / ${FOOT.toFixed(1)}, position.y / ${HEIGHT.toFixed(1)});
        vRight = mat3(modelMatrix) * vec3(1.0, 0.0, 0.0);
        vFront = mat3(modelMatrix) * vec3(0.0, 0.0, 1.0);
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vDir = wp.xyz - cameraPosition;
        vec4 p = projectionMatrix * viewMatrix * wp;
        gl_Position = p.xyww;
      }`,
    fragmentShader:
      retroCommon +
      /* glsl */ `
      uniform float uNight;
      uniform float uFade;
      uniform float uSnow;
      uniform float uSeed;
      varying vec2 vAt;
      varying vec3 vDir;
      varying vec3 vRight;
      varying vec3 vFront;

      float hash(float n) { return fract(sin(n * 127.1 + uSeed * 311.7) * 43758.5453); }
      float noise(float x) {
        float i = floor(x), f = fract(x);
        return mix(hash(i), hash(i + 1.0), f * f * (3.0 - 2.0 * f)) * 2.0 - 1.0;
      }

      // The flank: concave, steep under the summit, running out into a long skirt.
      // u: 0 at the crater's rim, 1 at the foot.
      float rimAt(float side) { return side < 0.0 ? 0.092 : 0.108; }
      float powAt(float side) { return side < 0.0 ? 1.78 : 1.96; }
      float heightAt(float x) {
        float side = sign(x);
        float c = rimAt(side);
        float u = clamp((abs(x) - c) / (1.0 - c), 0.0, 1.0);
        float h = pow(1.0 - u, powAt(side));
        // The flat, broken summit: two shoulders and a notched rim between them.
        float top = 1.0 - smoothstep(c * 0.7, c * 1.5, abs(x));
        h += top * (0.012 * noise(x * 47.0 + 3.0) + 0.02 * smoothstep(0.2, 0.9, x / c) - 0.012);
        // A parasite cone on one flank, and small unevennesses all down both.
        h += 0.022 * exp(-pow((x - 0.34) / 0.05, 2.0)) + 0.007 * noise(x * 23.0) + 0.004 * noise(x * 61.0);
        return h;
      }

      void main() {
        vec3 d = normalize(vDir);
        float x = vAt.x, h = vAt.y;
        float top = heightAt(x);
        float px = max(fwidth(h), 0.004);
        float cover = clamp((top - h) / px + 0.5, 0.0, 1.0);
        if (cover <= 0.0) discard;

        // Where on the round of the mountain this is seen: the angle from the
        // middle of the near face. Ridges and gullies run down from the summit,
        // so they are lines of equal angle (wandering a little on the way).
        float side = sign(x);
        float c = rimAt(side);
        float hc = clamp(h, 0.0, 1.0);
        float radius = c + (1.0 - c) * (1.0 - pow(hc, 1.0 / powAt(side)));
        float phi = asin(clamp(x / radius, -0.999, 0.999));
        float a = phi + 0.05 * noise(h * 11.0 + phi * 2.0) + 0.02 * noise(h * 29.0 + phi * 5.0);
        float broad = noise(a * 4.6 + 1.7);
        float fine = noise(a * 13.0 + 9.2) * 0.65 + noise(a * 29.0 + 4.1) * 0.35;

        // The surface's own facing: round the cone, tipped back by the slope, creased by the gullies.
        float crease = (noise(a * 4.6 + 2.2) - noise(a * 4.6 + 1.2)) * 0.45 + (noise(a * 13.0 + 9.6) - noise(a * 13.0 + 8.8)) * 0.3;
        crease *= smoothstep(0.05, 0.35, h) * (1.0 - smoothstep(0.93, 1.0, h));
        float ang = phi + crease;
        vec3 n = normalize(vec3(sin(ang) * 0.82, 0.57, cos(ang) * 0.82));
        vec3 sun = vec3(dot(uSunDir, normalize(vRight)), uSunDir.y, dot(uSunDir, normalize(vFront)));
        // The sun behind the mountain still rakes one flank, so it keeps its shape.
        sun.z = max(sun.z, 0.15);
        float lit = smoothstep(-0.25, 0.85, dot(n, normalize(sun)));

        // Snow: a cap, reaching down the gullies in long ragged tongues while the ribs stay bare.
        float tongue = pow(max(0.0, fine), 1.3) * 0.2 + max(0.0, broad) * 0.09;
        float rib = max(0.0, -fine) * 0.13;
        float over = h - uSnow + tongue - rib + 0.025 * noise(a * 61.0 + h * 17.0);
        float snow = smoothstep(-0.01, 0.014, over);
        // Far below the cap only thin threads of it lie on.
        float thread = smoothstep(0.55, 0.75, noise(a * 37.0 + 2.5)) * smoothstep(-0.14, -0.03, over);
        snow = max(snow, thread * 0.75);

        // Rock: blue-grey below (wooded), a warmer rust near the top, paler on the ribs.
        vec3 rock = mix(vec3(0.20, 0.27, 0.36), vec3(0.36, 0.32, 0.45), smoothstep(0.15, 0.5, h));
        rock = mix(rock, vec3(0.50, 0.34, 0.37), smoothstep(0.5, 0.88, h) * 0.65);
        rock *= 1.0 + 0.16 * fine * smoothstep(0.2, 0.6, h);
        vec3 col = mix(rock, vec3(0.95, 0.96, 1.0), snow);
        vec3 amb = mix(vec3(0.60, 0.68, 0.88), uSkyHorizon, 0.25);
        col *= amb * 0.68 + mix(vec3(1.0), uSunColor, 0.6) * lit * 0.55;
        // Low sun: the snow catches its colour (alpenglow), the rock goes violet.
        float low = 1.0 - smoothstep(0.05, 0.42, uSunDir.y);
        col = mix(col, uSunColor * vec3(1.2, 0.85, 0.8), low * snow * (0.2 + 0.55 * lit));
        col = mix(col, col * vec3(1.15, 0.78, 1.0), low * (1.0 - snow) * 0.45);

        // Aerial perspective, in the colour of the sky and the air behind it:
        // a light veil over the whole, thickening to nothing but haze at the foot;
        // more of it in thick weather.
        vec3 ahead = normalize(vec3(d.x, max(d.y, 0.02), d.z));
        vec3 sky = skyColor(ahead);
        vec3 haze = mix(uFogColor, sky, 0.6);
        float thick = 1.0 - smoothstep(200.0, 700.0, uFogFar);
        float foot = 1.0 - smoothstep(0.02, 0.62, h);
        float hz = clamp(0.2 + 0.8 * pow(foot, 1.4) + 0.3 * thick - 0.06 * snow, 0.0, 1.0);
        col = mix(col, haze, hz);
        // Night: a dark silhouette against the stars, the snow only just showing.
        col = mix(col, sky * (0.72 + 0.3 * snow) + vec3(0.02, 0.025, 0.05), uNight * 0.78);
        gl_FragColor = vec4(col, uFade * cover * smoothstep(0.0, 0.22, h));
      }`,
    transparent: true,
    depthWrite: false,
  });
}

/** The mountain: a mesh you add to the scene and call `place` on every frame. */
export class Fuji {
  readonly mesh: THREE.Mesh;
  private mat: THREE.ShaderMaterial;
  /** The bearing it stands at in the world, radians (0: +z, clockwise toward +x). */
  bearing: number;
  private fade = 0;

  constructor(bearing: number, snowLine = 0.6) {
    this.bearing = bearing;
    // (Its gullies and snow come out differently for each bearing, so for each seed.)
    this.mat = fujiMaterial(snowLine, (Math.abs(bearing) * 7.31) % 1);
    this.mesh = new THREE.Mesh(cardGeometry(), this.mat);
    this.mesh.renderOrder = -0.5;
    this.mesh.frustumCulled = false;
    this.mesh.visible = false;
    this.mesh.userData.shared = true;
  }

  setSnowLine(v: number): void {
    this.mat.uniforms.uSnow.value = v;
  }

  /** Puts it on the horizon at `bearing`, fading in where `show` and out elsewhere. */
  place(camera: THREE.Vector3, bearing: number, show: boolean, dt: number): void {
    this.fade += ((show ? 1 : 0) - this.fade) * Math.min(1, dt * 1.2);
    const on = this.fade > 0.01;
    this.mesh.visible = on;
    if (!on) return;
    this.mat.uniforms.uFade.value = this.fade;
    this.mesh.position.set(camera.x + Math.sin(bearing) * FUJI_DIST, camera.y, camera.z + Math.cos(bearing) * FUJI_DIST);
    // Turned back toward the camera: its own +x is then the viewer's right.
    this.mesh.rotation.y = bearing + Math.PI;
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    this.mat.dispose();
  }
}

/** Snow line (0..1 up the cone) by season: a bare summit in summer, white to the foothills in winter. */
export function snowLineFor(season: string | undefined): number {
  switch (season) {
    case 'winter':
      return 0.4;
    case 'summer':
      return 0.74;
    case 'autumn':
      return 0.6;
    default:
      return 0.52;
  }
}

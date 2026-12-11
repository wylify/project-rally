// Mount Fuji on the horizon (WP4, plan §2.3): a snow-capped cone at a fixed
// far bearing, drawn with the sky (its depth is the far plane), so it is
// always behind everything and stays the same size however far you drive.
// Its colours come from the live sky uniforms: haze at its foot, the sun's
// colour on its snow, a pink glow at dawn and dusk, dark at night.
//
// The bearing comes from the seed; on an endless road it swings slowly with
// the road's heading, so the mountain turns round the car over the run.

import * as THREE from 'three';
import { retroCommon, retroUniforms } from './retro';

/** The cone, in metres at its drawing distance: half width at the foot, height, summit flat. */
const FOOT = 410;
const HEIGHT = 190;
const SEG = 56;
const RINGS = 14;
/** How far from the camera it is drawn (the depth is the far plane, so only the angle matters). */
export const FUJI_DIST = 1000;

function coneGeometry(): THREE.BufferGeometry {
  const pos: number[] = [];
  const h: number[] = [];
  const ang: number[] = [];
  const idx: number[] = [];
  // Rings from just under the horizon to the rim of the crater: a concave flank, steeper near the top.
  for (let r = 0; r <= RINGS; r++) {
    const t = r / RINGS;
    const radius = FOOT * (0.05 + 0.95 * Math.pow(1 - t, 1.9));
    const y = -50 + (HEIGHT + 50) * t;
    for (let k = 0; k <= SEG; k++) {
      const a = (k / SEG) * Math.PI * 2;
      // The outline is not a perfect cone: ridges and gullies, and a lopsided foot.
      const wob = 1 + 0.035 * Math.sin(a * 5 + 1.1) + 0.02 * Math.sin(a * 11 + 0.4);
      pos.push(Math.cos(a) * radius * wob, y, Math.sin(a) * radius * wob);
      h.push(Math.max(0, y) / HEIGHT);
      ang.push(a);
    }
  }
  for (let r = 0; r < RINGS; r++)
    for (let k = 0; k < SEG; k++) {
      const a = r * (SEG + 1) + k;
      const b = a + SEG + 1;
      idx.push(a, b, a + 1, a + 1, b, b + 1);
    }
  // The summit lid.
  const top = RINGS * (SEG + 1);
  const c = pos.length / 3;
  pos.push(0, HEIGHT - 3, 0);
  h.push(1);
  ang.push(0);
  for (let k = 0; k < SEG; k++) idx.push(top + k, c, top + k + 1);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('aH', new THREE.Float32BufferAttribute(h, 1));
  g.setAttribute('aAng', new THREE.Float32BufferAttribute(ang, 1));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

function fujiMaterial(snowLine: number): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: { ...retroUniforms, uFade: { value: 1 }, uSnow: { value: snowLine } },
    vertexShader: /* glsl */ `
      attribute float aH;
      attribute float aAng;
      varying float vH;
      varying float vAng;
      varying vec3 vN;
      varying vec3 vDir;
      void main() {
        vH = aH;
        vAng = aAng;
        vN = normalize(mat3(modelMatrix) * normal);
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
      varying float vH;
      varying float vAng;
      varying vec3 vN;
      varying vec3 vDir;
      void main() {
        vec3 d = normalize(vDir);
        // Snow reaches lower in long streaks down the gullies.
        float line = uSnow - 0.1 * (0.5 + 0.5 * sin(vAng * 7.0 + 0.6)) - 0.07 * (0.5 + 0.5 * sin(vAng * 17.0 + 1.3)) * smoothstep(0.1, 0.6, vH);
        float snow = smoothstep(line - 0.015, line + 0.02, vH);
        vec3 rock = vec3(0.34, 0.38, 0.55);
        vec3 col = mix(rock, vec3(0.93, 0.95, 1.0), snow);
        // Lit from the sun's side; the far flank stays in cool sky light, never black.
        float lit = clamp(dot(normalize(vN), uSunDir) * 0.5 + 0.5, 0.0, 1.0);
        vec3 amb = mix(vec3(0.62, 0.70, 0.88), uSkyHorizon, 0.25);
        col *= amb * 0.72 + mix(vec3(1.0), uSunColor, 0.6) * lit * 0.5;
        // Low sun: the snow catches its colour (alpenglow), the rock goes violet.
        float low = 1.0 - smoothstep(0.05, 0.42, uSunDir.y);
        col = mix(col, uSunColor * vec3(1.2, 0.85, 0.8), low * snow * (0.35 + 0.4 * lit));
        col = mix(col, col * vec3(1.15, 0.78, 1.0), low * (1.0 - snow) * 0.45);
        // Aerial perspective: the foot melts into the haze, the top stays clear.
        vec3 haze = mix(uFogColor, skyColor(vec3(d.x, max(d.y, 0.02), d.z)), 0.55);
        float hz = (0.18 + 0.7 * pow(1.0 - vH, 1.6)) * (1.0 - snow * 0.25);
        col = mix(col, haze, hz);
        // Night: a dark silhouette against the stars.
        col = mix(col, skyColor(vec3(d.x, max(d.y, 0.02), d.z)) * 0.8 + vec3(0.02, 0.025, 0.05), uNight * 0.75);
        gl_FragColor = vec4(col, uFade * smoothstep(0.0, 0.03, vH + 0.02));
      }`,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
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
    this.mat = fujiMaterial(snowLine);
    this.mesh = new THREE.Mesh(coneGeometry(), this.mat);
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
    this.mesh.rotation.y = bearing * 0.7;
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

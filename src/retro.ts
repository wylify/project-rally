// PS1-style rendering: per-vertex (Gouraud) lighting, vertex snapping,
// affine texture mapping, vertex fog, plus a low-res target upscaled with
// nearest filtering, ordered dithering and 15-bit colour quantisation.

import * as THREE from 'three';

export const retroUniforms = {
  uSnapRes: { value: new THREE.Vector2(320, 240) },
  uSnap: { value: 1 },
  uAffine: { value: 1 },
  uSunDir: { value: new THREE.Vector3(0.4, 0.8, 0.3).normalize() },
  uSunColor: { value: new THREE.Color(1, 1, 1) },
  uAmbient: { value: new THREE.Color(0.4, 0.4, 0.45) },
  uFogColor: { value: new THREE.Color(0.7, 0.75, 0.8) },
  uFogNear: { value: 60 },
  uFogFar: { value: 300 },
};

const vertex = /* glsl */ `
  uniform vec2 uSnapRes;
  uniform float uSnap;
  uniform float uAffine;
  uniform vec3 uSunDir;
  uniform vec3 uSunColor;
  uniform vec3 uAmbient;
  uniform float uFogNear;
  uniform float uFogFar;
  uniform float uUnlit;
  uniform float uUvScale;
  uniform float uWorldUv;
  attribute vec3 color;
  varying vec3 vLight;
  varying vec3 vUvw;
  varying float vFog;
  void main() {
    vec4 local = vec4(position, 1.0);
    vec3 n = normal;
    #ifdef USE_INSTANCING
      local = instanceMatrix * local;
      n = mat3(instanceMatrix) * n;
    #endif
    vec4 world = modelMatrix * local;
    vec3 wn = normalize(mat3(modelMatrix) * n);
    vec3 col = color;
    #ifdef USE_INSTANCING_COLOR
      col *= instanceColor;
    #endif
    float diff = max(dot(wn, uSunDir), 0.0);
    vLight = uUnlit > 0.5 ? col : col * (uAmbient + uSunColor * diff);

    vec4 viewPos = viewMatrix * world;
    vec4 clip = projectionMatrix * viewPos;
    if (uSnap > 0.5) {
      vec2 grid = uSnapRes * 0.5;
      clip.xy = floor(clip.xy / clip.w * grid + 0.5) / grid * clip.w;
    }
    gl_Position = clip;

    vec2 tuv = uWorldUv > 0.5 ? world.xz * uUvScale : uv * uUvScale;
    float w = uAffine > 0.5 ? clip.w : 1.0;
    vUvw = vec3(tuv * w, w);
    float d = length(viewPos.xyz);
    vFog = clamp((d - uFogNear) / (uFogFar - uFogNear), 0.0, 1.0);
  }
`;

const fragment = /* glsl */ `
  uniform sampler2D uMap;
  uniform float uHasMap;
  uniform vec3 uFogColor;
  uniform float uOpacity;
  uniform float uTexGain;
  varying vec3 vLight;
  varying vec3 vUvw;
  varying float vFog;
  void main() {
    vec3 c = vLight;
    if (uHasMap > 0.5) {
      vec2 uv = vUvw.xy / vUvw.z;
      c *= texture2D(uMap, uv).rgb * uTexGain;
    }
    c = mix(c, uFogColor, vFog);
    gl_FragColor = vec4(c, uOpacity);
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
}

export function retroMaterial(opts: RetroOptions = {}): THREE.ShaderMaterial {
  const m = new THREE.ShaderMaterial({
    uniforms: {
      ...retroUniforms,
      uMap: { value: opts.map ?? null },
      uHasMap: { value: opts.map ? 1 : 0 },
      uUnlit: { value: opts.unlit ? 1 : 0 },
      uUvScale: { value: opts.uvScale ?? 1 },
      uWorldUv: { value: opts.worldUv ? 1 : 0 },
      uOpacity: { value: opts.opacity ?? 1 },
      uTexGain: { value: opts.texGain ?? 1.6 },
    },
    vertexShader: vertex,
    fragmentShader: fragment,
    transparent: (opts.opacity ?? 1) < 1,
    depthWrite: (opts.opacity ?? 1) >= 1,
    side: opts.side ?? THREE.FrontSide,
  });
  if (opts.fog === false) {
    m.uniforms.uFogNear = { value: 1e6 };
    m.uniforms.uFogFar = { value: 1e6 + 1 };
  }
  return m;
}

/** Small tiling detail texture drawn on a canvas, sampled with nearest filtering. */
export function noiseTexture(size: number, seed: number, kind: 'gravel' | 'grass' | 'snow' | 'sand'): THREE.Texture {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const ctx = c.getContext('2d')!;
  const img = ctx.createImageData(size, size);
  let s = seed;
  const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      let v = 0.5 + (rnd() - 0.5) * (kind === 'snow' ? 0.12 : 0.35);
      if (kind === 'gravel') {
        // Two worn wheel tracks along the road (v axis = along the road).
        const u = x / size;
        const track = Math.exp(-(((u - 0.3) / 0.07) ** 2)) + Math.exp(-(((u - 0.7) / 0.07) ** 2));
        v -= track * 0.12;
        if (rnd() < 0.06) v += 0.2;
      }
      if (kind === 'grass' && rnd() < 0.15) v -= 0.15;
      const i = (y * size + x) * 4;
      const g = Math.max(0, Math.min(255, v * 255));
      img.data[i] = img.data[i + 1] = img.data[i + 2] = g;
      img.data[i + 3] = 255;
    }
  ctx.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.NearestFilter;
  t.minFilter = THREE.NearestFilter;
  t.generateMipmaps = false;
  t.colorSpace = THREE.NoColorSpace;
  return t;
}

/** Low-resolution render target with a dither + quantise upscale pass. */
export class RetroPipeline {
  target: THREE.WebGLRenderTarget;
  private scene = new THREE.Scene();
  private camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private material: THREE.ShaderMaterial;
  verticalRes = 240;
  dither = true;
  colorDepth = 32; // levels per channel (32 = 15-bit colour)

  constructor() {
    this.target = new THREE.WebGLRenderTarget(320, 240, {
      magFilter: THREE.NearestFilter,
      minFilter: THREE.NearestFilter,
      depthBuffer: true,
    });
    this.material = new THREE.ShaderMaterial({
      uniforms: {
        tDiffuse: { value: this.target.texture },
        uRes: { value: new THREE.Vector2(320, 240) },
        uDither: { value: 1 },
        uLevels: { value: 32 },
      },
      vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`,
      fragmentShader: /* glsl */ `
        uniform sampler2D tDiffuse;
        uniform vec2 uRes;
        uniform float uDither;
        uniform float uLevels;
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
        void main() {
          vec2 px = floor(vUv * uRes);
          vec3 c = texture2D(tDiffuse, (px + 0.5) / uRes).rgb;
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

  resize(width: number, height: number): void {
    const h = this.verticalRes;
    const w = Math.round((h * width) / height);
    this.target.setSize(w, h);
    this.material.uniforms.uRes.value.set(w, h);
    retroUniforms.uSnapRes.value.set(w, h);
  }

  render(renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.Camera): void {
    this.material.uniforms.uDither.value = this.dither ? 1 : 0;
    this.material.uniforms.uLevels.value = this.colorDepth;
    renderer.setRenderTarget(this.target);
    renderer.clear();
    renderer.render(scene, camera);
    renderer.setRenderTarget(null);
    renderer.render(this.scene, this.camera);
  }
}

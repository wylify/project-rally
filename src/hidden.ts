// Skips scenery that stands behind something else (Settings > HIDDEN SCENERY).
//
// three.js leaves out what is outside the picture, but still draws a house
// behind a hill. After each frame its depth is boiled down on the graphics card
// to a small grid, each cell the farthest thing seen there, and read back
// without waiting for it. A frame or two later, whatever lies wholly behind
// that grid is left out. Pieces come back the moment they may be in sight; they
// go only once several grids in a row have agreed.

import * as THREE from 'three';

/** Picture dots per grid cell, each way. */
const CELL = 4;
/** Smaller than this (in cells, slack included) is not worth drawing: 0.6 of a dot, two cell halves to the length. */
const TINY = 1.2 / CELL;
/** Grids in a row that must find a piece hidden before it is left out. */
const AGREE = 3;
/** Once the camera is this far (m) or turned this much (cosine) from where the grid was seen, all is drawn. */
const MOVED = 8;
const TURNED = Math.cos(0.2);
/** Pieces measured per frame at most (counted in instances). */
const MEASURE = 4000;
/** A piece whose instances just changed is drawn for this many frames before it is measured again. */
const REST = 30;

interface Piece {
  /** What it was measured from. */
  geo: THREE.BufferGeometry;
  version: number;
  count: number;
  /** In its own space; null: cannot be measured, always drawn. */
  local: THREE.Box3 | null;
  world: THREE.Box3;
  at: Float64Array;
  rest: number;
  agreed: number;
  grid: number;
}

interface Shot {
  buffer: WebGLBuffer;
  sync: WebGLSync | null;
  size: number;
  w: number;
  h: number;
  /** Picture size in cells, fractions included. */
  sx: number;
  sy: number;
  view: THREE.Matrix4;
  pos: THREE.Vector3;
  dir: THREE.Vector3;
}

const version = (m: THREE.Mesh) => ((m as THREE.InstancedMesh).isInstancedMesh ? (m as THREE.InstancedMesh).instanceMatrix.version : 0);
const count = (m: THREE.Mesh) => ((m as THREE.InstancedMesh).isInstancedMesh ? (m as THREE.InstancedMesh).count : 1);
const plainHook = THREE.Object3D.prototype.onBeforeRender;

/** The geometry's box, widened where its sphere was made bigger than its points (shaders that move or grow them). */
function geometryBox(g: THREE.BufferGeometry): THREE.Box3 | null {
  const pos = g.attributes.position as THREE.BufferAttribute | undefined;
  const points = !!pos?.array;
  if (!g.boundingBox) {
    if (!points) return null;
    g.computeBoundingBox();
  }
  if (!g.boundingSphere) {
    if (!points) return null;
    g.computeBoundingSphere();
  }
  const box = g.boundingBox!.clone();
  if (box.isEmpty() || !Number.isFinite(box.min.x + box.max.x)) return null;
  const mid = box.getCenter(new THREE.Vector3());
  let r = 0;
  if (points) {
    const p = new THREE.Vector3();
    for (let i = 0; i < pos!.count; i++) r = Math.max(r, p.fromBufferAttribute(pos!, i).distanceToSquared(mid));
    r = Math.sqrt(r);
  } else r = box.getSize(new THREE.Vector3()).length() / 2;
  const more = g.boundingSphere!.center.distanceTo(mid) + g.boundingSphere!.radius - r;
  return more > r * 0.01 + 0.01 ? box.expandByScalar(more) : box;
}

export class HiddenScenery {
  /** Of the last frame: pieces within the picture, and those of them left out as hidden. */
  seen = 0;
  skipped = 0;

  private pieces = new WeakMap<THREE.Object3D, Piece>();
  private out: { o: THREE.Object3D; mask: number }[] = [];
  private shots: Shot[] = [];
  private free: Shot[] = [];
  /** The newest grid, and the camera it was seen from. */
  private grid = new Float32Array(0);
  private bytes = new Uint8Array(0);
  private from: Shot | null = null;
  private gridNo = 0;
  private measure = 0;
  /** Has the camera turned (by half a degree) since the grid was seen? */
  private turning = false;

  private small = new THREE.WebGLRenderTarget(1, 1, { depthBuffer: false, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter });
  private material = new THREE.ShaderMaterial({
    uniforms: { tDepth: { value: null }, uSize: { value: new THREE.Vector2() } },
    vertexShader: 'void main(){ gl_Position = vec4(position.xy, 0.0, 1.0); }',
    fragmentShader: /* glsl */ `
      precision highp float;
      precision highp sampler2D;
      uniform sampler2D tDepth;
      uniform vec2 uSize;
      void main() {
        ivec2 at = ivec2(gl_FragCoord.xy) * ${CELL};
        ivec2 last = ivec2(uSize) - 1;
        float d = 0.0;
        for (int y = 0; y < ${CELL}; y++)
          for (int x = 0; x < ${CELL}; x++) d = max(d, texelFetch(tDepth, min(at + ivec2(x, y), last), 0).r);
        // Three bytes, rounded up: never nearer than it is.
        float n = min(16777215.0, ceil(d * 16777215.0));
        float hi = floor(n / 65536.0);
        float mid = floor((n - hi * 65536.0) / 256.0);
        gl_FragColor = vec4(hi, mid, n - hi * 65536.0 - mid * 256.0, 255.0) / 255.0;
      }`,
    depthTest: false,
    depthWrite: false,
    blending: THREE.NoBlending,
  });
  private quadScene = new THREE.Scene();
  private quadCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);

  private frustum = new THREE.Frustum();
  private m4 = new THREE.Matrix4();
  private camPos = new THREE.Vector3();
  private camDir = new THREE.Vector3();

  constructor() {
    const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.material);
    quad.frustumCulled = false;
    this.quadScene.add(quad);
  }

  /** Before the frame: leaves out what the newest grid hides. World matrices must be up to date. */
  before(renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.Camera): void {
    this.collect(renderer.getContext() as WebGL2RenderingContext);
    camera.getWorldPosition(this.camPos);
    camera.getWorldDirection(this.camDir);
    const f = this.from;
    const moved = f ? f.pos.distanceTo(this.camPos) : Infinity;
    const usable = !!f && moved < MOVED && f.dir.dot(this.camDir) > TURNED;
    if (f && !usable) {
      // A jump of the camera: start over.
      this.free.push(f);
      this.from = null;
      this.gridNo += 2;
    }
    this.frustum.setFromProjectionMatrix(this.m4.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
    this.measure = MEASURE;
    this.turning = !!f && f.dir.dot(this.camDir) < Math.cos(0.009);
    this.seen = this.skipped = 0;
    // What has moved across the view since: pieces count as that much bigger.
    this.walk(scene, usable ? f : null, 0.4 + moved * 2);
  }

  /** After the frame: all pieces back, and its depth sent for. */
  after(renderer: THREE.WebGLRenderer, target: THREE.WebGLRenderTarget, camera: THREE.Camera): void {
    for (const { o, mask } of this.out) o.layers.mask = mask;
    this.out.length = 0;
    if (!target.depthTexture || this.shots.length >= 3) return;
    const gl = renderer.getContext() as WebGL2RenderingContext;
    const w = Math.ceil(target.width / CELL);
    const h = Math.ceil(target.height / CELL);
    if (this.small.width !== w || this.small.height !== h) this.small.setSize(w, h);
    this.material.uniforms.tDepth.value = target.depthTexture;
    this.material.uniforms.uSize.value.set(target.width, target.height);
    renderer.setRenderTarget(this.small);
    renderer.render(this.quadScene, this.quadCamera);
    const s = this.free.pop() ?? { buffer: gl.createBuffer()!, sync: null, size: 0, w: 0, h: 0, sx: 0, sy: 0, view: new THREE.Matrix4(), pos: new THREE.Vector3(), dir: new THREE.Vector3() };
    gl.bindBuffer(gl.PIXEL_PACK_BUFFER, s.buffer);
    if (s.size !== w * h * 4) gl.bufferData(gl.PIXEL_PACK_BUFFER, (s.size = w * h * 4), gl.STREAM_READ);
    gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, 0);
    gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
    s.sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    gl.flush();
    s.w = w;
    s.h = h;
    s.sx = target.width / CELL;
    s.sy = target.height / CELL;
    s.view.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    camera.getWorldPosition(s.pos);
    camera.getWorldDirection(s.dir);
    this.shots.push(s);
  }

  /** Forgets everything on the graphics card (switched off, or its context was lost). */
  dispose(renderer: THREE.WebGLRenderer): void {
    const gl = renderer.getContext() as WebGL2RenderingContext;
    for (const s of [...this.shots, ...this.free, ...(this.from ? [this.from] : [])]) {
      if (s.sync) gl.deleteSync(s.sync);
      gl.deleteBuffer(s.buffer);
    }
    this.shots = [];
    this.free = [];
    this.from = null;
    this.small.dispose();
    this.material.dispose();
  }

  /** Takes in the newest grid that has arrived. */
  private collect(gl: WebGL2RenderingContext): void {
    let got: Shot | null = null;
    while (this.shots.length && gl.getSyncParameter(this.shots[0].sync!, gl.SYNC_STATUS) === gl.SIGNALED) {
      if (got) this.free.push(got);
      got = this.shots.shift()!;
      gl.deleteSync(got.sync);
      got.sync = null;
    }
    if (!got) return;
    const n = got.w * got.h;
    if (this.grid.length !== n) {
      this.grid = new Float32Array(n);
      this.bytes = new Uint8Array(n * 4);
    }
    gl.bindBuffer(gl.PIXEL_PACK_BUFFER, got.buffer);
    gl.getBufferSubData(gl.PIXEL_PACK_BUFFER, 0, this.bytes);
    gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
    for (let i = 0, b = this.bytes; i < n; i++) this.grid[i] = (b[i * 4] * 65536 + b[i * 4 + 1] * 256 + b[i * 4 + 2]) / 16777215;
    if (this.from) this.free.push(this.from);
    this.from = got;
    this.gridNo++;
  }

  private walk(o: THREE.Object3D, from: Shot | null, slack: number): void {
    if (!o.visible) return;
    const m = o as THREE.Mesh;
    if (m.isMesh && m.frustumCulled && m.onBeforeRender === plainHook && !(m as THREE.SkinnedMesh).isSkinnedMesh) this.look(m, from, slack);
    for (const c of o.children) this.walk(c, from, slack);
  }

  private look(m: THREE.Mesh, from: Shot | null, slack: number): void {
    const p = this.piece(m);
    if (!p?.local) return;
    let gone = !this.frustum.intersectsBox(p.world);
    if (!gone) {
      this.seen++;
      if (!from) p.agreed = 0;
      else if (p.grid !== this.gridNo) {
        // (One that was not looked at last time, being out of the picture, starts over.)
        p.agreed = this.behind(p.world, from, slack) ? (p.grid === this.gridNo - 1 ? p.agreed + 1 : 1) : 0;
        p.grid = this.gridNo;
      }
      gone = p.agreed >= AGREE;
      if (gone) this.skipped++;
    }
    if (!gone) return;
    this.out.push({ o: m, mask: m.layers.mask });
    m.layers.mask = 0;
  }

  /** The piece's box in the world, measured the first time and when it changes. */
  private piece(m: THREE.Mesh): Piece | null {
    let p = this.pieces.get(m);
    const v = version(m);
    const n = count(m);
    if (!p || p.geo !== m.geometry || p.version !== v || p.count !== n) {
      if (p) {
        // Something in it is moving: leave it be for a while.
        p.geo = m.geometry;
        p.version = v;
        p.count = n;
        p.rest = REST;
        p.agreed = 0;
        return null;
      }
      if (this.measure <= 0) return null;
      p = { geo: m.geometry, version: v, count: n, local: null, world: new THREE.Box3(), at: new Float64Array(16).fill(NaN), rest: 0, agreed: 0, grid: -1 };
      this.pieces.set(m, p);
      p.local = this.measured(m);
    } else if (p.rest > 0) {
      if (--p.rest > 0) return null;
      p.local = this.measured(m);
      p.at.fill(NaN);
    }
    if (!p.local) return p;
    const e = m.matrixWorld.elements;
    for (let i = 0; i < 16; i++)
      if (p.at[i] !== e[i]) {
        p.at.set(e);
        p.world.copy(p.local).applyMatrix4(m.matrixWorld);
        break;
      }
    return p;
  }

  private measured(m: THREE.Mesh): THREE.Box3 | null {
    const box = geometryBox(m.geometry);
    const im = m as THREE.InstancedMesh;
    this.measure -= count(m);
    if (!box || !im.isInstancedMesh) return box;
    if (!im.instanceMatrix.array || !im.count) return null;
    const all = new THREE.Box3();
    const one = new THREE.Box3();
    for (let i = 0; i < im.count; i++) {
      im.getMatrixAt(i, this.m4);
      all.union(one.copy(box).applyMatrix4(this.m4));
    }
    return all;
  }

  /** Is the box, grown by `slack`, wholly behind what the grid saw? */
  private behind(b: THREE.Box3, s: Shot, slack: number): boolean {
    const turning = this.turning;
    const e = s.view.elements;
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity, near = Infinity;
    for (let k = 0; k < 8; k++) {
      const x = k & 1 ? b.max.x + slack : b.min.x - slack;
      const y = k & 2 ? b.max.y + slack : b.min.y - slack;
      const z = k & 4 ? b.max.z + slack : b.min.z - slack;
      const w = e[3] * x + e[7] * y + e[11] * z + e[15];
      // Reaches up to the camera.
      if (w < 0.5) return false;
      const px = (e[0] * x + e[4] * y + e[8] * z + e[12]) / w;
      const py = (e[1] * x + e[5] * y + e[9] * z + e[13]) / w;
      x0 = Math.min(x0, px);
      x1 = Math.max(x1, px);
      y0 = Math.min(y0, py);
      y1 = Math.max(y1, py);
      near = Math.min(near, (e[2] * x + e[6] * y + e[10] * z + e[14]) / w);
    }
    // Was not in that picture: nobody knows.
    if (x1 < -1 || x0 > 1 || y1 < -1 || y0 > 1) return false;
    // In a turn, the part that was past the edge may be coming into the picture.
    if (turning && (x0 < -1 || x1 > 1 || y0 < -1 || y1 > 1)) return false;
    // Less than a dot of the picture both ways.
    if ((x1 - x0) * s.sx < TINY && (y1 - y0) * s.sy < TINY) return true;
    const d = near * 0.5 + 0.5;
    const c0 = Math.max(0, Math.floor((x0 * 0.5 + 0.5) * s.sx - 0.2));
    const c1 = Math.min(s.w - 1, Math.floor((x1 * 0.5 + 0.5) * s.sx + 0.2));
    const r0 = Math.max(0, Math.floor((y0 * 0.5 + 0.5) * s.sy - 0.2));
    const r1 = Math.min(s.h - 1, Math.floor((y1 * 0.5 + 0.5) * s.sy + 0.2));
    for (let r = r0; r <= r1; r++) for (let c = c0, i = r * s.w + c0; c <= c1; c++, i++) if (this.grid[i] >= d) return false;
    return true;
  }
}

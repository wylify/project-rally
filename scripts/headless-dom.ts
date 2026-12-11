// Just enough of a browser for the game's scenery code to run headless
// (scripts/trail-player-bench.ts builds the real TrailView): canvases whose
// 2D context draws nothing. Textures come out blank; geometry, streaming and
// colliders are the real thing. Import this before anything from src/.

const g = globalThis as Record<string, unknown>;

function imageData(w: number, h: number) {
  w = Math.max(1, Math.floor(w));
  h = Math.max(1, Math.floor(h));
  return { width: w, height: h, data: new Uint8ClampedArray(w * h * 4) };
}

function context(canvas: { width: number; height: number }): unknown {
  const gradient = { addColorStop() {} };
  const fixed: Record<string, unknown> = {
    canvas,
    createImageData: (w: number | { width: number; height: number }, h?: number) => (typeof w === 'number' ? imageData(w, h ?? w) : imageData(w.width, w.height)),
    getImageData: (_x: number, _y: number, w: number, h: number) => imageData(w, h),
    createLinearGradient: () => gradient,
    createRadialGradient: () => gradient,
    createPattern: () => ({}),
    measureText: (s: string) => ({ width: s.length * 6 }),
  };
  const store: Record<string | symbol, unknown> = {};
  return new Proxy(fixed, {
    get(t, k) {
      if (k in t) return t[k as string];
      if (k in store) return store[k];
      return () => undefined;
    },
    set(_t, k, v) {
      store[k] = v;
      return true;
    },
  });
}

function canvas() {
  const c: Record<string, unknown> = { width: 300, height: 150, style: {} };
  let ctx: unknown = null;
  c.getContext = () => (ctx ??= context(c as { width: number; height: number }));
  c.toDataURL = () => 'data:,';
  c.addEventListener = () => {};
  return c;
}

if (!g.document) {
  g.document = {
    createElement: (tag: string) => (tag === 'canvas' ? canvas() : { style: {}, appendChild() {}, addEventListener() {}, classList: { add() {}, remove() {}, toggle() {} } }),
    createElementNS: () => canvas(),
    getElementById: () => null,
    body: { appendChild() {}, classList: { add() {}, remove() {}, toggle() {}, contains: () => false } },
    addEventListener() {},
  };
}
if (!g.window) g.window = globalThis;
if (!g.requestAnimationFrame) g.requestAnimationFrame = () => 0;

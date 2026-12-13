// A stand-in for the browser's document and canvas, so the town meshes build under deno (audits only).
const noop = () => {};
function ctx2d(c: { width: number; height: number }): unknown {
  const target: Record<string, unknown> = {
    getImageData: (_x: number, _y: number, w: number, h: number) => ({ width: w, height: h, data: new Uint8ClampedArray(w * h * 4) }),
    createImageData: (w: number, h: number) => ({ width: w, height: h, data: new Uint8ClampedArray(w * h * 4) }),
    measureText: () => ({ width: 10 }),
    createLinearGradient: () => ({ addColorStop: noop }),
    createRadialGradient: () => ({ addColorStop: noop }),
    createPattern: () => ({}),
    canvas: c,
  };
  return new Proxy(target, { get: (t, k) => (k in t ? t[k as string] : noop), set: () => true });
}
function canvas(): unknown {
  const c: Record<string, unknown> = { width: 1, height: 1, style: {} };
  c.getContext = () => ctx2d(c as never);
  c.toDataURL = () => '';
  c.addEventListener = noop;
  return c;
}
(globalThis as Record<string, unknown>).document = { createElement: (t: string) => (t === 'canvas' ? canvas() : { style: {}, appendChild: noop }), createElementNS: () => canvas() };
(globalThis as Record<string, unknown>).OffscreenCanvas = class { constructor(w: number, h: number) { const c = canvas() as Record<string, unknown>; c.width = w; c.height = h; return c; } };

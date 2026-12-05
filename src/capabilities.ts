// What the browser and device offer, for the BROWSER INFO screen and the
// warning on the home page. Checked once, without touching the game's renderer.

import { canFullscreen, shownFullscreen } from './fullscreen';

export type CapLevel = 'required' | 'recommended' | 'optional';

export interface Capability {
  name: string;
  level: CapLevel;
  ok: boolean;
  detail: string;
  /** What to do when it is missing. */
  fix?: string;
}

export interface Capabilities {
  list: Capability[];
  /** Graphics chip as the browser names it (may be hidden by the browser). */
  gpu: string;
  /** Required things that are missing: the game will not run properly. */
  missing: Capability[];
  /** Recommended things that are missing: it runs, but probably slowly. */
  weak: Capability[];
}

const SOFTWARE_GPU = /swiftshader|llvmpipe|softpipe|software|basic render|microsoft basic|mesa offscreen/i;

let cached: Capabilities | null = null;

export function detectCapabilities(): Capabilities {
  if (cached) return cached;
  const list: Capability[] = [];
  const add = (c: Capability) => list.push(c);

  // --- graphics
  const probe = document.createElement('canvas');
  let gl: WebGL2RenderingContext | null = null;
  try {
    gl = probe.getContext('webgl2');
  } catch {
    gl = null;
  }
  add({
    name: 'WebGL 2 (3D graphics)',
    level: 'required',
    ok: !!gl,
    detail: gl ? 'available' : 'not available',
    fix: 'Update your browser, or turn on hardware acceleration in its settings.',
  });

  let gpu = 'unknown';
  let maxTex = 0;
  if (gl) {
    const info = gl.getExtension('WEBGL_debug_renderer_info');
    gpu = String(info ? gl.getParameter(info.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER)) || 'unknown';
    maxTex = gl.getParameter(gl.MAX_TEXTURE_SIZE) as number;
    gl.getExtension('WEBGL_lose_context')?.loseContext();
  }

  // A context that refuses slow software rendering tells us whether the
  // graphics chip is really in use.
  let hardware = false;
  if (gl) {
    try {
      const strict = document.createElement('canvas').getContext('webgl2', { failIfMajorPerformanceCaveat: true });
      hardware = !!strict && !SOFTWARE_GPU.test(gpu);
      strict?.getExtension('WEBGL_lose_context')?.loseContext();
    } catch {
      hardware = false;
    }
  }
  add({
    name: 'Hardware graphics acceleration',
    level: 'required',
    ok: hardware,
    detail: !gl ? 'no 3D graphics' : hardware ? gpu : `software rendering (${gpu})`,
    fix: 'Turn on hardware acceleration in your browser settings and update the graphics driver.',
  });
  if (gl)
    add({
      name: 'Texture size',
      level: 'required',
      ok: maxTex >= 4096,
      detail: `${maxTex} px`,
      fix: 'Your graphics chip is too old for the game.',
    });

  // --- device
  const cores = navigator.hardwareConcurrency || 0;
  add({
    name: 'Processor',
    level: 'recommended',
    ok: cores === 0 || cores >= 4,
    detail: cores ? `${cores} threads` : 'not reported',
    fix: 'With fewer than 4 threads, try GRAPHICS: ULTRA LOW.',
  });
  const mem = (navigator as Navigator & { deviceMemory?: number }).deviceMemory;
  add({
    name: 'Memory',
    level: 'recommended',
    ok: mem === undefined || mem >= 4,
    detail: mem === undefined ? 'not reported by this browser' : `${mem} GB or more`,
    fix: 'With less than 4 GB, try GRAPHICS: ULTRA LOW and close other tabs.',
  });
  add({
    name: 'Screen',
    level: 'optional',
    ok: true,
    detail: `${screen.width}×${screen.height} · ${devicePixelRatio || 1}× pixel density`,
  });

  // --- browser features
  const audio = typeof AudioContext !== 'undefined' || 'webkitAudioContext' in window;
  add({ name: 'Web Audio (sound)', level: 'recommended', ok: audio, detail: audio ? 'available' : 'not available', fix: 'Update your browser to hear the engine and co-driver.' });
  const storage = (() => {
    try {
      localStorage.setItem('__cap', '1');
      localStorage.removeItem('__cap');
      return true;
    } catch {
      return false;
    }
  })();
  add({ name: 'Local storage (saves)', level: 'recommended', ok: storage, detail: storage ? 'available' : 'blocked', fix: 'Allow site data so times, settings and stages are kept.' });
  const pads = typeof navigator.getGamepads === 'function';
  add({ name: 'Gamepad support', level: 'optional', ok: pads, detail: pads ? 'available' : 'not available' });
  const touch = 'ontouchstart' in window || navigator.maxTouchPoints > 0;
  add({ name: 'Touch screen', level: 'optional', ok: touch, detail: touch ? 'yes' : 'no' });
  const sw = 'serviceWorker' in navigator && isSecureContext;
  add({ name: 'Offline play / install', level: 'optional', ok: sw, detail: sw ? 'available' : 'not available here' });
  const fs = canFullscreen() || shownFullscreen();
  add({ name: 'Full screen', level: 'optional', ok: fs, detail: fs ? 'available' : 'not available' });

  cached = {
    list,
    gpu,
    missing: list.filter((c) => c.level === 'required' && !c.ok),
    weak: list.filter((c) => c.level === 'recommended' && !c.ok),
  };
  return cached;
}

/** HTML checklist for the BROWSER INFO screen. */
export function capabilitiesHtml(caps: Capabilities): string {
  const esc = (t: string) => t.replace(/[&<>"]/g, (ch) => `&#${ch.charCodeAt(0)};`);
  const groups: [CapLevel, string][] = [
    ['required', 'NEEDED TO PLAY'],
    ['recommended', 'FOR SMOOTH PLAY'],
    ['optional', 'EXTRAS'],
  ];
  return groups
    .map(([level, title]) => {
      const rows = caps.list
        .filter((c) => c.level === level)
        .map((c) => {
          const mark = c.ok ? '<span class="cap-ok">✓</span>' : level === 'optional' ? '<span class="cap-off">–</span>' : '<span class="cap-bad">✗</span>';
          const fix = !c.ok && c.fix ? `<br><span class="cap-fix">${esc(c.fix)}</span>` : '';
          return `<div class="cap">${mark}<span><b>${esc(c.name)}</b> · ${esc(c.detail)}${fix}</span></div>`;
        })
        .join('');
      return `<div class="head">${title}</div>${rows}`;
    })
    .join('');
}

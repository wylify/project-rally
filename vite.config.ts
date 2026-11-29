import { defineConfig, type Plugin } from 'vite';
import basicSsl from '@vitejs/plugin-basic-ssl';
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import pkg from './package.json';

// Stamps dist/sw.js with a build id and the game version. Browsers only see a
// new service worker (and so offer an update) when sw.js changes byte for
// byte; the id is a hash of the built files, so every real change gets one.
function stampServiceWorker(): Plugin {
  let outDir = 'dist';
  return {
    name: 'stamp-service-worker',
    apply: 'build',
    configResolved(c) {
      outDir = resolve(c.root, c.build.outDir);
    },
    writeBundle(_opts, bundle) {
      const h = createHash('sha256');
      for (const name of Object.keys(bundle).sort()) {
        const f = bundle[name];
        h.update(name).update(f.type === 'chunk' ? f.code : f.source);
      }
      const sw = resolve(outDir, 'sw.js');
      const src = readFileSync(sw, 'utf8');
      h.update(src); // changes to the worker itself count too
      const extra = Object.keys(bundle).filter((n) => n.includes('worklet')).map((n) => `./${n}`);
      writeFileSync(sw, src.replace('__BUILD_ID__', h.digest('hex').slice(0, 12)).replace('__APP_VERSION__', pkg.version).replace('__EXTRA_ASSETS__', extra.join(',')));
    },
  };
}

// Default: HTTPS with a self-signed certificate on :5180, so phones get a
// secure context (needed for tilt steering on iPhone).
// RALLY_HTTP=1: plain HTTP on :5179 (desktop browsers, no certificate warning).
const http = process.env.RALLY_HTTP === '1';

export default defineConfig({
  // Relative asset paths: works at a domain root and under /project-rally/ on GitHub Pages.
  base: './',
  build: { chunkSizeWarningLimit: 900 },
  plugins: [...(http ? [] : [basicSsl()]), stampServiceWorker()],
  server: { host: true, port: http ? 5179 : 5180, strictPort: true },
});

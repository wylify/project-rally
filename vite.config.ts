import { defineConfig, type Plugin } from 'vite';
import basicSsl from '@vitejs/plugin-basic-ssl';
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import pkg from './package.json';

// RALLY_CHANNEL=dev builds the dev channel, published under ./dev/ next to the
// release: its own saves (src/channel.ts), caches (public/sw.js) and app name,
// so both can be installed side by side. RALLY_DEV_LABEL says what it was built from.
const channel = process.env.RALLY_CHANNEL === 'dev' ? 'dev' : 'release';
const devLabel = process.env.RALLY_DEV_LABEL ?? '';
const APP_NAME = channel === 'dev' ? 'Project Rally Dev' : 'Project Rally';
const SHORT_NAME = channel === 'dev' ? 'Rally Dev' : 'Project Rally';

// The dev build's app name in the page and the install manifest.
function channelIdentity(): Plugin {
  let outDir = 'dist';
  return {
    name: 'channel-identity',
    configResolved(c) {
      outDir = resolve(c.root, c.build.outDir);
    },
    transformIndexHtml: (html) =>
      channel === 'release' ? html : html.replace('<title>Project Rally</title>', `<title>${APP_NAME}</title>`).replace('name="apple-mobile-web-app-title" content="Project Rally"', `name="apple-mobile-web-app-title" content="${SHORT_NAME}"`),
    writeBundle() {
      if (channel === 'release') return;
      const p = resolve(outDir, 'manifest.webmanifest');
      const m = JSON.parse(readFileSync(p, 'utf8'));
      writeFileSync(p, JSON.stringify({ ...m, id: './?channel=dev', name: APP_NAME, short_name: SHORT_NAME }, null, 2));
    },
  };
}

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
      const extra = Object.keys(bundle).filter((n) => /worklet|worksWorker/.test(n)).map((n) => `./${n}`);
      writeFileSync(sw, src.replace('__BUILD_ID__', h.digest('hex').slice(0, 12)).replace('__APP_VERSION__', pkg.version).replace('__EXTRA_ASSETS__', extra.join(',')).replace('__CHANNEL__', channel));
    },
  };
}

// Default: HTTPS with a self-signed certificate on :5180, so phones get a
// secure context (needed for tilt steering on iPhone).
// RALLY_HTTP=1: plain HTTP on :5179 (desktop browsers, no certificate warning).
const http = process.env.RALLY_HTTP === '1';

export default defineConfig(({ command }) => ({
  // Relative asset paths: works at a domain root and under /project-rally/ on GitHub Pages.
  base: './',
  build: { chunkSizeWarningLimit: 900 },
  define: { __CHANNEL__: JSON.stringify(channel), __DEV_LABEL__: JSON.stringify(devLabel), __TRIALS__: JSON.stringify(channel === 'dev' || command === 'serve') },
  plugins: [...(http ? [] : [basicSsl()]), stampServiceWorker(), channelIdentity()],
  server: { host: true, port: http ? 5179 : 5180, strictPort: true },
}));

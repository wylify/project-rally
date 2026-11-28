import { defineConfig } from 'vite';
import basicSsl from '@vitejs/plugin-basic-ssl';

// Default: HTTPS with a self-signed certificate on :5180, so phones get a
// secure context (needed for tilt steering on iPhone).
// RALLY_HTTP=1: plain HTTP on :5179 (desktop browsers, no certificate warning).
const http = process.env.RALLY_HTTP === '1';

export default defineConfig({
  // Relative asset paths: works at a domain root and under /project-rally/ on GitHub Pages.
  base: './',
  build: { chunkSizeWarningLimit: 900 },
  plugins: http ? [] : [basicSsl()],
  server: { host: true, port: http ? 5179 : 5180, strictPort: true },
});

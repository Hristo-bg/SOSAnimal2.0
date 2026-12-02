import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig, loadEnv } from 'vite';

export default defineConfig(({ mode, command }) => {
  const api = new URL(loadEnv(mode, '../..', 'VITE_').VITE_API_URL || 'http://localhost:3000').origin;
  // The development admin password reaches the renderer only from the dev server. A build gets an empty string.
  const devPassword = command === 'serve' ? loadEnv(mode, '../..', 'SEED_').SEED_ADMIN_PASSWORD || '' : '';
  // Vite's dev server injects inline styles and a refresh preamble. The packaged app allows only styles carrying
  // the nonce that electron/main.cjs writes in at each load.
  const dev = command === 'serve';
  const csp = [
    "default-src 'none'",
    `script-src 'self'${dev ? " 'unsafe-inline'" : ''}`,
    `style-src 'self' ${dev ? "'unsafe-inline'" : "'nonce-__CSP_NONCE__'"}`,
    "font-src 'self'",
    "img-src 'self' data: blob:",
    // The only third party: vector map styles, tiles, glyphs and sprites.
    `connect-src 'self' ${api} ${api.replace(/^http/, 'ws')} https://tiles.openfreemap.org${dev ? ' ws://localhost:5174' : ''}`,
    "worker-src 'self'",
    "base-uri 'none'",
    "form-action 'none'"
  ].join('; ');

  return {
    base: './',
    define: { __DEV_ADMIN_PASSWORD__: JSON.stringify(devPassword) },
    worker: { format: 'es' as const },
    build: {
      assetsInlineLimit: 0, // inlined data: fonts would be blocked by font-src 'self'
      chunkSizeWarningLimit: 1100, // maplibre-gl alone is about 1 MB; it is its own chunk and loads from disk
      // Libraries change rarely; keeping them apart keeps the app chunk small.
      rolldownOptions: {
        output: {
          codeSplitting: {
            groups: [
              { name: 'maplibre', test: /node_modules.maplibre-gl/ },
              { name: 'charts', test: /node_modules.(recharts|d3-|victory-)/ },
              { name: 'vendor', test: /node_modules/ }
            ]
          }
        }
      }
    },
    envDir: '../..',
    server: { port: 5174, strictPort: true },
    plugins: [
      react(),
      tailwindcss(),
      {
        name: 'csp',
        transformIndexHtml: () => [
          { tag: 'meta', attrs: { 'http-equiv': 'Content-Security-Policy', content: csp }, injectTo: 'head-prepend' as const },
          ...(dev ? [] : [{ tag: 'meta', attrs: { name: 'csp-nonce', content: '__CSP_NONCE__' }, injectTo: 'head-prepend' as const }])
        ]
      }
    ]
  };
});

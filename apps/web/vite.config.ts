import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig, loadEnv } from 'vite';

// Relative base so the built site works from any path, including GitHub Pages.
export default defineConfig(({ mode, command }) => {
  const api = new URL(loadEnv(mode, '../..', 'VITE_').VITE_API_URL || 'http://localhost:3000').origin;
  // Build only: the dev server needs inline styles and a preamble script.
  const csp = [
    "default-src 'self'",
    "script-src 'self'",
    "style-src 'self'",
    "font-src 'self'",
    "img-src 'self' data: blob:",
    `connect-src 'self' ${api} https://api.github.com https://tiles.openfreemap.org`,
    "worker-src 'self'",
    "base-uri 'none'",
    "form-action 'none'",
    "object-src 'none'"
  ].join('; ');
  return {
    base: './',
    envDir: '../..',
    worker: { format: 'es' as const },
    build: { assetsInlineLimit: 0, chunkSizeWarningLimit: 1100 },
    plugins: [
      react(),
      tailwindcss(),
      ...(command === 'build'
        ? [{ name: 'csp', transformIndexHtml: () => [{ tag: 'meta', attrs: { 'http-equiv': 'Content-Security-Policy', content: csp }, injectTo: 'head-prepend' as const }] }]
        : [])
    ]
  };
});

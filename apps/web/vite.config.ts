import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig, type Plugin } from 'vite';
import { VitePWA } from 'vite-plugin-pwa';
import packageJson from './package.json' with { type: 'json' };
import { manifest } from './src/pwa/manifest.ts';

/**
 * Content-Security-Policy for built pages. Daybook talks to no server, so
 * everything is limited to its own origin: a script injected through some
 * future bug could not load code from elsewhere or send data anywhere.
 * `wasm-unsafe-eval` lets SQLite's WebAssembly start. Styles allow inline
 * values for the UI library's positioning. The Android build (`--mode
 * android`) also allows inline scripts, because Capacitor injects its native
 * bridge into the page as one.
 */
const contentSecurityPolicy = (mode: string) =>
  [
    "default-src 'self'",
    `script-src 'self' 'wasm-unsafe-eval'${mode === 'android' ? " 'unsafe-inline'" : ''}`,
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' blob: data:",
    "media-src 'self' blob:",
    "font-src 'self'",
    "connect-src 'self'",
    "worker-src 'self' blob:",
    "manifest-src 'self'",
    "object-src 'none'",
    "base-uri 'none'",
    "form-action 'none'",
  ].join('; ');

const securityPolicy = (mode: string): Plugin => ({
  name: 'daybook-content-security-policy',
  apply: 'build',
  transformIndexHtml: () => [
    {
      tag: 'meta',
      attrs: { 'http-equiv': 'Content-Security-Policy', content: contentSecurityPolicy(mode) },
      injectTo: 'head-prepend',
    },
  ],
});

export default defineConfig(({ mode }) => ({
  // Written into backups, so a restore can say which version made them.
  define: { 'import.meta.env.APP_VERSION': JSON.stringify(packageJson.version) },
  plugins: [
    securityPolicy(mode),
    react(),
    tailwindcss(),
    VitePWA({
      // Registration happens in src/pwa/register.ts so the native Android shell can skip it.
      injectRegister: null,
      registerType: 'autoUpdate',
      includeAssets: ['favicon.ico', 'favicon.svg', 'apple-touch-icon-180x180.png'],
      manifest,
      workbox: {
        globPatterns: ['**/*.{js,css,html,svg,png,ico,woff2,wasm}'],
        // The SQLite WebAssembly module is about 1 MB; precache it so the app opens offline.
        maximumFileSizeToCacheInBytes: 5 * 1024 * 1024,
        navigateFallback: 'index.html',
        cleanupOutdatedCaches: true,
      },
      devOptions: { enabled: false },
    }),
  ],
  // sqlite-wasm loads its .wasm file relative to its own module; pre-bundling breaks that.
  optimizeDeps: { exclude: ['@sqlite.org/sqlite-wasm'] },
  server: { port: 5173, strictPort: true },
  preview: { port: 4173, strictPort: true },
  build: {
    target: 'es2022',
    sourcemap: true,
    rolldownOptions: {
      output: {
        // React and the router change far less often than the app: a chunk of
        // their own stays cached across app updates and keeps the entry small.
        codeSplitting: {
          groups: [
            {
              name: 'react',
              test: /node_modules[\\/](react|react-dom|scheduler|react-router)[\\/]/,
            },
          ],
        },
      },
    },
  },
}));

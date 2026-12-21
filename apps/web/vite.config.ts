import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { copyFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import QRCode from 'qrcode';
import { defineConfig, type Plugin } from 'vite';
import { VitePWA } from 'vite-plugin-pwa';
import packageJson from './package.json' with { type: 'json' };
import { manifest } from './src/pwa/manifest.ts';

/** Where Daybook is published. The install page links to the newest release from here. */
const REPOSITORY_URL = 'https://github.com/jeanoperario0-sketch/daybook';
const SITE_URL = 'https://jeanoperario0-sketch.github.io/daybook/';
/** A stable name, so this link always downloads the newest release. */
const LATEST_APK_URL = `${REPOSITORY_URL}/releases/latest/download/daybook.apk`;

/**
 * Fills in the install page (install/index.html): the download link, the
 * Obtainium link that keeps the app updated, the version and a QR code of the
 * page itself for people reading it on a computer.
 */
const installPage = (): Plugin => ({
  name: 'daybook-install-page',
  async transformIndexHtml(html, context) {
    if (!context.path.includes('/install/')) return html;
    const qr = await QRCode.toString(`${SITE_URL}install/`, {
      type: 'svg',
      margin: 0,
      errorCorrectionLevel: 'M',
      color: { dark: '#1e3b3fff', light: '#00000000' },
    });
    return html
      .replaceAll('%DAYBOOK_APK_URL%', LATEST_APK_URL)
      .replaceAll('%DAYBOOK_OBTAINIUM_URL%', `obtainium://add/${REPOSITORY_URL}`)
      .replaceAll('%DAYBOOK_REPO_URL%', REPOSITORY_URL)
      .replaceAll('%DAYBOOK_VERSION%', packageJson.version)
      .replace('%DAYBOOK_QR%', qr.replace('<svg', '<svg aria-hidden="true"'));
  },
});

/**
 * The build number for a version: major × 10000 + minor × 100 + patch, so
 * 1.2.3 is 10203. Android uses it as the version code, which must grow with
 * every release; android/app/build.gradle computes the same number.
 */
const buildNumber = (version: string): number => {
  const match = /^(\d+)\.(\d+)\.(\d+)$/.exec(version);
  if (!match) throw new Error(`Version ${version} is not MAJOR.MINOR.PATCH.`);
  const [major, minor, patch] = match.slice(1).map(Number) as [number, number, number];
  if (minor > 99 || patch > 99)
    throw new Error(`Version ${version}: minor and patch must be under 100.`);
  return major * 10_000 + minor * 100 + patch;
};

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

/**
 * GitHub Pages serves the site from a sub-folder: pages are not found at the
 * root, so give them a copy of the app shell as `404.html`. The app's router
 * then shows the right screen for a deep link on a first visit; later visits
 * are answered by the service worker.
 */
const pagesFallback = (): Plugin => {
  let outDir = 'dist';
  return {
    name: 'daybook-pages-fallback',
    apply: 'build',
    configResolved(config) {
      outDir = config.build.outDir;
    },
    closeBundle() {
      copyFileSync(join(outDir, 'index.html'), join(outDir, '404.html'));
    },
  };
};

export default defineConfig(({ mode }) => ({
  // The folder the site is served from: `/daybook/` on GitHub Pages (set by the
  // deploy workflow), `/` locally and inside the Android app.
  base: mode === 'android' ? '/' : (process.env['DAYBOOK_BASE'] ?? '/'),
  // Written into backups, so a restore can say which version made them.
  define: {
    'import.meta.env.APP_VERSION': JSON.stringify(packageJson.version),
    'import.meta.env.APP_BUILD': JSON.stringify(buildNumber(packageJson.version)),
  },
  plugins: [
    securityPolicy(mode),
    installPage(),
    pagesFallback(),
    react(),
    tailwindcss(),
    VitePWA({
      // Registration happens in src/pwa/register.ts so the native Android shell can skip it.
      injectRegister: null,
      // A new version waits, then src/pwa/register.ts installs it as soon as Daybook locks
      // (or earlier from UpdateNotice): never swapped under an unlocked page.
      registerType: 'prompt',
      includeAssets: ['favicon.ico', 'favicon.svg', 'apple-touch-icon-180x180.png'],
      manifest,
      workbox: {
        globPatterns: ['**/*.{js,css,html,svg,png,ico,woff2,wasm}'],
        // The SQLite WebAssembly module is about 1 MB; precache it so the app opens offline.
        maximumFileSizeToCacheInBytes: 5 * 1024 * 1024,
        navigateFallback: 'index.html',
        // The install page is its own document, not a screen of the app.
        navigateFallbackDenylist: [/\/install\//],
        cleanupOutdatedCaches: true,
        // Take control of the page on the first install, so Daybook works offline without a
        // reload. An update still waits: it activates only once Daybook locks or the person
        // chooses "Install now", and only then claims pages.
        clientsClaim: true,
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
    // No source maps in shipped builds: they would double the download and the APK's web files.
    sourcemap: false,
    rolldownOptions: {
      // The web build also ships the install page; the Android app does not need it.
      input:
        mode === 'android'
          ? { app: resolve(import.meta.dirname, 'index.html') }
          : {
              app: resolve(import.meta.dirname, 'index.html'),
              install: resolve(import.meta.dirname, 'install/index.html'),
            },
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

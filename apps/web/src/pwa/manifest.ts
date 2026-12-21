import type { ManifestOptions } from 'vite-plugin-pwa';

/** Web app manifest. Shared by the Vite build and the manifest validity test. */
export const manifest: Partial<ManifestOptions> = {
  // Relative to the manifest, so the same manifest works at the root and under /daybook/.
  id: './',
  name: 'Daybook',
  short_name: 'Daybook',
  description: 'Your journal, lists, calendar and habits in one private place.',
  lang: 'en',
  start_url: './',
  scope: './',
  display: 'standalone',
  orientation: 'any',
  theme_color: '#1e3b3f',
  background_color: '#f3f5f2',
  categories: ['productivity', 'lifestyle'],
  icons: [
    { src: 'pwa-64x64.png', sizes: '64x64', type: 'image/png' },
    { src: 'pwa-192x192.png', sizes: '192x192', type: 'image/png' },
    { src: 'pwa-512x512.png', sizes: '512x512', type: 'image/png' },
    { src: 'maskable-icon-512x512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
  ],
};

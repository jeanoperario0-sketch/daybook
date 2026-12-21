import { defineConfig, minimal2023Preset } from '@vite-pwa/assets-generator/config';

// Regenerate the PNG icons in public/ after changing public/logo.svg:
//   pnpm --filter @daybook/web exec pwa-assets-generator
export default defineConfig({
  headLinkOptions: { preset: '2023' },
  preset: {
    ...minimal2023Preset,
    maskable: { ...minimal2023Preset.maskable, resizeOptions: { background: '#1E3B3F' } },
    apple: { ...minimal2023Preset.apple, resizeOptions: { background: '#1E3B3F' } },
  },
  images: ['public/logo.svg'],
});

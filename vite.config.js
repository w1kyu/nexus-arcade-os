// Website build: multi-file, code-split, PWA with a precaching Service Worker.
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { defineConfig } from 'vite';
import { VitePWA } from 'vite-plugin-pwa';
import { appSizesPlugin, cspPlugin, defineConstants, licensesPlugin } from './scripts/vite-shared.js';

const outDir = resolve(import.meta.dirname, 'dist');

/** @param {string} file in the build */
const sha256 = (file) =>
  `sha256-${createHash('sha256')
    .update(readFileSync(resolve(outDir, file)))
    .digest('base64')}`;

export default defineConfig({
  define: defineConstants('web'),
  build: {
    target: 'es2022',
    outDir,
    emptyOutDir: true,
  },
  plugins: [
    licensesPlugin(),
    appSizesPlugin(),
    cspPlugin('web'),
    VitePWA({
      strategies: 'injectManifest',
      srcDir: 'src',
      filename: 'sw.js',
      registerType: 'prompt',
      injectRegister: false,
      includeManifestIcons: false,
      injectManifest: {
        globPatterns: ['**/*.{js,css,html,svg,png,jpg,ico,woff2,webmanifest}'],
        // Lite is a download, not part of the app shell (and is several MB).
        globIgnores: ['nexus-lite.html'],
        // The browser refuses a file with other bytes: an error page sent as 200, or index.html of the last deploy.
        // Not for pictures: the CDN of the live site compresses them again, so their bytes differ from the build.
        manifestTransforms: [
          (entries) => ({
            manifest: entries.map((entry) =>
              /\.(png|jpg)$/.test(entry.url) ? entry : { ...entry, integrity: sha256(entry.url) },
            ),
          }),
        ],
      },
      manifest: {
        name: 'Nexus Arcade OS',
        short_name: 'Nexus',
        description: 'A futuristic desktop operating system in your browser. Works offline.',
        id: '/',
        start_url: '/',
        scope: '/',
        display: 'standalone',
        background_color: '#05060d',
        theme_color: '#05060d',
        icons: [
          { src: 'icons/icon.svg', sizes: 'any', type: 'image/svg+xml' },
          { src: 'icons/icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'icons/icon-512.png', sizes: '512x512', type: 'image/png' },
          { src: 'icons/maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
    }),
  ],
});

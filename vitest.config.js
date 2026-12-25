import { defineConfig } from 'vitest/config';
import { appSizesPlugin, defineConstants, licensesPlugin } from './scripts/vite-shared.js';

export default defineConfig({
  define: defineConstants('web'),
  plugins: [licensesPlugin(), appSizesPlugin()],
  test: {
    include: ['tests/unit/**/*.test.js'],
    // Node by default (real Blob + structuredClone for IndexedDB tests).
    // DOM tests opt in with a `// @vitest-environment jsdom` comment.
    environment: 'node',
    setupFiles: ['tests/helpers/setup-unit.js'],
    // Many tests boot the whole system. On a busy computer that takes longer than the default of 5 s.
    testTimeout: 30_000,
    hookTimeout: 30_000,
    restoreMocks: true,
  },
});

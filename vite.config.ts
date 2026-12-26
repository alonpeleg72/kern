import { defineConfig } from 'vitest/config';

export default defineConfig({
  root: 'frontend',
  build: { outDir: '../dist/frontend', emptyOutDir: true, chunkSizeWarningLimit: 5000 },
  test: { root: '.', include: ['tests/**/*.test.ts'], testTimeout: 60_000 },
});

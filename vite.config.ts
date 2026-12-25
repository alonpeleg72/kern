import { defineConfig } from 'vitest/config';

export default defineConfig({
  root: 'frontend',
  define: { PACKAGE_VERSION: '"3.2.2"' }, // MathJax would otherwise look for it with eval
  build: { outDir: '../dist/frontend', emptyOutDir: true, chunkSizeWarningLimit: 5000 },
  test: { root: '.', include: ['tests/**/*.test.ts'], testTimeout: 60_000 },
});

import { defineConfig } from 'vitest/config';
import react from '@astrojs/react';
import path from 'path';

export default defineConfig({
  plugins: [react()],
  test: {
    globals: true,
    environment: 'jsdom',
    setupFiles: ['./src/test/setup.ts'],
    include: ['src/**/*.{test,spec}.{ts,tsx}'],
    exclude: ['node_modules', 'dist', '.astro'],
    coverage: {
      provider: 'v8',
      reporter: ['text', 'json', 'html'],
      exclude: ['node_modules/', 'src/test/', '**/*.d.ts', '**/*.config.*', '**/types/**'],
    },
    // Limits for a test that hangs, not for a slow machine.
    testTimeout: 30_000,
    hookTimeout: 30_000,
    // Every file starts its own jsdom, which takes longer than most tests in it, so the files run
    // side by side. They share nothing: each has its own process and module graph.
    maxWorkers: 4,
  },
  resolve: {
    alias: {
      '@': path.resolve(__dirname, './src'),
      // Virtual module that only exists inside the Astro build (see src/middleware.test.ts).
      'astro:middleware': path.resolve(__dirname, './src/test/stubs/astro-middleware.ts'),
    },
  },
});

import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  test: {
    name: 'ui',
    // Vitest's 5 s stops a slow machine, not a hung test (issue #82).
    testTimeout: 30_000,
    globals: true,
    environment: 'jsdom',
    globalSetup: ['./scripts/ensure-build.ts'],
    include: ['src/**/*.{test,spec}.{ts,tsx}', 'scripts/**/*.{test,spec}.ts'],
    exclude: ['node_modules/', 'dist/', '**/*.browser.{test,spec}.{ts,tsx}'],
  },
});

import { configDefaults, defineConfig } from 'vitest/config';

// Mutation testing covers packages/domain, apps/web services, jobs, features, ui-spec, the realtime client and the deployment config (design spec §10). One flat
// project (no `projects`) so mutator's instrumentation reaches the code; the ui jsdom tests stay out.
export default defineConfig({
  test: {
    // ship.ts is not mutated, and its e2e test makes real pushes for a minute.
    exclude: [...configDefaults.exclude, 'scripts/ship.e2e.test.ts'],
    environment: 'node',
    testTimeout: 60_000,
    setupFiles: ['plugins/vitest.setup.ts'],
    include: [
      'packages/domain/src/**/*.test.ts',
      'apps/web/src/server/**/*.test.ts',
      'apps/web/src/features/**/*.test.ts',
      // The realtime seam's hook test renders providers as JSX; the component tests (*.test.tsx) stay out.
      'apps/web/src/features/realtime-port.test.tsx',
      'apps/web/src/realtime/**/*.test.ts',
      'apps/web/src/ui-spec/**/*.test.ts',
      'apps/web/src/config/**/*.test.ts',
      'scripts/**/*.test.ts',
      'plugins/**/*.test.ts',
    ],
  },
});

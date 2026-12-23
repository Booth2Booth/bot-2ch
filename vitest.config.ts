import { configDefaults, defineConfig } from 'vitest/config';

// Plugin tests that start real child processes (node running hook.ts, sh running hooks.json, git): on a loaded machine one
// spawn alone can take seconds, so they get their own project with a generous timeout, one file at a time (issue #23).
const SPAWNING_TESTS = [
  'scripts/ship.e2e.test.ts',
  'plugins/*/scripts/hook.test.ts',
  'plugins/*/scripts/hook.e2e.test.ts',
  'plugins/bot-2ch-memory/scripts/login.e2e.test.ts',
  'plugins/bot-2ch-memory/scripts/flush-child.e2e.test.ts',
  'plugins/bot-2ch-memory/scripts/approve.e2e.test.ts',
  'plugins/bot-2ch-memory/scripts/approve-command.test.ts',
  'plugins/*/scripts/hooks-json.test.ts',
  'plugins/bot-2ch-memory/scripts/node-runs-ts.test.ts',
  'plugins/bot-2ch-memory/scripts/checkout-git.test.ts',
  'plugins/bot-2ch-memory/scripts/project.test.ts',
  'plugins/bot-2ch-memory/scripts/runtime.test.ts',
];

export default defineConfig({
  test: {
    coverage: {
      provider: 'v8',
      reporter: ['text', 'json', 'html'],
      exclude: ['**/node_modules/**', '**/dist/**', '**/*.d.ts', '**/*.config.*', '**/styled-system/**'],
    },
    projects: [
      // Each workspace package opts in by shipping its own vitest.config.ts (set `test.name`).
      'packages/*/vitest.config.ts',
      'apps/*/vitest.config.ts',
      {
        test: {
          name: 'root',
          environment: 'node',
          // Vitest's 5 s stops a slow machine, not a hung test (issue #82).
          testTimeout: 30_000,
          setupFiles: ['plugins/vitest.setup.ts'],
          include: ['tests/**/*.{test,spec}.ts', 'scripts/**/*.{test,spec}.ts', 'plugins/**/*.{test,spec}.ts'],
          exclude: [...configDefaults.exclude, ...SPAWNING_TESTS],
        },
      },
      {
        test: {
          name: 'plugins-spawn',
          environment: 'node',
          setupFiles: ['plugins/vitest.setup.ts'],
          include: SPAWNING_TESTS,
          testTimeout: 30_000,
          hookTimeout: 30_000,
          fileParallelism: false,
          // After every other project, so these child processes don't compete with the other test workers for CPU.
          sequence: { groupOrder: 1 },
        },
      },
    ],
  },
});

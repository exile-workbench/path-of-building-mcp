// The unit tests, and the built server between a client and both real engines: build first. The rules are Exile Workbench's own: loopback only, no child process left, an assertion in each test.
import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    globalSetup: ['packages/config/testing/run-id.ts'],
    setupFiles: [
      'packages/config/testing/network-guard.ts',
      'packages/config/testing/children.ts',
      'packages/config/testing/unit-layer-guard.ts',
    ],
    expect: { requireAssertions: true },
    include: ['apps/pob-mcp/**/*.test.ts', 'packages/pob/**/*.test.ts'],
    exclude: ['**/node_modules/**', '**/dist/**'],
  },
});

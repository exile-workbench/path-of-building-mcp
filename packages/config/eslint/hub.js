// The Hub page's and the kit's lint blocks (S14), spread into index.js after the overlay's: the browser globals, the page's two adapters, the kit's names and the component tests.

import { localeCompare, propertiesWithout, restrictedGlobals } from './restricted.js';

/** @returns {import('eslint').Linter.Config[]} */
export const hubBlocks = () => [
  // S14 R30: the Hub page and the kit run in a browser tab, on the Vue profile above.
  {
    files: ['apps/daemon/hub/**/*.{ts,vue}', 'packages/ui/**/*.{ts,vue}'],
    languageOptions: {
      globals: {
        window: 'readonly',
        document: 'readonly',
        location: 'readonly',
        history: 'readonly',
        localStorage: 'readonly',
        sessionStorage: 'readonly',
        WebSocket: 'readonly',
        HTMLElement: 'readonly',
        MouseEvent: 'readonly',
        Event: 'readonly',
      },
    },
  },
  // S14 R20, R24: the page's adapters: hubFetch is the page's one fetch, the bus client's backoff its one rng.
  {
    files: ['apps/daemon/hub/src/shell/api.ts', 'apps/daemon/hub/src/shell/bus.ts'],
    rules: {
      'no-restricted-properties': [
        'error',
        ...propertiesWithout('globalThis.fetch', 'Math.random'),
        localeCompare,
      ],
      'no-restricted-globals': ['error', ...restrictedGlobals.filter((g) => g.name !== 'fetch')],
    },
  },
  // S14 HS6: the kit keeps shadcn-vue's one-word component names (Button, Badge, ...).
  {
    files: ['packages/ui/src/components/**/*.vue'],
    rules: { 'vue/multi-word-component-names': 'off' },
  },
  // S14: a kit or shell test mounts small wrapper components beside the one under test.
  {
    files: ['apps/daemon/hub/**/*.test.ts', 'packages/ui/**/*.test.ts'],
    rules: { 'vue/one-component-per-file': 'off' },
  },
];

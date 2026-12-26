// The one ESLint flat config of the repo (docs/standard/tooling.md); the root eslint.config.js re-exports it.
import js from '@eslint/js';
import comments from '@eslint-community/eslint-plugin-eslint-comments';
import vitest from '@vitest/eslint-plugin';
import prettier from 'eslint-config-prettier';
import sonarjs from 'eslint-plugin-sonarjs';
import vue from 'eslint-plugin-vue';
import tseslint from 'typescript-eslint';
import vueParser from 'vue-eslint-parser';
import { fileURLToPath } from 'node:url';
import { hubBlocks } from './hub.js';
import { pobMcpBlocks } from './pob-mcp.js';
import {
  fix,
  localeCompare,
  propertiesWithout,
  restrictedGlobals,
  restrictedProperties,
} from './restricted.js';
import { restrictedSyntax } from './selectors.js';
import { unitLayerRule } from './unit-layer-rule.js';

const tsconfigRootDir = fileURLToPath(new URL('../../../', import.meta.url));

const pattern = (regex, why, how) => ({ regex, message: fix(why, how) });
const fsPattern = pattern(
  '^(node:)?fs(/promises)?$',
  'Disk access lives in the fs adapter and readFixture',
  'take the fs adapter from deps, or readFixture in a test',
);
const timersPattern = pattern(
  '^(node:)?timers(/promises)?$',
  'Timers live in the clock adapter',
  'take the clock adapter from deps',
);
const childPattern = pattern(
  '^(node:)?child_process$',
  'Child processes start in one runner',
  'use the job runner, or spawnTracked in a test',
);
const netPattern = pattern(
  '^(node:)?(http|https|http2|net|tls|dgram)$|^undici$',
  'Network access lives in one transport',
  'call the trade client',
);
const sqlitePattern = pattern(
  '^(node:)?sqlite$',
  'SQL lives in packages/store',
  'go through the store',
);
const importPatterns = (...patterns) => ['error', { patterns }];
const allImportPatterns = [fsPattern, timersPattern, childPattern, netPattern, sqlitePattern];

const baseRules = {
  '@typescript-eslint/no-floating-promises': ['error', { ignoreVoid: false }],
  '@typescript-eslint/switch-exhaustiveness-check': [
    'error',
    {
      considerDefaultExhaustiveForUnions: false,
      requireDefaultForNonUnion: true,
      allowDefaultCaseForExhaustiveSwitch: false,
    },
  ],
  '@typescript-eslint/consistent-type-assertions': ['error', { assertionStyle: 'never' }],
  '@typescript-eslint/consistent-type-definitions': ['error', 'type'],
  '@typescript-eslint/strict-boolean-expressions': [
    'error',
    {
      allowString: false,
      allowNumber: false,
      allowNullableObject: true,
      allowNullableBoolean: false,
      allowNullableString: false,
      allowNullableNumber: false,
      allowNullableEnum: false,
      allowAny: false,
    },
  ],
  '@typescript-eslint/prefer-nullish-coalescing': 'error',
  '@typescript-eslint/promise-function-async': 'error',
  '@typescript-eslint/require-array-sort-compare': ['error', { ignoreStringArrays: true }],
  '@typescript-eslint/method-signature-style': ['error', 'property'],
  '@typescript-eslint/no-import-type-side-effects': 'error',
  '@typescript-eslint/array-type': ['error', { default: 'array', readonly: 'array' }],
  '@typescript-eslint/prefer-readonly': 'error',
  '@typescript-eslint/max-params': ['error', { max: 3 }],
  '@typescript-eslint/naming-convention': [
    'error',
    { selector: 'default', format: ['camelCase'], leadingUnderscore: 'allow' },
    {
      selector: 'variable',
      modifiers: ['const'],
      format: ['camelCase', 'UPPER_CASE', 'PascalCase'],
    },
    { selector: 'variable', modifiers: ['destructured'], format: null },
    { selector: 'typeLike', format: ['PascalCase'] },
    { selector: 'objectLiteralProperty', format: null },
    { selector: 'import', format: null },
  ],
  eqeqeq: ['error', 'always'],
  radix: 'error',
  'no-console': 'error',
  'no-param-reassign': ['error', { props: true }],
  'prefer-const': 'error',
  'no-implicit-coercion': 'error',
  'preserve-caught-error': ['error', { requireCatchParameter: true }],
  'no-warning-comments': ['error', { terms: ['todo', 'fixme', 'xxx', 'hack'], location: 'start' }],
  'max-lines': ['error', { max: 400, skipBlankLines: true, skipComments: true }],
  'max-lines-per-function': ['error', { max: 60, skipBlankLines: true, skipComments: true }],
  'no-restricted-exports': [
    'error',
    {
      restrictDefaultExports: {
        direct: true,
        named: true,
        defaultFrom: true,
        namedFrom: true,
        namespaceFrom: true,
      },
    },
  ],
  'no-restricted-properties': ['error', ...restrictedProperties, localeCompare],
  'no-restricted-globals': ['error', ...restrictedGlobals],
  'no-restricted-imports': importPatterns(...allImportPatterns),
  'sonarjs/cognitive-complexity': ['error', 15],
  'sonarjs/file-header': ['error', { headerFormat: '^\\/\\/ \\S', isRegularExpression: true }],
  'sonarjs/no-commented-code': 'error',
  'sonarjs/todo-tag': 'off', // no-warning-comments owns it
  'sonarjs/fixme-tag': 'off', // no-warning-comments owns it
  'sonarjs/no-selector-parameter': 'off', // TS-SHAPE-8 is stricter
  'sonarjs/pseudo-random': 'off', // TS-ASYNC-16
  'sonarjs/assertions-in-tests': 'off', // TS-TEST-7
  'sonarjs/no-exclusive-tests': 'off', // the vitest plugin owns it
  'sonarjs/no-skipped-tests': 'off', // the vitest plugin owns it
  'sonarjs/no-unused-vars': 'off', // typescript-eslint owns it
  'sonarjs/unused-import': 'off', // typescript-eslint owns it
  'sonarjs/deprecation': 'off', // typescript-eslint owns it
  'vue/block-lang': ['error', { script: { lang: 'ts' } }],
  'vue/component-api-style': ['error', ['script-setup']],
  'vue/define-props-declaration': ['error', 'type-based'],
  'vue/define-emits-declaration': ['error', 'type-based'],
  'vue/require-typed-ref': 'error',
  '@eslint-community/eslint-comments/require-description': ['error', { ignore: [] }],
  '@eslint-community/eslint-comments/no-unlimited-disable': 'error',
};

const without = (patterns, ...dropped) => patterns.filter((p) => !dropped.includes(p));
/** A block lifting the named import bans on a file group: the comment beside it says why. */
const allowImports = (files, ...lifted) => ({
  files,
  rules: { 'no-restricted-imports': importPatterns(...without(allImportPatterns, ...lifted)) },
});
// The rules of the files that may call the one fetch and the network modules themselves (TS-ASYNC-7).
const ownFetch = {
  'no-restricted-properties': ['error', ...propertiesWithout('globalThis.fetch'), localeCompare],
  'no-restricted-globals': ['error', ...restrictedGlobals.filter((g) => g.name !== 'fetch')],
  'no-restricted-imports': importPatterns(...without(allImportPatterns, netPattern)),
};

export default tseslint.config(
  // .superpowers/: local orchestration notes and scripts (gitignored), not product files (as in .prettierignore).
  // private/: a nested repo with its own gate, ignored by .git/info/exclude.
  // vendor/ and .build/: the upstream trees and their patched copies (S6 R1); ESLint reads no .gitignore (D12).
  {
    ignores: [
      '**/dist/**',
      '**/generated/**',
      'node_modules/**',
      '.superpowers/**',
      'vendor/**',
      '.build/**',
      'native/target/**',
      'private/**',
      // WXT's build output and generated types (S32 R5).
      'apps/browser-ext/.output/**',
      'apps/browser-ext/.wxt/**',
    ],
  },
  js.configs.recommended,
  ...tseslint.configs.strictTypeChecked,
  sonarjs.configs.recommended,
  ...vue.configs['flat/recommended-error'],
  {
    plugins: { '@eslint-community/eslint-comments': comments },
    linterOptions: { reportUnusedDisableDirectives: 'error', reportUnusedInlineConfigs: 'error' },
    languageOptions: {
      parserOptions: { projectService: true, tsconfigRootDir, extraFileExtensions: ['.vue'] },
    },
    rules: baseRules,
  },
  // no-restricted-syntax: every file group's setting lives in selectors.js.
  ...restrictedSyntax,
  {
    files: ['**/*.vue'],
    languageOptions: { parser: vueParser, parserOptions: { parser: tseslint.parser } },
    rules: {
      'no-restricted-exports': 'off', // the tool needs a default export
      'sonarjs/file-header': 'off', // VUE exemption
      'no-restricted-properties': ['error', ...restrictedProperties], // VUE exemption: localeCompare
    },
  },
  {
    files: ['**/*.test.ts', '**/*.test-d.ts'],
    plugins: { vitest, local: { rules: { 'unit-layer-io': unitLayerRule } } },
    rules: {
      'max-lines-per-function': 'off', // a describe block is long by nature
      'sonarjs/no-floating-point-equality': 'off', // specs pin doubles bit-exact (toBe = Object.is)
      'local/unit-layer-io': 'error', // TS-TEST-22: a @layer unit file touches no timer, child, network or disk
      'vitest/no-focused-tests': 'error',
      'vitest/no-disabled-tests': 'error',
      'vitest/no-restricted-matchers': [
        'error',
        {
          'not.toThrow': fix(
            'Code with a catch-all never throws, so the test cannot fail',
            'assert the observable effect',
          ),
          'not.toThrowError': fix(
            'Code with a catch-all never throws, so the test cannot fail',
            'assert the observable effect',
          ),
        },
      ],
    },
  },
  {
    files: ['apps/daemon/src/modules/**'],
    rules: { 'sonarjs/cognitive-complexity': ['error', 5] }, // TS-MOD-17
  },
  {
    files: ['packages/pricing/src/walk/**/*.ts', 'packages/pricing/src/liquidity/noise-batch.ts'],
    // S4's RunState is the run's one mutable record: its fields change through `state`.
    rules: {
      'no-param-reassign': ['error', { props: true, ignorePropertyModificationsFor: ['state'] }],
    },
  },
  {
    // WXT reads each entry point's default export (S32 R1).
    files: ['**/*.config.{ts,js}', 'apps/browser-ext/src/entrypoints/**/*.ts'],
    rules: { 'no-restricted-exports': 'off' }, // the tool needs a default export
  },
  {
    files: ['apps/*/src/adapters/clock.ts', 'apps/daemon/hub/src/adapters/clock.ts'],
    rules: {
      'no-restricted-properties': [
        'error',
        ...propertiesWithout(
          'Date.now',
          'performance.now',
          'process.hrtime',
          'globalThis.setTimeout',
          'globalThis.setInterval',
          'globalThis.setImmediate',
          'Math.random',
        ),
        localeCompare,
      ],
      'no-restricted-globals': ['error', ...restrictedGlobals.filter((g) => g.name === 'fetch')],
      'no-restricted-imports': importPatterns(...without(allImportPatterns, timersPattern)),
    }, // the one clock and rng adapter
  },
  allowImports(
    [
      'apps/*/src/adapters/fs.ts',
      'packages/config/testing/fixtures.ts',
      'packages/config/testing/browser-profiles.ts',
    ],
    fsPattern,
  ), // the fs adapter, the fixture helper and the e2e drivers' temp profile sweep
  {
    files: ['packages/contracts/src/json.ts'],
    rules: {
      'no-restricted-properties': ['error', ...propertiesWithout('JSON.parse'), localeCompare],
    }, // the one home of JSON.parse
  },
  allowImports(
    [
      'packages/config/testing/children.test.ts',
      'packages/config/testing/unit-layer-guard.test.ts',
    ],
    fsPattern,
  ), // writes the nested suite's temp files
  allowImports(
    [
      'packages/price-panel/src/adapter-boundary.test.ts',
      'packages/price-panel/src/panel-sources.test.ts',
    ],
    fsPattern,
  ), // S21 AC2, AC26: the package's source scans read the package, the PoE2 mount and the EE2 patches
  allowImports(['packages/config/testing/children.ts'], childPattern), // the one test-side child runner
  allowImports(['packages/config/testing/network-guard.ts'], netPattern), // the guard patches net itself
  allowImports(['packages/config/testing/unit-layer-guard.ts'], timersPattern), // TS-TEST-22: the unit-layer guard wraps the timers modules itself
  {
    files: ['packages/config/testing/loopback.ts'],
    rules: {
      'no-restricted-globals': ['error', ...restrictedGlobals.filter((g) => g.name !== 'fetch')],
    }, // TS-ASYNC-7: tests reach the servers they start through this one loopback fetch, so no test file needs its own exemption
  },
  allowImports(['packages/config/fitness/fixtures/depcruise-rules/**/list.ts'], childPattern), // S24 AC13f: the planted child_process import auto-switch-starts-no-process must catch
  allowImports(['packages/config/fitness/fixtures/grading-imports-https/**'], netPattern), // S18 AC27: the planted node:https import grading-no-network must catch
  {
    files: ['packages/trade/src/http/**'],
    rules: ownFetch, // TS-ASYNC-7, -8, -9: the trade http helper is the one network path (S3 R24), its tests serve on loopback
  },
  // S6: the overlay main starts the daemon and reads its files, the build copies and patches the vendor
  // trees. Before X34's block: network is lifted only on its paths, which keep their own list.
  allowImports(['apps/overlay/src/main/**', 'apps/overlay/build/**'], fsPattern, childPattern),
  {
    files: [
      'apps/overlay/src/main/daemon-client/**',
      'apps/overlay/src/poe2-panel/poe2-adapter.ts',
    ],
    rules: ownFetch, // S3 R24, X34: the overlay's loopback daemon client and the PoE2 adapter's main-origin fetch (S21 R3; S17 R27: EE2 reads go through the client)
  },
  ...[hubBlocks(), pobMcpBlocks()].flat(),
  // S6: the e2e and patch tests serve a fake daemon on loopback and build a patched tree.
  allowImports(['apps/overlay/test/**'], fsPattern, childPattern, netPattern),
  {
    // S32 R16, Task 13: the extension's two composition roots hand the page's fetch and the wall clock to the units
    // they wire (the daemon client, a pending pairing's expiry); every other extension file takes them from deps.
    files: [
      'apps/browser-ext/src/entrypoints/popup/main.ts',
      'apps/browser-ext/src/entrypoints/background.ts',
    ],
    rules: {
      'no-restricted-properties': [
        'error',
        ...propertiesWithout('globalThis.fetch', 'Date.now'),
        localeCompare,
      ],
    },
  },
  {
    // S32 R12, AC13: the worker's dropped-event lines go to the service worker's console at debug level, nothing else.
    files: ['apps/browser-ext/src/entrypoints/background.ts'],
    rules: { 'no-console': ['error', { allow: ['debug'] }] },
  },
  // S32 R19: the extension's e2e harness owns its temp profiles and serves the mapped pages on loopback.
  allowImports(['apps/browser-ext/test/**'], fsPattern, netPattern),
  {
    // S32 Task 3: the probe's plain MV3 stub worker registers its listeners at load (MV3) on the chrome global.
    files: ['apps/browser-ext/test/probe/stub-ext/*.js'],
    languageOptions: { globals: { chrome: 'readonly' } },
    rules: { 'no-restricted-syntax': 'off' },
  },
  // The overlay simulator starts and ends its own processes, owns temp folders, talks to them on loopback.
  allowImports(['apps/overlay/sim/**'], fsPattern, childPattern, netPattern),
  allowImports(['packages/game-data/build/**'], fsPattern), // S6 R14: esbuild writes the EE2 core bundle beside its key
  allowImports(['apps/browser-ext/build/game-data/run.ts'], fsPattern), // S33 R20: the game-data step's one composition root reads the inputs and writes public/data
  // S23 R4, S6 R14 amendment (11.12.2026): the APT and EE2 bundle steps patch their own vendor copies with git
  // (patched-tree.ts), as build-vendor.mjs does for .build/; APT's step also runs APT's index writer.
  allowImports(
    ['packages/game-data/build/ensure-apt-bundle.ts', 'packages/game-data/build/patched-tree.ts'],
    fsPattern,
    childPattern,
  ),
  {
    files: [
      'apps/overlay/build/**',
      'scripts/vendor-*.mjs',
      'scripts/rebase-poe2-corpus.mjs',
      'scripts/pack-installer.mjs',
    ],
    rules: { 'sonarjs/no-os-command-from-path': 'off' }, // S6 R1, S38: the vendor tools and the pack run the developer's git (and dotnet) from PATH
  },
  {
    files: ['scripts/**'],
    rules: {
      'no-console': 'off',
      'no-restricted-properties': [
        'error',
        ...restrictedProperties.filter((r) => r.property !== 'exit'),
        localeCompare,
      ],
    }, // CLI output
  },
  // S6: vendor-sync runs git on the submodules, gen-poe2-tiers reads the PoB2 tree and writes the tier files,
  // gen-poe2-supplement reads EE2's tables and writes the rows they lack, gen-ext-items reads raw exports.
  allowImports(
    [
      'scripts/vendor-sync.mjs',
      'scripts/gen-*.mjs',
      'scripts/vendor-update.mjs',
      'scripts/rebase-poe2-corpus.mjs',
    ],
    fsPattern,
    childPattern,
  ),
  // S38: the pack copies and reads the built files, runs the builds, cargo and vpk, and smokes the packed daemon on loopback.
  allowImports(
    ['scripts/pack-installer.mjs', 'scripts/pack/**'],
    fsPattern,
    childPattern,
    netPattern,
  ),
  // S38 R20 to R24: the user's own copy: its folders change places, the program is closed and opened, its shortcut written.
  allowImports(['scripts/live/**'], fsPattern, childPattern),
  // S16 R47 to R49: the builds write what they read beside their output; the tests plant small repos.
  allowImports(
    ['scripts/build-inputs.mjs', 'scripts/{build-inputs,start-overlay,start-daemon,land}.test.ts'],
    fsPattern,
  ),
  // The stamp check reads the derived files and the submodules' git files, a part's repository is laid out in a temp folder.
  allowImports(['scripts/{check-vendor-stamps,third-party}.mjs', 'scripts/parts/**'], fsPattern),
  // TS-SHAPE-24: the duplication scan runs jscpd and reads the committed baseline's clone count.
  allowImports(['scripts/duplication-scan.mjs'], fsPattern, childPattern),
  // The pob corpus tool reads builds and writes expected numbers, one child per build: PoB keeps its state in the process.
  allowImports(['tools/pob-corpus/src/{main,measure}.ts'], fsPattern, childPattern),
  // S40 R1: the engine child and its Lua host read PoB's checkout and their own Lua files. The e2e tests read the corpus,
  // plant temp folders and watch what PoB writes.
  allowImports(['packages/pob/{src/engine/{child,lua-host{,.e2e.test}},test/**/*}.ts'], fsPattern),
  // The disk calls of the hosts of Path of Building, and what a build puts beside one.
  allowImports(['packages/pob/{src/host/disk,build/engine-files}.ts'], fsPattern),
  // S40 R1: the one place that starts an engine.
  allowImports(['packages/pob/src/engine/node-process.ts'], childPattern),
  // S39 AC16: the local grade's composition root reads the two files it is given and the built item tables.
  allowImports(['tools/vision-grade/src/main.ts'], fsPattern),
  {
    files: ['**/*.js', '**/*.cjs'],
    ...tseslint.configs.disableTypeChecked,
  },
  {
    files: ['**/*.js'],
    languageOptions: { globals: { URL: 'readonly' } },
  },
  {
    files: ['**/*.cjs'],
    languageOptions: {
      sourceType: 'commonjs',
      globals: { module: 'writable', require: 'readonly' },
    },
  },
  {
    files: ['eslint.config.js', 'packages/config/eslint/**', 'packages/config/depcruise.cjs'],
    rules: { 'no-restricted-exports': 'off' }, // tool config files: the tool needs a default export
  },
  prettier,
  { rules: { curly: ['error', 'all'] } },
);

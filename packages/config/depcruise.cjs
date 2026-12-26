// dependency-cruiser rules of the standard (docs/standard/tooling.md); the gate passes --config packages/config/depcruise.cjs.
const M = '^apps/daemon/src/modules/';

const rule = (name, comment, edge) => ({ name, comment, severity: 'error', ...edge });

module.exports = {
  forbidden: [
    rule(
      'no-circular',
      'A cycle hands one side an unfinished module. Fix: move the shared part to a third file.',
      { from: {}, to: { circular: true } },
    ),
    rule(
      'module-only-through-index',
      'A module reaches another module only through its index.ts. Fix: import from that module index.',
      {
        from: { path: `${M}([^/]+)/` },
        to: { path: `${M}[^/]+/`, pathNot: [`${M}$1/`, `${M}[^/]+/index\\.ts$`] },
      },
    ),
    rule(
      'outside-only-through-index',
      'Code outside the modules reaches a module only through its index.ts. Fix: import from the module index.',
      { from: { pathNot: M }, to: { path: `${M}[^/]+/`, pathNot: `${M}[^/]+/index\\.ts$` } },
    ),
    rule(
      'module-imports-module-types-only',
      'A module imports only types from another module. Fix: use import type, or reach it through ctx.',
      {
        from: { path: `${M}([^/]+)/` },
        to: {
          path: `${M}[^/]+/index\\.ts$`,
          pathNot: `${M}$1/`,
          dependencyTypesNot: ['type-only'],
        },
      },
    ),
    rule(
      'packages-not-apps',
      'Packages never import apps. Fix: move the shared code into a package.',
      { from: { path: '^packages/' }, to: { path: '^apps/' } },
    ),
    rule(
      'no-app-to-app',
      'An app never imports another app. Fix: move the shared code into a package.',
      { from: { path: '^apps/([^/]+)/' }, to: { path: '^apps/', pathNot: '^apps/$1/' } },
    ),
    rule(
      'no-relative-cross-package',
      'A relative path across packages bypasses the package exports. Fix: import the package by name.',
      {
        from: { path: '^((apps|packages)/[^/]+)/' },
        to: { path: '^(apps|packages)/', pathNot: '^$1/', dependencyTypes: ['local'] },
      },
    ),
    rule(
      'contracts-is-a-leaf',
      'packages/contracts imports no other package. Fix: move the type into contracts or drop the import.',
      {
        // Tests and the fixtures folder may import the shared testing helpers, production code stays a leaf.
        from: {
          path: '^packages/contracts/',
          pathNot: ['\\.test\\.ts$', '^packages/contracts/fixtures/'],
        },
        to: { path: '^packages/', pathNot: '^packages/contracts/' },
      },
    ),
    rule(
      'domain-packages-not-store',
      'Domain packages stay free of storage. Fix: take the data through deps from the module.',
      {
        from: { path: '^packages/(trade|pricing|game-data|vision)/' },
        to: { path: '^packages/store/' },
      },
    ),
    rule(
      'pricing-imports-contracts-and-config-only',
      'packages/pricing imports only packages/contracts and packages/config (S4). Fix: take the data through deps from the module.',
      {
        from: { path: '^packages/pricing/' },
        to: { path: '^packages/', pathNot: '^packages/(pricing|contracts|config)/' },
      },
    ),
    // S40: the pob package takes the clock, the files and the process start through deps.
    rule(
      'pob-imports-contracts-and-config-only',
      'packages/pob imports only packages/contracts and packages/config (S40). Fix: take it through deps from the daemon module.',
      {
        from: { path: '^packages/pob/' },
        to: { path: '^packages/', pathNot: '^packages/(pob|contracts|config)/' },
      },
    ),
    rule(
      'own-transport-only-through-barrel',
      'A second transport sends past the bank: compose.ts builds the one of each host (S3 R24). Fix: import createOwnTransport from @exile-workbench/trade in compose.ts only.',
      {
        from: { pathNot: ['^packages/trade/src/index\\.ts$', '^packages/trade/src/http/'] },
        to: { path: '^packages/trade/src/http/(own|ninja)\\.ts$' },
      },
    ),
    // S32 R1: the extension's source runs in the browser and bundles only contracts, WXT and its own files.
    rule(
      'browser-ext-imports-contracts-and-wxt-only',
      'The browser extension imports only @exile-workbench/contracts, wxt and its own files (S32 R1). Fix: move the code into contracts or the extension, or take it from the worker by a message.',
      {
        from: { path: '^apps/browser-ext/src/', pathNot: '\\.test\\.ts$' },
        to: {
          pathNot: [
            '^apps/browser-ext/src/',
            '^packages/contracts/',
            '(^|/)node_modules/(wxt|@wxt-dev/[^/]+)/',
            '^@exile-workbench/contracts$',
          ],
        },
      },
    ),
    rule(
      'browser-ext-no-node-builtin',
      'The browser extension runs in Chrome, where no Node built-in exists (S32 R1). Fix: use the web platform API.',
      {
        from: { path: '^apps/browser-ext/src/', pathNot: '\\.test\\.ts$' },
        to: { dependencyTypes: ['core'] },
      },
    ),
    // S24 R19, R22 (24.12.2026): the poll runs every 5 s while he plays, and one verbose tasklist took 5 to 28 s.
    rule(
      'auto-switch-starts-no-process',
      'The auto-switch poll starts no process, not even through a file it imports (S24 R22). Fix: read Windows in process (apps/overlay/src/adapters/open-windows.ts).',
      {
        from: {
          path: '^apps/overlay/src/(main/game-choice/auto-switch|adapters/open-windows)\\.ts$',
        },
        to: { path: '^(node:)?child_process$', reachable: true },
      },
    ),
    rule('sql-only-in-store', 'SQL lives in packages/store only. Fix: go through the store API.', {
      from: { pathNot: '^packages/store/' },
      to: { path: '(^|/)node_modules/(kysely|better-sqlite3)/|^(node:)?sqlite$' },
    }),
    // S11 R3: the PostgreSQL driver only behind the export tool's PG port. `^pg$` catches an import pnpm leaves unresolved outside tools/export-pg.
    rule(
      'pg-only-in-export-pg',
      'The PostgreSQL driver lives in tools/export-pg/src/pg only. Fix: go through its PG port.',
      {
        from: { pathNot: '^tools/export-pg/src/pg/' },
        to: { path: '(^|/)node_modules/(pg|pg-[a-z-]+|pgpass)/|^pg$' },
      },
    ),
    // S18 R28: DuckDB only behind the store's open.ts folder, the grading code only in the grading child, and no network there.
    // `^@duckdb/node-api$` and `^@exile-workbench/store/duckdb$` catch an import left unresolved (the fitness fixtures).
    rule(
      'duckdb-only-in-store-duckdb',
      'DuckDB lives in packages/store/src/duckdb only. Fix: take a GradingDb from openDuckDb.',
      {
        from: { pathNot: '^packages/store/src/duckdb/' },
        to: { path: '(^|/)node_modules/@duckdb/|^@duckdb/node-api$' },
      },
    ),
    rule(
      'grading-store-only-in-grading-worker',
      'The DuckDB and Parquet store code runs only in the grading child, never on a live path. Fix: import @exile-workbench/store/duckdb from apps/daemon/src/modules/grading/worker only.',
      {
        // R28: the store's own grading folders reach each other, never its barrel src/index.ts.
        from: {
          pathNot: [
            '^apps/daemon/src/modules/grading/worker/',
            '^packages/store/src/(duckdb|parquet)/',
          ],
        },
        to: { path: '^packages/store/src/(duckdb|parquet)/|^@exile-workbench/store/duckdb$' },
      },
    ),
    rule(
      'grading-no-network',
      'Grading sends no request (S18 CR9). Fix: read the archive and the snapshot only.',
      {
        from: {
          path: '^(apps/daemon/src/modules/grading/|packages/store/src/(duckdb|parquet)/|packages/pricing/src/grading/)',
        },
        to: {
          path: '^@exile-workbench/trade$|^packages/trade/|^(node:)?(net|http|https)$|(^|/)node_modules/undici/',
        },
      },
    ),
    rule(
      'store-kysely-in-query-folders',
      'Kysely lives in the store query folders (meta, pricing, trade, ninja, jobs, shop-watch, market-watch, sales-watch, scanner, stash, agent, builds), the generated types and codegen-schema.ts. Fix: move the query into its module folder.',
      {
        from: {
          path: '^packages/store/src/',
          pathNot: [
            '^packages/store/src/(meta|pricing|trade|ninja|jobs|shop-watch|market-watch|sales-watch|scanner|stash|agent|builds|generated)/',
            '^packages/store/src/codegen-schema\\.ts$',
          ],
        },
        to: { path: '(^|/)node_modules/kysely/' },
      },
    ),
    // S12b AC25 (E5): market-watch reads another module's rows through that module's API, never its store folder.
    rule(
      'store-folder-own-module',
      'The market-watch store folder reads no other module store folder. Fix: take the rows through that module store API in the daemon.',
      {
        from: { path: '^packages/store/src/market-watch/' },
        to: { path: '^packages/store/src/(meta|pricing|trade|ninja|jobs|shop-watch)/' },
      },
    ),
    rule(
      'store-folder-own-module',
      'The market-watch module reaches the store only through its barrel. Fix: import from @exile-workbench/store.',
      {
        from: { path: '^apps/daemon/src/modules/market-watch/' },
        to: { path: '^packages/store/src/', pathNot: '^packages/store/src/index\\.ts$' },
      },
    ),
    rule(
      'store-row-types-stay-in-store',
      'Generated row types stay inside the store. Fix: map rows to contract types in the store.',
      { from: { pathNot: '^packages/store/' }, to: { path: '^packages/store/src/generated/' } },
    ),
    rule(
      'no-dist-import',
      'Internal packages resolve to source so the import graph stays true. Fix: import the package by name.',
      {
        from: { path: '^(apps|packages)/' },
        to: { path: '/dist/', pathNot: '(^|/)node_modules/' },
      },
    ),
    rule(
      'not-to-test',
      'Production code never imports a test file. Fix: move the helper out of the test file.',
      { from: { pathNot: '\\.test\\.ts$' }, to: { path: '\\.test\\.ts$' } },
    ),
    rule(
      'testing-helpers-not-in-production',
      'Production code never imports packages/config/testing: loopbackFetch there is an unrestricted fetch. Fix: take the http adapter from deps.',
      {
        // The test side: test files and folders, test kits and fakes, the lint rules, the gate and the vitest config.
        from: {
          pathNot: [
            '\\.test\\.ts$',
            '/test/',
            '/testing/',
            '\\.(testing|testkit)\\.ts$',
            '-fakes\\.ts$',
            '/fixtures/',
            '/bench/',
            '^apps/overlay/build/fake-vendor\\.ts$',
            '^packages/config/eslint/',
            '^scripts/',
            '^vitest\\.config\\.ts$',
          ],
        },
        to: { path: '^packages/config/testing/' },
      },
    ),
    rule(
      'one-library-per-job',
      'One library per job. Fix: use the library the repo already uses for this job.',
      {
        from: {},
        to: {
          path: '(^|/)node_modules/(axios|got|node-fetch|yup|joi|valibot|superstruct|io-ts|ajv|winston|bunyan|moment|lodash|inversify|tsyringe|awilix|neverthrow|effect)/',
        },
      },
    ),
    rule(
      'not-to-unresolvable',
      'An import that does not resolve breaks at run time. Fix: add the dependency or correct the path.',
      { from: {}, to: { couldNotResolve: true } },
    ),
  ],
  options: {
    // A package's own build output (dist/) is generated: an edge into it stays (no-dist-import judges
    // it), its own imports are not followed. Anchored, so a dependency's node_modules/<pkg>/dist/ stays.
    doNotFollow: { path: ['node_modules', '^(apps|packages)/[^/]+/dist/'] },
    // The fitness tests' planted trees break rules on purpose. They are cruised on their own.
    // vendor/ and .build/ are the upstream trees and their patched copies, apps/overlay/dist/ their build (S6 R1).
    // apps/daemon/hub/dist/ is the Hub's Vite build (S14 R29), which the vitest globalSetup's daemon build writes:
    // its code-split chunks import each other by relative path, generated output with no source rule to judge.
    // .git/ and native/target/ (git's store, cargo's build) hold no TS or JS: walking them in a main checkout only costs time.
    exclude: {
      path: [
        '^packages/config/fitness/fixtures/',
        '^vendor/',
        '^\\.build/',
        // S23 R4: the APT bundle's own patched copy of vendor/apt, an upstream tree like vendor/.
        '^packages/game-data/generated/',
        '^apps/overlay/dist/',
        '^apps/daemon/hub/dist/',
        // WXT's build output and generated types (S32 R5): the gate's parallel extension build deletes and rewrites
        // them while the cruise walks the tree, so a walk that reads them answers ENOENT (did-not-run).
        '^apps/browser-ext/\\.output/',
        '^apps/browser-ext/\\.wxt/',
        '^\\.git/',
        '^native/target/',
        // Its own git repo with its own gate, ignored here by .git/info/exclude.
        '^private/',
        // Plan and review scratch: its scripts may import a worktree by an absolute path the cruiser cannot open.
        '^\\.superpowers/',
      ],
    },
    tsPreCompilationDeps: true,
    tsConfig: { fileName: 'tsconfig.json' },
    // An exports map with only conditional entries (vitest, @vitest/eslint-plugin) resolves only
    // when the conditions are named: enhanced-resolve matches none by default.
    enhancedResolveOptions: {
      exportsFields: ['exports'],
      conditionNames: ['import', 'require', 'node', 'default', 'types'],
    },
  },
};

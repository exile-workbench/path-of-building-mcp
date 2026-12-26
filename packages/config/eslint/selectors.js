// Restricted-syntax lists of the standard (docs/standard/tooling.md), composed per file group: no-restricted-syntax takes one array per file.

const TOP =
  ':matches(Program > VariableDeclaration, Program > ExportNamedDeclaration > VariableDeclaration) > VariableDeclarator';
const BOOL = "[typeAnnotation.typeAnnotation.type='TSBooleanKeyword']";
const BRANDS = 'LeagueId|QueryId|ListingId|CurrencyId|ItemHash|Chaos|Divine';
const BRAND_SELECTOR = "CallExpression[callee.property.name='brand']";

const entry = (selector, message) => ({ selector, message });

const COMPUTED_IMPORT = "ImportExpression[source.type!='Literal']";

const importExport = [
  entry(
    COMPUTED_IMPORT,
    'A computed import() path hides the dependency from the import graph and from test selection. Fix: import a literal path.',
  ),
  entry(
    'ExportAllDeclaration',
    'export * hides what a module exposes. Fix: export each name explicitly.',
  ),
];

const reExport = [
  entry(
    'ExportNamedDeclaration:not([declaration])',
    'Only index.ts re-exports or lists exports, so a public surface has one home. Fix: export at the declaration, or move the list to index.ts.',
  ),
];

const moduleState = [
  entry(
    ":matches(Program, Program > ExportNamedDeclaration) > VariableDeclaration[kind='let']",
    'Module-level let is shared mutable state across calls. Fix: keep state inside createX(deps) or pass it in.',
  ),
  entry(
    `${TOP}[init.type='NewExpression']`,
    'A module-level instance is shared mutable state. Fix: create it inside createX(deps).',
  ),
  entry(
    `${TOP}[init.type=/^(ObjectExpression|ArrayExpression)$/]`,
    'A module-level object or array is shared mutable state. Fix: add as const, or build it inside a function.',
  ),
  entry(
    `${TOP} > TSSatisfiesExpression.init[expression.type=/^(ObjectExpression|ArrayExpression)$/]`,
    'A module-level object or array is shared mutable state. Fix: add as const, or build it inside a function.',
  ),
];

const moduleLoad = [
  entry(
    'Program > ExpressionStatement[expression.type=/^(CallExpression|AwaitExpression)$/]',
    'Work at module load runs on import and once per process. Fix: move it into a function the entry calls.',
  ),
  entry(
    `${TOP}[init.type=/^(CallExpression|AwaitExpression)$/]:not([init.callee.name=/^(defineModule|Symbol)$/]):not(:has(MemberExpression > Identifier.object[name=/^(z|Object)$/]))`,
    'A call at module load runs on import and once per process. Fix: move it into a function the entry calls.',
  ),
];

const boolParam = (owner) =>
  entry(
    `${owner} > Identifier.params${BOOL}`,
    'A boolean parameter hides its meaning at the call site. Fix: take an options object or two functions.',
  );

const shape = [
  entry(
    'IfStatement > IfStatement.alternate > IfStatement.alternate > IfStatement.alternate',
    'An if-chain of four branches is a hidden switch. Fix: use a switch or a lookup table.',
  ),
  entry(
    'IfStatement > IfStatement.alternate > IfStatement.alternate > BlockStatement.alternate',
    'An if-chain of four branches is a hidden switch. Fix: use a switch or a lookup table.',
  ),
  boolParam("MethodDefinition[kind!='set'] > FunctionExpression"),
  boolParam('FunctionDeclaration'),
  boolParam('ArrowFunctionExpression'),
  boolParam('FunctionExpression'),
  boolParam(
    ':matches(TSFunctionType, TSMethodSignature, TSDeclareFunction, TSCallSignatureDeclaration)',
  ),
  entry(
    "AssignmentPattern[right.type='Literal'][right.raw=/^(true|false)$/]",
    'A boolean default hides its meaning at the call site. Fix: take an options object or two functions.',
  ),
  entry(
    "TSTypeAliasDeclaration[id.name='Result']",
    'Result has one home in packages/contracts. Fix: import Result from @exile-workbench/contracts.',
  ),
  entry(
    "NewExpression[callee.name='Date'][arguments.length=0]",
    'Wall clock in code makes tests time-dependent. Fix: take the clock adapter from deps.',
  ),
  entry(
    "CallExpression[callee.name='Date']",
    'Wall clock in code makes tests time-dependent. Fix: take the clock adapter from deps.',
  ),
  entry(
    'Literal[value=/pathofexile\\.com/]',
    'The GGG host is reached only through the trade transport. Fix: call the trade client.',
  ),
  entry(
    'TemplateElement[value.raw=/pathofexile\\.com/]',
    'The GGG host is reached only through the trade transport. Fix: call the trade client.',
  ),
  entry(
    'CatchClause > BlockStatement > ReturnStatement > :matches(Literal, ArrayExpression, ObjectExpression).argument',
    'A catch that returns a default turns a failure into a silent value. Fix: return a Result refusal or rethrow with cause.',
  ),
  entry(
    "CallExpression[callee.property.name='catch'] > ArrowFunctionExpression > :matches(Literal, ArrayExpression, ObjectExpression).body",
    'A catch that returns a default turns a failure into a silent value. Fix: return a Result refusal or rethrow with cause.',
  ),
  entry(
    `TSTypePredicate[typeAnnotation.typeAnnotation.typeName.name=/^(${BRANDS})$/]`,
    'A hand-written brand predicate bypasses the schema. Fix: parse with the brand schema from packages/contracts.',
  ),
  entry(
    BRAND_SELECTOR,
    'Brands have one home in packages/contracts. Fix: import the branded schema from there.',
  ),
];

// The transports (S3's own, S8's poe.ninja, S43's build sites) are built once, over the user's one contact and session. Only the
// composition root, the trade barrel and the http folder that defines them may name them.
const BARE_PATH = String.raw`/(^|\/)http\/(own|ninja|oauth-transport|build-site)(\.ts)?$/`;
const BARE_FACTORY =
  '/^(createOwnTransport|createNinjaTransport|createOAuthTransport|createBuildSiteTransport)$/';
const BARE =
  'A second transport sends past the bank, which knows only those the root built. Fix: take ctx.trade.transports or ctx.trade.ninja, which compose.ts builds.';
const bareTransport = [
  entry(`ImportDeclaration[source.value=${BARE_PATH}]`, BARE),
  entry(`ImportExpression[source.value=${BARE_PATH}]`, BARE),
  entry(`ExportNamedDeclaration[source.value=${BARE_PATH}]`, BARE),
  entry(`ImportSpecifier[imported.name=${BARE_FACTORY}]`, BARE),
  entry(`ExportSpecifier[local.name=${BARE_FACTORY}]`, BARE),
  entry(`MemberExpression[property.name=${BARE_FACTORY}]`, BARE),
  // A string-keyed read (`trade['createOwnTransport']`) or a comparison on the name (a filter over the barrel).
  entry(`MemberExpression[computed=true] > Literal.property[value=${BARE_FACTORY}]`, BARE),
  entry(`BinaryExpression > Literal[value=${BARE_FACTORY}]`, BARE),
  // A destructured name, from a namespace or from await import(...).
  entry(`ObjectPattern > Property[key.name=${BARE_FACTORY}]`, BARE),
];

const lists = { importExport, reExport, moduleState, moduleLoad, shape };

// Every file group refuses the bare transport, except the R28 blocks below (`bareAllowed`).
/** @param {...('importExport'|'reExport'|'moduleState'|'moduleLoad'|'shape')} names */
const forFile = (...names) => ['error', ...names.flatMap((name) => lists[name]), ...bareTransport];

/** @param {...('importExport'|'reExport'|'moduleState'|'moduleLoad'|'shape')} names */
const bareAllowed = (...names) => ['error', ...names.flatMap((name) => lists[name])];

const RESULT_SELECTOR = "TSTypeAliasDeclaration[id.name='Result']";
const rule = (value) => ({ 'no-restricted-syntax': value });

/**
 * Every no-restricted-syntax setting of the config, in order: the last block matching a file wins.
 * index.js spreads it whole. It imports no plugin, so the fitness test resolves it fast.
 */
export const restrictedSyntax = [
  { rules: rule(forFile('importExport', 'reExport', 'moduleState', 'moduleLoad', 'shape')) },
  // The one home of brands. Before the index.ts and test blocks, so those keep their own lists.
  {
    files: ['packages/contracts/src/**'],
    rules: rule(
      forFile('importExport', 'reExport', 'moduleState', 'moduleLoad', 'shape').filter(
        (e) => e.selector !== BRAND_SELECTOR,
      ),
    ),
  },
  {
    files: ['**/index.ts'],
    rules: rule(forFile('importExport', 'moduleState', 'moduleLoad', 'shape')),
  },
  {
    files: ['**/*.test.ts', '**/*.test-d.ts'],
    rules: rule(forFile('importExport', 'reExport', 'moduleState', 'shape')),
  },
  // Entry files.
  {
    files: ['apps/*/src/main.ts', 'scripts/**'],
    rules: rule(forFile('importExport', 'reExport', 'moduleState', 'shape')),
  },
  // The one home of Result.
  {
    files: ['packages/contracts/src/result.ts'],
    rules: rule(
      forFile('importExport', 'reExport', 'moduleState', 'moduleLoad', 'shape').filter(
        (e) => e.selector !== RESULT_SELECTOR,
      ),
    ),
  },
  // ADR-0013, S48 R18: the daemon's plugin loader and the Hub's page host hold a computed import; the overlay's
  // panel host is the third, in a block after the Vue one. packages/config/fitness/plugins.ts checks the three.
  {
    files: [
      'apps/daemon/src/start/plugins.ts',
      'apps/daemon/hub/src/screens/plugin/plugin-host.ts',
    ],
    rules: rule(
      forFile('importExport', 'reExport', 'moduleState', 'moduleLoad', 'shape').filter(
        (e) => e.selector !== COMPUTED_IMPORT,
      ),
    ),
  },
  // vitest setup files: registration at load is their job.
  {
    files: [
      'packages/config/testing/network-guard.ts',
      'packages/config/testing/children.ts',
      'packages/config/testing/unit-layer-guard.ts',
      'packages/config/testing/shared-worker-guard.ts',
    ],
    rules: rule(forFile('importExport', 'reExport', 'moduleState', 'shape')),
  },
  // Vue components (D24): the top level of `<script setup>` is the setup body (TS-VUE-2), not module load.
  {
    files: ['**/*.vue'],
    rules: rule(forFile('importExport', 'reExport', 'moduleState', 'shape')),
  },
  // ADR-0013, S48 R18: the overlay's plugin panel host, the third computed import (the block above names the others).
  {
    files: ['apps/overlay/src/plugin-panel/PluginPanelHost.vue'],
    rules: rule(
      forFile('importExport', 'reExport', 'moduleState', 'shape').filter(
        (e) => e.selector !== COMPUTED_IMPORT,
      ),
    ),
  },
  // S14 HS6: the kit's class recipes and tailwind-merge config are pure tables built once at load, as a
  // zod schema is; recipes.ts re-exports cn by the HS6 seam.
  {
    files: ['packages/ui/src/recipes.ts', 'packages/ui/src/lib/cn.ts'],
    rules: rule(forFile('importExport', 'moduleState', 'shape')),
  },
  // S14 HS4, R20, R22, R33: a Hub tab is one process: its shell holds the page-wide bus client, the
  // stale-token flag, the live polls, the route and the token as module state; main.ts mounts at load.
  {
    files: [
      'apps/daemon/hub/src/shell/{api,bus,poll,route,token}.ts',
      'apps/daemon/hub/src/main.ts',
      // S16 R16: the Configure page's entry mounts at load as the Hub's does.
      'apps/daemon/hub/src/launcher/main.ts',
    ],
    rules: rule(forFile('importExport', 'reExport', 'shape')),
  },
  // S32 R16, Task 13: the extension's two composition roots start at load (the popup page's entry, the worker's
  // listener registration), as apps/*/src/main.ts does; every other extension file keeps moduleLoad.
  {
    files: [
      'apps/browser-ext/src/entrypoints/popup/main.ts',
      'apps/browser-ext/src/entrypoints/background.ts',
    ],
    rules: rule(forFile('importExport', 'reExport', 'moduleState', 'shape')),
  },
  // The files that may name the bare transport, each keeping its group's other lists.
  {
    files: [
      'apps/daemon/src/compose.ts',
      'apps/daemon/src/compose-trade.ts',
      'packages/trade/src/http/**',
    ],
    rules: rule(bareAllowed('importExport', 'reExport', 'moduleState', 'moduleLoad', 'shape')),
  },
  {
    files: ['packages/trade/src/index.ts'],
    rules: rule(bareAllowed('importExport', 'moduleState', 'moduleLoad', 'shape')),
  },
  // The barrel test reads each export by name to prove the barrel's surface; it never calls one.
  {
    files: ['packages/trade/src/index.test.ts'],
    rules: rule(bareAllowed('importExport', 'reExport', 'moduleState', 'shape')),
  },
  {
    files: ['packages/trade/src/http/**/*.test.ts'],
    rules: rule(bareAllowed('importExport', 'reExport', 'moduleState', 'shape')),
  },
  // S6 R11 (D34): APT's proxy compares the request host with GGG's to route it to the daemon, it never calls it.
  // S16 R52 (A22): the login window's places name the hosts a window may show, the file sends nothing.
  {
    files: [
      'apps/overlay/src/main/proxy-routes.ts',
      'apps/overlay/src/main/launcher/login-places.ts',
    ],
    rules: rule(
      forFile('importExport', 'reExport', 'moduleState', 'moduleLoad', 'shape').filter(
        (e) => typeof e === 'string' || !e.selector.includes('pathofexile'),
      ),
    ),
  },
  {
    files: [
      'apps/overlay/src/main/proxy-routes.test.ts',
      'apps/overlay/src/main/proxy-routes-poe1.test.ts',
    ],
    rules: rule(
      forFile('importExport', 'reExport', 'moduleState', 'shape').filter(
        (e) => typeof e === 'string' || !e.selector.includes('pathofexile'),
      ),
    ),
  },
  // S32 R19: the extension's e2e files map the GGG host to their own loopback server (--host-resolver-rules), they never reach it.
  {
    files: ['apps/browser-ext/test/**/*.test.ts'],
    rules: rule(
      forFile('importExport', 'reExport', 'moduleState', 'shape').filter(
        (e) => typeof e === 'string' || !e.selector.includes('pathofexile'),
      ),
    ),
  },
  // S32 R11, R15: the extension's tap matches the trade answers the page already got by the GGG host, and the trade content
  // script's match patterns name the pages it runs on; neither sends to the host.
  {
    files: [
      'apps/browser-ext/src/worker/family.ts',
      'apps/browser-ext/src/worker/tap.ts',
      'apps/browser-ext/src/entrypoints/trade.content.ts',
    ],
    rules: rule(
      forFile('importExport', 'reExport', 'moduleState', 'moduleLoad', 'shape').filter(
        (e) => typeof e === 'string' || !e.selector.includes('pathofexile'),
      ),
    ),
  },
  {
    files: ['apps/browser-ext/src/worker/family.test.ts'],
    rules: rule(
      forFile('importExport', 'reExport', 'moduleState', 'shape').filter(
        (e) => typeof e === 'string' || !e.selector.includes('pathofexile'),
      ),
    ),
  },
  // Tool config files: data tables the tool loads once.
  {
    files: ['eslint.config.js', 'packages/config/eslint/**', 'packages/config/depcruise.cjs'],
    rules: rule('off'),
  },
];

// The lint half of TS-TEST-22: in a `// @layer unit` file, an import of a process, network, disk or timer module and the timer and fetch globals are errors; files of other layers are not checked.
import { readLayer } from '../testing/budget-reporter.ts';

const BANNED_MODULES = new Set([
  'child_process',
  'net',
  'http',
  'https',
  'http2',
  'tls',
  'dgram',
  'fs',
  'fs/promises',
  'timers',
  'timers/promises',
  'worker_threads',
]);
const BANNED_GLOBALS = new Set(['setTimeout', 'setInterval', 'setImmediate', 'fetch']);
const GLOBAL_OBJECTS = new Set(['globalThis', 'global']);
const FIX =
  'Fix: pass a fake through deps (the fake clock: packages/store/testing/fake-clocks.ts), or relabel the file @layer module';

/** @param {unknown} source */
const bannedModule = (source) =>
  typeof source === 'string' && BANNED_MODULES.has(source.replace(/^node:/u, ''));

/**
 * `require(...)`, `createRequire(...)` or `<x>.createRequire(...)`: a load the import checks cannot read.
 * @param {import('eslint').Rule.Node} call @returns {string | undefined}
 */
const loaderOf = (call) => {
  if (call.type !== 'CallExpression') {
    return undefined;
  }
  const { callee } = call;
  if (callee.type === 'Identifier') {
    return ['require', 'createRequire'].includes(callee.name) ? callee.name : undefined;
  }
  return callee.type === 'MemberExpression' &&
    callee.property.type === 'Identifier' &&
    callee.property.name === 'createRequire'
    ? 'module.createRequire'
    : undefined;
};

/** A property's key as written, `a` or `'a'`. @param {import('eslint').Rule.Node} node @returns {unknown} */
const keyName = (node) => {
  if (node.type !== 'Property') {
    return undefined;
  }
  if (node.key.type === 'Identifier') {
    return node.key.name;
  }
  return node.key.type === 'Literal' ? node.key.value : undefined;
};

/** `globalThis.<banned>` or `global.<banned>`: the banned name, else undefined. @param {import('eslint').Rule.Node} node */
const bannedMember = (node) => {
  if (node.type !== 'MemberExpression' || node.object.type !== 'Identifier') {
    return undefined;
  }
  const name = node.property.type === 'Identifier' ? node.property.name : undefined;
  return GLOBAL_OBJECTS.has(node.object.name) && name !== undefined && BANNED_GLOBALS.has(name)
    ? name
    : undefined;
};

/** @type {import('eslint').Rule.RuleModule} */
export const unitLayerRule = {
  meta: {
    type: 'problem',
    docs: {
      description:
        'A unit-layer test file touches no timer, child process, network or disk (TS-TEST-22)',
    },
    schema: [],
    messages: {
      module: `A @layer unit file imports {{name}}. ${FIX}.`,
      global: `A @layer unit file uses the global {{name}}. ${FIX}.`,
      loader:
        'A @layer unit file loads a module by {{how}}, which hides it from this rule. Fix: a literal import, or relabel the file @layer module.',
      advanceTime:
        'A @layer unit file runs fake timers with shouldAdvanceTime, which advance on the real clock. Fix: advance them by hand (vi.advanceTimersByTime), or relabel the file @layer module.',
    },
  },
  create: (context) => {
    if (readLayer(context.sourceCode.text) !== 'unit') {
      return {};
    }
    /** @param {import('eslint').Rule.Node} node @param {unknown} source */
    const checkSource = (node, source) => {
      if (bannedModule(source)) {
        context.report({ node, messageId: 'module', data: { name: String(source) } });
      }
    };
    return {
      ImportDeclaration: (node) => {
        checkSource(node, node.source.value);
      },
      ExportNamedDeclaration: (node) => {
        checkSource(node, node.source?.value);
      },
      ExportAllDeclaration: (node) => {
        checkSource(node, node.source.value);
      },
      ImportExpression: (node) => {
        if (node.source.type === 'Literal') {
          checkSource(node, node.source.value);
        } else {
          context.report({ node, messageId: 'loader', data: { how: 'import()' } });
        }
      },
      CallExpression: (node) => {
        const how = loaderOf(node);
        if (how !== undefined) {
          context.report({ node, messageId: 'loader', data: { how } });
        }
      },
      Property: (node) => {
        if (keyName(node) === 'shouldAdvanceTime') {
          context.report({ node, messageId: 'advanceTime' });
        }
      },
      MemberExpression: (node) => {
        const name = bannedMember(node);
        if (name !== undefined) {
          context.report({ node, messageId: 'global', data: { name } });
        }
      },
      'Program:exit': (node) => {
        // References that resolve to no declaration in the file are the globals.
        for (const ref of context.sourceCode.getScope(node).through) {
          if (BANNED_GLOBALS.has(ref.identifier.name)) {
            context.report({
              node: ref.identifier,
              messageId: 'global',
              data: { name: ref.identifier.name },
            });
          }
        }
      },
    };
  },
};

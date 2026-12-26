// The restricted properties and globals of the standard (docs/standard/tooling.md), shared by index.js and hub.js.

export const fix = (why, how) => `${why}. Fix: ${how}.`;

export const restrictedProperties = [
  [
    'Date',
    'now',
    'Wall clock in code makes tests time-dependent',
    'take the clock adapter from deps',
  ],
  [
    'performance',
    'now',
    'Timing in code makes tests time-dependent',
    'take the clock adapter from deps',
  ],
  [
    'process',
    'hrtime',
    'Timing in code makes tests time-dependent',
    'take the clock adapter from deps',
  ],
  [
    'globalThis',
    'setTimeout',
    'Timers in code make tests time-dependent',
    'take the clock adapter from deps',
  ],
  [
    'globalThis',
    'setInterval',
    'Timers in code make tests time-dependent',
    'take the clock adapter from deps',
  ],
  [
    'globalThis',
    'setImmediate',
    'Timers in code make tests time-dependent',
    'take the clock adapter from deps',
  ],
  [
    'globalThis',
    'fetch',
    'Network calls go through one transport',
    'call the trade client or the http adapter',
  ],
  ['Math', 'random', 'Unseeded randomness makes tests flaky', 'take the rng adapter from deps'],
  [
    'JSON',
    'parse',
    'JSON.parse returns any',
    'parse through the json helper in packages/contracts',
  ],
  [
    'process',
    'env',
    'Environment reads scatter configuration',
    'read settings from the settings loader',
  ],
  ['process', 'exit', 'process.exit skips the close path', 'return an exit code to the entry'],
  ['sql', 'raw', 'sql.raw bypasses parameter binding', 'use a bound sql template'],
  [
    'vi',
    'mock',
    'vitest does not record a mock factory imports, so test selection goes blind',
    'pass a fake through deps',
  ],
  [
    'vi',
    'doMock',
    'vitest does not record a mock factory imports, so test selection goes blind',
    'pass a fake through deps',
  ],
].map(([object, property, why, how]) => ({ object, property, message: fix(why, how) }));

export const localeCompare = {
  property: 'localeCompare',
  message: fix('localeCompare depends on the machine locale', 'compare ordinal ids with < and >'),
};

export const restrictedGlobals = ['setTimeout', 'setInterval', 'setImmediate', 'fetch'].map(
  (name) => ({
    name,
    message: fix(
      `The global ${name} bypasses the adapters`,
      'take the clock adapter or the http adapter from deps',
    ),
  }),
);

export const propertiesWithout = (...dropped) =>
  restrictedProperties.filter((r) => !dropped.includes(`${r.object}.${r.property}`));

// Vitest setup file of the projects whose files share a worker (ADR-0008): a file that leaves fake timers on or
// a global changed fails by name. The next file starts on real timers and unstubbed globals and variables all the same.
import { afterAll, vi } from 'vitest';

type Globals = ReadonlyMap<string, unknown>;

// The registries vitest, zod and Vue keep there: `__vitest_index__`, `__zod_globalConfig`, `__VUE__`.
const REGISTRY = /^__/u;

/** The named globals. A getter is taken as itself: some globals build themselves at the first read. */
const globalsNow = (): Globals =>
  new Map(
    Object.entries(Object.getOwnPropertyDescriptors(globalThis))
      .filter(([name]) => !REGISTRY.test(name))
      .map(([name, slot]): [string, unknown] => [
        name,
        'value' in slot ? slot.value : Reflect.get(slot, 'get'),
      ]),
  );

const before = globalsNow();

afterAll(() => {
  const fake = vi.isFakeTimers() ? ['fake timers'] : [];
  // Fake timers replace globals of their own: put back first, so only what else changed is named.
  vi.useRealTimers();
  const now = globalsNow();
  const changed = [...new Set([...before.keys(), ...now.keys()])]
    .filter(
      (name) => before.has(name) !== now.has(name) || !Object.is(before.get(name), now.get(name)),
    )
    .map((name) => `the global ${name}`);
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  const left = [...fake, ...changed];
  if (left.length > 0) {
    throw new Error(
      `the next test file in this worker would find ${left.join(', ')}. Fix: put it back in an afterEach`,
    );
  }
});

// What the tests of `measureWaystone` hand it: a store that holds given builds and a pool one function answers for. Test code only.
import type { PobBuild } from '../builds/build.ts';
import type { BuildStore } from '../builds/build-store.ts';
import { fakePool } from '../commands/pool.testkit.ts';
import type { WaystoneDeps } from './measure-waystone.ts';

const storeOf = (held: readonly PobBuild[]): BuildStore => ({
  put: async () => Promise.reject(new Error('a waystone holds no build')),
  setMeasured: async () => Promise.reject(new Error('a waystone writes no record')),
  get: async (id) => Promise.resolve(held.find((build) => build.id === id) ?? null),
  list: async () => Promise.resolve(held),
  putAuto: async () => Promise.resolve(),
  dropAuto: async () => Promise.resolve(),
  broken: async () => Promise.resolve([]),
});

export const waystoneDeps = (
  builds: readonly PobBuild[],
  answerTo: Parameters<typeof fakePool>[0],
): WaystoneDeps => ({
  engines: fakePool(answerTo),
  builds: storeOf(builds),
  signal: new AbortController().signal,
  held: new Map(),
});

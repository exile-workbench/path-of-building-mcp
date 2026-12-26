// Where the tests' daemon bundle lies: the vitest globalSetup (build-daemon.ts) builds it, every test that runs the bundle reads it. Exports testDaemonDist, builtFolder, daemonDistFolder.
import { fileURLToPath } from 'node:url';
import { inject } from 'vitest';
// The type of what build-daemon.ts provides.
import type {} from './run-id.ts';

/**
 * The tests' own build of the daemon, never apps/daemon/dist/: the live daemon runs from that folder, and a build there
 * deletes what it can before the held native files stop it (13.12.2026: 586 files cleaned under a running daemon).
 */
export const daemonDistFolder = (): string =>
  fileURLToPath(new URL('../../../.build/test-daemon/', import.meta.url));

/** The folder, once this run built into it. A bundle left by an earlier run is of older code: with none built it throws. */
export const builtFolder = (isBuilt: true | undefined): string => {
  if (isBuilt !== true) {
    throw new Error(
      'this run built no daemon bundle, as no file it names was seen to read one. Fix: scripts/landing/daemon-readers.mjs',
    );
  }
  return daemonDistFolder();
};

/** The folder of the bundle this run built. */
export const testDaemonDist = (): string => builtFolder(inject('testDaemonBuilt'));

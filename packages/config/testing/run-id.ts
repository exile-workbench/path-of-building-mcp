// The id of one vitest run: setup (a globalSetup) provides it, a test reads it with testRunId(). Work a
// run does once for all its files (the overlay e2e build) is keyed by it.
import { randomUUID } from 'node:crypto';
import { inject } from 'vitest';
import type { TestProject } from 'vitest/node';

declare module 'vitest' {
  // lift-verified 2026-10-30 @typescript-eslint/consistent-type-definitions fires without it
  // eslint-disable-next-line @typescript-eslint/consistent-type-definitions -- a module augmentation merges only into an interface
  export interface ProvidedContext {
    testRunId: string;
    /** Set by build-daemon.ts once the bundle of this run lies in daemon-dist.ts's folder. */
    testDaemonBuilt?: true;
  }
}

export const setup = (project: Pick<TestProject, 'provide'>): void => {
  project.provide('testRunId', randomUUID());
};

/** This vitest run's id, from the globalSetup. */
export const testRunId = (): string => inject('testRunId');

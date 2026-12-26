// Child processes in tests (S7 R22): spawnTracked starts every child windowless and records it, and the vitest setup hook ends any child a test left running and fails that test naming the pid. A child with the life of its file is ended after the file's last test, one its driver stops fails the file when it is still there.
import { execFile, spawn, type ChildProcess, type SpawnOptions } from 'node:child_process';
import { afterAll, afterEach } from 'vitest';
import { loadScaledMs } from './calibration.ts';
import { endProcess, isRunning, type Ending, type Killed } from './end-process.ts';
import { pidAlive } from './pid-alive.ts';

/**
 * 'file' = the tests of one file share the child, and the guard ends it after the last one. 'driver' = its driver stops it,
 * for tests side by side (the check after one of them would end the children of the others): one left at the end fails.
 */
type Life = 'test' | 'file' | 'driver';

export type TrackedSpawnOptions = Omit<SpawnOptions, 'windowsHide'> & {
  /** Absent = the child ends with its test. */
  readonly life?: Life;
};

/** A process that gets its turn is gone long before. */
const EXIT_WAIT_MS = 2000;

// One registry per test file: vitest evaluates this module once per file context, and spawnTracked's
// seam (cmd, args, opts) carries no tracker.
// eslint-disable-next-line no-restricted-syntax -- the per-file child registry, see the line above
const started = new Map<Ending, Life>();

export const spawnTracked = (
  cmd: string,
  args: readonly string[],
  { life = 'test', ...opts }: TrackedSpawnOptions = {},
): ChildProcess => {
  const child = spawn(cmd, args, { ...opts, windowsHide: true });
  started.set(child, life);
  child.once('exit', () => started.delete(child));
  return child;
};

// An absolute path, so PATH cannot pick another taskkill; a missing one leaves the child running, and that is an error.
const TASKKILL = 'C:\\Windows\\System32\\taskkill.exe';
const KILL_MS = 5000;

/** Ends the process and all it started (/T). */
const killTree = async (pid: number): Promise<Killed> => {
  if (process.platform !== 'win32') {
    process.kill(pid, 'SIGKILL');
    return { code: 0, said: 'SIGKILL' };
  }
  return new Promise((resolve) => {
    const options = { windowsHide: true, timeout: loadScaledMs(KILL_MS) } as const;
    const asked = execFile(TASKKILL, ['/F', '/T', '/PID', String(pid)], options, (error) => {
      const code = asked.exitCode;
      const why = code === null ? (error?.message ?? 'no exit code') : `exit ${String(code)}`;
      resolve({ code, said: `taskkill: ${why}` });
    });
  });
};

/**
 * Ends `child` and its own children when it still runs: a confirmed kill is its end, and the checks after a test and a file no longer
 * count it. Whether its exit was seen within `waitMs`: who needs a file or a port it held waits longer or tries again.
 */
export const endTracked = async (
  child: Ending & Partial<Pick<ChildProcess, 'unref'>>,
  waitMs = loadScaledMs(EXIT_WAIT_MS),
): Promise<boolean> => {
  const hasExited = await endProcess(child, { kill: killTree, isAlive: pidAlive, waitMs });
  started.delete(child);
  if (!hasExited) {
    // Its exit may come after the worker's own end, which must not wait for it.
    child.unref?.();
  }
  return hasExited;
};

/** Ends every child of that life still running and returns the pids of those nobody had killed. */
const endLeftChildren = async (ended: Life): Promise<readonly number[]> => {
  const left = [...started].filter(([, life]) => life === ended).map(([child]) => child);
  // Side by side: one wait after another would outlast the hook, whose error names no pid.
  const pids = await Promise.all(
    left.map(async (child) => {
      const isForgotten = isRunning(child) && child.killed !== true;
      await endTracked(child);
      return isForgotten && child.pid !== undefined ? [child.pid] : [];
    }),
  );
  return pids.flat();
};

/** Throws when a test or a hook left a child running, after ending it. Registered after each test and after all. */
const failOnLeftChildren = async (): Promise<void> => {
  const pids = await endLeftChildren('test');
  if (pids.length > 0) {
    throw new Error(
      `a test left child processes running: pid ${pids.join(', ')}. They were ended. Fix: await the child's exit or kill it before the test ends.`,
    );
  }
};

afterEach(failOnLeftChildren);
// A setup file's afterAll runs after the test file's own (hooks stack): it sees a child an afterAll started.
afterAll(failOnLeftChildren);
// endTracked throws when a kill was refused, so no child outlives its file.
afterAll(async () => {
  await endLeftChildren('file');
  const pids = await endLeftChildren('driver');
  if (pids.length > 0) {
    throw new Error(
      `the file left child processes running that their driver stops: pid ${pids.join(', ')}. They were ended. Fix: call the driver's stop or close in onTestFinished or afterAll.`,
    );
  }
});

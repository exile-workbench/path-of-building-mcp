// The end of a child process of a test. A kill Windows has confirmed is the end: the process runs no code of its own any more, but on a machine full of
// tests its last thread may wait 4 to 21 s, or longer than any test, for the turn in which Windows removes it (25.12.2026). Exports endProcess, isRunning.
import { once, type EventEmitter } from 'node:events';

/** The state of a child and its 'exit' event, all that ending it takes. `killed`: its driver's own kill was accepted. */
export type Ending = EventEmitter & {
  readonly pid?: number | undefined;
  readonly exitCode: number | null;
  readonly signalCode: string | null;
  readonly killed?: boolean;
};

/** How a kill went: taskkill's exit code, 0 = accepted, and the words for an error. */
export type Killed = { readonly code: number | null; readonly said: string };

type EndDeps = {
  readonly kill: (pid: number) => Promise<Killed>;
  readonly isAlive: (pid: number) => boolean;
  /** How long the exit itself is waited for after the kill. */
  readonly waitMs: number;
};

/** True while the child runs: only then is its pid its own and not one the OS may have handed to another process. */
export const isRunning = (child: Pick<Ending, 'pid' | 'exitCode' | 'signalCode'>): boolean =>
  child.pid !== undefined && child.exitCode === null && child.signalCode === null;

/** Kills the child when it still runs. Whether its exit was seen: a caller that needs what the process held may wait longer. */
export const endProcess = async (
  child: Ending,
  { kill, isAlive, waitMs }: EndDeps,
): Promise<boolean> => {
  const { pid } = child;
  if (pid === undefined || !isRunning(child)) {
    return true;
  }
  const late = new AbortController();
  // Subscribed in the same tick as the check: the exit event cannot fire in between.
  const exited = once(child, 'exit', { signal: late.signal }).then(
    () => true,
    () => false,
  );
  const { code, said } = await kill(pid);
  // Counted from the kill's answer: taskkill itself waits for its turn on a full machine.
  const over = once(AbortSignal.timeout(waitMs), 'abort').then(() => false);
  const hasExited = await Promise.race([exited, over]);
  late.abort();
  if (hasExited || code === 0 || child.killed === true || !isAlive(pid)) {
    return hasExited;
  }
  throw new Error(
    `child pid ${String(pid)} is still running ${String(waitMs)} ms after the kill (${said})`,
  );
};

// How many heavy test programs (a hidden overlay, a headless browser) one vitest run holds at once, over all its files: slotPerTest and slotPerFile wait for a free one in a hook, so the wait is not of the test's own time, and note the wait for the budget reporter. A slot is a named pipe this process listens on, so a killed test process frees its own.
// eslint-disable-next-line no-restricted-imports -- the pipe is the lock itself, nothing connects to it
import { createServer, type Server } from 'node:net';
import { availableParallelism, totalmem } from 'node:os';
import { afterAll, beforeAll, beforeEach, vi } from 'vitest';
import { testRunId } from './run-id.ts';
import { SLOT_WAIT } from './slot-wait.ts';

/** One hidden overlay, its four processes together: 217 to 296 MB of private memory, measured 25.12.2026. */
const PROGRAM_BYTES = 300 * 2 ** 20;
/** The programs take at most this part of the memory. */
const MEMORY_SHARE = 1 / 8;
/** A wait's own limit: longer than any run holds its slots. */
const WAIT_MS = 600_000;
/** The wait's own error comes before the hook's. */
const HOOK_MS = WAIT_MS + 5000;

/** Half the threads, less where an eighth of the memory holds fewer programs. */
export const slotsOf = (threads: number, memoryBytes: number): number =>
  Math.max(
    1,
    Math.min(Math.floor(threads / 2), Math.floor((memoryBytes * MEMORY_SHARE) / PROGRAM_BYTES)),
  );

/** Listens on the slot's pipe: its server, or null when another program of the run holds it. */
const tryTake = async (name: string): Promise<Server | null> =>
  new Promise((resolve, reject) => {
    const server = createServer();
    server.once('error', (error: NodeJS.ErrnoException) => {
      if (error.code === 'EADDRINUSE') {
        resolve(null);
      } else {
        reject(error);
      }
    });
    server.listen(`\\\\.\\pipe\\${name}`, () => {
      resolve(server);
    });
  });

const releaseOf = (server: Server) => async (): Promise<void> =>
  new Promise((resolve) => {
    server.close(() => {
      resolve();
    });
  });

/** Waits for one of the run's slots. */
export const takeSlot = async (
  run: string = testRunId(),
  slots: number = slotsOf(availableParallelism(), totalmem()),
): Promise<() => Promise<void>> =>
  vi.waitFor(
    async () => {
      for (let slot = 0; slot < slots; slot += 1) {
        const server = await tryTake(`ew-test-${run}-${String(slot)}`);
        if (server !== null) {
          return releaseOf(server);
        }
      }
      throw new Error(`all ${String(slots)} slots of the run are taken`);
    },
    { timeout: WAIT_MS, interval: 50 },
  );

/** A slot and how long it was waited for. */
const takeTimed = async () => {
  // eslint-disable-next-line no-restricted-properties -- the real wait of a real run, printed and judged by nothing
  const now = (): number => performance.now();
  const from = now();
  return { release: await takeSlot(), note: { [SLOT_WAIT]: now() - from } };
};

/** Called in a describe or a file whose tests each start one program at a time: each holds a slot, to after its last cleanup. */
export const slotPerTest = (): void => {
  beforeEach(async ({ task, onTestFinished }) => {
    const { release, note } = await takeTimed();
    onTestFinished(release);
    Object.assign(task.meta, note);
  }, HOOK_MS);
};

/** Called before the hooks of a file whose tests share one program. */
export const slotPerFile = (): void => {
  const held: Partial<Awaited<ReturnType<typeof takeTimed>>> = {};
  beforeAll(async () => {
    Object.assign(held, await takeTimed());
  }, HOOK_MS);
  beforeEach(({ task }) => {
    Object.assign(task.meta, held.note);
  });
  afterAll(async () => held.release?.());
};

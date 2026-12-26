// The one clock adapter of the MCP server: wall and monotonic time, timers and run ids.
import { randomBytes } from 'node:crypto';
import { setTimeout as wait } from 'node:timers/promises';
import type { HostClock } from '@exile-workbench/pob/host';

const RUN_ID_BYTES = 16;

export const createClock = (): HostClock => ({
  nowMs: () => Date.now(),
  monoMs: () => performance.now(),
  sleep: async (ms) => wait(ms),
  setTimer: (ms, fn) => {
    const timer = setTimeout(fn, ms);
    return () => {
      clearTimeout(timer);
    };
  },
  runId: () => randomBytes(RUN_ID_BYTES).toString('hex'),
});

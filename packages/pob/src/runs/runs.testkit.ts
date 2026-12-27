// The held runs on a fake clock, with work the test moves by hand. Test code only.
import { fakeClock, flush } from '@exile-workbench/config/testing';
import type { FakeClock } from '@exile-workbench/config/testing';
import { createRuns } from './runs.ts';
import type { Runs } from './runs.ts';

type Ask = Parameters<Runs['start']>[0];
type Context = Parameters<Ask['work']>[0];

export const LIMIT_MS = 900_000;

/** A piece of work that does what the test says, and ends by itself once its signal falls. */
export type Played = {
  readonly ask: Ask;
  /** Null until it was started. */
  readonly context: () => Context;
  readonly finish: (value: unknown) => void;
  readonly fail: (error: Error) => void;
  readonly starts: () => number;
};

export const played = (over: Partial<Omit<Ask, 'work'>> = {}): Played => {
  const contexts: Context[] = [];
  const end = Promise.withResolvers<unknown>();
  return {
    ask: {
      command: 'rank',
      args: { build_id: 'b1' },
      limit: { ms: LIMIT_MS, from: 'first-row' },
      ...over,
      work: async (context) => {
        contexts.push(context);
        context.signal.addEventListener('abort', () => {
          end.resolve('cut');
        });
        return end.promise;
      },
    },
    context: () => {
      const [first] = contexts;
      if (first === undefined) {
        throw new Error('the work was not started');
      }
      return first;
    },
    finish: end.resolve,
    fail: end.reject,
    starts: () => contexts.length,
  };
};

type Rig = {
  readonly runs: Runs;
  readonly time: FakeClock;
  /** Starts it and lets its work begin. */
  readonly begin: (work: Played) => Promise<string>;
};

export const rig = (): Rig => {
  const time = fakeClock();
  let last = 0;
  const runs = createRuns({
    clock: { monoMs: time.clock.now, setTimer: time.clock.setTimer },
    newId: () => {
      last += 1;
      return `r${String(last)}`;
    },
  });
  return {
    runs,
    time,
    begin: async (work) => {
      const started = runs.start(work.ask);
      await flush();
      if (!started.ok) {
        throw new Error(started.error.message);
      }
      return started.value.runId;
    },
  };
};

export const caller = (): AbortSignal => new AbortController().signal;
/** Read as it stands. */
export const now = (): Parameters<Runs['read']>[1] => ({ waitMs: 0, signal: caller() });

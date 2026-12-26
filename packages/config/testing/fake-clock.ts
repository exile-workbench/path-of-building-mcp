// The one hand-driven monotonic clock of the job, bank and engine tests: timers fire in time order only when the test
// advances it, each due timer's microtasks flushed before the next. Exports flush, fakeClock, FakeClock. Test code only.

type FakeTimer = { readonly at: number; readonly seq: number; readonly fn: () => void };

/** Lets `ticks` rounds of queued microtasks run. */
export const flush = async (ticks = 20): Promise<void> => {
  for (let i = 0; i < ticks; i += 1) {
    await Promise.resolve();
  }
};

export type FakeClock = {
  /** The `MonotonicClock` shape of `@exile-workbench/workers` and the bank. */
  readonly clock: {
    readonly now: () => number;
    readonly setTimer: (ms: number, fn: () => void) => () => void;
  };
  /** Moves the clock `ms` forward, firing every timer due by then in time order. */
  readonly advance: (ms: number) => Promise<void>;
  /** Timers armed and not yet fired or cancelled. */
  readonly pending: () => number;
  readonly nextDue: () => number | null;
};

/** `startMs` the clock's first reading; `flushTicks` the microtask rounds run around each fired timer. */
export const fakeClock = (
  options: { readonly startMs?: number; readonly flushTicks?: number } = {},
): FakeClock => {
  const ticks = options.flushTicks ?? 20;
  const state = { now: options.startMs ?? 0, seq: 0 };
  let timers: FakeTimer[] = [];
  const earliest = (): FakeTimer | undefined =>
    timers.toSorted((a, b) => (a.at === b.at ? a.seq - b.seq : a.at - b.at))[0];
  const setTimer = (ms: number, fn: () => void): (() => void) => {
    state.seq += 1;
    const timer: FakeTimer = { at: state.now + Math.max(0, ms), seq: state.seq, fn };
    timers.push(timer);
    return () => {
      timers = timers.filter((t) => t !== timer);
    };
  };
  return {
    clock: { now: () => state.now, setTimer },
    advance: async (ms: number) => {
      const target = state.now + ms;
      await flush(ticks);
      for (let next = earliest(); next !== undefined && next.at <= target; next = earliest()) {
        const due = next;
        timers = timers.filter((t) => t !== due);
        state.now = due.at;
        due.fn();
        await flush(ticks);
      }
      state.now = target;
    },
    pending: () => timers.length,
    nextDue: () => earliest()?.at ?? null,
  };
};

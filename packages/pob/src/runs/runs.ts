// The held runs (S41 R24 to R26): a piece of work that outlives the call that started it, read by its id until it is dropped. A registry of runs that own their state, and no job queue: live runs go side by side.
import { serialize } from 'node:v8';
import type { Result } from '@exile-workbench/contracts';
import type { PobRunStatus } from '@exile-workbench/contracts/pob';
import type { Refusal } from '../answers/answer.ts';
import { ordinal } from '../builds/build-id.ts';

type EndCode = 'cancelled' | 'out-of-time' | 'off';

const END_WORDS = {
  cancelled: 'cancelled',
  'out-of-time': 'out of time',
  off: 'the program is stopping',
} as const satisfies Readonly<Record<EndCode, string>>;

/** Why the signal of a run fell: what was not reached carries this code and these words. */
export class RunEnd extends Error {
  readonly code: EndCode;

  constructor(code: EndCode) {
    super(END_WORDS[code]);
    this.name = 'RunEnd';
    this.code = code;
  }
}

/** What the work of a run gets. It has to settle soon after `signal` falls: it holds one of the four places until then. */
type RunContext = {
  /** The id the pool knows this run by. */
  readonly runId: string;
  /** Falls with a `RunEnd`. */
  readonly signal: AbortSignal;
  /** One row is done. Plain data: it is held as it is, and its bytes are counted. */
  readonly report: (row: unknown) => void;
  /** A thing that is done and no row, by its name. */
  readonly step: (text: string) => void;
  /** What every answer of the run needs beside its rows, as what the numbers stand on. Plain data, told before the first row. */
  readonly open: (head: unknown) => void;
  /** How many rows the run reports in all, as far as it is known now. Until the first call `left` is null. */
  readonly expectRows: (count: number) => void;
};

type RunAsk = {
  readonly command: string;
  /** The call's own. `wait_s` and `rows` only say how it is read: two calls that differ in them alone are equal. */
  readonly args: Readonly<Record<string, unknown>>;
  readonly limit: {
    readonly ms: number;
    /** 'first-row' = from the first `report`: what the run waits for before that is not counted. */
    readonly from: 'start' | 'first-row';
  };
  /** Its value is plain data too. */
  readonly work: (context: RunContext) => Promise<unknown>;
};

/** A run as it stands at the moment it is read. */
export type HeldRun = {
  readonly runId: string;
  readonly command: string;
  /** Of the call that started it. */
  readonly args: RunAsk['args'];
  readonly state: PobRunStatus['state'];
  /** What cut it short. Null for a run that goes on or came to its own end. */
  readonly endedBy: EndCode | null;
  /** What the work opened it with, null until then. */
  readonly head: unknown;
  /** In the order they ended, which is no order to show. */
  readonly rows: readonly unknown[];
  readonly steps: readonly string[];
  readonly left: number | null;
  /** Null until the work settled. An error is what it threw: a bug, or its own stop where `endedBy` is set. */
  readonly result: Result<unknown, Error> | null;
};

type ReadOptions = {
  readonly waitMs: number;
  /** The reader's. Aborted = this read alone rejects, the run goes on. */
  readonly signal: AbortSignal;
  /** True ends the run for everyone who reads it. */
  readonly cancel?: boolean;
};

type Started = {
  readonly runId: string;
  /** True = an equal call was running already, and this is its id. */
  readonly attached: boolean;
};

export type Runs = {
  readonly start: (ask: RunAsk) => Result<Started, Refusal>;
  /** Answers once the work has settled or the wait is over. */
  readonly read: (runId: string, options: ReadOptions) => Promise<Result<HeldRun, Refusal>>;
  /** Every run that is held, the finished ones first. */
  readonly live: () => readonly PobRunStatus[];
  /** Ends every run as `off`, takes no new one and resolves once each work has settled. */
  readonly stop: () => Promise<void>;
};

type RunClock = {
  readonly monoMs: () => number;
  readonly setTimer: (ms: number, fn: () => void) => () => void;
};

type RunsDeps = {
  /** The daemon's monotonic clock. */
  readonly clock: RunClock;
  /** Never the same twice, over restarts too: an old id must not read a new run. */
  readonly newId: () => string;
};

const MAX_LIVE = 4; // R24
const MAX_FINISHED = 20; // R26
const MAX_FINISHED_BYTES = 64 * 1024 * 1024; // R26

// A structured clone, so a Map, an Infinity and a NaN are counted as what they are.
const bytesOf = (value: unknown): number => serialize(value).byteLength;

class Run {
  readonly runId: string;
  /** Equal for two equal calls. */
  readonly key: string;
  readonly #ask: RunAsk;
  readonly #clock: RunClock;
  readonly #stop = new AbortController();
  readonly #rows: unknown[] = [];
  readonly #steps: string[] = [];
  #head: unknown = null;
  #headBytes = 0;
  #expected: number | null = null;
  #endedBy: EndCode | null = null;
  #result: Result<unknown, Error> | null = null;
  #bytes = 0;
  #cancelLimit: (() => void) | null = null;

  constructor(ids: Readonly<Record<'runId' | 'key', string>>, ask: RunAsk, clock: RunClock) {
    this.runId = ids.runId;
    this.key = ids.key;
    this.#ask = ask;
    this.#clock = clock;
  }

  get bytes(): number {
    return this.#bytes;
  }

  get endedBy(): EndCode | null {
    return this.#endedBy;
  }

  get status(): PobRunStatus {
    return {
      runId: this.runId,
      command: this.#ask.command,
      state: this.state(),
      done: this.#rows.length,
      steps: this.#steps.length,
      left: this.#expected === null ? null : Math.max(0, this.#expected - this.#rows.length),
    };
  }

  get view(): HeldRun {
    const { runId, command, state, left } = this.status;
    return {
      ...{ runId, command, state, left, args: this.#ask.args, endedBy: this.#endedBy },
      head: this.#head,
      rows: [...this.#rows],
      steps: [...this.#steps],
      result: this.#result,
    };
  }

  /** Runs the work to its end. Never rejects: what the work throws is the run's result. */
  async run(): Promise<void> {
    const { limit, work } = this.#ask;
    if (limit.from === 'start') {
      this.armLimit();
    }
    try {
      this.#stop.signal.throwIfAborted();
      const value = await work(this.context());
      this.#bytes += bytesOf(value);
      this.#result = { ok: true, value };
    } catch (e) {
      const error = e instanceof Error ? e : new Error(String(e), { cause: e });
      this.#result = { ok: false, error };
    } finally {
      this.#cancelLimit?.();
    }
  }

  /** The first reason stands. The run is over once its work has settled. */
  end(code: EndCode): void {
    if (this.#result !== null || this.#endedBy !== null) {
      return;
    }
    this.#endedBy = code;
    this.#stop.abort(new RunEnd(code));
  }

  // A settled run is never moved: it was read as it is, and its bytes are counted.
  private context(): RunContext {
    const whileOpen =
      <T>(fn: (given: T) => void) =>
      (given: T): void => {
        if (this.#result === null) {
          fn(given);
        }
      };
    return {
      runId: this.runId,
      signal: this.#stop.signal,
      report: whileOpen((row) => {
        this.report(row);
      }),
      step: whileOpen((text) => {
        this.#steps.push(text);
      }),
      open: whileOpen((head) => {
        // A head stands in place of the one before, so it is counted in its place too.
        const bytes = bytesOf(head);
        this.#bytes += bytes - this.#headBytes;
        this.#headBytes = bytes;
        this.#head = head;
      }),
      expectRows: whileOpen((count) => {
        this.#expected = count;
      }),
    };
  }

  private report(row: unknown): void {
    this.#bytes += bytesOf(row);
    this.#rows.push(row);
    if (this.#ask.limit.from === 'first-row' && this.#rows.length === 1) {
      this.armLimit();
    }
  }

  private armLimit(): void {
    this.#cancelLimit = this.#clock.setTimer(this.#ask.limit.ms, () => {
      this.end('out-of-time');
    });
  }

  private state(): PobRunStatus['state'] {
    if (this.#endedBy === 'cancelled' || this.#endedBy === 'off') {
      return 'cancelled';
    }
    return this.#result === null ? 'running' : 'finished';
  }
}

const inKeyOrder = (_: string, value: unknown): unknown =>
  typeof value === 'object' && value !== null && !Array.isArray(value)
    ? Object.fromEntries(Object.entries(value).toSorted(([a], [b]) => ordinal(a, b)))
    : value;

const keyOf = ({ command, args }: RunAsk): string => {
  const asked = Object.entries(args).filter(([name]) => name !== 'wait_s' && name !== 'rows');
  return JSON.stringify([command, Object.fromEntries(asked)], inKeyOrder);
};

const progressText = ({ runId, command, done, steps, left }: PobRunStatus): string => {
  const parts = [
    `${String(done)} rows done`,
    ...(steps === 0 ? [] : [`${String(steps)} steps done`]),
    left === null ? 'how many are left is not known yet' : `${String(left)} left`,
  ];
  return `${runId} (${command}: ${parts.join(', ')})`;
};

const refused = (error: Refusal): { readonly ok: false; readonly error: Refusal } => ({
  ok: false,
  error,
});

class RunRegistry {
  readonly #deps: RunsDeps;
  readonly #startedAtMs: number;
  /** In the order they started, each with the promise of its end. */
  readonly #live = new Map<Run, Promise<void>>();
  /** In the order they ended. */
  #finished: readonly Run[] = [];
  #stopping = false;

  constructor(deps: RunsDeps) {
    this.#deps = deps;
    this.#startedAtMs = deps.clock.monoMs();
  }

  get statuses(): readonly PobRunStatus[] {
    return [...this.#finished, ...this.#live.keys()].map((run) => run.status);
  }

  start(ask: RunAsk): Result<Started, Refusal> {
    if (this.#stopping) {
      const message = `\`${ask.command}\` was not started: ${END_WORDS.off}.`;
      return refused({ code: 'off', message });
    }
    const key = keyOf(ask);
    const live = [...this.#live.keys()];
    // A run that is being ended takes no new caller: it would hand him the cancel of somebody else.
    const equal = live.find((run) => run.key === key && run.endedBy === null);
    if (equal !== undefined) {
      return { ok: true, value: { runId: equal.runId, attached: true } };
    }
    if (live.length >= MAX_LIVE) {
      const atWork = live.map((run) => progressText(run.status)).join('; ');
      return refused({
        code: 'busy',
        message: `\`${ask.command}\` was not started, ${String(MAX_LIVE)} runs are at work: ${atWork}.`,
        hint: '`run` with one of these ids reads it, with `cancel` it ends it',
      });
    }
    const run = new Run({ runId: this.#deps.newId(), key }, ask, this.#deps.clock);
    this.#live.set(run, this.hold(run));
    return { ok: true, value: { runId: run.runId, attached: false } };
  }

  async read(
    runId: string,
    { waitMs, signal, cancel }: ReadOptions,
  ): Promise<Result<HeldRun, Refusal>> {
    const run = [...this.#live.keys(), ...this.#finished].find((each) => each.runId === runId);
    if (run === undefined) {
      return this.unknown(runId);
    }
    if (cancel === true) {
      run.end('cancelled');
    }
    signal.throwIfAborted();
    const ended = this.#live.get(run);
    if (ended !== undefined && waitMs > 0) {
      await this.wait(ended, waitMs, signal);
    }
    return { ok: true, value: run.view };
  }

  async stop(): Promise<void> {
    this.#stopping = true;
    for (const run of this.#live.keys()) {
      run.end('off');
    }
    await Promise.all(this.#live.values());
  }

  private async hold(run: Run): Promise<void> {
    // The run has to stand in the list before its work reports, ends or throws.
    await Promise.resolve();
    await run.run();
    this.#live.delete(run);
    this.#finished = this.kept([...this.#finished, run]);
  }

  // The newest one stays whatever its size: whoever waited for it has not read it yet.
  private kept(finished: readonly Run[]): readonly Run[] {
    const newest = finished.slice(-MAX_FINISHED);
    let bytes = newest.reduce((sum, run) => sum + run.bytes, 0);
    const from = newest.findIndex((run, at) => {
      const fits = bytes <= MAX_FINISHED_BYTES || at === newest.length - 1;
      bytes -= run.bytes;
      return fits;
    });
    return newest.slice(from);
  }

  private async wait(ended: Promise<void>, ms: number, signal: AbortSignal): Promise<void> {
    const over = Promise.withResolvers<undefined>();
    const leave = (): void => {
      over.resolve(undefined);
    };
    const cancelTimer = this.#deps.clock.setTimer(ms, leave);
    signal.addEventListener('abort', leave, { once: true });
    try {
      await Promise.race([ended, over.promise]);
    } finally {
      cancelTimer();
      signal.removeEventListener('abort', leave);
    }
    signal.throwIfAborted();
  }

  private unknown(runId: string): { readonly ok: false; readonly error: Refusal } {
    const minutes = Math.floor((this.#deps.clock.monoMs() - this.#startedAtMs) / 60_000);
    const ago = minutes === 0 ? 'less than a minute' : `${String(minutes)} min`;
    return refused({
      code: 'unknown-run',
      message: `No run "${runId}" is held. The program started ${ago} ago and holds none from before that; of the finished ones it keeps the newest ${String(MAX_FINISHED)}, fewer when they are big.`,
      hint: 'the same call again starts a new run',
    });
  }
}

export const createRuns = (deps: RunsDeps): Runs => {
  const registry = new RunRegistry(deps);
  return {
    start: (ask) => registry.start(ask),
    read: async (runId, options) => registry.read(runId, options),
    live: () => registry.statuses,
    stop: async () => {
      await registry.stop();
    },
  };
};

// The held runs: a piece of work that outlives the call that started it, read by its id until it is dropped. A registry of runs that own their state: four of a kind work side by side, the next ones wait in the order they came.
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

/** What the work of a run gets. It has to settle soon after `signal` falls: it holds one of the four places of its kind until then. */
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

/** 'quick' = a few measurements, or a wait for somebody outside: such a run never waits behind the long ones. */
type Kind = 'long' | 'quick';

type RunAsk = {
  readonly command: string;
  /** Absent = 'long'. */
  readonly kind?: Kind;
  /** The call's own. `wait_s`, `rows` and `page` only say how it is read: two calls that differ in them alone are equal. */
  readonly args: Readonly<Record<string, unknown>>;
  /** From the start of the work, never while the run waits for its turn. */
  readonly limit: {
    readonly ms: number;
    /** 'first-row' = from the first `report`: what the run waits for before that is not counted. */
    readonly from: 'start' | 'first-row';
  };
  /** Keeps what the work will need, from the call until the work settled. Answers how it is let go. */
  readonly pin?: () => () => void;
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
  /** Only while it is 'queued': the runs of its kind that came before it, at work or waiting. */
  readonly behind?: number;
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
  /** True = this is the live run of an equal call. */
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

const MAX_AT_WORK = 4;
/** Of one kind. A build has some 20 slots and each may be asked alone, so three assistants fit. A waiting run holds its build, 100 KB as a rule. */
const MAX_QUEUED = 64;
const KINDS = ['long', 'quick'] as const satisfies readonly Kind[];
const MAX_FINISHED = 20;
const MAX_FINISHED_BYTES = 64 * 1024 * 1024;

// A structured clone, so a Map, an Infinity and a NaN are counted as what they are.
const bytesOf = (value: unknown): number => serialize(value).byteLength;

class Run {
  readonly runId: string;
  /** Equal for two equal calls. */
  readonly key: string;
  readonly kind: Kind;
  readonly #ask: RunAsk;
  readonly #clock: RunClock;
  readonly #stop = new AbortController();
  readonly #turn = Promise.withResolvers<undefined>();
  #place: 'waits' | 'taken' | 'none' = 'waits';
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
    this.kind = ask.kind ?? 'long';
    this.#ask = ask;
    this.#clock = clock;
  }

  get bytes(): number {
    return this.#bytes;
  }

  get endedBy(): EndCode | null {
    return this.#endedBy;
  }

  /** 'none' = it was ended before its turn came. */
  get place(): 'waits' | 'taken' | 'none' {
    return this.#place;
  }

  status(behind: number): PobRunStatus {
    return {
      runId: this.runId,
      command: this.#ask.command,
      state: this.state(),
      ...(this.#place === 'waits' ? { behind } : {}),
      done: this.#rows.length,
      steps: this.#steps.length,
      left: this.#expected === null ? null : Math.max(0, this.#expected - this.#rows.length),
    };
  }

  view(ahead: number): HeldRun {
    const { runId, command, state, left, behind } = this.status(ahead);
    return {
      ...{ runId, command, state, left, args: this.#ask.args, endedBy: this.#endedBy },
      ...(behind === undefined ? {} : { behind }),
      head: this.#head,
      rows: [...this.#rows],
      steps: [...this.#steps],
      result: this.#result,
    };
  }

  /** Its turn has come. */
  enter(): void {
    this.#place = 'taken';
    this.#turn.resolve(undefined);
  }

  /** Waits for its turn and runs the work to its end. Never rejects: what the work throws is the run's result. */
  async run(): Promise<void> {
    const { limit, pin, work } = this.#ask;
    let release: (() => void) | undefined;
    try {
      release = pin?.();
      await this.#turn.promise;
      this.#stop.signal.throwIfAborted();
      if (limit.from === 'start') {
        this.armLimit();
      }
      const value = await work(this.context());
      this.#bytes += bytesOf(value);
      this.#result = { ok: true, value };
    } catch (e) {
      const error = e instanceof Error ? e : new Error(String(e), { cause: e });
      this.#result = { ok: false, error };
    } finally {
      this.#cancelLimit?.();
      release?.();
    }
  }

  /** The first reason stands. The run is over once its work has settled. */
  end(code: EndCode): void {
    if (this.#result !== null || this.#endedBy !== null) {
      return;
    }
    this.#endedBy = code;
    this.#stop.abort(new RunEnd(code));
    if (this.#place === 'waits') {
      this.#place = 'none';
      this.#turn.resolve(undefined);
    }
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
    if (this.#place === 'waits') {
      return 'queued';
    }
    return this.#result === null ? 'running' : 'finished';
  }
}

const inKeyOrder = (_: string, value: unknown): unknown =>
  typeof value === 'object' && value !== null && !Array.isArray(value)
    ? Object.fromEntries(Object.entries(value).toSorted(([a], [b]) => ordinal(a, b)))
    : value;

/** The arguments that say how a run is read, never what it does. */
export const HOW_READ: readonly string[] = ['wait_s', 'rows', 'page'] as const;

const keyOf = ({ command, args }: RunAsk): string => {
  const asked = Object.entries(args).filter(([name]) => !HOW_READ.includes(name));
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
  /** At work and waiting, in the order they came, each with the promise of its end. */
  readonly #live = new Map<Run, Promise<void>>();
  /** In the order they ended. */
  #finished: readonly Run[] = [];
  #stopping = false;

  constructor(deps: RunsDeps) {
    this.#deps = deps;
    this.#startedAtMs = deps.clock.monoMs();
  }

  get statuses(): readonly PobRunStatus[] {
    return [...this.#finished, ...this.#live.keys()].map((run) => run.status(this.behind(run)));
  }

  start(ask: RunAsk): Result<Started, Refusal> {
    if (this.#stopping) {
      const message = `\`${ask.command}\` was not started: ${END_WORDS.off}.`;
      return refused({ code: 'off', message });
    }
    const key = keyOf(ask);
    // A run that is being ended takes no new caller: it would hand him the cancel of somebody else.
    const equal = [...this.#live.keys()].find((run) => run.key === key && run.endedBy === null);
    if (equal !== undefined) {
      return { ok: true, value: { runId: equal.runId, attached: true } };
    }
    const run = new Run({ runId: this.#deps.newId(), key }, ask, this.#deps.clock);
    if (this.ofKind(run.kind, 'waits').length >= MAX_QUEUED) {
      return this.full(run.kind, ask.command);
    }
    this.#live.set(run, this.hold(run));
    this.fill();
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
    return { ok: true, value: run.view(this.behind(run)) };
  }

  async stop(): Promise<void> {
    this.#stopping = true;
    for (const run of this.#live.keys()) {
      run.end('off');
    }
    await Promise.all(this.#live.values());
  }

  private ofKind(kind: Kind, place: Run['place']): readonly Run[] {
    return [...this.#live.keys()].filter((run) => run.kind === kind && run.place === place);
  }

  private behind(run: Run): number {
    const live = [...this.#live.keys()];
    return live
      .slice(0, Math.max(0, live.indexOf(run)))
      .filter(({ kind, place }) => kind === run.kind && place !== 'none').length;
  }

  /** Gives the free places to those that wait. In one breath with what freed them, so a new call never passes one that waits. */
  private fill(): void {
    for (const kind of KINDS) {
      const free = MAX_AT_WORK - this.ofKind(kind, 'taken').length;
      for (const run of this.ofKind(kind, 'waits').slice(0, Math.max(0, free))) {
        run.enter();
      }
    }
  }

  private full(kind: Kind, command: string): Result<never, Refusal> {
    const atWork = this.ofKind(kind, 'taken').map((run) => progressText(run.status(0)));
    return refused({
      code: 'busy',
      message: `\`${command}\` was not started: ${String(atWork.length)} runs are at work and ${String(MAX_QUEUED)} wait behind them, no more fit. At work: ${atWork.join('; ')}.`,
      hint: '`run` with one of these ids waits for it, with `cancel` it ends it. Then ask the same again',
    });
  }

  private async hold(run: Run): Promise<void> {
    // Its work begins at its turn, so after the run stands in the list.
    await run.run();
    this.#live.delete(run);
    this.#finished = this.kept([...this.#finished, run]);
    this.fill();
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

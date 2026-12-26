// The engines on a hand-driven clock and hand-driven processes (S40 R3 to R6): the test makes a process ready, answer, print and exit. Test code only.
import { fakeClock, flush } from '@exile-workbench/config/testing';
import type { Game } from '@exile-workbench/contracts';
import fc from 'fast-check';
import { expect } from 'vitest';
import type { EngineLoss, EngineReply, NotAccepted, Submitted } from './ask.ts';
import { createEngines, type Engines } from './engine.ts';
import type { EngineEvents, PlaceDeps, StartEngine } from './place.ts';
import type { EngineAnswer, EngineRequest, ToEngine } from './protocol.ts';

// The spec's values, written out: the code under test is not their source.
export const DEADLINE_MS = 60_000;
export const IDLE_MS = 600_000;
export const EXIT_WAIT_MS = 10_000;

export const DIRS = { poe1: 'B:/pob1', poe2: 'B:/pob2' } as const;

/** An answer a test can tell from another one by its `name`. */
export const answerOf = (name: string): EngineAnswer => ({
  ok: true,
  value: [
    {
      name,
      label: '',
      section: '',
      type: 'check',
      choices: [],
      defaultValue: null,
      defaultPlaceholder: null,
    },
  ],
});

export const REFUSED: EngineAnswer = {
  ok: false,
  code: 'refused-by-pob',
  message: 'no such class',
  printed: [],
} as const;

type FakeProcess = {
  readonly dir: string;
  /** The ids of the requests it got, in order. */
  readonly ids: () => readonly number[];
  /** Their texts. */
  readonly xmls: () => readonly string[];
  readonly kills: () => number;
  /** False once the test let it exit: a kill alone ends nothing here. */
  readonly alive: () => boolean;
  readonly ready: () => void;
  /** Answers the newest request it got, or the request `id`, and tells its memory when `bytes` is given. */
  readonly answer: (answer: EngineAnswer, id?: number, bytes?: number) => void;
  /** Gets ready and answers the request it was started for by `name`. */
  readonly serve: (name: string) => Promise<void>;
  readonly print: (line: string) => void;
  readonly exit: (code: number) => void;
};

const fakeProcess = (dir: string, events: EngineEvents) => {
  const sent: ToEngine[] = [];
  const state = { kills: 0, alive: true };
  const fake: FakeProcess = {
    dir,
    ids: () => sent.map(({ id }) => id),
    xmls: () => sent.map(({ request }) => ('xml' in request ? request.xml : '')),
    kills: () => state.kills,
    alive: () => state.alive,
    ready: () => {
      events.onMessage({ ready: true });
    },
    answer: (answer, id = sent.at(-1)?.id ?? 0, bytes) => {
      events.onMessage({ id, answer, ...(bytes === undefined ? {} : { workingSetBytes: bytes }) });
    },
    serve: async (name) => {
      fake.ready();
      fake.answer(answerOf(name));
      await flush();
    },
    print: events.onPrinted,
    exit: (code) => {
      state.alive = false;
      events.onExit(code);
    },
  };
  return {
    fake,
    port: {
      send: (message: ToEngine): void => {
        sent.push(message);
      },
      kill: (): void => {
        state.kills += 1;
      },
    },
  };
};

type FakeProcesses = {
  /** Every process ever started, oldest first. */
  readonly started: () => readonly FakeProcess[];
  /** Started and not yet exited, of one PoB folder. */
  readonly alive: (dir: string) => readonly FakeProcess[];
  /** The n-th process ever started, from 1. */
  readonly nth: (n: number) => FakeProcess;
};

const fakeStarter = (): FakeProcesses & { readonly start: StartEngine } => {
  const all: FakeProcess[] = [];
  return {
    start: (dir, events) => {
      const { fake, port } = fakeProcess(dir, events);
      all.push(fake);
      return port;
    },
    started: () => all,
    alive: (dir) => all.filter((p) => p.dir === dir && p.alive()),
    nth: (n) => {
      const found = all[n - 1];
      if (found === undefined) {
        throw new Error(`no process ${String(n)} was started`);
      }
      return found;
    },
  };
};

/** Where one request stands. */
type Outcome =
  | { readonly kind: 'waits' }
  | { readonly kind: 'answered'; readonly reply: EngineReply | NotAccepted }
  | { readonly kind: 'rejected'; readonly error: unknown };

export const WAITS = { kind: 'waits' } as const;
export const answered = (reply: EngineAnswer): Outcome => ({ kind: 'answered', reply });
export const got = (name: string): Outcome => answered(answerOf(name));
/** A matcher of a loss whose message holds `says`. */
export const lost = (
  code: EngineLoss['code'] | NotAccepted['code'],
  o: { readonly says?: string; readonly printed?: readonly string[] } = {},
): unknown => {
  const message: unknown = expect.stringContaining(o.says ?? '');
  return { kind: 'answered', reply: { ok: false, code, message, printed: o.printed ?? [] } };
};

type AskFields = Partial<Submitted> & { readonly game?: Game };

/** What both kinds of engines answer to: the rig asks them alike. */
type Asked = Pick<Engines, 'state' | 'stop'> & {
  readonly ask: (
    game: Game,
    request: EngineRequest,
    options: Submitted,
  ) => Promise<EngineReply | NotAccepted>;
};

export type Rig<E extends Asked = Asked> = FakeProcesses & {
  readonly engines: E;
  /** The codes logged, in order. */
  readonly warned: readonly unknown[];
  readonly advance: (ms: number) => Promise<void>;
  /** Timers still armed. */
  readonly pending: () => number;
  /** Asks, and answers a look at where the request stands. */
  readonly ask: (xml: string, o?: AskFields) => () => Outcome;
  /** Stops, and answers a look at whether the stop has resolved. */
  readonly stop: () => () => boolean;
};

type WrapStart = (start: StartEngine) => StartEngine;

/** Engines over fakes. `wrapStart` puts a fault in front of the fake start. */
export const rigOf = <E extends Asked>(
  make: (deps: PlaceDeps) => E,
  wrapStart: WrapStart = (start) => start,
): Rig<E> => {
  const time = fakeClock();
  const { start, ...processes } = fakeStarter();
  const warned: unknown[] = [];
  const engines = make({
    start: wrapStart(start),
    clock: { monoMs: time.clock.now, setTimer: time.clock.setTimer },
    log: {
      warn: (fields) => {
        warned.push(fields['code']);
      },
    },
    dirs: DIRS,
  });
  return {
    ...processes,
    engines,
    warned,
    advance: time.advance,
    pending: time.pending,
    ask: (xml, o = {}) => {
      let outcome: Outcome = WAITS;
      const { game = 'poe2', signal = new AbortController().signal, ...rest } = o;
      engines.ask(game, { op: 'measure', xml, changes: [] }, { signal, ...rest }).then(
        (reply) => {
          outcome = { kind: 'answered', reply };
        },
        (error: unknown) => {
          outcome = { kind: 'rejected', error };
        },
      );
      return () => outcome;
    },
    stop: () => {
      let stopped = false;
      engines.stop().then(
        () => {
          stopped = true;
        },
        () => undefined,
      );
      return () => stopped;
    },
  };
};

/** One engine per game over fakes. */
export const rig = (wrapStart?: WrapStart): Rig<Engines> => rigOf(createEngines, wrapStart);

/** What can happen to the process, or to a caller, of one game. */
const GAME_EVENTS = [
  'ask',
  'abort',
  'ready',
  'answer',
  'refuse',
  'stray',
  'exit',
  'exit-if-killed',
] as const;

type Step =
  | { readonly do: (typeof GAME_EVENTS)[number]; readonly game: Game }
  | { readonly do: 'advance'; readonly ms: number };

export const stepArbitrary = (): fc.Arbitrary<Step> =>
  fc.oneof(
    {
      weight: 5,
      arbitrary: fc.record({
        do: fc.constantFrom(...GAME_EVENTS),
        game: fc.constantFrom<Game>('poe1', 'poe2'),
      }),
    },
    {
      weight: 1,
      arbitrary: fc.record({
        do: fc.constant('advance' as const),
        ms: fc.constantFrom(1000, EXIT_WAIT_MS, DEADLINE_MS, IDLE_MS),
      }),
    },
  );

type Caller = { readonly outcome: () => Outcome; readonly controller: AbortController };

/** One step on the rig. A step with nothing to act on does nothing. */
const runStep = (t: Rig, callers: Caller[], step: Exclude<Step, { readonly do: 'advance' }>) => {
  const live = t.alive(DIRS[step.game])[0];
  switch (step.do) {
    case 'ask': {
      const controller = new AbortController();
      const xml = `ask ${String(callers.length)}`;
      const outcome = t.ask(xml, { game: step.game, signal: controller.signal });
      callers.push({ outcome, controller });
      return;
    }
    case 'abort':
      callers.findLast((c) => c.outcome().kind === 'waits')?.controller.abort();
      return;
    case 'ready':
      live?.ready();
      return;
    case 'answer':
      live?.answer(answerOf('any'));
      return;
    case 'refuse':
      live?.answer(REFUSED);
      return;
    case 'stray':
      live?.answer(answerOf('stray'), -1);
      return;
    case 'exit':
      live?.exit(1);
      return;
    case 'exit-if-killed':
      if (live !== undefined && live.kills() > 0) {
        live.exit(1);
      }
  }
};

type Seen = {
  readonly started: number;
  /** The most processes of one game alive at once, counted on the processes themselves. */
  readonly mostAlive: number;
  /** Steps after which `state()` counted other than the processes. */
  readonly miscounted: number;
  /** The most times one request was sent. */
  readonly mostSent: number;
  readonly stopped: boolean;
  /** Processes started after the stop. */
  readonly startedLate: number;
  /** Callers with no answer at the end. */
  readonly waiting: number;
};

/** Runs `before`, the stop, `after` and the wait for the exits, and tells what was seen. */
export const randomRun = async (before: readonly Step[], after: readonly Step[]): Promise<Seen> => {
  const t = rig();
  const callers: Caller[] = [];
  const count = { mostAlive: 0, miscounted: 0 };
  const run = async (steps: readonly Step[]): Promise<void> => {
    for (const step of steps) {
      if (step.do === 'advance') {
        await t.advance(step.ms);
      } else {
        runStep(t, callers, step);
        await flush(5);
      }
      const [poe1, poe2] = [t.alive(DIRS.poe1).length, t.alive(DIRS.poe2).length];
      const told = t.engines.state().alive;
      count.mostAlive = Math.max(count.mostAlive, poe1, poe2);
      count.miscounted += told.poe1 === poe1 && told.poe2 === poe2 ? 0 : 1;
    }
  };
  await run(before);
  const started = t.started().length;
  const stopped = t.stop();
  await run(after);
  await t.advance(EXIT_WAIT_MS);
  const sent = t.started().flatMap((p) => p.xmls());
  return {
    ...count,
    started,
    mostSent: Math.max(0, ...sent.map((xml) => sent.filter((x) => x === xml).length)),
    stopped: stopped(),
    startedLate: t.started().length - started,
    waiting: callers.filter((c) => c.outcome().kind === 'waits').length,
  };
};

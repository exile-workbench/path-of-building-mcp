// A random run of the pool: callers, processes, clock and machine moved by one seed, every invariant looked at inside each event. Test code only.
import { fakeClock, flush } from '@exile-workbench/config/testing';
import type { Game } from '@exile-workbench/contracts';
import type { EngineReply, NotAccepted } from './ask.ts';
import { answerOf, DIRS, EXIT_WAIT_MS } from './fake-process.testkit.ts';
import type { StartEngine } from './place.ts';
import { Process, xmlOf } from './pool-process.testkit.ts';
import { GAMES, planOf, type Step } from './pool-steps.testkit.ts';
import { GB, isReference, references, World } from './pool.testkit.ts';
import { createPool } from './pool.ts';
import type { ToEngine } from './protocol.ts';

/** Few enough to be full in many runs. */
const ROOM = 16;

type Caller = {
  readonly name: string;
  readonly game: Game;
  readonly runId: string | null;
  readonly refuses: number;
  readonly controller: AbortController;
};

/** One caller's fate, counted: an answer that comes twice or late is seen. */
class Fate {
  sent = 0;
  looks = 0;
  settled = false;
  reply: EngineReply | NotAccepted | null = null;
}

/** The pool, its world and what was seen of them. */
class Run {
  readonly broken: string[] = [];
  readonly count = { starts: 0, mostAlive: 0, refused: 0, off: 0, retried: 0, stuck: 0, busy: 0 };
  readonly #time = fakeClock({ flushTicks: 4 });
  readonly #world = new World();
  readonly #callers: Caller[] = [];
  readonly #fates = new Map<string, Fate>();
  readonly #processes: Process[] = [];
  readonly #pool;
  #noStart = false;
  #stopCalled = false;
  #stopDone = false;

  constructor() {
    this.#pool = createPool({
      start: this.#start,
      clock: { monoMs: this.#time.clock.now, setTimer: this.#time.clock.setTimer },
      log: {
        warn: ({ code }) => {
          this.count.stuck += code === 'pob.engine-stuck' ? 1 : 0;
        },
      },
      dirs: DIRS,
      room: { requests: ROOM, bytes: Infinity },
      machine: this.#world.machine(),
      references: references(),
    });
  }

  /** The order of the requests, written out anew: the code under test is not its source. */
  #cap(): number {
    const { game, freeGb, max } = this.#world;
    const held = this.#living().reduce((sum, p) => sum + (p.bytes ?? 1.5 * GB), 0);
    const memory = Math.floor((freeGb * GB + held - (game === false ? 4 : 8) * GB) / (1.5 * GB));
    return Math.max(1, Math.min(memory, game === false ? 6 : 2, max === 'auto' ? 99 : max));
  }

  #living(): readonly Process[] {
    return this.#processes.filter((p) => p.alive);
  }

  readonly #start: StartEngine = (dir, events) => {
    if (this.#stopCalled) {
      this.broken.push('a process started after the stop');
    }
    if (this.#noStart) {
      this.#noStart = false;
      throw new Error('no process');
    }
    const cap = this.#cap();
    const process = new Process(dir === DIRS.poe1 ? 'poe1' : 'poe2', events, cap);
    this.#processes.push(process);
    this.count.starts += 1;
    if (this.#living().length > cap) {
      this.broken.push(
        `${String(this.#living().length)} processes live, the cap is ${String(cap)}`,
      );
    }
    return {
      send: (message) => {
        this.#onSend(process, message);
      },
      kill: () => {
        process.kill();
      },
    };
  };

  #onSend(process: Process, message: ToEngine): void {
    const xml = xmlOf(message);
    if (process.holds !== null || process.killed || !process.alive || this.#stopCalled) {
      this.broken.push(`"${xml}" was sent to an engine that could not take it`);
    }
    process.receive(message);
    const isProof = isReference(xml);
    if (isProof !== (process.stage === 'proof')) {
      this.broken.push(`"${xml}" was sent in the stage ${process.stage}`);
    }
    if (!isProof) {
      this.#onRow(process, xml);
    }
  }

  #onRow(process: Process, name: string): void {
    const caller = this.#callers.find((c) => c.name === name);
    const fate = this.#fates.get(name);
    if (caller === undefined || fate === undefined || caller.game !== process.game) {
      this.broken.push(`"${name}" went to the wrong game`);
      return;
    }
    fate.sent += 1;
    this.count.retried += fate.sent === 2 ? 1 : 0;
    if (fate.sent > 2 || fate.settled || caller.controller.signal.aborted) {
      this.broken.push(`"${name}" was sent ${String(fate.sent)} times, or after its end`);
    }
    this.#checkSeat(process, name);
    // No row of a run goes to an engine while a single request of the game has not had one.
    const passed = this.#callers.find(
      (c) => c.game === caller.game && c.runId === null && this.#isUntouched(c),
    );
    if (caller.runId !== null && passed !== undefined) {
      this.broken.push(`"${name}" went before the single request "${passed.name}"`);
    }
  }

  /** A game with requests, no engine and no seat to come gets one after a row for a single request, after 10 for a run. */
  #checkSeat(process: Process, name: string): void {
    const living = this.#living();
    const starved = this.#callers.find(
      (c) =>
        c.game !== process.game &&
        this.#isUntouched(c) &&
        process.served >= (c.runId === null ? 1 : 10) &&
        living.every((p) => p.game === process.game && !p.killed),
    );
    if (starved !== undefined && living.length >= this.#cap()) {
      this.broken.push(`"${name}" was sent while "${starved.name}" has no engine and no seat`);
    }
  }

  #isUntouched({ name, controller }: Caller): boolean {
    const fate = this.#fates.get(name);
    return fate?.sent === 0 && !fate.settled && !controller.signal.aborted;
  }

  #waiting(): readonly Caller[] {
    return this.#callers.filter((c) => this.#fates.get(c.name)?.settled === false);
  }

  #ask(game: Game, runId: string | null, refuses: number): void {
    const name = `${runId ?? 'single'} #${String(this.#callers.length)}`;
    const caller = { name, game, runId, refuses, controller: new AbortController() };
    const fate = new Fate();
    this.#callers.push(caller);
    this.#fates.set(name, fate);
    const settle = (reply: EngineReply | NotAccepted | null): void => {
      fate.settled = true;
      fate.reply = reply;
      this.#checkReply(caller, fate);
    };
    this.#pool
      .ask(
        game,
        { op: 'measure', xml: name, changes: [] },
        {
          signal: caller.controller.signal,
          ...(runId === null ? {} : { runId }),
          accept: () => {
            fate.looks += 1;
            return fate.looks > refuses;
          },
        },
      )
      .then(settle, () => {
        settle(null);
      });
  }

  #checkReply({ name, runId, refuses, controller }: Caller, { reply, looks }: Fate): void {
    if (reply === null) {
      if (!controller.signal.aborted) {
        this.broken.push(`"${name}" was rejected, and its caller is there`);
      }
      return;
    }
    if (reply.ok) {
      const own = JSON.stringify(reply) === JSON.stringify(answerOf(name));
      if (!own || looks !== refuses + 1) {
        this.broken.push(`"${name}" got another answer than its own`);
      }
      return;
    }
    this.count.busy += reply.code === 'busy' ? 1 : 0;
    if (reply.code === 'busy' && runId !== null) {
      this.broken.push(`"${name}" is a row and was refused as busy`);
    }
    this.count.refused += reply.code === 'not-accepted' ? 1 : 0;
    this.count.off += reply.code === 'off' && !this.#stopCalled ? 1 : 0;
    if (reply.code === 'not-accepted' && (looks < 1 || looks > 2)) {
      this.broken.push(`"${name}" was not accepted after ${String(looks)} answers`);
    }
  }

  async step(step: Step): Promise<void> {
    const living = this.#living();
    switch (step.do) {
      case 'ask':
        for (let i = 0; i < step.count; i += 1) {
          this.#ask(step.game, step.runId, step.refuses);
        }
        break;
      case 'serve':
      case 'fault': {
        const process = living[step.pick % Math.max(1, living.length)];
        if (process === undefined) {
          break;
        }
        if (step.do === 'serve') {
          process.serve();
        } else {
          process.fail(step.fault);
        }
        break;
      }
      case 'abort': {
        const waiting = this.#waiting();
        waiting[step.pick % Math.max(1, waiting.length)]?.controller.abort();
        break;
      }
      case 'cancel':
        for (const { controller } of this.#waiting().filter((c) => c.runId === step.runId)) {
          controller.abort();
        }
        break;
      case 'advance':
        await this.#time.advance(step.ms);
        break;
      case 'machine':
        this.#world.freeGb = step.freeGb;
        this.#world.max = step.max;
        this.#noStart = step.noStart;
        this.#world.setGame(step.game);
    }
    await flush(6);
    this.#look();
  }

  #look(): void {
    const living = this.#living();
    const cap = this.#cap();
    for (const process of living) {
      process.raiseCap(cap);
    }
    this.count.mostAlive = Math.max(this.count.mostAlive, living.length);
    if (living.length > (living[0]?.highestCap ?? 0)) {
      this.broken.push(`${String(living.length)} processes live above every cap since the oldest`);
    }
    for (const game of GAMES) {
      const singles = this.#callers.filter(
        (c) => c.game === game && c.runId === null && this.#isUntouched(c),
      ).length;
      // The room and those that came back from engines that ended before they were sent: at most one of each of 6 places.
      if (singles > ROOM + 6) {
        this.broken.push(`${String(singles)} single requests of ${game} wait`);
      }
    }
    const told = this.#pool.state().alive;
    if (GAMES.some((game) => told[game] !== living.filter((p) => p.game === game).length)) {
      this.broken.push('the state counts other processes than there are');
    }
    if (this.#stopCalled && this.#waiting().length > 0) {
      this.broken.push('a caller waits after the stop');
    }
  }

  stop(): void {
    this.#stopCalled = true;
    this.#pool.stop().then(
      () => {
        this.#stopDone = true;
      },
      () => undefined,
    );
  }

  /** Every process does its work and no time passes: whoever still waits then would wait for ever. */
  async settle(): Promise<void> {
    this.#noStart = false;
    let rounds = 0;
    while (this.#waiting().length > 0) {
      rounds += 1;
      const moved = this.#living().filter((process) => process.serve());
      await flush(6);
      this.#look();
      if (moved.length === 0 || rounds > 5000) {
        this.broken.push(`"${this.#waiting()[0]?.name ?? ''}" waits and no process has work`);
        return;
      }
    }
  }

  async end(): Promise<void> {
    await this.#time.advance(EXIT_WAIT_MS);
    if (!this.#stopDone) {
      this.broken.push('the stop did not end');
    }
    for (const left of this.#living()) {
      left.exit();
    }
    if (this.#time.pending() > 0) {
      this.broken.push('a timer is left after the stop');
    }
  }
}

type Seen = Run['count'] & {
  /** What broke an invariant, none = all held. */
  readonly broken: readonly string[];
  /** 1 = the stop fell inside the run. */
  readonly stoppedInside: number;
};

/** The run of one seed, through its stop. */
export const randomPoolRun = async (seed: number): Promise<Seen> => {
  const { steps, stopAt } = planOf(seed);
  const run = new Run();
  for (const [i, step] of steps.entries()) {
    if (i === stopAt) {
      run.stop();
    }
    await run.step(step);
  }
  if (stopAt >= steps.length) {
    await run.settle();
    run.stop();
  }
  await flush();
  await run.end();
  return { ...run.count, broken: run.broken, stoppedInside: stopAt < steps.length ? 1 : 0 };
};

// The pool over the fakes of fake-process.testkit.ts and a hand-set machine: the test boots, proves and answers each engine. Test code only.
import { flush } from '@exile-workbench/config/testing';
import { z } from 'zod';
import type { Machine } from './cap.ts';
import type { WaitingRoom } from './ask.ts';
import { answerOf, rigOf, type Rig } from './fake-process.testkit.ts';
import { createPool } from './pool.ts';
import type { EngineAnswer } from './protocol.ts';
import type { References } from './reference.ts';

export const GB: number = 1024 ** 3;

const isObject = (value: unknown): boolean => typeof value === 'object' && value !== null;

/** An answer of `measure` that holds outputs alone: the pool reads nothing else of it. */
const measuredAs = (outputs: Readonly<Record<string, number>>): EngineAnswer =>
  z
    .custom<EngineAnswer>(isObject)
    .parse({ ok: true, value: { outputs: new Map(Object.entries(outputs)) } });

/** What every fake engine has to read off its reference build: Life 1, Mana 2. */
export const references = (): References => {
  const outputs = new Map([
    ['Life', 1],
    ['Mana', 2],
  ]);
  return { poe1: { xml: 'reference poe1', outputs }, poe2: { xml: 'reference poe2', outputs } };
};
export const isReference = (xml: string): boolean => xml.startsWith('reference ');

export const good = (): EngineAnswer => measuredAs({ Life: 1, Mana: 2 });
/** Life another number, Mana not there. */
export const wrong = (): EngineAnswer => measuredAs({ Life: 1.1 });

/** The `Life` of an answer, as a caller's `accept` reads it. */
export const lifeIn = (value: unknown): number =>
  z
    .object({ outputs: z.map(z.string(), z.number()) })
    .parse(value)
    .outputs.get('Life') ?? NaN;

/** The machine as the test sets it: 16 logical processors. */
export class World {
  game: boolean | null = true;
  freeGb = 32;
  max: number | 'auto' = 'auto';
  readonly #listeners = new Set<() => void>();

  get listeners(): number {
    return this.#listeners.size;
  }

  /** Sets the game and tells the pool. */
  setGame(game: boolean | null): void {
    this.game = game;
    for (const tell of this.#listeners) {
      tell();
    }
  }

  machine(): Machine {
    return {
      logicalProcessors: 16,
      freeBytes: () => this.freeGb * GB,
      gameRunning: () => this.game,
      maxEngines: () => this.max,
      onGameChange: (fn) => {
        this.#listeners.add(fn);
        return () => {
          this.#listeners.delete(fn);
        };
      },
    };
  }
}

/** The test's hand on the processes, each named by its number from 1. */
type Driver = {
  /** Makes a process ready and lets it read its reference build right. */
  readonly boot: (n: number) => Promise<void>;
  /** The requests a process got, without its reference build. */
  readonly rows: (n: number) => readonly string[];
  /** Lets a process answer what it holds by its own name, which has to be `name` when that is given. */
  readonly row: (n: number, name?: string) => Promise<void>;
  /** Serves every process until none holds anything. */
  readonly drain: () => Promise<void>;
};

const driverOf = (t: Rig): Driver => {
  const answered = new Map<number, number>();
  const rows: Driver['rows'] = (n) =>
    t
      .nth(n)
      .xmls()
      .filter((xml) => !isReference(xml));
  const row: Driver['row'] = async (n, name) => {
    const held = rows(n).at(-1);
    if (held === undefined || (name !== undefined && held !== name)) {
      throw new Error(`process ${String(n)} holds ${String(held)}, not ${String(name)}`);
    }
    answered.set(n, rows(n).length);
    t.nth(n).answer(answerOf(held));
    await flush();
  };
  const boot: Driver['boot'] = async (n) => {
    t.nth(n).ready();
    t.nth(n).answer(good());
    await flush();
  };
  /** What a sound process does next, null = nothing is asked of it. */
  const next = (n: number): (() => Promise<void>) | null => {
    const engine = t.nth(n);
    if (!engine.alive()) {
      return null;
    }
    if (engine.kills() > 0) {
      return async () => {
        engine.exit(1);
        await flush();
      };
    }
    if (engine.xmls().length === 0) {
      return async () => {
        await boot(n);
      };
    }
    return rows(n).length > (answered.get(n) ?? 0)
      ? async () => {
          await row(n);
        }
      : null;
  };
  const drain = async (): Promise<void> => {
    for (let moved = true; moved;) {
      moved = false;
      for (let n = 1; n <= t.started().length; n += 1) {
        const act = next(n);
        moved = act !== null || moved;
        await act?.();
      }
    }
  };
  return { boot, rows, row, drain };
};

type PoolRig = Rig &
  Driver & {
    readonly world: World;
    readonly setGame: (game: boolean | null) => void;
    readonly listeners: () => number;
    /** Processes of both games that have not exited. */
    readonly living: () => number;
    /** Asks `count` rows of one run, named `<runId> 1` and on. */
    readonly list: (
      runId: string,
      count: number,
      signal?: AbortSignal,
    ) => readonly ReturnType<Rig['ask']>[];
    readonly names: (runId: string, count: number) => readonly string[];
    readonly named: (name: string) => EngineAnswer;
    readonly lifeOf: (life: number) => EngineAnswer;
  };

const names: PoolRig['names'] = (runId, count) =>
  Array.from({ length: count }, (_, i) => `${runId} ${String(i + 1)}`);

/** The game runs at the start, so the cap is 2. `room` absent = the pool's own. */
export const poolRig = (room?: WaitingRoom): PoolRig => {
  const world = new World();
  const t = rigOf((deps) =>
    createPool({
      ...{ ...deps, machine: world.machine(), references: references() },
      ...(room === undefined ? {} : { room }),
    }),
  );
  return {
    ...t,
    ...driverOf(t),
    world,
    setGame: (game) => {
      world.setGame(game);
    },
    listeners: () => world.listeners,
    living: () => t.started().filter((p) => p.alive()).length,
    list: (runId, count, signal) =>
      names(runId, count).map((name) =>
        t.ask(name, { runId, ...(signal === undefined ? {} : { signal }) }),
      ),
    names,
    named: answerOf,
    lifeOf: (life) => measuredAs({ Life: life }),
  };
};

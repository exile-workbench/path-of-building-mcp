// Engines over both games: what callers see of them, and `createEngines`, one place per game with its queue in order. The daemon's own is the pool (pool.ts).
import type { Game } from '@exile-workbench/contracts';
import {
  hasRoom,
  submit,
  WAITING_ROOM,
  type Ask,
  type AskOptions,
  type EngineReply,
} from './ask.ts';
import type { PoolCap } from './cap.ts';
import { Place, STOPPING, type PlaceDeps, type PlaceOwner } from './place.ts';
import type { EngineRequest } from './protocol.ts';

export type EnginesState = {
  /** Processes that are not gone yet: one that is being ended counts. */
  readonly alive: Readonly<Record<Game, number>>;
  /** On the monotonic clock. `reason` holds no path and nothing PoB printed: `/status` needs no token. */
  readonly lastDeath: {
    readonly atMonoMs: number;
    readonly game: Game;
    readonly reason: string;
  } | null;
  /** The pool's limit now. Absent where one engine per game runs. */
  readonly cap?: PoolCap;
};

export type Engines = {
  readonly ask: (game: Game, request: EngineRequest, options: AskOptions) => Promise<EngineReply>;
  readonly state: () => EnginesState;
  /** Answers every request `off` and resolves once each process is gone, or is given up after 10 s. */
  readonly stop: () => Promise<void>;
};

export const IDLE_MS = 600_000;

/** One place for one game, with its queue in order. */
class GameEngine {
  readonly #game: Game;
  readonly #place: Place;
  readonly #stopped = Promise.withResolvers<undefined>();
  #queue: Ask[] = [];
  #stopping = false;

  constructor(game: Game, deps: PlaceDeps, onDeath: PlaceOwner['onDeath']) {
    this.#game = game;
    this.#place = new Place(game, deps, {
      onChange: () => {
        this.#next();
      },
      onDeath,
      onReturned: (ask) => {
        this.#queue.unshift(ask);
      },
      onUnsent: () => false,
      onProof: () => undefined,
    });
  }

  get alive(): number {
    return this.#place.kind === 'empty' ? 0 : 1;
  }

  enter(ask: Ask): void {
    if (!hasRoom(this.#queue, ask, WAITING_ROOM)) {
      ask.refuseBusy(this.#game, this.#queue);
      return;
    }
    this.#queue.push(ask);
    this.#next();
  }

  // A sent request stays with its engine: PoB cannot be interrupted, and a kill would cost the next caller a start.
  leave(ask: Ask): void {
    this.#queue = this.#queue.filter((waiting) => waiting !== ask);
    if (this.#place.unsent === ask) {
      this.#place.idle(IDLE_MS);
      this.#next();
    }
  }

  async stop(): Promise<void> {
    if (!this.#stopping) {
      this.#stopping = true;
      this.#place.stop();
      this.#next();
    }
    await this.#stopped.promise;
  }

  /** The one place that moves the queue on: every event that frees or ends an engine comes here. */
  #next(): void {
    const { kind, unsent } = this.#place;
    if (this.#stopping) {
      this.#refuseAll(STOPPING);
      if (kind === 'empty' || kind === 'stuck') {
        this.#stopped.resolve(undefined);
      }
      return;
    }
    if (kind === 'stuck') {
      this.#refuseAll(
        `the last Path of Building process of ${this.#game} was ended and is still there: no second one starts beside it`,
      );
      return;
    }
    if (kind === 'ending' || kind === 'busy' || (kind === 'starting' && unsent !== null)) {
      return;
    }
    const ask = unsent ?? this.#queue.shift();
    if (ask === undefined) {
      this.#place.idle(IDLE_MS);
    } else if (kind === 'empty') {
      this.#place.start(this.#game, ask);
    } else {
      this.#place.hold(ask);
    }
  }

  #refuseAll(message: string): void {
    const waiting = this.#queue;
    this.#queue = [];
    for (const ask of waiting) {
      ask.lose('off', message);
    }
  }
}

/** One engine per game, started by its first request. */
export const createEngines = (deps: PlaceDeps): Engines => {
  let lastDeath: EnginesState['lastDeath'] = null;
  const engineOf = (game: Game): GameEngine =>
    new GameEngine(game, deps, (of, reason) => {
      lastDeath = { atMonoMs: deps.clock.monoMs(), game: of, reason };
    });
  const engines = { poe1: engineOf('poe1'), poe2: engineOf('poe2') };
  return {
    ask: async (game, request, options) =>
      await submit(request, options, {
        enter: (ask) => {
          engines[game].enter(ask);
        },
        leave: (ask) => {
          engines[game].leave(ask);
        },
      }),
    state: () => ({
      alive: { poe1: engines.poe1.alive, poe2: engines.poe2.alive },
      lastDeath,
    }),
    stop: async () => {
      await Promise.all([engines.poe1.stop(), engines.poe2.stop()]);
    },
  };
};

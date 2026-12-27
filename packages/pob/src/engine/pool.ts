// The engines of both games over one cap: a scheduler over the places of place.ts. It alone knows who waits, whose turn it is and how many may live; the life of one process is the place's.
import type { Game } from '@exile-workbench/contracts';
import {
  DEADLINE_MS,
  hasRoom,
  submit,
  WAITING_ROOM,
  type Ask,
  type EngineReply,
  type NotAccepted,
  type Submitted,
  type Unchecked,
  type WaitingRoom,
} from './ask.ts';
import { capOf, POOL_LIMITS, type Machine, type PoolCap } from './cap.ts';
import { IDLE_MS, type Engines, type EnginesState } from './engine.ts';
import { Place, STOPPING, type PlaceDeps, type PlaceOwner } from './place.ts';
import type { EngineRequest } from './protocol.ts';
import type { References } from './reference.ts';
import { Waiting } from './waiting.ts';

const GAMES = ['poe1', 'poe2'] as const satisfies readonly Game[];
/** So many new engines in a row that read their reference build wrong put their game off. */
const UNPROVEN_IN_A_ROW = 2;
const NAMES_SHOWN = 20;

type PoolDeps = PlaceDeps & {
  readonly machine: Machine;
  readonly references: References;
  /** The test seam: a small room is soon full. Absent in production. */
  readonly room?: WaitingRoom;
};

/** `Engines` whose `ask` also takes an `accept`: an answer it does not take ends its engine, and a new one is asked once. */
export type Pool = Omit<Engines, 'ask'> & {
  readonly ask: {
    (game: Game, request: EngineRequest, options: Unchecked): Promise<EngineReply>;
    (game: Game, request: EngineRequest, options: Submitted): Promise<EngineReply | NotAccepted>;
  };
};

/** What the pool remembers of one game. */
class GameLine {
  readonly waiting = new Waiting();
  /** Why the game answers nothing, until the daemon starts anew. */
  off: string | null = null;
  unprovenInARow = 0;
  /** An extra engine failed before it took a request: no other one is tried until a request of the game has ended. */
  growthHeld = false;
  /** The number of its last start, over both games. */
  lastStart = 0;
}

class EnginePool {
  readonly #deps: PoolDeps;
  readonly #games = { poe1: new GameLine(), poe2: new GameLine() } as const;
  readonly #places: Place[] = [];
  readonly #owner: PlaceOwner;
  readonly #unlisten: () => void;
  readonly #stopped = Promise.withResolvers<undefined>();
  /** The number of each place's last start. */
  readonly #startOf = new WeakMap<Place, number>();
  /** A request whose answer was not accepted, with the number of starts by then: only a later engine is a new one to it. */
  readonly #refusedAt = new WeakMap<Ask, number>();
  #starts = 0;
  #lastDeath: EnginesState['lastDeath'] = null;
  #stopping = false;
  #moving = false;
  #moveAgain = false;

  constructor(deps: PoolDeps) {
    this.#deps = deps;
    this.#owner = this.#asOwner();
    this.#unlisten = deps.machine.onGameChange(() => {
      this.#move();
    });
  }

  // The rows of a run share one build and are bounded by their list: only single requests are counted.
  enter(game: Game, ask: Ask): void {
    const { waiting } = this.#games[game];
    const { singles } = waiting;
    if (ask.runId === null && !hasRoom(singles, ask, this.#deps.room ?? WAITING_ROOM)) {
      ask.refuseBusy(game, singles);
      return;
    }
    waiting.add(ask);
    this.#move();
  }

  // A sent one stays with its engine, an unsent one is taken off its engine by the round.
  leave(game: Game, ask: Ask): void {
    this.#games[game].waiting.remove(ask);
    this.#move();
  }

  state(): EnginesState {
    const alive = (game: Game): number =>
      this.#places.filter((p) => p.kind !== 'empty' && p.game === game).length;
    return {
      alive: { poe1: alive('poe1'), poe2: alive('poe2') },
      lastDeath: this.#lastDeath,
      cap: this.#cap(),
    };
  }

  async stop(): Promise<void> {
    if (!this.#stopping) {
      this.#stopping = true;
      this.#unlisten();
      for (const place of this.#places) {
        place.stop();
      }
      this.#move();
    }
    await this.#stopped.promise;
  }

  #asOwner(): PlaceOwner {
    return {
      onChange: () => {
        this.#move();
      },
      onDeath: (game, reason) => {
        this.#lastDeath = { atMonoMs: this.#deps.clock.monoMs(), game, reason };
      },
      onReturned: (ask, { game, cause }) => {
        if (cause === 'not-accepted') {
          this.#refusedAt.set(ask, this.#starts);
        }
        this.#games[game].waiting.putBack(ask);
      },
      // With a sound engine beside it the failed start is the engine's fault alone, and the request waits on.
      onUnsent: (ask, game) => {
        const line = this.#games[game];
        if (!this.#of(game).some((p) => p.kind === 'free' || p.kind === 'busy')) {
          return false;
        }
        line.growthHeld = true;
        line.waiting.putBack(ask);
        return true;
      },
      onProof: (game, differing) => {
        this.#onProof(game, differing);
      },
    };
  }

  #onProof(game: Game, differing: readonly string[]): void {
    const line = this.#games[game];
    line.unprovenInARow = differing.length === 0 ? 0 : line.unprovenInARow + 1;
    if (line.unprovenInARow >= UNPROVEN_IN_A_ROW) {
      const left = differing.length - NAMES_SHOWN;
      const more = left > 0 ? ` and ${String(left)} more` : '';
      const names = differing.slice(0, NAMES_SHOWN).join(', ');
      line.off = `two new Path of Building processes of ${game} in a row read other numbers off their reference build than they must: ${names}${more}`;
    }
  }

  #cap(): PoolCap {
    const living = this.#places.filter((p) => p.kind !== 'empty');
    return capOf(
      this.#deps.machine,
      living.map((p) => p.workingSetBytes),
    );
  }

  /** The engines that take requests, now or after their start. */
  #usable(): readonly Place[] {
    return this.#places.filter(
      (p) => p.kind === 'starting' || p.kind === 'free' || p.kind === 'busy',
    );
  }

  #of(game: Game): readonly Place[] {
    return this.#usable().filter((p) => p.game === game);
  }

  #stuck(): number {
    return this.#places.filter((p) => p.kind === 'stuck').length;
  }

  /** The games with requests and no engine, the one that had none for longer first. */
  #starved(): readonly Game[] {
    return GAMES.filter(
      (game) => this.#games[game].waiting.size > 0 && this.#of(game).length === 0,
    ).toSorted((a, b) => this.#games[a].lastStart - this.#games[b].lastStart);
  }

  /** Every event ends here. A place may call back from inside a round: the round then runs once more. */
  #move(): void {
    this.#moveAgain = true;
    if (this.#moving) {
      return;
    }
    this.#moving = true;
    try {
      while (this.#moveAgain) {
        this.#moveAgain = false;
        this.#round();
      }
    } finally {
      this.#moving = false;
    }
  }

  #round(): void {
    if (this.#stopping) {
      for (const game of GAMES) {
        this.#games[game].waiting.refuseAll(STOPPING);
      }
      if (this.#places.every((p) => p.kind === 'empty' || p.kind === 'stuck')) {
        this.#stopped.resolve(undefined);
      }
      return;
    }
    this.#recall();
    const cap = this.#cap().engines;
    this.#shrink(cap);
    this.#yieldSeat(cap);
    this.#feedFree(cap);
    this.#feedStarting();
    this.#start(cap);
    this.#refuseHopeless(cap);
    this.#rest();
  }

  /**
   * A request that no engine has yet waits with the others, so a free engine or an earlier one can have its turn.
   * `#feedStarting` gives each starting engine one again.
   */
  #recall(): void {
    for (const { game, unsent } of this.#places.toReversed()) {
      if (unsent !== null && !unsent.abandoned) {
        this.#games[game].waiting.putBack(unsent);
      }
    }
    for (const { off, waiting } of GAMES.map((game) => this.#games[game])) {
      if (off !== null) {
        waiting.refuseAll(off);
      }
    }
  }

  /** What ends first is worth least: of a game with nothing waiting, then not the only one of its game, then not at work. */
  #worth(place: Place): number {
    const steps = { starting: 0, free: 1, busy: 2, empty: 0, ending: 0, stuck: 0 } as const;
    const isOnly = this.#of(place.game).length === 1;
    const isNeeded = this.#games[place.game].waiting.size > 0;
    return steps[place.kind] + (isOnly ? 3 : 0) + (isNeeded ? 6 : 0);
  }

  #byWorth(places: readonly Place[]): readonly Place[] {
    return places.toSorted((a, b) => this.#worth(a) - this.#worth(b));
  }

  /** Ends what is too fat and what is above the cap, never inside a request. One engine always stays. */
  #shrink(cap: number): void {
    for (const place of this.#places) {
      if (place.kind === 'free' && (place.workingSetBytes ?? 0) > POOL_LIMITS.engineBytes) {
        place.end();
      }
    }
    const usable = this.#usable();
    const above = Math.min(usable.length + this.#stuck() - cap, usable.length - 1);
    for (const place of this.#byWorth(usable).slice(0, Math.max(0, above))) {
      if (place.kind !== 'busy') {
        place.end();
      }
    }
  }

  /** A game with requests and no engine gets the seat of the other one at the end of its turn. */
  #yieldSeat(cap: number): void {
    const taken = this.#usable().length + this.#stuck();
    const [starved] = this.#starved();
    if (starved === undefined || taken < cap || this.#stuck() >= cap) {
      return;
    }
    // Never less than one, or two games would take the seat from each other for ever.
    const turn = this.#games[starved].waiting.singles.length > 0 ? 1 : POOL_LIMITS.requestsPerTurn;
    const leaver = this.#byWorth(this.#usable()).find(
      (p) => p.kind !== 'busy' && (p.served >= turn || this.#games[p.game].waiting.size === 0),
    );
    leaver?.end();
  }

  /** True = the request waits for a newer engine than this one, and one can come. */
  #isForNewer(ask: Ask, place: Place, cap: number): boolean {
    const refusedAt = this.#refusedAt.get(ask);
    return (
      refusedAt !== undefined &&
      (this.#startOf.get(place) ?? 0) <= refusedAt &&
      this.#usable().length + this.#stuck() < cap &&
      !this.#games[place.game].growthHeld
    );
  }

  #feedFree(cap: number): void {
    for (const place of this.#places.filter((p) => p.kind === 'free')) {
      const line = this.#games[place.game];
      const ask = line.waiting.take((a) => this.#isForNewer(a, place, cap));
      if (ask !== null) {
        line.growthHeld = false;
        place.hold(ask);
      }
    }
  }

  #feedStarting(): void {
    for (const place of this.#places.filter((p) => p.kind === 'starting')) {
      const { waiting } = this.#games[place.game];
      const ask = waiting.take();
      if (ask === null) {
        place.idle(this.#idleMs(place));
      } else if (ask !== place.unsent) {
        this.#rebind(place, ask);
      }
    }
  }

  // Each request brings its own deadline, so one that does not get ready could go on for ever with new ones.
  #rebind(place: Place, ask: Ask): void {
    if (this.#deps.clock.monoMs() - place.startedAt < DEADLINE_MS) {
      place.hold(ask);
      return;
    }
    this.#games[place.game].waiting.putBack(ask);
    place.end();
  }

  /** The game the next engine is for: one that has none, or one with more waiting than its engines are for. */
  #gameToStart(): Game | undefined {
    const wantsMore = (game: Game): boolean => {
      const { waiting, growthHeld } = this.#games[game];
      const engines = this.#of(game);
      const newest = Math.max(0, ...engines.map((p) => this.#startOf.get(p) ?? 0));
      return (
        !growthHeld &&
        (waiting.size > POOL_LIMITS.waitingPerEngine * engines.length ||
          waiting.some((ask) => (this.#refusedAt.get(ask) ?? -1) >= newest))
      );
    };
    return (
      this.#starved()[0] ??
      GAMES.filter(wantsMore).toSorted(
        (a, b) => this.#games[a].lastStart - this.#games[b].lastStart,
      )[0]
    );
  }

  #start(cap: number): void {
    while (this.#places.filter((p) => p.kind !== 'empty').length < cap) {
      const game = this.#gameToStart();
      const ask = game === undefined ? null : this.#games[game].waiting.take();
      if (game === undefined || ask === null) {
        return;
      }
      const place = this.#emptyPlace(game);
      this.#starts += 1;
      this.#startOf.set(place, this.#starts);
      this.#games[game].lastStart = this.#starts;
      place.start(game, ask);
    }
  }

  #emptyPlace(game: Game): Place {
    const empty = this.#places.find((p) => p.kind === 'empty');
    if (empty !== undefined) {
      return empty;
    }
    const place = new Place(game, this.#deps, this.#owner);
    this.#places.push(place);
    return place;
  }

  /** Processes that do not go hold every seat: no engine can come for these requests. */
  #refuseHopeless(cap: number): void {
    if (this.#stuck() < cap) {
      return;
    }
    for (const game of this.#starved()) {
      this.#games[game].waiting.refuseAll(
        `Path of Building processes that were ended are still there (${String(this.#stuck())}): no other one starts beside them`,
      );
    }
  }

  #idleMs(place: Place): number {
    return this.#of(place.game).length === 1 ? IDLE_MS : POOL_LIMITS.extraIdleMs;
  }

  #rest(): void {
    for (const place of this.#usable()) {
      if (place.kind === 'free' || place.unsent === null) {
        place.idle(this.#idleMs(place));
      }
    }
  }
}

/** The one pool of a daemon. It starts no engine before the first request. */
export const createPool = (deps: PoolDeps): Pool => {
  const pool = new EnginePool(deps);
  async function ask(game: Game, request: EngineRequest, options: Unchecked): Promise<EngineReply>;
  async function ask(
    game: Game,
    request: EngineRequest,
    options: Submitted,
  ): Promise<EngineReply | NotAccepted>;
  async function ask(
    game: Game,
    request: EngineRequest,
    options: Submitted,
  ): Promise<EngineReply | NotAccepted> {
    return await submit(request, options, {
      enter: (a) => {
        pool.enter(game, a);
      },
      leave: (a) => {
        pool.leave(game, a);
      },
    });
  }
  return {
    ask,
    state: () => pool.state(),
    stop: async () => {
      await pool.stop();
    },
  };
};

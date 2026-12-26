// One seat for one Path of Building process (S40 R3 to R6, S41 R28): a State machine over its start, its proof, its one request with the deadline, and its ends. Its owner holds the queue: engine.ts or pool.ts.
import type { Game } from '@exile-workbench/contracts';
import type { Ask } from './ask.ts';
import type { EngineAnswer, EngineRequest, FromEngine, ToEngine } from './protocol.ts';
import { proofDifferences, type References } from './reference.ts';

/** What one started process tells, never before `start` has returned. After `onExit` it tells nothing more. */
export type EngineEvents = {
  readonly onMessage: (message: FromEngine) => void;
  /** One line of the process's output, without its line end. */
  readonly onPrinted: (line: string) => void;
  /** A fault that is no end: a failed kill or send, a message that is none of the protocol. */
  readonly onError: (error: Error) => void;
  /** The process is gone, or never came to be. Comes once. */
  readonly onExit: (code: number | null) => void;
};

type EngineProcess = {
  readonly send: (message: ToEngine) => void;
  /** Ends the process from outside, a blocked one too. `onExit` says when it is gone. */
  readonly kill: () => void;
};

/** The process start port: `node-process.ts` in production, a fake in unit tests. `dir` is the PoB checkout. */
export type StartEngine = (dir: string, events: EngineEvents) => EngineProcess;

export type PlaceDeps = {
  readonly start: StartEngine;
  /** The daemon's monotonic clock. */
  readonly clock: {
    readonly monoMs: () => number;
    readonly setTimer: (ms: number, fn: () => void) => () => void;
  };
  readonly log: { readonly warn: (fields: Readonly<Record<string, unknown>>) => void };
  /** The PoB checkout of each game. */
  readonly dirs: Readonly<Record<Game, string>>;
  /** The build each new engine proves itself on (S41 R3). Absent = it takes requests from its boot on. */
  readonly references?: References;
};

const EXIT_WAIT_MS = 10_000; // R4
const PRINTED_LINES = 200; // R1

export const STOPPING = 'the program is stopping';

const messageOf = (e: unknown): string => (e instanceof Error ? e.message : String(e));

/** The request a place holds. `id` is null until the engine is ready for it and it is sent. */
type Held = { readonly ask: Ask; readonly id: number | null };

/** 'proving' = it measures its reference build, `proofId` is that request. */
type Step =
  { readonly at: 'booting' | 'ready' } | { readonly at: 'proving'; readonly proofId: number };

/** A process exists in every phase but `none`, and a new one is started from `none` alone. */
type Phase =
  | { readonly kind: 'none' }
  | {
      readonly kind: 'alive';
      readonly process: EngineProcess;
      readonly step: Step;
      readonly held: Held | null;
      /** On the monotonic clock: since when it holds no request. */
      readonly freeSince: number;
    }
  /** Killed, its exit is awaited. */
  | { readonly kind: 'ending' }
  /** Killed, and no exit came in time. */
  | { readonly kind: 'stuck' };

type Alive = Extract<Phase, { readonly kind: 'alive' }>;

type Returned = { readonly game: Game; readonly cause: 'died' | 'not-accepted' | 'unproven' };

/** What a place tells its owner, who holds the queue. */
export type PlaceOwner = {
  /** The place is free, or its process ends or is gone: the one call that moves the queue on. It comes last. */
  readonly onChange: () => void;
  /** An engine ended that nobody asked to end. */
  readonly onDeath: (game: Game, reason: string) => void;
  /** Takes a request that goes once more to another engine, before the waiting ones (R4). */
  readonly onReturned: (ask: Ask, from: Returned) => void;
  /** Offers a request whose engine failed before it got it. True = whoever owns this place took it, and that engine is no try of it. */
  readonly onUnsent: (ask: Ask, game: Game) => boolean;
  /** The engine measured its reference build: the outputs that are not the corpus's. */
  readonly onProof: (game: Game, differing: readonly string[]) => void;
};

/** One seat for one process. It knows no queue. */
export class Place {
  readonly #deps: PlaceDeps;
  readonly #owner: PlaceOwner;
  #game: Game;
  #phase: Phase = { kind: 'none' };
  /** The phase's one timer: the deadline of the held request, the idle end or the wait for an exit. */
  #cancelTimer: (() => void) | null = null;
  #printed: readonly string[] = [];
  #lastId = 0;
  #startedAt = 0;
  #served = 0;
  #bytes: number | null = null;

  constructor(game: Game, deps: PlaceDeps, owner: PlaceOwner) {
    this.#game = game;
    this.#deps = deps;
    this.#owner = owner;
  }

  /** 'starting' = no request can be sent yet, 'busy' = PoB works on one. */
  get kind(): 'empty' | 'starting' | 'free' | 'busy' | 'ending' | 'stuck' {
    const phase = this.#phase;
    if (phase.kind === 'none') {
      return 'empty';
    }
    if (phase.kind !== 'alive') {
      return phase.kind;
    }
    if (phase.step.at !== 'ready') {
      return 'starting';
    }
    return phase.held === null || phase.held.id === null ? 'free' : 'busy';
  }

  /** The game of the process, and of the last one when there is none. */
  get game(): Game {
    return this.#game;
  }

  /** The request this engine is meant for and did not get yet. */
  get unsent(): Ask | null {
    const phase = this.#phase;
    return phase.kind === 'alive' && phase.held?.id === null ? phase.held.ask : null;
  }

  /** How many requests this process answered. */
  get served(): number {
    return this.#served;
  }

  /** On the monotonic clock. */
  get startedAt(): number {
    return this.#startedAt;
  }

  /** The process's memory after its last answer, null before the first. */
  get workingSetBytes(): number | null {
    return this.#bytes;
  }

  /** Starts a process for `ask` on an empty place. */
  start(game: Game, ask: Ask): void {
    this.#game = game;
    this.#printed = [];
    this.#served = 0;
    this.#bytes = null;
    this.#startedAt = this.#deps.clock.monoMs();
    let process: EngineProcess;
    try {
      process = this.#deps.start(this.#deps.dirs[game], this.#events());
    } catch (e) {
      this.#warn('pob.engine-error', { error: messageOf(e) });
      this.#died({ ask, id: null }, 'the process could not be started');
      this.#owner.onChange();
      return;
    }
    const step: Step = { at: 'booting' };
    this.#phase = { kind: 'alive', process, step, held: null, freeSince: this.#startedAt };
    this.hold(ask);
  }

  /**
   * Gives a request to a free engine, or to a starting one in place of its unsent one. The deadline runs from here, so
   * a process that never gets ready ends too (R3).
   */
  hold(ask: Ask): void {
    const phase = this.#phase;
    if (phase.kind !== 'alive' || this.kind === 'busy') {
      throw new Error(`an engine was handed a request while its place is ${this.kind}`);
    }
    if (phase.held?.ask !== ask) {
      this.#arm(ask.deadlineMs, () => {
        this.#onDeadline(ask);
      });
    }
    if (phase.step.at === 'ready') {
      this.#send(phase, ask);
    } else {
      this.#phase = { ...phase, held: { ask, id: null } };
    }
  }

  /** Leaves a starting or free engine without a request: it ends `ms` after its last one. */
  idle(ms: number): void {
    const phase = this.#phase;
    if (phase.kind !== 'alive' || this.kind === 'busy') {
      return;
    }
    const now = this.#deps.clock.monoMs();
    const freeSince = phase.held === null ? phase.freeSince : now;
    this.#phase = { ...phase, held: null, freeSince };
    this.#arm(Math.max(0, freeSince + ms - now), () => {
      this.end();
      this.#owner.onChange();
    });
  }

  /** Answers the held request `off` and ends the process. */
  stop(): void {
    if (this.#phase.kind === 'alive') {
      this.#phase.held?.ask.lose('off', STOPPING);
    }
    this.end();
  }

  /** Kills a live process. The next one starts from its exit (R4). */
  end(): void {
    const phase = this.#phase;
    if (phase.kind !== 'alive') {
      return;
    }
    this.#phase = { kind: 'ending' };
    this.#arm(EXIT_WAIT_MS, () => {
      this.#phase = { kind: 'stuck' };
      this.#warn('pob.engine-stuck');
      this.#owner.onChange();
    });
    try {
      phase.process.kill();
    } catch (e) {
      this.#warn('pob.engine-error', { error: messageOf(e) });
    }
  }

  #events(): EngineEvents {
    return {
      onMessage: (message) => {
        this.#onMessage(message);
      },
      onPrinted: (line) => {
        this.#printed = [...this.#printed, line].slice(-PRINTED_LINES);
      },
      onError: (error) => {
        this.#warn('pob.engine-error', { error: error.message });
      },
      onExit: (code) => {
        this.#onExit(code);
      },
    };
  }

  #nextId(): number {
    this.#lastId += 1;
    return this.#lastId;
  }

  #send(phase: Alive, ask: Ask): void {
    const id = this.#nextId();
    this.#phase = { ...phase, held: { ask, id } };
    phase.process.send({ id, request: ask.request });
  }

  #onMessage(message: FromEngine): void {
    const phase = this.#phase;
    // A killed process may still speak: its request is answered already.
    if (phase.kind !== 'alive') {
      return;
    }
    if ('ready' in message) {
      this.#onReady(phase);
      return;
    }
    const isProof = phase.step.at === 'proving' && phase.step.proofId === message.id;
    // The answer to another request is never this one's. The deadline bounds an engine that sends nothing else.
    if (!isProof && phase.held?.id !== message.id) {
      this.#warn('pob.engine-stray-answer', { id: message.id });
      return;
    }
    this.#bytes = message.workingSetBytes ?? null;
    if (isProof) {
      this.#onProof(phase, message.answer);
    } else if (phase.held !== null) {
      this.#onAnswer(phase, phase.held.ask, message.answer);
    }
  }

  #onAnswer(phase: Alive, ask: Ask, answer: EngineAnswer): void {
    this.#served += 1;
    this.#phase = { ...phase, held: null, freeSince: this.#deps.clock.monoMs() };
    if (!answer.ok) {
      ask.answer(answer);
      // Refused by PoB or failed in our own code: nobody knows what state PoB is in (R6).
      this.end();
    } else if (ask.accepts(answer.value)) {
      ask.answer(answer);
    } else {
      this.#warn('pob.engine-not-accepted');
      this.#again(ask, 'not-accepted', 'the answer of the second engine was not accepted');
      this.end();
    }
    this.#owner.onChange();
  }

  #onReady(phase: Alive): void {
    if (phase.step.at !== 'booting') {
      this.#warn('pob.engine-stray-ready');
      return;
    }
    const reference = this.#deps.references?.[this.#game];
    if (reference === undefined) {
      this.#open(phase);
      return;
    }
    const proofId = this.#nextId();
    this.#phase = { ...phase, step: { at: 'proving', proofId } };
    const request: EngineRequest = { op: 'measure', xml: reference.xml, changes: [] };
    phase.process.send({ id: proofId, request });
  }

  // S41 R3: an engine that reads its reference build wrong takes no request.
  #onProof(phase: Alive, answer: EngineAnswer): void {
    const differing = proofDifferences(this.#deps.references?.[this.#game], answer);
    this.#owner.onProof(this.#game, differing);
    if (differing.length === 0) {
      this.#open(phase);
      return;
    }
    this.#warn('pob.engine-unproven', { differing: differing.slice(0, PRINTED_LINES) });
    this.#owner.onDeath(this.#game, 'it read its reference build wrong');
    if (phase.held !== null) {
      this.#owner.onReturned(phase.held.ask, { game: this.#game, cause: 'unproven' });
    }
    this.end();
    this.#owner.onChange();
  }

  /** The engine takes requests from here on. Whoever owns this place says which: another one may have the turn by now. */
  #open(phase: Alive): void {
    this.#phase = { ...phase, step: { at: 'ready' } };
    this.#owner.onChange();
  }

  #onDeadline(ask: Ask): void {
    const reason = `a request got no answer within ${String(ask.deadlineMs / 1000)} s`;
    this.#warn('pob.engine-timeout');
    this.#owner.onDeath(this.#game, reason);
    if (this.unsent !== ask || !this.#owner.onUnsent(ask, this.#game)) {
      ask.lose('engine-timeout', `${reason}, its engine was ended`, this.#printed);
    }
    this.end();
    this.#owner.onChange();
  }

  #onExit(code: number | null): void {
    const phase = this.#phase;
    this.#cancelTimer?.();
    this.#cancelTimer = null;
    this.#phase = { kind: 'none' };
    if (phase.kind === 'alive') {
      this.#warn('pob.engine-died', { exitCode: code });
      this.#died(phase.held, `the process ended by itself with exit code ${String(code)}`);
    }
    this.#owner.onChange();
  }

  /** An end nobody asked for. */
  #died(held: Held | null, reason: string): void {
    this.#owner.onDeath(this.#game, reason);
    if (held === null || held.ask.abandoned) {
      return;
    }
    if (held.id === null && this.#owner.onUnsent(held.ask, this.#game)) {
      return;
    }
    this.#again(held.ask, 'died', reason);
  }

  /** The request goes once more to another engine (R4, S41 R3). The second time it is answered with `reason`. */
  #again(ask: Ask, cause: 'died' | 'not-accepted', reason: string): void {
    const spent = ask.spend(cause);
    if (spent.length === 1) {
      this.#owner.onReturned(ask, { game: this.#game, cause });
    } else if (cause === 'died') {
      const died = spent.includes('not-accepted') ? 'died on the second try of' : 'died twice on';
      ask.lose('engine-died', `Path of Building ${died} this request: ${reason}`, this.#printed);
    } else {
      ask.answer({ ok: false, code: cause, message: reason, printed: this.#printed });
    }
  }

  #arm(ms: number, fn: () => void): void {
    this.#cancelTimer?.();
    this.#cancelTimer = this.#deps.clock.setTimer(ms, fn);
  }

  #warn(code: string, fields: Readonly<Record<string, unknown>> = {}): void {
    this.#deps.log.warn({ code, game: this.#game, ...fields });
  }
}

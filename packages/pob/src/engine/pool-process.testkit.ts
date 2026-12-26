// One fake engine process of the pool's random run: what it holds, what it does next, how it fails. Test code only.
import type { Game } from '@exile-workbench/contracts';
import { answerOf, REFUSED } from './fake-process.testkit.ts';
import type { EngineEvents } from './place.ts';
import type { Fault } from './pool-steps.testkit.ts';
import { GB, good, isReference, wrong } from './pool.testkit.ts';
import type { EngineAnswer, ToEngine } from './protocol.ts';

export const xmlOf = ({ request }: ToEngine): string => ('xml' in request ? request.xml : '');

/** One engine process, sound unless a fault is asked of it. */
export class Process {
  readonly game: Game;
  readonly #events: EngineEvents;
  /** The highest cap since it started. */
  highestCap: number;
  stage: 'boot' | 'proof' | 'open' = 'boot';
  holds: ToEngine | null = null;
  killed = false;
  alive = true;
  bytes: number | null = null;
  /** The requests it answered. */
  served = 0;

  constructor(game: Game, events: EngineEvents, cap: number) {
    this.game = game;
    this.#events = events;
    this.highestCap = cap;
  }

  receive(message: ToEngine): void {
    this.holds = message;
  }

  kill(): void {
    this.killed = true;
  }

  raiseCap(cap: number): void {
    this.highestCap = Math.max(this.highestCap, cap);
  }

  exit(): void {
    this.alive = false;
    this.#events.onExit(1);
  }

  /** Does the next thing a sound process does. False = nothing is asked of it. */
  serve(): boolean {
    if (this.killed) {
      this.exit();
      return true;
    }
    if (this.stage === 'boot') {
      this.stage = 'proof';
      this.#events.onMessage({ ready: true });
      return true;
    }
    if (this.holds === null) {
      return false;
    }
    if (this.stage === 'proof') {
      this.stage = 'open';
      this.#answer(good(), 0.4 * GB);
    } else {
      this.#answer(answerOf(xmlOf(this.holds)), 0.5 * GB);
    }
    return true;
  }

  fail(fault: Fault): void {
    switch (fault) {
      case 'exit':
        this.exit();
        return;
      case 'exit if killed':
        if (this.killed) {
          this.exit();
        }
        return;
      case 'stray':
        this.#events.onMessage({ id: -1, answer: good() });
        return;
      case 'refuse':
        if (this.stage === 'open') {
          this.#answer(REFUSED, 0.5 * GB);
        }
        return;
      case 'wrong proof':
        if (this.stage === 'proof') {
          this.#answer(wrong(), 0.4 * GB);
        }
        return;
      case 'fat':
        if (this.stage === 'open' && this.holds !== null) {
          this.#answer(answerOf(xmlOf(this.holds)), 1.6 * GB);
        }
    }
  }

  #answer(answer: EngineAnswer, bytes: number): void {
    if (this.holds === null) {
      return;
    }
    const { id } = this.holds;
    this.served += this.stage === 'open' && !isReference(xmlOf(this.holds)) ? 1 : 0;
    this.holds = null;
    // The pool hears nothing of a killed one, so its memory stays what it was.
    this.bytes = this.killed ? this.bytes : bytes;
    this.#events.onMessage({ id, answer, workingSetBytes: bytes });
  }
}

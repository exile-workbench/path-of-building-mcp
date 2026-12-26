// Who is next among the waiting requests of one game (S41 R32): single ones first, then one row of each run in turn, the oldest run first.
import type { Ask } from './ask.ts';

export class Waiting {
  #asks: readonly Ask[] = [];
  /** The runs that have a row here, the next one first. */
  #turns: readonly string[] = [];

  get size(): number {
    return this.#asks.length;
  }

  /** The requests of no run. */
  get singles(): number {
    return this.#asks.filter((ask) => ask.runId === null).length;
  }

  add(ask: Ask): void {
    this.#asks = [...this.#asks, ask];
    if (ask.runId !== null && !this.#turns.includes(ask.runId)) {
      this.#turns = [...this.#turns, ask.runId];
    }
  }

  /** Before every other one of its kind. */
  putBack(ask: Ask): void {
    const { runId } = ask;
    this.#asks = [ask, ...this.#asks];
    if (runId !== null) {
      this.#turns = [runId, ...this.#turns.filter((id) => id !== runId)];
    }
  }

  /** Takes the next one that is not to be skipped. */
  take(skip: (ask: Ask) => boolean = () => false): Ask | null {
    for (const runId of [null, ...this.#turns]) {
      const ask = this.#asks.find((a) => a.runId === runId && !skip(a));
      if (ask !== undefined) {
        this.#turns =
          runId === null ? this.#turns : [...this.#turns.filter((id) => id !== runId), runId];
        this.remove(ask);
        return ask;
      }
    }
    return null;
  }

  remove(ask: Ask): void {
    this.#asks = this.#asks.filter((a) => a !== ask);
    if (ask.runId !== null && !this.#asks.some((a) => a.runId === ask.runId)) {
      this.#turns = this.#turns.filter((id) => id !== ask.runId);
    }
  }

  some(is: (ask: Ask) => boolean): boolean {
    return this.#asks.some(is);
  }

  refuseAll(message: string): void {
    const asks = this.#asks;
    this.#asks = [];
    this.#turns = [];
    for (const ask of asks) {
      ask.lose('off', message);
    }
  }
}

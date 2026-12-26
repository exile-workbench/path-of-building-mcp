// One promise chain per key (S43 R11a): works under one key run one after another, works of two keys do not wait for each other.

export type Chains = {
  /** Runs `work` after every earlier work of this key ended, whatever way it ended. A work never asks for its own key again: it would wait for itself. */
  readonly inTurn: <T>(key: string, work: () => Promise<T>) => Promise<T>;
  /** How many keys have work now. */
  readonly size: () => number;
};

class KeyedChains implements Chains {
  readonly #last = new Map<string, Promise<unknown>>();

  readonly inTurn: Chains['inTurn'] = async (key, work) => {
    const run = (this.#last.get(key) ?? Promise.resolve()).then(work);
    const ended = run.catch(() => undefined);
    this.#last.set(key, ended);
    try {
      return await run;
    } finally {
      if (this.#last.get(key) === ended) {
        this.#last.delete(key);
      }
    }
  };

  readonly size: Chains['size'] = () => this.#last.size;
}

export const createChains = (): Chains => new KeyedChains();

// The order to buy a set in: one item after the other, each step measured and none of them breaking what holds now. Items that hold only together are one step.
import { setKey, type ItemSet, type MeasuredSet, type MeasureSets, type SetItem } from './sets.ts';

/** The next items that are measured at once, the best alone first. */
const AT_ONCE = 4;

type BuyStep = {
  /** More than one = they are changed together. */
  readonly items: ItemSet;
  /** The build with everything bought so far. */
  readonly after: MeasuredSet;
};

export type BuyOrder = {
  readonly steps: readonly BuyStep[];
  /** False = not every order was measured, so one with smaller steps can exist. */
  readonly isProven: boolean;
};

type OrderAsk = {
  readonly set: MeasuredSet;
  readonly known: readonly MeasuredSet[];
  readonly isOk: (set: MeasuredSet) => boolean;
  readonly measure: MeasureSets;
  /** The most sets that are measured. */
  readonly limit: number;
};

const without = (items: ItemSet, gone: ItemSet): ItemSet =>
  items.filter((item) => !gone.includes(item));

/** Every group of `size` items. */
const groupsOf = (items: ItemSet, size: number): readonly ItemSet[] => {
  if (size === 0) {
    return [[]];
  }
  return items.flatMap((item, i) =>
    groupsOf(items.slice(i + 1), size - 1).map((rest) => [item, ...rest]),
  );
};

const byScore = (a: { readonly after: MeasuredSet }, b: { readonly after: MeasuredSet }): number =>
  (b.after.score ?? -Infinity) - (a.after.score ?? -Infinity);

class OrderSearch {
  readonly #ask: OrderAsk;
  readonly #known: Map<string, MeasuredSet>;
  /** The sets no order of single steps goes on from. */
  readonly #dead = new Set<string>();
  #longest: readonly BuyStep[] = [];
  #left: number;
  #isCut = false;
  /** A step came back with no numbers: whether it holds is not known. */
  #isBlind = false;

  constructor(ask: OrderAsk) {
    this.#ask = ask;
    this.#left = ask.limit;
    this.#known = new Map([...ask.known, ask.set].map((set) => [setKey(set.items), set]));
  }

  async run(): Promise<BuyOrder> {
    let steps: readonly BuyStep[] = [];
    let isProven = true;
    for (;;) {
      this.#longest = steps;
      const single = await this.#singles(steps);
      steps = single ?? this.#longest;
      const rest = this.#restAfter(steps);
      if (rest.length === 0) {
        return { steps, isProven };
      }
      const group = await this.#smallestGroup(steps, rest);
      isProven = isProven && !this.#isCut && !this.#isBlind;
      steps = [...steps, group];
    }
  }

  #restAfter(steps: readonly BuyStep[]): ItemSet {
    return without(this.#ask.set.items, steps.at(-1)?.after.items ?? []);
  }

  /** The way on to the whole set by single steps. Null = there is none, or the tries are used up. */
  async #singles(steps: readonly BuyStep[]): Promise<readonly BuyStep[] | null> {
    const rest = this.#restAfter(steps);
    if (steps.length > this.#longest.length) {
      this.#longest = steps;
    }
    if (rest.length === 0) {
      return steps;
    }
    const waiting = rest.toSorted((a, b) => b.score - a.score);
    for (let at = 0; at < waiting.length && !this.#isCut; at += AT_ONCE) {
      const found = await this.#stepsWith(
        steps,
        waiting.slice(at, at + AT_ONCE).map((item): ItemSet => [item]),
      );
      for (const step of found) {
        const isDead = this.#dead.has(setKey(step.after.items));
        const way = isDead ? null : await this.#singles([...steps, step]);
        if (way !== null) {
          return way;
        }
      }
    }
    this.#dead.add(setKey(steps.at(-1)?.after.items ?? []));
    return null;
  }

  /** The smallest group that breaks nothing after these steps, at the worst everything that is left. */
  async #smallestGroup(steps: readonly BuyStep[], rest: ItemSet): Promise<BuyStep> {
    for (let size = 2; size < rest.length && !this.#isCut; size += 1) {
      const [best] = await this.#stepsWith(steps, groupsOf(rest, size));
      if (best !== undefined) {
        return best;
      }
    }
    return { items: rest, after: this.#ask.set };
  }

  /** The steps that break nothing, the best first. */
  async #stepsWith(
    steps: readonly BuyStep[],
    groups: readonly ItemSet[],
  ): Promise<readonly BuyStep[]> {
    const before: readonly SetItem[] = steps.at(-1)?.after.items ?? [];
    const asked = groups.map((items) => ({ items, all: [...before, ...items] }));
    const fresh = asked.map(({ all }) => all).filter((all) => !this.#known.has(setKey(all)));
    const taken = fresh.slice(0, this.#left);
    const measured = taken.length === 0 ? [] : await this.#ask.measure(taken);
    this.#left -= measured.length;
    this.#isCut = this.#isCut || measured.length < fresh.length;
    for (const set of measured) {
      this.#known.set(setKey(set.items), set);
    }
    // The search over sets can have got no numbers for a step before.
    this.#isBlind =
      this.#isBlind || asked.some(({ all }) => this.#known.get(setKey(all))?.score === null);
    return asked
      .flatMap(({ items, all }) => {
        const after = this.#known.get(setKey(all));
        return after !== undefined && this.#ask.isOk(after) ? [{ items, after }] : [];
      })
      .toSorted(byScore);
  }
}

export const orderOf = async (ask: OrderAsk): Promise<BuyOrder> => new OrderSearch(ask).run();

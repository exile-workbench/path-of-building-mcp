// The search over sets: a guess on paper from the items measured alone, then rounds of one or two changes to the best measured sets, for the whole budget and for a cheaper one. Every set it answers was measured whole.
import { DivineSchema, type Divine } from '@exile-workbench/contracts';
import {
  isWithin,
  priceOf,
  setKey,
  shareOf,
  type ItemSet,
  type MeasuredSet,
  type MeasureSets,
} from './sets.ts';
import { CHEAPER_PRICE } from './choose.ts';

/** How many sets go to the engines together. */
const BATCH = 24;
/** Rounds in a row that found nothing better. */
const STALE = 2;
/** The parts of the budget the sets on paper are made for, with how many of each are measured. */
const STARTS = [
  { share: 1, sets: 12 },
  { share: CHEAPER_PRICE, sets: 8 },
  { share: 0.25, sets: 4 },
] as const;
const BUCKETS = 20;
const IN_BUCKET = 12;
/** The best sets a round changes, and how many of its changes one of them has at most: a round of one alone sees one valley. */
const PARENTS = 4;
const OF_ONE = 6;
/** The first changes a pair is made of. A second one can be any. */
const FIRST_OF_PAIR = 16;

type SearchAsk = {
  /** The candidates of each slot. */
  readonly slots: readonly ItemSet[];
  /** The build as it is, and every item measured alone. */
  readonly known: readonly MeasuredSet[];
  /** The margins of the build as it is. */
  readonly margins: readonly number[];
  /** The most each of the `pools` adds to the score. */
  readonly caps: readonly number[];
  readonly budget: Divine;
  readonly measure: MeasureSets;
  /** The most sets that are measured. */
  readonly limit: number;
};

/** A choice for one slot: the worn item at 0, then the candidates. `worth` starts as the item's own score without its pools and is corrected by what is measured. */
type Option = {
  readonly id: string | null;
  readonly divine: Divine;
  readonly effects: readonly number[];
  readonly pools: readonly number[];
  worth: number;
};

/** The number of the option of each slot. */
type Choice = readonly number[];
type Guess = {
  readonly pick: Choice;
  readonly divine: Divine;
  readonly score: number;
  /** The score without its pools: this part adds up. */
  readonly rest: number;
  readonly pools: readonly number[];
  readonly margins: readonly number[];
};
type Parent = Guess & { readonly isOk: boolean };
type Move = { readonly slot: number; readonly to: number };
type Child = {
  readonly guess: Guess;
  /** What it was changed from. */
  readonly from: Choice;
  readonly value: number;
};

const withMoves = (pick: Choice, moves: readonly Move[]): Choice =>
  pick.map((option, slot) => moves.find((move) => move.slot === slot)?.to ?? option);

class SetSearch {
  readonly #ask: SearchAsk;
  readonly #options: readonly (readonly Option[])[];
  /** The size of a gain, and of a step of each margin: what makes a lack comparable with a gain. */
  readonly #unit: number;
  readonly #scales: readonly number[];
  readonly #measured = new Map<string, MeasuredSet>();
  readonly #parents = new Map<string, Parent>();
  #count = 0;
  #isCut = false;

  constructor(ask: SearchAsk) {
    this.#ask = ask;
    const { slots, margins, known, caps } = ask;
    this.#options = slots.map((items) => [
      {
        id: null,
        divine: priceOf([]),
        effects: margins.map(() => 0),
        pools: caps.map(() => 0),
        worth: 0,
      },
      ...items.map(({ id, divine, effects, pools, score }) => ({
        ...{ id, divine, effects, pools, worth: score - this.#poolsOf(pools) },
      })),
    ]);
    const all = slots.flat();
    this.#unit = Math.max(0.01, ...all.map(({ score }) => Math.abs(score)));
    this.#scales = margins.map((_, i) => {
      const biggest = Math.max(0, ...all.map(({ effects }) => Math.abs(effects[i] ?? 0)));
      return biggest === 0 ? 1 : biggest;
    });
    for (const each of known) {
      this.#keep(each);
    }
  }

  async run(): Promise<readonly MeasuredSet[]> {
    await this.#measure(this.#starts());
    let stale = 0;
    while (!this.#isCut && stale < STALE && this.#count < this.#ask.limit) {
      const before = this.#reached();
      const children = this.#children();
      await this.#measure(children.map(({ guess }) => guess));
      for (const child of children) {
        this.#learn(child);
      }
      const isBetter = this.#reached().some((score, i) => score > (before[i] ?? -Infinity));
      stale = isBetter ? 0 : stale + 1;
    }
    return [...this.#measured.values()];
  }

  /** What the pools add to a score, each up to its limit. */
  #poolsOf(pools: readonly number[]): number {
    return pools.reduce((sum, pool, i) => sum + Math.min(pool, this.#ask.caps[i] ?? Infinity), 0);
  }

  #itemsOf(pick: Choice): ItemSet {
    return pick.flatMap((option, slot) => this.#ask.slots[slot]?.[option - 1] ?? []);
  }

  /** Null for a set with an item that is no candidate. */
  #pickOf(items: ItemSet): Choice | null {
    const pick = this.#ask.slots.map(
      (candidates) => candidates.findIndex((one) => items.includes(one)) + 1,
    );
    return pick.filter((option) => option > 0).length === items.length ? pick : null;
  }

  #keep(set: MeasuredSet): void {
    this.#measured.set(setKey(set.items), set);
    const pick = this.#pickOf(set.items);
    if (pick === null || set.score === null) {
      return;
    }
    this.#parents.set(pick.join(), {
      ...{ pick, score: set.score, margins: set.margins, isOk: set.broken.length === 0 },
      ...{ pools: set.pools, rest: set.score - this.#poolsOf(set.pools) },
      divine: priceOf(set.items),
    });
  }

  async #measure(guesses: readonly Guess[]): Promise<void> {
    const left = this.#ask.limit - this.#count;
    const sets = guesses.slice(0, Math.max(0, left)).map(({ pick }) => this.#itemsOf(pick));
    if (sets.length === 0) {
      return;
    }
    const measured = await this.#ask.measure(sets);
    this.#count += measured.length;
    this.#isCut = measured.length < sets.length;
    for (const each of measured) {
      this.#keep(each);
    }
  }

  /** A guess by its score, less for each margin it falls short of. */
  #valueOf({ score, margins }: Pick<Guess, 'score' | 'margins'>): number {
    return margins.reduce(
      (value, margin, i) =>
        margin < -1e-9 ? value - this.#unit * (0.5 - margin / (this.#scales[i] ?? 1)) : value,
      score,
    );
  }

  /** The guess with other options in some slots, null when two slots would share a listing or the budget is passed. `budget` null = any price. */
  #moved(from: Guess, moves: readonly Move[], budget: Divine | null): Guess | null {
    let { rest } = from;
    const pools = [...from.pools];
    let sum: number = from.divine;
    const margins = [...from.margins];
    for (const { slot, to } of moves) {
      const [before, now] = [
        this.#options[slot]?.[from.pick[slot] ?? 0],
        this.#options[slot]?.[to],
      ];
      if (before === undefined || now === undefined) {
        return null;
      }
      sum += now.divine - before.divine;
      rest += now.worth - before.worth;
      for (const i of pools.keys()) {
        pools[i] = (pools[i] ?? 0) + (now.pools[i] ?? 0) - (before.pools[i] ?? 0);
      }
      for (const i of margins.keys()) {
        margins[i] = (margins[i] ?? 0) + (now.effects[i] ?? 0) - (before.effects[i] ?? 0);
      }
    }
    // The last digits of a sum can fall under nothing.
    const divine = DivineSchema.parse(Math.max(0, sum));
    if (budget !== null && !isWithin(divine, budget)) {
      return null;
    }
    const pick = withMoves(from.pick, moves);
    const score = rest + this.#poolsOf(pools);
    return this.#sharesListing(pick) ? null : { pick, divine, score, rest, pools, margins };
  }

  #sharesListing(pick: Choice): boolean {
    const ids = pick.flatMap((option, slot) => this.#options[slot]?.[option]?.id ?? []);
    return new Set(ids).size < ids.length;
  }

  /** The best sets on paper for each part of the budget. */
  #starts(): readonly Guess[] {
    const { budget, margins, caps } = this.#ask;
    let states: readonly Guess[] = [
      {
        pick: this.#options.map(() => 0),
        divine: priceOf([]),
        score: 0,
        rest: 0,
        pools: caps.map(() => 0),
        margins,
      },
    ];
    for (const [slot, options] of this.#options.entries()) {
      states = this.#fewer(
        states.flatMap((state) =>
          options.flatMap((_, to) => this.#moved(state, [{ slot, to }], budget) ?? []),
        ),
      );
    }
    const ranked = this.#byValue(states);
    const chosen = new Map<string, Guess>();
    for (const { share, sets } of STARTS) {
      const fits = ranked.filter(
        ({ pick, divine }) => this.#isNew(pick) && isWithin(divine, shareOf(budget, share)),
      );
      for (const guess of fits.filter(({ pick }) => !chosen.has(pick.join())).slice(0, sets)) {
        chosen.set(guess.pick.join(), guess);
      }
    }
    return [...chosen.values()];
  }

  #isNew(pick: Choice): boolean {
    return !this.#measured.has(setKey(this.#itemsOf(pick)));
  }

  #byValue(guesses: readonly Guess[]): readonly Guess[] {
    return guesses
      .map((guess) => ({ guess, value: this.#valueOf(guess) }))
      .toSorted((a, b) => b.value - a.value)
      .map(({ guess }) => guess);
  }

  /** The best of each price, by the value and by the score alone: a later slot can repair what a set lacks. */
  #fewer(states: readonly Guess[]): readonly Guess[] {
    const buckets = Map.groupBy(states, ({ divine }) =>
      Math.floor((divine / this.#ask.budget) * BUCKETS),
    );
    return [...buckets.values()].flatMap((all) => {
      const byScore = all.toSorted((a, b) => b.score - a.score).slice(0, IN_BUCKET);
      return [...new Set([...this.#byValue(all).slice(0, IN_BUCKET), ...byScore])];
    });
  }

  /** The best measured set that breaks nothing, within a price. One that is likely to break something in another state stands behind. */
  #bestWithin(price: Divine): readonly Parent[] {
    return [...this.#parents.values()]
      .filter(({ isOk, divine }) => isOk && isWithin(divine, price))
      .map((parent) => ({ parent, value: this.#valueOf(parent) }))
      .toSorted((a, b) =>
        a.value === b.value ? a.parent.divine - b.parent.divine : b.value - a.value,
      )
      .map(({ parent }) => parent);
  }

  /** The two budgets that are searched: the whole one, and that of a clearly cheaper set. */
  #levels(): readonly Divine[] {
    const { budget } = this.#ask;
    const [best] = this.#bestWithin(budget);
    return [budget, shareOf(best?.divine ?? budget, CHEAPER_PRICE)];
  }

  #reached(): readonly number[] {
    return this.#levels().map((price) => {
      const [best] = this.#bestWithin(price);
      return best === undefined ? -Infinity : this.#valueOf(best);
    });
  }

  #children(): readonly Child[] {
    const chosen = new Map<string, Child>();
    const shares = [(2 * BATCH) / 3, BATCH / 3];
    for (const [i, price] of this.#levels().entries()) {
      const all = this.#parentsFor(price)
        .flatMap((parent) => this.#childrenOf(parent, price))
        .toSorted((a, b) => b.value - a.value);
      const taken = new Map<Choice, number>();
      let left = shares[i] ?? 0;
      for (const child of all) {
        const { guess, from } = child;
        const key = guess.pick.join();
        const ofOne = taken.get(from) ?? 0;
        if (left > 0 && ofOne < OF_ONE && !chosen.has(key) && this.#isNew(guess.pick)) {
          chosen.set(key, child);
          taken.set(from, ofOne + 1);
          left -= 1;
        }
      }
    }
    return [...chosen.values()];
  }

  /** The best that hold, and the best that break something: one more change can repair it. */
  #parentsFor(price: Divine): readonly Parent[] {
    const broken = [...this.#parents.values()]
      .filter(({ isOk, divine }) => !isOk && isWithin(divine, price))
      .toSorted((a, b) => this.#valueOf(b) - this.#valueOf(a))
      .slice(0, 1);
    return [...this.#bestWithin(price).slice(0, PARENTS), ...broken];
  }

  #childrenOf(parent: Parent, price: Divine): readonly Child[] {
    const moves = this.#options.flatMap((options, slot) =>
      options.flatMap((_, to) => (to === parent.pick[slot] ? [] : [{ slot, to }])),
    );
    const childOf = (made: readonly Move[], budget: Divine | null): readonly Child[] => {
      const guess = this.#moved(parent, made, budget);
      return guess === null ? [] : [{ guess, from: parent.pick, value: this.#valueOf(guess) }];
    };
    // The first of a pair can pass the budget alone: the second one frees it.
    const first = moves
      .flatMap((move) => childOf([move], null).map(({ value }) => ({ move, value })))
      .toSorted((a, b) => b.value - a.value)
      .slice(0, FIRST_OF_PAIR);
    return [
      ...moves.flatMap((move) => childOf([move], price)),
      ...first.flatMap(({ move }) =>
        moves.flatMap((other) => (other.slot === move.slot ? [] : childOf([move, other], price))),
      ),
    ];
  }

  /** Half of what a measured child differs from its guess goes to the options that changed. */
  #learn({ guess, from }: Child): void {
    const measured = this.#parents.get(guess.pick.join());
    if (measured === undefined) {
      return;
    }
    const changed = guess.pick.flatMap((option, slot) =>
      option === from[slot] ? [] : (this.#options[slot]?.[option] ?? []),
    );
    for (const option of changed.filter(({ id }) => id !== null)) {
      option.worth += (measured.rest - guess.rest) / (2 * changed.length);
    }
  }
}

/** Every set that was measured, those of one item and the build as it is among them. */
export const searchSets = async (ask: SearchAsk): Promise<readonly MeasuredSet[]> =>
  new SetSearch(ask).run();

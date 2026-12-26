// Everything `outfit` measured: the found items alone, the sets of them with their rows, and which of them are answered.
import type { Divine } from '@exile-workbench/contracts';
import type { Measurement } from '../../engine/protocol.ts';
import type { MeasuredRow, Row } from '../../measure/row.ts';
import type { RulerWords } from '../../measure/score.ts';
import { lookedSlots } from '../gains.ts';
import type { MeasuredListing } from '../slot-looks.ts';
import type { LookedSlot, SlotOutcome } from '../upgrade-types.ts';
import { fewOf } from './candidates.ts';
import { chosenSets } from './choose.ts';
import { setRules, squireHolds, type Judged, type SetRules } from './rules.ts';
import { isWithin, priceOf, setKey, type ItemSet, type MeasuredSet, type SetItem } from './sets.ts';
import type { SetState, StateTold } from './states.ts';
import type { OutfitAsk, RefusedThere } from './types.ts';

/** A listing that can stand in a set. */
type Single = {
  readonly item: SetItem;
  readonly found: MeasuredListing & { readonly row: MeasuredRow };
  readonly slot: LookedSlot;
};

type BookAsk = {
  readonly ask: Pick<OutfitAsk, 'hold' | 'later' | 'budget' | 'top'>;
  readonly base: Measurement;
  /** The build as it is, measured the same way. */
  readonly control: MeasuredRow;
  readonly states: readonly SetState[];
  readonly ruler: Pick<RulerWords, 'stats'>;
};

/** What a candidate is made of. */
type Changed = Pick<MeasuredRow, 'name' | 'changes' | 'marks'>;

const scoreOf = ({ score }: Pick<Row, 'score'>): number | null =>
  typeof score === 'number' ? score : null;

/** A figure whose gain counts only up to a limit. */
type Pool = { readonly stat: string; readonly weight: number; readonly most: number };

/** Over any limit: an endless gain is only a big one. */
const HUGE = 1e6;

/** What stands against a set that has no numbers. */
export const BLIND = 'no numbers';

/** Of the sets a guess speaks against, those that are measured in the other states all the same. */
const MOST_DOUBTED = 8;

export class SetBook {
  readonly rules: SetRules;
  readonly states: readonly SetState[];
  /** The most each limited figure adds to a score. */
  readonly caps: readonly number[];
  readonly #pools: readonly Pool[];
  /** The margins of the build as it is: first those of the state as given, then the guessed ones of the others. */
  readonly now: readonly number[];
  /** How many of them are of the state as given. */
  readonly #own: number;
  readonly #ask: BookAsk['ask'];
  /** What the build breaks already: no step of the order can answer for it. */
  readonly #brokenNow: ReadonlySet<string>;
  /** By the slot and the listing. */
  readonly #singles = new Map<string, Single>();
  readonly #sets = new Map<string, MeasuredSet>();
  readonly #rows = new Map<string, MeasuredRow>();
  /** What was measured of a set in the other states. */
  readonly #told = new Map<string, readonly StateTold[]>();
  #doubtedLeft = MOST_DOUBTED;
  /** The slots in the order of the search. */
  #places: readonly string[] = [];

  constructor({ ask, base, control, states, ruler }: BookAsk) {
    this.#pools = ruler.stats.flatMap(({ stat, weight, gainAtMost }) =>
      gainAtMost === undefined ? [] : [{ stat, weight, most: gainAtMost }],
    );
    this.caps = this.#pools.map(({ weight, most }) => weight * most);
    this.states = states;
    this.#ask = ask;
    this.rules = setRules({
      ...{ base, later: ask.later },
      hold: [...ask.hold, ...squireHolds(base)],
    });
    this.#own = this.rules.marginsOf(control).length;
    this.now = this.#marginsOf(control);
    const broken = this.rules.brokenBy(control);
    this.#brokenNow = new Set(broken.map(({ what }) => what));
    this.#sets.set(setKey([]), {
      ...{ items: [], score: 0, margins: this.now, broken },
      pools: this.#poolsOf(control),
    });
  }

  #poolsOf({ columns }: Pick<Row, 'columns'>): readonly number[] {
    return this.#pools.map(({ stat, weight }) => {
      const relative = columns.find((column) => column.stat === stat)?.relative ?? 0;
      return weight * (typeof relative === 'number' ? relative : HUGE);
    });
  }

  #marginsOf(row: Judged): readonly number[] {
    return [...this.rules.marginsOf(row), ...this.states.flatMap((state) => state.marginsOf(row))];
  }

  /** What was measured alone since the last time: each is a set of one. */
  take(outcomes: readonly SlotOutcome[]): void {
    this.#places = outcomes.map(({ slot }) => slot);
    for (const slot of lookedSlots(outcomes)) {
      for (const found of slot.looks.rows) {
        this.#takeOne(slot, found);
      }
    }
  }

  #takeOne(slot: LookedSlot, found: MeasuredListing): void {
    const { row, listing } = found;
    const key = JSON.stringify([slot.slot, listing.id]);
    const score = scoreOf(row);
    const { price } = listing;
    if (
      this.#singles.has(key) ||
      row.reason !== null ||
      score === null ||
      price.kind !== 'comparable'
    ) {
      return;
    }
    const [margins, broken] = [this.#marginsOf(row), this.rules.brokenBy(row)];
    const item: SetItem = {
      ...{ id: listing.id, slot: slot.slot, divine: price.divine, score },
      effects: margins.map((margin, i) => margin - (this.now[i] ?? 0)),
      ...{ breaks: broken.length > 0, pools: this.#poolsOf(row) },
    };
    this.#singles.set(key, { item, found: { ...found, row }, slot });
    this.#sets.set(setKey([item]), {
      ...{ items: [item], score, margins, broken },
      pools: item.pools,
    });
    this.#rows.set(setKey([item]), row);
  }

  /** How many items of the slot were measured alone. */
  countOf(slot: string): number {
    return [...this.#singles.values()].filter(({ item }) => item.slot === slot).length;
  }

  /** The few of each slot that go into sets. */
  candidates(): readonly ItemSet[] {
    const bySlot = Map.groupBy(this.#singles.values(), ({ item }) => item.slot);
    return [...bySlot.values()].map((all) => fewOf(all.map(({ item }) => item)));
  }

  known(): readonly MeasuredSet[] {
    return [...this.#sets.values()];
  }

  singleOf({ slot, id }: SetItem): Single {
    const single = this.#singles.get(JSON.stringify([slot, id]));
    if (single === undefined) {
      throw new Error('a set holds an item that was not found');
    }
    return single;
  }

  rowOf({ items }: Pick<MeasuredSet, 'items'>): MeasuredRow {
    const row = this.#rows.get(setKey(items));
    if (row === undefined) {
      throw new Error('an answered set has no row');
    }
    return row;
  }

  /** The items in the order of the slots. */
  inPlace(items: ItemSet): ItemSet {
    const at = ({ slot }: SetItem): number => this.#places.indexOf(slot);
    return items.toSorted((a, b) => at(a) - at(b));
  }

  /** All the changes of a set at once. */
  changedBy(items: ItemSet): Changed {
    return {
      name: `a set of ${String(items.length)}`,
      changes: this.inPlace(items).flatMap((item) => this.singleOf(item).found.row.changes),
      marks: [],
    };
  }

  keep(items: ItemSet, row: Row): MeasuredSet {
    const set: MeasuredSet = {
      ...{ items, score: scoreOf(row), margins: this.#marginsOf(row), pools: this.#poolsOf(row) },
      broken:
        row.reason === null
          ? this.rules.brokenBy(row)
          : [{ what: BLIND, text: row.reason.message }],
    };
    this.#sets.set(setKey(items), set);
    if (row.reason === null) {
      this.#rows.set(setKey(items), row);
    }
    return set;
  }

  /** Whether a step of the order takes nothing away that the build has now, as it is given: no step is measured in another state. */
  isStep({ broken }: MeasuredSet): boolean {
    return broken.every(({ what, state }) => state !== undefined || this.#brokenNow.has(what));
  }

  /** The answered sets. With other states only those that were measured in them: one that breaks something there counts as broken. */
  chosen(): ReturnType<typeof chosenSets> {
    const isAnswered = ({ items }: MeasuredSet): boolean =>
      this.states.length === 0 || this.#told.has(setKey(items));
    return chosenSets(this.known().filter(isAnswered), this.#ask);
  }

  /** None was measured in the other states yet, and one that holds as the build is given waits for them. */
  isWaiting(): boolean {
    return (
      this.#told.size === 0 &&
      this.chosen().length === 0 &&
      chosenSets(this.known(), this.#ask).length > 0
    );
  }

  /** The sets that would be answered and wait for the other states. One that is likely to break something there comes after them, when it scores more than the best that holds. */
  unproven(): readonly MeasuredSet[] {
    if (this.states.length === 0) {
      return [];
    }
    const isWaiting = ({ items }: MeasuredSet): boolean => !this.#told.has(setKey(items));
    const isLikely = ({ margins }: MeasuredSet): boolean =>
      margins.slice(this.#own).every((margin) => margin >= -1e-9);
    const known = this.known();
    const likely = known.filter((set) => !isWaiting(set) || isLikely(set));
    const finalists = chosenSets(likely, this.#ask);
    const [best] = finalists;
    if (best === undefined) {
      return chosenSets(known, this.#ask).map(({ set }) => set);
    }
    const waiting = finalists.map(({ set }) => set).filter(isWaiting);
    return waiting.length > 0 ? waiting : this.#doubted(known.filter(isWaiting), best.set);
  }

  /** The best of the sets a guess speaks against: a guess alone leaves none of them out. */
  #doubted(waiting: readonly MeasuredSet[], best: MeasuredSet): readonly MeasuredSet[] {
    const better = waiting
      .filter(
        ({ items, broken, score }) =>
          broken.length === 0 &&
          isWithin(priceOf(items), this.#ask.budget) &&
          (score ?? 0) > (best.score ?? 0),
      )
      .toSorted((a, b) => (b.score ?? 0) - (a.score ?? 0))
      .slice(0, this.#doubtedLeft);
    this.#doubtedLeft -= better.length;
    return better;
  }

  /** What a set has in the other states. What it breaks there it breaks for the answer too. */
  tell(set: MeasuredSet, told: readonly StateTold[]): void {
    const key = setKey(set.items);
    this.#told.set(key, told);
    const broken = told.flatMap(({ name, broken: there, noNumbers }) => [
      ...there.map(({ what, text }) => ({ what, text: `${text} with ${name}`, state: name })),
      ...(noNumbers === undefined ? [] : [{ what: BLIND, text: noNumbers, state: name }]),
    ]);
    this.#sets.set(key, { ...set, broken: [...set.broken, ...broken] });
  }

  /** Whether a set that would be answered by its numbers was not measured in the other states: only doubted, over the time or not reached. */
  isOpen(): boolean {
    if (this.states.length === 0) {
      return false;
    }
    const open = new Set<string>();
    const hopeful = this.known().map((set) => {
      const key = setKey(set.items);
      const told = this.#told.get(key);
      if (told === undefined || told.some(({ noNumbers }) => noNumbers !== undefined)) {
        open.add(key);
      }
      return {
        ...set,
        broken: set.broken.filter(({ what, state }) => !(what === BLIND && state !== undefined)),
      };
    });
    return chosenSets(hopeful, this.#ask).some(({ set }) => open.has(setKey(set.items)));
  }

  /** What stood against the sets in the other states: what they broke there, with the most frequent reason, apart from those with no numbers. */
  refusedThere(): RefusedThere | null {
    const all = [...this.#told.values()];
    const reasons = all
      .map((told) =>
        told.flatMap(({ name, broken }) => broken.map(({ what }) => ({ state: name, what }))),
      )
      .filter((each) => each.length > 0);
    // One that breaks something in a state is refused, whatever another state would say.
    const unbroken = all.filter((told) => told.every(({ broken }) => broken.length === 0));
    const blind = unbroken.flatMap(
      (told) => told.find(({ noNumbers }) => noNumbers !== undefined) ?? [],
    );
    const byReason = Map.groupBy(reasons.flat(), ({ state, what }) =>
      JSON.stringify([state, what]),
    );
    const [most] = [...byReason.values()].toSorted((a, b) => b.length - a.length);
    const [first] = blind;
    return most?.[0] === undefined && first === undefined
      ? null
      : {
          measured: all.length - blind.length,
          broken:
            most?.[0] === undefined
              ? null
              : { sets: reasons.length, most: { ...most[0], sets: most.length } },
          blind:
            first === undefined
              ? null
              : { sets: blind.length, state: first.name, why: first.noNumbers ?? '' },
        };
  }

  toldOf({ items }: MeasuredSet): readonly StateTold[] {
    return this.#told.get(setKey(items)) ?? [];
  }

  /** The best by the score alone, for an answer with no set. */
  mostScored(): MeasuredSet | null {
    const budget: Divine = this.#ask.budget;
    return this.known()
      .filter(({ items }) => items.length > 0 && isWithin(priceOf(items), budget))
      .reduce<MeasuredSet | null>(
        (held, set) => ((set.score ?? 0) > (held?.score ?? 0) ? set : held),
        null,
      );
  }
}

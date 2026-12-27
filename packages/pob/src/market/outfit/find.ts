// The candidates of every slot from the market: each slot weighed once, then searched in rounds under several prices, so that dear and cheap items are found, and items that break something alone.
import type { Divine } from '@exile-workbench/contracts';
import { capOf } from '../cap.ts';
import { rowFor } from '../plan/slot-plan.ts';
import type { SlotLooks } from '../slot-looks.ts';
import { SPEND_LIMITS } from '../types.ts';
import {
  endedOutcome,
  isOpen,
  searchWeighed,
  weighSlot,
  type Opened,
  type OpenSlot,
  type WeighedSlot,
} from '../upgrade-run.ts';
import type { LookedSlot, SlotOutcome } from '../upgrade-types.ts';
import type { Place } from '../whole-build.ts';
import { shareOf } from './sets.ts';
import type { Missed } from './types.ts';

/** From the start of the run. What is left of it goes to the measuring of the sets and the order. */
const LAST_SEARCH_MS = 540_000;

type Round = {
  readonly what: string;
  /** Of the budget: the most that one item of the slot may cost. */
  readonly share: number;
  /** Whether what the slot must keep of the resistances is asked for. Without it a set repairs what the item loses. */
  readonly keeps: 'resistances' | 'nothing';
};

const WHOLE: Round = {
  ...{ what: 'the search with the whole budget', share: 1, keeps: 'nothing' },
} as const;

const roundsFor = (slots: number): readonly [Round, Round, Round] => {
  const first = slots === 1 ? 1 : 0.25;
  return [
    { what: 'the first search', share: first, keeps: 'resistances' },
    WHOLE,
    { what: 'the search for cheap items', share: first / 4, keeps: 'resistances' },
  ];
};

const bestScore = ({ rows }: SlotLooks): number =>
  Math.max(
    -Infinity,
    ...rows.map(({ row: { score } }) => (typeof score === 'number' ? score : -Infinity)),
  );

const isToRaise = ({ countedOut, raisedFloor }: SlotLooks): boolean =>
  countedOut && raisedFloor === null;

const resultOf = ({ search, outcome }: OpenSlot): LookedSlot => outcome(search.result());

/** The rounds of a slot as one. A listing counts where it was found first. */
const asOne = (rounds: readonly [LookedSlot, ...LookedSlot[]], budget: Divine): LookedSlot => {
  const [first] = rounds;
  const all = rounds.map(({ looks }) => looks);
  const whole = rounds.filter(({ plan }) => plan.cap?.divine === budget);
  const rows = new Map(all.flatMap((looks) => looks.rows.map((row) => [row.listing.id, row])));
  const notComparable = new Map(
    all.flatMap((looks) => looks.notComparable.map((row) => [row.listing.id, row])),
  );
  return {
    ...first,
    looks: {
      ...first.looks,
      looks: all.flatMap(({ looks }) => looks),
      rows: [...rows.values()],
      notComparable: [...notComparable.values()],
      aboveCap: whole.reduce((sum, { looks: { aboveCap } }) => sum + aboveCap, 0),
      uniques: all.findLast(({ uniques }) => uniques !== null)?.uniques ?? null,
      leftOut: all.flatMap(({ leftOut }) => leftOut),
      raisedFloor: all.findLast(({ raisedFloor }) => raisedFloor !== null)?.raisedFloor ?? null,
      countedOut: all.some(({ countedOut }) => countedOut),
    },
  };
};

type MarketAsk = {
  readonly opened: Opened;
  readonly places: readonly Place[];
  readonly budget: Divine;
  /** On the monotonic clock. */
  readonly startedMs: number;
  readonly report: () => void;
};

/** One slot through the rounds. */
class SlotRounds {
  readonly place: Place;
  readonly #ask: MarketAsk;
  #weighed: WeighedSlot | null = null;
  /** Why it has no search. */
  #outcome: SlotOutcome | null = null;
  readonly #opened: OpenSlot[] = [];
  /** The one under the whole budget: the uniques are looked up by it. */
  #whole: OpenSlot | null = null;

  constructor(place: Place, ask: MarketAsk) {
    this.place = place;
    this.#ask = ask;
  }

  get isOpened(): boolean {
    return this.#opened.length > 0;
  }

  /** The site did not count one of its searches to the end, and a higher floor was not tried. */
  get isToRaise(): boolean {
    return this.#opened.map(({ search }) => search.result()).some(isToRaise);
  }

  gain(): number {
    return Math.max(...this.#opened.map(({ search }) => bestScore(search.result())));
  }

  outcome(ended: string | null): SlotOutcome {
    const [first, ...rest] = this.#opened.map(resultOf);
    return first === undefined
      ? (this.#outcome ?? endedOutcome(this.place, ended ?? 'it was not reached'))
      : asOne([first, ...rest], this.#ask.budget);
  }

  async weigh(): Promise<void> {
    const { opened } = this.#ask;
    const { slot, worn } = this.place;
    opened.run.signal.throwIfAborted();
    const row = rowFor(slot, null, opened.plan);
    if (!row.ok) {
      this.#outcome = { ...this.place, kind: 'refused', refusal: row.error };
      return;
    }
    const caller = { ...opened.plan.caller, purpose: `pob outfit ${slot}` };
    const weighed = await weighSlot(opened, { row: row.value, worn, caller });
    if (weighed.kind === 'weighed') {
      this.#weighed = weighed;
    } else {
      this.#outcome = weighed;
    }
  }

  async search(round: Round): Promise<void> {
    const { opened, report } = this.#ask;
    if (this.#weighed === null) {
      return;
    }
    const open = searchWeighed(opened, this.#planFor(this.#weighed, round), report);
    if (!isOpen(open)) {
      this.#outcome ??= open;
      return;
    }
    this.#opened.push(open);
    this.#whole = round === WHOLE ? open : this.#whole;
    opened.run.step(`searching ${this.place.slot}`);
    await open.search.firstLook(1);
  }

  async raise(): Promise<void> {
    this.#ask.opened.run.step(`searching ${this.place.slot} above a higher floor`);
    for (const { search } of this.#opened) {
      await search.raise({ times: 2, pages: 1, instead: 0 });
    }
  }

  async searchUniques(): Promise<void> {
    this.#ask.opened.run.step(`searching the uniques for ${this.place.slot}`);
    await this.#whole?.search.lookUpUniques();
  }

  /** The plan of the slot under the round's price. */
  #planFor(weighed: WeighedSlot, { share, keeps }: Round): WeighedSlot {
    const { budget, opened } = this.#ask;
    const { plan } = weighed.planned;
    const { rates } = opened.head;
    const cap = capOf(shareOf(budget, share), rates, opened.plan.build.game);
    const needs =
      keeps === 'nothing' ? plan.needs.filter(({ kind }) => kind !== 'resistance') : plan.needs;
    return {
      ...weighed,
      planned: {
        ...weighed.planned,
        plan: { ...plan, needs, cap: cap.ok ? cap.value : plan.cap },
      },
    };
  }
}

/** The searches of every slot, round by round. */
export class SetMarket {
  readonly #ask: MarketAsk;
  readonly #slots: readonly SlotRounds[];
  readonly #missed: Missed[] = [];

  constructor(ask: MarketAsk) {
    this.#ask = ask;
    this.#slots = ask.places.map((place) => new SlotRounds(place, ask));
  }

  /** Ends at the limit of the searches, or in time to measure sets. Rejects with the signal's reason. */
  async run(): Promise<void> {
    const [first, whole, cheap] = roundsFor(this.#slots.length);
    await this.#weighAndSearch(first);
    await this.#each(whole.what, async (slot) => slot.search(whole));
    // Half of the searches that are left are kept for the rounds after it.
    const { searches } = this.#ask.opened.asker.spend();
    await this.#raise((searches + SPEND_LIMITS.outfit.searches) / 2);
    await this.#each(cheap.what, async (slot) => slot.search(cheap));
    await this.#each('the search for uniques', async (slot) => slot.searchUniques());
    await this.#raise(SPEND_LIMITS.outfit.searches);
    const slots = this.#slots.filter((slot) => slot.isToRaise).map(({ place }) => place.slot);
    const why = this.#whyNoMore();
    if (slots.length > 0 && why !== null) {
      this.#missed.push({ what: 'the search above a higher floor', slots, why });
    }
  }

  /** One outcome a slot. `ended` = why the run ended before it, for those it did not reach. */
  outcomes(ended: string | null): readonly SlotOutcome[] {
    return this.#slots.map((slot) => slot.outcome(ended));
  }

  missed(): readonly Missed[] {
    return [...this.#missed];
  }

  /** The next slot is weighed while the one before it is searched: the engines work while the bank makes the search wait. */
  async #weighAndSearch(round: Round): Promise<void> {
    await this.#slots[0]?.weigh();
    for (const [i, slot] of this.#slots.entries()) {
      const searching = slot.search(round);
      const weighing = this.#slots[i + 1]?.weigh();
      await Promise.allSettled([searching, weighing]);
      await searching;
      await weighing;
    }
  }

  /** One round over the slots, the biggest gain first. What is left out for want of searches or time is told. */
  async #each(what: string, run: (slot: SlotRounds) => Promise<void>): Promise<void> {
    const waiting = this.#byGain(this.#slots);
    for (const [i, slot] of waiting.entries()) {
      const why = this.#whyNoMore();
      if (why !== null) {
        const slots = waiting.slice(i).map(({ place }) => place.slot);
        this.#missed.push({ what, slots, why });
        return;
      }
      await run(slot);
    }
  }

  /** Where the site sorted only a part. `most` = no slot starts once so many searches were sent; what it leaves comes at the end. */
  async #raise(most: number): Promise<void> {
    const { asker } = this.#ask.opened;
    for (const slot of this.#byGain(this.#slots.filter((each) => each.isToRaise))) {
      if (asker.spend().searches >= most || this.#whyNoMore() !== null) {
        return;
      }
      await slot.raise();
    }
  }

  #byGain(slots: readonly SlotRounds[]): readonly SlotRounds[] {
    return slots
      .filter(({ isOpened }) => isOpened)
      .map((slot) => ({ slot, gain: slot.gain() }))
      .toSorted((a, b) => (a.gain === b.gain ? 0 : b.gain - a.gain))
      .map(({ slot }) => slot);
  }

  #whyNoMore(): string | null {
    const { opened, startedMs } = this.#ask;
    const { searches } = opened.asker.spend();
    const { outfit } = SPEND_LIMITS;
    if (searches >= outfit.searches) {
      return `all ${String(outfit.searches)} searches one answer may send were sent`;
    }
    return opened.parts.clock.monoMs() - startedMs > LAST_SEARCH_MS
      ? 'the time that is left was kept to measure sets'
      : null;
  }
}

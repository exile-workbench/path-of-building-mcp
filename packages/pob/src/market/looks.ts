// The looks of one slot: the searches in the order of their spend, each page measured while the next one is fetched, and what cut them short.
import type { ListingId, Result } from '@exile-workbench/contracts';
import { heldToCap } from './cap.ts';
import { endText } from './end-text.ts';
import { foundCandidate } from './found-candidate.ts';
import {
  asOne,
  foundBy,
  foundUnder,
  hasAll,
  isAmongBest,
  PAGE_SIZE,
  reopenFirst,
  type Look,
} from './look-pages.ts';
import {
  linesSent,
  mustAnyQueryOf,
  queryOf,
  refusalOf,
  withHalfTheLines,
  type PlanRefusal,
} from './plan/query.ts';
import {
  firstRepairOf,
  isCountedOut,
  isMustCounted,
  isTooComplex,
  isToRaise,
  raiseAfter,
  RAISES,
  secondRepairOf,
  tooFew,
  untriedOf,
  wantsLogin,
  type Counted,
} from './repairs.ts';
import type {
  CutShort,
  LeftOut,
  LookListing,
  MeasuredListing,
  Pages,
  Raising,
  SlotLooks,
  SlotSearch,
  SlotSearchParts,
} from './slot-looks.ts';
import type {
  FoundListing,
  Loosened,
  LookId,
  LookResult,
  MustCount,
  SearchEnd,
  SlotPlan,
  UniqueLook,
} from './types.ts';
import { mustUniqueLookAsk, uniqueLookAsk, type BestUniques } from './uniques.ts';
import type { LookAsk } from './waits.ts';

/** 1 + 1 + 3 + 2 + 1 + 1 fetches at the most: a look that is raised gives one page. */
const SLOT_PAGES = { bestSum: 3, cheapest: 2, repair: 2, unique: 1 } as const;

class SlotLooksReader implements SlotSearch {
  readonly #parts: SlotSearchParts;
  readonly #looks = new Map<LookId, Look>();
  readonly #seen = new Set<ListingId>();
  readonly #rows: MeasuredListing[] = [];
  readonly #notComparable: LookListing[] = [];
  readonly #loosened: Loosened[] = [];
  #mustCount: MustCount | null = null;
  readonly #leftOut: LeftOut[] = [];
  /** The slot's own, or the same with half the lines. */
  #plan: SlotPlan;
  /** The site took not even half the lines, so no further look of them is sent. */
  #tooComplex: SearchEnd | null = null;
  #aboveCap = 0;
  #uniques: BestUniques | null = null;
  /** The plan of the last repair, or the slot's own, with what the site found by it. */
  #last: Counted | null = null;
  #raisedFloor: number | null = null;
  /** The run ended, or the engine gives no numbers: nothing more is sent. */
  #halted = false;

  constructor(parts: SlotSearchParts) {
    this.#parts = parts;
    this.#plan = parts.plan;
  }

  async firstLook(pages: number): Promise<void> {
    await this.#step('best-sum', async () =>
      this.#search(this.#ask('best-sum', this.#plan), pages),
    );
  }

  async deeper({ bestSum, cheapest }: Pages): Promise<void> {
    if (this.#goesOn('best-sum', bestSum)) {
      await this.#step('best-sum', async () => this.#readOn('best-sum', null, bestSum));
    }
    // It would give the same listings again.
    if (!hasAll(this.#looks.get('best-sum'))) {
      await this.#step('cheapest', async () =>
        this.#search(this.#ask('cheapest', this.#plan), cheapest),
      );
    }
  }

  async raise({ times, pages, instead }: Raising): Promise<void> {
    for (const { from, look } of RAISES.slice(0, times)) {
      const raise = raiseAfter(this.#last, this.#looks.get(from));
      if (raise?.kind !== 'search') {
        if (raise !== null) {
          this.#leave(look, 1, raise);
        }
        return;
      }
      await this.#step(look, async () =>
        this.#search(this.#ask(look, raise.plan), pages, () => {
          this.#count(look, raise.plan);
          this.#raisedFloor = raise.plan.floor;
        }),
      );
      reopenFirst(this.#looks, instead);
    }
  }

  async repair(pages: number): Promise<void> {
    const before = this.#last;
    // Above a raised floor few are left by our own doing.
    const plan = this.#raisedFloor === null ? firstRepairOf(before) : null;
    // No rare has the line, whatever the slot must keep.
    if (before === null || plan === null || this.#parts.onlyUniques) {
      return;
    }
    const look = 'without-needs';
    await this.#step(look, async () =>
      this.#search(this.#ask(look, plan), pages, () => {
        const counts = { withIt: before.found, withoutIt: this.#count(look, plan) };
        this.#loosened.push({ filter: 'needs', aboveRaisedFloor: false, ...counts });
      }),
    );
  }

  async measureUniques(): Promise<void> {
    const { uniques, signal } = this.#parts;
    await this.#step('unique-1', async () => {
      const found = await uniques(signal);
      if (found.ok) {
        this.#uniques = found.value;
      } else {
        this.#halt('unique-1', { kind: 'not-measured', refusal: found.error });
      }
    });
  }

  async lookUpMustUniques(): Promise<void> {
    if (this.#canBeUnique()) {
      const ask = mustUniqueLookAsk(this.#parts);
      await this.#step('must-unique', async () => this.#search(ask, SLOT_PAGES.unique));
    }
  }

  async lookUpUniques(): Promise<void> {
    await this.measureUniques();
    await this.lookUpMustUniques();
    const [first, second] = this.#uniques?.best ?? [];
    for (const [look, unique] of [['unique-1', first] as const, ['unique-2', second] as const]) {
      if (unique !== undefined) {
        const ask = uniqueLookAsk(unique, look, this.#parts);
        await this.#step(look, async () => this.#search(ask, SLOT_PAGES.unique));
      }
    }
  }

  async countWithoutCap(): Promise<void> {
    if (this.#canBeUnique()) {
      await this.#countOfAny();
      return;
    }
    const before = this.#last;
    const plan = before === null ? null : secondRepairOf(before.plan, before.found);
    if (before === null || plan === null) {
      return;
    }
    await this.#countOnly(this.#ask('without-cap', plan), (withoutIt) => {
      const aboveRaisedFloor = this.#raisedFloor !== null;
      this.#loosened.push({ filter: 'cap', aboveRaisedFloor, withIt: before.found, withoutIt });
    });
  }

  /** Whether a unique can have the must lines: rares cannot, or PoB's list says one can. */
  #canBeUnique(): boolean {
    return this.#parts.onlyUniques || (this.#uniques?.carriers ?? 0) > 0;
  }

  /** One count for rares and uniques: a count of one kind alone would speak for the other. */
  async #countOfAny(): Promise<void> {
    const { plan, caller, onlyUniques } = this.#parts;
    const found = foundUnder(this.#looks);
    const rares = this.#last?.found ?? null;
    if (isMustCounted(plan, { rares, uniques: found.uniques, onlyUniques })) {
      const ask = { ...caller, look: 'without-cap', query: mustAnyQueryOf(plan) } as const;
      await this.#countOnly(ask, (any) => {
        this.#mustCount = { any, ...found };
      });
    }
  }

  async #countOnly(ask: LookAsk, tell: (count: number) => void): Promise<void> {
    await this.#step('without-cap', async () => {
      const answer = await this.#parts.asker.search(ask, this.#parts.signal);
      if ('kind' in answer) {
        this.#leave('without-cap', 1, answer);
        return;
      }
      // A count: the one listing it can hold stands at the end of the first hundred, above the cap.
      this.#looks.set('without-cap', {
        ...{ ask, pages: [{ ...answer, listings: [] }], measured: 0, over: true },
      });
      tell(foundBy(answer));
    });
  }

  result(): SlotLooks {
    const plan = this.#plan;
    return {
      looks: [...this.#looks.values()].map(asOne),
      rows: [...this.#rows],
      notComparable: [...this.#notComparable],
      aboveCap: this.#aboveCap,
      uniques: this.#uniques,
      loosened: [...this.#loosened],
      mustCount: this.#mustCount,
      untried: this.#last !== null && tooFew(this.#last.found) ? untriedOf(plan) : [],
      lines: { sent: linesSent(plan), halved: plan.maxLines !== undefined },
      raisedFloor: this.#raisedFloor,
      countedOut: this.#last !== null && isCountedOut(plan.row.game, this.#last.found),
      spend: this.#parts.asker.spend(),
      leftOut: [...this.#leftOut],
    };
  }

  #ask(look: Exclude<LookId, UniqueLook | 'own'>, plan: SlotPlan): LookAsk {
    return { ...this.#parts.caller, look, query: queryOf(plan, look) };
  }

  /** Runs a step unless the searching is over, and takes the run's own end for what it is. */
  async #step(look: LookId, run: () => Promise<void>): Promise<void> {
    if (this.#halted) {
      return;
    }
    const { signal, report } = this.#parts;
    try {
      signal.throwIfAborted();
      await run();
    } catch (error) {
      const text = endText(signal, error);
      if (text === null) {
        throw error;
      }
      this.#halt(look, { kind: 'cancelled', text });
    }
    report(this.result());
  }

  #leave(look: LookId, page: number, why: CutShort): void {
    this.#leftOut.push({ look, page, why });
  }

  #halt(look: LookId, why: CutShort): void {
    this.#halted = true;
    this.#leave(look, (this.#looks.get(look)?.measured ?? 0) + 1, why);
  }

  #count(look: LookId, plan: SlotPlan): number {
    const answered = this.#looks.get(look);
    const found = answered === undefined ? 0 : foundBy(answered.pages[0]);
    this.#last = { plan, found };
    return found;
  }

  /** Looks 1 and 2 are sent once more with half their lines when the site refuses them as too complex. */
  async #send(
    ask: LookAsk,
  ): Promise<{ readonly ask: LookAsk; readonly answer: LookResult | SearchEnd }> {
    const { asker, signal, worn } = this.#parts;
    const { look } = ask;
    if (look !== 'best-sum' && look !== 'cheapest') {
      return { ask, answer: await asker.search(ask, signal) };
    }
    const first = this.#tooComplex ?? (await asker.search(ask, signal));
    if (!('kind' in first) || !isTooComplex(first) || this.#tooComplex !== null) {
      return { ask, answer: first };
    }
    const helps = this.#plan.maxLines === undefined && !wantsLogin(first.refusal.text);
    const half = helps ? withHalfTheLines(this.#plan, worn) : null;
    if (half === null) {
      this.#tooComplex = first;
      return { ask, answer: first };
    }
    this.#plan = half;
    const again = this.#ask(look, half);
    const second = await asker.search(again, signal);
    this.#tooComplex = 'kind' in second && isTooComplex(second) ? second : null;
    return { ask: again, answer: second };
  }

  /** Sends a look and reads it page by page. `onAnswer` runs before its first page is measured. */
  async #search(first: LookAsk, pages: number, onAnswer?: () => void): Promise<void> {
    const { ask, answer } = await this.#send(first);
    const { look } = ask;
    if ('kind' in answer) {
      this.#leave(look, 1, answer);
      return;
    }
    this.#looks.set(look, { ask, pages: [answer], measured: 0, over: false });
    if (look === 'best-sum' || (look === 'cheapest' && this.#last === null)) {
      this.#count(look, this.#plan);
    }
    onAnswer?.();
    const sent = this.#looks.get(look);
    if (sent !== undefined && isToRaise(look, this.#last, sent)) {
      this.#looks.set(look, { ...sent, over: true });
    }
    await this.#readOn(look, answer, pages);
  }

  /** Measures `page` while the next one is fetched, and so on one page ahead. Every fetched page is measured. */
  async #readOn(look: LookId, page: LookResult | null, pages: number): Promise<void> {
    let now = page;
    do {
      const fresh = now === null ? [] : this.#take(look, now);
      // Look 1 is judged by measured rows only: a page with none within the cap ends it not.
      const judged = look !== 'best-sum' || fresh.length > 0;
      // Any other page with nothing to measure is judged at once, so no fetch is spent on the next one.
      if (now !== null && fresh.length === 0 && judged) {
        this.#judge(look, now);
      }
      const fetching = this.#next(look, pages);
      const measuring = this.#measure(look, fresh);
      // Both end before either throws: what one of them finished stays in the answer.
      await Promise.allSettled([fetching, measuring]);
      await measuring;
      const next = await fetching;
      if (now !== null && !this.#halted) {
        if (judged) {
          this.#judge(look, now);
        }
        this.#countMeasured(look);
      }
      now = next;
      this.#parts.report(this.result());
    } while (now !== null && !this.#halted);
  }

  /** The page after the last one, null when the look ends before it. */
  async #next(look: LookId, pages: number): Promise<LookResult | null> {
    const held = this.#looks.get(look);
    if (held === undefined || !this.#goesOn(look, pages)) {
      return null;
    }
    const [first] = held.pages;
    const offset = held.pages.length * PAGE_SIZE;
    const { asker, signal } = this.#parts;
    const answer = await asker.fetchMore(held.ask, { after: first, offset }, signal);
    if ('kind' in answer) {
      this.#leave(look, held.pages.length + 1, answer);
      this.#looks.set(look, { ...held, over: true });
      return null;
    }
    this.#looks.set(look, { ...held, pages: [...held.pages, answer] });
    return answer;
  }

  /** Whether the look has a page more to give, at most `pages` in all. */
  #goesOn(look: LookId, pages: number): boolean {
    const held = this.#looks.get(look);
    return (
      held !== undefined &&
      !held.over &&
      held.pages.length < pages &&
      held.pages.length * PAGE_SIZE < held.pages[0].idsAvailable
    );
  }

  #countMeasured(look: LookId): void {
    const held = this.#looks.get(look);
    if (held !== undefined) {
      this.#looks.set(look, { ...held, measured: held.measured + 1 });
    }
  }

  /** The listings of a page no look found before, within the cap. The others are counted. */
  #take(look: LookId, { listings }: LookResult): readonly FoundListing[] {
    const fresh = listings.filter(({ id }) => !this.#seen.has(id));
    for (const { id } of fresh) {
      this.#seen.add(id);
    }
    const { within, aboveCap, notComparable } = heldToCap(fresh, this.#parts.plan.cap);
    this.#aboveCap += aboveCap;
    this.#notComparable.push(...notComparable.map((listing) => ({ look, listing })));
    return within;
  }

  async #measure(look: LookId, listings: readonly FoundListing[]): Promise<void> {
    if (listings.length === 0) {
      return;
    }
    const { measure, read, plan, signal } = this.#parts;
    const { slot } = plan.row;
    const candidates = await Promise.all(
      listings.map(async (each) => foundCandidate(each, slot, async () => read(each, signal))),
    );
    const measured = await measure(candidates, signal);
    if (!measured.ok) {
      this.#halt(look, { kind: 'not-measured', refusal: measured.error });
      return;
    }
    this.#rows.push(
      ...listings.flatMap((listing, i) => {
        const row = measured.value.rows[i];
        return row === undefined ? [] : [{ look, listing, row }];
      }),
    );
    // Not only once the next page is here: the bank can keep that one for a minute.
    this.#parts.report(this.result());
  }

  /** Ends a look whose page has no listing among the best `top` rows of all the looks. */
  #judge(look: LookId, { listings }: LookResult): void {
    const held = this.#looks.get(look);
    if (held?.over === false && !isAmongBest(this.#rows, listings, this.#parts.top)) {
      this.#looks.set(look, { ...held, over: true });
    }
  }
}

/** Refused before any search when no query can be built from the plan. */
export const createSlotSearch = (parts: SlotSearchParts): Result<SlotSearch, PlanRefusal> => {
  const refusal = refusalOf(parts.plan);
  return refusal === null
    ? { ok: true, value: new SlotLooksReader(parts) }
    : { ok: false, error: refusal };
};

/** All the steps of one slot in the order of their spend. */
export const searchSlot = async (slot: SlotSearch): Promise<void> => {
  await slot.firstLook(SLOT_PAGES.bestSum);
  await slot.raise({ times: 2, pages: SLOT_PAGES.bestSum, instead: SLOT_PAGES.bestSum - 1 });
  await slot.deeper(SLOT_PAGES);
  await slot.repair(SLOT_PAGES.repair);
  await slot.lookUpUniques();
  await slot.countWithoutCap();
};

// The looks of one slot (S42 R14 to R18): the searches in the order of their spend, each page measured while the next one is fetched, and what cut them short.
import type { ListingId, Result } from '@exile-workbench/contracts';
import { isReasonOf, type Candidate } from '../measure/measure.ts';
import { orderRows } from '../measure/order.ts';
import { heldToCap } from './cap.ts';
import { asOne, foundBy, foundUnder, hasAll, PAGE_SIZE, type Look } from './look-pages.ts';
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
  isMustCounted,
  isTooComplex,
  secondRepairOf,
  tooFew,
  untriedOf,
  wantsLogin,
} from './repairs.ts';
import type {
  CutShort,
  LeftOut,
  LookListing,
  MeasuredListing,
  Pages,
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

/** R15, R18: 3 + 2 + 2 + 1 + 1 fetches at the most. */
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
  #last: { readonly plan: SlotPlan; readonly found: number } | null = null;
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
    // It would give the same listings again (R14).
    if (!hasAll(this.#looks.get('best-sum'))) {
      await this.#step('cheapest', async () =>
        this.#search(this.#ask('cheapest', this.#plan), cheapest),
      );
    }
  }

  async repair(pages: number): Promise<void> {
    const page = this.#looks.get('best-sum')?.pages[0].listings ?? [];
    const repair =
      this.#last === null ? null : firstRepairOf(this.#last.plan, this.#last.found, page);
    // No rare has the line, whatever the slot must keep.
    const idle =
      this.#parts.onlyUniques && repair?.kind === 'search' && repair.look !== 'raised-floor';
    if (repair === null || this.#last === null || idle) {
      return;
    }
    if (repair.kind === 'no-sum') {
      this.#leave('raised-floor', 1, repair);
      return;
    }
    const withIt = this.#last.found;
    const { look, plan } = repair;
    await this.#step(look, async () => {
      await this.#search(this.#ask(look, plan), pages, () => {
        const withoutIt = this.#count(look, plan);
        if (look === 'without-needs') {
          this.#loosened.push({ filter: 'needs', aboveRaisedFloor: false, withIt, withoutIt });
        }
      });
    });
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
      const aboveRaisedFloor = this.#looks.has('raised-floor');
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
    const { asker } = this.#parts;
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
      raisedFloor: this.#looks.has('raised-floor'),
      spend: asker.spend(),
      leftOut: [...this.#leftOut],
    };
  }

  #ask(look: Exclude<LookId, UniqueLook>, plan: SlotPlan): LookAsk {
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
      if (!signal.aborted || !isReasonOf(signal, error)) {
        throw error;
      }
      const reason: unknown = signal.reason;
      const text = reason instanceof Error ? reason.message : 'cancelled';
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
    await this.#readOn(look, answer, pages);
  }

  /** Measures `page` while the next one is fetched, and so on one page ahead. Every fetched page is measured (R15). */
  async #readOn(look: LookId, page: LookResult | null, pages: number): Promise<void> {
    let now = page;
    do {
      const fresh = now === null ? [] : this.#take(look, now);
      // Look 1 is judged by measured rows only: a page with none within the cap ends it not (R15, 19.12.2026).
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
    const { measure, signal } = this.#parts;
    const candidates = await Promise.all(listings.map(async (each) => this.#candidate(each)));
    const measured = await measure(candidates, signal);
    if (!measured.ok) {
      this.#halt(look, { kind: 'not-measured', refusal: measured.error });
      return;
    }
    const { rows } = measured.value;
    this.#rows.push(
      ...listings.flatMap((listing, i) => {
        const row = rows[i];
        return row === undefined ? [] : [{ look, listing, row }];
      }),
    );
    // Not only once the next page is here: the bank can keep that one for a minute.
    this.#parts.report(this.result());
  }

  async #candidate(listing: FoundListing): Promise<Candidate> {
    const { plan, read, signal } = this.#parts;
    const { slot } = plan.row;
    const name: string = listing.id;
    const item = await read(listing, signal);
    if ('refused' in item) {
      return { name, refused: item.refused };
    }
    return item.fits
      ? { name, changes: [{ kind: 'item', slot, text: item.text, carry: [] }], marks: [] }
      : {
          name,
          refused: {
            code: 'does-not-fit',
            message: `Path of Building does not let this item into ${slot}`,
          },
        };
  }

  /** Ends a look whose page has no listing among the best `top` rows of all the looks. */
  #judge(look: LookId, { listings }: LookResult): void {
    const held = this.#looks.get(look);
    if (held === undefined || held.over) {
      return;
    }
    const best = new Set(
      orderRows(this.#rows.map(({ row }) => row))
        .filter(({ rank }) => rank !== null)
        .slice(0, this.#parts.top)
        .map(({ row }) => row),
    );
    const onTop = this.#rows.some(
      ({ row, listing }) => best.has(row) && listings.some(({ id }) => id === listing.id),
    );
    if (!onTop) {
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

/** All the steps of one slot in the order of their spend (R18). */
export const searchSlot = async (slot: SlotSearch): Promise<void> => {
  await slot.firstLook(SLOT_PAGES.bestSum);
  await slot.deeper(SLOT_PAGES);
  await slot.repair(SLOT_PAGES.repair);
  await slot.lookUpUniques();
  await slot.countWithoutCap();
};

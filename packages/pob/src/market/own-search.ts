// The run of `search`: one query of the caller's own, read page by page, each page measured while the next one is fetched. It answers what was ready whenever the run ends.
import type { Result } from '@exile-workbench/contracts';
import type { Refusal } from '../answers/answer.ts';
import type { Row } from '../measure/row.ts';
import { endText } from './end-text.ts';
import { foundCandidate } from './found-candidate.ts';
import { asOne, foundBy, PAGE_SIZE } from './look-pages.ts';
import { holdsRefusal } from './outfit/places.ts';
import type { Hold } from './outfit/rules.ts';
import { isWeighted, type OwnQuery } from './own-query.ts';
import { rowFor, wornIn } from './plan/slot-plan.ts';
import { isCountedOut } from './repairs.ts';
import type { CutShort, LeftOut, MeasuredListing, SlotLooks } from './slot-looks.ts';
import { SPEND_LIMITS, type FoundListing, type LookResult } from './types.ts';
import { openRun, withShown, type Opened } from './upgrade-run.ts';
import type { FoundSlot, UpgradeAsk, UpgradeParts, UpgradeRun, Upgrades } from './upgrade-types.ts';
import type { LookAsk } from './waits.ts';

const MOST_PAGES = 5;
/** The most listings one search reads. */
export const MOST_LISTINGS: number = MOST_PAGES * PAGE_SIZE;

export type OwnAsk = Pick<UpgradeAsk, 'build' | 'by' | 'skipGuide' | 'alsoIn'> & {
  readonly slot: string;
  readonly own: OwnQuery;
  readonly hold: readonly Hold[];
};

export type OwnSearch = Omit<Upgrades, 'slots'> & {
  readonly slots: readonly [FoundSlot];
  readonly own: OwnQuery;
  readonly hold: readonly Hold[];
};

type Run = Omit<UpgradeRun, 'report'> & { readonly report: (soFar: OwnSearch) => void };

type ReaderParts = Pick<Opened, 'asker' | 'parts' | 'ask'> & {
  readonly slot: string;
  readonly look: LookAsk;
  readonly isWeighted: boolean;
  readonly signal: AbortSignal;
  readonly report: (soFar: SlotLooks) => void;
};

/** Why no row of a page has numbers, when all of them say the same. The next pages would say it too. */
const sameReason = (rows: readonly Row[]): Refusal | null => {
  const [first] = rows;
  const reason = first?.reason ?? null;
  return reason !== null && rows.every((row) => row.reason?.message === reason.message)
    ? {
        code: 'does-not-fit',
        message: `${reason.message}, and so for each of the first ${String(rows.length)}`,
      }
    : null;
};

class OwnLookReader {
  readonly #parts: ReaderParts;
  readonly #pages: LookResult[] = [];
  readonly #rows: MeasuredListing[] = [];
  readonly #leftOut: LeftOut[] = [];
  /** How many of the pages were measured. */
  #measured = 0;

  constructor(parts: ReaderParts) {
    this.#parts = parts;
  }

  result(): SlotLooks {
    const [first, ...more] = this.#pages;
    return {
      looks: first === undefined ? [] : [asOne({ pages: [first, ...more] })],
      rows: [...this.#rows],
      ...{ notComparable: [], aboveCap: 0, uniques: null, loosened: [], mustCount: null },
      ...{ untried: [], lines: { sent: 0, halved: false }, raisedFloor: null },
      countedOut:
        first !== undefined &&
        this.#parts.isWeighted &&
        isCountedOut(this.#parts.ask.build.game, foundBy(first)),
      spend: this.#parts.asker.spend(),
      leftOut: [...this.#leftOut],
    };
  }

  async read(): Promise<void> {
    const { signal } = this.#parts;
    try {
      signal.throwIfAborted();
      await this.#readAll();
    } catch (error) {
      const text = endText(signal, error);
      if (text === null) {
        throw error;
      }
      this.#leave({ kind: 'cancelled', text }, this.#measured);
    }
  }

  async #readAll(): Promise<void> {
    const { asker, look, signal } = this.#parts;
    let page = this.#taken(await asker.search(look, signal));
    while (page !== null) {
      const measuring = this.#measure(page.listings);
      const fetching = this.#next();
      // Both end before either throws: what one of them finished stays in the answer.
      await Promise.allSettled([measuring, fetching]);
      const goesOn = await measuring;
      const next = await fetching;
      page = goesOn ? next : null;
    }
  }

  /** An answered page, or null with the reason that ended the reading. */
  #taken(answer: Awaited<ReturnType<Opened['asker']['search']>>): LookResult | null {
    if ('kind' in answer) {
      this.#leave(answer, this.#pages.length);
      return null;
    }
    this.#pages.push(answer);
    this.#parts.report(this.result());
    return answer;
  }

  /** The page after the last one, null when the site has no more or enough were read. */
  async #next(): Promise<LookResult | null> {
    const [first] = this.#pages;
    const offset = this.#pages.length * PAGE_SIZE;
    if (first === undefined || offset >= Math.min(MOST_LISTINGS, first.idsAvailable)) {
      return null;
    }
    const { asker, look, signal } = this.#parts;
    return this.#taken(await asker.fetchMore(look, { after: first, offset }, signal));
  }

  /** Whether another page can say more. */
  async #measure(listings: readonly FoundListing[]): Promise<boolean> {
    if (listings.length === 0) {
      this.#measured += 1;
      return true;
    }
    const { parts, ask, slot, signal } = this.#parts;
    const { build, by, alsoIn = [] } = ask;
    const candidates = await Promise.all(
      listings.map(async (listing) =>
        foundCandidate(listing, slot, async () => parts.read(build, { slot, listing }, signal)),
      ),
    );
    const measured = await parts.measure({
      ...{ build, candidates, signal, alsoIn },
      ...(by === undefined ? {} : { by }),
    });
    if (!measured.ok) {
      this.#leave({ kind: 'not-measured', refusal: measured.error }, this.#measured);
      return false;
    }
    const { rows } = measured.value;
    this.#measured += 1;
    this.#rows.push(
      ...listings.flatMap((listing, i) => {
        const row = rows[i];
        return row === undefined ? [] : [{ look: 'own' as const, listing, row }];
      }),
    );
    this.#parts.report(this.result());
    const refusal = sameReason(rows);
    if (refusal !== null && listings.length === PAGE_SIZE) {
      this.#leave({ kind: 'not-measured', refusal }, this.#measured);
      return false;
    }
    return true;
  }

  /** `done` pages stand before the first one that is missing. */
  #leave(why: CutShort, done: number): void {
    this.#leftOut.push({ look: 'own', page: done + 1, why });
  }
}

/** A slot nothing is worn in is known by the slot table, which also names the ones it has: an empty one that takes several kinds is no refusal here. */
const slotRefusal = (slot: string, { plan }: Opened): Refusal | null => {
  if (wornIn(slot, plan.base) !== null) {
    return null;
  }
  const row = rowFor(slot, null, plan);
  return row.ok || row.error.code === 'bad-arguments'
    ? null
    : {
        ...row.error,
        hint: "`slot`: a slot by Path of Building's name, as `show` with `part` items prints it, for example Ring 1, Jewel 12345 or Squire Gloves",
      };
};

/** Rejects with the signal's reason only while nothing is measured yet. */
export const createOwnSearch =
  (parts: UpgradeParts) =>
  async (
    { slot, own, hold, build, by, skipGuide, alsoIn = [] }: OwnAsk,
    run: Run,
  ): Promise<Result<OwnSearch, Refusal>> => {
    const ask: UpgradeAsk = {
      ...{ build, cap: null, must: [], later: false, top: MOST_LISTINGS, alsoIn },
      ...(by === undefined ? {} : { by }),
      ...(skipGuide === undefined ? {} : { skipGuide }),
    };
    const opened = await openRun(parts, {
      // What is ready is told below: the opening tells nothing.
      ...{ ask, run: { ...run, report: () => undefined }, scope: 'slot', slots: [slot] },
      ...{ purpose: `pob search ${slot}`, limits: SPEND_LIMITS.own },
    });
    if (!opened.ok) {
      return opened;
    }
    const { asker, plan, head } = opened.value;
    const refusal = slotRefusal(slot, opened.value) ?? holdsRefusal(hold, plan.base);
    if (refusal !== null) {
      return { ok: false, error: refusal };
    }
    const place = { slot, worn: wornIn(slot, plan.base), kind: 'looked' } as const;
    const answerOf = (looks: SlotLooks, { done }: Pick<OwnSearch, 'done'>): OwnSearch => ({
      ...{ ...head, own, hold, shown: [], spend: asker.spend(), ended: null, done },
      slots: [{ ...place, looks }],
    });
    run.step(`searching ${slot} by the given query`);
    const reader = new OwnLookReader({
      ...{ asker, parts, slot, ask: opened.value.ask, signal: run.signal },
      look: { ...plan.caller, look: 'own', query: own.body },
      isWeighted: isWeighted(own),
      report: (looks) => {
        run.report(answerOf(looks, { done: false }));
      },
    });
    await reader.read();
    return {
      ok: true,
      value: await withShown(opened.value, answerOf(reader.result(), { done: true })),
    };
  };

// What one command paid the trade site, held against its limit (S42 D-S42-5, R18): no call starts that could pass the limit.
import type { Spend } from '@exile-workbench/contracts';
import type { SpendLimit } from './types.ts';

export const NOTHING_SPENT: Spend = { searches: 0, fetches: 0 } as const;

export const addSpend = (a: Spend, b: Spend): Spend => ({
  searches: a.searches + b.searches,
  fetches: a.fetches + b.fetches,
});

export class SpendLedger {
  readonly #limit: SpendLimit;
  #counted: Spend = NOTHING_SPENT;
  /** The most the calls with no answer may cost. */
  #held: Spend = NOTHING_SPENT;

  constructor(limit: SpendLimit) {
    this.#limit = limit;
  }

  spend(): Spend {
    return this.#counted;
  }

  /** Whether a call that costs `most` at the worst stays inside the limit. */
  covers(most: Spend): boolean {
    const worst = addSpend(addSpend(this.#counted, this.#held), most);
    const { searches, fetches } = this.#limit;
    return worst.searches <= searches && (fetches === null || worst.fetches <= fetches);
  }

  /**
   * Counts what the call's own answer says it paid. A call cut off in flight never says it, so its `most` stays held:
   * the limit holds whatever the site took for it.
   */
  async count<Answer extends { readonly spend: Spend }>(
    most: Spend,
    call: () => Promise<Answer>,
  ): Promise<Answer> {
    this.#held = addSpend(this.#held, most);
    const answer = await call();
    this.#held = addSpend(this.#held, { searches: -most.searches, fetches: -most.fetches });
    this.#counted = addSpend(this.#counted, answer.spend);
    return answer;
  }
}

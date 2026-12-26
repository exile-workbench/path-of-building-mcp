// @layer unit. S42 D-S42-5, R12, R13, R20: a command that asks anything in any order of a site that does anything, on the fake clock and the fixed seed fast-check prints on failure.
import { fakeClock, flush } from '@exile-workbench/config/testing';
import { DivineSchema, type Spend } from '@exile-workbench/contracts';
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { heldToCap } from './cap.ts';
import { recordedRates } from './market.testkit.ts';
import type { RatesAnswer } from './port.ts';
import {
  likeness,
  MINUTE,
  planArbitrary,
  RandomSite,
  weightQuery,
  worthOf,
  type Likeness,
  type Plan,
  type Step,
} from './random-site.testkit.ts';
import type { LookResult, SearchEnd } from './types.ts';
import { createAsker, type Asker, type LookAsk } from './waits.ts';

const RUNS = 400;
const RUN_LIMIT_MS = 15 * MINUTE;
const CAP = 2;
const CALLER = { purpose: 'pob upgrades Ring 1', build: null, game: 'poe2' } as const;

/** The steps of a plan as a command runs them: each search asks a query of its own, each price an item of its own. */
class Command {
  readonly looks: LookResult[] = [];
  settled = 0;
  readonly #asker: Asker;
  readonly #signal: AbortSignal;
  #page: { readonly ask: LookAsk; readonly after: LookResult; readonly offset: number } | null =
    null;

  constructor(asker: Asker, signal: AbortSignal) {
    this.#asker = asker;
    this.#signal = signal;
  }

  async step({ what }: Step, at: number): Promise<void> {
    try {
      if (what === 'price') {
        const form = { kind: 'text', itemText: `item ${String(at)}` } as const;
        await this.#asker.price({ ...CALLER, maxAgeMinutes: 60, form }, this.#signal);
      } else if (what === 'more' && this.#page !== null) {
        const { ask, after, offset: before } = this.#page;
        const offset = before + 10;
        const answer = await this.#asker.fetchMore(ask, { after, offset }, this.#signal);
        this.keep(answer, ask, offset);
      } else {
        const look = what === 'count' ? 'without-cap' : 'best-sum';
        const ask: LookAsk = { ...CALLER, look, query: weightQuery(at) };
        this.keep(await this.#asker.search(ask, this.#signal), ask, 0);
      }
    } finally {
      this.settled += 1;
    }
  }

  private keep(answer: LookResult | SearchEnd, ask: LookAsk, offset: number): void {
    if (!('kind' in answer)) {
      this.looks.push(answer);
      this.#page = { ask, after: answer, offset };
    }
  }
}

type World = { readonly rates: RatesAnswer; readonly like: Likeness };

type Ran = {
  readonly command: Command;
  readonly spend: Spend;
  readonly site: RandomSite;
  /** The calls the site had seen when the command was cancelled, and the timers left right after it. */
  readonly cancelled: { readonly calls: number; readonly timers: number };
};

const run = async (plan: Plan, { rates, like }: World): Promise<Ran> => {
  // A turn of the asker is some 20 microtasks, and the next step may start in the same flush.
  const time = fakeClock({ flushTicks: 60 });
  const site = new RandomSite(plan, time, like);
  const asker = createAsker({
    port: site.port,
    clock: { monoMs: time.clock.now, setTimer: time.clock.setTimer },
    limits: plan.limits,
    rates,
    report: () => undefined,
  });
  const caller = new AbortController();
  const command = new Command(asker, caller.signal);
  const rest = { timers: 0 };

  const all = async (): Promise<void> => {
    let together: Promise<void>[] = [];
    for (const [at, step] of plan.steps.entries()) {
      if (!step.atOnce) {
        await Promise.allSettled(together);
        together = [];
        rest.timers += 1;
        await new Promise<void>((resolve) => {
          time.clock.setTimer(step.restMs, resolve);
        });
        rest.timers -= 1;
      }
      together.push(command.step(step, at + 1));
    }
    await Promise.allSettled(together);
  };
  const done = all();

  // Cancelled in the middle, or at the end of every run (R21), which most plans never reach.
  await time.advance(plan.cancelAtMs ?? RUN_LIMIT_MS);
  const { calls } = site;
  caller.abort(new Error('cancelled'));
  await flush(60);
  const cancelled = { calls, timers: time.pending() - rest.timers };
  while (command.settled < plan.steps.length) {
    await time.advance(MINUTE);
  }
  await done;
  return { command, spend: asker.spend(), site, cancelled };
};

describe('a random run on the fake clock and the fake market', () => {
  it('spends what the site counts, passes no limit, pays no search twice, keeps each wait and stops when cancelled', async () => {
    const world = { rates: recordedRates('poe2'), like: likeness() };
    const met = { searches: 0, unanswered: 0, cancelled: 0, kept: 0, dropped: 0, atLimit: 0 };

    await fc.assert(
      fc.asyncProperty(planArbitrary(), async (plan) => {
        const { command, spend, site, cancelled } = await run(plan, world);
        const cap = { divine: DivineSchema.parse(CAP) };
        const pages = command.looks.map(({ listings }) => heldToCap(listings, cap));
        const kept = pages.flatMap(({ within }) => within);

        expect(command.settled).toBe(plan.steps.length);
        expect(spend).toEqual(site.spend);
        expect(spend.searches).toBeLessThanOrEqual(plan.limits.searches);
        expect(spend.fetches).toBeLessThanOrEqual(plan.limits.fetches ?? Infinity);
        expect([...site.searched.values()].filter((times) => times > 1)).toEqual([]);
        expect([...site.priced.values()].filter((searches) => searches > 6)).toEqual([]);
        expect(site.early).toBe(0);
        expect(cancelled.calls).toBe(site.calls);
        expect(cancelled.timers).toBe(0);
        expect(kept.filter(({ price }) => worthOf(price.asked) > CAP * (1 + 1e-9))).toEqual([]);

        met.searches += spend.searches;
        met.unanswered += site.calls - command.looks.length;
        met.cancelled +=
          command.looks.length < plan.steps.length && plan.cancelAtMs !== null ? 1 : 0;
        met.kept += kept.length;
        met.dropped += pages.reduce((sum, { aboveCap }) => sum + aboveCap, 0);
        met.atLimit += spend.searches === plan.limits.searches ? 1 : 0;
      }),
      // Made smaller, a failing plan would run on past the test's own time.
      { numRuns: RUNS, seed: 42, endOnFailure: true },
    );

    // The runs met what they are about, or they would prove nothing.
    expect(met.searches).toBeGreaterThan(1000);
    expect(met.unanswered).toBeGreaterThan(500);
    expect(met.cancelled).toBeGreaterThan(100);
    expect(met.kept).toBeGreaterThan(500);
    expect(met.dropped).toBeGreaterThan(500);
    expect(met.atLimit).toBeGreaterThan(20);
  });
});

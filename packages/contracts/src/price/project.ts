// toPriceAnswer (S1 R14, S21 R5): a PriceRun as the wire PriceAnswer, its members copied, and the asks of a run they are too few to price picked from its listings (S4 R50). Pure, no price is made here.
import type { PriceAnswer, PriceFacts } from './answer.ts';
import type { PriceRun } from './run.ts';
import type { Shown } from './shared.ts';

/**
 * What the call adds: the daemon's repeat sets `cached` and `ageMinutes`, S4's showPrice computes `shown`;
 * `cachedFrom` (S21 R7) is the origin of the stored check a cached answer repeats, `trash` S4's isTrash (S24 R29).
 */
export type PriceAnswerContext = {
  readonly cached: boolean;
  readonly ageMinutes: number;
  readonly shown: Shown;
  readonly cachedFrom?: string;
  readonly trash?: boolean;
};

// S21 R5: soften without its step, populationSwap with the total of the run's swap-refused step.
const factsOf = (run: PriceRun): PriceFacts => ({
  droppedMods: run.droppedMods,
  loweredMins: run.loweredMins,
  soften: run.soften === null ? null : { path: run.soften.path, factor: run.soften.factor },
  relaxedIdentity: run.relaxedIdentity,
  medianAgeDays: run.medianAgeDays,
  freshCount: run.freshCount,
  stale: run.stale,
  priceFixing: run.priceFixing,
  populationSwap:
    run.populationSwap === null
      ? null
      : {
          droppedText: run.populationSwap.droppedText,
          ratio: run.populationSwap.ratio,
          total: run.steps.find((step) => step.kind === 'swap-refused')?.total ?? null,
        },
});

/**
 * S4 R50: the kept asks of a run they are too few to price, one alone left out. The run's `listings` hold no ask of the
 * owner, no odd price (`outliers`) and none that no rate converts; a thin anchor names its own asks (`info`).
 */
const fewAsksOf = (run: PriceRun): Pick<PriceAnswer, 'fewAsks'> =>
  run.status !== 'insufficient_data' || run.info !== null || run.listings.length < 2
    ? {}
    : {
        fewAsks: run.listings
          .toSorted((a, b) => a.chaos - b.chaos)
          .map(({ amount, currency }) => ({ amount, currency })),
      };

/** Every answer member equals the run's of the same name, `floor` cut to `{ low, high }`, spend 0/0 on a cached answer. */
export const toPriceAnswer = (run: PriceRun, ctx: PriceAnswerContext): PriceAnswer => ({
  ok: true,
  league: run.league,
  game: run.game,
  status: run.status,
  price: run.price,
  divine: run.divine,
  rates: run.rates,
  ratesFrom: run.ratesFrom,
  basis: run.basis,
  band: run.band,
  floor: run.floor === null ? null : { low: run.floor.low, high: run.floor.high },
  comparables: run.comparables,
  queryId: run.queryId,
  rung: run.rung,
  spend: ctx.cached ? { searches: 0, fetches: 0 } : run.spend,
  cached: ctx.cached,
  ageMinutes: ctx.ageMinutes,
  form: run.form,
  warnings: run.warnings,
  shown: ctx.shown,
  ...(run.stack === undefined ? {} : { stack: run.stack }),
  ...(run.thin === undefined ? {} : { thin: run.thin }),
  ...(run.unidentified === undefined ? {} : { unidentified: run.unidentified }),
  ...(run.uniqueCandidates === undefined ? {} : { uniqueCandidates: run.uniqueCandidates }),
  ...(run.lowerRolls === undefined ? {} : { lowerRolls: run.lowerRolls }),
  facts: factsOf(run),
  ...(run.marketAsks === null ? {} : { marketAsks: run.marketAsks }),
  steps: run.steps,
  ...fewAsksOf(run),
  ...(ctx.cached && ctx.cachedFrom !== undefined ? { cachedFrom: ctx.cachedFrom } : {}),
  ...(ctx.trash === true ? { trash: true } : {}),
});

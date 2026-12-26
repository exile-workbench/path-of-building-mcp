// The status meanings (S1 R15) and cross-member rules (R16) over the members PriceRun and PriceAnswer share, run in a superRefine.
import type { z } from 'zod';
import type { SharedPriceMembers } from './shared.ts';

type Ctx = z.core.$RefinementCtx;
type Path = readonly (string | number)[];

/** A refused member with its own words. */
export const issue = (ctx: Ctx, path: Path, message: string): void => {
  ctx.addIssue({ code: 'custom', message, path: [...path] });
};

type NullRule = {
  readonly keys: readonly (keyof SharedPriceMembers)[];
  readonly why: string;
};

const mustBeNull = (ctx: Ctx, value: SharedPriceMembers, { keys, why }: NullRule): void => {
  for (const key of keys) {
    if (value[key] !== null) {
      issue(ctx, [key], `${key} is null ${why}`);
    }
  }
};

const needsWarning = (ctx: Ctx, value: SharedPriceMembers): void => {
  if (value.warnings.length === 0) {
    issue(ctx, ['warnings'], `status ${value.status} names why in at least one warning`);
  }
};

const checkOk = (ctx: Ctx, value: SharedPriceMembers): void => {
  for (const key of ['price', 'divine', 'basis'] as const) {
    if (value[key] === null) {
      issue(ctx, [key], `status ok holds a ${key}`);
    }
  }
  if (value.basis === 'band' || value.basis === 'anchor') {
    if (value.band === null) {
      issue(ctx, ['band'], `basis ${value.basis} holds a band`);
    } else if (value.price !== null && value.price.amount !== value.band.low) {
      issue(ctx, ['price', 'amount'], 'the headline equals band.low');
    }
  }
  if (value.basis === 'exchange') {
    mustBeNull(ctx, value, {
      keys: ['band', 'floor', 'queryId', 'rung'],
      why: 'on basis exchange',
    });
    if (value.comparables !== 0) {
      issue(ctx, ['comparables'], 'basis exchange has 0 comparables');
    }
    if (value.spend.searches !== 0) {
      issue(ctx, ['spend', 'searches'], 'basis exchange spends 0 searches');
    }
  }
};

const checkInsufficient = (ctx: Ctx, value: SharedPriceMembers): void => {
  mustBeNull(ctx, value, {
    keys: ['price', 'divine', 'basis', 'band'],
    why: 'on insufficient_data',
  });
  needsWarning(ctx, value);
};

const checkNoMarket = (ctx: Ctx, value: SharedPriceMembers): void => {
  mustBeNull(ctx, value, {
    keys: ['price', 'divine', 'basis', 'band', 'floor', 'queryId', 'rung'],
    why: 'on no-market',
  });
  if (value.comparables !== 0) {
    issue(ctx, ['comparables'], 'no-market has 0 comparables');
  }
  needsWarning(ctx, value);
};

/** R15: each status means one thing. Adds an issue at the offending member. */
export const checkStatusMeaning = (value: SharedPriceMembers, ctx: Ctx): void => {
  switch (value.status) {
    case 'ok':
      checkOk(ctx, value);
      return;
    case 'insufficient_data':
      checkInsufficient(ctx, value);
      return;
    case 'no-market':
      checkNoMarket(ctx, value);
      return;
  }
};

/** R16, the `low <= high` rule for one range at `path` (band, floor, info, shown.band, shown.info). */
export const checkOrderedRange = (
  range: { readonly low: number; readonly high: number } | null,
  path: Path,
  ctx: Ctx,
): void => {
  if (range !== null && range.low > range.high) {
    issue(ctx, path, 'low is at most high');
  }
};

/** R16 over the shared members: thin and stack imply basis exchange, uniqueCandidates implies no-market, ordered band and floor. */
export const checkSharedCrossMembers = (value: SharedPriceMembers, ctx: Ctx): void => {
  if (value.thin !== undefined && value.basis !== 'exchange') {
    issue(ctx, ['thin'], 'thin is set only on basis exchange');
  }
  if (value.stack !== undefined && value.basis !== 'exchange') {
    issue(ctx, ['stack'], 'stack is set only on basis exchange');
  }
  if (value.uniqueCandidates !== undefined && value.status !== 'no-market') {
    issue(ctx, ['uniqueCandidates'], 'uniqueCandidates is set only on status no-market');
  }
  checkOrderedRange(value.band, ['band'], ctx);
  checkOrderedRange(value.floor, ['floor'], ctx);
};

/** Only a PoE1 run may lack the exalted rate; a PoE2 price always converts through one. */
const checkRatesOfGame = (value: SharedPriceMembers, ctx: Ctx): void => {
  if (value.game === 'poe2' && value.rates.exalted === undefined) {
    issue(ctx, ['rates', 'exalted'], 'a poe2 price holds an exalted rate');
  }
};

/** Every shared R15 and R16 rule: the one call PriceRun and PriceAnswer make in their superRefine. */
export const checkSharedPriceRules = (value: SharedPriceMembers, ctx: Ctx): void => {
  checkStatusMeaning(value, ctx);
  checkSharedCrossMembers(value, ctx);
  checkRatesOfGame(value, ctx);
};

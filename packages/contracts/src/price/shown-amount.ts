// How a price's amount is rounded wherever it is shown: pricing fills `shown` with it, the card its amounts in
// brackets. Pure. Exports MINIMUM_STEP, isUnderStep, shownStep, shownAmount.
import type { ShownUnit } from './shared.ts';

/** No positive amount shows below it (`src/Store/ShownPrice.cs:22-26`). */
export const MINIMUM_STEP = 0.1 as const;

/** Half away from zero at the integer, exact where `Math.round` (half up) is not. */
const roundAway = (value: number): number => {
  const whole = Math.trunc(value);
  return Math.abs(value - whole) >= 0.5 ? whole + Math.sign(value) : whole;
};

const roundTenths = (value: number): number => roundAway(value * 10) / 10;

/** An amount that rounds to nothing in a unit: shown as the smallest step, and marked so on the price. */
export const isUnderStep = (scaled: number): boolean => scaled > 0 && roundTenths(scaled) === 0;

/** What an amount of `unit` is rounded to: divine one decimal, any other unit one decimal under 10 and an integer from 10. */
export const shownStep = (unit: ShownUnit, scaled: number): number =>
  unit === 'divine' || scaled < 10 ? MINIMUM_STEP : 1;

/** An amount of `unit` as shown, rounded to its `shownStep`. */
export const shownAmount = (unit: ShownUnit, scaled: number): number => {
  if (isUnderStep(scaled)) {
    return MINIMUM_STEP;
  }
  return shownStep(unit, scaled) === 1 ? roundAway(scaled) : roundTenths(scaled);
};

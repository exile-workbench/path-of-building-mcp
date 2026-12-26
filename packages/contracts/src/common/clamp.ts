// clamp: the one bound of a number between two, for the packages that share no other home.

/** `value` moved into `low`..`high`; `low` wins when the two cross. */
export const clamp = (value: number, low: number, high: number): number =>
  Math.max(low, Math.min(value, high));

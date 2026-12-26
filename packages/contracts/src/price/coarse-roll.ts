// The whole rolls a search must not round down (S6 R18, S4 R13, amendments of 25.12.2026): game-data keeps such a roll in
// the first search, pricing says so when a later one lowers it. Pure. Exports isCoarseRoll, lowerRollsText.
import type { LowerRoll } from './shared.ts';

/** From here down one whole step is a fifth of the roll or more: twice the 10 % the first search asks for. */
const COARSE_ROLL_MAX = 5;

/** Whether one whole step changes this roll by a fifth or more (+2 to +1 level); `dp` marks a decimal stat. */
export const isCoarseRoll = ({
  roll,
  dp,
}: {
  readonly roll: number;
  readonly dp: boolean;
}): boolean => !dp && Number.isInteger(roll) && roll !== 0 && Math.abs(roll) <= COARSE_ROLL_MAX;

/** The lowered lines in words, the same in the run's warning and in a guess built on it. */
export const lowerRollsText = (rolls: readonly LowerRoll[]): string =>
  rolls
    .map(({ text, min }) => (min === null ? `${text} at any roll` : `${text} from ${String(min)}`))
    .join(', ');

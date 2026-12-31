// A row in the other states of the build, in words: a line for each state, and the state in which it breaks most of what it leaves whole as the build is given.
import { listOf } from '../commands/words.ts';
import { breaksText, changeText, columnText, partAlone } from './order.ts';
import type { StateMeasured } from './place.ts';
import type { MeasuredRow, Row, StateRow } from './row.ts';

/** What a broken thing is known by: what it costs, asks for or is capped at is another number in every state and set. */
export const breakKey = (what: string): string =>
  what.replaceAll(/, (?:which (?:costs|asks for)|its cap is) [\d.,]*\d/gu, '');

/** Where a row does worst, and what breaks there and not as the build is given. */
type Worst = { readonly state: string; readonly what: string };

const sizeOf = ({ score }: StateRow): number => (typeof score === 'number' ? score : 0);

/** Null = no state breaks a thing that holds as the build is given. */
export const worstState = ({ losses, inStates = [] }: MeasuredRow): Worst | null => {
  const given = new Set(losses.filter(({ breaks }) => breaks).map(({ what }) => breakKey(what)));
  const [worst] = inStates
    .map((row) => ({
      row,
      own: row.losses.filter(({ breaks, what }) => breaks && !given.has(breakKey(what))),
    }))
    .filter(({ own }) => own.length > 0)
    .toSorted((a, b) =>
      a.own.length === b.own.length ? sizeOf(a.row) - sizeOf(b.row) : b.own.length - a.own.length,
    );
  return worst === undefined
    ? null
    : { state: worst.row.state, what: breaksText({ losses: worst.own }).join('; ') };
};

/** A state in which the row does not hold, the worst one first. Null = it holds in all of them. */
export const stateNotHeld = (row: MeasuredRow): string | null =>
  worstState(row)?.state ??
  row.inStates?.find((each) => partAlone(each) !== 'clean')?.state ??
  null;

/** The hit pool of a table's row beside its score, or every main number. */
type Shown = 'pools' | 'all';

const stateLine = (
  { state, reason, status, losses, score, columns, notRead, assumed }: StateRow,
  shown: Shown,
  known: readonly string[],
): string => {
  const where = `In the state "${state}"`;
  if (reason !== null) {
    return `${where}: ${status === 'refused' ? 'refused' : 'not measured'}, ${reason.message}`;
  }
  const breaks = breaksText({ losses }).map((what) => `BREAKS ${what}`);
  const fresh = (lines: readonly string[]): readonly string[] =>
    lines.filter((line) => !known.includes(line));
  const [unread, more] = [fresh(notRead), fresh(assumed)];
  return `${where}: ${[
    ...(breaks.length === 0 ? ['breaks nothing'] : breaks),
    score === null ? 'no score' : `score ${changeText(score)}`,
    ...columns
      .filter(({ stat }) => shown === 'all' || /(?:^|\.)TotalEHP$/u.test(stat))
      .map(columnText),
    ...(unread.length === 0 ? [] : [`PoB counts this without: ${listOf(unread)}`]),
    ...(more.length === 0 ? [] : [`measured with: ${more.join('; ')}`]),
  ].join('; ')}`;
};

/** One line a state, both ends of every number read in it. */
export const stateLines = (row: Row, shown: Shown): readonly string[] =>
  row.reason === null
    ? (row.inStates ?? []).map((each) => stateLine(each, shown, [...row.assumed, ...row.notRead]))
    : [];

/** What the states stand on beside their changes, once for all rows. */
export const statesStandOn = (states: readonly StateMeasured[]): readonly string[] =>
  states.flatMap(({ state, assumed }) =>
    assumed.length === 0 ? [] : [`The state "${state}" is measured with: ${assumed.join('; ')}`],
  );

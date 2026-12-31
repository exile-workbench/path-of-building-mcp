// A row without numbers: why the engine gave none, in words, and the empty members it has.
import type { Refusal, RefusalCode } from '../answers/answer.ts';
import { listOf } from '../commands/words.ts';
import type { EngineAnswer, ListRow } from '../engine/protocol.ts';
import type { ChangeRefusal } from '../engine/try-notes.ts';
import type { UnmeasuredRow } from './row.ts';

/** A change that was refused, by the engine or before any saw it. */
export type RefusedChange = Omit<ChangeRefusal, 'code'> & { readonly code: RefusalCode };

/** Two engines in a row gave an answer `accept` did not take: 'not-accepted'. */
export type Unanswered = {
  readonly ok: false;
  readonly code: 'engine-died' | 'engine-timeout' | 'off' | 'busy' | 'not-accepted';
  readonly message: string;
  readonly printed: readonly string[];
};

const NAMES_SHOWN = 10;

export const namesText = (names: readonly string[]): string => {
  const more = names.length - NAMES_SHOWN;
  const shown = names.slice(0, NAMES_SHOWN).join(', ');
  return more > 0 ? `${shown} and ${String(more)} more` : shown;
};

type Reason = UnmeasuredRow['reason'] & { readonly code: RefusalCode };

/** Why a call that names other states of the build answers none of its rows. */
export const stateRefusal = (name: string, why: string): Refusal => ({
  code: 'bad-arguments',
  message: `The state "${name}" of \`also_in\` cannot be measured, so nothing else was: ${why}`,
});

const lastLine = (printed: readonly string[]): string => {
  const line = printed.at(-1);
  return line === undefined
    ? 'PoB printed nothing before that'
    : `the last line it printed: ${line}`;
};

/** Why a request gave no numbers, in the words. `other` = the outputs of a base that read otherwise. */
export const reasonOf = (
  { code, message, printed }: Extract<EngineAnswer | Unanswered, { readonly ok: false }>,
  other: readonly string[] = [],
): Reason => {
  switch (code) {
    case 'engine-timeout':
      return { code, message: 'over 60 s' };
    case 'engine-died':
      return { code, message: 'PoB died', hint: lastLine(printed) };
    case 'bug':
      return {
        code: 'engine-died',
        message: `this module failed on it, which says nothing about the candidate: ${message}`,
        hint: lastLine(printed),
      };
    case 'off':
    case 'busy':
      return { code, message };
    case 'not-accepted':
      return {
        code: 'base-differs',
        message: `two engines read the build itself otherwise than the control row, in ${namesText(other)}`,
      };
    case 'refused-by-pob':
      return { code: 'bad-arguments', message: `Path of Building did not take it: ${message}` };
  }
};

/** The members of a row that was not measured. */
export const NO_NUMBERS = {
  score: null,
  columns: [],
  losses: [],
  gains: [],
  moved: [],
  wearable: null,
  carried: [],
  leftBehind: [],
  notRead: [],
  zero: null,
  assumed: [],
  path: null,
  points: null,
  pointsSpare: null,
} as const;

/** A candidate that is whole. */
export type Whole = Extract<ListRow, { readonly changes: unknown }>;

/** Why there are no numbers. */
export type Unread = Pick<UnmeasuredRow, 'status' | 'reason'>;

export const without = (
  { name, changes = [], marks = [] }: Pick<Whole, 'name'> & Partial<Whole>,
  { status, reason }: Unread,
): UnmeasuredRow => ({ ...NO_NUMBERS, name, changes, marks, status, reason });

// What failed beside the change: nothing was measured, and nothing was wrong with its words.
const NO_FAULT_OF_ITS_OWN: readonly RefusalCode[] = [
  'not-applied',
  'engine-died',
  'engine-timeout',
  'off',
  'file-unreadable',
] as const;

export const refusedAs = ({ code, message, names = [] }: RefusedChange): Unread => ({
  status: NO_FAULT_OF_ITS_OWN.includes(code) ? 'not-measured' : 'refused',
  reason: { code, message, ...(names.length === 0 ? {} : { hint: listOf(names) }) },
});

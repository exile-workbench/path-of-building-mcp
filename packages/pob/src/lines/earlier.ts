// Which build of a line is its earlier state: the one that joined last and that somebody chose, never a bare import or a what-if of one, and never a proposal nobody took.
import type { Change } from '../engine/protocol.ts';

/** How a build came into its line. `import` = a character as it came, and what was tried on one without a choice of its state. */
export const JOINED_BY = [
  'file',
  'code',
  'link',
  'ladder',
  'import',
  'change',
  'carry',
  'proposal',
  'save',
] as const;
export type JoinedBy = (typeof JOINED_BY)[number];

/** One joining. The same build stands twice when it joined in two ways. */
export type Joined = {
  readonly id: string;
  readonly label: string;
  readonly how: JoinedBy;
  readonly atMs: number;
  /** Grows with every joining of every line, also when the clock was set back. */
  readonly order: number;
  /** Whether a later command named this build. It decides only for a proposal. */
  readonly isNamed: boolean;
};

const isChosen = ({ how, isNamed }: Joined): boolean =>
  how === 'file' || how === 'change' || how === 'carry' || (how === 'proposal' && isNamed);

/** What these kinds change is gear and tree, which every import brings anew. The others choose something an import lacks. */
const NO_STATE: readonly Change['kind'][] = [
  ...(['item', 'empty', 'anoint', 'rune', 'passive', 'tree'] as const),
  ...(['gem', 'skill-group', 'quest-rewards'] as const),
] as const;

/** Whether one of the changes chooses something of the state that a carry hands on. */
export const setsState = (changes: readonly Change[]): boolean =>
  changes.some(
    (change) =>
      !NO_STATE.includes(change.kind) ||
      (change.kind === 'gem' && 'on' in change && change.on === 'off'),
  );

/** Whether this build came as a character and nobody chose anything of its state. */
export const isBare = (joined: readonly Joined[], id: string): boolean => {
  const own = joined.filter((one) => one.id === id);
  return own.some(({ how }) => how === 'import') && !own.some(isChosen);
};

/** The joining of the earlier state, null when the line has none. */
export const earlierOf = (joined: readonly Joined[]): Joined | null =>
  joined
    .filter(isChosen)
    .reduce<Joined | null>(
      (last, one) => (last !== null && last.order > one.order ? last : one),
      null,
    );

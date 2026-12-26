// Which build of a line is its earlier state (S43 R11): the one that joined last and that somebody chose, never a bare import and never a proposal nobody took.

/** How a build came into its line. */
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

/** The joining of the earlier state, null when the line has none. */
export const earlierOf = (joined: readonly Joined[]): Joined | null =>
  joined
    .filter(isChosen)
    .reduce<Joined | null>(
      (last, one) => (last !== null && last.order > one.order ? last : one),
      null,
    );

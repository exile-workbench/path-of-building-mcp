// The words of `check-config` (S40 R20, AC18 to AC20, AC24, T6): each assumption with its source and what the main numbers are without it, what has no source first.
import { numberText, plainText, valueOf, valueText } from '../answers/value.ts';
import type { AnswerValue } from '../answers/value.ts';
import type {
  Assumption,
  AssumptionState,
  AssumptionSubject,
  FoundSource,
  SourceOff,
} from '../config/sources.ts';
import type { PobValue } from '../engine/protocol.ts';
import { movedText } from './moved.ts';
import type { MovedFigure } from './moved.ts';
import { after, firstOf } from './words.ts';

/** The main numbers with one assumption at another value, or why there are none. */
export type Trial = {
  /** Null = the assumption turned off, true = one that is off turned on. */
  readonly at: PobValue | null;
} & (
  | {
      readonly kind: 'measured';
      readonly moved: readonly MovedFigure[];
      /** Every main number by its output name. */
      readonly numbers: Readonly<Record<string, AnswerValue>>;
    }
  | { readonly kind: 'not measured'; readonly reason: string }
);

export type CheckedAssumption = {
  /** What `only` takes: the name of the option, or the slot of a flask or charm. */
  readonly name: string;
  readonly assumption: Assumption;
  readonly trials: readonly Trial[];
};

/** Where an assumption is told: a flask that is on is its own source, which says nothing about how long it is up. */
export const toldAs = ({ subject, state }: Assumption): AssumptionState =>
  subject.kind === 'flask' && state === 'source' ? 'play' : state;

const subjectName = (subject: AssumptionSubject): string =>
  subject.kind === 'flask' ? subject.slot : subject.option;

export const nameOf = ({ subject }: Assumption): string => subjectName(subject);

/** What weakens the numbers most stands first. */
export const STATES: readonly AssumptionState[] = [
  'no-source',
  'switched-off',
  'not-checked',
  'play',
  'source',
  'under-credited',
] as const;

const TITLES = {
  'no-source':
    'On, and no source found on the character: the numbers count something the character may not have',
  'switched-off': 'On, while the only source on the character is switched off or not in use',
  'not-checked':
    'On, source not checked: this says nothing about whether there is one. Ask the player whether the character does this; if it does not, the numbers without it are the true ones',
  play: 'Only play decides it (which enemy, how many stacks, how long): each figure is a forecast, not a result',
  source: 'On, with a source on the character',
  'under-credited': 'Off, though the character has a source: the numbers may be too low',
} as const satisfies Readonly<Record<AssumptionState, string>>;

const OFF_WORDS = {
  'switched-off': 'it is switched off',
  disabled: 'the gem or its group is switched off',
  'over-limit': 'more of these are worn than count',
  'other-weapon-set': 'it is in the weapon set the main skill does not use',
  'no-slot': 'its socket or slot is not there',
  'nothing-to-support': 'it supports no skill',
} as const satisfies Readonly<Record<SourceOff, string>>;

// An item that another one forbids has that one's name, a gem that is switched off has no cause.
const offText = (off: SourceOff, cause: string | null): string => {
  if (cause === null) {
    return OFF_WORDS[off];
  }
  return off === 'disabled' ? `its slot is forbidden by ${cause}` : `${OFF_WORDS[off]}: ${cause}`;
};

const SOURCES_SHOWN = 4;
const FIGURES_SHOWN = 6;

const quoted = (text: string): string => `"${plainText(text)}"`;

const sourceText = ({ name, where, line, off, offCause, certainty }: FoundSource): string =>
  [
    `${plainText(name)} (${plainText(where)})${after(': ', line === null ? '' : quoted(line))}`,
    ...(off === null ? [] : [offText(off, offCause)]),
    ...(certainty === 'maybe' ? ['it may give it, not proven'] : []),
  ].join(', ');

const sourcesText = (sources: readonly FoundSource[]): readonly string[] =>
  sources.length === 0 ? [] : [`found: ${firstOf(sources.map(sourceText), SOURCES_SHOWN, '; ')}`];

const valueWords = (value: PobValue): string =>
  typeof value === 'number' ? numberText(value) : valueText(valueOf(value));

const atText = (at: Trial['at'], value: PobValue | null): string => {
  if (at === null) {
    return 'without it';
  }
  if (at === true && value === null) {
    return 'with it';
  }
  return `at ${valueWords(at)}${at === value ? ', as it stands now' : ''}`;
};

const trialText = (trial: Trial, value: PobValue | null, figures: number): readonly string[] => {
  const at = atText(trial.at, value);
  if (trial.kind === 'not measured') {
    return [`  - ${at}: not measured: ${trial.reason}`];
  }
  if (trial.moved.length === 0) {
    return [`  - ${at}: none of the main numbers moves`];
  }
  const left = trial.moved.length - figures;
  return [
    `  - ${at}:`,
    ...trial.moved.slice(0, figures).map((figure) => `    - ${movedText(figure)}`),
    ...(left > 0
      ? [`    - and ${String(left)} more main numbers move, \`only\` with this name shows all`]
      : []),
  ];
};

// The label first, as PoB's window shows it, then the name `only` and `change` take.
const subjectText = (name: string, { label, value }: Assumption): string => {
  const said = plainText(label).replace(/:$/u, '');
  const held = value === null || value === true ? '' : valueWords(value);
  const between = said.endsWith('?') ? ' ' : ': ';
  return said === '' || said === name
    ? `${name}${after(' = ', held)}`
    : `${said}${after(between, held)} [${name}]`;
};

const assumptionText = (
  { name, assumption, trials }: CheckedAssumption,
  figures: number,
): string => {
  const { setBy, sources, forbiddenBy } = assumption;
  const head = [
    subjectText(name, assumption),
    ...(setBy === 'pob' ? ['assumed by Path of Building, nobody set it'] : []),
    ...(forbiddenBy === null ? [] : [`taken away by ${sourceText(forbiddenBy)}`]),
    ...(assumption.subject.kind === 'flask' ? [] : sourcesText(sources)),
  ].join('; ');
  return [
    `- ${head}`,
    ...trials.flatMap((trial) => trialText(trial, assumption.value, figures)),
  ].join('\n');
};

// Worth nothing alone: many options are, and a row each would bury the ones that carry the numbers.
const isIdle = ({ trials }: CheckedAssumption): boolean =>
  trials.length > 0 &&
  trials.every((trial) => trial.kind === 'measured' && trial.moved.length === 0);

const idleText = (state: AssumptionState): string => {
  if (state === 'play') {
    return 'whichever way each of them stands, none of the main numbers moves';
  }
  return `each alone turned ${state === 'under-credited' ? 'on' : 'off'} moves none of the main numbers`;
};

const sectionRows = (
  these: readonly CheckedAssumption[],
  state: AssumptionState,
): readonly string[] => {
  const told = these.filter((each) => !isIdle(each));
  const idle = these.filter(isIdle).map(({ name, assumption }) => subjectText(name, assumption));
  return [
    ...told.map((each) => assumptionText(each, FIGURES_SHOWN)),
    ...(idle.length === 0 ? [] : [`- ${idleText(state)}: ${idle.join('; ')}`]),
  ];
};

/** The assumptions by their state. `all` = a row each with every figure that moved, else the first few and the idle ones by name. */
export const assumptionRows = (
  checked: readonly CheckedAssumption[],
  show: 'all' | 'first',
): readonly string[] =>
  STATES.flatMap((state) => {
    const these = checked.filter(({ assumption }) => toldAs(assumption) === state);
    if (these.length === 0) {
      return [];
    }
    if (show === 'all') {
      return ['', `${TITLES[state]}:`, ...these.map((each) => assumptionText(each, Infinity))];
    }
    return ['', `${TITLES[state]}:`, ...sectionRows(these, state)];
  });

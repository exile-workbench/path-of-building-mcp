// What PoB answered for one name, in words a reader cannot mistake, and such a value with its label.
import type { Outputs, PobValue } from '../engine/protocol.ts';

/** The five. The words are the same in the text and in the data, so JSON never meets an Infinity or a null. */
export type AnswerValue =
  | { readonly kind: 'computed'; readonly value: PobValue }
  | { readonly kind: 'infinite' }
  | { readonly kind: 'minus infinite' }
  | { readonly kind: 'not computed here' }
  | { readonly kind: 'not measured'; readonly reason: string };

type AnswerUnit = '' | '%';

/** One line of an answer. */
export type AnswerRow = {
  /** PoB's output name, what `stats` takes. */
  readonly name: string;
  readonly label: string;
  readonly value: AnswerValue;
  readonly unit: AnswerUnit;
  /** What has to be read with the number, each a short phrase. */
  readonly notes: readonly string[];
};

/** A name PoB does not hold and a not-a-number are the same to a reader: there is no figure here. */
export const valueOf = (raw: PobValue | undefined): AnswerValue => {
  if (raw === undefined || Number.isNaN(raw)) {
    return { kind: 'not computed here' };
  }
  if (raw === Infinity) {
    return { kind: 'infinite' };
  }
  return raw === -Infinity ? { kind: 'minus infinite' } : { kind: 'computed', value: raw };
};

/** The figure behind a name, null when PoB holds no number there. An infinite one stays infinite. */
export const numberOf = (outputs: Outputs, name: string): number | null => {
  const raw = outputs.get(name);
  return typeof raw === 'number' && !Number.isNaN(raw) ? raw : null;
};

const ONE_USE = 'CombinedDPS';

/** The engine's own output beside PoB's: both weapons hit in each use of a skill shown as an average. PoB's `CombinedDPS` is the mean of the two then. */
export const bothWeaponsName = (name: string): string =>
  `${name.slice(0, name.lastIndexOf('.') + 1)}HitsWithBothWeapons`;

export const isMeanOfBoth = (outputs: Outputs, name: string): boolean =>
  outputs.get(bothWeaponsName(name)) === true;

/** The figure an answer shows for an output: PoB's own, and the damage of one use with both weapons where both hit. */
export const figureValue = (outputs: Outputs, name: string): AnswerValue => {
  const value = numberOf(outputs, name);
  return value !== null && name.endsWith(ONE_USE) && isMeanOfBoth(outputs, name)
    ? valueOf(value * 2)
    : valueOf(outputs.get(name));
};

const WHOLE_FROM = 1000;
const SMALL_BELOW = 0.01;

const roundingOf = (size: number): Intl.NumberFormatOptions => {
  if (size >= WHOLE_FROM) {
    return { maximumFractionDigits: 0 };
  }
  // Two decimals would print a small figure as 0, which reads as "measured, nothing".
  return size < SMALL_BELOW ? { maximumSignificantDigits: 2 } : { maximumFractionDigits: 2 };
};

/** Rounded for reading only. A figure that is not 0 never reads 0. */
export const numberText = (value: number): string =>
  value === 0 ? '0' : new Intl.NumberFormat('en-US', roundingOf(Math.abs(value))).format(value);

/** PoB's text on one line without its colour codes: `^xDD0022144` is the figure 144 in red. */
export const plainText = (text: string): string =>
  text
    .replaceAll(/\^(?:x[0-9A-Fa-f]{6}|\d)/gu, '')
    .replaceAll(/\s+/gu, ' ')
    .trim();

const computedText = (value: PobValue): string => {
  if (typeof value === 'number') {
    return numberText(value);
  }
  if (typeof value === 'boolean') {
    return value ? 'yes' : 'no';
  }
  const plain = plainText(value);
  return plain === '' ? 'an empty text' : plain;
};

export const valueText = (value: AnswerValue): string => {
  switch (value.kind) {
    case 'computed':
      return computedText(value.value);
    case 'not measured':
      return `not measured: ${value.reason}`;
    case 'infinite':
    case 'minus infinite':
    case 'not computed here':
      return value.kind;
  }
};

export const rowText = ({ label, value, unit, notes }: AnswerRow): string => {
  const amount = value.kind === 'computed' ? `${valueText(value)}${unit}` : valueText(value);
  return `${label}: ${[amount, ...notes].join(', ')}`;
};

/** An output that holds a chance against one kind of hit. */
export type HitKind = { readonly name: string; readonly words: string };

/** One output of a headline table. */
export type HeadlineCell = {
  readonly name: string;
  readonly label: string;
  readonly unit: AnswerUnit;
  /** The output that holds what stands over the cap. */
  readonly overCap?: string;
  /** The same chance by kind of hit, told when they differ. The first one is the cell's own value then. */
  readonly kinds?: readonly HitKind[];
};

/** A cost of the main skill: `name` counts only while `flag` is true. */
export type HeadlineCost = HeadlineCell & {
  readonly flag: string;
  /** The output that says what is left to pay it (pays), or what comes back per second. */
  readonly against?: { readonly name: string; readonly words: string; readonly pays: boolean };
};

/** What the headline of one game shows beside the parts both games have. */
export type HeadlineTable = {
  /** Over `layers` and `always`. */
  readonly title: string;
  /** Avoidance and mitigation: those at 0 go to one line. */
  readonly layers: readonly HeadlineCell[];
  /** Shown also at 0. */
  readonly always: readonly HeadlineCell[];
  /** The hits this game lets a character evade. */
  readonly evaded: readonly HitKind[];
  readonly ward: { readonly label: string; readonly notes: readonly string[] };
  /** The costs only this game has. */
  readonly costs: readonly HeadlineCost[];
};

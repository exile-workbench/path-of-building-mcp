// What a set may not take away from the build: everything a row calls broken, the resistances that are at their cap now, and the floors of the caller. The margins say how far each of the countable ones is from breaking.
import { numberOf, numberText } from '../../answers/value.ts';
import { HIS_OUTPUT } from '../../answers/squire.ts';
import { isChaosInoculated } from '../../compare/breaks.ts';
import type { Measurement, Outputs } from '../../engine/protocol.ts';
import type { Loss, MeasuredRow, Row } from '../../measure/row.ts';
import { outputsAfter } from '../plan/slot-plan.ts';
import type { Broken } from './sets.ts';

/** A floor of the caller, by PoB's name of the output. */
export type Hold = { readonly stat: string; readonly least: number };

export const ELEMENTS = ['Fire', 'Cold', 'Lightning', 'Chaos'] as const;
const ATTRIBUTES = ['Str', 'Dex', 'Int'] as const;
const NOISE = 1e-9;
/** An endless margin is only a big one: the search adds margins up. */
const ENDLESS = 1e9;

type Margin = (outputs: Outputs) => number;

type RulesAsk = {
  readonly base: Measurement;
  readonly hold: readonly Hold[];
  /** What cannot be worn yet is let in. */
  readonly later: boolean;
};

/** What of a row the margins are read from. */
export type Judged = Pick<Row, 'moved' | 'losses' | 'wearable'>;

export type SetRules = {
  /**
   * How far a state is from breaking each countable rule, below 0 = broken. The last one is for what a row calls broken, an immunity
   * for example: it has no size, so it is less by one for each.
   */
  readonly marginsOf: (row: Judged) => readonly number[];
  readonly brokenBy: (row: Row) => readonly Broken[];
  /** The resistances that are at their cap now, so that they are held. */
  readonly capped: readonly string[];
};

const missing = (outputs: Outputs, type: string): number =>
  numberOf(outputs, `Missing${type}Resist`) ?? 0;

/** Those at their cap. Chaos resistance does nothing for a character that is immune to chaos. */
const cappedIn = (outputs: Outputs): readonly string[] =>
  ELEMENTS.filter(
    (type) =>
      numberOf(outputs, `${type}Resist`) !== null &&
      missing(outputs, type) <= 0 &&
      !(type === 'Chaos' && isChaosInoculated(outputs)),
  );

/**
 * What a monster's resistance is held to with nothing on it, the Squire's too (`vendor/pob2/src/Data/Misc.lua:392`). PoB is not
 * asked for his own cap, so what stands over this one is not held.
 */
const HIS_CAP = 75;

/** His resistances that are at their cap now. */
export const squireHolds = ({ outputs }: Measurement): readonly Hold[] =>
  ELEMENTS.map((type) => `${HIS_OUTPUT}${type}Resist`)
    .filter((stat) => (numberOf(outputs, stat) ?? 0) >= HIS_CAP)
    .map((stat) => ({ stat, least: HIS_CAP }));

/** Of a figure of the default score: less than this share of it is a loss, more is rounding. */
export const KEPT_SHARE = 0.99;

const POOLS = ['TotalEHP', `${HIS_OUTPUT}TotalEHP`] as const;

/**
 * The figures the default score adds up and both hit pools, held at what the build has now: which pool the score counts goes by the
 * slots, and a set for one of the two can still cost the other. A floor of the caller stands in place of the one for its stat.
 */
export const scoreFloors = (
  { columns }: Pick<MeasuredRow, 'columns'>,
  { outputs, hold }: { readonly outputs: Outputs; readonly hold: readonly Hold[] },
): readonly Hold[] => {
  const counted = columns.filter(({ weight }) => weight > 0).map(({ stat }) => stat);
  return [...new Set([...counted, ...POOLS])].flatMap((stat) => {
    const now = numberOf(outputs, stat) ?? 0;
    return now > 0 && !hold.some((each) => each.stat === stat)
      ? [{ stat, least: KEPT_SHARE * now }]
      : [];
  });
};

const SPEED = 'EffectiveMovementSpeedMod';

/** The movement speed, which no score counts: a slower character is no gain. */
export const speedFloor = (outputs: Outputs, hold: readonly Hold[]): readonly Hold[] => {
  const least = numberOf(outputs, SPEED);
  return least === null || hold.some(({ stat }) => stat === SPEED) ? [] : [{ stat: SPEED, least }];
};

const lessBy = (outputs: Outputs, name: string, need: string): number =>
  (numberOf(outputs, name) ?? 0) - (numberOf(outputs, need) ?? 0);

const holdMargin = ({ stat, least }: Hold, outputs: Outputs): number => {
  const is = numberOf(outputs, stat) ?? -Infinity;
  // An endless one that stayed so: Infinity less Infinity is no number.
  return is === least ? 0 : is - least;
};

const marginsIn = (
  now: Outputs,
  capped: readonly string[],
  { hold, later }: Pick<RulesAsk, 'hold' | 'later'>,
): readonly Margin[] => {
  const has = (name: string): boolean => numberOf(now, name) !== null;
  return [
    // The total stands past the cap: the capped number hides what can be lost.
    ...capped
      .filter((type) => has(`${type}ResistTotal`))
      .map((type): Margin => {
        const cap = numberOf(now, `${type}Resist`) ?? 0;
        return (outputs) => (numberOf(outputs, `${type}ResistTotal`) ?? 0) - cap;
      }),
    ...['SpiritUnreserved'].filter(has).map(
      (name): Margin =>
        (outputs) =>
          numberOf(outputs, name) ?? 0,
    ),
    ...(later ? [] : ATTRIBUTES)
      .filter((name) => has(name) && has(`Req${name}`))
      .map(
        (name): Margin =>
          (outputs) =>
            lessBy(outputs, name, `Req${name}`),
      ),
    ...hold.map(
      (each): Margin =>
        (outputs) =>
          holdMargin(each, outputs),
    ),
  ];
};

/** What a broken thing is known by: what it costs or asks for now is another number in every set. */
const keyOf = (what: string): string =>
  what.replaceAll(/, which (?:costs|asks for) [\d.,]*\d/gu, '');

/** A row calls any fall of a resistance under its cap broken: here only one that is at its cap now is held, by its own rule. */
const lossesHeld = (
  { losses, wearable }: Judged,
  { later }: Pick<RulesAsk, 'later'>,
): readonly Broken[] => {
  const isHeld = ({ breaks, kind }: Loss): boolean =>
    breaks && kind !== 'cap' && !(later && kind === 'requirement');
  const held = losses.filter(isHeld);
  const isTold = held.some(({ kind }) => kind === 'requirement');
  return [
    ...held.map(({ what }) => ({ what: keyOf(what), text: what })),
    ...(wearable?.ok === false && !isTold && !later
      ? [{ what: 'an item cannot be worn', text: 'an item of it cannot be worn now' }]
      : []),
  ];
};

const holdText = ({ stat, least }: Hold, outputs: Outputs): string => {
  const is = numberOf(outputs, stat);
  return `${stat} is ${is === null ? 'not computed' : numberText(is)}, it has to be at least ${numberText(least)}`;
};

/** The floors of the caller that a row falls under. */
export const floorsBroken = (hold: readonly Hold[], outputs: Outputs): readonly Broken[] =>
  hold
    .filter((each) => holdMargin(each, outputs) < -NOISE * Math.min(ENDLESS, Math.abs(each.least)))
    .map((each) => ({
      what: `${each.stat} under ${numberText(each.least)}`,
      text: holdText(each, outputs),
    }));

export const setRules = ({ base, hold, later }: RulesAsk): SetRules => {
  const capped = cappedIn(base.outputs);
  const margins = marginsIn(base.outputs, capped, { hold, later });
  // A set can raise the cap: a resistance that did not fall is not lost.
  const isLost = (type: string, outputs: Outputs): boolean =>
    missing(outputs, type) > 0 &&
    (numberOf(outputs, `${type}Resist`) ?? 0) < (numberOf(base.outputs, `${type}Resist`) ?? 0);
  return {
    capped,
    marginsOf: (row) => {
      const outputs = outputsAfter(base, row);
      return [
        ...margins.map((margin) => Math.max(-ENDLESS, Math.min(ENDLESS, margin(outputs)))),
        0 - lossesHeld(row, { later }).length,
      ];
    },
    brokenBy: (row) => {
      const outputs = outputsAfter(base, row);
      return [
        ...lossesHeld(row, { later }),
        ...capped
          .filter((type) => isLost(type, outputs))
          .map((type) => ({
            what: `${type} resistance under its cap`,
            text: `${type} resistance ${numberText(missing(outputs, type))}% under its cap`,
          })),
        ...floorsBroken(hold, outputs),
      ];
    },
  };
};

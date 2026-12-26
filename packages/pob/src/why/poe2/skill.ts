// What the PoE2 formulas of the main skill share: the pass PoB counts a skill in, its lines and its numbers.
import type { GroupAsk, ModifierType, ValueAsk } from '../../engine/explain-request.ts';
import {
  linesOf,
  number,
  output,
  step,
  value,
  valueOf,
  type Case,
  type From,
  type Lines,
  type Part,
  type StepOf,
} from './parts-of-formula.ts';

/** `passList` of `calcs.offence` (vendor/pob2/src/Modules/CalcOffence.lua): a spell is counted once in the plain outputs, an attack once a hand in the hand's own. */
export type Pass = 'skill' | Hand;
type Hand = 'main-hand' | 'off-hand';
/** One pass, or an attack with two weapons: a pass a hand, put together after it (`combineStat`). */
export type Hands = Pass | 'both';

export const HANDS = ['skill', 'main-hand', 'off-hand', 'both'] as const;

const OF_HAND = {
  'main-hand': { outputs: 'MainHand', weapon: 'weapon-1', word: 'main hand' },
  'off-hand': { outputs: 'OffHand', weapon: 'weapon-2', word: 'off hand' },
} as const satisfies Readonly<Record<Hand, object>>;

/** Where PoB holds what the skill or the weapon of this pass has by itself. */
export const sourceOf = (pass: Pass): 'skill-data' | 'weapon-1' | 'weapon-2' =>
  pass === 'skill' ? 'skill-data' : OF_HAND[pass].weapon;

/** Lua's yes and no. */
type Switch = 'on' | 'off';

export const flag = (name: string, is: Switch): Case => ({
  value: valueOf('skill-flags', name),
  holds: is === 'on',
});
export const data = (name: string, is: Switch): Case => ({
  value: valueOf('skill-data', name),
  holds: is === 'on',
});

const CASES = {
  skill: ['off', 'off', 'off'],
  'main-hand': ['on', 'on', 'off'],
  'off-hand': ['on', 'off', 'on'],
  both: ['on', 'on', 'on'],
} as const satisfies Readonly<Record<Hands, readonly Switch[]>>;

export const passCase = (hands: Hands): readonly Case[] => {
  const [attack, main, off] = CASES[hands];
  return [
    flag('attack', attack),
    ...(hands === 'skill' ? [] : [flag('weapon1Attack', main), flag('weapon2Attack', off)]),
    // No skill of PoB's data hits with both weapons at once, so nothing proves how PoB puts those together.
    ...(hands === 'both' ? [data('combinesHitsWhenDualWielding', 'off')] : []),
  ];
};

type Hit = Extract<GroupAsk['under'], { readonly hit: unknown }>['hit'];

const under = (store: 'skill' | 'enemy', set: Pass, hit: Hit): From => ({
  store,
  under: { set, hit },
});

type Said = readonly [label: string, ...names: string[]];

/** The lines of the main skill in a pass. */
export const passLines =
  (pass: Pass, hit: Hit = 'any') =>
  (type: ModifierType, ...[label, ...names]: Said): Lines =>
    linesOf(under('skill', pass, hit), type, { label, names });

/** The lines of the enemy that count for a pass. */
export const enemyLines =
  (pass: Pass, hit: Hit = 'any') =>
  (type: ModifierType, ...[label, ...names]: Said): Lines =>
    linesOf(under('enemy', pass, hit), type, { label, names });

const ofHand = (hand: Hand, name: string): ValueAsk =>
  valueOf('outputs', OF_HAND[hand].outputs, name);

/** PoB's number of one pass, taken as it is. */
export const passNumber = (
  pass: Pass,
  name: string,
  label: string,
): ((options?: Parameters<typeof value>[2]) => Part) =>
  pass === 'skill'
    ? (options) => output(name, label, options)
    : (options) => value(ofHand(pass, name), label, options);

/** Where PoB holds the number of a step: an attack has some of its numbers in the hand alone. */
export const shownIn = (pass: Pass, name: string): Pick<StepOf, 'output' | 'held'> =>
  pass === 'skill' ? { output: name } : { held: ofHand(pass, name) };

/** A rule PoB branches on, and whether this case is the one with it. */
export const rule = (
  [label, ...names]: Said,
  { holds, pass = 'skill' }: { readonly holds: boolean; readonly pass?: Pass },
): Case => ({ lines: passLines(pass)('FLAG', label, ...names), holds });

/** The steps of one hand beside those of the other: their ids and words name the hand, their numbers are the hand's. */
const inHand = (hand: Hand, steps: readonly StepOf[]): readonly StepOf[] => {
  const { word } = OF_HAND[hand];
  const named = (part: Part): Part =>
    part.term.from === 'step'
      ? { ...part, term: { ...part.term, step: `${word} ${part.term.step}` } }
      : part;
  return steps.map(({ id, label, output: shown, terms, cap, least, ...rest }) => ({
    ...rest,
    ...{ id: `${word} ${id}`, label: `${label}, ${word}`, terms: terms.map(named) },
    ...(shown === undefined ? {} : { held: ofHand(hand, shown) }),
    ...(cap === undefined ? {} : { cap: named(cap) }),
    ...(least === undefined ? {} : { least: named(least) }),
  }));
};

/** The ids of one step in both hands. */
export const inBoth = (id: string): readonly [string, string] => [
  `${OF_HAND['main-hand'].word} ${id}`,
  `${OF_HAND['off-hand'].word} ${id}`,
];

export const ofBoth = (steps: (hand: Pass) => readonly StepOf[]): readonly StepOf[] =>
  (['main-hand', 'off-hand'] as const).flatMap((hand) => inHand(hand, steps(hand)));

/** `combineStat` of `calcs.offence`, its modes "DPS" and "AVERAGE" for two weapons that take turns: half of both. */
export const combined = ({
  id,
  output: shown,
  label,
}: Required<Pick<StepOf, 'id' | 'output' | 'label'>>): readonly StepOf[] => [
  {
    ...{ id, output: shown, label: `${label}, both hands`, joined: 'product' },
    terms: [step(`${id} of both`), number('half', 0.5)],
  },
  {
    ...{ id: `${id} of both`, label: `${label}, one hand and the other`, joined: 'sum' },
    terms: inBoth(id).map((each) => step(each)),
  },
];

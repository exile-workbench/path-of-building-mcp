// The hits of a skill as PoB counts them in PoE1: a spell once, an attack once a hand (`passList`, `vendor/pob1/src/Modules/CalcOffence.lua`).
import type { ConditionSet, ValueAsk } from '../../engine/explain-request.ts';
import { held, output, outputOf } from './terms.ts';
import type { Actor, Case, DraftStep, Part, Scope } from './terms.ts';

type Hit = Extract<ConditionSet, { readonly hit: unknown }>['hit'];

/** One pass of PoB over the hits of a skill. */
export type Pass = {
  readonly id: string;
  readonly actor: Actor;
  readonly set: 'skill' | 'main-hand' | 'off-hand';
  /** The only pass of the skill: its numbers are the skill's. */
  readonly isAlone: boolean;
};

const HANDS = {
  'main-hand': { table: 'MainHand', weapon: 'weapon-1', conversion: 'conversion-main-hand' },
  'off-hand': { table: 'OffHand', weapon: 'weapon-2', conversion: 'conversion-off-hand' },
} as const;

/** The modifiers of the skill in this pass. PoB reads all but the hits themselves with the hit as no critical one. */
export const ofPass = ({ actor, set }: Pass, hit: Hit = 'not-critical'): Scope => ({
  store: actor === 'minion' ? 'minion-skill' : 'skill',
  under: { set, hit },
});

/** The modifiers of the skill in no hand (`skillCfg`). */
export const ofSkill = (actor: Actor): Scope => ({
  store: actor === 'minion' ? 'minion-skill' : 'skill',
  under: { set: 'skill', hit: 'not-critical' },
});

/** The enemy's modifiers: with no skill handed over, or under the conditions of this pass. */
export const ofEnemy = (pass: Pass, under: ConditionSet = { set: 'none' }): Scope => ({
  store: pass.actor === 'minion' ? 'minion-enemy' : 'enemy',
  under,
});

export const enemyInPass = (pass: Pass, hit: Hit = 'not-critical'): Scope =>
  ofEnemy(pass, { set: pass.set, hit });

/** Where PoB holds a number of the pass. */
const askOf = ({ actor, set }: Pass, name: string): Omit<ValueAsk, 'id'> => ({
  ...{ actor, of: 'outputs' },
  path: set === 'skill' ? [name] : [HANDS[set].table, name],
});

/** A number of the pass, taken as it is. */
export const numberOf = (
  pass: Pass,
  label: string,
  { name, use = 'amount' }: { readonly name: string; readonly use?: 'amount' | 'share' | 'rest' },
): Part =>
  pass.isAlone && pass.set === 'skill'
    ? output(label, outputOf(pass.actor, name), { use })
    : held(label, askOf(pass, name), { use });

/** PoB's breakdown of the pass. */
export const textOf = ({ actor, set }: Pass, name: string): string =>
  outputOf(actor, set === 'skill' ? name : `${HANDS[set].table}.${name}`);

/** What the skill or the weapon has itself (`source`). */
export const ofSource = (
  { actor, set }: Pass,
  label: string,
  { name, absent = 0 }: { readonly name: string; readonly absent?: number },
): Part =>
  held(
    label,
    { actor, of: set === 'skill' ? 'skill-data' : HANDS[set].weapon, path: [name] },
    { absent },
  );

/** How much of a kind of damage becomes another (`conversionTable`). */
export const conversionOf = ({ actor, set }: Pass, label: string, path: readonly string[]): Part =>
  held(
    label,
    { actor, of: set === 'skill' ? 'conversion' : HANDS[set].conversion, path },
    { absent: path.at(-1) === 'mult' ? 1 : 0 },
  );

/** What PoB's code branches on. */
const branchOn =
  (of: 'skill-flags' | 'skill-data' | 'outputs') =>
  (actor: Actor, name: string): Part =>
    held(name, { actor, of, path: [name] });
export const flagOf = (actor: Actor, name: string): Part => branchOn('skill-flags')(actor, name);
export const dataOf = (actor: Actor, name: string): Part => branchOn('skill-data')(actor, name);
export const heldOutput = (actor: Actor, name: string): Part => branchOn('outputs')(actor, name);

export const on = (branch: Part): Case => ({ held: branch, holds: true });
export const off = (branch: Part): Case => ({ held: branch, holds: false });

/** The passes of a skill and the case PoB takes them in. */
export type Way = {
  readonly actor: Actor;
  readonly passes: readonly Pass[];
  readonly cases: readonly Case[];
};

/** An attack with both hands, with one of them, and all the rest. */
export const waysOf = (actor: Actor): readonly Way[] => {
  const pass = (set: Pass['set'], of: 'alone' | 'one of two'): Pass => ({
    ...{ id: `${actor} ${set}`, actor, set, isAlone: of === 'alone' },
  });
  return [
    {
      ...{ actor, passes: [pass('main-hand', 'one of two'), pass('off-hand', 'one of two')] },
      cases: [on(flagOf(actor, 'bothWeaponAttack'))],
    },
    {
      ...{ actor, passes: [pass('main-hand', 'alone')] },
      cases: [off(flagOf(actor, 'bothWeaponAttack')), on(flagOf(actor, 'weapon1Attack'))],
    },
    {
      ...{ actor, passes: [pass('off-hand', 'alone')] },
      cases: [
        off(flagOf(actor, 'bothWeaponAttack')),
        off(flagOf(actor, 'weapon1Attack')),
        on(flagOf(actor, 'weapon2Attack')),
      ],
    },
    { ...{ actor, passes: [pass('skill', 'alone')] }, cases: [off(flagOf(actor, 'attack'))] },
  ];
};

/** The id of a step of the pass. */
export const idOf = ({ id }: Pass, what: string): string => `${id} ${what}`;

/** The steps of the pass, each with the name of its hand where the skill hits with both: a label stands for one step. */
export const ofHand = (pass: Pass, steps: readonly DraftStep[]): readonly DraftStep[] =>
  pass.isAlone
    ? steps
    : steps.map((each) =>
        each.id.startsWith(`${pass.id} `)
          ? { ...each, label: `${each.label}, ${pass.set === 'main-hand' ? 'main' : 'off'} hand` }
          : each,
      );

/** The plain output with a number of the pass, null where each hand has one of its own. */
export const shownBy = ({ actor, isAlone }: Pass, name: string): string | null =>
  isAlone ? outputOf(actor, name) : null;

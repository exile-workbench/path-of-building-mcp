// What one figure of PoB hides: a chance that differs by kind of hit, a pool of the max hits larger than the whole one (S40 R16, S43 R46).
import type { Outputs } from '../engine/protocol.ts';
import { numberOf, numberText } from './value.ts';
import type { HitKind } from './value.ts';

/** PoB's damage types: the start of an output's name, and the word for a reader. */
export const DAMAGE_TYPES = [
  { name: 'Physical', word: 'physical' },
  { name: 'Fire', word: 'fire' },
  { name: 'Cold', word: 'cold' },
  { name: 'Lightning', word: 'lightning' },
  { name: 'Chaos', word: 'chaos' },
] as const;

export type DamageType = (typeof DAMAGE_TYPES)[number];

/** The attacks both games let a character evade. */
export const EVADED_ATTACKS: readonly HitKind[] = [
  { name: 'MeleeEvadeChance', words: 'melee attacks' },
  { name: 'ProjectileEvadeChance', words: 'projectile attacks' },
] as const;

/**
 * The chance by kind of hit, empty when all are equal. With kinds apart PoB's common chance to evade is one
 * without its limits (`vendor/pob1/src/Modules/CalcDefence.lua:1121-1130`), so the first kind stands in its place.
 */
export const kindsApart = (
  outputs: Outputs,
  kinds: readonly HitKind[] = [],
): readonly { readonly name: string; readonly text: string }[] => {
  const apart = new Set(kinds.map(({ name }) => numberOf(outputs, name))).size > 1;
  return apart
    ? kinds.map(({ name, words }) => {
        const chance = numberOf(outputs, name);
        const text = chance === null ? 'not computed here' : `${numberText(chance)}%`;
        return { name, text: `${text} against ${words}` };
      })
    : [];
};

/** One line on what the finite max hits count, the types with the same part together. Nothing when no type has a part. */
export const countedNotes = (
  outputs: Outputs,
  words: string,
  partOf: (outputs: Outputs, type: DamageType) => string | null,
): readonly string[] => {
  const parts = DAMAGE_TYPES.filter(
    ({ name }) => outputs.get(`${name}MaximumHitTaken`) !== Infinity,
  ).map((type) => ({ word: type.word, part: partOf(outputs, type) }));
  const different = [...new Set(parts.flatMap(({ part }) => (part === null ? [] : [part])))];
  const told = different.map((part) => {
    const same = parts.filter((each) => each.part === part).map(({ word }) => word);
    return `${same.join(' and ')} ${part}`;
  });
  return told.length === 0 ? [] : [`${words}: ${told.join(', ')}`];
};

// The pool of a max hit can hold more than the whole pool (`vendor/pob1/src/Modules/CalcDefence.lua:3194-3236`,
// `vendor/pob2/src/Modules/CalcDefence.lua:3610-3667`).
const poolPart = (outputs: Outputs, { name }: DamageType): string | null => {
  const whole = numberOf(outputs, `${name}TotalPool`) ?? 0;
  const counted = numberOf(outputs, `${name}TotalHitPool`) ?? 0;
  return counted - whole < 1 ? null : `${numberText(counted)} against ${numberText(whole)}`;
};

export const extraPoolNotes = (outputs: Outputs): readonly string[] =>
  countedNotes(
    outputs,
    'Counted in them beyond the whole pool (ward, an aegis, a guard skill, an ally or life loss held back)',
    poolPart,
  );

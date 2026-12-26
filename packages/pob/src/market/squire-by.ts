// What a search is weighed by when the caller named nothing and the Squire is what the build lives by.
import type { Refusal } from '../answers/answer.ts';
import { damageRows, isMainSquire, squireDamageRows } from '../answers/damage.ts';
import { HIS_OUTPUT, isHisSlot } from '../answers/squire.ts';
import type { AnswerRow } from '../answers/value.ts';
import type { Measurement } from '../engine/protocol.ts';
import { HIS_AND_OWN_BY, HIS_BY, MOST_POOL_GAIN, type By } from '../measure/score.ts';
import type { SquireReason } from './upgrade-types.ts';

/** His damage and the character's own pool: what the character wears keeps the character alive. */
const FOR_THE_CHARACTER = [
  { stat: `${HIS_OUTPUT}CombinedDPS`, weight: 1 },
  { stat: 'TotalEHP', weight: 0.5, gainAtMost: MOST_POOL_GAIN },
] as const satisfies By;

/** The same with his own pool: something of his is changed too. */
const FOR_BOTH = [
  ...FOR_THE_CHARACTER,
  { stat: `${HIS_OUTPUT}TotalEHP`, weight: 0.5, gainAtMost: MOST_POOL_GAIN },
] as const satisfies By;

const sizeOf = (row: AnswerRow | undefined): number =>
  row?.value.kind === 'computed' && typeof row.value.value === 'number' ? row.value.value : 0;

/** The words behind the name of the skill: a rate and the damage of one use are no numbers to compare. */
const kindOf = (row: AnswerRow | undefined): string => row?.label.split(', ').at(-1) ?? '';

const dealsMore = ({ outputs, facts }: Measurement): boolean => {
  if (facts.squire === undefined) {
    return false;
  }
  const [his] = squireDamageRows(outputs, facts.squire);
  const [main] = damageRows(outputs, facts);
  const isAlike = sizeOf(main) === 0 || kindOf(main) === kindOf(his);
  return sizeOf(his) > 0 && (isMainSquire(facts) || (isAlike && sizeOf(his) > sizeOf(main)));
};

const hasGear = ({ facts: { squire } }: Measurement): boolean =>
  squire !== undefined && squire.attributes !== null;

/** Why a slot of his is not searched in a build that gives him nothing. Null = nothing is in the way. */
export const noGearRefusal = (base: Measurement, slots: readonly string[]): Refusal | null =>
  base.facts.squire === undefined || hasGear(base) || !slots.some(isHisSlot)
    ? null
    : {
        code: 'bad-arguments',
        message:
          'Nothing was searched: the build gives the Squire no gear of his own, so nothing of his can be weighed: put an item on him first.',
      };

/** `slots` = those asked for by name. Null = the ruler of every other command. */
export const squireBy = (
  base: Measurement,
  slots: readonly string[],
): { readonly by: By; readonly reason: SquireReason } | null => {
  if (hasGear(base) && slots.length > 0 && slots.every(isHisSlot)) {
    return { by: HIS_BY, reason: 'his-slot' };
  }
  if (hasGear(base) && slots.some(isHisSlot)) {
    return { by: dealsMore(base) ? FOR_BOTH : HIS_AND_OWN_BY, reason: 'his-and-own' };
  }
  return dealsMore(base) ? { by: FOR_THE_CHARACTER, reason: 'his-damage' } : null;
};

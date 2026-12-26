// Which slots `outfit` searches: those asked for, or the ones of a whole build with what the Squire wears where the build lives by him. And the floors of the caller held against the build.
import type { Refusal } from '../../answers/answer.ts';
import { HIS_SLOT_NAMES, isHisSlot } from '../../answers/squire.ts';
import { numberOf } from '../../answers/value.ts';
import { closest } from '../../config/closest.ts';
import type { EquippedItem, Measurement } from '../../engine/protocol.ts';
import { wornIn } from '../plan/slot-plan.ts';
import { squireBy } from '../squire-by.ts';
import type { Opened } from '../upgrade-run.ts';
import type { SlotOutcome } from '../upgrade-types.ts';
import { chosenSlots, skip, type Place } from '../whole-build.ts';
import type { Hold } from './rules.ts';
import type { OutfitAsk } from './types.ts';

const NAMED = 3;

/** A floor for an output the build has no number for cannot be held. */
export const holdsRefusal = (
  hold: readonly Hold[],
  { outputs }: Pick<Measurement, 'outputs'>,
): Refusal | null => {
  const unknown = hold.find(({ stat }) => numberOf(outputs, stat) === null);
  if (unknown === undefined) {
    return null;
  }
  const names = [...outputs].flatMap(([name, value]) => (typeof value === 'number' ? [name] : []));
  return {
    code: 'bad-arguments',
    message: `"${unknown.stat}" in \`hold\` is no number of this build. Nothing was searched.`,
    hint: `the closest ones: ${closest(unknown.stat, names, NAMED).join(', ')}`,
  };
};

/** The Squire's own slots with something in them, for a build that lives by him. */
const hisWorn = (base: Measurement): readonly EquippedItem[] =>
  squireBy(base, []) === null ? [] : base.facts.items.filter(({ slot }) => isHisSlot(slot));

/** What the score goes by: the slots of a whole build always hold the character's own. */
export const slotsOf =
  ({ slots }: Pick<OutfitAsk, 'slots'>) =>
  (base: Measurement): readonly string[] =>
    slots ?? ['Body Armour', ...hisWorn(base).map(({ slot }) => slot)];

type Places = { readonly places: readonly Place[]; readonly skipped: readonly SlotOutcome[] };

export const placesOf = async (
  opened: Opened,
  { slots }: Pick<OutfitAsk, 'slots'>,
): Promise<Places> => {
  const { base } = opened.plan;
  if (slots !== null) {
    return {
      places: [...new Set(slots)].map((slot) => ({ slot, worn: wornIn(slot, base) })),
      skipped: [],
    };
  }
  const { places, skipped } = await chosenSlots(opened);
  const his = hisWorn(base).map((worn): Place => ({ slot: worn.slot, worn }));
  const isHis = (slot: string): boolean => his.some((place) => place.slot === slot);
  const empty =
    squireBy(base, []) === null ? [] : HIS_SLOT_NAMES.filter((slot) => wornIn(slot, base) === null);
  return {
    places: [...places, ...his],
    skipped: [
      ...skipped.filter(({ slot }) => !isHis(slot)),
      ...empty.map((slot) =>
        skip(slot, 'it is empty: ask for it by its name, a weapon with a `type`'),
      ),
    ],
  };
};

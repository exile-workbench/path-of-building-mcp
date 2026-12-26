// What the numbers of `upgrades` do not say (S42 R24, R30): a worn item PoB does not count whole, and for a whole build what does not function, what was not judged and what was not compared.
import type { Game } from '@exile-workbench/contracts';
import { numberText, plainText, valueText } from '../answers/value.ts';
import { after, firstOf } from '../commands/words.ts';
import { breaksOf, isChaosInoculated, itemTitle } from '../compare/breaks.ts';
import { handledLines, unmodelledEffects } from '../compare/no-model.ts';
import type { EquippedItem, Measurement } from '../engine/protocol.ts';
import type { TryNotes } from '../engine/try-notes.ts';
import type { Upgrades } from './upgrade-types.ts';

const NAMED = 5;

/** The lines PoB counts for nothing, though they do something in the game. */
const uncounted = ({ lines }: EquippedItem, game: Game): readonly string[] => {
  const isOf = (kind: readonly { readonly pattern: RegExp }[], text: string): boolean =>
    kind.some(({ pattern }) => pattern.test(text));
  return lines
    .filter(
      ({ text, understood }) =>
        isOf(unmodelledEffects(game), text) || (!understood && !isOf(handledLines(game), text)),
    )
    .map(({ text }) => plainText(text));
};

export const unprovenLines = ({ slots, build }: Upgrades): readonly string[] =>
  slots.flatMap(({ slot, kind, worn }) => {
    const lines = worn === null || kind === 'skipped' ? [] : uncounted(worn, build.game);
    return worn === null || lines.length === 0
      ? []
      : [
          `Better is not proven for ${slot}: the worn ${itemTitle(worn)} does something Path of Building does not count, so its own worth is not in the numbers: ${firstOf(lines, NAMED, '; ')}`,
        ];
  });

const NO_NOTES: TryNotes = {
  ...{ notRead: [], noModel: [], conditions: [], carried: [], leftBehind: [] },
  ...{ assumed: [], removed: [], path: null, touched: [] },
} as const;

const IDLE_WORDS = {
  disabled: 'it is disabled',
  'over-limit': 'more of its kind are worn than count',
  'no-slot': 'its socket or slot is not there',
} as const;

/** The rules of S41's losses on the build as it stands: held against the same build with no warning, each warning is a break. */
const brokenNow = (game: Game, base: Measurement): readonly string[] => {
  const sound = { ...base, facts: { ...base.facts, warnings: [] } };
  const tried = { base: sound, after: base, notes: NO_NOTES, changes: [] };
  const elements = ['Fire', 'Cold', 'Lightning', 'Chaos'].slice(
    0,
    isChaosInoculated(base.outputs) ? 3 : 4,
  );
  return [
    ...breaksOf(game, tried).flatMap(({ loss: { what, to, breaks } }) =>
      breaks ? [plainText(`${what}${after(', there: ', to === null ? '' : valueText(to))}`)] : [],
    ),
    ...elements.flatMap((element) => {
      const missing = base.outputs.get(`Missing${element}Resist`);
      return typeof missing === 'number' && missing > 0
        ? [`${element} resistance is ${numberText(missing)} under its cap`]
        : [];
    }),
    ...base.facts.items.flatMap((item) => {
      const { use, useCause, slot } = item;
      return use === 'disabled' || use === 'over-limit' || use === 'no-slot'
        ? [
            `${itemTitle(item)} in ${slot} gives nothing: ${IDLE_WORDS[use]}${after(', by ', useCause ?? '')}`,
          ]
        : [];
    }),
  ];
};

/** The three things a whole build is told apart (R30). */
export const buildLines = ({ scope, build, base }: Upgrades): readonly string[] => {
  if (scope !== 'all') {
    return [];
  }
  const broken = brokenNow(build.game, base);
  return [
    `Does not function now: ${broken.length === 0 ? 'nothing that Path of Building checks' : broken.join('; ')}`,
    'Content it is for: not judged',
    'Distance to the reference: not compared here',
  ];
};

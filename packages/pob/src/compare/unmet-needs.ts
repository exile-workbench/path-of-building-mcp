// What the character wears or uses today without the attributes for it. PoB warns of it and counts it all the same, the game disables the item with its runes (https://www.poe2wiki.net/wiki/Equipment).
import type { Game } from '@exile-workbench/contracts';
import { numberOf, numberText } from '../answers/value.ts';
import type { EquippedItem, Measurement } from '../engine/protocol.ts';
import { breakTable } from './answer.ts';
import { itemTitle, namesIn } from './breaks.ts';

type UnmetNeed = {
  readonly name: string;
  readonly what: string;
  readonly need: number;
  readonly have: number;
};

/** PoB names a magic item in full, and a base without the brackets that tell its kinds apart. */
const isNamed = (item: EquippedItem, name: string): boolean =>
  itemTitle(item) === name ||
  (item.name === '' && name.includes(item.base.replace(/ \(.+\)$/u, '')));

const supports = /^your total \S+ support gems\.$/u;

/**
 * PoB warns of the biggest need of an attribute alone. In PoE2 it also gives the need of each slot, with all that lowers or
 * raises it, so the other items that are short stand beside the one it warned of.
 */
export const unmetNeeds = (game: Game, { facts, outputs }: Measurement): readonly UnmetNeed[] =>
  breakTable(game).warnings.flatMap((rule) => {
    const { ends = '' } = rule;
    const [need, have] = [numberOf(outputs, rule.need ?? ''), numberOf(outputs, ends)];
    const names = need === null || have === null ? [] : namesIn(rule, facts);
    if (need === null || have === null || names.length === 0) {
      return [];
    }
    const what = rule.what.replace(/^not enough (.+) for$/u, '$1');
    const others = facts.items.flatMap((item) => {
      const asked = numberOf(outputs, `${ends}RequirementsOn${item.slot}`) ?? 0;
      return item.use === 'on' && asked > have && !names.some((name) => isNamed(item, name))
        ? [{ name: itemTitle(item), what, need: asked, have }]
        : [];
    });
    return [
      ...names.map((name) => ({
        ...{ name: supports.test(name) ? 'the sum of the support gems' : name, what, need, have },
      })),
      ...others,
    ];
  });

/** The first thing a load has to say. */
export const unmetRows = (needs: readonly UnmetNeed[]): readonly string[] =>
  needs.map(
    ({ name, what, need, have }) =>
      `CANNOT BE USED NOW: ${name} asks for ${what} ${numberText(need)}, the character has ${numberText(have)}, ${numberText(need - have)} short. The numbers below count it all the same, the game does not: fix this first`,
  );

// @layer unit. S43 R36, AC26: skill groups are paired by the active skill, the closest supports first, never by place.
import { describe, expect, it } from 'vitest';
import { pairSkills, type PairedGroup } from './pair.ts';

type Named = PairedGroup & { readonly name: string };

const group = (
  name: string,
  effects: readonly string[],
  supports: readonly string[] = [],
): Omit<Named, 'place'> => ({ name, effects, supports });

const placed = (groups: readonly Omit<Named, 'place'>[]): readonly Named[] =>
  groups.map((one, index) => ({ ...one, place: index + 1 }));

const named = (mine: readonly Named[], theirs: readonly Named[]): unknown => {
  const { pairs, onlyMine, onlyTheirs } = pairSkills(mine, theirs);
  return {
    pairs: new Set(pairs.map((pair) => `${pair.mine.name} = ${pair.theirs.name}`)),
    onlyMine: onlyMine.map(({ name }) => name),
    onlyTheirs: onlyTheirs.map(({ name }) => name),
  };
};

describe('groups in another order', () => {
  it('give the same pairs, two with one active skill too', () => {
    const mine = [
      group('arrow for bosses', ['LightningArrow'], ['Martial', 'Pierce', 'Crit']),
      group('arrow for packs', ['LightningArrow'], ['Martial', 'Chain']),
      group('mark', ['SnipersMark']),
      group('herald', ['HeraldOfThunder']),
    ];
    const theirs = [
      group('their arrow with chain', ['LightningArrow'], ['Chain', 'Martial', 'Fork']),
      group('their arrow with crit', ['LightningArrow'], ['Crit', 'Pierce']),
      group('their herald', ['HeraldOfThunder']),
      group('their wall', ['FrostWall']),
    ];
    const pairs = {
      pairs: new Set([
        'arrow for bosses = their arrow with crit',
        'arrow for packs = their arrow with chain',
        'herald = their herald',
      ]),
      onlyMine: ['mark'],
      onlyTheirs: ['their wall'],
    };

    expect(named(placed(mine), placed(theirs))).toStrictEqual(pairs);
    expect(named(placed(mine.toReversed()), placed(theirs))).toStrictEqual(pairs);
    expect(named(placed(mine), placed(theirs.toReversed()))).toStrictEqual(pairs);
  });

  it('are paired by place when the supports do not tell them apart', () => {
    const groups = placed([
      group('first', ['Spark'], ['Crit']),
      group('second', ['Spark'], ['Crit']),
    ]);

    expect(named(groups, groups)).toStrictEqual({
      pairs: new Set(['first = first', 'second = second']),
      onlyMine: [],
      onlyTheirs: [],
    });
  });

  it('are paired by a skill that is not the first of its group, and by one that an item gives', () => {
    const mine = placed([group('two skills', ['IceShot', 'LightningArrow'])]);
    const theirs = placed([
      group('from the bow', ['LightningArrow']),
      group('own gem', ['IceShot'], ['Crit']),
    ]);

    expect(named(mine, theirs)).toStrictEqual({
      pairs: new Set(['two skills = from the bow', 'two skills = own gem']),
      onlyMine: [],
      onlyTheirs: [],
    });
  });

  it('with no active skill have no pair', () => {
    const supports = placed([group('supports alone', [], ['Crit'])]);

    expect(named(supports, supports)).toStrictEqual({
      pairs: new Set(),
      onlyMine: ['supports alone'],
      onlyTheirs: ['supports alone'],
    });
  });
});

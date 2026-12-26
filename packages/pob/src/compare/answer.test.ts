// @layer unit. S43 AC43, R34, R37, R51, T13: the words of a comparison: does it function, what content, how far, apart from each other. The numbers are a pair of the corpus.
import { describe, expect, it } from 'vitest';
import { corpusState } from '../answers/answers.testkit.ts';
import { headlineOf } from '../answers/headline.ts';
import { valueOf } from '../answers/value.ts';
import { headlineFigures, movedFigures } from '../commands/moved.ts';
import { closingRows, openingRows, problemsOf, threeAnswers } from './answer.ts';
import type { Compared } from './answer.ts';
import { triedCase, withSide, worn } from './compare.testkit.ts';
import type { Difference } from '../same/difference.ts';
import type { Pieces } from './piece.ts';

const ID = 'p2-made-two-sets';
const TRIED = triedCase(ID, 'equip a ring');

const sideOf = ({
  outputs,
  facts,
}: (typeof TRIED)['base']): Parameters<typeof headlineFigures>[0] => ({
  ...{ headline: headlineOf('poe2', outputs, facts), outputs },
  skill: facts.mainSkill?.name ?? '',
});

const pieces = (over: Partial<Pieces> = {}): Pieces => ({
  ...{ pieces: [], onlyMine: [], onlyTheirs: [], lacks: [], notCarried: [] },
  ...over,
});

const compared = (over: Partial<Compared> = {}): Compared => {
  const figures = headlineFigures(sideOf(TRIED.base), sideOf(TRIED.after), (outputs, name) =>
    valueOf(outputs.get(name)),
  );
  return {
    mine: { title: 'b1 "mine"', problems: [] },
    theirs: { title: 'b2 "guide"', problems: [] },
    ...{ ground: 'mine', switched: [], questRewards: null, weaponSets: { mine: 1, theirs: 1 } },
    config: { real: [], readByTheirs: [], unread: 0 },
    ...{ figures, moved: movedFigures(figures), standsOn: [], asSaved: [] },
    ...{ typedMods: { mine: [], theirs: [] }, differences: { kind: 'same' } },
    ...{ pieces: pieces(), estimatedLevel: null },
    ...over,
  };
};

describe('the answer', () => {
  it('says works, content and distance apart, losses first, with no share', () => {
    const broken = 'Cold resistance is -20%, 95 points under its cap';
    const text = threeAnswers(
      compared({
        theirs: { title: 'b2 "guide"', problems: [broken] },
        pieces: pieces({ lacks: ['Headhunter, Heavy Belt', 'Herald of Ash'] }),
      }),
    );
    const at = (start: string): number => text.findIndex((line) => line.startsWith(start));
    const order = ['1. ', '2. ', '3. ', 'Worse in theirs:', 'Better in theirs:'].map(at);

    expect(order).not.toContain(-1);
    expect(order).toEqual(order.toSorted((a, b) => a - b));
    expect(text.slice(1, at('2. '))).toEqual([
      '- yours: nothing that PoB checks is broken',
      `- theirs, what does not work: ${broken}`,
      '- uniques and skills of theirs that yours has not: Headhunter, Heavy Belt; Herald of Ash',
    ]);
    expect(text[at('2. ')]).toContain('No source says');
    // Both ends and the distance, by the corpus file: 1,639 and 1,650, 5 and -20.
    expect(text).toContain('- Life: yours 1,639, theirs 1,650, 11 higher');
    expect(text.join('\n')).toMatch(
      /Worse in theirs:\n(?:- .*\n)*- .*yours 5%, theirs -20%, 25 points lower/u,
    );
    // Each % that stands there is the unit of a figure, so it belongs to both ends of its line.
    const shares = text
      .slice(at('3. '))
      .filter((line) => / (?:higher|lower)$/u.test(line) && line.includes('%'))
      .filter((line) => !/yours -?[\d.,]+%, theirs -?[\d.,]+%, [\d.,]+ points /u.test(line));
    expect(shares).toEqual([]);
  });

  it('holds two main skills for two figures, with no distance between them', () => {
    const text = threeAnswers(
      compared({
        moved: [
          {
            ...{ name: 'CombinedDPS', unit: '', direction: 'not comparable' },
            before: { label: 'Arrow, hits', value: { kind: 'computed', value: 100 } },
            after: { label: 'Comet, hits', value: { kind: 'computed', value: 900 } },
          },
        ],
      }),
    );

    expect(text).toContain(
      '- yours Arrow, hits: 100; theirs Comet, hits: 900. Two figures that do not compare',
    );
  });
});

describe('the first lines', () => {
  it('say before any number that the two stood on different ground', () => {
    const text = openingRows(
      compared({
        config: {
          real: [{ option: 'enemyIsBoss', label: 'Boss?', mine: 'Uber', theirs: 'None' }],
          readByTheirs: [{ option: 'rage', label: 'Rage', mine: 0, theirs: 30 }],
          unread: 0,
        },
        switched: [{ slot: 'Charm 2', name: 'Ruby Charm', on: false }],
        weaponSets: { mine: 1, theirs: 2 },
      }),
      { isListed: false },
    );

    expect(text.slice(1)).toEqual([
      'THE TWO BUILDS STOOD ON DIFFERENT GROUND. Both columns stand on the config, the enemy and the flasks of yours. As they were saved they differ in:',
      '- Boss? (enemyIsBoss): yours Uber, theirs None',
      '- Rage (rage): yours 0, theirs 30. Only their build reads it, on yours it changes nothing',
      '- flasks and charms, so on theirs one for one by their base: Ruby Charm (Charm 2) turned off',
      '- the weapon set of the main skill: yours 1, theirs 2, and each stays on its own',
    ]);
    expect(openingRows(compared(), { isListed: true })[1]).toContain('stood on the same ones');
  });

  it('count the config values that have a line of their own below', () => {
    const option = { option: 'enemyIsBoss', label: 'Boss?', mine: 'Uber', theirs: 'None' };
    const config = {
      ...{ real: [option, { ...option, option: 'rage' }], unread: 0 },
      readByTheirs: [{ ...option, option: 'fury' }],
    };

    expect(openingRows(compared({ config }), { isListed: true }).slice(2)).toEqual([
      '- 2 config values that yours reads, each with its worth below',
      '- 1 more that only their build reads, on yours they change nothing: fury',
    ]);
  });
});

describe('what does not work in a build', () => {
  it('is what PoB warns of, a pool that is spent, a cap that is missed and an item that is too high', () => {
    const state = withSide(corpusState(ID), {
      facts: {
        mainSkill: null,
        warnings: ['You have 3 Weapon set 1 passives available', 'A warning of a later PoB'],
        items: [worn('Ring 1', [], { requires: { level: 99, str: 0, dex: 0, int: 0 } })],
      },
      outputs: {
        ...{ SpiritUnreserved: -10, LifeUnreserved: 500, ManaUnreserved: 50 },
        ...{ FireResist: 75, MissingFireResist: 0, ColdResist: 5, MissingColdResist: 70 },
        ...{ LightningResist: 75, MissingLightningResist: 0 },
        ...{ ChaosResist: 0, MissingChaosResist: 75, ChaosInoculation: true },
      },
    });

    expect(problemsOf('poe2', state)).toEqual([
      'no main skill is set',
      'A warning of a later PoB',
      expect.stringMatching(/spirit is -10, under 0$/iu),
      'Cold resistance is 5%, 70 points under its cap',
      expect.stringContaining(
        `asks for level 99, the character has ${String(state.facts.identity.level)}`,
      ),
    ]);
  });
});

describe('the rest', () => {
  const named = {
    ...{ part: 'gem', place: 'Arrow, Pierce', what: 'level', mine: '1', theirs: '2' },
    set: { kind: 'skills', title: 'Late', active: 'no' },
  } as const satisfies Difference;

  it('names what no rule names by its element, never as the same build', () => {
    const notNamed = [{ element: 'Build/TimelessData', where: '' }];
    const text = closingRows(compared({ differences: { kind: 'different', named: [], notNamed } }));

    expect(text.join('\n')).toContain(
      'The two texts are different, in parts this comparison does not name:\n- Build/TimelessData',
    );
  });

  it('names an idle set beside the pieces, and everything where no piece is asked for', () => {
    const used: Difference = {
      ...named,
      place: 'Arrow, Fork',
      set: { ...named.set, active: 'yes' },
    };
    const differences = { kind: 'different', named: [named, used], notNamed: [] } as const;
    const idleText = '- gem, Arrow, Pierce, level (skills "Late", not in use): yours 1, theirs 2';
    const usedText = '- gem, Arrow, Fork, level: yours 1, theirs 2';

    const beside = closingRows(compared({ differences }));
    expect([beside.includes(idleText), beside.includes(usedText)]).toEqual([true, false]);
    const alone = closingRows(compared({ differences, pieces: null }));
    expect([alone.includes(idleText), alone.includes(usedText)]).toEqual([true, true]);
  });

  it('tells the sets of one build alone in one line, and the stage they stand for not again', () => {
    const whole = (kind: 'items' | 'skills', title: string) =>
      ({
        ...{ part: 'set', set: null, place: kind, what: 'set', mine: null, theirs: title },
      }) as const satisfies Difference;
    const used = {
      ...{ part: 'active-set', set: null, place: 'items', what: 'in use' },
      ...{ mine: 'Default (1)', theirs: 'Act 2 (5)' },
    } as const satisfies Difference;
    const of = (...all: readonly Difference[]): readonly string[] =>
      openingRows(compared({ differences: { kind: 'different', named: all, notNamed: [] } }), {
        isListed: true,
      }).slice(2);

    const acts = [whole('items', 'Act 1'), whole('items', 'Act 2'), whole('skills', 'Act 1')];
    expect(of(...acts, used)).toEqual(['Stages only theirs has: Act 1, Act 2']);
    expect(of(used, { ...used, place: 'skills', theirs: 'Act 2 (7)' })).toEqual([
      'The stage in use: yours Default, theirs Act 2',
    ]);
  });

  it('labels the other build on its own config as another basis', () => {
    expect(closingRows(compared({ asSaved: ['Damage: 5'] })).join('\n')).toContain(
      'Theirs as its author saved it, another basis',
    );
  });
});

it.each([
  ['Ring 1', 1],
  ['Squire Gloves', 0],
])('the level an item in %s asks for is told %i times', (slot, times) => {
  const requires = { level: 100, str: 0, dex: 0, int: 0 };
  const state = withSide(corpusState(ID), { facts: { items: [worn(slot, [], { requires })] } });
  const told = problemsOf('poe2', state).filter((line) => line.includes('asks for level 100'));
  expect(told).toHaveLength(times);
});

it("tells the Squire's set apart from the stages", () => {
  const as = { part: 'set', set: null, mine: null } as const;
  const named: readonly Difference[] = [
    { ...as, place: 'items', what: 'set', theirs: 'Levelling' },
    { ...as, place: 'squire', what: 'set', theirs: 'sq' },
    { ...as, place: 'squire', what: 'title', mine: 'old', theirs: 'new' },
  ];
  const text = openingRows(compared({ differences: { kind: 'different', named, notNamed: [] } }), {
    isListed: false,
  });
  expect(text).toContain('Stages only theirs has: Levelling');
  expect(text).toContain("The Squire's own item set: only theirs has one, sq");
  expect(text).toContain("The title of the Squire's item set: yours old, theirs new");
});

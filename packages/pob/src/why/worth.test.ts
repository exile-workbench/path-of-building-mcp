// @layer unit. S44 R17, AC12: which sources are taken off and measured, and the order of their rows, through S41's own measure over an engine the test plays.
import { describe, expect, it } from 'vitest';
import { buildOf, corpusState, mainSkill } from '../answers/answers.testkit.ts';
import { notesWith, worn } from '../compare/compare.testkit.ts';
import { differingOutputs } from '../engine/reference.ts';
import type { Change, Outputs, PobValue } from '../engine/protocol.ts';
import { createMeasure } from '../measure/measure.ts';
import type { Measure } from '../measure/measure.ts';
import { nothingTold } from '../measure/measure.testkit.ts';
import { pickWorth, wornItems, worthOf, worthOrder } from './worth.ts';

type Ranked = Parameters<typeof pickWorth>[0]['sources'][number];

const off = (slot: string): readonly Change[] => [{ kind: 'empty', slot }];
const source = (
  name: string,
  { amount, levels, stays }: { amount?: number; levels?: number; stays?: true } = {},
): Ranked => ({
  name,
  change: stays === true ? null : off(name),
  part: amount === undefined ? null : { amount, relative: null },
  feeds: levels === undefined ? [] : [{ output: 'GemLevel', amount: levels }],
});

const WORN = [
  { name: 'Helm', change: [{ kind: 'empty', slot: 'Helmet' }] },
  { name: 'Belt', change: [{ kind: 'empty', slot: 'Belt' }] },
] as const;
const namesOf = (sources: readonly Ranked[], count: number): readonly string[] =>
  pickWorth({ sources, worn: WORN }, count).map(({ name }) => name);

describe('the worn items', () => {
  const { facts } = corpusState('p2-made-two-sets');
  const squire = {
    itemSetId: 2,
    itemSet: 'sq',
    skill: 'Sunder',
    disabled: null,
    read: [],
  } as const;
  const items = [worn('Ring 1', []), worn('Squire Gloves', ['+1 to Strength'], { name: 'His' })];
  const main = mainSkill('Summon Squire', { minion: 'Squire' });

  it.each([
    ['his number', { output: 'Squire.Life', skill: facts.mainSkill }, ['His', 'Doom Loop']],
    [
      'a figure of the main skill he is',
      { output: 'Minion.Life', skill: main },
      ['His', 'Doom Loop'],
    ],
    ["the character's number beside him", { output: 'Life', skill: main }, ['Doom Loop', 'His']],
    ['a number he has no part in', { output: 'Life', skill: facts.mainSkill }, ['Doom Loop']],
  ])('are, for %s', (_, { output, skill }, names) => {
    const found = wornItems({ ...facts, flasks: [], items, squire, mainSkill: skill }, output);
    expect(found.map(({ name }) => name.split(',')[0])).toEqual(names);
  });
});

describe('the sources to measure', () => {
  const SOURCES = (): readonly Ranked[] => [
    source('Staff', { amount: 900 }),
    source('Main gem', { amount: 5000, levels: 20, stays: true }),
    source('Ring', { amount: 300 }),
    source('Curse', { amount: -1200 }),
    source('Amulet', { levels: 4 }),
    source('Helmet', { levels: 1 }),
    source('Boots', { amount: 300 }),
    source('Quest'),
  ];

  it('take turns between the biggest parts and the most gem levels and pass over one with no change', () => {
    expect(namesOf(SOURCES(), 20)).toEqual([
      ...['Curse', 'Amulet', 'Staff', 'Helmet', 'Boots', 'Ring'],
    ]);
    expect(namesOf(SOURCES(), 3)).toEqual(['Curse', 'Amulet', 'Staff']);
    expect(namesOf(SOURCES(), 0)).toEqual([]);
  });

  it('hold one that has a small part and many levels among the first, once', () => {
    const sources = [
      source('Staff', { amount: 900 }),
      source('Ring', { amount: 300 }),
      source('Amulet', { amount: 10, levels: 4 }),
    ];

    expect(namesOf(sources, 20)).toEqual(['Staff', 'Amulet', 'Ring']);
  });

  it('do not depend on the order they are given in', () => {
    expect(namesOf(SOURCES().toReversed(), 20)).toEqual(namesOf(SOURCES(), 20));
  });

  it('are the worn items in their order when the answer has no part at all', () => {
    expect(namesOf([source('Quest'), source('Staff')], 20)).toEqual(['Helm', 'Belt']);
    expect(namesOf([], 1)).toEqual(['Helm']);
    // With parts there, and none of them can be taken off, the items say nothing about it.
    expect(namesOf([source('Main gem', { amount: 5, stays: true })], 20)).toEqual([]);
  });
});

describe('the worn items', () => {
  it('are one thing for one item in several slots, a flask switched off, what does not count left out', () => {
    const { facts } = corpusState('p1-vortex');
    const jewel = { name: 'Split Personality', base: 'Crimson Jewel' };
    const items = [
      worn('Helmet', ['a'], { name: '', base: 'Iron Hat' }),
      worn('Jewel 1', ['b'], jewel),
      worn('Flask 1', ['c'], { name: 'Dying Sun', base: 'Ruby Flask' }),
      worn('Weapon 1 Swap', ['d'], { use: 'other-weapon-set' }),
      worn('Jewel 2', ['b'], jewel),
    ];
    const flasks = [{ slot: 'Flask 1', kind: 'flask', name: 'Dying Sun', on: true }] as const;

    expect(wornItems({ ...facts, items, flasks }, 'Life')).toEqual([
      { name: 'Iron Hat', change: off('Helmet') },
      {
        name: 'Split Personality, Crimson Jewel',
        change: [...off('Jewel 1'), ...off('Jewel 2')],
      },
      { name: 'Dying Sun, Ruby Flask', change: [{ kind: 'flask', slot: 'Flask 1', on: 'off' }] },
    ]);
  });
});

/** Mana without the item of each slot. A slot it does not name kills the engine. */
const WITHOUT: Readonly<Record<string, PobValue>> = {
  ...{ Amulet: 4000, Belt: 9900, Helmet: 9000, Ring: 11_000 },
} as const;

const measureHere = (): Measure => {
  const { outputs, facts } = corpusState('p2-flameblast');
  const withMana = (mana: PobValue): Outputs => new Map([...outputs, ['Mana', mana]]);
  return createMeasure({
    ask: async (_, { changes }) => {
      const [change] = changes;
      const mana = change?.kind === 'empty' ? WITHOUT[change.slot] : 10_000;
      const base = { outputs: withMana(10_000), facts };
      return Promise.resolve(
        mana === undefined
          ? { ok: false, code: 'engine-died', message: 'planted', printed: [] }
          : {
              ok: true,
              value: { base, after: { outputs: withMana(mana), facts }, notes: notesWith() },
            },
      );
    },
    differing: differingOutputs,
    prepare: (_, changes) => ({ changes, assumed: [] }),
    describe: nothingTold,
  });
};

const SLOTS = ['Belt', 'Gloves', 'Ring', 'Amulet', 'Helmet'] as const;
const askHere = (by: string): Parameters<typeof worthOf>[2] => ({
  ...{ build: buildOf('poe2'), options: [], by, signal: new AbortController().signal },
});

describe('the worth', () => {
  it('is the row of each change by the asked output, the biggest difference first, a failed one last', async () => {
    const picked = SLOTS.map((name) => ({ name, change: off(name) }));
    const worth = await worthOf(picked, measureHere(), askHere('Mana'));

    expect(worth.ok).toBe(true);
    const all = worth.ok ? worth.value : [];
    expect(
      all.map(({ source: name, row }) => {
        const asked = row.columns.find(({ stat }) => stat === 'Mana');
        return [name, row.changes, asked?.from, asked?.to];
      }),
    ).toEqual([
      ...(
        [
          ['Amulet', 4000],
          ['Ring', 11_000],
          ['Helmet', 9000],
          ['Belt', 9900],
        ] as const
      ).map(([name, value]) => [
        name,
        off(name),
        { kind: 'computed', value: 10_000 },
        { kind: 'computed', value },
      ]),
      ['Gloves', off('Gloves'), undefined, undefined],
    ]);
    expect(all.at(-1)?.row.reason?.code).toBe('engine-died');
    expect(worthOrder(all.map(({ row }) => row).toReversed())).toEqual(all);
  });

  it('is refused where the asked output cannot be compared', async () => {
    const worth = await worthOf([], measureHere(), askHere('NoSuchOutput'));

    expect(worth).toMatchObject({ ok: false, error: { code: 'bad-arguments' } });
  });
});

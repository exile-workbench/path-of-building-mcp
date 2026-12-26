// @layer unit
// S41 AC27: an assumption and the item it rests on. The lines are wordings of the source table, which source-rule.test.ts holds against PoB.
import { describe, expect, it } from 'vitest';
import { corpusState } from '../answers/answers.testkit.ts';
import type { BuildFacts, Change, ConfigOption, PobValue } from '../engine/protocol.ts';
import { groupWith, worn } from './compare.testkit.ts';
import { followSources } from './sources-follow.ts';

const option = (name: string, over: Partial<ConfigOption> = {}): ConfigOption => ({
  ...{ name, label: `Label of ${name}`, section: 'Combat', type: 'check', choices: [] },
  ...{ defaultValue: null, defaultPlaceholder: null },
  ...over,
});
const optionsOfPob = (): readonly ConfigOption[] => [
  option('buffOnslaught'),
  option('conditionEnemyFireExposure'),
  option('multiplierTailwind', { type: 'count' }),
];

const ONSLAUGHT = 'You gain Onslaught for 3 seconds on Kill';
const EXPOSES = 'Inflict Fire Exposure on Shocking an Enemy';

const factsWith = (
  over: Partial<BuildFacts>,
  on: Readonly<Record<string, PobValue>> = { buffOnslaught: true },
): BuildFacts => ({
  ...corpusState('p2-made-two-sets').facts,
  skillGroups: [],
  config: {
    input: new Map(Object.entries(on)),
    defaults: [],
    placeholder: new Map(),
    customMods: [],
    read: [],
  },
  ...over,
});

const follow = (
  facts: BuildFacts,
  ...changes: readonly Change[]
): ReturnType<typeof followSources> =>
  followSources({ game: 'poe2', facts, options: optionsOfPob() }, changes);

const take = (slot: string): Change => ({ kind: 'empty', slot });
const put = (slot: string, ...lines: readonly string[]): Change => ({
  ...{ kind: 'item', slot, carry: [] },
  text: ['Rarity: RARE', 'New Loop', 'Gold Ring', ...lines].join('\n'),
});
const boots = worn('Boots', [ONSLAUGHT], { name: 'Swift', base: 'Silk Boots' });

describe('the only source goes', () => {
  it('the assumption goes off with it and the row says so', () => {
    expect(follow(factsWith({ items: [boots] }), take('Boots'))).toEqual({
      changes: [take('Boots'), { kind: 'config', option: 'buffOnslaught', value: false }],
      assumed: [
        '"Label of buffOnslaught" (buffOnslaught) is measured off: its only source, Swift, Silk Boots in Boots, goes with the change',
      ],
    });
  });

  it('a second source that stays keeps it on, and one that goes too does not', () => {
    const items = [boots, worn('Ring 1', [ONSLAUGHT]), worn('Ring 2', [ONSLAUGHT])];
    const facts = factsWith({ items });
    expect(follow(facts, take('Boots'), take('Ring 1'))).toEqual({
      changes: [take('Boots'), take('Ring 1')],
      assumed: [],
    });
    expect(follow(facts, take('Boots'), take('Ring 1'), take('Ring 2')).changes.at(-1)).toEqual({
      ...{ kind: 'config', option: 'buffOnslaught', value: false },
    });
  });

  it('an item that gives it too takes its place, whatever it rolls', () => {
    const facts = factsWith({ items: [boots] });
    const change = put(
      'Boots',
      '{range:0.5}(10-20)% chance to gain Onslaught for 4 seconds on Hit',
    );
    expect(follow(facts, change)).toEqual({ changes: [change], assumed: [] });
  });

  it('a line of a variant that was not chosen is no source', () => {
    const facts = factsWith({ items: [boots] });
    const lines = ['Selected Variant: 2', `{variant:1}${ONSLAUGHT}`, '{variant:2}+9 to Dexterity'];
    expect(follow(facts, put('Boots', ...lines)).changes).toHaveLength(2);
    const chosen = put('Boots', 'Selected Variant: 1', ...lines.slice(1));
    expect(follow(facts, chosen).changes).toHaveLength(1);
  });

  it('a second source that gives nothing now does not keep it on', () => {
    const idle = worn('Weapon 1 Swap', [ONSLAUGHT], { use: 'other-weapon-set' });
    const followed = follow(factsWith({ items: [boots, idle] }), take('Boots'));
    expect(followed.changes).toHaveLength(2);
  });

  it('a skill the item granted goes with it', () => {
    const granted = groupWith(['Savage Fury'], { grantedBy: 'Doom Loop, Gold Ring' });
    const facts = factsWith({ items: [worn('Ring 1', [])], skillGroups: [granted] });
    expect(follow(facts, take('Ring 1')).changes).toHaveLength(2);
    expect(follow(facts, take('Ring 2')).changes).toHaveLength(1);
  });

  it('a number goes back to what it starts at', () => {
    const items = [worn('Ring 1', ['Gain Tailwind on Critical Hit'])];
    const facts = factsWith({ items }, { multiplierTailwind: 10 });
    expect(follow(facts, take('Ring 1')).changes.at(-1)).toEqual({
      ...{ kind: 'config', option: 'multiplierTailwind', value: 0 },
    });
  });
});

describe('an assumption that is not followed', () => {
  it('had no source before either', () => {
    const facts = factsWith({ items: [worn('Boots', ['+10 to Dexterity'])] });
    expect(follow(facts, take('Boots'))).toEqual({ changes: [take('Boots')], assumed: [] });
  });

  it('is one the caller sets himself', () => {
    const own: Change = { kind: 'config', option: 'buffOnslaught', value: true };
    expect(follow(factsWith({ items: [boots] }), take('Boots'), own)).toEqual({
      changes: [take('Boots'), own],
      assumed: [],
    });
  });

  it('says so when a whole set is switched with the item', () => {
    const sets: Change = { kind: 'sets', items: 2 };
    const followed = follow(factsWith({ items: [boots] }), sets, take('Boots'));
    expect(followed.changes).toEqual([sets, take('Boots')]);
    expect(followed.assumed[0]).toContain('Not checked');
  });

  it('leaves a change without an item alone', () => {
    const changes: readonly Change[] = [{ kind: 'flask', slot: 'Flask 1', on: 'off' }];
    expect(follow(factsWith({ items: [boots] }), ...changes)).toEqual({ changes, assumed: [] });
  });
});

describe('an item that comes', () => {
  it('and gives what is off is measured without it, with the way to turn it on', () => {
    const change = put('Ring 1', EXPOSES);
    expect(follow(factsWith({ items: [] }, {}), change)).toEqual({
      changes: [change],
      assumed: [
        '"Label of conditionEnemyFireExposure" (conditionEnemyFireExposure) is off and measured off, though the new item in Ring 1 gives it. To count it, turn it on with a "config" change in the same list',
      ],
    });
  });

  it('says nothing new when the build gave it already', () => {
    const facts = factsWith({ items: [worn('Ring 2', [EXPOSES])] }, {});
    expect(follow(facts, put('Ring 1', EXPOSES)).assumed).toEqual([]);
  });
});

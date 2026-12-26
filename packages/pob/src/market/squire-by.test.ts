// @layer unit. When a search goes by the Squire's numbers though nobody asked for it.
import { describe, expect, it } from 'vitest';
import { corpusState } from '../answers/answers.testkit.ts';
import type { Measurement } from '../engine/protocol.ts';
import { HIS_FACTS } from '../engine/squire-facts.testkit.ts';
import { squireBy } from './squire-by.ts';

const STATE = corpusState('p2-flameblast');
const OWN = Number(STATE.outputs.get('CombinedDPS'));

/** The build with a Squire who deals `his` beside a main skill that deals `own`. */
const dealing = (his: number, own: number): Measurement => ({
  outputs: new Map([...STATE.outputs, ['CombinedDPS', own], ['Squire.CombinedDPS', his]]),
  facts: { ...STATE.facts, squire: HIS_FACTS },
});

describe('a search without `by`', () => {
  it.each([
    ['he deals more than the main skill', dealing(OWN + 1, OWN), ['Ring 1'], 'his-damage'],
    ['the main skill deals nothing', dealing(1, 0), ['Ring 1'], 'his-damage'],
    ['the whole build is searched', dealing(OWN + 1, OWN), [], 'his-damage'],
    ['he deals less', dealing(OWN - 1, OWN), ['Ring 1'], undefined],
    ['he deals nothing', dealing(0, 0), ['Ring 1'], undefined],
    ['he deals less and the slot is his', dealing(1, OWN), ['Squire Gloves'], 'his-slot'],
    [
      'a slot is his and another is not',
      dealing(1, OWN),
      ['Ring 1', 'Squire Gloves'],
      'his-and-own',
    ],
    ['the build has none', STATE, ['Ring 1'], undefined],
    ['the build has none and the slot is his', STATE, ['Squire Gloves'], undefined],
  ] as const)('goes by what fits when %s', (...row) => {
    const [, base, slots, reason] = row;
    expect(squireBy(base, slots)?.reason).toBe(reason);
  });

  it('keeps the pools of both in the score when both change', () => {
    const slots = ['Ring 1', 'Squire Boots'];
    const his = [
      { stat: 'Squire.CombinedDPS', weight: 1 },
      { stat: 'Squire.TotalEHP', weight: 0.5, gainAtMost: 1 },
    ];

    expect(squireBy(dealing(OWN + 1, OWN), slots)?.by).toEqual(
      expect.arrayContaining([...his, { stat: 'TotalEHP', weight: 0.5, gainAtMost: 1 }]),
    );
    expect(squireBy(dealing(OWN + 1, OWN), slots)?.by).toHaveLength(3);
    expect(squireBy(dealing(1, OWN), slots)?.by).toEqual([
      ...his,
      { stat: 'damage', weight: 1 },
      { stat: 'TotalEHP', weight: 0.5, gainAtMost: 1 },
    ]);
  });

  it('counts the gain of every pool up to its double', () => {
    const base = dealing(OWN + 1, OWN);
    for (const slots of [['Ring 1'], ['Squire Boots'], ['Ring 1', 'Squire Boots']]) {
      const by = squireBy(base, slots)?.by ?? [];
      const pools =
        typeof by === 'string' ? [] : by.filter(({ stat }) => stat.endsWith('TotalEHP'));
      expect(pools.length).toBeGreaterThan(0);
      expect(pools.every((pool) => pool.gainAtMost === 1)).toBe(true);
    }
  });

  it('keeps the pool of the one who wears the slot in the score', () => {
    const base = dealing(OWN + 1, OWN);
    expect([squireBy(base, ['Ring 1'])?.by, squireBy(base, ['Squire Boots'])?.by]).toEqual([
      [
        { stat: 'Squire.CombinedDPS', weight: 1 },
        { stat: 'TotalEHP', weight: 0.5, gainAtMost: 1 },
      ],
      [
        { stat: 'Squire.CombinedDPS', weight: 1 },
        { stat: 'Squire.TotalEHP', weight: 0.5, gainAtMost: 1 },
      ],
    ]);
  });
});

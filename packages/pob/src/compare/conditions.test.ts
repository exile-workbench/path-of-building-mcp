// @layer unit
// S41 AC23: a gain and the condition it stands behind, on the pairs of the corpus that gain something.
import { describe, expect, it } from 'vitest';
import type { ConditionalLine } from '../engine/try-notes.ts';
import { backFrom, triedCase } from './compare.testkit.ts';
import { gainsOf } from './conditions.ts';

const hits: ConditionalLine = {
  of: 'Fangs of the Viper',
  line: '20% increased Damage if you have Hit Recently',
  modifier: 'Damage',
  condition: 'you have hit recently',
  countsNow: true,
} as const;
const guard: ConditionalLine = {
  ...hits,
  line: '10% increased Life while stationary',
  modifier: 'Life',
  condition: 'you are stationary',
} as const;

describe('a gain behind a condition', () => {
  it('names it and whether the config counts it', () => {
    const withLine = (conditions: readonly ConditionalLine[]): ReturnType<typeof gainsOf> =>
      gainsOf('poe1', backFrom('p1-vortex', 'remove Fangs of the Viper', { conditions }));
    expect(withLine([hits])[0]).toEqual({
      what: 'Vortex, everything the skill does per second',
      from: { kind: 'computed', value: 944_981.3795422607 },
      to: { kind: 'computed', value: 975_099.7464435227 },
      condition: {
        text: 'you have hit recently ("20% increased Damage if you have Hit Recently" of Fangs of the Viper)',
        countsNow: true,
      },
    });
    expect(withLine([{ ...hits, countsNow: false }])[0]?.condition?.countsNow).toBe(false);
    expect(withLine([])[0]?.condition).toBeNull();
  });

  it('keeps the counted one and the one that is off apart', () => {
    const conditions = [hits, { ...guard, countsNow: false }];
    const tried = backFrom('p1-vortex', 'remove Fangs of the Viper', { conditions });
    expect(gainsOf('poe1', tried)[0]?.condition).toEqual({
      text: 'you have hit recently ("20% increased Damage if you have Hit Recently" of Fangs of the Viper). Not counted: you are stationary ("10% increased Life while stationary" of Fangs of the Viper)',
      countsNow: true,
    });
  });

  it('does not stand beside a gain a damage line cannot have made', () => {
    const tried = backFrom('p1-vortex', 'remove Cruel Preparation', { conditions: [hits] });
    const behind = gainsOf('poe1', tried).map(({ what, condition }) => [what, condition !== null]);
    expect(behind).toContainEqual(['Vortex, everything the skill does per second', true]);
    expect(behind).toContainEqual(['Life', false]);
  });
});

describe('the gains', () => {
  it('hold an immunity that was won, as infinite', () => {
    const gains = gainsOf('poe1', triedCase('p1-vortex', 'mods immunity'));
    expect(gains).toEqual([
      {
        what: 'Biggest chaos hit survived',
        from: { kind: 'computed', value: 39_580 },
        to: { kind: 'infinite' },
        condition: null,
      },
    ]);
  });

  it('hold a cost that fell', () => {
    const tried = triedCase('p1-summoner-import', 'empty Weapon 1');
    expect(gainsOf('poe1', tried).map(({ what }) => what)).toContain(
      'Mana cost of one use, Raise Spectre',
    );
  });

  it('are none where nothing moved', () => {
    expect(gainsOf('poe1', triedCase('p1-vortex', 'boss Uber, then Pinnacle'))).toEqual([]);
  });
});

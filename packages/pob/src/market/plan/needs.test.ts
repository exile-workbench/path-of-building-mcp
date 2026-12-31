// @layer unit. What a query must not lose. The outputs carry PoB's names (`vendor/pob2/src/Modules/CalcDefence.lua:948-969`).
import { describe, expect, it } from 'vitest';
import type { Outputs, PobValue } from '../../engine/protocol.ts';
import { needsOf, type MainSkillSide, type WornSide } from './needs.ts';

type Resistances = {
  readonly fire?: number;
  readonly cold?: number;
  readonly lightning?: number;
  readonly chaos?: number;
};

/** A build by its uncapped resistances, each 75 unless said, with a cap of 75. */
const build = (
  { fire = 75, cold = 75, lightning = 75, chaos = 75 }: Resistances,
  more: Readonly<Record<string, PobValue>> = {},
): Outputs =>
  new Map<string, PobValue>([
    ...Object.entries({ Fire: fire, Cold: cold, Lightning: lightning, Chaos: chaos }).flatMap(
      ([name, total]): [string, PobValue][] => [
        [`${name}ResistTotal`, total],
        [`Missing${name}Resist`, Math.max(0, 75 - total)],
      ],
    ),
    ...Object.entries(more),
  ]);
const worn = (outputs: Outputs, more: Partial<WornSide> = {}): WornSide => ({
  slot: 'Ring 1',
  outputs,
  weaponDps: null,
  ...more,
});
const SPELL: MainSkillSide = { hitsWith: [], links: null } as const;

describe('a need', () => {
  it('is the smaller of the gap and what the worn item gives, none at the cap', () => {
    const blank = build({ fire: 55, cold: 40, lightning: 90 });
    const withRing = build({ fire: 95, cold: 52, lightning: 120 });

    expect(needsOf(blank, worn(withRing), SPELL)).toEqual([
      { kind: 'resistance', element: 'fire', min: 20 },
      { kind: 'resistance', element: 'cold', min: 12 },
    ]);
  });

  it('is the most of what the slot gives in any state of the build', () => {
    const blank = build({ fire: 55, cold: 40 });
    const withRing = build({ fire: 95, cold: 52 });
    const states = [
      { blank: build({ fire: 65, lightning: 30 }), outputs: build({ lightning: 56 }) },
      { blank: build({ cold: 20 }), outputs: build({ cold: 32 }) },
    ];

    expect(needsOf(blank, worn(withRing, { states }), SPELL)).toEqual([
      { kind: 'resistance', element: 'fire', min: 20 },
      { kind: 'resistance', element: 'cold', min: 12 },
      { kind: 'resistance', element: 'lightning', min: 26 },
    ]);
  });

  it('is none where the worn item gives nothing or takes away', () => {
    const blank = build({ fire: 30, cold: 30 });

    expect(needsOf(blank, worn(build({ fire: 30, cold: 10 })), SPELL)).toEqual([]);
  });

  it('of chaos goes by the same rule, unless the build is immune with the slot blank', () => {
    const blank = { chaos: -10 };
    const withRing = build({ chaos: 15 });
    const need = [{ kind: 'resistance', element: 'chaos', min: 25 }];

    expect(needsOf(build(blank), worn(withRing), SPELL)).toEqual(need);
    expect(needsOf(build(blank, { ChaosInoculation: false }), worn(withRing), SPELL)).toEqual(need);
    expect(needsOf(build(blank, { ChaosInoculation: true }), worn(withRing), SPELL)).toEqual([]);
  });

  it('is none for an empty slot', () => {
    expect(needsOf(build({ fire: 0 }), null, { hitsWith: ['Ring 1'], links: 6 })).toEqual([]);
  });

  it("is the weapon's own damage per second where the main skill hits with it, on its weapon set only", () => {
    const same = build({});
    const weapon = (slot: string) => worn(same, { slot, weaponDps: 512.5 });
    const dps = [{ kind: 'weapon-dps', min: 512.5 }];

    expect(needsOf(same, weapon('Weapon 1'), { ...SPELL, hitsWith: ['Weapon 1'] })).toEqual(dps);
    expect(
      needsOf(same, weapon('Weapon 1 Swap'), { ...SPELL, hitsWith: ['Weapon 1 Swap'] }),
    ).toEqual(dps);
    expect(needsOf(same, weapon('Weapon 1'), { ...SPELL, hitsWith: ['Weapon 1 Swap'] })).toEqual(
      [],
    );
    expect(needsOf(same, weapon('Weapon 1'), SPELL)).toEqual([]);
  });

  it("is the links of the main skill's group, none for a single socket", () => {
    const same = build({});
    const needs = (links: number | null) => needsOf(same, worn(same), { hitsWith: [], links });

    expect(needs(5)).toEqual([{ kind: 'links', min: 5 }]);
    expect(needs(1)).toEqual([]);
    expect(needs(null)).toEqual([]);
  });

  it('is never made up for a number PoB did not give', () => {
    expect(() => needsOf(new Map(), worn(build({})), SPELL)).toThrow(
      'the outputs hold no number for MissingFireResist',
    );
  });
});

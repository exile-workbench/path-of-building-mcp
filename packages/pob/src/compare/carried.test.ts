// @layer unit
// S41 AC8: the things of the old item that stand in no number. The lines are PoB's own wordings (Data/ModCache.lua of both games).
import { describe, expect, it } from 'vitest';
import { corpusState } from '../answers/answers.testkit.ts';
import type { BuildFacts } from '../engine/protocol.ts';
import type { TryNotes } from '../engine/try-notes.ts';
import { carriedOf } from './carried.ts';
import { groupWith, triedFrom, withSide, worn } from './compare.testkit.ts';
import type { Tried } from './breaks.ts';

const vortex = corpusState('p1-vortex');
const swap = (
  before: Partial<BuildFacts>,
  now: Partial<BuildFacts>,
  notes: Partial<TryNotes> = {},
): Tried =>
  triedFrom(withSide(vortex, { facts: before }), withSide(vortex, { facts: now }), {
    touched: [{ kind: 'slot', slot: 'Belt' }],
    ...notes,
  });

const told = (tried: Tried): readonly string[] =>
  carriedOf(tried).map(({ what, from, to }) =>
    [
      what,
      ...[from, to].map((end) => (end?.kind === 'computed' ? String(end.value) : 'gone')),
    ].join(' | '),
  );

const OLD = worn('Belt', [
  '30% chance to Avoid being Stunned',
  'Cannot be Poisoned',
  '12% increased Mana Reservation Efficiency of Skills',
  '+80 to maximum Life',
]);
const aura = groupWith(['Clarity'], { grantedBy: 'Doom Loop, Gold Ring' });

describe('the old item', () => {
  it('every thing it carried and the new one lacks is named', () => {
    const jewel = worn('Belt Abyssal Socket 1', ['+30 to maximum Life'], {
      name: 'Dread Eye',
      base: 'Searching Eye Jewel',
    });
    const tried = swap(
      { items: [OLD, jewel], skillGroups: [aura] },
      {
        items: [
          worn('Belt', ['+90 to maximum Life'], { name: 'New Cord' }),
          { ...jewel, use: 'no-slot' },
        ],
        skillGroups: [],
      },
      {
        leftBehind: [
          { kind: 'anoint', text: 'Allocates Whispers of Doom' },
          { kind: 'rune', text: 'Iron Rune' },
        ],
      },
    );
    expect(told(tried)).toEqual([
      'Granted skill | Clarity, from Doom Loop, Gold Ring | gone',
      'Dread Eye, Searching Eye Jewel in Belt Abyssal Socket 1 | in use | gives nothing, its socket or slot is gone',
      'Anoint of the old item | Allocates Whispers of Doom | gone',
      'Rune of the old item | Iron Rune | gone',
      'Line of Doom Loop, Gold Ring | 30% chance to Avoid being Stunned | gone',
      'Line of Doom Loop, Gold Ring | Cannot be Poisoned | gone',
      'Line of Doom Loop, Gold Ring | 12% increased Mana Reservation Efficiency of Skills | gone',
    ]);
  });

  it('a rune line that shrank is told with what is left of it', () => {
    const rune = (text: string) =>
      worn('Gloves', [], {
        lines: [{ section: 'rune', text, understood: true, marks: [] }],
      });
    const tried = swap(
      { items: [rune('+57% to Cold Resistance')] },
      { items: [rune('+38% to Cold Resistance')] },
      {
        touched: [{ kind: 'slot', slot: 'Gloves' }],
        leftBehind: [{ kind: 'rune', text: '+57% to Cold Resistance' }],
      },
    );
    expect(told(tried)).toEqual([
      'Rune of the old item | +57% to Cold Resistance | +38% to Cold Resistance',
    ]);
  });

  it('keeps quiet about what the new one has too, and names a smaller roll', () => {
    const now = worn(
      'Belt',
      [
        '20% chance to Avoid being Stunned',
        'Cannot be Poisoned',
        '15% increased Mana Reservation Efficiency of Skills',
      ],
      { name: 'New Cord' },
    );
    const tried = swap(
      { items: [OLD], skillGroups: [aura] },
      { items: [now], skillGroups: [{ ...aura, grantedBy: 'New Cord, Gold Ring' }] },
    );
    expect(told(tried)).toEqual([
      'Line of Doom Loop, Gold Ring | 30% chance to Avoid being Stunned | only 20',
    ]);
  });

  it('names an item the new one switches off, with what does it', () => {
    const gloves = worn('Gloves', ['+10 to Dexterity'], { name: 'Grip', base: 'Silk Gloves' });
    const tried = swap(
      { items: [gloves] },
      { items: [{ ...gloves, use: 'disabled', useCause: 'Facebreaker' }] },
    );
    expect(told(tried)).toEqual([
      'Grip, Silk Gloves in Gloves | in use | gives nothing, it is disabled: Facebreaker',
    ]);
  });

  it('loses nothing with the bare attack of a weapon, nor with an item that gave nothing', () => {
    const attack = groupWith(['Bow Shot'], { grantedBy: 'Default Attack' });
    const idle = { ...OLD, use: 'other-weapon-set' } as const;
    expect(
      told(swap({ items: [idle], skillGroups: [attack] }, { items: [], skillGroups: [] })),
    ).toEqual([]);
  });

  it('is not asked when a whole item set is switched', () => {
    const tried = swap(
      { items: [OLD] },
      { items: [] },
      { touched: [{ kind: 'set', list: 'items' }] },
    );
    expect(told(tried)).toEqual([]);
  });
});

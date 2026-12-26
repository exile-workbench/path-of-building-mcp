// @layer unit
// The first reason that fits why the asked number stands still, one case per reason.
import { describe, expect, it } from 'vitest';
import { notesWith, worn } from '../compare/compare.testkit.ts';
import type { OffLine, ReadLine } from '../engine/explain-request.ts';
import { endOf, step, term } from './ends.testkit.ts';
import { stillOf } from './still.ts';
import { fromPassive, readLine } from './why.testkit.ts';

type Parts = NonNullable<Parameters<typeof endOf>[0]>;

// Another output moves, so the reasons for a row that stands still have nothing to say, unless a case says otherwise.
const MOVED = { TotalEHP: 1 } as const;
const still = (before: Parts, after: Parts, outputs: Parts['outputs'] = MOVED) =>
  stillOf(
    'poe2',
    { before: endOf(before), after: endOf({ ...after, outputs: { ...outputs } }) },
    { notes: notesWith(), changes: [] },
  );

const ring = (value: number): ReadLine =>
  readLine(value, 'Life', {
    source: {
      ...{ kind: 'item', name: 'Doom Loop', slots: ['Ring 1'] },
      lines: [`+${String(value)} to maximum Life`],
    },
  });
const passive = (value: number): ReadLine =>
  readLine(value, 'Life', { source: fromPassive(4, 'Deep Well') });
const off = (reason: OffLine['reason']): readonly OffLine[] => [
  { modifier: 'Damage', reason, source: ring(25).source },
];

const flat = (value: number) => term('flat', value, { group: 'flat' });
const capped = (before: number) => ({
  steps: [step(75, [flat(before), term('cap', 75, { label: 'highest resistance' })], { before })],
  settled: { kind: 'cap', before, cap: 75, above: before - 75 } as const,
  lines: { flat: [passive(before)] },
});

describe('a number that stands still', () => {
  it('has the first reason that fits, one case per reason', () => {
    const inoculation = readLine(true, 'ChaosInoculation', {
      source: fromPassive(56349, 'Chaos Inoculation'),
    });
    const fixed = (value: number): Parts => ({
      settled: { kind: 'fixed', by: 'rule', value: 1 },
      lines: { flat: [ring(value)], rule: [inoculation] },
      steps: [
        step(1, [flat(value), term('fixed', 1, { group: 'rule', label: 'the rule' })], {
          before: value,
        }),
      ],
    });
    expect(still(fixed(60), fixed(90))).toEqual({
      code: 'fixed',
      text: 'Life is fixed at 1 at both ends by Chaos Inoculation (passive 56349). While that stands, no other line of it gives anything',
    });

    expect(still(capped(82), capped(122))).toEqual({
      code: 'at-cap',
      text: 'What Life adds up to went from 82 to 122, and its cap is 75 at both ends',
    });

    const rounded = (before: number): Parts => ({
      steps: [step(1000, [flat(before)], { before })],
      lines: { flat: [passive(before)] },
    });
    expect(still(rounded(1000.1), rounded(1000.3))).toEqual({
      code: 'rounded-away',
      text: "Before Path of Building's rounding Life went from 1000.1 to 1000.3, and both round to 1,000",
    });

    const steps = [step(1000, [flat(60)])];
    expect(
      still({ lines: { flat: [ring(60)] }, steps }, { lines: { flat: [passive(60)] }, steps }),
    ).toEqual({
      code: 'cancelled',
      text: 'What came and what went make the same together: "Life" of Deep Well (passive 4); "+60 to maximum Life" of Doom Loop (Ring 1)',
    });

    const idle = [
      ['condition-off', { code: 'condition-off', condition: 'Low Life' }, /not met: Low Life$/u],
      [
        'other-skills',
        { code: 'other-skills', types: ['Attack'] },
        /other skills or hits: Attack$/u,
      ],
    ] as const;
    for (const [code, reason, text] of idle) {
      const found = still({ steps }, { steps, off: off(reason) });
      expect(found?.code).toBe(code);
      expect(found?.text).toMatch(text);
    }

    const nothing = (cold: number): Parts => ({
      // As the proof tells them: the 0 is left out of the sum, and what leads to it out of the steps.
      lines: { inc: cold === 0 ? [] : [passive(cold)] },
      steps: [step(1000, [term('number', 1000, { label: 'Fire hit' })], { joined: 'sum' })],
      silent: [
        step(
          0,
          [
            term('flat', 0, { label: 'cold damage' }),
            term('number', 1 + cold / 100, { label: 'increases of cold' }),
          ],
          { label: 'Cold hit', output: 'ColdHitAverage' },
        ),
        step(1 + cold / 100, [term('increased', 1 + cold / 100, { group: 'inc' })], {
          ...{ label: 'increases of cold', output: null },
        }),
      ],
    });
    expect(still(nothing(0), nothing(25))).toEqual({
      code: 'on-nothing',
      text: '"Life" of Deep Well (passive 4) bears on Cold hit, which is 0 here, because its "cold damage" is 0: nothing of 0 is 0',
    });

    expect(still({ steps }, { steps })).toEqual({
      code: 'not-in-formula',
      text: 'No line of the change carries a modifier of this formula. What did move, 1 outputs: TotalEHP',
    });

    // A line moved in a term that is not 0, and no step says where it went.
    expect(still({ steps }, { steps, lines: { flat: [ring(60)] } })).toEqual({
      code: 'no-reason-found',
      text: 'No reason found. Other outputs did move, 1: TotalEHP',
    });
  });

  it("has S41's reason when no output moved at all, and the formula's when S41 finds none", () => {
    expect(still({}, {}, {})?.code).toBe('same-as-now');
    const ringOn = { facts: { items: [worn('Ring 1', ['+40 to maximum Life'])] } };
    expect(still(capped(82), { ...capped(122), ...ringOn }, {})?.code).toBe('at-cap');
  });

  it('is not asked for a formula that is not proven', () => {
    const proof = {
      kind: 'listed',
      why: { code: 'does-not-add-up', text: '' },
      made: null,
    } as const;
    expect(still({ ...capped(82), proof }, { ...capped(122), proof })?.code).toBe(
      'no-reason-found',
    );
    expect(still({ proof }, { proof })?.text).toMatch(/of Path of Building's list for it/u);
  });

  it('has no reason when it moved, or when the two ends are two figures', () => {
    expect(still({}, { life: 1001 })).toBeNull();
    expect(still({}, { label: 'Another skill' })).toBeNull();
  });

  it('says the same against a held build as with the changes that made it', () => {
    const line = 'Projectiles have a warm glow';
    const item = worn('Ring 1', [line]);
    const after = endOf({
      facts: { items: [item] },
      notRead: [{ of: 'Doom Loop, Gold Ring', line, rest: 'a warm glow' }],
    });
    const ends = { before: endOf(), after };
    const notes = notesWith({
      notRead: [{ of: 'Doom Loop, Gold Ring', line }],
      touched: [{ kind: 'slot', slot: 'Ring 1' }],
    });
    const against = stillOf('poe2', ends, null);
    expect(against?.code).toBe('not-read');
    expect(against).toEqual(stillOf('poe2', ends, { notes, changes: [] }));
  });

  it('says the same of a condition that is not met', () => {
    const line = '25% increased Damage while on Low Life';
    const of = 'Doom Loop, Gold Ring';
    const idle = (name: string, slot: string): OffLine => ({
      ...{ modifier: 'Damage', reason: { code: 'condition-off', condition: 'Low Life' } },
      source: { kind: 'item', name, slots: [slot], lines: [line] },
    });
    const after = endOf({
      facts: { items: [worn('Ring 1', [line])] },
      // Ring 2 copies it: nothing of the change touched that one.
      off: [idle(of, 'Ring 1'), idle("Kalandra's Touch, Ring", 'Ring 2')],
    });
    const ends = { before: endOf(), after };
    const notes = notesWith({
      conditions: [{ of, line, modifier: 'Damage', condition: 'Low Life', countsNow: false }],
      touched: [{ kind: 'slot', slot: 'Ring 1' }],
    });

    expect(stillOf('poe2', ends, null)).toEqual({
      code: 'condition-off',
      text: `"${line}" of ${of} counts only under a condition: Low Life. The config does not count that as true`,
    });
    expect(stillOf('poe2', ends, null)).toEqual(stillOf('poe2', ends, { notes, changes: [] }));
  });
});

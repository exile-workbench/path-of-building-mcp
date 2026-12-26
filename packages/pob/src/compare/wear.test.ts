// @layer unit
// What the Squire lacks to wear an item: judged by his own level and attributes, never by the character's.
import { describe, expect, it } from 'vitest';
import { corpusState } from '../answers/answers.testkit.ts';
import { valueText } from '../answers/value.ts';
import { HIS_FACTS } from '../engine/squire-facts.testkit.ts';
import type { Tried } from './breaks.ts';
import { triedFrom, withSide, worn } from './compare.testkit.ts';
import { lossesOf } from './difference.ts';

const state = corpusState('p2-flameblast');
const requires = { level: 60, str: 0, dex: 130, int: 0 } as const;
const breaksIn = (tried: Tried): readonly string[] =>
  lossesOf('poe2', tried).losses.flatMap(({ breaks, what, from, to }) =>
    breaks && from !== null && to !== null
      ? [`${what}: ${valueText(from)} to ${valueText(to)}`]
      : [],
  );

describe('what a change puts on the Squire', () => {
  const staff = worn('Squire Weapon 1', [], { requires });
  const dex = { slot: 'Squire Weapon 1', what: 'dex', need: 127, have: 88 } as const;
  const side = (unmet: readonly (typeof dex)[], items: readonly (typeof staff)[]) =>
    withSide(state, {
      outputs: { 'Squire.Dex': unmet.length === 0 ? 130 : 88 },
      facts: { squire: { ...HIS_FACTS, unmet }, items },
    });
  const onHim = [{ kind: 'slot', slot: 'Squire Weapon 1' }] as const;

  it('is judged by his own attributes: named with the need and what he has', () => {
    const parts = lossesOf(
      'poe2',
      triedFrom(side([], []), side([dex], [staff]), { touched: onHim }),
    );
    expect(parts.wearable).toEqual({
      ok: false,
      missing: [{ what: 'dex', need: 127, have: 88 }],
    });
    expect(parts.losses[0]).toMatchObject({
      breaks: true,
      what: 'cannot be worn now: Doom Loop, Gold Ring (Squire Weapon 1) asks for Dexterity 127',
      to: { value: 88 },
    });
  });

  it('is fine where he meets it, though the character does not', () => {
    const parts = lossesOf('poe2', triedFrom(side([], []), side([], [staff]), { touched: onHim }));
    expect(parts.wearable).toEqual({ ok: true });
  });

  it('is no answer where his attributes are not known', () => {
    const unknown = withSide(side([], [staff]), {
      facts: { squire: { ...HIS_FACTS, level: null, attributes: null } },
    });
    expect(lossesOf('poe2', triedFrom(unknown, unknown, { touched: onHim })).wearable).toBeNull();
  });

  it('is broken for what he wears already by a change that takes the attribute off him', () => {
    const gloves = [{ kind: 'slot', slot: 'Squire Gloves' }] as const;
    const tried = triedFrom(side([], [staff]), side([dex], [staff]), { touched: gloves });
    expect(breaksIn(tried)).toEqual([
      'not enough Dexterity for Doom Loop, Gold Ring (Squire Weapon 1), which asks for 127: 130 to 88',
    ]);
    const before = triedFrom(side([dex], [staff]), side([dex], [staff]), { touched: gloves });
    expect(breaksIn(before)).toEqual([]);
  });
});

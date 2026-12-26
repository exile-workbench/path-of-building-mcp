// @layer unit
// S44 R21: the formula as a model reads it. What says nothing is folded by the form of the steps, and the data keeps it.
import { describe, expect, it } from 'vitest';
import { answerOf, endOf, step, term } from './ends.testkit.ts';
import type { ExplainedStep } from './explanation.ts';
import { FORMULA_LINES_PRINTED } from './limits.ts';
import { formulaText } from './text-formula.ts';

const rowsOf = (steps: readonly ExplainedStep[]): readonly string[] =>
  formulaText(answerOf(endOf({ steps })).numbers).rows.slice(2);
const named = (label: string, value: number) => term('number', value, { label });
const inner = { output: null } as const;

describe('the formula in words', () => {
  it('is one line when the steps only pass a number on or take it times 1', () => {
    const steps = [
      step(2110, [named('life with its increases', 2110)], { joined: 'lowest' }),
      step(
        2110,
        [named('flat life', 1867), term('increased', 1.13), term('more', 1), named('kept', 1)],
        { ...inner, label: 'life with its increases', before: 2109.7 },
      ),
      step(1867, [term('flat', 1867), named('share that is converted', 0)], {
        ...{ ...inner, label: 'flat life', joined: 'sum' },
      }),
      step(0, [term('flat', 0, { label: 'conversion' })], {
        ...{ ...inner, label: 'share that is converted', joined: 'sum' },
      }),
    ];

    expect(rowsOf(steps)).toEqual([
      '- Life: 2,110 = 1,867 flat maximum life x 1.13 (13% increased maximum life)',
      '- 3 of 4 steps are folded: they pass a number on, repeat a line above or lie deeper. The data (`--json`) holds them all',
    ]);
  });

  it('keeps a step a cap cuts or a rule fixes, whatever changes nothing around it', () => {
    const steps = [
      step(75, [named('resistance', 75), term('more', 1)]),
      step(75, [term('flat', 82), term('cap', 75, { label: 'highest' })], {
        ...{ ...inner, label: 'resistance', joined: 'sum', before: 82 },
      }),
    ];

    expect(rowsOf(steps)).toEqual([
      '- Life: 75 = 75 resistance',
      '- resistance: 75 = 82 flat maximum life, cut at the cap 75 highest',
    ]);
  });

  it('tells no step for a term of Path of Building that only has the name of one', () => {
    const own = term('number', 62, { label: 'Life', from: 'pob', ask: 'Weapon' });
    expect(rowsOf([step(62, [own])])).toEqual(['- Life: 62 = 62 Life [ask `Weapon`]']);
  });
});

/** One type of damage of one kind of hit: the half of a least and a most, then what the enemy lets through. */
const typeSteps = (
  type: string,
  hit: string,
  {
    base,
    through,
    crit,
  }: { readonly base: number; readonly through: number; readonly crit: number },
): readonly ExplainedStep[] => {
  const increased = term('increased', 2, { label: `${type} damage`, group: 'inc' });
  const bound = (word: string, size: number, more: number): ExplainedStep =>
    step(
      size * 2 * more,
      [
        ...[named(`${word} ${type} base`, size), increased],
        term('more', more, { label: `${word} ${type} damage`, group: word }),
      ],
      { ...inner, label: `${word} ${type} of ${hit}` },
    );
  const [least, most] = [bound('least', base, 0.5), bound('most', base * 3, 1.5)];
  const both = Number(least.value) + Number(most.value);
  return [
    step(
      (both / 2) * through * crit,
      [
        ...[named(`both ${type} of ${hit}`, both), named('half', 0.5)],
        ...[named('multiplier of a critical hit', crit)],
        named(`${type} the enemy lets through`, through),
      ],
      { ...inner, label: `${type} of ${hit}` },
    ),
    step(
      both,
      [least, most].map(({ label, value }) => named(label, Number(value))),
      { ...inner, label: `both ${type} of ${hit}`, joined: 'sum' },
    ),
    ...[least, most],
  ];
};

const hits = (
  coldThrough: number,
  isTold: (type: string) => boolean = () => true,
): readonly ExplainedStep[] => {
  const kinds = [
    { hit: 'a hit', crit: 1, through: 0.8, share: 0.75 },
    { hit: 'a critical hit', crit: 4, through: coldThrough, share: 0.25 },
  ].map(({ hit, crit, through, share }) => {
    const types = [
      ...(isTold('cold') ? [typeSteps('cold', hit, { base: 100, through, crit })] : []),
      ...(isTold('fire') ? [typeSteps('fire', hit, { base: 60, through: 0.5, crit })] : []),
    ];
    const value = types.reduce((sum, [first]) => sum + Number(first?.value), 0);
    const parts = types.flatMap(([first]) =>
      first === undefined ? [] : [named(first.label, Number(first.value))],
    );
    return {
      part: step(value * share, [named(`all of ${hit}`, value), named(`chance of ${hit}`, share)], {
        ...{ ...inner, label: `from ${hit}` },
      }),
      steps: [
        step(value, parts, { ...inner, label: `all of ${hit}`, joined: 'sum' }),
        ...types.flat(),
      ],
    };
  });
  const value = kinds.reduce((sum, { part }) => sum + Number(part.value), 0);
  return [
    step(
      value,
      kinds.map(({ part }) => named(part.label, Number(part.value))),
      { joined: 'sum' },
    ),
    ...kinds.flatMap(({ part, steps }) => [part, ...steps]),
  ];
};

describe('a hit and a critical hit of two types', () => {
  it('have one line a type, the least and the most in one, and the critical hit is told by the hit', () => {
    expect(rowsOf(hits(0.8))).toEqual([
      '- Life: 962.5 = 412.5 from a hit (43%, 550 all of a hit x 0.75 chance of a hit) + 550 from a critical hit (57%, 2,200 all of a critical hit x 0.25 chance of a critical hit)',
      '- all of a hit: 550 = 400 cold of a hit (73%) + 150 fire of a hit (27%)',
      '- all of a critical hit: 2,200 = 550 all of a hit x 4 multiplier of a critical hit',
      '- cold of a hit: 400 = the middle of 100 to 300 cold base x 2 (100% increased cold damage) x 0.5 to 1.5 (50% less to 50% more cold damage) x 0.8 cold the enemy lets through',
      '- fire of a hit: 150 = the middle of 60 to 180 fire base x 2 (100% increased fire damage) x 0.5 to 1.5 (50% less to 50% more fire damage) x 0.5 fire the enemy lets through',
      expect.stringMatching(/^- 16 of 21 steps are folded/u),
    ]);
  });

  it('keep the line of the sum when there is one type alone', () => {
    const rows = rowsOf(hits(0.8, (type) => type === 'cold'));
    expect(rows[0]).toContain('(43%, 400 all of a hit x 0.75 chance of a hit)');
    expect(rows.slice(1, 3)).toEqual([
      '- all of a hit: 400 = the middle of 100 to 300 cold base x 2 (100% increased cold damage) x 0.5 to 1.5 (50% less to 50% more cold damage) x 0.8 cold the enemy lets through',
      '- all of a critical hit: 1,600 = 400 all of a hit x 4 multiplier of a critical hit',
    ]);
  });

  it('names a factor of the critical hit that differs, with the type it belongs to', () => {
    expect(rowsOf(hits(0.9))[2]).toMatch(
      /^- all of a critical hit: [\d,]+, made as "all of a hit" x 4 multiplier of a critical hit, but for cold of a critical hit 0\.9 cold the enemy lets through in place of 0\.8 cold the enemy lets through$/u,
    );
  });
});

it('stops at so many lines, and what a cap cuts is told however deep it lies', () => {
  const depth = FORMULA_LINES_PRINTED + 5;
  const chain = Array.from({ length: depth }, (_, at) =>
    step(1000 - at, [named(`step ${String(at + 1)}`, 999 - at), term('flat', 1)], {
      ...{ ...inner, label: at === 0 ? 'Life' : `step ${String(at)}`, joined: 'sum' },
    }),
  );
  const last = step(1000 - depth, [term('flat', 5000), term('cap', 1000 - depth)], {
    ...{ ...inner, label: `step ${String(depth)}`, joined: 'sum', before: 5000 },
  });
  const rows = rowsOf([...chain, last]);

  expect(rows).toHaveLength(FORMULA_LINES_PRINTED + 1);
  expect(rows.at(-2)).toContain('cut at the cap');
  expect(rows.at(-1)).toMatch(/^- 6 of 19 steps are folded/u);
});

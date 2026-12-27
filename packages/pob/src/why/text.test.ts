// @layer unit
// What a model reads, in which order, and what is left out.
import { describe, expect, it } from 'vitest';
import { valueOf } from '../answers/value.ts';
import { pageOf } from '../commands/pages.ts';
import type { ReadLine } from '../engine/explain-request.ts';
import type { MeasuredRow, UnmeasuredRow } from '../measure/row.ts';
import { differenceOf } from './difference.ts';
import { answerOf, endOf, step, term } from './ends.testkit.ts';
import type { Explanation, Proof } from './explanation.ts';
import { FORMULA_LINES_PRINTED, LINES_PRINTED, SOURCES_PRINTED } from './limits.ts';
import { whyLines } from './text.ts';
import { fromPassive, readLine } from './why.testkit.ts';

const ring = (value: number, text: string | null = null): ReadLine =>
  readLine(value, 'Life', {
    source: {
      ...{ kind: 'item', name: 'Doom Loop', slots: ['Ring 1'] },
      lines: text === null ? [] : [text],
    },
  });
const passive = (id: number, value: number): ReadLine =>
  readLine(value, 'Life', { source: fromPassive(id, `Well ${String(id)}`) });

const textOf = (...asked: Parameters<typeof whyLines>): string => {
  const { head, rows, rest, foot } = whyLines(...asked);
  return [...head, ...rows, ...rest, ...foot].join('\n');
};

const LISTED: Proof = {
  kind: 'listed',
  why: { code: 'no-formula', text: 'there is no formula for it here' },
  made: null,
} as const;

/** Parts in the order of the sources, by hand: the proof calculates them. */
const withParts = (answer: ReturnType<typeof answerOf>, ...amounts: readonly number[]) => ({
  ...answer,
  numbers: {
    ...answer.numbers,
    sources: answer.numbers.sources.map((source, at) => {
      const amount = amounts[at];
      return amount === undefined
        ? source
        : { ...source, part: { amount, relative: amount / 1000 }, noPart: null };
    }),
  },
});

const measured = (): MeasuredRow => ({
  ...{ name: 'Ring 1 empty', changes: [], marks: [], path: null, points: null, pointsSpare: null },
  ...{
    reason: null,
    losses: [],
    gains: [],
    moved: [],
    wearable: null,
    carried: [],
    leftBehind: [],
  },
  ...{ notRead: [], zero: null, assumed: [], status: 'not-modelled', score: null },
  columns: [
    {
      ...{ stat: 'Life', label: 'Life', weight: 1, baseIsZero: false, relative: -0.2 },
      ...{ from: valueOf(1000), to: valueOf(800) },
    },
  ],
});

describe('a fixed or capped number', () => {
  it('says so in the first line after the value', () => {
    const rule = readLine(true, 'ChaosInoculation', {
      source: fromPassive(56349, 'Chaos Inoculation'),
    });
    const fixed = endOf({
      ...{ life: 1, settled: { kind: 'fixed', by: 'rule', value: 1 } },
      lines: { flat: [ring(60)], rule: [rule] },
      steps: [
        step(1, [term('flat', 60), term('fixed', 1, { label: 'Chaos Inoculation' })], {
          before: 60,
        }),
      ],
    });
    expect(whyLines(answerOf(fixed)).head.slice(0, 2)).toEqual([
      'Life: 1, Path of Building calls it Life',
      'Fixed at 1 by Chaos Inoculation (passive 56349): while that stands, no other line of it gives anything',
    ]);
    expect(whyLines(answerOf(fixed)).rows).toContain(
      '- Life: 1, fixed by Chaos Inoculation. Its lines alone: 60 flat maximum life = 60',
    );

    const capped = endOf({
      life: 75,
      settled: { kind: 'cap', before: 122, cap: 75, above: 47 },
    });
    const resistance = { output: 'FireResist', label: 'Fire resistance', unit: '%' } as const;
    expect(whyLines(answerOf(capped, resistance)).head.slice(0, 3)).toEqual([
      'Fire resistance: 75%, Path of Building calls it FireResist',
      'At its cap of 75%: the lines make 122%, 47 points lie above the cap and give nothing',
      'Proven: the formula below makes the number of Path of Building',
    ]);
    // A formula that does not make the number decides nothing.
    expect(whyLines(answerOf({ ...capped, proof: LISTED })).head[1]).toMatch(/^Not proven/u);
  });
});

describe('the formula', () => {
  it('keeps flat, increased, more and fixed apart and words a negative one as reduced or less', () => {
    const end = endOf({
      lines: { flat: [ring(60, '+60 to maximum Life')], inc: [passive(4, -10), ring(40)] },
      steps: [
        step(
          1000,
          [
            ...[term('flat', 1250), term('increased', 1.3), term('more', 1.2)],
            ...[term('increased', 0.9), term('more', 0.8)],
            term('number', 0.71, {
              ...{ label: 'what the enemy lets through', from: 'pob', ask: 'ColdEffMult' },
            }),
            term('cap', 9000, { label: 'highest life' }),
          ],
          { before: 1001.4 },
        ),
      ],
    });
    const { rows } = whyLines(answerOf(end));
    expect(rows).toContain(
      '- Life: 1,000 = 1,250 flat maximum life x 1.3 (30% increased maximum life) x 1.2 (20% more maximum life) x 0.9 (10% reduced maximum life) x 0.8 (20% less maximum life) x 0.71 what the enemy lets through [ask `ColdEffMult`], 1,001 before rounding and limits, under the cap 9,000 highest life',
    );
    const text = rows.join('\n');
    expect(text).toContain('  - +60 flat maximum life: "+60 to maximum Life"');
    expect(text).toContain('  - 40% increased maximum life');
    expect(text).toContain('  - 10% reduced maximum life');
  });
});

describe('part and worth', () => {
  it('stand in two blocks and never in one line', () => {
    const level = readLine(4, 'GemLevel', { source: ring(1).source });
    const end = endOf({ lines: { flat: [ring(60), passive(4, 5), passive(5, 90)] } });
    const answer = withParts(
      answerOf(end, {
        worth: [
          { source: 'Doom Loop (Ring 1)', row: measured() },
          { source: 'Well 4 (passive 4)', row: REFUSED },
        ],
      }),
      ...[200, 5, 90],
    );
    const feeding = answer.numbers.sources.map((source, at) =>
      at === 0
        ? { ...source, feeds: [{ output: 'GemLevel', amount: Number(level.value) }] }
        : source,
    );
    const whole = { ...answer, numbers: { ...answer.numbers, sources: feeding } };
    const { rows } = whyLines(whole, { notes: ['3 more are still measured'] });
    const lines = rows.flatMap((row) => row.split('\n'));
    const at = (start: string): number => lines.findIndex((line) => line.startsWith(start));

    expect(at('Measured without it')).toBeGreaterThan(-1);
    expect(at('In the formula')).toBeGreaterThan(at('Measured without it'));
    expect(lines[at('In the formula')]).toMatch(/calculated.*do not add up to the number/u);
    expect(lines.slice(at('Measured'), at('Measured') + 4)).toEqual([
      'Measured without it (the thing taken off and the whole build calculated again):',
      '- Doom Loop (Ring 1): Life: from 1,000 to 800, -200 (-20%)',
      '- Well 4 (passive 4): Well 4 given back: refused, it is granted (does-not-fit)',
      '- 3 more are still measured',
    ]);
    expect(lines).toContain('- Doom Loop (Ring 1): 200 (20% of the number) in the formula');
    expect(lines).toContain('- Doom Loop (Ring 1): +4 GemLevel');
    expect(lines).toContain('  - to take it off: [{"kind":"empty","slot":"Ring 1"}]');
    const order = lines.filter((line) => line.endsWith('in the formula'));
    expect(order.map((line) => Number(/: (\d+)/u.exec(line)?.[1]))).toEqual([200, 90, 5]);
    for (const line of lines) {
      expect(/in the formula/iu.test(line) && /measured without it/iu.test(line), line).toBe(false);
    }
  });
});

describe('what a reader would read twice', () => {
  const end = endOf({
    proof: LISTED,
    notRead: [
      { of: 'Sione', line: 'Gain 1 Wildshard', rest: 'Gain 1 Wildshard' },
      { of: 'Blood', line: '+10 Life gained on Kill', rest: 'gained' },
    ],
  });

  it('is said once: a line left out whole, a worth that moves nothing, one proof of two ends', () => {
    const row = measured();
    const still = row.columns.map((column) => ({ ...column, to: column.from }));
    const worth = [{ source: 'Wand', row: { ...row, columns: still } }];
    const moved: NonNullable<Explanation['moved']> = {
      ...{ ...differenceOf(end, end), still: null, row: null },
      ...{ labels: { before: 'Life', after: 'Life' }, before: end.value, after: end.value },
      proofs: { before: LISTED, after: LISTED },
    };
    const text = textOf(answerOf(end, { worth, moved }));

    expect(text).toContain('- "Gain 1 Wildshard" of Sione, left out: all of it');
    expect(text).toContain('- "+10 Life gained on Kill" of Blood, left out: "gained"');
    expect(text).toContain('- Wand: Life: 1,000, the same without it');
    expect(text.match(/Not proven: there is no formula for it here/gu)).toHaveLength(1);
    expect(text).toContain('\nBefore and after. Not proven: ');
  });

  it('is not said of every step a line moves: the terms of the printed formula come first', () => {
    const deep = Array.from({ length: FORMULA_LINES_PRINTED + 3 }, (_, at) => ({
      ...{ label: `deep ${String(at)}`, ask: null, before: 1, after: 2 },
    }));
    const moved: NonNullable<Explanation['moved']> = {
      ...{ came: [], gone: [], changed: [], still: null, row: null },
      ...{ labels: { before: 'Life', after: 'Life' }, before: valueOf(900), after: valueOf(1000) },
      proofs: { before: end.proof, after: end.proof },
      terms: [...deep, { label: 'life', ask: null, before: 900, after: 1000 }],
    };
    const steps = [step(1000, [term('number', 1000, { label: 'life' })])];
    const { rows } = whyLines(answerOf(endOf({ steps }), { moved }));
    const at = rows.indexOf('Terms of the formula that moved:');

    expect(rows[at + 1]).toBe('- life: from 900 to 1,000');
    expect(rows[at + 1 + FORMULA_LINES_PRINTED]).toBe(
      '- and 4 more terms that lie deeper, the data (`--json`) holds them',
    );
  });
});

const REFUSED: UnmeasuredRow = {
  ...{ name: 'Well 4 given back', changes: [], marks: [], status: 'refused', score: null },
  ...{ path: null, points: null, pointsSpare: null, columns: [], losses: [], gains: [] },
  ...{
    moved: [],
    wearable: null,
    carried: [],
    leftBehind: [],
    notRead: [],
    zero: null,
    assumed: [],
  },
  reason: { code: 'does-not-fit', message: 'it is granted' },
} as const;

describe('a listed answer', () => {
  it('says the lines are not proven to make the number', () => {
    const end = endOf({ proof: LISTED, lines: { flat: [ring(60)], inc: [passive(4, 40)] } });
    const answer = answerOf(end, { pobText: ['1,250 (base)', 'x 1.40 (increased)'] });
    const { head, rows } = whyLines(answer);
    expect(head[1]).toBe(
      "Not proven: there is no formula for it here. Path of Building's text and lines are below, these lines are not proven to make the number",
    );
    const text = rows.join('\n');
    expect(text).toContain(
      "Lines of flat maximum life, Path of Building's total is 100:\n- Doom Loop (Ring 1)\n  - +60 flat maximum life",
    );
    expect(text).toContain("Path of Building's own text of it:\n- 1,250 (base)");
    expect(text).not.toContain('in the formula');
  });
});

describe('a line read in part', () => {
  it('prints what was left out', () => {
    const of = 'Doom Loop, Gold Ring';
    const notRead = [
      { of, line: '20% increased Life and a warm glow', rest: 'and a warm glow' },
      { of, line: 'Historic', rest: 'Historic' },
    ];
    expect(whyLines(answerOf(endOf({ notRead }))).rows).toEqual([
      '',
      'What Path of Building did not read whole. Nobody knows which number it would move:',
      `- "20% increased Life and a warm glow" of ${of}, left out: "and a warm glow"`,
      '- no number is wrong without these: "Historic"',
    ]);
  });
});

describe('a long answer', () => {
  const many = Array.from({ length: SOURCES_PRINTED + 3 }, (_, at) => passive(at + 10, at + 1));
  const long = (): ReturnType<typeof whyLines> =>
    whyLines(
      withParts(
        answerOf(endOf({ lines: { flat: many, inc: [passive(10, -5)] } })),
        ...many.map((_, at) => at + 1),
      ),
    );

  it('counts what it leaves out, cuts between rows and goes on by page', () => {
    const { head, rows, rest, foot } = long();
    const sources = (some: readonly string[]) => some.filter((row) => row.startsWith('- Well'));
    expect([sources(rows).length, sources(rest).length]).toEqual([SOURCES_PRINTED, 3]);
    // The three smallest: 1 + 2 + 3 flat, and the one reduced line.
    expect(rows.at(-1)).toBe(
      '- left out here, 3 of 15 sources, on the last pages. Together: +6 flat maximum life; 5% reduced maximum life',
    );

    const wide = Array.from({ length: 12 }, () => rows).flat();
    const pages = [1, 2].map((page) => pageOf(wide, page, { name: 'why', head, foot }));
    // The basis stands once, behind the rows of the first page.
    const [first, second] = pages.map((page) => (page.ok ? page.value : []));
    expect(first?.slice(-foot.length - 1, -1)).toEqual(foot);
    expect(second).not.toContain(foot[1]);
    const own = /^(?:Page |\d+ more rows? follows?: |What these numbers stand on: `page` 1 )/u;
    for (const page of pages) {
      expect(page.ok && page.value.join('\n').length <= 12_000).toBe(true);
      expect(page.ok && page.value[1]).toBe(head[0]);
      expect(
        page.ok &&
          page.value.every((row) => [...head, ...rows, ...foot].includes(row) || own.test(row)),
      ).toBe(true);
    }
  });

  it('prints so many lines of a source and counts the others', () => {
    const lines = Array.from({ length: LINES_PRINTED + 2 }, (_, at) => ring(at + 1));
    expect(textOf(answerOf(endOf({ lines: { flat: lines } })))).toContain(
      '  - +3 flat maximum life\n  - and 2 more lines, the data holds them',
    );
  });
});

describe('an answer about a move', () => {
  const movedOf = (was: Parameters<typeof endOf>[0], is: Parameters<typeof endOf>[0]) => {
    const [before, after] = [endOf(was), endOf(is)];
    const moved: NonNullable<Explanation['moved']> = {
      ...differenceOf(before, after),
      ...{ labels: { before: before.label, after: after.label }, before: before.value },
      ...{ after: after.value, proofs: { before: before.proof, after: after.proof } },
      ...{ still: null, row: null },
    };
    return { after, moved };
  };

  it('gives both values first, then what moved and nothing that stayed', () => {
    const steps = (flat: number, enemy: number) => [
      step(1000, [
        term('flat', flat),
        term('number', enemy, { label: 'what the enemy lets through', ask: 'ColdEffMult' }),
      ]),
    ];
    const { after, moved } = movedOf(
      { steps: steps(80, 0.4), lines: { flat: [ring(60, '+60 to maximum Life'), passive(4, 20)] } },
      { life: 900, steps: steps(27, 0.5), lines: { flat: [passive(4, 25), passive(5, 2)] } },
    );
    const { head, rows } = whyLines(answerOf(after, { moved }));
    expect(head.slice(0, 2)).toEqual([
      'Life: from 1,000 to 900, -100 (-10%)',
      'Proven at both ends: the formula makes both numbers of Path of Building',
    ]);
    const text = rows.join('\n');
    expect(text).toContain('Lines that came:\n- Well 5 (passive 5): +2 flat maximum life');
    expect(text).toContain(
      'Lines that went:\n- Doom Loop (Ring 1): +60 flat maximum life: "+60 to maximum Life"',
    );
    expect(text).toContain(
      'Lines that changed size:\n- Well 4 (passive 4): from +20 flat maximum life to +25 flat maximum life',
    );
    expect(text).toContain(
      '- what the enemy lets through: from 0.4 to 0.5, ask `ColdEffMult` next',
    );
    expect(text).not.toContain('In the formula');
  });

  it('says why it stands still before all else, and which end is not proven', () => {
    const { after, moved } = movedOf({ proof: LISTED }, {});
    const still = { code: 'condition-off', text: 'it counts only on low life' } as const;
    expect(whyLines(answerOf(after, { moved: { ...moved, still } })).head.slice(0, 4)).toEqual([
      'Life: 1,000, the same before and after',
      'Why it stands still: it counts only on low life',
      expect.stringMatching(/^Before\. Not proven/u),
      expect.stringMatching(/^After\. Proven/u),
    ]);
  });

  it('names the terms that carry the difference when no line moved, and two skills as two figures', () => {
    const steps = (enemy: number) => [
      step(1, [term('number', enemy, { label: 'uses per second', ask: 'Speed' })]),
    ];
    const { after, moved } = movedOf(
      { label: 'Flameblast', steps: steps(2) },
      { label: 'Ice Crash', life: 900, steps: steps(3) },
    );
    const { head, rows } = whyLines(answerOf(after, { moved }));
    expect(head[0]).toBe('Flameblast: 1,000, now Ice Crash: 900, two figures that do not compare');
    expect(rows.join('\n')).toMatch(/^No line of this number came.*whole difference/mu);
  });
});

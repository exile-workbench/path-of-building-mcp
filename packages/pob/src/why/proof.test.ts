// @layer unit. S44 R7 to R9, R11, AC3, AC5, AC15, AC30: a formula is believed only where the lines, the divided terms and the steps all agree with PoB.
import { describe, expect, it } from 'vitest';
import type { ReadGroup, ReadLine } from '../engine/explain-request.ts';
import type { FoundSource } from './explanation.ts';
import type { Formula, Question } from './formula.ts';
import { handQuestion, RING_FLAT } from './hand-formula.testkit.ts';
import { partsOf } from './parts.ts';
import { proofOf } from './proof.ts';
import type { Proven } from './proof.ts';
import { readGroup, readLine, readValues } from './why.testkit.ts';

const OFF = { kind: 'empty', slot: 'Ring 1' } as const;
const RING: FoundSource = {
  ...{ kind: 'item', name: 'Doom Loop', where: 'Ring 1', lines: [], feeds: [] },
  ...{ change: [OFF], asked: [OFF], noChange: null },
} as const;
/** The code and the words of an answer that is only listed. */
const faultOf = (question: Question): string => {
  const { proof } = proofOf(question);
  return proof.kind === 'listed' ? `${proof.why.code}: ${proof.why.text}` : proof.kind;
};
/** What the ring is given. */
const ringPart = (question: Question): object | null =>
  partsOf(question, [{ source: RING, read: [RING_FLAT] }])[0]?.part ?? null;

describe('the proof', () => {
  it('is rebuilt when the formula makes the number, and names what it took as it is', () => {
    const { proof, steps, settled, groups } = proofOf(handQuestion('Pool'));

    expect(proof).toEqual({ kind: 'rebuilt', takenAsIs: [] });
    expect(settled).toBeNull();
    expect(steps).toEqual([
      {
        ...{ output: 'Pool', label: 'Pool', value: 154, before: 154, joined: 'sum' },
        terms: [
          {
            ...{ label: 'Pool before the cap', kind: 'number', value: 154 },
            ...{ group: null, ask: 'PoolTotal', from: 'lines' },
          },
          {
            ...{ label: 'highest pool', kind: 'cap', value: 1000 },
            ...{ group: null, ask: 'PoolMax', from: 'pob' },
          },
        ],
      },
      {
        ...{ output: 'PoolTotal', label: 'Pool before the cap', value: 154 },
        ...{ before: 154, joined: 'product' },
        terms: [
          ...[
            ['flat', 'flat', 100, 'flat'] as const,
            ['increased', 'increased', 1.4, 'inc'] as const,
            ['more', 'more', 1.1, 'more'] as const,
          ].map(([label, kind, value, group]) => ({
            ...{ label, kind, value, group, ask: null, from: 'lines' },
          })),
        ],
      },
    ]);
    expect(groups.map(({ id, kind, total }) => [id, kind, total])).toEqual([
      ['flat', 'flat', 100],
      ['inc', 'increased', 40],
      ['more', 'more', 1.1],
      ['rule', 'fixed', false],
      ['level', 'flat', 4],
    ]);
  });

  it('is lines-missing with both numbers when the lines do not make the total', () => {
    const question = handQuestion('Pool', { flatTotal: 130 });

    expect(proofOf(question).proof).toEqual({
      kind: 'listed',
      why: {
        code: 'lines-missing',
        text: 'the lines of "flat pool" make 100, Path of Building says 130',
      },
      made: 154,
    });
    expect(ringPart(question)).toBeNull();
  });

  it('is lines-missing for a group PoB failed on, one that was not read and one that only feeds', () => {
    const { read } = handQuestion('Pool').end;
    const withLevel = (level: ReadGroup): string => {
      const groups = [...read.groups.filter(({ id }) => id !== 'level'), level];
      return faultOf(handQuestion('Pool', { read: { ...read, groups } }));
    };

    expect(withLevel({ id: 'level', type: 'BASE', failed: 'a nil value' })).toBe(
      'lines-missing: "gem levels" was not read, Path of Building raised an error: a nil value',
    );
    expect(withLevel(readGroup('other', 'BASE', { total: 0 }))).toBe(
      'lines-missing: "gem levels" was not read',
    );
    expect(withLevel(readGroup('level', 'BASE', { total: 4 }))).toBe(
      'lines-missing: the lines of "gem levels" make 0, Path of Building says 4',
    );
  });

  it("prints what the parts make and PoB's number and gives no part when they differ", () => {
    const question = handQuestion('PoolTotal', { outputs: { PoolTotal: 0 } });
    const { proof, steps, groups, settled } = proofOf(question);

    expect(proof).toEqual({
      kind: 'listed',
      why: {
        code: 'does-not-add-up',
        text: 'the parts of "Pool before the cap" make 154, Path of Building shows 0, a difference of -154',
      },
      made: 154,
    });
    expect(ringPart(question)).toBeNull();
    expect([steps.length, groups.length, settled]).toEqual([1, 5, null]);
  });

  it('tells two numbers apart that would be printed alike, and takes 1e-9 for equal', () => {
    const near = handQuestion('PoolTotal', { outputs: { PoolTotal: 154.001 } });
    const same = handQuestion('PoolTotal', { outputs: { PoolTotal: 154 + 1e-8 } });

    expect(faultOf(near)).toContain('make 154, Path of Building shows 154.001');
    expect(faultOf(same)).toBe('rebuilt');
  });

  it('holds every step that PoB shows a number for, not the asked one alone', () => {
    const question = handQuestion('Pool', {
      outputs: { Pool: 120, PoolTotal: 200, PoolMax: 120 },
    });

    expect(faultOf(question)).toContain('"Pool before the cap" make 154');
    expect(proofOf(question).proof).toMatchObject({ made: 120 });
  });

  it('is does-not-add-up with nothing made when PoB holds no number for a term', () => {
    const { proof, steps } = proofOf(handQuestion('Pool', { outputs: { PoolMax: 'none' } }));

    expect(proof).toEqual({
      kind: 'listed',
      why: {
        code: 'does-not-add-up',
        text: 'the formula needs "the limits of Pool" for "Pool", and Path of Building holds no number for it here',
      },
      made: null,
    });
    expect(steps).toEqual([]);
  });

  it.each([
    [Infinity, 'its value is infinite, so no formula can be held against it'],
    [-Infinity, 'its value is minus infinite, so no formula can be held against it'],
    [Number.NaN, 'its value is not computed here, so no formula can be held against it'],
  ])('gives no part to an infinite value or one that is no number: %d', (shown, text) => {
    const question = handQuestion('Pool', { outputs: { Pool: shown } });

    expect(proofOf(question).proof).toEqual({
      ...{ kind: 'listed', why: { code: 'no-number', text }, made: null },
    });
    expect(ringPart(question)).toBeNull();
  });

  it('is nothing for an output that is a word', () => {
    const question = handQuestion('Pool', { outputs: { Pool: 'None' } });

    expect(proofOf(question).proof).toEqual({
      ...{ kind: 'nothing', why: 'it is a word or a yes or no, not a number' },
    });
    expect(ringPart(question)).toBeNull();
  });
});

describe('a number that its lines do not decide', () => {
  it('is told as capped, with the sum before the cap and what lies above it', () => {
    const question = handQuestion('Pool', { outputs: { Pool: 120, PoolMax: 120 } });

    expect(proofOf(question).settled).toEqual({ kind: 'cap', before: 154, cap: 120, above: 34 });
  });

  it('is told as fixed by its group, with the fixed value among the terms', () => {
    const rule = readLine(true, 'Rule');
    const question = handQuestion('PoolTotal', { outputs: { PoolTotal: 1 }, rule });
    const { settled, steps, proof } = proofOf(question);

    expect(proof.kind).toBe('rebuilt');
    expect(settled).toEqual({ kind: 'fixed', by: 'rule', value: 1 });
    expect(steps[0]?.terms.at(-1)).toEqual({
      ...{ label: 'the rule', kind: 'fixed', value: 1 },
      ...{ group: 'rule', ask: null, from: 'lines' },
    });
  });
});

const printed = { breakdown: 'Hit', line: /^x (\d+(?:\.\d+)?) \(effective/u, silent: 1 } as const;
const HIT = {
  outputs: ['HitAverage'],
  asks: { groups: [], values: [], breakdowns: ['Hit'] },
  steps: [
    {
      ...{ id: 'hit', output: 'HitAverage', label: 'Hit', joined: 'product' },
      terms: [
        { label: 'base', from: 'output', output: 'Base', use: 'amount' },
        { label: 'what the enemy lets through', from: 'divided', printed },
      ],
    },
  ],
  feeds: [],
} as const satisfies Formula;

/** 200 of base, and what PoB shows and prints of the hit. */
const hit = (shown: number, text: readonly string[]): Question => ({
  ...{ formula: HIT, output: 'HitAverage' },
  end: {
    outputs: new Map([
      ['Base', 200],
      ['HitAverage', shown],
    ]),
    read: readValues({ breakdowns: [{ name: 'Hit', text, groups: [], otherTypes: 0 }] }),
  },
});

describe('a divided term', () => {
  it("is held against the figure in PoB's text and falls to listed when they differ", () => {
    const right = proofOf(hit(310.26, ['200 (base)', 'x 1.551 (effective DPS modifier)']));
    const wrong = hit(310.26, ['200 (base)', 'x 1.552 (effective DPS modifier)']);

    expect(right.proof).toEqual({
      ...{ kind: 'rebuilt', takenAsIs: ['base', 'what the enemy lets through'] },
    });
    expect(right.steps[0]?.terms[1]).toMatchObject({ from: 'divided', kind: 'number', ask: null });
    expect(faultOf(wrong)).toMatch(/^does-not-add-up: .* text shows 1\.552$/u);
  });

  it.each([
    ['no line of it, and the figure is 1', 200, ['200 (base)'], 'rebuilt'],
    ['no line of it, and the figure is another', 210, ['200 (base)'], 'listed'],
    ['no text at all', 200, [], 'listed'],
    ['a figure, and no damage for it to work on', 0, ['x 1.551 (effective'], 'rebuilt'],
    ['another figure beyond the printed decimals', 310.5, ['x 1.551 (effective'], 'listed'],
  ] as const)('with %s: PoB shows %d', (...[, shown, text, kind]) => {
    const { end, ...question } = hit(shown, text);
    const outputs = new Map([...end.outputs, ['Base', shown === 0 ? 0 : 200]]);
    expect(proofOf({ ...question, end: { ...end, outputs } }).proof.kind).toBe(kind);
  });
});

describe('a number PoB holds outside its plain outputs', () => {
  const base = { label: 'base', from: 'output', output: 'Base', use: 'amount' } as const;
  const through = { label: 'what the enemy lets through', from: 'divided', printed } as const;
  const asked = (terms: Formula['steps'][number]['terms']): Question => {
    const { end, output } = hit(310.26, ['x 1.551 (effective']);
    const hand = { id: 'hand', output: null, heldAs: 'hand hit', label: 'Hand' } as const;
    const formula: Formula = {
      ...HIT,
      steps: [
        {
          ...{ id: 'shown', output, label: 'Hits', joined: 'sum' },
          terms: [{ label: 'hand', from: 'step', step: 'hand', use: 'amount' }],
        },
        { ...hand, joined: 'product', terms },
      ],
    };
    const read = { ...end.read, values: new Map([['hand hit', 310.26]]) };
    return { formula, output, end: { ...end, read } };
  };

  it('is what its step is divided by', () => {
    const { proof, steps } = proofOf(asked([base, through]));

    expect(proof.kind).toBe('rebuilt');
    expect(steps[1]?.terms[1]).toMatchObject({ from: 'divided', value: 1.5513 });
  });

  it('is held against its step as an output is', () => {
    const { end, ...rest } = asked([base]);
    const outputs = new Map([
      ['Base', 200],
      ['HitAverage', 200],
    ]);

    expect(faultOf({ ...rest, end: { ...end, outputs } })).toContain(
      '"Hand" make 200, Path of Building shows 310.26',
    );
  });
});

describe('a sum', () => {
  const product = (name: string): Formula['steps'][number] => ({
    ...{ id: name, output: null, label: name, joined: 'product' },
    terms: [{ label: `${name} base`, from: 'output', output: name, use: 'amount' }],
  });
  const formula: Formula = {
    ...{ outputs: ['Total'], asks: { groups: [], values: [], breakdowns: [] }, feeds: [] },
    steps: [
      {
        ...{ id: 'total', output: 'Total', label: 'Total', joined: 'sum' },
        terms: ['Cold', 'Fire'].map((name) => ({
          ...{ label: name, from: 'step', step: name, use: 'amount' },
        })),
      },
      ...['Cold', 'Fire'].map(product),
    ],
  };
  const told = (cold: number): readonly (readonly [string, number])[] => {
    const outputs = new Map(Object.entries({ Total: cold, Cold: cold, Fire: 0 }));
    const { steps } = proofOf({ formula, output: 'Total', end: { outputs, read: readValues() } });
    return steps.map(({ label, terms }) => [label, terms.length]);
  };

  it('is told without the terms that are 0 and the steps only they lead to', () => {
    expect(told(5)).toEqual([
      ['Total', 1],
      ['Cold', 1],
    ]);
  });

  it('keeps them all when all are 0', () => {
    expect(told(0)).toEqual([
      ['Total', 2],
      ['Cold', 1],
      ['Fire', 1],
    ]);
  });
});

describe('a step with another way', () => {
  const group = { store: 'character', under: { set: 'none' }, label: 'a floor' } as const;
  const formula: Formula = {
    ...{ outputs: ['Speed'], feeds: [] },
    asks: {
      ...{ values: [], breakdowns: [] },
      groups: [{ ...group, id: 'floor', type: 'FLAG', names: ['Floor'] }],
    },
    steps: [
      {
        ...{ id: 'speed', output: 'Speed', label: 'Speed', joined: 'product' },
        terms: [{ label: 'own', from: 'output', output: 'Own', use: 'amount' }],
        instead: {
          ...{ group: 'floor', joined: 'highest' },
          terms: [
            { label: 'own', from: 'output', output: 'Own', use: 'amount' },
            { label: 'the floor', from: 'number', number: 1 },
          ],
        },
      },
    ],
  };
  const speed = (lines: readonly ReadLine[], shown: number): Proven => {
    const read = readValues({
      groups: [readGroup('floor', 'FLAG', { total: lines.length > 0, lines })],
    });
    const outputs = new Map(Object.entries({ Speed: shown, Own: 0.4 }));
    return proofOf({ formula, output: 'Speed', end: { outputs, read } });
  };

  it('takes it while the rule is on, and its own terms while it is off', () => {
    const [on, off] = [speed([readLine(true, 'Floor')], 1), speed([], 0.4)];

    expect([on.proof.kind, off.proof.kind]).toEqual(['rebuilt', 'rebuilt']);
    expect([on.steps[0]?.joined, off.steps[0]?.joined]).toEqual(['highest', 'product']);
    expect(on.groups.map(({ id }) => id)).toEqual(['floor']);
  });
});

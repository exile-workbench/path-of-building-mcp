// @layer unit. S40 T4.2: what counts as moved at the edges of a number: infinite, minus infinite, not a number, and the last digits of a sum.
import { describe, expect, it } from 'vitest';
import { valueOf } from '../answers/value.ts';
import type { AnswerRow } from '../answers/value.ts';
import { headlineFigures, movedFigures, movedText, otherMoved } from './moved.ts';

const movedOf = (from: number, to: number): readonly string[] =>
  otherMoved(new Map([['Output', from]]), new Map([['Output', to]]), []);

const figureText = (from: number, to: number): readonly string[] => {
  const side = (value: number) => {
    const row: AnswerRow = {
      ...{ name: 'Output', label: 'Hit', value: valueOf(value), unit: '', notes: [] },
    };
    return {
      headline: { warnings: [], sections: [{ title: 'Hits', rows: [row], atZero: [] }] },
      ...{ outputs: new Map([['Output', value]]), skill: 'Arc' },
    };
  };
  const figures = headlineFigures(side(from), side(to), (outputs, name) =>
    valueOf(outputs.get(name)),
  );
  return movedFigures(figures).map((figure) => `${figure.direction}: ${movedText(figure)}`);
};

describe('a number at its edges', () => {
  it.each([
    [5, Infinity, 'better: Hit: from 5 to infinite'],
    [Infinity, 5, 'worse: Hit: from infinite to 5'],
    [5, -Infinity, 'worse: Hit: from 5 to minus infinite'],
    [-Infinity, 5, 'better: Hit: from minus infinite to 5'],
    [-Infinity, Infinity, 'better: Hit: from minus infinite to infinite'],
    [5, Number.NaN, 'not comparable: Hit: from 5 to not computed here'],
    [Number.NaN, 5, 'not comparable: Hit: from not computed here to 5'],
    [Infinity, Number.NaN, 'not comparable: Hit: from infinite to not computed here'],
    [Number.NaN, Infinity, 'not comparable: Hit: from not computed here to infinite'],
  ])('moves from %d to %d, with no percent', (from, to, text) => {
    expect(figureText(from, to)).toEqual([text]);
    expect(movedOf(from, to)).toEqual(['Output']);
  });

  it.each([Infinity, -Infinity, Number.NaN, 5, 0])('stays at %d', (value) => {
    expect(movedOf(value, value)).toEqual([]);
    expect(figureText(value, value)).toEqual([]);
  });

  it('the last digits of a sum are no move, a real step is', () => {
    expect(movedOf(0.1 + 0.2, 0.3)).toEqual([]);
    expect(movedOf(5, 6)).toEqual(['Output']);
  });
});

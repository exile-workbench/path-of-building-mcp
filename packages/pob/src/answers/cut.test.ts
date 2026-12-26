// @layer unit
// A long answer is cut between rows and says how much is left (R17).
import { describe, expect, it } from 'vitest';
import { TEXT_LIMIT, cutRows } from './cut.ts';

const HOW = 'run `show` with part items';
// 119 rows of 99 characters with their line ends and a last one of 100: 12,000 characters.
const exactRows = (): readonly string[] =>
  Array.from({ length: 120 }, (_, at) =>
    `row ${String(at).padStart(3, '0')} `.padEnd(at === 119 ? 100 : 99, '.'),
  );

describe('a text answer', () => {
  it('of exactly 12,000 characters is whole', () => {
    const exact = exactRows();
    const text = cutRows(exact, TEXT_LIMIT, HOW);

    expect(text).toHaveLength(12_000);
    expect(text).toBe(exact.join('\n'));
  });

  it('one character over is cut between rows and names the rest', () => {
    const over = [...exactRows().slice(0, -1), 'x'.repeat(101)];
    const text = cutRows(over, TEXT_LIMIT, HOW);
    const lines = text.split('\n');

    expect(text.length).toBeLessThanOrEqual(TEXT_LIMIT);
    expect(lines.slice(0, -1)).toEqual(over.slice(0, 119));
    expect(lines.at(-1)).toBe(
      'Cut for size, rows left out: 1 of 120. To see them: run `show` with part items',
    );
  });

  it('whose first row alone is too long holds no half of it', () => {
    expect(cutRows(['y'.repeat(300), 'short'], 200, HOW)).toBe(
      'Cut for size, rows left out: 2 of 2. To see them: run `show` with part items',
    );
  });

  it.each([100, 150, 199, 200, 201, 299, 5000])('never passes a limit of %d', (limit) => {
    expect(cutRows(exactRows(), limit, HOW).length).toBeLessThanOrEqual(limit);
  });
});

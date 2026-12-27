// @layer unit. A long list in pages: which page this is stands first, what follows stands last, the basis stands once.
import { describe, expect, it } from 'vitest';
import { TEXT_LIMIT } from '../answers/cut.ts';
import { pageOf, placedPage } from './pages.ts';

const FOOT = ['', 'What these numbers stand on:', 'Game: Path of Exile 2'] as const;
const NOTE = 'WARNING: the file changed';

const rowsOf = (count: number, length = 100): readonly string[] =>
  Array.from({ length: count }, (_, at) => `row ${String(at + 1)} `.padEnd(length, '.'));

const shown = (
  rows: readonly string[],
  page: number | undefined,
  over: Partial<Parameters<typeof pageOf>[2]> = {},
): readonly string[] => {
  const done = pageOf(rows, page, { name: 'show', ...over });
  return done.ok ? done.value : [`${done.error.message} ${done.error.hint ?? ''}`];
};

const rowsIn = (page: readonly string[]): readonly string[] =>
  page.filter((row) => row.startsWith('row '));

describe('a list in pages', () => {
  it('that fits in one answer has no page line and its foot last', () => {
    expect(shown(['row 1'], undefined, { head: [NOTE], foot: FOOT })).toEqual([
      NOTE,
      'row 1',
      ...FOOT,
    ]);
  });

  it('says first which rows these are, and last how many follow and how they are had', () => {
    const page = shown(rowsOf(150), 1, { head: [NOTE], foot: FOOT });
    const held = rowsIn(page).length;

    expect(page.slice(0, 2)).toEqual([
      `Page 1 of 2, rows 1 to ${String(held)} of 150: the same \`show\` call with \`page\` 2 shows the next ones`,
      NOTE,
    ]);
    expect(page.at(-1)).toBe(
      `${String(150 - held)} more rows follow: the same \`show\` call with \`page\` 2 shows the next ones`,
    );
  });

  it('holds every row once, and the foot on the first page behind its rows', () => {
    const rows = rowsOf(150);
    const [first = [], second = []] = [1, 2].map((page) => shown(rows, page, { foot: FOOT }));

    expect([...rowsIn(first), ...rowsIn(second)]).toEqual(rows);
    expect(first.slice(-4, -1)).toEqual(FOOT);
    expect(second.at(-1)).toBe('What these numbers stand on: `page` 1 says it');
    expect(second).not.toContain(FOOT[2]);
    expect(first.join('\n').length).toBeLessThanOrEqual(TEXT_LIMIT);
    expect(second.join('\n').length).toBeLessThanOrEqual(TEXT_LIMIT);
  });

  it('takes another call for the rest, so many rows a page, and other lines above the later ones', () => {
    const over = { again: '`run` with `run_id` r1 and', perPage: 2, head: ['best'], later: [] };

    expect(shown(rowsOf(5, 6), 2, over)).toEqual([
      'Page 2 of 3, rows 3 to 4 of 5: `run` with `run_id` r1 and `page` 3 shows the next ones',
      'row 3 ',
      'row 4 ',
      '1 more row follows: `run` with `run_id` r1 and `page` 3 shows the next ones',
    ]);
    expect(shown(rowsOf(5, 6), 3, over)).toEqual([
      'Page 3 of 3, rows 5 to 5 of 5: it is the last one',
      'row 5 ',
    ]);
    expect(placedPage(rowsOf(5, 6), 2, { name: 'rank', ...over })).toMatchObject({
      value: { page: 2, pages: 3, before: 2 },
    });
  });

  it('refuses a page it has not and names those it has', () => {
    expect(shown(rowsOf(150), 3)).toEqual([
      '`show` has no page 3 here, the list has 2. `page` 1 to 2',
    ]);
  });

  it('leaves a row too long beside the foot to the next page, and never passes the size', () => {
    const foot = [...FOOT, 'b'.repeat(6000)];
    const rows = ['row 1 '.padEnd(8000, '.'), 'row 2 '.padEnd(20_000, '.')];
    const [first = [], second = [], third = []] = [1, 2, 3].map((page) =>
      shown(rows, page, { foot }),
    );

    expect(first[0]).toMatch(/^Page 1 of 3, none of the 2 rows fits here: /u);
    expect(first.slice(1, -1)).toEqual(foot);
    expect(second).toContain(rows[0]);
    expect(third[1]).toMatch(/^row 2 .* \[cut for size, \d+ characters more\]$/u);
    for (const page of [first, second, third]) {
      expect(page.join('\n').length).toBeLessThanOrEqual(TEXT_LIMIT);
    }
  });

  it('cuts what stands above the rows before the foot, and says so', () => {
    const page = shown(rowsOf(3), 1, { head: rowsOf(200).map((row) => `x${row}`), foot: FOOT });

    expect(page.join('\n')).toMatch(/Cut for size, rows left out: \d+ of 200/u);
    expect(page.slice(-6)).toEqual([...rowsOf(3), ...FOOT]);
    expect(page.join('\n').length).toBeLessThanOrEqual(TEXT_LIMIT);
  });
});

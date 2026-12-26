// A list longer than one answer in pages (S40 R17, T1.5): whole rows, with how many there are and the argument that shows the next ones.
import type { Result } from '@exile-workbench/contracts';
import { z } from 'zod';
import type { Refusal } from '../answers/answer.ts';
import { TEXT_LIMIT } from '../answers/cut.ts';
import { refuse } from './command.ts';

// Room for the line that says which page this is.
const PAGE_SIZE = TEXT_LIMIT - 200;

export const pageArgument = (): z.ZodOptional<z.ZodInt> =>
  z.int().min(1).max(10_000).optional().describe('Which page of a long list, from 1. Absent = 1');

const pagesOf = (rows: readonly string[], size: number): readonly (readonly string[])[] => {
  const pages: string[][] = [];
  let room = 0;
  for (const row of rows) {
    const last = pages.at(-1);
    if (last === undefined || row.length + 1 > room) {
      pages.push([row]);
      room = size - row.length - 1;
    } else {
      last.push(row);
      room -= row.length + 1;
    }
  }
  return pages;
};

/** The rows of page `page`, all of them when they fit in one. `head` and `foot` stand on every page, `rest` starts on a page of its own behind `rows`. */
export const pageOf = (
  rows: readonly string[],
  page: number | undefined,
  {
    name,
    head = [],
    rest = [],
    foot = [],
  }: {
    readonly name: string;
    readonly head?: readonly string[];
    readonly rest?: readonly string[];
    readonly foot?: readonly string[];
  },
): Result<readonly string[], Refusal> => {
  const asked = page ?? 1;
  const taken = [...head, ...foot].reduce((size, row) => size + row.length + 1, 0);
  const size = PAGE_SIZE - taken;
  const whole = [...pagesOf(rows, size), ...pagesOf(rest, size)];
  // A head with nothing under it is an answer too.
  const pages = whole.length === 0 ? [[]] : whole;
  const shown = pages[asked - 1];
  if (shown === undefined) {
    return refuse(
      'bad-arguments',
      `\`${name}\` has no page ${String(asked)} here, the list has ${String(pages.length)}.`,
      `\`page\` 1 to ${String(pages.length)}`,
    );
  }
  const before = pages.slice(0, asked - 1).flat().length;
  const next =
    asked === pages.length
      ? 'it is the last one'
      : `the same \`${name}\` call with \`page\` ${String(asked + 1)} shows the next ones`;
  const where = `Page ${String(asked)} of ${String(pages.length)}, lines ${String(before + 1)} to ${String(before + shown.length)} of ${String(rows.length + rest.length)}: ${next}`;
  return { ok: true, value: [...head, ...(pages.length === 1 ? [] : [where]), ...shown, ...foot] };
};

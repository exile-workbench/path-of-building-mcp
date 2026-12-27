// A list longer than one answer in pages: whole rows, first which of them these are, last how many follow and the argument that shows them.
import type { Result } from '@exile-workbench/contracts';
import { z } from 'zod';
import type { Refusal } from '../answers/answer.ts';
import { cutRows, TEXT_LIMIT } from '../answers/cut.ts';
import { refuse } from './command.ts';

/** Room for the lines a page has of its own, but for the call they name twice: which page it is, what follows, where the foot stands. */
const OWN_WORDS = 200;
/** What a long head leaves to the rows. */
const LEAST_ROOM = 2000;
/** Room for the words of a row that is cut. */
const CUT_WORDS = 60;

export const pageArgument = (): z.ZodOptional<z.ZodInt> =>
  z.int().min(1).max(10_000).optional().describe('Which page of a long list, from 1. Absent = 1');

type Layout = {
  /** The command, as a refusal calls it. */
  readonly name: string;
  /** The call that takes `page` for the next rows. Absent = the same call of the command. */
  readonly again?: string;
  /** Above the rows, on every page unless `later` is given. */
  readonly head?: readonly string[];
  /** Above the rows of every page but the first. */
  readonly later?: readonly string[];
  /** Rows that start on a page of their own behind the others. */
  readonly rest?: readonly string[];
  /** What the numbers stand on: once, on the first page behind its rows. Rows give way to it. */
  readonly foot?: readonly string[];
  /** The most rows of a page. Absent = as many as fit. */
  readonly perPage?: number;
};

type Room = { readonly first: number; readonly later: number; readonly perPage: number };

const sizeOf = (rows: readonly string[]): number =>
  rows.reduce((size, row) => size + row.length + 1, 0);

/** A row that is too long for a page of its own loses its end and says so. */
const fitted = (row: string, room: number): string => {
  const kept = room - CUT_WORDS;
  return row.length < room
    ? row
    : `${row.slice(0, kept)} ... [cut for size, ${String(row.length - kept)} characters more]`;
};

const pagesOf = (
  rows: readonly string[],
  { first, later, perPage }: Room,
): readonly (readonly string[])[] => {
  // A row too long beside the foot of the first page goes to the next one.
  const isLate = first < later && (rows[0]?.length ?? 0) >= first;
  const pages: string[][] = isLate ? [[]] : [];
  let room = 0;
  for (const row of rows) {
    const last = pages.at(-1);
    if (last !== undefined && row.length < room && last.length < perPage) {
      last.push(row);
      room -= row.length + 1;
    } else {
      const size = pages.length === 0 ? first : later;
      const shown = fitted(row, size);
      pages.push([shown]);
      room = size - shown.length - 1;
    }
  }
  return pages;
};

const callOf = ({ name, again = `the same \`${name}\` call with` }: Layout): string => again;

const headRows = (head: readonly string[], room: number): readonly string[] =>
  sizeOf(head) <= room ? head : [cutRows(head, room, 'the data of this answer')];

type Place = {
  readonly page: number;
  readonly pages: number;
  /** How many rows stand on the pages before this one. */
  readonly before: number;
};

type Counted = Place & { readonly shown: number; readonly of: number };

/** The first line of a page and its last one, which the last page has not. */
const placeRows = (
  { page, pages, before, shown, of }: Counted,
  call: string,
): { readonly opening: string; readonly last: readonly string[] } => {
  const next = `${call} \`page\` ${String(page + 1)} shows the next ones`;
  const which =
    shown === 0
      ? `none of the ${String(of)} rows fits here`
      : `rows ${String(before + 1)} to ${String(before + shown)} of ${String(of)}`;
  const isLast = page === pages;
  const left = of - before - shown;
  const follow = left === 1 ? '1 more row follows' : `${String(left)} more rows follow`;
  return {
    opening: `Page ${String(page)} of ${String(pages)}, ${which}: ${isLast ? 'it is the last one' : next}`,
    last: isLast ? [] : [`${follow}: ${next}`],
  };
};

/** Page `page` of the rows, all of them when they fit in one, and where it stands in the list. */
export const placedPage = (
  rows: readonly string[],
  page: number | undefined,
  layout: Layout,
): Result<Place & { readonly text: readonly string[] }, Refusal> => {
  const { name, rest = [], foot = [], perPage = Infinity } = layout;
  const call = callOf(layout);
  const size = TEXT_LIMIT - OWN_WORDS - 2 * call.length;
  const headRoom = size - sizeOf(foot) - LEAST_ROOM;
  const head = headRows(layout.head ?? [], headRoom);
  const later = headRows(layout.later ?? layout.head ?? [], headRoom);
  const room = { later: size - sizeOf(later), perPage };
  const own = pagesOf(rows, { ...room, first: size - sizeOf(foot) - sizeOf(head) });
  // A head with nothing under it is an answer too.
  const first = own.length === 0 ? [[]] : own;
  const pages = [...first, ...pagesOf(rest, { ...room, first: room.later })];
  const asked = page ?? 1;
  const shown = pages[asked - 1];
  if (shown === undefined) {
    return refuse(
      'bad-arguments',
      `\`${name}\` has no page ${String(asked)} here, the list has ${String(pages.length)}.`,
      `\`page\` 1 to ${String(pages.length)}`,
    );
  }
  const place = {
    ...{ page: asked, pages: pages.length },
    before: pages.slice(0, asked - 1).flat().length,
  };
  const body =
    asked === 1
      ? [...head, ...shown, ...foot]
      : [
          ...later,
          ...shown,
          ...(foot.length === 0 ? [] : ['', 'What these numbers stand on: `page` 1 says it']),
        ];
  if (pages.length === 1) {
    return { ok: true, value: { ...place, text: body } };
  }
  const { opening, last } = placeRows(
    { ...place, shown: shown.length, of: rows.length + rest.length },
    call,
  );
  return { ok: true, value: { ...place, text: [opening, ...body, ...last] } };
};

/** The text of page `page` alone, row by row. */
export const pageOf = (
  rows: readonly string[],
  page: number | undefined,
  layout: Layout,
): Result<readonly string[], Refusal> => {
  const placed = placedPage(rows, page, layout);
  return placed.ok ? { ok: true, value: placed.value.text } : placed;
};

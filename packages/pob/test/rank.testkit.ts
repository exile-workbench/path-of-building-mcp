// Test kit of `try` and `rank` on the real PoB: changes in a caller's words, and the answers read back through the strict schema of a row.
// Test code only: nothing in the package imports it.
import { z } from 'zod';
import { valueOf, type AnswerValue } from '../src/answers/value.ts';
import type { AskedChange, AskedList } from '../src/changes/change.ts';
import type { CarryPart } from '../src/engine/protocol.ts';
import { RowSchema, type MeasuredRow, type Row, type UnmeasuredRow } from '../src/measure/row.ts';
import { differentNames, expectedOutputs, fileOf } from './corpus.testkit.ts';
import type { Answered, Opened } from './pob.testkit.ts';

type Changes = readonly AskedChange[];

export const wear = (slot: string, text: string, ...carry: readonly CarryPart[]): AskedChange => ({
  ...{ kind: 'item', slot, text },
  ...(carry.length === 0 ? {} : { carry }),
});
export const addGem = (skill: string, add: string): AskedChange => ({ kind: 'gem', skill, add });
export const swapGem = (skill: string, replace: string, next: string): AskedChange => ({
  ...{ kind: 'gem', skill, replace, with: next },
});

export const loaded = async (pob: Opened, corpus: string): Promise<string> =>
  await pob.made('load', { xml: fileOf(corpus) });

/** The id of a new build of `id` with the changes in it. */
export const changed = async (pob: Opened, id: string, changes: Changes): Promise<string> =>
  await pob.made('change', { build_id: id, changes });

type Ends = Readonly<Record<string, AnswerValue>>;

/** Every output a row moved with its new value. */
export const endsOf = ({ moved }: MeasuredRow): Ends =>
  Object.fromEntries(moved.map(({ name, to }) => [name, to]));

/** The same of a what-if case of the corpus, off its expected files. */
export const corpusEnds = (corpus: string, wanted: string): Ends => {
  const [from, to] = [expectedOutputs(corpus), expectedOutputs(corpus, wanted)];
  return Object.fromEntries(differentNames(from, to).map((name) => [name, valueOf(to.get(name))]));
};

const measuredRow = (row: Row): MeasuredRow => {
  if (row.reason !== null) {
    throw new Error(`${row.name}: ${row.reason.message}`);
  }
  return row;
};

export type TriedRow = { readonly text: string; readonly row: MeasuredRow };

export const tried = async (pob: Opened, id: string, changes: Changes): Promise<TriedRow> => {
  const { text, data } = await pob.answered('try', { build_id: id, changes });
  return { text, row: measuredRow(z.object({ row: RowSchema }).parse(data).row) };
};

const RankedSchema = z.object({
  rows: z.array(z.object({ row: RowSchema, part: z.string(), rank: z.number().nullable() })),
  counts: z.record(z.string(), z.number()),
  note: z.string().nullable(),
});

type Place = { readonly part: string; readonly rank: number | null };
export type Ranked = {
  readonly text: string;
  readonly counts: Readonly<Record<string, number>>;
  readonly note: string | null;
  /** In the order of the table. */
  readonly rows: readonly Row[];
  readonly placeOf: (name: string) => Place;
  /** The lines of the text that belong to a row. */
  readonly linesOf: (name: string) => string;
  readonly measured: (name: string) => MeasuredRow;
  readonly unmeasured: (name: string) => UnmeasuredRow;
};

const linesIn = (text: string, name: string): string => {
  const lines = text.split('\n');
  const start = lines.findIndex(
    (line) => /^(?:-|\d+\.) /u.test(line) && line.includes(` ${name}: `),
  );
  if (start === -1) {
    throw new Error(`the text holds no row ${name}`);
  }
  const end = lines.findIndex((line, at) => at > start && !line.startsWith('   '));
  return lines.slice(start, end === -1 ? lines.length : end).join('\n');
};

const readRanked = ({ text, data }: Answered): Ranked => {
  const { rows, counts, note } = RankedSchema.parse(data);
  const find = (name: string): Place & { readonly row: Row } => {
    const found = rows.find(({ row }) => row.name === name);
    if (found === undefined) {
      throw new Error(`no row ${name}`);
    }
    return found;
  };
  return {
    ...{ text, counts, note },
    rows: rows.map(({ row }) => row),
    placeOf: (name) => {
      const { part, rank } = find(name);
      return { part, rank };
    },
    linesOf: (name) => linesIn(text, name),
    measured: (name) => measuredRow(find(name).row),
    unmeasured: (name) => {
      const { row } = find(name);
      if (row.reason === null) {
        throw new Error(`${name} was measured`);
      }
      return row;
    },
  };
};

const ALL_ROWS = 1500;

/** Candidates by their names, ranked on one held build. */
export const ranked = async (
  pob: Opened,
  id: string,
  candidates: Readonly<Record<string, Changes>>,
): Promise<Ranked> =>
  readRanked(
    await pob.answered('rank', {
      ...{ build_id: id, rows: ALL_ROWS },
      candidates: Object.entries(candidates).map(([name, changes]) => ({ name, changes })),
    }),
  );

/** A list by name in the words of a caller, ranked whole. */
export const rankedList = async (pob: Opened, id: string, list: AskedList): Promise<Ranked> =>
  readRanked(await pob.answered('rank', { build_id: id, rows: ALL_ROWS, list }));

/** Why a call was refused. One that was answered has the code `answered`, so only the test that reads it fails. */
export const refusal = async (
  pob: Opened,
  command: string,
  args: unknown,
): Promise<{ readonly code: string; readonly message: string; readonly hint?: string }> => {
  const answer = await pob.run(command, args);
  if (answer.ok) {
    return { code: 'answered', message: command };
  }
  const { code, message, hint } = answer;
  return { code, message, ...(hint === undefined ? {} : { hint }) };
};

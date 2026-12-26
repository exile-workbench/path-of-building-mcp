// Test kit of the e2e tests of `compare`: its answer as outputs, and a piece of it laid over the first build.
// Test code only: nothing in the package imports it.
import { z } from 'zod';
import type { AnswerValue } from '../src/answers/value.ts';
import type { Outputs } from '../src/engine/protocol.ts';
import { outputDifferences, fileOf } from './corpus.testkit.ts';
import { rawOf, toldOutputs, ValueSchema, type Opened } from './pob.testkit.ts';

type Moved = readonly { readonly name: string; readonly to: AnswerValue }[];

export type Pieces = readonly {
  readonly name: string;
  readonly reason: { readonly code: string; readonly message: string } | null;
  readonly moved: Moved;
  /** Its list as the answer gives it, for `try` and `change`. */
  readonly changes: readonly object[];
}[];

type Options = readonly {
  readonly option: string;
  readonly mine?: unknown;
  readonly theirs?: unknown;
}[];

/** An answer of `compare`, each column as outputs. */
type Compared = {
  readonly steps: readonly string[];
  readonly switched: readonly {
    readonly slot: string;
    readonly name: string;
    readonly on: boolean;
  }[];
  readonly config: { readonly real: Options; readonly readByTheirs: Options };
  readonly text: string;
  readonly mine: Outputs;
  readonly theirs: Outputs;
  readonly pieces: Pieces;
};

const EndSchema = z.object({ value: ValueSchema });
const OptionSchema = z.object({ option: z.string(), mine: z.unknown(), theirs: z.unknown() });
const MovedSchema = z.array(z.object({ name: z.string(), to: ValueSchema }));
const TriedSchema = z.object({ row: z.object({ moved: MovedSchema }) });
const ComparedSchema = z.object({
  steps: z.array(z.string()),
  figures: z.array(z.object({ name: z.string(), before: EndSchema, after: EndSchema })).min(20),
  switched: z.array(z.object({ slot: z.string(), name: z.string(), on: z.boolean() })),
  config: z.object({ real: z.array(OptionSchema), readByTheirs: z.array(OptionSchema) }),
  measured_pieces: z.array(
    z.object({
      name: z.string(),
      reason: z.object({ code: z.string(), message: z.string() }).nullable(),
      moved: MovedSchema,
    }),
  ),
  pieces: z
    .object({
      pieces: z.array(
        z.object({ name: z.string(), changes: z.array(z.looseObject({})).default([]) }),
      ),
    })
    .nullable(),
});
export const compared = async (
  pob: Opened,
  [id, other]: readonly [string, string],
  asked: object = { pieces: 'no' },
): Promise<Compared> => {
  const args = { build_id: id, other_build_id: other, ...asked };
  const { text, data } = await pob.answered('compare', args);
  const { measured_pieces: measured, pieces: found, ...told } = ComparedSchema.parse(data);
  const lists = new Map(found?.pieces.map((piece) => [piece.name, piece.changes]));
  const pieces = measured.map((piece) => ({ ...piece, changes: lists.get(piece.name) ?? [] }));
  const column = (end: 'before' | 'after'): Outputs =>
    new Map(told.figures.flatMap((each) => rawOf(each.name, each[end].value)));
  return { ...told, text, pieces, mine: column('before'), theirs: column('after') };
};

export const loaded = async (pob: Opened, corpus: string): Promise<string> =>
  pob.made('load', { xml: fileOf(corpus) });

export const changed = async (
  pob: Opened,
  id: string,
  changes: readonly object[],
): Promise<string> => pob.made('change', { build_id: id, changes });

/** The build with the piece alone on it, as the answer tells it, against the other build, output by output. */
export const wrongPiece = async (
  pob: Opened,
  { id, other, corpus }: { readonly id: string; readonly other: string; readonly corpus: string },
  piece: Pieces[number] | undefined,
): Promise<readonly string[]> => {
  const moved = piece?.moved ?? [];
  const isMoved = new Set(moved.map(({ name }) => name));
  const names = [...new Set([...toldOutputs(corpus).keys(), ...isMoved])];
  const own = await pob.outputs(id, names);
  // An output that is gone is told as not computed, so nothing of the old one may stay.
  const stayed = [...own].filter(([name]) => !isMoved.has(name));
  const now = moved.flatMap(({ name, to }) => rawOf(name, to));
  return [
    ...(moved.length === 0 ? ['it moves nothing'] : []),
    ...outputDifferences(await pob.outputs(other, names), new Map([...stayed, ...now])),
  ];
};

/** The piece's own list in one call of `try` and one of `change`: what of it is not what `compare` told. */
export const wrongList = async (
  pob: Opened,
  { id, other, corpus }: { readonly id: string; readonly other: string; readonly corpus: string },
  { changes, moved }: Pieces[number],
): Promise<readonly string[]> => {
  const { data } = await pob.answered('try', { build_id: id, changes });
  const outputsOf = (from: Moved): Outputs =>
    new Map(from.flatMap(({ name, to }) => rawOf(name, to)));
  const names = [...new Set([...toldOutputs(corpus).keys(), ...moved.map(({ name }) => name)])];
  const made = await pob.outputs(await changed(pob, id, changes), names);
  return [
    ...outputDifferences(outputsOf(moved), outputsOf(TriedSchema.parse(data).row.moved)),
    ...outputDifferences(await pob.outputs(other, names), made),
  ];
};

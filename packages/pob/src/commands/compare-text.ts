// The words of a run of `compare` at any moment of it (S43 R37, R52a): the two columns first, then the pieces that are done.
import type { Result } from '@exile-workbench/contracts';
import { z } from 'zod';
import type { Refusal } from '../answers/answer.ts';
import type { Basis } from '../answers/basis.ts';
import { headlineOf } from '../answers/headline.ts';
import { rowText } from '../answers/value.ts';
import { closingRows, openingRows, threeAnswers } from '../compare/answer.ts';
import type { Compared } from '../compare/answer.ts';
import { bestRows, pieceOrder, pieceRows } from '../compare/piece-table.ts';
import type { Measurement } from '../engine/protocol.ts';
import type { Row } from '../measure/row.ts';
import type { HeldRun } from '../runs/runs.ts';
import type { Answered } from './command.ts';
import { fileNoteRows } from './held-build.ts';
import type { FileNote, PobBuild } from '../builds/build.ts';
import { emptyAnswer, isOwn, progressText, throwDefect } from './held-run.ts';
import type { RunText } from './held-run.ts';
import { answerOnBasis } from './measured-answer.ts';

/** The other build as its author saved it, on its own config. */
export const asSavedRows = (
  { game }: PobBuild,
  { outputs, facts }: Measurement,
): readonly string[] => {
  const shown = headlineOf(game, outputs, facts).sections.filter(
    ({ title }) => title === 'Damage' || title === 'Pool',
  );
  const on = facts.flasks.filter((flask) => flask.on).map(({ slot }) => slot);
  return [
    `Enemy level ${String(facts.enemy.level)}, boss preset "${facts.enemy.boss}", counted as on: ${on.length === 0 ? 'no flask' : on.join(', ')}`,
    ...shown.flatMap(({ rows }) => rows.map(rowText)),
  ];
};

/** What every answer of one comparison needs beside its rows. */
export type CompareHead = {
  readonly compared: Compared;
  readonly basis: Basis;
  readonly theirBasis: Basis;
  readonly files: readonly FileNote[];
  readonly notes: readonly string[];
};

/** What only the end of the work knows. */
export type CompareEnd = { readonly rest: readonly Row[]; readonly notes: readonly string[] };

const rowIn = (held: unknown): Row => z.custom<Row>(isOwn).parse(held);
const headIn = (held: unknown): CompareHead => z.custom<CompareHead>(isOwn).parse(held);
const endIn = (held: unknown): Result<CompareEnd, Refusal> =>
  z.custom<Result<CompareEnd, Refusal>>(isOwn).parse(held);

// A piece is a line, and they are asked for together: the 20 rows `run` shows unasked are no choice of its caller.
const FEW_ROWS = 20;

const toldRun = (
  run: HeldRun,
  { end, show }: { readonly end: CompareEnd | null; readonly show: number },
): Result<Answered, Refusal> => {
  const { compared: told, basis, theirBasis, files, notes: before } = headIn(run.head);
  const rows = [...run.rows.map(rowIn), ...(end?.rest ?? [])];
  const progress = progressText(run, 'pieces');
  const notes = [...new Set([...before, ...(end?.notes ?? [])])];
  const { worn, notWearable } = pieceOrder(rows);
  const { pieces } = told;
  const isDone = progress === null && pieces !== null;
  const flasksOn = told.ground === 'mine' ? told.switched.filter(({ on }) => !on) : [];
  return answerOnBasis(
    [
      ...(isDone ? bestRows(pieces, rows) : []),
      ...openingRows(told, { isListed: isDone && show >= rows.length }),
      ...(progress === null ? [] : [progress]),
      ...notes,
      ...files.flatMap(fileNoteRows),
      '',
      ...threeAnswers(told),
      ...(pieces === null ? [] : pieceRows(pieces, rows, { show, flasksOn })),
      ...closingRows(told),
    ],
    {
      basis,
      more: `\`run\` with \`run_id\` ${run.runId} and fewer \`rows\` leaves room for what stands behind the pieces`,
      data: {
        ...{ run_id: run.runId, state: run.state, done: run.rows.length, left: run.left },
        ...{ steps: run.steps, same: false, ...told, basis, their_basis: theirBasis, files, notes },
        measured_pieces: [...worn, ...notWearable],
      },
    },
  );
};

/** A run of `compare` at any moment of it. */
export const compareText: RunText = (run, { rows }) => {
  throwDefect(run);
  const end = run.result?.ok === true ? endIn(run.result.value) : null;
  if (end !== null && !end.ok) {
    return end;
  }
  return run.head === null
    ? emptyAnswer(run, 'pieces')
    : toldRun(run, { end: end?.value ?? null, show: rows < FEW_ROWS ? rows : Infinity });
};

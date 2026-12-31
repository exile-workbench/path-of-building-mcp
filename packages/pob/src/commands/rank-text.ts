// The words of `rank`: which candidate is best, the table in its order, and under each row what its numbers alone would hide.
import type { Result } from '@exile-workbench/contracts';
import { z } from 'zod';
import type { Refusal } from '../answers/answer.ts';
import { basisRows } from '../answers/basis.ts';
import type { Basis } from '../answers/basis.ts';
import type { ItemStore } from '../items/items.ts';
import { guideLines } from '../measure/guide.ts';
import { stateLines, statesStandOn, worstState } from '../measure/in-states.ts';
import { changeText, countsOf, figureSize, orderRows, tableRows } from '../measure/order.ts';
import type { RankedRow } from '../measure/order.ts';
import type { StateMeasured } from '../measure/place.ts';
import type { MeasuredRow, Row } from '../measure/row.ts';
import type { RulerWords } from '../measure/score.ts';
import type { HeldRun } from '../runs/runs.ts';
import { answer } from './command.ts';
import type { Answered } from './command.ts';
import { fileNoteRows } from './held-build.ts';
import type { FileNote } from '../builds/build.ts';
import { answeredOf, emptyAnswer, isOwn, progressText } from './held-run.ts';
import type { RunText, Show } from './held-run.ts';
import { guideItemRows } from './measured-answer.ts';
import { placedPage } from './pages.ts';
import { after, firstOf, listOf } from './words.ts';

/** What every answer of one `rank` needs beside its rows. */
export type RankHead = {
  readonly buildId: string;
  readonly basis: Basis;
  readonly file: FileNote;
  readonly ruler: RulerWords;
  /** 'point' = the score per passive point orders the rows. */
  readonly per: 'row' | 'point';
  /** The guide's lines that stand before anything else. */
  readonly first: readonly string[];
  /** The other states every row was measured in. */
  readonly states: readonly StateMeasured[];
  /** What holds for the whole list by name, or why it is empty. */
  readonly note: string | null;
};

/** What only the end of the work knows. */
export type RankEnd = {
  /** The rows that were cut off, which the run was never told of. */
  readonly rest: readonly Row[];
  readonly guide: readonly Row[];
  readonly recordNotes: readonly string[];
};

const rowOf = (held: unknown): Row => z.custom<Row>(isOwn).parse(held);
/** For the log of the run: what a row measured. */
export const changesOf = (held: unknown): unknown => {
  const { reason, changes } = rowOf(held);
  return reason === null ? changes : null;
};
const headOf = (held: unknown): RankHead => z.custom<RankHead>(isOwn).parse(held);
const endOf = (held: unknown): Result<RankEnd, Refusal> =>
  z.custom<Result<RankEnd, Refusal>>(isOwn).parse(held);

const NAMES_SHOWN = 6;
const LEFT = 'Left behind on the worn item, not in these numbers: ';

const standsStill = ({ columns }: Row): boolean =>
  columns.every(({ relative }) => relative === 0 || relative === null);

const pointsText = ({ path, points, pointsSpare }: Row): readonly string[] => {
  if (path === null) {
    return [];
  }
  const rest =
    pointsSpare < 0
      ? `${String(-pointsSpare)} more than the character has`
      : `${String(pointsSpare)} left after them`;
  const unit = points === 1 ? 'point' : 'points';
  return [`${String(points)} ${unit}, ${rest}: ${listOf(path.map(({ name }) => name))}`];
};

/** What a reader of the table has to know of a row and its numbers do not say. */
const detailLines = (row: Row, idOf: ItemStore['idOf']): readonly string[] => {
  const { zero, moved, notRead, leftBehind, gains, marks, assumed } = row;
  const conditions = gains.flatMap(({ condition }) =>
    condition === null
      ? []
      : [
          `${condition.text} (the config ${condition.countsNow ? 'counts that as true' : 'does not count that, so it has no part in the number'})`,
        ],
  );
  const items = row.changes.flatMap((change) =>
    change.kind === 'item' ? [`${idOf(change.text)} for ${change.slot}`] : [],
  );
  const left = leftBehind.map(({ kind, text }) => `${kind} ${text}`).join('; ');
  const isElsewhere = row.reason === null && zero === null && moved.length > 0 && standsStill(row);
  return [
    ...stateLines(row, 'pools'),
    ...(zero === null ? [] : [`No output moved. ${zero.text}`]),
    ...(isElsewhere
      ? [
          `None of these numbers moved, others did: ${firstOf(
            moved.map(({ name }) => name),
            NAMES_SHOWN,
          )}`,
        ]
      : []),
    ...(notRead.length === 0
      ? []
      : [`Counted for nothing by Path of Building: ${firstOf(notRead, NAMES_SHOWN, '; ')}`]),
    ...(left === '' ? [] : [`${LEFT}${left}`]),
    ...(conditions.length === 0
      ? []
      : [`Behind a condition: ${firstOf([...new Set(conditions)], NAMES_SHOWN, '; ')}`]),
    ...(assumed.length === 0 ? [] : [`Measured with: ${firstOf(assumed, NAMES_SHOWN, '; ')}`]),
    ...pointsText(row),
    ...(marks.length === 0 ? [] : [`Known of it: ${marks.join(', ')}`]),
    ...(items.length === 0 ? [] : [`Held by the id ${items.join(', ')}`]),
  ];
};

const ANOINT = /^(?:Allocates|1 Added Passive Skill is) /u;

/** The anoint every row takes the place of, when anoints are all they are. */
const replacedAnoint = (rows: readonly Row[]): string | null => {
  const isAnoint = rows.every(({ changes }) => changes.every(({ kind }) => kind === 'anoint'));
  const left = new Set(
    rows.map(({ leftBehind }) => leftBehind.map(({ text }) => text.replace(ANOINT, '')).join(', ')),
  );
  const [only = ''] = left;
  return isAnoint && left.size === 1 && only !== '' ? only : null;
};

type Shared = { readonly lines: ReadonlySet<string>; readonly told: readonly string[] };

/** The details every measured row has, told once above the table. The build as it is has none of its own. */
const sharedDetails = (rows: readonly Row[], idOf: ItemStore['idOf']): Shared => {
  const measured = rows.filter(
    ({ reason, zero }) => reason === null && zero?.code !== 'same-as-now',
  );
  const [first, ...others] = measured;
  if (first === undefined || others.length === 0) {
    return { lines: new Set(), told: [] };
  }
  const details = others.map((row) => new Set(detailLines(row, idOf)));
  const lines = detailLines(first, idOf).filter((line) => details.every((of) => of.has(line)));
  const anoint = replacedAnoint(measured);
  return {
    lines: new Set(lines),
    told: lines.map((line) =>
      anoint !== null && line.startsWith(LEFT)
        ? `Each row replaces the anoint ${anoint}`
        : `Of every row that changes the build: ${line}`,
    ),
  };
};

const isAbove = (figure: RankedRow['figure']): boolean =>
  typeof figure === 'number' ? figure > 0 : figure === 'infinite';

const holdsAsGiven = (row: Row): row is MeasuredRow =>
  row.reason === null && !row.losses.some(({ breaks }) => breaks);

/** The first row by its score of those another state alone sets back, where it would stand before the best. */
const setBackText = (ordered: readonly RankedRow[]): string => {
  const [best] = ordered;
  const first = ordered.find(({ part, row }) => part === 'breaks' && holdsAsGiven(row));
  const worst = first?.row.reason === null ? worstState(first.row) : null;
  if (best === undefined || first === undefined || first.figure === null || worst === null) {
    return '';
  }
  const what = `in the state "${worst.state}" it BREAKS ${worst.what}`;
  if (first === best) {
    return `. As the build is given it breaks nothing, ${what}`;
  }
  return best.part === 'breaks' || figureSize(first.figure) <= figureSize(best.figure ?? 0)
    ? ''
    : `. ${first.row.name} has the higher score ${changeText(first.figure)} and breaks nothing as the build is given, but ${what}`;
};

const bestText = (
  ordered: readonly RankedRow[],
  { isDone, per, note }: { readonly isDone: boolean } & Pick<RankHead, 'per' | 'note'>,
): string => {
  const so = isDone ? '' : ' so far';
  const [best] = ordered;
  if (best === undefined) {
    return isDone
      ? `Nothing to rank${after(': ', note ?? '')}`
      : 'No row is done yet, so nothing can be said of them';
  }
  const { row, part, figure } = best;
  if (figure === null) {
    return `None of the ${String(ordered.length)} rows${so} has a rank: each one below says why`;
  }
  const equals = ordered.filter((each) => each.equal && each.rank === best.rank).length;
  const unit = per === 'point' ? ' per point' : '';
  const shared = equals > 1 ? `, equal with ${String(equals - 1)} more` : '';
  const score = `score ${changeText(figure)}${unit}${shared}`;
  const setBack = setBackText(ordered);
  if (part === 'breaks') {
    return `Every row${so} that has a rank BREAKS something. The least bad by its numbers: ${row.name}, ${score}${setBack}`;
  }
  return isAbove(figure)
    ? `The best${so} that breaks nothing: ${row.name}, ${score}${setBack}`
    : `Nothing${so} is better than what the build has now. The closest that breaks nothing: ${row.name}, ${score}${setBack}`;
};

const GUIDE_TITLE = "The guide's own item in that slot, outside the counts and the order:";

type Told = {
  readonly run: HeldRun;
  readonly head: RankHead;
  readonly end: RankEnd | null;
  readonly show: Show;
  readonly idOf: ItemStore['idOf'];
};

const toldTable = ({ run, head, end, show, idOf }: Told): Result<Answered, Refusal> => {
  const { per, ruler, basis, file, note, buildId, states } = head;
  const progress = progressText(run, 'rows');
  const sofar =
    progress === null
      ? []
      : [
          progress,
          'The counts and the order below are of the rows that are done, and more of them can move a row to another page',
        ];
  const rows = [...run.rows.map(rowOf), ...(end?.rest ?? [])];
  const ordered = orderRows(rows, { per });
  const [counts = '', score = '', ...table] = tableRows(rows, { ruler, per, show: rows.length });
  const shared = sharedDetails(rows, idOf);
  const notes = [...guideLines(head, end?.guide ?? []), ...(end?.recordNotes ?? [])];
  // One text a row with all that belongs to it, so no page ends within one.
  const texts = table.map((line, at) => {
    const row = ordered[at]?.row;
    const details = row === undefined ? [] : detailLines(row, idOf);
    const own = details.filter((detail) => !shared.lines.has(detail));
    return [line, ...own.map((detail) => `   ${detail}`)].join('\n');
  });
  const placed = placedPage(texts, show.page, {
    ...{ name: 'rank', perPage: show.rows, foot: ['', ...basisRows(basis)] },
    again: `\`run\` with \`run_id\` ${run.runId}, \`rows\` ${String(show.rows)} and`,
    head: [
      ...notes,
      bestText(ordered, { isDone: progress === null, per, note }),
      ...sofar,
      `${counts}. A control row that changes nothing moved nothing`,
      score,
      ...statesStandOn(states),
      ...(note === null || rows.length === 0 ? [] : [note]),
      ...shared.told,
      ...fileNoteRows(file),
      '',
      ...guideItemRows(GUIDE_TITLE, end?.guide ?? []),
    ],
    later: [...sofar, ...shared.told, ...fileNoteRows(file)],
  });
  if (!placed.ok) {
    return placed;
  }
  const { text, page, pages, before } = placed.value;
  // As many as were asked for, from the first of this page on: a text can hold fewer of them.
  const shown = ordered.slice(before, before + show.rows);
  return answer(text, '`page`', {
    ...{ build_id: buildId, run_id: run.runId, state: run.state, page, pages },
    ...{ done: run.rows.length, left: run.left, steps: run.steps },
    counts: countsOf(rows, shown.length),
    ...{ ruler, rows: shown, guide: end?.guide ?? [], notes, note, file, basis },
  });
};

/** A run of `rank` at any moment of it. */
export const rankText =
  (idOf: ItemStore['idOf']): RunText =>
  (run, show) => {
    const end = answeredOf(run, endOf);
    if (end !== null && !end.ok) {
      return end;
    }
    return run.head === null
      ? emptyAnswer(run, 'rows')
      : toldTable({ run, show, idOf, head: headOf(run.head), end: end?.value ?? null });
  };

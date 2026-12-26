// The words of `defence` (S43 R47, R52a): the report as it stands, then each source that was looked at, at any moment of the run.
import type { Result } from '@exile-workbench/contracts';
import { z } from 'zod';
import type { Refusal } from '../answers/answer.ts';
import { basisRows } from '../answers/basis.ts';
import type { Basis } from '../answers/basis.ts';
import { cutRows, TEXT_LIMIT } from '../answers/cut.ts';
import type { FileNote } from '../builds/build.ts';
import { defenceText } from '../defence/report.ts';
import type { Defence } from '../defence/report.ts';
import type { DefenceSource } from '../defence/sources.ts';
import { RunEnd } from '../runs/runs.ts';
import type { HeldRun } from '../runs/runs.ts';
import type { Answered } from './command.ts';
import { fileNoteRows } from './held-build.ts';
import { emptyAnswer, isOwn, progressText, throwDefect } from './held-run.ts';
import { movedText } from './moved.ts';
import type { MovedFigure } from './moved.ts';

const FIGURES_SHOWN = 6;
const NOUN = 'measurements';

/** The report as it stands, the first thing the run has. */
export type Stands = {
  readonly kind: 'stands';
  readonly buildId: string;
  readonly basis: Basis;
  readonly file: FileNote;
  readonly defence: Defence;
  readonly sources: readonly DefenceSource[];
};

/** The state with every temporary source off, or why there is none. */
type AllOff = { readonly kind: 'all-off' } & (
  { readonly without: Defence; readonly breaks: readonly string[] } | { readonly reason: string }
);

/** One source off alone. `moved` empty = it moves no figure of the report. */
type Alone = { readonly kind: 'alone'; readonly name: string } & (
  { readonly moved: readonly MovedFigure[] } | { readonly reason: string }
);

/** What the run reports, in the order it ended. */
export type Entry = Stands | AllOff | Alone;

/** What only the end of the work knows. */
export type DefenceEnd = Result<{ readonly recordNotes: readonly string[] }, Refusal>;

const entryIn = (held: unknown): Entry => z.custom<Entry>(isOwn).parse(held);
const endOf = (held: unknown): DefenceEnd => z.custom<DefenceEnd>(isOwn).parse(held);

/** For the log of the run: the source a row was measured without. The report as it stands is no new measurement. */
export const sourceIn = (held: unknown): unknown => {
  const entry = entryIn(held);
  if (entry.kind === 'stands' || 'reason' in entry) {
    return null;
  }
  return entry.kind === 'alone' ? [entry.kind, entry.name] : [entry.kind];
};

/** The run as the text reads it. */
type Looked = {
  readonly stands: Stands;
  readonly all: AllOff | undefined;
  readonly alone: ReadonlyMap<string, Alone>;
  /** Why what is not there was not measured. */
  readonly missing: string;
  readonly refusal: Refusal | null;
  readonly recordNotes: readonly string[];
};

const reasonOf = ({ stays, entry, missing }: Told): string | null => {
  if (stays !== null) {
    return stays;
  }
  if (entry === undefined) {
    return missing;
  }
  return 'reason' in entry ? entry.reason : null;
};

type Told = {
  readonly source: DefenceSource;
  readonly stays: string | null;
  readonly entry: Alone | undefined;
  readonly missing: string;
};

const sourceName = ({ name, note }: DefenceSource): string =>
  note === null ? name : `${name} (${note})`;

const movedRow = ({ source, entry }: Told): readonly string[] => {
  const moved = entry === undefined || 'reason' in entry ? [] : entry.moved;
  const left = moved.length - FIGURES_SHOWN;
  return moved.length === 0
    ? []
    : [
        [
          `- ${sourceName(source)}:`,
          ...moved.slice(0, FIGURES_SHOWN).map((figure) => `  - ${movedText(figure)}`),
          ...(left > 0
            ? [`  - and ${String(left)} more ${left === 1 ? 'figure' : 'figures'} of the report`]
            : []),
        ].join('\n'),
      ];
};

const sourceRows = (
  title: string,
  sources: readonly DefenceSource[],
  { alone, missing }: Looked,
): readonly string[] => {
  const told = sources.map((source): Told => ({
    ...{ source, missing, entry: alone.get(source.name) },
    stays: 'stays' in source ? source.stays : null,
  }));
  const why = Map.groupBy(told, reasonOf);
  const idle = (why.get(null) ?? []).filter((each) => movedRow(each).length === 0);
  const namesOf = (these: readonly Told[]): string =>
    these.map(({ source }) => sourceName(source)).join('; ');
  return told.length === 0
    ? []
    : [
        '',
        `${title}:`,
        ...told.flatMap(movedRow),
        ...(idle.length === 0 ? [] : [`- moves no figure of this report: ${namesOf(idle)}`]),
        ...[...why].flatMap(([reason, these]) =>
          reason === null ? [] : [`- not measured: ${reason}: ${namesOf(these)}`],
        ),
      ];
};

const withoutRows = (
  temporary: readonly DefenceSource[],
  { all, missing }: Looked,
): readonly string[] => {
  if (temporary.length === 0) {
    return [
      '',
      'Temporary sources: none is on, no flask, charm, charge, "recently" state or guard skill holds a figure up',
    ];
  }
  const staying = temporary.filter((source) => 'stays' in source);
  if (staying.length === temporary.length) {
    return [];
  }
  if (all === undefined || 'reason' in all) {
    return ['', `Without the temporary sources: not measured: ${all?.reason ?? missing}`];
  }
  const lines = [
    ...(all.breaks.length === 0
      ? []
      : [`Breaks without the temporary sources: ${all.breaks.join('; ')}`]),
    ...(staying.length === 0
      ? []
      : [`Still counted without the temporary sources: ${staying.map(sourceName).join('; ')}`]),
  ];
  return lines.length === 0 ? [] : ['', ...lines];
};

/** What stands before the report: how far the run is, and what is to be known of its numbers. */
const firstRows = (run: HeldRun, { refusal, recordNotes }: Looked): readonly string[] => {
  if (refusal !== null) {
    const hint = refusal.hint === undefined ? '' : ` (${refusal.hint})`;
    return [
      `WARNING: this is the report as it stands, its sources were not measured: ${refusal.message}${hint}`,
    ];
  }
  const progress = progressText(run, NOUN);
  return [...(progress === null ? [] : [progress]), ...recordNotes];
};

const lookedOf = (run: HeldRun): Looked | Refusal | null => {
  throwDefect(run);
  const { endedBy, result } = run;
  const end = result?.ok === true ? endOf(result.value) : null;
  const refusal = end?.ok === false ? end.error : null;
  const entries = run.rows.map(entryIn);
  const stands = entries.find((entry) => entry.kind === 'stands');
  if (stands === undefined) {
    return refusal;
  }
  const alone = entries.filter((entry) => entry.kind === 'alone');
  const unfinished = endedBy === null ? 'still to come' : new RunEnd(endedBy).message;
  return {
    ...{ stands, refusal, all: entries.find((entry) => entry.kind === 'all-off') },
    alone: new Map(alone.map((entry) => [entry.name, entry])),
    missing: refusal === null ? unfinished : 'see the first line',
    recordNotes: end?.ok === true ? end.value.recordNotes : [],
  };
};

/** The words of a run of `defence` at any moment of it, also for `run`. */
export const defenceRunText = (run: HeldRun): Result<Answered, Refusal> => {
  const looked = lookedOf(run);
  if (looked === null) {
    return emptyAnswer(run, NOUN);
  }
  if ('code' in looked) {
    return { ok: false, error: looked };
  }
  const { stands, all, alone, missing, recordNotes } = looked;
  const { buildId, basis, file, defence, sources } = stands;
  const temporary = sources.filter((source) => source.temporary);
  const unproven = sources.filter((source) => !source.temporary);
  const without = all === undefined || 'reason' in all ? undefined : all.without;
  const rows = [
    ...firstRows(run, looked),
    ...fileNoteRows(file),
    ...defenceText(defence, without).split('\n'),
    ...withoutRows(temporary, looked),
    ...sourceRows('Temporary sources, each alone turned off', temporary, looked),
    ...sourceRows(
      'On in the config and counted above with no proven source, each alone turned off',
      unproven,
      looked,
    ),
  ];
  // A long text loses rows, never a line of what its numbers stand on (T2.1).
  const under = ['', ...basisRows(basis)].join('\n');
  const text = cutRows(rows, TEXT_LIMIT - under.length - 1, 'the `data` of this answer');
  return {
    ok: true,
    value: {
      text: `${text}\n${under}`,
      data: {
        ...{ run_id: run.runId, state: run.state, steps: run.steps, build_id: buildId },
        ...{ notes: recordNotes, file, basis, defence, all_off: all ?? { reason: missing } },
        sources: sources.map(({ name, temporary: ends, note, ...rest }) => ({
          ...{ name, temporary: ends, note },
          ...('stays' in rest ? { reason: rest.stays } : (alone.get(name) ?? { reason: missing })),
        })),
      },
    },
  };
};

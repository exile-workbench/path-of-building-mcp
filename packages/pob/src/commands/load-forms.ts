// The forms `load` takes a build in (S40 R9, S43 R1): a file, a code, a text, a link, a ladder character, one of the user's characters, the JSON of one. Exactly one a call. What GGG or a build site is asked for is a held run (S43 R52a).
import { win32 } from 'node:path';
import type { Game, Result } from '@exile-workbench/contracts';
import { z } from 'zod';
import type { Refusal } from '../answers/answer.ts';
import type { BuildSource, FileStamp } from '../builds/build.ts';
import { type BuildText, type ReadBuild, readBuild, readBuildFile } from '../builds/read-build.ts';
import { fromLadder } from '../import/ladder.ts';
import { fromLink } from '../import/link.ts';
import type { ImportForm } from './load-import.ts';
import { refuse } from './command.ts';
import type { Answered, Call } from './command.ts';
import type { HeldRun } from '../runs/runs.ts';
import { emptyAnswer, isOwn, progressText, throwDefect } from './held-run.ts';
import type { RunText } from './held-run.ts';

export type LoadArgs = {
  readonly file?: string | undefined;
  readonly code?: string | undefined;
  readonly xml?: string | undefined;
  /** The address of a build on a build site. */
  readonly link?: string | undefined;
  /** `<account>/<name>` in the ladder archive. */
  readonly ladder?: string | undefined;
  /** The name of one of the user's characters. */
  readonly character?: string | undefined;
  readonly characterJson?: string | undefined;
  readonly fresh?: true | undefined;
  readonly game?: Game | undefined;
  readonly stage?: string | undefined;
};

/** A build as it came in, checked, and measured by nobody yet. */
export type Input = ReadBuild & {
  readonly source: BuildSource;
  readonly fileStamp: FileStamp | null;
  /** Null = the build has no name of its own. */
  readonly label: string | null;
  /** What the reader has to know of where it came from. */
  readonly notes: readonly string[];
};

const JSON_FILE = /\.json$/iu;

/** The form that is a character, null for every other. */
export const importFormOf = ({
  file,
  character,
  characterJson,
  fresh,
  game,
}: LoadArgs): ImportForm | null => {
  if (character !== undefined) {
    return { kind: 'character', name: character, fresh: fresh === true, game };
  }
  if (characterJson !== undefined) {
    return { kind: 'json', text: characterJson, game };
  }
  return file !== undefined && JSON_FILE.test(file) ? { kind: 'file', path: file, game } : null;
};

const FORMS = {
  file: 'the absolute path of a .xml, .txt or .json on this PC',
  code: 'an export code',
  xml: 'the XML text',
  link: 'the address of a build on a build site',
  character: "the name of one of the user's characters, with `game`",
  character_json: 'the JSON of a character',
  ladder: '`<account>/<name>`, with `game`',
} as const;

const formsRefusal = (given: number, hidden: readonly string[]): ReturnType<typeof refuse> => {
  const forms = Object.entries(FORMS).filter(([name]) => !hidden.includes(name));
  const names = forms.map(([name]) => `\`${name}\``);
  return refuse(
    'bad-arguments',
    `\`load\` takes exactly one of ${names.slice(0, -1).join(', ')} and ${names.at(-1) ?? ''}, ${String(given)} were given. Nothing was loaded.`,
    forms.map(([name, what]) => `\`${name}\`: ${what}`).join('; '),
  );
};

/** Why these arguments are no load, null when they are one. `hidden`: the forms the host does not show. */
export const argumentsRefusal = (
  args: LoadArgs,
  hidden: readonly string[] = [],
): ReturnType<typeof refuse> | null => {
  const { file, code, xml, link, ladder, character, characterJson, fresh, game, stage } = args;
  const given = [file, code, xml, link, ladder, character, characterJson].filter(
    (each) => each !== undefined,
  );
  if (given.length !== 1) {
    return formsRefusal(given.length, hidden);
  }
  const form = importFormOf(args);
  if ((ladder !== undefined || character !== undefined) && game === undefined) {
    return refuse(
      'bad-arguments',
      'The call does not say the game, and it is never guessed. Nothing was loaded.',
      '`game`: poe1 or poe2',
    );
  }
  if (game !== undefined && ladder === undefined && form === null) {
    return refuse(
      'bad-arguments',
      'This form takes no `game`: the build says its own. Nothing was loaded.',
      'the same call without `game`',
    );
  }
  if (fresh === true && character === undefined) {
    return refuse('bad-arguments', '`fresh` goes with `character` alone. Nothing was loaded.');
  }
  return form !== null && stage !== undefined
    ? refuse(
        'bad-arguments',
        'A character has no stages, so `stage` does not go with it. Nothing was loaded.',
      )
    : null;
};

type Came = {
  readonly text: BuildText;
  readonly source: BuildSource;
  readonly notes: readonly string[];
};

const textOf = async (
  { code, xml, link, ladder, game }: LoadArgs,
  { doors, signal }: Call,
): Promise<Result<Came, Refusal>> => {
  if (link !== undefined) {
    return fromLink({ link }, doors, signal);
  }
  if (ladder !== undefined && game !== undefined) {
    return fromLadder({ ladder, game }, doors, signal);
  }
  const text: BuildText =
    code === undefined ? { kind: 'xml', text: xml ?? '' } : { kind: 'code', text: code };
  return { ok: true, value: { text, source: { kind: text.kind }, notes: [] } };
};

/** Of every form but a character. `argumentsRefusal` has looked at them. */
export const readInput = async (forms: LoadArgs, call: Call): Promise<Result<Input, Refusal>> => {
  const { files, versions } = call;
  const { file } = forms;
  if (file !== undefined) {
    const read = await readBuildFile(file, files, versions);
    const source = { kind: 'file', path: file } as const;
    if (!read.ok) {
      return read;
    }
    // A file `export` wrote has the id for its name.
    const { name } = win32.parse(file);
    const label = name === read.value.id ? null : name;
    return { ok: true, value: { ...read.value, source, label, notes: [] } };
  }
  const came = await textOf(forms, call);
  if (!came.ok) {
    return came;
  }
  const { text, source, notes } = came.value;
  const read = readBuild(text, versions);
  return read.ok
    ? { ok: true, value: { ...read.value, source, fileStamp: null, label: null, notes } }
    : read;
};

/** The door's longest wait, and the longest an engine has for the build and again for its stage (S43 "Timers"). */
const LIMIT = { ms: 205_000, from: 'start' } as const;

/** What a load tells while it runs. */
export type Told = {
  readonly step: (text: string) => void;
  /** An answer that is whole already, with more to come. */
  readonly ready: (answered: Answered) => void;
};

export type Loading = (
  args: LoadArgs,
  call: Call,
  told: Told,
) => Promise<Result<Answered, Refusal>>;

/** The whole answer at the end of the run, the finished steps until then. */
const textOfRun = (run: HeldRun): ReturnType<RunText> => {
  throwDefect(run);
  const { result, rows, runId, state } = run;
  if (result?.ok === true) {
    return z.custom<Awaited<ReturnType<Loading>>>(isOwn).parse(result.value);
  }
  const ready = rows.at(-1);
  const progress = progressText(run, 'builds');
  if (ready === undefined || progress === null) {
    return emptyAnswer(run, 'builds');
  }
  const { text, data } = z.custom<Answered>(isOwn).parse(ready);
  return {
    ok: true,
    value: { text: `${progress}\n${text}`, data: { run_id: runId, state, ready: data } },
  };
};

/** For `run`. */
export const loadRunText: RunText = textOfRun;

/** Whether this form waits for somebody outside the PC: an equal call then joins the first one and asks nobody again. */
export const isHeldLoad = (args: LoadArgs): boolean =>
  args.link !== undefined || importFormOf(args) !== null;

export const answerHeldLoad = async (
  { waitS, ...args }: LoadArgs & { readonly waitS: number },
  call: Call,
  load: Loading,
): Promise<Result<Answered, Refusal>> => {
  const { runs, signal } = call;
  const started = runs.start({
    ...{ command: 'load', args, limit: LIMIT },
    work: async ({ runId, signal: ofRun, step, report: ready }) =>
      load(args, { ...call, signal: ofRun, runId }, { step, ready }),
  });
  if (!started.ok) {
    return started;
  }
  const run = await runs.read(started.value.runId, { waitMs: waitS * 1000, signal });
  return run.ok ? textOfRun(run.value) : run;
};

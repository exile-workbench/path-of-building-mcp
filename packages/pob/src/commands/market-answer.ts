// What `upgrades` and `outfit` share: the work of a held run that searches the market for a build, and its answer at any moment of it. Each brings its search and its words.
import type { Result } from '@exile-workbench/contracts';
import { z } from 'zod';
import type { Refusal } from '../answers/answer.ts';
import { basisOf, basisRows, type Basis } from '../answers/basis.ts';
import type { FileNote, PobBuild } from '../builds/build.ts';
import { lookedSlots } from '../market/gains.ts';
import type { TextParts } from '../market/head.ts';
import type { MarketRefusal } from '../market/port.ts';
import type { FoundRows, UpgradeParts, UpgradeRun, Upgrades } from '../market/upgrade-types.ts';
import type { Row } from '../measure/row.ts';
import { configOptions } from './ask-engine.ts';
import { answer as answerOf, type Call } from './command.ts';
import { fileNote, fileNoteRows } from './held-build.ts';
import { isOwn, throwDefect, type RunText } from './held-run.ts';
import { upgradeParts } from './market-parts.ts';
import {
  headTeller,
  marketHead,
  marketRefused,
  nothingReady,
  standsText,
  type Context,
} from './market-run.ts';
import { answerOnBasis } from './measured-answer.ts';
import { pageOf } from './pages.ts';

/** One look at the run: what is ready, and what its numbers stand on. */
type Ready<Answer> = {
  readonly answer: Answer;
  readonly basis: Basis;
  readonly file: FileNote;
};

type Run<Answer> = Omit<UpgradeRun, 'report'> & { readonly report: (soFar: Answer) => void };

type MarketWork<Answer> = {
  readonly build: PobBuild;
  readonly search: (parts: UpgradeParts, run: Run<Answer>) => Promise<Result<Answer, Refusal>>;
  /** The searches of an answer. */
  readonly foundIn: (answer: Answer) => Pick<FoundRows, 'slots'> & Pick<Upgrades, 'base'>;
  /** What the run keeps of a measured row. */
  readonly keptOf: (row: Row) => unknown;
};

/** A market that let no search through is a refusal, never an answer with no rows. */
const refusedWhole = ({ slots }: Pick<FoundRows, 'slots'>): MarketRefusal | null => {
  const looks = lookedSlots(slots).map((slot) => slot.looks);
  const [refusal] = looks
    .flatMap(({ leftOut }) => leftOut)
    .flatMap(({ why }) => (why.kind === 'refused' ? [why.refusal] : []));
  return looks.some((each) => each.looks.length > 0) ? null : (refusal ?? null);
};

export const searchedFor = async <Answer>(
  { build, search, foundIn, keptOf }: MarketWork<Answer>,
  call: Call,
  { open, report, step }: Context,
): Promise<Result<Ready<Answer>, Refusal>> => {
  const options = await configOptions(build, call);
  if (!options.ok) {
    return options;
  }
  const file = await fileNote(build, call);
  if (!file.ok) {
    return file;
  }
  const readyOf = (answer: Answer): Ready<Answer> => ({
    answer,
    basis: basisOf(build, foundIn(answer).base.facts, call.versions[build.game]),
    file: file.value,
  });
  const tell = headTeller<Ready<Answer>>(open);
  const onRow = (row: Row): void => {
    report(keptOf(row));
  };
  const done = await search(upgradeParts({ build, options: options.value, onRow }, call), {
    ...{ signal: call.signal, step, wait: tell.wait },
    report: (soFar) => {
      tell.ready(readyOf(soFar));
    },
  });
  if (!done.ok) {
    return done;
  }
  const refusal = refusedWhole(foundIn(done.value));
  return refusal === null
    ? { ok: true, value: readyOf(done.value) }
    : { ok: false, error: marketRefused('Nothing was searched', refusal) };
};

type Words<Answer> = {
  readonly rows: (answer: Answer, parts: TextParts, stands: string) => readonly string[];
  readonly data: (answer: Answer, parts: TextParts) => object;
} & (
  | {
      /** How a cut answer is asked for in smaller parts. */
      readonly more: string;
    }
  | {
      /** The answer goes in pages, and these rows stand on each of them. */
      readonly head: (answer: Answer, parts: TextParts, stands: string) => readonly string[];
    }
);

/** A run of the command at any moment of it. */
export const marketRunText =
  <Answer>(
    { market: { site, nowMs }, clock }: Pick<Call, 'market' | 'clock'>,
    { rows, data, ...words }: Words<Answer>,
  ): RunText =>
  (run, { page }) => {
    throwDefect(run);
    const { ready: soFar, wait } = marketHead<Ready<Answer>>(run);
    const end =
      run.result?.ok === true
        ? z
            .custom<Result<Ready<Answer>, Refusal>>(isOwn, `the end of ${run.command}`)
            .parse(run.result.value)
        : null;
    if (end !== null && !end.ok) {
      return end;
    }
    const ready = end?.value ?? soFar;
    const stands = standsText(run, wait, clock.monoMs());
    if (ready === null) {
      return nothingReady(run, stands);
    }
    const { answer, basis, file } = ready;
    const parts = { site, nowMs: nowMs() };
    const told = [...rows(answer, parts, stands), '', ...fileNoteRows(file)];
    const facts = {
      ...{ run_id: run.runId, state: run.state, steps: run.steps },
      ...data(answer, parts),
      ...{ file, basis },
    };
    if ('more' in words) {
      return answerOnBasis(told, { basis, more: words.more, data: facts });
    }
    const shown = pageOf(told, page, {
      name: run.command,
      again: `\`run\` with \`run_id\` ${run.runId} and`,
      head: words.head(answer, parts, stands),
      foot: ['', ...basisRows(basis)],
    });
    return shown.ok ? answerOf(shown.value, '`page`', facts) : shown;
  };

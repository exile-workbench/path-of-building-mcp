// What moved a number between two states of a build (S44 R19, R20): the same build after changes, or another held one.
import type { Game, Result } from '@exile-workbench/contracts';
import type { Refusal } from '../answers/answer.ts';
import type { PobBuild } from '../builds/build.ts';
import type { AskedChange } from '../changes/change.ts';
import { lossesOf } from '../compare/difference.ts';
import { followSources } from '../compare/sources-follow.ts';
import type { Followed } from '../compare/sources-follow.ts';
import { whyOf } from '../compare/why-zero.ts';
import type { Explained } from '../engine/explain-request.ts';
import type { Measurement } from '../engine/protocol.ts';
import { measuredRow } from '../measure/measure.ts';
import type { MeasuredRow } from '../measure/row.ts';
import { rulerOf, squireRulers } from '../measure/score.ts';
import { endOf, figureOf, movedExplanation, readAskOf } from '../why/explain.ts';
import type { About, ExplainedEnds, Figure, Reading } from '../why/explain.ts';
import { formulasOf } from '../why/formulas.ts';
import { configOptions, explain } from './ask-engine.ts';
import { refusalOf, resolveCandidates } from './candidates.ts';
import { candidateName } from './change-words.ts';
import type { Answered, Call } from './command.ts';
import { readHeld } from './held-build.ts';
import { headOf, readingOf, refusedOutput } from './why-reading.ts';
import { whyAnswer } from './why-text.ts';

type Ends = { readonly before: Reading; readonly after: Reading };

/** Both ends of the asked figure. One that only one state has is not computed in the other, and keeps its label there. */
const bothEnds = (
  asked: string,
  { before, after }: Ends,
  { game, about }: { readonly game: Game; readonly about: About },
): Result<ExplainedEnds, Refusal> => {
  const [was, is] = [figureOf(asked, game, before), figureOf(asked, game, after)];
  const either = is ?? was;
  if (either === null) {
    return refusedOutput(asked, after);
  }
  const gone: Figure = { ...either, value: { kind: 'not computed here' } };
  return {
    ok: true,
    value: {
      before: endOf(was ?? gone, before, about),
      after: endOf(is ?? gone, after, about),
    },
  };
};

type SecondEnd = { readonly output: string; readonly page: number | undefined };

/** `against_id`: the other build is the first end, two requests (R19). */
export const againstBuild = async (
  builds: { readonly before: PobBuild; readonly after: PobBuild },
  { output, page }: SecondEnd,
  call: Call,
): Promise<Result<Answered, Refusal>> => {
  const { game } = builds.after;
  const options = await configOptions(builds.after, call);
  if (!options.ok) {
    return options;
  }
  const table = formulasOf(game);
  const asked = { asked: output, table };
  const after = await readingOf(builds.after, asked, call);
  if (!after.ok) {
    return after;
  }
  const before =
    builds.before.id === builds.after.id ? after : await readingOf(builds.before, asked, call);
  if (!before.ok) {
    return before;
  }
  const readings = { before: before.value, after: after.value };
  const ends = bothEnds(output, readings, { game, about: { table, options: options.value } });
  if (!ends.ok) {
    return ends;
  }
  const answer = movedExplanation(game, ends.value, null);
  const head = await headOf(builds.after, { answer, facts: after.value.facts }, call);
  return head.ok ? whyAnswer(head.value, { page }) : head;
};

type Changed = Extract<Explained<Measurement>, { readonly notes: unknown }>;

/** S41's row of the changes, from the two ends that are read already. Null = this build has no figure to rule by. */
const rowOfChanges = (
  game: Game,
  { name, followed }: { readonly name: string; readonly followed: Followed },
  { base, after, notes }: Changed,
): MeasuredRow | null => {
  const ruler = rulerOf(game, base);
  if (!ruler.ok) {
    return null;
  }
  const { changes, assumed } = followed;
  const tried = { base, after, notes, changes };
  const parts = { ...lossesOf(game, tried), ...whyOf(game, tried) };
  return measuredRow({ name, changes, marks: [] }, tried, {
    ruler: squireRulers(game, base)(changes) ?? ruler.value,
    parts: { ...parts, assumed: [...assumed, ...parts.assumed] },
  });
};

type AskedChanges = SecondEnd & {
  readonly id: string;
  readonly changes: readonly AskedChange[];
};

/** `changes`: both ends of one request (R19). */
export const withChanges = async (
  { id, changes, output, page }: AskedChanges,
  call: Call,
): Promise<Result<Answered, Refusal>> => {
  const read = await readHeld(id, call);
  if (!read.ok) {
    return read;
  }
  const { build, measured } = read.value;
  const { game } = build;
  const options = await configOptions(build, call);
  if (!options.ok) {
    return options;
  }
  const name = candidateName({ changes }, measured.facts);
  const made = await resolveCandidates(read.value, [{ name, changes }], call);
  if (!made.ok) {
    return made;
  }
  const [candidate] = made.value;
  if (candidate === undefined) {
    throw new Error('a list of changes gave no candidate');
  }
  if ('refused' in candidate) {
    return { ok: false, error: refusalOf(candidate.refused) };
  }
  // As `try` and `rank` measure it, so that the same changes give the same number.
  const about = { game, facts: measured.facts, options: options.value };
  const followed = followSources(about, candidate.changes);
  const table = formulasOf(game);
  const done = await explain(
    build,
    { changes: followed.changes, read: readAskOf(table, output) },
    call,
  );
  if (!done.ok) {
    return done;
  }
  if ('refused' in done.value) {
    return { ok: false, error: refusalOf(done.value.refused) };
  }
  if (done.value.after === null) {
    throw new Error('the engine explained the changes with one end');
  }
  const { base: before, after, notes } = done.value;
  const ends = bothEnds(
    output,
    { before, after },
    { game, about: { table, options: options.value } },
  );
  if (!ends.ok) {
    return ends;
  }
  const row = rowOfChanges(game, { name, followed }, done.value);
  const answer = movedExplanation(game, ends.value, { notes, changes: followed.changes, row });
  const head = await headOf(build, { answer, facts: after.facts }, call);
  return head.ok ? whyAnswer(head.value, { page }) : head;
};

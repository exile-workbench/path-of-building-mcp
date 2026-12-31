// The command `rank`: many candidates or a list by name, each measured by itself on one base and put in order. The work is a held run, so a list of minutes outlives the call that asked for it.
import type { Result } from '@exile-workbench/contracts';
import { z } from 'zod';
import type { Refusal } from '../answers/answer.ts';
import { basisOf } from '../answers/basis.ts';
import type { PobBuild } from '../builds/build.ts';
import { CandidateSchema, NamedListSchema } from '../changes/change.ts';
import type { AskedChange, AskedList, Candidate as AskedCandidate } from '../changes/change.ts';
import type { ConfigOption } from '../engine/protocol.ts';
import type { GuidePlan } from '../measure/guide.ts';
import type { Candidate } from '../measure/measure.ts';
import type { AskedState } from '../measure/place.ts';
import type { Row } from '../measure/row.ts';
import { BySchema } from '../measure/score.ts';
import type { By } from '../measure/score.ts';
import type { Runs } from '../runs/runs.ts';
import { alsoInArgument, statesIn } from './also-in.ts';
import { planAndOptions } from './ask-engine.ts';
import { itemIdsOf, listCandidates, resolveCandidates } from './candidates.ts';
import { candidateName } from './change-words.ts';
import { buildIdArgument, command, refuse } from './command.ts';
import type { Call, Command } from './command.ts';
import { heldBuild, readNow } from './held-build.ts';
import type { Read } from './held-build.ts';
import { answerOfRun, rowsArgument, waitArgument } from './held-run.ts';
import { skipGuideArgument } from './measured-answer.ts';
import { pageArgument } from './pages.ts';
import { changesOf, rankText } from './rank-text.ts';
import type { RankEnd, RankHead } from './rank-text.ts';

const LIMIT_MS = 900_000;
const MAX_CANDIDATES = 1500;

type Asked = {
  readonly what: readonly AskedCandidate[] | AskedList;
  readonly by: By | undefined;
  readonly states: readonly (readonly AskedChange[])[];
  readonly skip: string | undefined;
};

type Work = Parameters<Runs['start']>[0]['work'];
type Context = Parameters<Work>[0];

const isList = (what: Asked['what']): what is AskedList => 'list' in what;

type Made = { readonly candidates: readonly Candidate[]; readonly note: string | null };

const candidatesOf = async (
  read: Read,
  what: Asked['what'],
  call: Call,
): Promise<Result<Made, Refusal>> => {
  if (isList(what)) {
    return listCandidates(read, what, call);
  }
  const named = what.map((candidate) => ({
    name: candidateName(candidate, read.measured.facts),
    changes: candidate.changes,
  }));
  const made = await resolveCandidates(read, named, call);
  return made.ok ? { ok: true, value: { candidates: made.value, note: null } } : made;
};

type Prepared = Made & {
  readonly read: Read;
  readonly plan: GuidePlan;
  readonly options: readonly ConfigOption[];
  readonly alsoIn: readonly AskedState[];
};

const changesIn = ({ what }: Asked): readonly AskedChange[] =>
  isList(what) ? [] : what.flatMap((candidate) => candidate.changes);

/** All that stands before the first measurement. */
const prepared = async (
  build: PobBuild,
  asked: Asked,
  call: Call,
): Promise<Result<Prepared, Refusal>> => {
  const { what, skip } = asked;
  const read = await readNow(build, call);
  if (!read.ok) {
    return read;
  }
  const guided = await planAndOptions(build, { changes: changesIn(asked), skip }, call);
  if (!guided.ok) {
    return guided;
  }
  const alsoIn = await statesIn(read.value, asked.states, call);
  if (!alsoIn.ok) {
    return alsoIn;
  }
  const made = await candidatesOf(read.value, what, call);
  return made.ok
    ? {
        ok: true,
        value: { ...made.value, read: read.value, ...guided.value, alsoIn: alsoIn.value },
      }
    : made;
};

const ranked = async (
  { build, asked, call }: { readonly build: PobBuild; readonly asked: Asked; readonly call: Call },
  { report, open, expectRows }: Context,
): Promise<Result<RankEnd, Refusal>> => {
  const ready = await prepared(build, asked, call);
  if (!ready.ok) {
    return ready;
  }
  const { what, by } = asked;
  const { read, plan, options, candidates, note, alsoIn } = ready.value;
  expectRows(candidates.length);
  const told = new Set<Row>();
  const done = await call.measure({
    ...{ build, candidates, options, alsoIn, guide: plan.candidates, signal: call.signal },
    ...(call.runId === undefined ? {} : { runId: call.runId }),
    ...(by === undefined ? {} : { by }),
    onBase: ({ facts }, ruler, states) => {
      const head: RankHead = {
        ...{ buildId: build.id, file: read.file, ruler, note, states, first: plan.first },
        basis: basisOf(build, facts, call.versions[build.game]),
        per: isList(what) && what.list === 'passives' ? 'point' : 'row',
      };
      open(head);
    },
    onRow: (row) => {
      told.add(row);
      report(row);
    },
  });
  if (!done.ok) {
    return done;
  }
  const { rows, guide, recordNotes } = done.value;
  return { ok: true, value: { rest: rows.filter((row) => !told.has(row)), guide, recordNotes } };
};

const workOf =
  (build: PobBuild, asked: Asked, caller: Call): Work =>
  async (context) => {
    const call: Call = { ...caller, signal: context.signal, runId: context.runId };
    return ranked({ build, asked, call }, context);
  };

export const rankCommand: Command = command({
  name: 'rank',
  purpose:
    'Measures many candidates on one held build and puts them in order: use it to find the best anoint, support, passive, rune or item, by a `list` name or by `candidates` of your own. It returns the best first, then the table: rows that break nothing first, each with its score, both ends of the main numbers and why it reads so, and the refused ones with their reason. A table longer than `rows` or one answer has pages: the first line says which rows these are and the last one names the `run` call that shows the next. A long list answers what is ready after `wait_s` with a `run_id` for `run`. It knows no price and makes no item.',
  args: z.strictObject({
    build_id: buildIdArgument(),
    candidates: z
      .array(CandidateSchema)
      .min(1)
      .max(MAX_CANDIDATES)
      .optional()
      .describe(
        'The states to compare, each a list of `changes` as `try` takes them, with a `name` if you want one. Either this or `list`',
      ),
    list: NamedListSchema.optional().describe(
      'A list made of Path of Building\'s own data. For example {"list": "anoints"} or {"list": "supports", "skill": "Lightning Arrow"}',
    ),
    by: BySchema.optional(),
    also_in: alsoInArgument(
      'Each candidate is measured in each of them too, against the build in that state. One that breaks something in any of them stands among those that break, and the score stays that of the build as given. Every state measures the whole list once more.',
    ),
    rows: rowsArgument(),
    page: pageArgument(),
    wait_s: waitArgument(),
    skip_guide: skipGuideArgument(),
  }),
  run: async (args, call) => {
    const { build_id: id, candidates, list, by, rows, page, wait_s: waitS } = args;
    const { also_in: states = [] } = args;
    const what = candidates ?? list;
    if (what === undefined || (candidates !== undefined && list !== undefined)) {
      return refuse(
        'bad-arguments',
        '`rank` takes exactly one of `candidates` and `list`. Nothing was measured.',
        '`candidates`: states of your own; `list`: anoints, supports, passives, runes, items or uniques',
      );
    }
    const build = await heldBuild(id, call);
    if (!build.ok) {
      return build;
    }
    const asked: Asked = { what, by, states, skip: args.skip_guide };
    return answerOfRun(
      {
        ...{ command: 'rank', args, limit: { ms: LIMIT_MS, from: 'first-row' } },
        pin: () => call.items.pin(itemIdsOf([changesIn(asked), ...states].flat(), call.items)),
        work: workOf(build.value, asked, call),
      },
      {
        ...{ waitS, rows, page, text: rankText(call.items.idOf) },
        ...{ build: build.value, measuredOf: changesOf },
      },
      call,
    );
  },
});

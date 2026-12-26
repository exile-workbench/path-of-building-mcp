// The command `upgrades` (S42 R18 to R31, R41): the listings of the trade site that make a held build better, measured in Path of Building. The work is a held run: the bank and the engines take minutes.
import { DivineSchema, type Result } from '@exile-workbench/contracts';
import { z } from 'zod';
import type { Refusal } from '../answers/answer.ts';
import { basisOf, type Basis } from '../answers/basis.ts';
import type { FileNote, PobBuild } from '../builds/build.ts';
import { lookedSlots } from '../market/gains.ts';
import type { MarketRefusal } from '../market/port.ts';
import { upgradesData, upgradesRows } from '../market/rows.ts';
import type { UpgradeAsk, Upgrades } from '../market/upgrade-types.ts';
import { createUpgrades } from '../market/upgrades.ts';
import { BySchema } from '../measure/score.ts';
import { configOptions } from './ask-engine.ts';
import { buildIdArgument, command, refuse, type Call, type Command } from './command.ts';
import { fileNote, fileNoteRows, heldBuild } from './held-build.ts';
import { answerOfRun, isOwn, throwDefect, waitArgument, type RunText } from './held-run.ts';
import { upgradeParts } from './market-parts.ts';
import {
  headTeller,
  marketHead,
  MARKET_LIMIT,
  marketRefused,
  nothingReady,
  standsText,
  type Context,
} from './market-run.ts';
import { answerOnBasis, skipGuideArgument } from './measured-answer.ts';
import { changesOf } from './rank-text.ts';

const TOP = 5;
const MAX_TOP = 10;
const MAX_MUST = 10;

/** One look at the run: what is ready, and what its numbers stand on. */
type Ready = { readonly answer: Upgrades; readonly basis: Basis; readonly file: FileNote };

type Asked = {
  readonly ask: UpgradeAsk & { readonly build: PobBuild };
  /** Null = the whole build. */
  readonly place: { readonly slot: string; readonly type: string | null } | null;
};

/** The failure matrix of S42: a market that let no search through is a refusal, never an answer with no rows. */
const refusedWhole = ({ slots }: Upgrades): MarketRefusal | null => {
  const looks = lookedSlots(slots).map((slot) => slot.looks);
  const [refusal] = looks
    .flatMap(({ leftOut }) => leftOut)
    .flatMap(({ why }) => (why.kind === 'refused' ? [why.refusal] : []));
  return looks.some((each) => each.looks.length > 0) ? null : (refusal ?? null);
};

const searched = async (
  { ask, place }: Asked,
  call: Call,
  { open, report, step }: Context,
): Promise<Result<Ready, Refusal>> => {
  const { build } = ask;
  const options = await configOptions(build, call);
  if (!options.ok) {
    return options;
  }
  const file = await fileNote(build, call);
  if (!file.ok) {
    return file;
  }
  const readyOf = (answer: Upgrades): Ready => ({
    answer,
    basis: basisOf(build, answer.base.facts, call.versions[build.game]),
    file: file.value,
  });
  const tell = headTeller<Ready>(open);
  const run = {
    ...{ signal: call.signal, step, wait: tell.wait },
    report: (soFar: Upgrades) => {
      tell.ready(readyOf(soFar));
    },
  };
  const upgrades = createUpgrades(
    upgradeParts({ build, options: options.value, onRow: report }, call),
  );
  const done = await (place === null
    ? upgrades.all(ask, run)
    : upgrades.slot({ ...ask, ...place }, run));
  if (!done.ok) {
    return done;
  }
  const refusal = refusedWhole(done.value);
  return refusal === null
    ? { ok: true, value: readyOf(done.value) }
    : { ok: false, error: marketRefused('Nothing was searched', refusal) };
};

/** A run of `upgrades` at any moment of it. */
export const upgradesRunText =
  ({ market: { site, nowMs }, clock }: Pick<Call, 'market' | 'clock'>): RunText =>
  (run) => {
    throwDefect(run);
    const { ready: soFar, wait } = marketHead<Ready>(run);
    const end =
      run.result?.ok === true
        ? z.custom<Result<Ready, Refusal>>(isOwn, 'the end of upgrades').parse(run.result.value)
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
    return answerOnBasis([...upgradesRows(answer, parts, stands), '', ...fileNoteRows(file)], {
      basis,
      more: 'ask again with a smaller `top`, or for one slot',
      data: {
        ...{ run_id: run.runId, state: run.state, steps: run.steps },
        ...upgradesData(answer, parts),
        ...{ file, basis },
      },
    });
  };

export const upgradesCommand: Command = command({
  name: 'upgrades',
  purpose:
    'Searches the trade site for items that make a held build better and measures each in Path of Building: use it for "what can be bought for this slot" or, with `all`, for the whole build, with a budget in `cap`. It returns the best measured listing in its first line, then the rows with their losses, price, handle and the search that found them, what was not searched and why, and what it spent. It takes minutes: past `wait_s` it answers what is ready with a `run_id` for `run`. A slot costs at most 6 searches, a build 16. It measures the best hits of a weighted search, so a better item outside them is possible, and it advises no purchase.',
  args: z.strictObject({
    build_id: buildIdArgument(),
    slot: z
      .string()
      .min(1)
      .max(64)
      .optional()
      .describe(
        "The slot to search for by Path of Building's name, for example Ring 1, Body Armour, Weapon 1 or Jewel 12345. Either this or `all`",
      ),
    all: z
      .literal(true)
      .optional()
      .describe(
        'true = every slot of the build, with a page or two for each. Either this or `slot`',
      ),
    cap: z
      .number()
      .positive()
      .max(1_000_000)
      .optional()
      .describe('The budget for one item in divine. Without it any price is shown'),
    must: z
      .array(z.string().trim().min(1).max(300))
      .min(1)
      .max(MAX_MUST)
      .optional()
      .describe(
        'Lines every found item has to have, as the game writes them, for example "+10% to all Elemental Resistances". The number is the least that is taken',
      ),
    by: BySchema.optional(),
    top: z
      .int()
      .min(1)
      .max(MAX_TOP)
      .default(TOP)
      .describe('How many of the best rows the answer shows'),
    later: z
      .literal(true)
      .optional()
      .describe('true = items the character cannot wear yet are searched for too'),
    type: z
      .string()
      .min(1)
      .max(64)
      .optional()
      .describe(
        'The kind of item for an empty slot that takes several, for example Quiver or Focus',
      ),
    skip_guide: skipGuideArgument(),
    wait_s: waitArgument(),
  }),
  run: async (args, call) => {
    const { build_id: id, slot, all, cap, by, must = [], top, later, type, wait_s: waitS } = args;
    const { skip_guide: skipGuide } = args;
    if ((slot === undefined) === (all === undefined)) {
      return refuse(
        'bad-arguments',
        '`upgrades` takes exactly one of `slot` and `all`. Nothing was searched.',
        '`slot`: one slot, for example Ring 1; `all`: true for the whole build',
      );
    }
    const build = await heldBuild(id, call);
    if (!build.ok) {
      return build;
    }
    const asked: Asked = {
      ask: {
        ...{ build: build.value, must, top, later: later === true },
        cap: cap === undefined ? null : DivineSchema.parse(cap),
        ...(by === undefined ? {} : { by }),
        ...(skipGuide === undefined ? {} : { skipGuide }),
      },
      place: slot === undefined ? null : { slot, type: type ?? null },
    };
    return answerOfRun(
      {
        ...{ command: 'upgrades', args, limit: MARKET_LIMIT },
        work: async (context) =>
          searched(asked, { ...call, signal: context.signal, runId: context.runId }, context),
      },
      {
        ...{ waitS, rows: top, text: upgradesRunText(call) },
        ...{ build: build.value, measuredOf: changesOf },
      },
      call,
    );
  },
});

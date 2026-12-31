// The command `upgrades`: the listings of the trade site that make a held build better, measured in Path of Building. The work is a held run: the bank and the engines take minutes.
import { DivineSchema } from '@exile-workbench/contracts';
import { z } from 'zod';
import type { PobBuild } from '../builds/build.ts';
import type { AskedChange } from '../changes/change.ts';
import { MUST_ASKS } from '../market/head.ts';
import { upgradesData, upgradesRows } from '../market/rows.ts';
import type { UpgradeAsk, Upgrades } from '../market/upgrade-types.ts';
import { createUpgrades } from '../market/upgrades.ts';
import { BySchema } from '../measure/score.ts';
import { alsoInArgument, statesOfBuild } from './also-in.ts';
import { itemIdsOf } from './candidates.ts';
import { buildIdArgument, command, refuse, type Call, type Command } from './command.ts';
import { heldBuild } from './held-build.ts';
import { answerOfRun, waitArgument, type RunText } from './held-run.ts';
import { marketRunText, searchedFor } from './market-answer.ts';
import { MARKET_LIMIT, type Context } from './market-run.ts';
import { skipGuideArgument } from './measured-answer.ts';
import { changesOf } from './rank-text.ts';

const TOP = 5;
const MAX_TOP = 10;
const MAX_MUST = 10;

type Asked = {
  readonly ask: UpgradeAsk & { readonly build: PobBuild };
  /** Null = the whole build. */
  readonly place: { readonly slot: string; readonly type: string | null } | null;
  readonly states: readonly (readonly AskedChange[])[];
};

const searched = async (
  { ask: given, place, states }: Asked,
  call: Call,
  context: Context,
): ReturnType<typeof searchedFor<Upgrades>> =>
  searchedFor<Upgrades>(
    {
      build: given.build,
      search: async (parts, run) => {
        const alsoIn = await statesOfBuild(given.build, states, call);
        if (!alsoIn.ok) {
          return alsoIn;
        }
        const ask = { ...given, alsoIn: alsoIn.value };
        const upgrades = createUpgrades(parts);
        return place === null ? upgrades.all(ask, run) : upgrades.slot({ ...ask, ...place }, run);
      },
      foundIn: (answer) => answer,
      keptOf: (row) => row,
    },
    call,
    context,
  );

/** A run of `upgrades` at any moment of it. */
export const upgradesRunText = (call: Pick<Call, 'market' | 'clock'>): RunText =>
  marketRunText<Upgrades>(call, {
    ...{ rows: upgradesRows, data: upgradesData },
    more: 'ask again with a smaller `top`, or for one slot',
  });

export const upgradesCommand: Command = command({
  name: 'upgrades',
  purpose:
    'Searches the trade site for items that make a held build better and measures each in Path of Building: use it for "what can be bought for this slot" or, with `all`, for the whole build, with a budget in `cap`. It returns the best measured listing in its first line, then the rows with their losses, price, handle and the search that found them, what was not searched and why, and what it spent. It takes minutes: past `wait_s` it answers what is ready with a `run_id` for `run`. A slot costs at most 6 searches, a build 19. It measures the best hits of a weighted search, so a better item outside them is possible, and it advises no purchase.',
  args: z.strictObject({
    build_id: buildIdArgument(),
    slot: z
      .string()
      .min(1)
      .max(64)
      .optional()
      .describe(
        "The slot to search for by Path of Building's name, for example Ring 1, Body Armour, Weapon 1 or Jewel 12345. A slot of the Squire is named after him: Squire Gloves. Either this or `all`",
      ),
    all: z
      .literal(true)
      .optional()
      .describe(
        'true = every slot the character wears, with a page or two for each; those of the Squire are asked for one by one. Either this or `slot`',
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
        `Lines every found item has to have, as the game writes them, for example "+10% to all Elemental Resistances". The number is the least that is taken. Each is ${MUST_ASKS}`,
      ),
    by: BySchema.optional(),
    also_in: alsoInArgument(
      'Each found listing is measured in each of them too, against the build in that state. One that breaks something in any of them stands among those that break and is not named as the best, and the score stays that of the build as given. Every state measures each listing once more.',
    ),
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
    const { skip_guide: skipGuide, also_in: states = [] } = args;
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
      states,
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
        pin: () => call.items.pin(itemIdsOf(states.flat(), call.items)),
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

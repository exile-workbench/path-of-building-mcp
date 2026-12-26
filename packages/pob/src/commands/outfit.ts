// The command `outfit`: the best set of found items for one budget, every set measured whole, and the order to buy it in. The work is a held run: the bank and the engines take minutes.
import { DivineSchema, type Result } from '@exile-workbench/contracts';
import { z } from 'zod';
import type { Refusal } from '../answers/answer.ts';
import type { PobBuild } from '../builds/build.ts';
import { createOutfit } from '../market/outfit/outfit.ts';
import { outfitData, outfitRows } from '../market/outfit/text.ts';
import type { Outfit, OutfitAsk } from '../market/outfit/types.ts';
import { ConfigChangesSchema, type AskedChange } from '../changes/change.ts';
import type { AskedState } from '../market/outfit/states.ts';
import { BySchema } from '../measure/score.ts';
import { refusalOf, resolveCandidates } from './candidates.ts';
import { candidateName } from './change-words.ts';
import { buildIdArgument, command, type Call, type Command } from './command.ts';
import { heldBuild, readNow } from './held-build.ts';
import { answerOfRun, waitArgument, type RunText } from './held-run.ts';
import { marketRunText, searchedFor } from './market-answer.ts';
import { MARKET_LIMIT } from './market-run.ts';

const TOP = 3;
const MAX_TOP = 5;
const MAX_SLOTS = 30;
const MAX_HOLDS = 20;
const MAX_STATES = 4;

type Asked = Omit<OutfitAsk, 'alsoIn'> & { readonly build: PobBuild };

/** A run of `outfit` at any moment of it. */
export const outfitRunText = (call: Pick<Call, 'market' | 'clock'>): RunText =>
  marketRunText<Outfit>(call, {
    ...{ rows: outfitRows, data: outfitData },
    more: 'ask again with a smaller `top`, or for fewer slots',
  });

/** The asked states as the engine takes them. One it cannot take refuses the call: no set would be proven in it. */
const statesIn = async (
  build: PobBuild,
  asked: readonly (readonly AskedChange[])[],
  call: Call,
): Promise<Result<readonly AskedState[], Refusal>> => {
  if (asked.length === 0) {
    return { ok: true, value: [] };
  }
  const read = await readNow(build, call);
  if (!read.ok) {
    return read;
  }
  const named = asked.map((changes) => ({
    name: candidateName({ changes }, read.value.measured.facts),
    changes,
  }));
  const candidates = await resolveCandidates(read.value, named, call);
  if (!candidates.ok) {
    return candidates;
  }
  const states: AskedState[] = [];
  for (const candidate of candidates.value) {
    if ('refused' in candidate) {
      return { ok: false, error: refusalOf(candidate.refused) };
    }
    states.push(candidate);
  }
  return { ok: true, value: states };
};

export const outfitCommand: Command = command({
  name: 'outfit',
  purpose:
    'Finds the best set of items for one budget: it searches the trade site for several slots of a held build, puts the found items together and measures every set whole in Path of Building. Use it for "what do I buy for 10 divine", and `upgrades` for a single slot. It returns the best set and a clearly cheaper one with their items, prices, handles, gains and losses, and the order to buy the best one in. No set breaks what holds now: requirements, Spirit, resistances at their cap and every `hold`, and without `by` no figure of the score and no hit pool falls by more than 1%. The character gets no slower, and a build with a planted banner is held with it down too. It takes minutes: past `wait_s` it answers what is ready with a `run_id` for `run`. It costs at most 36 searches. Not every combination is measured, so a better set is possible, and it advises no purchase.',
  args: z.strictObject({
    build_id: buildIdArgument(),
    budget: z
      .number()
      .positive()
      .max(1_000_000)
      .describe('What the whole set may cost in divine, all its items together'),
    slots: z
      .array(z.string().min(1).max(64))
      .min(1)
      .max(MAX_SLOTS)
      .optional()
      .describe(
        "The slots to search for by Path of Building's names, for example Ring 1, Body Armour or Squire Gloves. Without it: every slot `upgrades` searches with `all`, and those the Squire wears when the build lives by his damage",
      ),
    by: BySchema.optional(),
    hold: z
      .array(
        z.strictObject({
          stat: z
            .string()
            .min(1)
            .max(200)
            .describe("An output by Path of Building's name, as `stats` prints it"),
          least: z.number().describe('The least it may be with the set on'),
        }),
      )
      .min(1)
      .max(MAX_HOLDS)
      .optional()
      .describe(
        'Floors every answered set has to keep, for example {"stat": "Life", "least": 2000}. Resistances at their cap are kept without it, and without `by` 99% of each figure of the score and of each hit pool too: a floor for the same stat stands in place of that one, and so does one for EffectiveMovementSpeedMod, the movement speed, which is kept with `by` too',
      ),
    later: z
      .literal(true)
      .optional()
      .describe('true = items that cannot be worn yet are let into a set too'),
    also_in: z
      .array(ConfigChangesSchema)
      .max(MAX_STATES)
      .optional()
      .describe(
        'Other states of the build that every answered set has to hold in too, each a list of the config changes `change` takes, for example [[{"kind":"config","option":"bannerPlanted","value":false}]] for a banner that is not always up. Without it a build that counts a planted banner is held in the state with it down, and an empty list switches that off. The score stays that of the build as given. A floor the build itself is under in a state is held there at 99% at least of what the build has there',
      ),
    top: z.int().min(1).max(MAX_TOP).default(TOP).describe('How many sets the answer shows'),
    wait_s: waitArgument(),
  }),
  run: async (args, call) => {
    const { build_id: id, budget, slots, by, hold = [], later, top, wait_s: waitS } = args;
    const { also_in: states } = args;
    const build = await heldBuild(id, call);
    if (!build.ok) {
      return build;
    }
    const ask: Asked = {
      ...{ build: build.value, hold, top, later: later === true },
      ...{ budget: DivineSchema.parse(budget), slots: slots ?? null },
      ...(by === undefined ? {} : { by }),
    };
    return answerOfRun(
      {
        ...{ command: 'outfit', args, limit: MARKET_LIMIT },
        work: async (context) => {
          const own = { ...call, signal: context.signal, runId: context.runId };
          return searchedFor<Outfit>(
            {
              build: ask.build,
              search: async (parts, run) => {
                const search = createOutfit(parts);
                if (states === undefined) {
                  return search({ ...ask, alsoIn: null }, run);
                }
                const alsoIn = await statesIn(ask.build, states, own);
                return alsoIn.ok ? search({ ...ask, alsoIn: alsoIn.value }, run) : alsoIn;
              },
              foundIn: ({ found }) => found,
              // A set holds every output that moved: the head has what is answered, the run the names.
              keptOf: ({ name }) => ({ name }),
            },
            own,
            context,
          );
        },
      },
      {
        ...{ waitS, rows: top, text: outfitRunText(call) },
        // A state is a whole set of someone's items: the log keeps none of them.
        ...{ build: build.value, measuredOf: () => null },
      },
      call,
    );
  },
});

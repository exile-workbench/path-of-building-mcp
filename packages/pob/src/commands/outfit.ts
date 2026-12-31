// The command `outfit`: the best set of found items for one budget, every set measured whole, and the order to buy it in. The work is a held run: the bank and the engines take minutes.
import { DivineSchema } from '@exile-workbench/contracts';
import { z } from 'zod';
import type { PobBuild } from '../builds/build.ts';
import { createOutfit } from '../market/outfit/outfit.ts';
import { outfitData, outfitRows } from '../market/outfit/text.ts';
import type { Outfit, OutfitAsk } from '../market/outfit/types.ts';
import { BySchema } from '../measure/score.ts';
import { alsoInArgument, statesOfBuild } from './also-in.ts';
import { itemIdsOf } from './candidates.ts';
import { buildIdArgument, command, type Call, type Command } from './command.ts';
import { heldBuild } from './held-build.ts';
import { answerOfRun, waitArgument, type RunText } from './held-run.ts';
import { marketRunText, searchedFor } from './market-answer.ts';
import { HoldsSchema, MARKET_LIMIT } from './market-run.ts';

const TOP = 3;
const MAX_TOP = 5;
const MAX_SLOTS = 30;

type Asked = Omit<OutfitAsk, 'alsoIn'> & { readonly build: PobBuild };

/** A run of `outfit` at any moment of it. */
export const outfitRunText = (call: Pick<Call, 'market' | 'clock'>): RunText =>
  marketRunText<Outfit>(call, {
    ...{ rows: outfitRows, data: outfitData },
    more: 'ask again with a smaller `top`, or for fewer slots',
  });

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
    hold: HoldsSchema.optional().describe(
      'Floors every answered set has to keep, for example {"stat": "Life", "least": 2000}. Resistances at their cap are kept without it, and without `by` 99% of each figure of the score and of each hit pool too: a floor for the same stat stands in place of that one, and so does one for EffectiveMovementSpeedMod, the movement speed, which is kept with `by` too',
    ),
    later: z
      .literal(true)
      .optional()
      .describe('true = items that cannot be worn yet are let into a set too'),
    also_in: alsoInArgument(
      'Every answered set has to hold in each of them too, and the score stays that of the build as given. Without it a build that counts a banner planted by hand is held in the state with that banner down, and an empty list switches that off. A floor the build itself is under in a state is held there at 99% at least of what the build has there.',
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
        pin: () => call.items.pin(itemIdsOf((states ?? []).flat(), call.items)),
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
                const alsoIn = await statesOfBuild(ask.build, states, own);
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

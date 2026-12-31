// The command `search`: a trade query of the caller's own, or a link of the trade site that holds one, with each listing it finds measured on a held build. The work is a held run: the bank and the engines take minutes.
import type { Result } from '@exile-workbench/contracts';
import { z } from 'zod';
import type { Refusal } from '../answers/answer.ts';
import type { PobBuild } from '../builds/build.ts';
import type { AskedChange } from '../changes/change.ts';
import { idsNotListed, queryOfJson, queryOfLink, type OwnQuery } from '../market/own-query.ts';
import { ownSearchData, ownSearchHead, ownSearchRows } from '../market/own-search-text.ts';
import {
  createOwnSearch,
  MOST_LISTINGS,
  type OwnAsk,
  type OwnSearch,
} from '../market/own-search.ts';
import { BySchema } from '../measure/score.ts';
import { alsoInArgument, statesOfBuild } from './also-in.ts';
import { itemIdsOf } from './candidates.ts';
import { buildIdArgument, command, refuse, type Call, type Command } from './command.ts';
import { heldBuild } from './held-build.ts';
import { answerOfRun, waitArgument, type RunText } from './held-run.ts';
import { marketRunText, searchedFor } from './market-answer.ts';
import { HoldsSchema, MARKET_LIMIT, type Context } from './market-run.ts';
import { skipGuideArgument } from './measured-answer.ts';
import { pageArgument } from './pages.ts';
import { changesOf } from './rank-text.ts';
import { firstOf } from './words.ts';

const NAMED = 5;

type Asked = Omit<OwnAsk, 'alsoIn'> & {
  readonly build: PobBuild;
  readonly states: readonly (readonly AskedChange[])[];
};

/** The site's own words name no id, so the ones that look wrong are named beside them. */
const withIds = (refusal: Refusal, { own, build }: Asked, { market }: Call): Refusal => {
  const ids = idsNotListed(own, market.siteStats(build.game));
  return refusal.code !== 'market-refused' || refusal.hint !== undefined || ids.length === 0
    ? refusal
    : {
        ...refusal,
        hint: `Path of Building's list of the site's lines does not have: ${firstOf(ids, NAMED)}`,
      };
};

const searched = async (
  asked: Asked,
  call: Call,
  context: Context,
): ReturnType<typeof searchedFor<OwnSearch>> => {
  const done = await searchedFor<OwnSearch>(
    {
      build: asked.build,
      search: async (parts, run) => {
        const { states, ...ask } = asked;
        const alsoIn = await statesOfBuild(ask.build, states, call);
        return alsoIn.ok ? createOwnSearch(parts)({ ...ask, alsoIn: alsoIn.value }, run) : alsoIn;
      },
      foundIn: (answer) => answer,
      keptOf: (row) => row,
    },
    call,
    context,
  );
  return done.ok ? done : { ok: false, error: withIds(done.error, asked, call) };
};

/** A run of `search` at any moment of it. */
export const searchRunText = (call: Pick<Call, 'market' | 'clock'>): RunText =>
  marketRunText<OwnSearch>(call, {
    ...{ rows: ownSearchRows, data: ownSearchData, head: ownSearchHead },
  });

type Given = {
  readonly query?: Readonly<Record<string, unknown>> | undefined;
  readonly link?: string | undefined;
};

const ownQuery = (
  { query, link }: Given,
  { game }: PobBuild,
  { market: { site, siteStats } }: Call,
): Result<OwnQuery, Refusal> => {
  if (query !== undefined && link === undefined) {
    return queryOfJson(query, siteStats(game));
  }
  if (link !== undefined && query === undefined) {
    return queryOfLink(link, { site, game, lines: siteStats(game) });
  }
  return refuse(
    'bad-arguments',
    '`search` takes exactly one of `query` and `link`. Nothing was searched.',
    "`query`: the JSON of a search as the trade site's own API takes it; `link`: a link of the trade site",
  );
};

export const searchCommand: Command = command({
  name: 'search',
  purpose: `Sends a trade query of your own to the trade site and measures what it finds on a held build in Path of Building: use it when you know what to ask for, with your own weights, floors and filters, or when the user gives a link of the trade site. \`upgrades\` makes its own query. It returns the best measured listing in its first line, then every measured one with its losses, price and handle, and the link of the search with its weights. It reads the first ${String(MOST_LISTINGS)} listings in the order of the query, instant buyout only, for one search and at most five fetches. A long answer goes in pages: \`run\` with its \`run_id\` and \`page\` shows the others without another search. Past \`wait_s\` it answers what is ready. It advises no purchase.`,
  args: z.strictObject({
    build_id: buildIdArgument(),
    slot: z
      .string()
      .min(1)
      .max(64)
      .describe(
        "The slot the found items are measured in, by Path of Building's name, for example Ring 1, Jewel 12345 or, for one of the Squire, Squire Gloves",
      ),
    query: z
      .record(z.string(), z.unknown())
      .optional()
      .describe(
        'The search as JSON, as the trade site\'s own API takes it: `query` with `name`, `type`, `stats` and `filters`, and `sort`. A group of the type `weight` holds the weights, its `value.min` the least sum. With such a group and no `sort` it is sorted by that sum. In place of an `id` a filter takes the words of its line, and `type` when it is not explicit: {"line": "# to maximum Life", "type": "implicit", "value": {"min": 10}}. Either this or `link`',
      ),
    link: z
      .string()
      .min(1)
      .max(60_000)
      .optional()
      .describe(
        'A link of the trade site that holds its query: every link of a Path of Exile 2 search does. One that holds only the id of a search is refused. Either this or `query`',
      ),
    by: BySchema.optional(),
    also_in: alsoInArgument(
      'Each found listing is measured in each of them too, against the build in that state. One that breaks something in any of them stands among those that break and is not named as the best, and the score stays that of the build as given. Every state measures each listing once more.',
    ),
    hold: HoldsSchema.optional().describe(
      'Floors for the build with the item on, for example {"stat": "Life", "least": 2000}. A listing that takes the build under one stands apart, with the figure',
    ),
    skip_guide: skipGuideArgument(),
    page: pageArgument(),
    wait_s: waitArgument(),
  }),
  run: async (args, call) => {
    const { build_id: id, slot, query, link, by, hold = [], page, wait_s: waitS } = args;
    const { skip_guide: skipGuide, also_in: states = [] } = args;
    const build = await heldBuild(id, call);
    if (!build.ok) {
      return build;
    }
    const own = ownQuery({ query, link }, build.value, call);
    if (!own.ok) {
      return own;
    }
    const asked: Asked = {
      ...{ build: build.value, slot, own: own.value, hold, states },
      ...(by === undefined ? {} : { by }),
      ...(skipGuide === undefined ? {} : { skipGuide }),
    };
    return answerOfRun(
      {
        ...{ command: 'search', args, limit: MARKET_LIMIT },
        pin: () => call.items.pin(itemIdsOf(states.flat(), call.items)),
        work: async (context) =>
          searched(asked, { ...call, signal: context.signal, runId: context.runId }, context),
      },
      {
        ...{ waitS, rows: MOST_LISTINGS, page, text: searchRunText(call) },
        ...{ build: build.value, measuredOf: changesOf },
      },
      call,
    );
  },
});

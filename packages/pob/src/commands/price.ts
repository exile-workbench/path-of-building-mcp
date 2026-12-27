// The command `price`: what an item is asked for, alone or every item and gem of a build, each price with its source, its time and what it does not count.
import { GameSchema, type Game, type Result } from '@exile-workbench/contracts';
import { z } from 'zod';
import type { Refusal } from '../answers/answer.ts';
import type { PobBuild } from '../builds/build.ts';
import type { EquippedItem } from '../engine/protocol.ts';
import { lookupRefusal } from '../market/listings/store.ts';
import { CORRUPTED_RULE, handleText, priceText } from '../market/price/answer.ts';
import { anointPrice } from '../market/price/anoint.ts';
import { wornItems } from '../market/price/build-items.ts';
import {
  buildPriceRows,
  priceBuild,
  totalOf,
  type BuildPrice,
} from '../market/price/build-total.ts';
import { priceByName } from '../market/price/by-name.ts';
import { corruptedCopies } from '../market/price/corrupted-copies.ts';
import {
  priceHandle,
  priceOne,
  type PriceDesk,
  type PricedItem,
} from '../market/price/one-item.ts';
import {
  SPEND_LIMITS,
  type HandlePrice,
  type ItemPrice,
  type SpendLimit,
  type StoredListing,
} from '../market/types.ts';
import { createAsker, type Asker } from '../market/waits.ts';
import { measure } from './ask-engine.ts';
import { answer, buildIdArgument, command, refuse, type Call, type Command } from './command.ts';
import { heldBuild } from './held-build.ts';
import { answerOfRun, isOwn, throwDefect, waitArgument, type RunText } from './held-run.ts';
import { anointsOf } from './market-parts.ts';
import {
  headTeller,
  marketHead,
  MARKET_LIMIT,
  marketRefused,
  nothingReady,
  standsText,
  type Context,
} from './market-run.ts';

const MAX_TEXT = 16_384;

type Args = {
  readonly handle?: string | undefined;
  readonly text?: string | undefined;
  readonly game?: Game | undefined;
  readonly id?: string | undefined;
  readonly slot?: string | undefined;
  readonly all?: true | undefined;
};

/** What is asked, once the arguments are one of the four ways. */
type Asked =
  | { readonly kind: 'handle'; readonly listing: StoredListing }
  | { readonly kind: 'text'; readonly game: Game; readonly text: string }
  | { readonly kind: 'slot'; readonly build: PobBuild; readonly slot: string }
  | { readonly kind: 'build'; readonly build: PobBuild };

type Priced =
  | {
      readonly kind: 'item';
      readonly what: string;
      readonly price: ItemPrice;
      readonly searches: number;
    }
  | {
      readonly kind: 'handle';
      readonly what: string;
      readonly price: HandlePrice;
      readonly searches: number;
    }
  | { readonly kind: 'build'; readonly price: BuildPrice };

const ONE_OF =
  '`item_id` of a found listing; `text` with `game`; `build_id` with `slot`; or `build_id` with `all`';

const askedOf = async (args: Args, call: Call): Promise<Result<Asked, Refusal>> => {
  const { handle, text, game, id, slot } = args;
  const given = Object.entries(args)
    .filter(([, value]) => value !== undefined)
    .map(([name]) => name)
    .join(' ');
  if (given === 'handle' && handle !== undefined) {
    const { listings, nowMs } = call.market;
    const found = await listings.get(handle);
    return found.kind === 'listing'
      ? { ok: true, value: { kind: 'handle', listing: found.listing } }
      : { ok: false, error: lookupRefusal(handle, found, nowMs()) };
  }
  if (given === 'text game' && text !== undefined && game !== undefined) {
    return { ok: true, value: { kind: 'text', game, text } };
  }
  if ((given === 'id slot' || given === 'id all') && id !== undefined) {
    const build = await heldBuild(id, call);
    if (!build.ok) {
      return build;
    }
    const { value } = build;
    const asked: Asked =
      slot === undefined ? { kind: 'build', build: value } : { kind: 'slot', build: value, slot };
    return { ok: true, value: asked };
  }
  return refuse(
    'bad-arguments',
    '`price` takes exactly one of four ways to name what is priced. Nothing was asked.',
    ONE_OF,
  );
};

const gameOf = (asked: Asked): Game => {
  switch (asked.kind) {
    case 'handle':
      return asked.listing.game;
    case 'text':
      return asked.game;
    case 'slot':
    case 'build':
      return asked.build.game;
  }
};

const PURPOSES = {
  handle: 'pob price listing',
  text: 'pob price item text',
  slot: 'pob price slot',
  build: 'pob price all',
} as const satisfies Readonly<Record<Asked['kind'], string>>;

type Desk = PriceDesk & { readonly asker: Asker };

/** The rates are read once for the whole run. With none, only a price in divine can be compared. */
const deskOf = async (
  asked: Asked,
  wait: Parameters<typeof createAsker>[0]['report'],
  { market, clock, signal }: Call,
): Promise<Desk> => {
  const caller = {
    purpose: PURPOSES[asked.kind],
    build: 'build' in asked ? asked.build.id : null,
    game: gameOf(asked),
  };
  const limits: SpendLimit = asked.kind === 'build' ? SPEND_LIMITS.price : SPEND_LIMITS.item;
  const answered = await market.port.rates(caller, signal);
  const rates = answered.ok ? answered : null;
  const { port, nowMs } = market;
  return {
    ...{ port, caller, rates, nowMs },
    asker: createAsker({ port, clock, limits, rates, report: wait }),
  };
};

const onePrice = async (
  { item, what }: { readonly item: PricedItem; readonly what: string },
  desk: Desk,
  signal: AbortSignal,
): Promise<Result<Priced, Refusal>> => {
  const price = await priceOne(item, desk, signal);
  return price.kind === 'not-priced' && price.code === 'refused'
    ? { ok: false, error: marketRefused(`${what} was not priced`, price.refusal) }
    : {
        ok: true,
        value: { kind: 'item', what, price, searches: desk.asker.spend().searches },
      };
};

const titleOf = ({ name, base }: Pick<EquippedItem, 'name' | 'base'>): string =>
  [name, base].filter((part) => part !== '').join(', ');

const slotPrice = async (
  { build, slot }: Extract<Asked, { readonly kind: 'slot' }>,
  desk: Desk,
  call: Call,
): Promise<Result<Priced, Refusal>> => {
  const measured = await measure(build, [], call);
  if (!measured.ok) {
    return measured;
  }
  const { items } = measured.value.facts;
  const item = items.find((each) => each.slot === slot);
  return item === undefined
    ? refuse(
        'unknown-slot',
        `Build ${build.id} wears nothing in a slot "${slot}". Nothing was priced.`,
        `the slots with an item: ${items.map((each) => each.slot).join(', ')}`,
      )
    : onePrice(
        { item: { kind: 'item', item }, what: `${slot}: ${titleOf(item)}` },
        desk,
        call.signal,
      );
};

const buildPrice = async (
  { build }: Extract<Asked, { readonly kind: 'build' }>,
  desk: Desk,
  { call, step, ready }: Tools,
): Promise<Result<Priced, Refusal>> => {
  const { signal } = call;
  step('reading the build');
  const measured = await measure(build, [], call);
  if (!measured.ok) {
    return measured;
  }
  const { items, skillGroups } = measured.value.facts;
  const recipes = new Map<string, readonly string[]>();
  for (const { item, anoints } of wornItems(items)) {
    const found = anoints.length === 0 ? null : await anointsOf(build, item, call);
    if (found !== null && !found.ok) {
      return found;
    }
    for (const [notable, words] of found?.value ?? []) {
      recipes.set(notable, words);
    }
  }
  const price = await priceBuild({
    ...{ game: build.game, items, gems: skillGroups, recipes, signal },
    byName: async (asks, until) => priceByName(asks, desk, until),
    one: async (item, until) => priceOne({ kind: 'item', item }, desk, until),
    corrupted: async (item, until) => corruptedCopies(item, desk, until),
    anoint: async (recipe, until) => anointPrice(recipe, desk, until),
    spend: desk.asker.spend,
    report: step,
    ready: (soFar) => {
      ready({ kind: 'build', price: soFar });
    },
  });
  return { ok: true, value: { kind: 'build', price } };
};

type Tools = {
  readonly call: Call;
  readonly step: Context['step'];
  readonly ready: (priced: Priced) => void;
};

const priced = async (
  asked: Asked,
  call: Call,
  { open, step }: Context,
): Promise<Result<Priced, Refusal>> => {
  const tell = headTeller<Priced>(open);
  const { signal } = call;
  step('reading the rates');
  const desk = await deskOf(asked, tell.wait, call);
  step('pricing');
  switch (asked.kind) {
    case 'text':
      return onePrice(
        { item: { kind: 'text', itemText: asked.text }, what: 'The item' },
        desk,
        signal,
      );
    case 'slot':
      return slotPrice(asked, desk, call);
    case 'build':
      return buildPrice(asked, desk, { call, step, ready: tell.ready });
    case 'handle': {
      const { listing } = asked;
      const price = await priceHandle(listing, desk, signal);
      const { searches } = desk.asker.spend();
      return { ok: true, value: { kind: 'handle', what: listing.handle, price, searches } };
    }
  }
};

const ruleOf = (price: ItemPrice): readonly string[] =>
  price.kind === 'priced' && price.copies !== undefined ? [CORRUPTED_RULE] : [];

const rowsOf = (found: Priced, nowMs: number): readonly string[] => {
  switch (found.kind) {
    case 'item':
      return [
        `${found.what}: ${priceText(found.price, nowMs)}`,
        ...ruleOf(found.price),
        `Searches spent: ${String(found.searches)}`,
      ];
    case 'handle':
      return [
        `${found.what}, ${handleText(found.price, nowMs)}`,
        ...ruleOf(found.price.others),
        `Searches spent: ${String(found.searches)}`,
      ];
    case 'build':
      return buildPriceRows(found.price, nowMs);
  }
};

/** A run of `price` at any moment of it. */
export const priceRunText =
  ({ market: { nowMs }, clock }: Pick<Call, 'market' | 'clock'>): RunText =>
  (run) => {
    throwDefect(run);
    const { ready, wait } = marketHead<Priced>(run);
    const end =
      run.result?.ok === true
        ? z.custom<Result<Priced, Refusal>>(isOwn, 'the end of price').parse(run.result.value)
        : null;
    if (end !== null && !end.ok) {
      return end;
    }
    const found = end?.value ?? ready;
    const stands = standsText(run, wait, clock.monoMs());
    if (found === null) {
      return nothingReady(run, stands);
    }
    const [first = '', ...rows] = rowsOf(found, nowMs());
    return answer(
      [first, ...(end === null ? [stands] : []), ...rows],
      'the price of one item by `build_id` with `slot`',
      {
        ...{ run_id: run.runId, state: run.state, steps: run.steps },
        ...found,
        ...(found.kind === 'build' ? { total: totalOf(found.price.parts) } : {}),
      },
    );
  };

export const priceCommand: Command = command({
  name: 'price',
  purpose:
    'Says what an item is asked for now: use it for a found listing by its handle, for an item text, for the worn item of a slot, or with `all` for a whole build, every rune, anoint and gem included. Each price comes with its source and time, how sure it is and the lines it does not count; a build gets three sums that share nothing: sure, guessed, left out by name. An exchange good and a PoE1 unique cost no search, a PoE2 unique that is not corrupted one for what corrupted copies ask, another item at most 6, a build at most 60 and minutes: past `wait_s` it answers what is ready with a `run_id` for `run`. It prices what others ask, not what was paid.',
  args: z.strictObject({
    item_id: z
      .string()
      .max(64)
      .optional()
      .describe('The handle of a found listing as the answers print it, L and 10 hex digits'),
    text: z
      .string()
      .min(1)
      .max(MAX_TEXT)
      .optional()
      .describe('An item as the game copies it with Ctrl+Alt+C. It takes `game` too'),
    game: GameSchema.optional().describe('The game of `text`'),
    build_id: buildIdArgument().optional(),
    slot: z
      .string()
      .min(1)
      .max(64)
      .optional()
      .describe(
        "With `build_id`: the worn item of one slot, by Path of Building's name of the slot",
      ),
    all: z
      .literal(true)
      .optional()
      .describe('With `build_id`: true = every item, rune, anoint and gem of the active sets'),
    wait_s: waitArgument(),
  }),
  run: async (args, call) => {
    const { item_id: handle, text, game, build_id: id, slot, all } = args;
    const asked = await askedOf({ handle, text, game, id, slot, all }, call);
    if (!asked.ok) {
      return asked;
    }
    const { value } = asked;
    return answerOfRun(
      {
        ...{ command: 'price', args, limit: MARKET_LIMIT },
        // One item is a few searches, a whole build up to 60.
        kind: value.kind === 'build' ? 'long' : 'quick',
        work: async (context) =>
          priced(value, { ...call, signal: context.signal, runId: context.runId }, context),
      },
      {
        ...{ waitS: args.wait_s, rows: 1, text: priceRunText(call) },
        build: 'build' in value ? value.build : { id: 'none', game: gameOf(value) },
        measuredOf: () => null,
      },
      call,
    );
  },
});

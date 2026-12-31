// The command `listing`: a stored listing by its handle, with the item as it was fetched, its price as it was seen and the link of its search.
import { z } from 'zod';
import { numberText } from '../answers/value.ts';
import { linkOf } from '../market/link.ts';
import { lookupRefusal } from '../market/listings/store.ts';
import { seenText } from '../market/price/answer.ts';
import type { StoredListing } from '../market/types.ts';
import { answer, command, type Command } from './command.ts';

const GAMES = { poe1: 'Path of Exile 1', poe2: 'Path of Exile 2' } as const;

/** GGG's `[ref|shown]` markup as the shown text, `[word]` as the word. */
const shownText = (text: string): string =>
  text.replaceAll(/\[(?:[^[\]|]*\|)?([^[\]|]*)\]/gu, '$1');

// Only what is printed is read, and a member of another shape is left out of the print, never of the stored item.
const PropertiesSchema = z
  .array(z.object({ name: z.string(), values: z.array(z.tuple([z.string()], z.unknown())) }))
  .catch([]);
const ItemSchema = z.object({
  name: z.string().catch(''),
  typeLine: z.string().catch(''),
  rarity: z.string().catch(''),
  ilvl: z.number().nullable().catch(null),
  identified: z.boolean().catch(true),
  corrupted: z.boolean().catch(false),
  duplicated: z.boolean().catch(false),
  sockets: z.array(z.unknown()).catch([]),
  properties: PropertiesSchema,
  grantedSkills: PropertiesSchema,
});

/** PoE1 writes a line as text, PoE2 as an object with its text in it. */
const LinesSchema = z.array(
  z.union([
    z.string(),
    z.object({ description: z.string() }).transform((line) => line.description),
  ]),
);

const MODS = /^(?<section>[A-Za-z]+)Mods$/u;

/** Every list of lines the site sent, by the site's own name for it: one this code never met is printed too. */
const lineRows = (item: StoredListing['item']): readonly string[] =>
  Object.entries(item).flatMap(([member, value]) => {
    const section = MODS.exec(member)?.groups?.['section'];
    const lines = LinesSchema.safeParse(value);
    if (section === undefined) {
      return [];
    }
    return lines.success
      ? lines.data.map((line) => `  - ${section}: ${shownText(line)}`)
      : [`  - ${section}: these lines cannot be read`];
  });

type Property = z.infer<typeof PropertiesSchema>[number];

/** Some names hold the places of their values, as `Lasts {0} Seconds`. */
const propertyText = ({ name, values }: Property): string => {
  const shown = values.map(([value]) => shownText(value));
  const placed = shownText(name).replaceAll(
    /\{(\d+)\}/gu,
    (place: string, at: string) => shown[Number(at)] ?? place,
  );
  return placed !== shownText(name) || shown.length === 0
    ? placed
    : `${placed}: ${shown.join(', ')}`;
};

const itemRows = (item: StoredListing['item']): readonly string[] => {
  const { name, typeLine, rarity, ilvl, ...rest } = ItemSchema.parse(item);
  const about = [
    ...(rarity === '' ? [] : [rarity.toLowerCase()]),
    ...(ilvl === null ? [] : [`item level ${String(ilvl)}`]),
    ...(rest.sockets.length === 0 ? [] : [`sockets ${String(rest.sockets.length)}`]),
    ...(rest.identified ? [] : ['not identified']),
    ...(rest.corrupted ? ['corrupted'] : []),
    ...(rest.duplicated ? ['mirrored'] : []),
  ];
  const named = [name, typeLine].filter((part) => part !== '').join(', ');
  const told = about.length === 0 ? '' : ` (${about.join(', ')})`;
  return [
    `${named === '' ? 'an item with no name' : named}${told}`,
    ...[...rest.properties, ...rest.grantedSkills].map(
      (property) => `  - ${propertyText(property)}`,
    ),
    ...lineRows(item),
  ];
};

export const listingCommand: Command = command({
  name: 'listing',
  purpose:
    'Shows one found listing by its handle: use it to read an item again that a search answered, with what its seller asked when it was last seen and the link of that search. It asks nobody: the price is the one that was seen, so past 15 minutes the item may be sold. It measures nothing: `try` with the same id does.',
  args: z.strictObject({
    item_id: z
      .string()
      .max(64)
      .describe('The handle of a found listing as the answers print it, L and 10 hex digits'),
    skip_guide: z
      .string()
      .trim()
      .min(1, 'it is empty: it takes the reason in words')
      .max(500)
      .optional()
      .describe("Why the guide's item is left out of this answer, in words"),
  }),
  // A `change` takes the same handle as `id`.
  otherWords: { names: { id: 'item_id' } },
  run: async ({ item_id: handle, skip_guide: skipped }, { market: { listings, nowMs, site } }) => {
    const found = await listings.get(handle);
    const now = nowMs();
    if (found.kind !== 'listing') {
      return { ok: false, error: lookupRefusal(handle, found, now) };
    }
    const { listing } = found;
    const { game, league, price, seenAtMs, listedAt } = listing;
    const link = linkOf(site, listing);
    return answer(
      [
        ...(skipped === undefined
          ? []
          : [`The guide's item was left out by the caller: ${skipped}`]),
        ...itemRows(listing.item),
        `Asked by its seller: ${numberText(price.amount)} ${price.currency}, ${seenText(seenAtMs, now)}`,
        [
          GAMES[game],
          `league ${league}`,
          ...(listedAt === null ? [] : [`listed ${listedAt}`]),
        ].join(', '),
        `The search that found it: ${link}`,
      ],
      'nothing shows the rest, the item stands whole in the data of this answer',
      { listing, link, skipped_guide: skipped ?? null },
    );
  },
});

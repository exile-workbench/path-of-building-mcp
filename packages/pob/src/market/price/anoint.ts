// The price of an anoint (S42 R23): the sum of its recipe's goods by poe.ninja, or the word that fits no good or several.
import { DivineSchema } from '@exile-workbench/contracts';
import type { ItemName } from '../port.ts';
import type { ItemPrice, KnownPrice, NotPriced } from '../types.ts';
import { NO_POE1_GOODS, priceByName, refusedPrice, type NameDeps } from './by-name.ts';

const unknown = (why: string): NotPriced => ({
  kind: 'not-priced',
  code: 'recipe-unknown',
  text: `price of the anoint unknown: ${why}`,
});

const LIQUID = 'Liquid';
const ANCIENT = 'Ancient';

/**
 * PoE2 anoints with the `Liquid` goods alone: `Paranoia` is `Liquid Paranoia`, and no soul core `of Ferocity` is a
 * `Ferocity`. `Ancient Liquid Paranoia` is another good, meant only by a word that itself begins so.
 */
const goodsOf = (word: string, names: readonly ItemName[]): readonly string[] => [
  ...new Set(
    names
      .filter(({ kind, name }) => kind === 'item' && name.replaceAll(' ', '').endsWith(word))
      .map(({ name }) => name)
      .filter((name) => {
        const words = name.split(' ');
        return words.includes(LIQUID) && (word.startsWith(ANCIENT) || !words.includes(ANCIENT));
      }),
  ),
];

type Good = { readonly name: string; readonly price: KnownPrice };

/** `recipe` holds PoB's words, one a good. Null or empty when the active tree names none. */
export const anointPrice = async (
  recipe: readonly string[] | null,
  deps: NameDeps,
  signal: AbortSignal,
): Promise<ItemPrice> => {
  if (recipe === null || recipe.length === 0) {
    return unknown('the active tree names no recipe');
  }
  if (deps.caller.game === 'poe1') {
    return unknown(NO_POE1_GOODS);
  }
  const names = await deps.port.names({ game: deps.caller.game }, signal);
  if (!names.ok) {
    return refusedPrice(names);
  }
  const candidates = new Map(recipe.map((word) => [word, goodsOf(word, names.names)]));
  const asks = [...new Set([...candidates.values()].flat())].map(
    (name) => ({ key: name, kind: 'good', name }) as const,
  );
  const prices = await priceByName(asks, deps, signal);
  const refused = [...prices.values()].find(
    (price) => price.kind === 'not-priced' && price.code === 'refused',
  );
  if (refused !== undefined) {
    return refused;
  }
  const goods: Good[] = [];
  for (const word of recipe) {
    // Only a name the exchange lists is a good of it, and only one may be.
    const listed = (candidates.get(word) ?? []).flatMap((name): readonly Good[] => {
      const price = prices.get(name);
      return price?.kind === 'priced' ? [{ name, price }] : [];
    });
    const [good, second] = listed;
    if (good === undefined || second !== undefined) {
      const fit = listed.map(({ name }) => name).join(' and ');
      return unknown(
        good === undefined ? `no good poe.ninja lists ends with ${word}` : `${word} fits ${fit}`,
      );
    }
    goods.push(good);
  }
  return sumOf(goods);
};

const sumOf = (goods: readonly Good[]): ItemPrice => {
  const [first] = goods;
  if (first === undefined) {
    return unknown('the active tree names no recipe');
  }
  const { price } = first;
  return {
    ...price,
    divine: DivineSchema.parse(goods.reduce((sum, good) => sum + good.price.divine, 0)),
    small: {
      currency: price.small.currency,
      amount: goods.reduce((sum, good) => sum + good.price.small.amount, 0),
    },
    certainty: { kind: 'calculated', from: goods.map(({ name }) => name).join(' + ') },
    warnings: [
      ...new Set(
        goods.flatMap(({ name, price: { certainty, warnings } }) => [
          ...warnings,
          ...(certainty.kind === 'guess' ? [`the price of ${name} is a guess`] : []),
        ]),
      ),
    ],
  };
};

// A name as PoB wrote it, turned into the daemon's own: both sides pass PoB's cleaning, so `Mjolner` finds `Mjölner`.
import type { Game } from '@exile-workbench/contracts';
import type { ItemName, MarketPort } from '../port.ts';

/** PoB works on bytes: a letter it does not know becomes one `?` for each of its bytes. */
const bytesOf = (text: string): string => Buffer.from(text, 'utf8').toString('latin1');

type Cleaning = readonly (readonly [RegExp, string])[];

const TAGS_AND_DASHES: Cleaning = [
  [/<[^<>]*>/gu, ''],
  [/\xe2\x80[\x90-\x95]|\xe2\x88\x92/gu, '-'],
] as const;
const LETTERS_AND_REST: Cleaning = [
  [/\xc3\xa4/gu, 'a'],
  [/\xc3\xb6/gu, 'o'],
  [/[\x96\x97]/gu, '-'],
  [/\xe4/gu, 'a'],
  [/\xf6/gu, 'o'],
  [/[\x80-\xff]/gu, '?'],
] as const;

/** `sanitiseText` of each pin, in its order: `vendor/pob1/src/Modules/Common.lua:306`, `vendor/pob2/src/Modules/Common.lua:321`. */
const CLEANING: Readonly<Record<Game, Cleaning>> = {
  poe1: [...TAGS_AND_DASHES, [/\xe2\x80\x8b/gu, ''], ...LETTERS_AND_REST],
  poe2: [
    ...TAGS_AND_DASHES,
    [/\xe2\x80\xa2 ?/gu, ''],
    [/\xc3\xad/gu, 'i'],
    [/\xc3\xb3/gu, 'o'],
    ...LETTERS_AND_REST,
  ],
} as const;

/** The text as PoB keeps it. */
export const cleanedByPob = (game: Game, text: string): string =>
  CLEANING[game].reduce((done, [from, to]) => done.replaceAll(from, to), bytesOf(text));

export type Called = {
  /** As the game writes it: what an item copy holds. */
  readonly name: string;
  /** The one prices are keyed by. */
  readonly refName: string;
  /** Every name PoB's text can stand for when there are several: any price by it is a guess. Empty for one. */
  readonly shared: readonly string[];
  /** False for one the daemon's table does not hold. */
  readonly known: boolean;
  /** A unique whose lines differ from copy to copy. */
  readonly linesVary?: true;
};

/** PoB splits a PoE1 base with several implicits: `Two-Stone Ring (Fire/Cold)` (`vendor/pob1/src/Data/Bases/ring.lua`). The game has one name. */
const BASE_VARIANT = / \([^()]+\)$/u;

/** The name in the daemon's words. One its table does not hold stays as PoB wrote it. */
export type CalledBy = (pobName: string, kinds: readonly ItemName['kind'][]) => Called;

export const calledBy = (game: Game, names: readonly ItemName[]): CalledBy => {
  const clean = new Map<string, readonly ItemName[]>();
  for (const entry of names) {
    for (const key of new Set([entry.name, entry.refName].map((n) => cleanedByPob(game, n)))) {
      clean.set(key, [...(clean.get(key) ?? []), entry]);
    }
  }
  return (pobName, kinds) => {
    const fitting = (key: string, of: readonly ItemName['kind'][]): readonly ItemName[] =>
      (clean.get(key) ?? []).filter(({ kind }) => of.includes(kind));
    const key = cleanedByPob(game, pobName);
    const whole = fitting(key, kinds);
    const bases = kinds.filter((kind) => kind === 'item');
    const fits = whole.length > 0 ? whole : fitting(key.replace(BASE_VARIANT, ''), bases);
    const [first] = fits;
    const distinct = [...new Set(fits.map(({ name }) => name))];
    return first === undefined
      ? { name: pobName, refName: pobName, shared: [], known: false }
      : {
          name: first.name,
          refName: first.refName,
          shared: distinct.length > 1 ? distinct : [],
          known: true,
          ...(first.linesVary === true ? { linesVary: true } : {}),
        };
  };
};

/** The names in the daemon's words, and why its table was not read: then each name stays as PoB wrote it. */
export type NamesRead = { readonly called: CalledBy; readonly notRead: string | null };

export const namesRead = async (
  port: Pick<MarketPort, 'names'>,
  game: Game,
  signal: AbortSignal,
): Promise<NamesRead> => {
  const names = await port.names({ game }, signal);
  return names.ok
    ? { called: calledBy(game, names.names), notRead: null }
    : { called: calledBy(game, []), notRead: names.text };
};

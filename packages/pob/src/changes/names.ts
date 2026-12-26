// What a name of PoB can mean, ready to look up (S41 R6): the passives, notables, gems and runes of one answer of `names`, each by its id and by its name in any case.
import type { Names } from '../engine/protocol.ts';
import type { PassiveWord } from './change.ts';

/** A thing PoB knows. `note` tells it from another one of its name. */
export type Entry<Id extends PassiveWord> = {
  readonly id: Id;
  readonly name: string;
  readonly note: string;
};

export type Catalog<Id extends PassiveWord> = {
  readonly names: readonly string[];
  readonly byId: ReadonlyMap<string, Entry<Id>>;
  /** By the name as `folded` writes it. */
  readonly byName: ReadonlyMap<string, readonly Entry<Id>[]>;
};

/** What a name can mean in one tree and one PoB, ready to look up. */
export type NameIndex = {
  readonly passives: Catalog<number>;
  /** What an anoint can give: the notables of the main tree. */
  readonly notables: Catalog<number>;
  readonly gems: Catalog<string>;
  readonly runes: Catalog<string>;
};

// How a name is typed, not which name it is: its case, an accent, the form of an apostrophe or a dash, the spaces.
// Apostrophes first: NFKD makes a space of an acute accent that stands alone.
export const folded = (name: string): string =>
  name
    .replaceAll(/[‘’ʼ`´]/gu, "'")
    .replaceAll(/[‐-―−]/gu, '-')
    .normalize('NFKD')
    .replaceAll(/\p{M}/gu, '')
    .replaceAll(/\s+/gu, ' ')
    .trim()
    .toLowerCase();

const catalogOf = <Id extends PassiveWord>(entries: readonly Entry<Id>[]): Catalog<Id> => {
  const named = entries.filter(({ name }) => folded(name) !== '');
  return {
    names: [...new Set(named.map(({ name }) => name.trim()))],
    byId: new Map(entries.map((entry) => [String(entry.id), entry])),
    byName: Map.groupBy(named, ({ name }) => folded(name)),
  };
};

/** Made once per answer of `names` and kept beside it: a list of 1,500 candidates looks its names up in it. */
export const nameIndexOf = ({ passives, gems, runes }: Names): NameIndex => {
  const known = passives.map(({ id, name, type, ascendancy }) => ({
    id,
    name,
    note: ascendancy === null ? type : `${type}, ${ascendancy}`,
    canAnoint: type === 'Notable' && ascendancy === null,
  }));
  const plain = ({ id, name }: Names['gems'][number]): Entry<string> => ({ id, name, note: '' });
  return {
    passives: catalogOf(known),
    notables: catalogOf(known.filter(({ canAnoint }) => canAnoint)),
    gems: catalogOf(gems.map(plain)),
    runes: catalogOf(runes.map(plain)),
  };
};

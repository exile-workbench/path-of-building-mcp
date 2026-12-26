// What two builds differ in: a difference with a name, or the element no rule here names (S43 R34).
import type { XmlElement } from '../builds/build-id.ts';
import {
  countedChildren,
  differingAttributes,
  isReordered,
  sameElement,
  textOf,
} from './elements.ts';

/** The set or tree a difference stands in. */
export type InSet = {
  readonly kind: 'tree' | 'items' | 'skills' | 'config';
  /** The author's title, or the set's number when it has none. */
  readonly title: string;
  /** Whether it is the one in use, in either build. */
  readonly active: 'yes' | 'no';
};

/** One named difference. The two values are PoB's own texts, null = it is not there. */
export type Difference = {
  readonly part:
    | 'character'
    | 'main-skill'
    /** Which set is in use: the stage. */
    | 'active-set'
    /** A whole set that one build lacks, or its title. */
    | 'set'
    | 'item'
    | 'jewel'
    | 'skill-group'
    | 'gem'
    | 'tree'
    /** `place` is the passive's id here and below: its name stands in the facts of a measured build. */
    | 'passive'
    | 'weapon-set passive'
    | 'attribute pick'
    | 'variant pick'
    | 'mastery pick'
    | 'tattoo'
    | 'config'
    | 'custom-mods';
  readonly set: InSet | null;
  /** The slot, the group, the gem, the passive or the option. */
  readonly place: string;
  /** What of it, for example 'level' or 'line'. */
  readonly what: string;
  readonly mine: string | null;
  readonly theirs: string | null;
};

/** A part that differs and that no rule names. */
export type Unnamed = {
  /** The path below the root, with `@<attribute>` for an attribute, for example 'Items/Item/ModRange@range'. */
  readonly element: string;
  /** Where it stands, for example a slot, '' when the path says it all. */
  readonly where: string;
};

export type Finding = Difference | Unnamed;

export type Both<T> = { readonly mine: T; readonly theirs: T };
export type Either<T> = Both<T | null>;

/** Two elements at one place of the two builds. */
export type At = Both<XmlElement> & { readonly path: string; readonly where: string };

/** The parts of two elements their caller compares itself. */
type Handled = {
  readonly attributes?: readonly string[];
  readonly children?: readonly string[];
  readonly text?: 'handled';
};

const namesOf = (elements: readonly XmlElement[]): readonly string[] =>
  elements.map(({ name }) => name);

export const inOtherOrder = (path: string, where: string): Unnamed => ({
  element: `${path === '' ? 'the sections' : path} (the order)`,
  where,
});

const unnamedChildren = (
  { path, where, mine, theirs }: At,
  handled: readonly string[],
): readonly Unnamed[] => {
  const [a, b] = [countedChildren(mine), countedChildren(theirs)];
  const below = (name: string): string => (path === '' ? name : `${path}/${name}`);
  const rest = [...new Set([...namesOf(a), ...namesOf(b)])]
    .filter((name) => !handled.includes(name))
    .flatMap((name): readonly Unnamed[] => {
      const own = a.filter((child) => child.name === name);
      const others = b.filter((child) => child.name === name);
      return own.length === others.length
        ? own.flatMap((child, index) =>
            unnamedIn({ path: below(name), where, mine: child, theirs: others[index] ?? child }),
          )
        : [{ element: below(name), where }];
    });
  return isReordered(namesOf(a), namesOf(b)) ? [inOtherOrder(path, where), ...rest] : rest;
};

/** Every part of two elements that differs and that the caller does not handle, down to the attribute. */
export const unnamedIn = (at: At, handled: Handled = {}): readonly Unnamed[] => {
  const { path, where, mine, theirs } = at;
  // A section whose children its rules compare is not read whole once more.
  if (mine === theirs || (handled.children === undefined && sameElement(mine, theirs))) {
    return [];
  }
  const attributes = differingAttributes(mine, theirs)
    .filter((name) => handled.attributes?.includes(name) !== true)
    .map((name) => ({ element: `${path}@${name}`, where }));
  const sameText = handled.text === 'handled' || textOf(mine) === textOf(theirs);
  return [
    ...attributes,
    ...(sameText ? [] : [{ element: path, where }]),
    ...unnamedChildren(at, handled.children ?? []),
  ];
};

/** The word of each attribute that has one. */
export type Words = Readonly<Record<string, string>>;

/** The attributes `words` names that differ. */
export const namedAttributes = (
  { mine, theirs }: Both<XmlElement>,
  words: Words,
  as: Pick<Difference, 'part' | 'set' | 'place'>,
): readonly Difference[] =>
  differingAttributes(mine, theirs).flatMap((name) => {
    const what = Object.hasOwn(words, name) ? words[name] : undefined;
    return what === undefined
      ? []
      : [
          {
            ...as,
            what,
            mine: mine.attributes.get(name) ?? null,
            theirs: theirs.attributes.get(name) ?? null,
          },
        ];
  });

/** Pairs two lists by a key. The second holder of one key has the second of the other list. */
export const pairedBy = <T>(
  mine: readonly T[],
  theirs: readonly T[],
  keyOf: (value: T) => string,
): { readonly pairs: readonly Either<T>[]; readonly isMoved: boolean } => {
  const keyed = (list: readonly T[]): ReadonlyMap<string, T> => {
    const counts = new Map<string, number>();
    return new Map(
      list.map((value) => {
        const key = keyOf(value);
        const count = counts.get(key) ?? 0;
        counts.set(key, count + 1);
        return [`${String(count)} ${key}`, value] as const;
      }),
    );
  };
  const [a, b] = [keyed(mine), keyed(theirs)];
  const keys = [...new Set([...a.keys(), ...b.keys()])];
  return {
    pairs: keys.map((key) => ({ mine: a.get(key) ?? null, theirs: b.get(key) ?? null })),
    isMoved: isReordered(
      [...a.keys()].filter((key) => b.has(key)),
      [...b.keys()].filter((key) => a.has(key)),
    ),
  };
};

export const isBoth = <T>(pair: Either<T>): pair is Both<T> =>
  pair.mine !== null && pair.theirs !== null;

/** What was left without a partner, paired in its order. */
export const withLeftPaired = <T>(pairs: readonly Either<T>[]): readonly Either<T>[] => {
  const left = pairs.filter((pair) => !isBoth(pair));
  const mine = left.flatMap((pair) => (pair.mine === null ? [] : [pair.mine]));
  const theirs = left.flatMap((pair) => (pair.theirs === null ? [] : [pair.theirs]));
  return [...pairs.filter(isBoth), ...pairedBy(mine, theirs, () => '').pairs];
};

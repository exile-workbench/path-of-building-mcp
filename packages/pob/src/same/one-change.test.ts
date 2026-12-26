// @layer module. S43 R34: each attribute, each element and each line of text of two corpus builds is changed, one at a time, and never called the same build without a reason the id has.
// `fixtures/one-change.txt` holds how each kind of change is told, one line a kind: read a difference there as a question whether the new answer is the right name.
import { bundleReader } from '@exile-workbench/config/testing';
import { describe, expect, it } from 'vitest';
import { xmlOf } from '../../test/corpus.testkit.ts';
import { idOf, ordinal, parseBuildXml, type XmlElement } from '../builds/build-id.ts';
import { differencesIn } from './same.ts';

type Change = {
  /** The path of the part, with `@<attribute>`, ` gone` or ` text`. */
  readonly what: string;
  readonly root: XmlElement;
};

const textChanges = (what: string, text: string): readonly (readonly [string, string])[] => {
  const lines = text.split('\n');
  return lines.flatMap((line, index) =>
    line.trim() === ''
      ? []
      : [[`${what} text`, lines.with(index, `${line.trimEnd()}x`).join('\n')] as const],
  );
};

// Every element that is not on the way to the change is shared, so one answer takes about 10 ms.
const changesOf = (element: XmlElement, path: string): readonly Change[] => [
  ...[...element.attributes].map(([name, value]) => ({
    what: `${path}@${name}`,
    root: {
      ...element,
      attributes: new Map(element.attributes).set(name, value === 'true' ? 'false' : `${value}7`),
    },
  })),
  ...element.children.flatMap((child, index): readonly Change[] => {
    if (typeof child === 'string') {
      return textChanges(path, child).map(([what, text]) => ({
        what,
        root: { ...element, children: element.children.with(index, text) },
      }));
    }
    const below = path === '' ? child.name : `${path}/${child.name}`;
    return [
      {
        what: `${below} gone`,
        root: { ...element, children: element.children.toSpliced(index, 1) },
      },
      ...changesOf(child, below).map(({ what, root }) => ({
        what,
        root: { ...element, children: element.children.with(index, root) },
      })),
    ];
  }),
];

// These stand there by the hundred, each of one shape: three of them say what all of them say.
const REPEATED: readonly string[] = ['PlayerStat', 'Section', 'EditedNode'] as const;
const thinned = (element: XmlElement): XmlElement => {
  const seen = new Map<string, number>();
  return {
    ...element,
    children: element.children.flatMap((child): readonly (XmlElement | string)[] => {
      if (typeof child === 'string') {
        return [child];
      }
      const count = (seen.get(child.name) ?? 0) + 1;
      seen.set(child.name, count);
      return REPEATED.includes(child.name) && count > 3 ? [] : [thinned(child)];
    }),
  };
};

const rootOf = (build: string): XmlElement => {
  const root = parseBuildXml(xmlOf(build));
  if (!root.ok) {
    throw new Error(root.error);
  }
  return thinned(root.value);
};

// Builds older than PoB's sets hold the same elements one level higher.
const inSets = (what: string): string =>
  what
    .replace(/^Skills\/Skill\b/u, 'Skills/SkillSet/Skill')
    .replace(/^Config\/(Input|Placeholder)\b/u, 'Config/ConfigSet/$1');

const pathOf = (what: string): string => inSets(what).split(/[@ ]/u, 1)[0] ?? '';

type Told = {
  readonly what: string;
  readonly kind: 'same' | 'named' | 'not named' | 'both';
  /** The names without their values, each once, and the elements of what has no name. */
  readonly words: string;
  readonly elements: readonly string[];
};

const toldOf = (build: string): readonly Told[] => {
  const root = rootOf(build);
  const id = idOf(root);
  return changesOf(root, '').map(({ what, root: other }): Told => {
    if (idOf(other) === id) {
      return { what, kind: 'same', words: 'the same build', elements: [] };
    }
    const { named, notNamed } = differencesIn({ mine: root, theirs: other });
    const elements = notNamed.map(({ element }) => element);
    const words = [
      ...new Set([
        ...named.map((one) => `${one.part}: ${one.what}`),
        ...elements.map((element) => `not named ${element}`),
      ]),
    ];
    const kinds = [named.length > 0 ? 'named' : '', notNamed.length > 0 ? 'not named' : ''];
    const [first, second] = kinds.filter((kind) => kind !== '');
    const kind = second === undefined ? first : 'both';
    if (kind !== 'named' && kind !== 'not named' && kind !== 'both') {
      throw new Error(`${what} is told by nothing`);
    }
    return { what, kind, words: words.toSorted(ordinal).join(' + '), elements };
  });
};

/** What S40's id leaves out on purpose, and a list of masteries that names none before and after. */
const LEFT_OUT =
  /^(?:Build\/(?:PlayerStat|Buffs)|Notes|Import|TreeView|Calcs\/Section)(?:@\w+| gone| text)$|^Build@viewMode$|^Tree\/Spec@masteryEffects$/u;

const toldOfBoth = (): Readonly<Record<'poe1' | 'poe2', readonly Told[]>> => ({
  poe1: toldOf('p1-cospri-coc'),
  poe2: toldOf('p2-made-two-sets'),
});
const countsOf = (answers: readonly Told[]): unknown =>
  Object.fromEntries(
    [...Map.groupBy(answers, ({ kind }) => kind)].map(([kind, list]) => [kind, list.length]),
  );

describe('one change of a corpus build', () => {
  const told = toldOfBoth();
  const all = [...told.poe1, ...told.poe2];

  it('is the same build only for what the id leaves out', () => {
    const same = all.filter(({ kind }) => kind === 'same').map(({ what }) => what);
    expect(same.filter((what) => !LEFT_OUT.test(what))).toStrictEqual([]);
    expect(all.filter(({ what, kind }) => LEFT_OUT.test(what) && kind !== 'same')).toStrictEqual(
      [],
    );
  });

  it('without a name is told by the element that was changed', () => {
    const elsewhere = all
      .filter(({ kind }) => kind === 'not named')
      .filter(({ what, elements }) => {
        const part = pathOf(what);
        return !elements.some((element) => pathOf(element) === part);
      });
    expect(elsewhere).toStrictEqual([]);
  });

  it('has the name, or the element, that the list of every kind of change says', () => {
    const answers = Map.groupBy(all, ({ what }) => inSets(what));
    const lines = [...answers].map(
      ([what, list]) =>
        `${what} => ${[...new Set(list.map(({ words }) => words))].toSorted(ordinal).join(' | ')}`,
    );
    const read = bundleReader(new URL('fixtures/', import.meta.url));
    const expected = Buffer.from(read('one-change.txt')).toString('utf8').trimEnd().split('\n');
    expect(lines.toSorted(ordinal)).toStrictEqual(expected);
    expect({ poe1: countsOf(told.poe1), poe2: countsOf(told.poe2) }).toStrictEqual({
      poe1: { same: 31, named: 929, 'not named': 390, both: 8 },
      poe2: { same: 37, named: 502, 'not named': 187, both: 6 },
    });
  });
});

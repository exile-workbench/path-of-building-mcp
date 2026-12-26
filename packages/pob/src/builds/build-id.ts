// The XML of a build as a tree, and the build's id: a SHA-256 over the tree's canonical form, so neither order nor what PoB never reads back moves the id (S40 R8, T7.3).
import { createHash } from 'node:crypto';
import type { Result } from '@exile-workbench/contracts';
import { XMLParser } from 'fast-xml-parser';

/** Attribute values and texts stay text: `0x10`, `1e5` and `007` are no numbers here. */
export type XmlElement = {
  readonly name: string;
  readonly attributes: ReadonlyMap<string, string>;
  readonly children: readonly (XmlElement | string)[];
};

const TEXT = '#text';
const ATTRIBUTES = ':@';

// A comment and a CDATA section are the only markup a build may open with `<!`: the rest is a DOCTYPE with its entities.
const DECLARATION = /<!(?!--|\[CDATA\[)/u;

// Entities: the library knows XML's five names and leaves every other one as written, as PoB's own reader knows no more
// (`runtime/lua/xml.lua`). Its limit on their total length is off: it would refuse a large build, and no DOCTYPE gets here.
const parserOf = (): XMLParser =>
  new XMLParser({
    preserveOrder: true,
    ignoreAttributes: false,
    attributeNamePrefix: '',
    parseAttributeValue: false,
    parseTagValue: false,
    trimValues: false,
    ignoreDeclaration: true,
    ignorePiTags: true,
    captureMetaData: true,
    processEntities: { enabled: true, maxExpandedLength: Infinity },
  });

const isRecord = (value: unknown): value is Readonly<Record<string, unknown>> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const attributesOf = (raw: unknown): ReadonlyMap<string, string> =>
  new Map(
    Object.entries(isRecord(raw) ? raw : {}).map(([name, value]) => [name, String(value)] as const),
  );

// Where the element ends in the text, which the library keeps under a symbol: absent when the text ends first.
const endOf = (node: object): number | null => {
  const marks = Object.getOwnPropertySymbols(node).map((key): unknown => Reflect.get(node, key));
  const end = marks.find(isRecord)?.['endIndex'];
  return typeof end === 'number' ? end : null;
};

// The element's name once its end is proven: the library reads a cut or crossed element as if it were closed.
const closedName = (xml: string, name: string, end: number | null): string => {
  const tag = end === null ? '' : xml.slice(xml.lastIndexOf('<', end - 1), end);
  if (tag.endsWith('/>') || (tag.startsWith('</') && tag.slice(2, -1).trim() === name)) {
    return name;
  }
  throw new Error('an element is not closed');
};

// The library's ordered form: one object per node, its name the one key beside `:@`, its children that key's array.
const nodesOf = (raw: unknown, xml: string): readonly (XmlElement | string)[] =>
  (Array.isArray(raw) ? raw : []).filter(isRecord).flatMap((node) =>
    Object.entries(node)
      .filter(([name]) => name !== ATTRIBUTES)
      .map(([name, inner]) =>
        name === TEXT
          ? String(inner)
          : {
              name: closedName(xml, name, endOf(node)),
              attributes: attributesOf(node[ATTRIBUTES]),
              children: nodesOf(inner, xml),
            },
      ),
  );

export const elementsOf = (element: XmlElement): readonly XmlElement[] =>
  element.children.filter((child) => typeof child !== 'string');

const broken = (error: string): Result<never, string> => ({ ok: false, error });

const rootOf = (xml: string): Result<XmlElement, string> => {
  const raw: unknown = parserOf().parse(xml);
  const end = (Array.isArray(raw) ? raw : []).filter(isRecord).map(endOf).at(0) ?? 0;
  const [root] = nodesOf(raw, xml).filter((node) => typeof node !== 'string');
  if (root === undefined) {
    return broken('the text is no XML');
  }
  return xml.slice(end).trim() === ''
    ? { ok: true, value: root }
    : broken('the XML has something behind its root element');
};

/** The root element, or why the text is no whole XML document. The reason never quotes the text. */
export const parseBuildXml = (xml: string): Result<XmlElement, string> => {
  if (xml.trim() === '') {
    return broken('the text is empty');
  }
  if (DECLARATION.test(xml)) {
    return broken('the XML declares a DOCTYPE or an entity, which no build does');
  }
  try {
    return rootOf(xml);
  } catch {
    // The library's own message can quote the text, and a refusal never does (R9b).
    return broken('the XML is not well-formed or is cut in the middle');
  }
};

// What moves no number, as `<parent>/<element>` or `<element>@<attribute>`, the root's children with no parent name:
// PoB's stored results, the notes, the import state and the view state. `Buffs` is a stored result of PoB 2
// (`P2:Modules/Build.lua:1255`) that no loader of it reads.
const LEFT_OUT: readonly string[] = [
  'Build/PlayerStat',
  'Build/MinionStat',
  'Build/FullDPSSkill',
  'Build/Buffs',
  '/Notes',
  'Spec/Notes',
  '/Import',
  '/TreeView',
  'Build@viewMode',
  'Calcs/Section',
] as const;

/** Sorts ids and names by code unit, the same on every machine. */
export const ordinal = (a: string, b: string): number => Number(a > b) - Number(a < b);

const PASSIVE_LIST = /^(?:Spec|WeaponSet\d+)@nodes$|^AttributeOverride@(?:str|dex|int)Nodes$/u;

// PoB takes the numbers out of these lists and drops the rest (`Classes/PassiveSpec.lua`, Load).
const passiveList = (value: string): string =>
  [...new Set(value.match(/\d+/gu))].toSorted(ordinal).join(',');

// A mastery named twice keeps its last effect, as in PoB.
const masteryPicks = (value: string): string => {
  const picks = [...value.matchAll(/\{(\d+),(\d+)\}/gu)];
  const effects = new Map(picks.map(([, node = '', effect = '']) => [node, effect] as const));
  return [...effects]
    .map(([node, effect]) => `{${node},${effect}}`)
    .toSorted(ordinal)
    .join(',');
};

const canonicalValue = (place: string, value: string): string => {
  if (PASSIVE_LIST.test(place)) {
    return passiveList(value);
  }
  return place === 'Spec@masteryEffects' ? masteryPicks(value) : value;
};

type CanonicalAttributes = readonly (readonly [string, string])[];
type Canonical =
  string | readonly [name: string, attributes: CanonicalAttributes, children: readonly Canonical[]];

const canonicalAttributes = (element: XmlElement): CanonicalAttributes =>
  [...element.attributes]
    .map(([name, value]) => ({ name, value, place: `${element.name}@${name}` }))
    .filter(({ place }) => !LEFT_OUT.includes(place))
    .map(({ name, value, place }) => [name, canonicalValue(place, value)] as const)
    .toSorted(([a], [b]) => ordinal(a, b));

// `parent` is the element's name, '' for the root: both games' roots share the entries of LEFT_OUT.
const canonical = (element: XmlElement, parent: string): Canonical => [
  element.name,
  canonicalAttributes(element),
  element.children.flatMap((child): readonly Canonical[] => {
    if (typeof child === 'string') {
      const text = child.trim();
      return text === '' ? [] : [text];
    }
    return LEFT_OUT.includes(`${parent}/${child.name}`) ? [] : [canonical(child, child.name)];
  }),
];

/** The id of a parsed build: the one way an id is made. */
export const idOf = (root: XmlElement): string => {
  const form = JSON.stringify(canonical(root, ''));
  return `b${createHash('sha256').update(form).digest('hex').slice(0, 12)}`;
};

/** The id of a text alone, with no check of its versions. A text that is no XML is a bug and throws. */
export const buildId = (xml: string): string => {
  const root = parseBuildXml(xml);
  if (!root.ok) {
    throw new Error(`no id for this text: ${root.error}`);
  }
  return idOf(root.value);
};

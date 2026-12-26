// Elements of two builds held against each other by the id's own canonical form, so nothing here calls equal what moves the id (S43 R34, S40 R8).
import { elementsOf, idOf, ordinal, type XmlElement } from '../builds/build-id.ts';

/** An element with no text. */
export const bare = (
  name: string,
  children: readonly XmlElement[] = [],
  attributes: ReadonlyMap<string, string> = new Map(),
): XmlElement => ({ name, attributes, children });

export const childrenNamed = (element: XmlElement, name: string): readonly XmlElement[] =>
  elementsOf(element).filter((child) => child.name === name);

/** The first child of this name, or an empty one. */
export const childNamed = (element: XmlElement, name: string): XmlElement =>
  childrenNamed(element, name)[0] ?? bare(name);

/** The attribute's value, '' when it is absent. */
export const attribute = (element: XmlElement, name: string): string =>
  element.attributes.get(name) ?? '';

/** The element's own text. */
export const textOf = (element: XmlElement): string =>
  element.children
    .filter((child) => typeof child === 'string')
    .map((text) => text.trim())
    .filter((text) => text !== '')
    .join('\n');

// The id knows the root of either game as '' in its list of what it leaves out.
const nameAsParent = (element: XmlElement): string =>
  element.name.startsWith('PathOfBuilding') ? '' : element.name;

const formIn = (parent: string, children: readonly XmlElement[]): string =>
  idOf(bare('', parent === '' ? children : [bare(parent, children)]));

/** The child elements the id counts. */
export const countedChildren = (element: XmlElement): readonly XmlElement[] => {
  const parent = nameAsParent(element);
  const children = elementsOf(element);
  const leftOut = [...new Set(children.map(({ name }) => name))].filter(
    (name) => formIn(parent, [bare(name)]) === formIn(parent, []),
  );
  return children.filter(({ name }) => !leftOut.includes(name));
};

/** The element's form in the id: equal forms are one element to it. */
export const formOf = (element: XmlElement): string => formIn('', [element]);

/** Whether the id stays the same with one in the place of the other. */
export const sameElement = (a: XmlElement, b: XmlElement): boolean =>
  a === b || formOf(a) === formOf(b);

const withOnly = (element: XmlElement, name: string): XmlElement => {
  const value = element.attributes.get(name);
  return bare(element.name, [], new Map(value === undefined ? [] : [[name, value]]));
};

/** The attributes that differ for the id, one that is absent from one side included. */
export const differingAttributes = (a: XmlElement, b: XmlElement): readonly string[] =>
  [...new Set([...a.attributes.keys(), ...b.attributes.keys()])].filter(
    (name) =>
      a.attributes.get(name) !== b.attributes.get(name) &&
      !sameElement(withOnly(a, name), withOnly(b, name)),
  );

const sameList = (a: readonly string[], b: readonly string[]): boolean =>
  a.length === b.length && a.every((value, index) => value === b[index]);

/** Whether the two hold the same values in another order. */
export const isReordered = (a: readonly string[], b: readonly string[]): boolean =>
  !sameList(a, b) && sameList(a.toSorted(ordinal), b.toSorted(ordinal));

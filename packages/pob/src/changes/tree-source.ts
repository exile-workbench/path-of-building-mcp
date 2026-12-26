// A build's XML cut to what the engine's kind `tree` reads: one tree and the jewels in its sockets. A build keeps its changes, so nothing that can name a player goes in (S43 R6, R38).
import { elementsOf, type XmlElement } from '../builds/build-id.ts';
import { attribute, bare, childNamed, childrenNamed } from '../same/elements.ts';
import { socketsOf } from '../same/spec.ts';

// An allow list: the notes of a tree stand inside its own element in PoB 2.
const TREE_PARTS = /^(?:Sockets|Overrides|WeaponSet\d)$/u;
// The old form of a tree, which holds no list of passives.
const OLD_TREE = 'URL';

// These five are all PoB's own reader knows (`runtime/lua/xml.lua`).
const escaped = (text: string): string =>
  text
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&apos;');

const written = (node: XmlElement | string): string => {
  if (typeof node === 'string') {
    return escaped(node);
  }
  const attributes = [...node.attributes].map(([name, value]) => ` ${name}="${escaped(value)}"`);
  return `<${node.name}${attributes.join('')}>${node.children.map(written).join('')}</${node.name}>`;
};

/** The tree at `place` of its list, from 1, as the only one of a small build. Null when there is none. */
export const treeSource = (root: XmlElement, place: number): string | null => {
  const spec = childrenNamed(childNamed(root, 'Tree'), 'Spec')[place - 1];
  if (spec === undefined) {
    return null;
  }
  const isOld = !spec.attributes.has('nodes');
  const parts = elementsOf(spec).filter(
    ({ name }) => TREE_PARTS.test(name) || (isOld && name === OLD_TREE),
  );
  const held = new Set(socketsOf(spec).values());
  const jewels = childrenNamed(childNamed(root, 'Items'), 'Item')
    .filter((item) => held.has(attribute(item, 'id')))
    // The text holds the rolls: those beside it can be another line's (S41 R9, changes.lua).
    .map((item) => ({ ...item, children: item.children.filter((c) => typeof c === 'string') }));
  return written(
    bare(root.name, [bare('Tree', [{ ...spec, children: parts }]), bare('Items', jewels)]),
  );
};

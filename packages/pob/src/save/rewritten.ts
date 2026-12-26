// What PoB rewrote in the items no change touched, when it saved the build after a change (S43 R26, E12).
import { parseBuildXml, type XmlElement } from '../builds/build-id.ts';
import { textOf } from '../same/elements.ts';
import { effectiveDifferences, itemNameOf, type LineDifference } from '../same/item-lines.ts';
import { itemsById, placesOf } from '../same/spec.ts';

/** One line that says something else than the file did. `theirs` is what PoB saved, null = the line is gone. */
export type RewrittenLine = LineDifference & {
  /** The item's name and base as the file has them. */
  readonly item: string;
  /** Every slot and socket that holds it, '' for none. */
  readonly places: string;
};

const rootOf = (xml: string): XmlElement => {
  const root = parseBuildXml(xml);
  if (!root.ok) {
    throw new Error(`no build to look for rewritten lines in: ${root.error}`);
  }
  return root.value;
};

/** The lines of the items outside `touchedSlots` (PoB's slot names, a socket is 'Jewel 7960') that PoB changed, after its cleaning on both sides. PoB keeps an item's id, and drops an item whose base it does not know. */
export const rewrittenLines = (
  before: string,
  after: string,
  touchedSlots: readonly string[],
): readonly RewrittenLine[] => {
  const [old, saved] = [rootOf(before), rootOf(after)];
  const game = old.name === 'PathOfBuilding2' ? 'poe2' : 'poe1';
  const places = placesOf(old);
  const touched = new Set(
    [...places, ...placesOf(saved)]
      .filter(({ slot }) => touchedSlots.includes(slot))
      .map(({ item }) => item),
  );
  const savedItems = itemsById(saved);
  return [...itemsById(old)]
    .filter(([id]) => !touched.has(id))
    .flatMap(([id, item]) => {
      const text = textOf(item);
      const now = savedItems.get(id);
      const name = itemNameOf(game, text);
      const lines: readonly LineDifference[] =
        now === undefined
          ? [{ mine: name, theirs: null }]
          : effectiveDifferences(game, text, textOf(now));
      const held = new Set(places.filter((place) => place.item === id).map(({ slot }) => slot));
      return lines.map((line) => ({ item: name, places: [...held].join(', '), ...line }));
    });
};

// The items a changed build lacks since the load of its parent (S40 R11a): PoB's save drops an item it could not read, so the record of the build carries them on.
import { lostItemText } from '../answers/headline.ts';
import { plainText } from '../answers/value.ts';
import type { LostSince, PobBuild } from '../builds/build.ts';
import type { BuildFacts, Change } from '../engine/protocol.ts';

// A jewel of the tree stands in the tree, every other item in the item set.
const inTree = (slot: string): boolean => slot.startsWith('Jewel ');
const setOf = (slot: string, { sets }: BuildFacts): number =>
  inTree(slot) ? sets.trees.active : sets.items.active;

/** The items of the sets that are not active, each with its set by title. */
export const elsewhereText = ({ lost, sets }: Pick<BuildFacts, 'lost' | 'sets'>): string =>
  lost.elsewhere
    .map((item) => {
      const [kind, all] = inTree(item.slot)
        ? (['tree', sets.trees.all] as const)
        : (['item set', sets.items.all] as const);
      const title = plainText(all.find(({ id }) => id === item.set)?.title ?? '');
      const set = title === '' ? `${kind} ${String(item.set)}` : `${kind} "${title}"`;
      return `${set}, ${lostItemText(item)}`;
    })
    .join('; ');

/** What `lost` a build made of `parent` takes into its record: `facts` are those after `changes`, read from the text of the parent. */
export const lostAfter = (
  parent: Pick<PobBuild, 'id' | 'lost'>,
  facts: BuildFacts,
  changes: readonly Change[],
): readonly LostSince[] => {
  // A change that names a slot fills it or empties it: either way its old item is no loss any more.
  const named = new Set(changes.flatMap((change) => ('slot' in change ? [change.slot] : [])));
  const worn = new Set(facts.items.map(({ slot }) => slot));
  const fresh = facts.lost.items.map((item) => ({
    ...{ ...item, set: setOf(item.slot, facts), since: parent.id },
  }));
  const others = facts.lost.elsewhere.map((item) => ({
    ...({ ...item, why: 'unread', since: parent.id } as const),
  }));
  const carried = (parent.lost ?? []).filter(
    ({ slot, set }) => set !== setOf(slot, facts) || !worn.has(slot),
  );
  return [...carried, ...fresh, ...others].filter(
    ({ slot, set }) => set !== setOf(slot, facts) || !named.has(slot),
  );
};

/** The items of the record that the active sets lack. */
export const lostIn = (
  { lost = [] }: Pick<PobBuild, 'lost'>,
  facts: BuildFacts,
): readonly LostSince[] => lost.filter(({ slot, set }) => set === setOf(slot, facts));

/** The change's own answer reads the text of the parent, which still names its items: those are warned of already. */
export const lostSinceWarnings = (
  build: Pick<PobBuild, 'lost'>,
  facts: BuildFacts,
): readonly string[] => {
  const told = new Set(facts.lost.items.map(lostItemText));
  const items = lostIn(build, facts).filter((item) => !told.has(lostItemText(item)));
  return [...new Set(items.map(({ since }) => since))].map((since) => {
    const these = items.filter((item) => item.since === since);
    return `${String(these.length)} items are not in the numbers since the load of ${since}: ${these.map(lostItemText).join('; ')}`;
  });
};

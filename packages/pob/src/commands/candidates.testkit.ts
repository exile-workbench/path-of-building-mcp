// What the played engine knows of candidates: the names of a small tree, how an open change is made whole, and what a change of each new kind leaves in the facts. Test code only.
import { equippedItem } from '../engine/equipped-item.testkit.ts';
import type {
  BuildFacts,
  Change,
  EquippedItem,
  ListRow,
  Names,
  OpenCandidate,
  OpenChange,
  PobValue,
} from '../engine/protocol.ts';
import type { ChangeRefusal, TryNotes } from '../engine/try-notes.ts';
import { itemIdOf } from '../items/item-id.ts';

/** What the engine answers of one candidate beside its facts. */
export type Told = {
  readonly outputs?: Readonly<Record<string, PobValue>>;
  readonly notes?: Partial<TryNotes>;
  readonly refused?: ChangeRefusal;
};

const notable = (id: number, name: string): Names['passives'][number] => ({
  ...{ id, name, type: 'Notable', ascendancy: null },
});

export const pobNames = (): Names => ({
  passives: [
    notable(10, 'Heavy Buffer'),
    notable(11, 'Blood Rush'),
    notable(12, 'Constricting Command'),
    notable(13, 'Twin Star'),
    notable(14, 'Twin Star'),
  ],
  gems: ['Lightning Arrow', 'Lightning Rod', 'Brutality I', 'Bloodlust'].map((name) => ({
    ...{ id: `Metadata/${name}`, name },
  })),
  runes: ['Iron Rune', 'Desert Rune'].map((name) => ({ id: name, name })),
});

const nameOf = (id: number): string =>
  pobNames().passives.find((passive) => passive.id === id)?.name ?? 'Attribute';

/** Every path has one step before its target. */
const wholeChange = (change: OpenChange): Change => {
  if (change.kind === 'passive' && change.act === 'add') {
    const { passive, weaponSet } = change;
    return { kind: 'passive', act: 'add', path: [{ id: 1 }, { id: passive }], weaponSet };
  }
  if (change.kind === 'gem') {
    const state = { level: 20, quality: 0, on: 'on' } as const;
    const { kind, group, gem } = change;
    switch (change.act) {
      case 'add':
        return { ...state, ...change };
      case 'remove':
        return { kind, act: 'remove', group, gem, place: 2 };
      case 'replace':
        return { ...state, ...change, place: 2 };
      case 'set':
        return { ...state, ...change, place: 2 };
    }
  }
  if (change.kind === 'skill-choices') {
    const { gem, ...whole } = change;
    if (gem === undefined) {
      return whole;
    }
  }
  if (change.kind === 'skill-group' || change.kind === 'skill-choices') {
    throw new Error(`the bench makes no ${change.kind} whole`);
  }
  return change;
};

export const wholeRow = ({ name, changes }: OpenCandidate): ListRow => ({
  ...{ name, changes: changes.map(wholeChange), marks: [] },
});

/** The notes an engine gives by itself: what was touched, and the way to a passive. */
export const notesOf = (changes: readonly Change[]): TryNotes => {
  const added = changes.flatMap((change) =>
    change.kind === 'passive' && change.act === 'add' ? change.path : [],
  );
  return {
    ...{ notRead: [], noModel: [], conditions: [], carried: [], leftBehind: [] },
    ...{ assumed: [], removed: [] },
    path:
      added.length === 0
        ? null
        : {
            passives: added.map(({ id }) => ({ id, name: nameOf(id) })),
            ...{ points: added.length, pointsSpare: 3 },
          },
    touched: changes.flatMap((change) =>
      'slot' in change ? [{ kind: 'slot', slot: change.slot } as const] : [],
    ),
  };
};

const itemOf = (slot: string, text: string): EquippedItem => {
  const [, name = '', base = 'Gold Ring', ...lines] = text.split('\n');
  return equippedItem({
    ...{ slot, name, base, text, id: itemIdOf(text) },
    lines: lines.map((line) => ({ text: line, section: 'explicit', understood: true })),
  });
};

/** The facts after a change of the kinds that carry a state over. */
export const applyNew = (
  facts: BuildFacts,
  change: Extract<
    Change,
    { readonly kind: 'item' | 'empty' | 'anoint' | 'rune' | 'passive' | 'gem' | 'skill-choices' }
  >,
): BuildFacts => {
  switch (change.kind) {
    case 'item':
    case 'empty': {
      const others = facts.items.filter(({ slot }) => slot !== change.slot);
      return {
        ...facts,
        items: change.kind === 'empty' ? others : [...others, itemOf(change.slot, change.text)],
      };
    }
    case 'passive': {
      const { allocated } = facts.passives;
      const taken = change.act === 'add' ? change.path.map(({ id }) => id) : [];
      const left = change.act === 'remove' ? change.passive : null;
      return {
        ...facts,
        passives: {
          ...facts.passives,
          allocated: [
            ...allocated.filter(({ id }) => id !== left),
            ...taken.map((id) => ({
              ...{
                id,
                name: nameOf(id),
                type: 'Notable',
                ascendancy: null,
                isQuestReward: false,
                choice: null,
              },
              ...{ weaponSet: 0, lines: [] },
            })),
          ],
        },
      };
    }
    case 'skill-choices': {
      const { squire } = facts;
      if (squire === undefined || change.minionSkill === undefined) {
        throw new Error('the bench plays no other choice than that of a skill of the Squire');
      }
      return { ...facts, squire: { ...squire, skill: change.minionSkill } };
    }
    case 'anoint':
    case 'rune':
    case 'gem':
      return facts;
  }
};

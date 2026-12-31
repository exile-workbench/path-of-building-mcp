// Which change takes back what a state of the build is made by: measured on top of it, the build would not be in that state any more.
import type { Change } from '../engine/protocol.ts';

/** What a change sets, and to what. Two changes that name one thing stand one after the other: the later one holds. */
type Setting = readonly [what: string, value: unknown];

const settingsOf = (change: Change): readonly Setting[] => {
  switch (change.kind) {
    case 'config':
      return [[`the option ${change.option}`, change.value]];
    case 'flask':
      return [[`whether ${change.slot} is on`, change.on]];
    case 'item':
    case 'empty':
      return [[`the item in ${change.slot}`, change]];
    case 'rune':
      return [[`the rune ${String(change.socket)} of ${change.slot}`, change.rune]];
    case 'anoint':
      return [[`the anoint ${String(change.line)} of ${change.slot}`, change.notable]];
    case 'main-skill':
      return [['the main skill', [change.group, change.skill]]];
    case 'weapon-sets':
      return [[`the weapon sets of the skill group ${String(change.group)}`, change.sets]];
    case 'custom-mods':
      return [[`the custom modifiers "${change.title}"`, change]];
    case 'passive':
      return change.act === 'remove'
        ? [[`the passive ${String(change.passive)}`, false]]
        : change.path.map(({ id }) => [`the passive ${String(id)}`, true]);
    case 'gem':
      return change.act === 'set'
        ? [
            [
              `the gem ${String(change.place)} of the skill group ${String(change.group)}`,
              change.on,
            ],
          ]
        : [];
    case 'skill-choices': {
      const { group, skill, on, gem, part, stages, minion, minionSkill, secondEffect } = change;
      const choices = { part, stages, minion, minionSkill, secondEffect };
      const at = `the skill group ${String(group)}`;
      return [
        ...(on === undefined ? [] : [[`whether ${at} is on`, on] as const]),
        ...(gem === undefined ? [] : [[`the gem ${String(gem.place)} of ${at}`, gem.on] as const]),
        ...Object.entries(choices).flatMap(([name, value]) =>
          value === undefined
            ? []
            : [[`the ${name} of the skill ${String(skill)} of ${at}`, value] as const],
        ),
      ];
    }
    case 'stage':
    case 'sets':
      return (['tree', 'items', 'skills', 'config'] as const).flatMap((list) =>
        change[list] === undefined ? [] : [[`the ${list} set`, change[list]] as const],
      );
    case 'tree':
    case 'quest-rewards':
    case 'skill-group':
      return [];
  }
};

/** The set a change is made in: with another one in its place nothing of it is left. */
const SET_OF = {
  ...{ config: 'config', 'custom-mods': 'config', passive: 'tree', tree: 'tree' },
  ...{ 'quest-rewards': 'tree', item: 'items', empty: 'items', flask: 'items' },
  ...{ rune: 'items', anoint: 'items', gem: 'skills', 'main-skill': 'skills' },
  ...{ 'weapon-sets': 'skills', 'skill-choices': 'skills', 'skill-group': 'skills' },
  ...{ stage: null, sets: null },
} as const satisfies Readonly<
  Record<Change['kind'], 'tree' | 'items' | 'skills' | 'config' | null>
>;

const isSame = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b);

const undoneByOne = (state: readonly Change[], change: Change): string | null => {
  const held = new Map(state.flatMap(settingsOf));
  const taken = settingsOf(change).find(
    ([what, value]) => held.has(what) && !isSame(held.get(what), value),
  );
  if (taken !== undefined) {
    return taken[0];
  }
  if (change.kind === 'weapon-sets' && change.group === 'all') {
    const own = state.some(
      (each) => each.kind === 'weapon-sets' && !isSame(each.sets, change.sets),
    );
    return own ? 'the weapon sets of a skill' : null;
  }
  const switched = (list: string | null): boolean =>
    change.kind === 'tree'
      ? list === 'tree'
      : (change.kind === 'stage' || change.kind === 'sets') &&
        list !== null &&
        settingsOf(change).some(([what]) => what === `the ${list} set`);
  const lost = state.map(({ kind }) => SET_OF[kind]).find(switched);
  return lost === undefined || lost === null ? null : `what is in the ${lost} set`;
};

/** What of the state the changes would set otherwise, in words. Null = the state stands with them. */
export const undoneBy = (state: readonly Change[], changes: readonly Change[]): string | null =>
  changes.map((change) => undoneByOne(state, change)).find((what) => what !== null) ?? null;

// Another state of the build as a place to measure in: what it is asked by, and what a change, made for the build as it is given, is there.
import type { BuildFacts, Change, ListRow, SkillGroup } from '../engine/protocol.ts';
import { gemsPlacedIn } from './gem-places.ts';
import { undoneBy } from './undone.ts';

/** Changes with the groups they are about in the build as it is given: a change before them in the list can have moved these. */
type Listed = Pick<Extract<ListRow, { readonly changes: unknown }>, 'changes' | 'groups'>;

/** A state of the build as it is asked for: its name in words and the changes that make it. */
export type AskedState = Listed & { readonly name: string };

/** A state that was measured, and what it was measured with beside its changes: every row in it stands on that. */
export type StateMeasured = { readonly state: string; readonly assumed: readonly string[] };

/** Changes as they are named in a state, or why they cannot be made there. */
export type ChangesThere = { readonly changes: readonly Change[] } | { readonly why: string };

/** Changes to measure, the first `stateChanges` of them a state the others are made in. */
type Asked = Listed & { readonly stateChanges?: number };

const withGroups = (
  changes: readonly Change[],
  groups: readonly (number | undefined)[],
): readonly Change[] =>
  changes.map((change, i) =>
    'group' in change && change.group !== 'all'
      ? { ...change, group: groups[i] ?? change.group }
      : change,
  );

const asGiven = ({ changes, groups }: Listed): readonly Change[] =>
  groups === undefined ? changes : withGroups(changes, groups);

/** Why the changes would leave the state they are measured in, null when they do not. */
const whyLeft = (state: readonly Change[], changes: readonly Change[]): string | null => {
  const what = undoneBy(state, changes);
  return what === null ? null : `it sets ${what} otherwise than this state does`;
};

/** The changes in the build as it is given, where every place is the one they name. */
export const placedHere = (asked: Asked): ChangesThere => {
  const { changes, stateChanges = 0 } = asked;
  const given = asGiven(asked);
  const why = whyLeft(given.slice(0, stateChanges), given.slice(stateChanges));
  return why === null ? { changes } : { why };
};

/** The first gem of a group stays while its others are changed. */
const markOf = ({ slot, grantedBy, gems }: SkillGroup): string =>
  JSON.stringify([slot, grantedBy, gems[0]?.name]);

type Groups = ReadonlyMap<number, SkillGroup>;

const groupsOf = ({ skillGroups }: BuildFacts): Groups =>
  new Map(skillGroups.map((group) => [group.position, group]));

const idsOf = ({ passives }: BuildFacts): ReadonlySet<number> =>
  new Set(passives.allocated.map(({ id }) => id));

/** The place among the skills of its group that a change goes by, null when it goes by none. */
const skillPlaceOf = (change: Change): number | null => {
  if (change.kind === 'main-skill') {
    return change.skill;
  }
  if (change.kind !== 'skill-choices') {
    return null;
  }
  const { part, stages, minion, minionSkill, secondEffect, skill } = change;
  const isChosen = [part, stages, minion, minionSkill, secondEffect].some((c) => c !== undefined);
  return isChosen ? skill : null;
};

const whyMisplaced = (
  change: Change,
  { groups, groupsThere }: Readonly<Record<'groups' | 'groupsThere', Groups>>,
): string | null => {
  if (!('group' in change) || change.group === 'all') {
    return null;
  }
  const [given, there] = [groups.get(change.group), groupsThere.get(change.group)];
  // One the candidate itself puts in stands at the end, behind those of the state.
  const isMoved =
    given === undefined
      ? groups.size !== groupsThere.size
      : there === undefined || markOf(given) !== markOf(there);
  if (isMoved) {
    return 'the skill group it changes is not at its place in this state';
  }
  const at = skillPlaceOf(change);
  if (at === null || given?.skills[at - 1] === there?.skills[at - 1]) {
    return null;
  }
  const [asked = 'no skill', found = 'no skill'] = [given?.skills[at - 1], there?.skills[at - 1]];
  return `it goes by ${asked}, and in this state ${found} stands at the place of that skill`;
};

/**
 * What a list of changes is in the state. A change names a skill group, a skill and a gem by their places and a passive by its way from
 * the tree, all of the build as it is given: in a state with others the engine would take what stands there.
 */
export const placedIn = (
  { given, there }: Readonly<Record<'given' | 'there', BuildFacts>>,
  state: Listed,
): ((asked: Asked) => ChangesThere) => {
  const made = asGiven(state);
  const [groups, groupsThere] = [groupsOf(given), groupsOf(there)];
  const counts = new Map([...groups].map(([position, { gems }]) => [position, gems.length]));
  const idsThere = idsOf(there);
  const isTreeKept = [...idsOf(given)].every((id) => idsThere.has(id));
  return (asked) => {
    const { stateChanges = 0 } = asked;
    const changes = asGiven(asked);
    const why = changes
      .map((change) => whyMisplaced(change, { groups, groupsThere }))
      .find((each) => each !== null);
    if (why !== undefined) {
      return { why };
    }
    if (!isTreeKept && changes.some((c) => c.kind === 'passive' && c.act === 'add')) {
      return {
        why: 'the way to the passive starts from the tree of the build as it is given, and this state has another tree',
      };
    }
    const placed = gemsPlacedIn({ counts, state: made }, changes);
    if (placed === null) {
      return { why: 'the gem it changes is not in its skill group in this state' };
    }
    const left = whyLeft([...made, ...placed.slice(0, stateChanges)], placed.slice(stateChanges));
    const own = asked.changes.map((each) =>
      'group' in each && each.group !== 'all' ? each.group : undefined,
    );
    return left === null ? { changes: withGroups(placed, own) } : { why: left };
  };
};

// Turns the caller's words for the kinds that carry the state of one build over to another into the engine's changes. resolve.ts calls it and hands in its own readers of a name.
import type { Game, Result } from '@exile-workbench/contracts';
import type { Refusal } from '../answers/answer.ts';
import { parseBuildXml } from '../builds/build-id.ts';
import { refuse } from '../commands/command.ts';
import type { ActiveSkill } from '../commands/skills.ts';
import { resolveStage } from '../commands/stages.ts';
import type { OpenBuildKind } from '../engine/build-kinds.ts';
import type { BuildFacts, OpenChange, SkillGroup } from '../engine/protocol.ts';
import { isAllSkills, type AskedBuildKind } from './build-words.ts';
import { treeSource } from './tree-source.ts';

/** Another held build. `xml` is as PoB saved it: a raw old file names passives PoB drops, and those would be missing. */
export type OtherBuild = {
  readonly game: Game;
  readonly sets: BuildFacts['sets'];
  readonly xml: string;
};

export type BuildKindReaders = {
  readonly game: Game;
  readonly groups: readonly SkillGroup[];
  readonly other: (buildId: string) => Promise<Result<OtherBuild, Refusal>>;
  readonly skillOf: (asked: string) => Result<ActiveSkill, Refusal>;
  /** PoB's id of a gem. */
  readonly gemOf: (asked: string) => Result<string, Refusal>;
};

type AskedBy<Kind extends AskedBuildKind['kind']> = Extract<
  AskedBuildKind,
  { readonly kind: Kind }
>;
type Resolved = Result<OpenChange, Refusal>;
type OpenBy<Kind extends OpenBuildKind['kind']> = Extract<OpenBuildKind, { readonly kind: Kind }>;

const switchOf = ({ on }: { readonly on: boolean }): 'on' | 'off' => (on ? 'on' : 'off');

const treeChange = async (
  { fromBuildId, stage }: AskedBy<'tree'>,
  { game, other }: BuildKindReaders,
): Promise<Resolved> => {
  const found = await other(fromBuildId);
  if (!found.ok) {
    return found;
  }
  const { sets, xml } = found.value;
  if (found.value.game !== game) {
    const message = `The build ${fromBuildId} is of ${found.value.game}, this one is of ${game}: a tree does not go from one game to the other.`;
    return refuse('bad-arguments', message);
  }
  const staged = stage === undefined ? null : resolveStage(sets, stage);
  if (staged?.ok === false) {
    return staged;
  }
  const root = parseBuildXml(xml);
  const tree = staged?.value.ids.tree ?? sets.trees.active;
  const source = root.ok ? treeSource(root.value, tree) : null;
  if (source === null) {
    throw new Error(`the held build ${fromBuildId} has no tree ${String(tree)} in its text`);
  }
  return { ok: true, value: { kind: 'tree', xml: source, tree: 1 } };
};

const noWeaponSets = (): Result<never, Refusal> =>
  refuse('does-not-fit', 'This build is of poe1, where a skill has no weapon set of its own.');

const weaponSetsChange = (
  { skill: asked, sets }: AskedBy<'weapon-sets'>,
  { game, skillOf }: BuildKindReaders,
): Resolved => {
  if (game === 'poe1') {
    return noWeaponSets();
  }
  if (isAllSkills(asked)) {
    return { ok: true, value: { kind: 'weapon-sets', group: 'all', sets } };
  }
  const skill = skillOf(asked);
  return skill.ok
    ? { ok: true, value: { kind: 'weapon-sets', group: skill.value.group.position, sets } }
    : skill;
};

// PoB lists no skill of a group that is off, so such a group is known by its gems alone.
const offGroups = (groups: readonly SkillGroup[], asked: string): readonly SkillGroup[] =>
  groups.filter(
    ({ enabled, gems }) =>
      !enabled &&
      gems.some(
        ({ name, support }) => !support && name.toLowerCase() === asked.trim().toLowerCase(),
      ),
  );

type Place = Pick<OpenBy<'skill-choices'>, 'group' | 'skill'>;

const placeOf = (
  { skill: asked, gem, on, ...choices }: AskedBy<'skill-choices'>,
  { groups, skillOf }: BuildKindReaders,
): Result<Place, Refusal> => {
  const skill = skillOf(asked);
  if (skill.ok) {
    return { ok: true, value: { group: skill.value.group.position, skill: skill.value.skill } };
  }
  const off = offGroups(groups, asked);
  const [group] = off;
  if (group === undefined || gem !== undefined || on !== true) {
    return skill;
  }
  if (off.length > 1) {
    return refuse(
      'name-shared',
      `${String(off.length)} groups that are switched off hold "${asked}", nothing was changed.`,
      `they stand at the places ${off.map(({ position }) => String(position)).join(', ')}`,
    );
  }
  return Object.keys(choices).length > 1
    ? refuse(
        'unknown-skill',
        `The group of "${asked}" is switched off, and what can be chosen for it is known once it is on.`,
        'switch it on in a call of its own and choose on the new build',
      )
    : { ok: true, value: { group: group.position, skill: 1 } };
};

const skillChoicesChange = (
  asked: AskedBy<'skill-choices'>,
  readers: BuildKindReaders,
): Resolved => {
  const place = placeOf(asked, readers);
  if (!place.ok) {
    return place;
  }
  const { gem: gemName, on, part, stages, minion, minionSkill, secondEffect } = asked;
  const chosen: OpenBy<'skill-choices'> = {
    kind: 'skill-choices',
    ...place.value,
    ...(part === undefined ? {} : { part }),
    ...(stages === undefined ? {} : { stages }),
    ...(minion === undefined ? {} : { minion }),
    ...(minionSkill === undefined ? {} : { minionSkill }),
    ...(secondEffect === undefined ? {} : { secondEffect: switchOf({ on: secondEffect }) }),
  };
  if (on === undefined) {
    return { ok: true, value: chosen };
  }
  if (gemName === undefined) {
    return { ok: true, value: { ...chosen, on: switchOf({ on }) } };
  }
  const gem = readers.gemOf(gemName);
  return gem.ok
    ? { ok: true, value: { ...chosen, gem: { gem: gem.value, on: switchOf({ on }) } } }
    : gem;
};

const skillGroupChange = (
  { gems: asked, weaponSets }: AskedBy<'skill-group'>,
  { game, gemOf }: BuildKindReaders,
): Resolved => {
  if (weaponSets !== undefined && game === 'poe1') {
    return noWeaponSets();
  }
  const gems: OpenBy<'skill-group'>['gems'][number][] = [];
  for (const { name, level, quality, on } of asked) {
    const gem = gemOf(name);
    if (!gem.ok) {
      return gem;
    }
    gems.push({
      gem: gem.value,
      ...(level === undefined ? {} : { level }),
      ...(quality === undefined ? {} : { quality }),
      ...(on === undefined ? {} : { on: switchOf({ on }) }),
    });
  }
  const sets = weaponSets === undefined ? {} : { weaponSets };
  return { ok: true, value: { kind: 'skill-group', gems, ...sets } };
};

const customModsChange = ({ title, text, on }: AskedBy<'custom-mods'>): Resolved => ({
  ok: true,
  value:
    text === null
      ? { kind: 'custom-mods', act: 'remove', title }
      : { kind: 'custom-mods', act: 'set', title, text, on: on === false ? 'off' : 'on' },
});

/** The engine's change of one of these kinds, or why it cannot be one. */
export const resolveBuildKind = async (
  asked: AskedBuildKind,
  readers: BuildKindReaders,
): Promise<Resolved> => {
  switch (asked.kind) {
    case 'tree':
      return treeChange(asked, readers);
    case 'weapon-sets':
      return weaponSetsChange(asked, readers);
    case 'skill-choices':
      return skillChoicesChange(asked, readers);
    case 'skill-group':
      return skillGroupChange(asked, readers);
    case 'custom-mods':
      return customModsChange(asked);
  }
};

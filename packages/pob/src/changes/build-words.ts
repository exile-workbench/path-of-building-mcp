// The caller's words for the kinds that carry the state of one build over to another.
import { z } from 'zod';
import type { SkillWeaponSets } from '../engine/build-kinds.ts';
import { gemState, given, MAX_CONFIG_TEXT, skill, word } from './words.ts';
import type { GemStateWords } from './words.ts';

/** PoB has no limit: a list of auras in one group holds more than the six links of an item. */
const MAX_GROUP_GEMS = 30;

/** In place of a skill's name: every skill that can run on the asked weapon sets. */
export const ALL_SKILLS = 'all';
export const isAllSkills = (skill: string): boolean => skill.trim().toLowerCase() === ALL_SKILLS;

/** The change that brings every skill to one weapon set, as a caller writes it. No change names a third set. */
export const allSkillsTo = (set: 1 | 2): string =>
  `${JSON.stringify({ kind: 'weapon-sets', skill: ALL_SKILLS, sets: [set] })} puts every skill that can run there on set ${String(set)}`;

type GemWords = { readonly name: string } & GemStateWords;

/** A change of these kinds. Absent = the caller left it open. */
export type AskedBuildKind =
  /** Without a stage: the tree that is active in the other build. */
  | { readonly kind: 'tree'; readonly fromBuildId: string; readonly stage?: string }
  | { readonly kind: 'weapon-sets'; readonly skill: string; readonly sets: SkillWeaponSets }
  /** `on` is of the gem when one is named, else of the whole group. */
  | {
      readonly kind: 'skill-choices';
      readonly skill: string;
      readonly gem?: string;
      readonly on?: boolean;
      readonly part?: string;
      readonly stages?: number;
      readonly minion?: string;
      readonly minionSkill?: string;
      readonly secondEffect?: boolean;
    }
  | {
      readonly kind: 'skill-group';
      readonly gems: readonly GemWords[];
      readonly weaponSets?: SkillWeaponSets;
    }
  /** `text` null takes the block away. */
  | {
      readonly kind: 'custom-mods';
      readonly title: string;
      readonly text: string | null;
      readonly on?: boolean;
    };

/** The schema of one kind, as a `z.discriminatedUnion` takes it. */
type AskedSchema<Kind extends AskedBuildKind['kind']> = z.ZodType<
  Extract<AskedBuildKind, { readonly kind: Kind }>
> &
  z.core.$ZodTypeDiscriminable;

export const TreeAsked: AskedSchema<'tree'> = z
  .strictObject({
    kind: z.literal('tree'),
    from_build_id: word().describe('The id of the held build whose tree comes in'),
    stage: word()
      .exactOptional()
      .describe('The title of a stage of that build. Without it: its active tree'),
  })
  .transform(({ from_build_id: fromBuildId, ...rest }) => ({ ...rest, fromBuildId }))
  .describe(
    'Takes the whole tree of another build: passives, their picks, the jewels in its sockets, the ascendancy',
  );

const skillSets = (): z.ZodType<SkillWeaponSets> =>
  z.union(
    [z.tuple([z.literal(1)]), z.tuple([z.literal(2)]), z.tuple([z.literal(1), z.literal(2)])],
    { error: 'the weapon sets are [1], [2] or [1, 2]' },
  );

export const WeaponSetsAsked: AskedSchema<'weapon-sets'> = z
  .strictObject({
    kind: z.literal('weapon-sets'),
    skill: skill(),
    sets: skillSets().describe('[1], [2] or [1, 2]'),
  })
  .describe(
    'PoE2: the weapon sets the group of a skill runs on. `"skill": "all"` puts every skill that can run there on them',
  );

export const SkillChoicesAsked: AskedSchema<'skill-choices'> = z
  .strictObject({
    kind: z.literal('skill-choices'),
    skill: skill(),
    gem: word()
      .exactOptional()
      .describe('A gem in the group of the skill, switched by `on`. It needs `on`'),
    on: z
      .boolean()
      .exactOptional()
      .describe('true = on, false = off: the gem of `gem`, without one the whole group'),
    part: word().exactOptional().describe('The part or mode of the skill, by its name'),
    stages: z.int().min(1).max(1000).exactOptional().describe('How many stages are counted'),
    minion: word().exactOptional().describe('The minion the skill raises, by its name'),
    minion_skill: word()
      .exactOptional()
      .describe('The skill the minion is measured with, by its name, as of a Squire'),
    second_effect: z
      .boolean()
      .exactOptional()
      .describe('Whether the second effect of a gem with two counts'),
  })
  .transform(({ second_effect: secondEffect, minion_skill: minionSkill, ...asked }, ctx) => {
    const { on, part, stages, minion, gem } = asked;
    if (given(on, part, stages, minion, minionSkill, secondEffect) === 0) {
      ctx.addIssue(
        'a change of the kind skill-choices takes at least one of `on`, `part`, `stages`, `minion`, `minion_skill` and `second_effect`',
      );
      return z.NEVER;
    }
    if (gem !== undefined && on === undefined) {
      ctx.addIssue('a change of the kind skill-choices takes `gem` with `on`');
      return z.NEVER;
    }
    return {
      ...asked,
      ...(minionSkill === undefined ? {} : { minionSkill }),
      ...(secondEffect === undefined ? {} : { secondEffect }),
    };
  })
  .describe(
    'Sets what is chosen for a skill: on or off, its part, stages, minion and the skill of that, second effect',
  );

export const SkillGroupAsked: AskedSchema<'skill-group'> = z
  .strictObject({
    kind: z.literal('skill-group'),
    gems: z
      .array(z.strictObject({ name: word(), ...gemState() }))
      .min(1)
      .max(MAX_GROUP_GEMS)
      .describe('The gems of the new group, its active one first'),
    weapon_sets: skillSets().exactOptional().describe('PoE2: [1], [2] or [1, 2]. Both without it'),
  })
  .transform(({ weapon_sets: weaponSets, ...rest }) =>
    weaponSets === undefined ? rest : { ...rest, weaponSets },
  )
  .describe('Adds a group of gems the build has not');

export const CustomModsAsked: AskedSchema<'custom-mods'> = z
  .strictObject({
    kind: z.literal('custom-mods'),
    title: z.string().max(200).describe('The title of a block of custom modifiers'),
    text: z
      .string()
      .max(MAX_CONFIG_TEXT)
      .nullable()
      .describe('Its lines as Path of Building reads them, null takes the block away'),
    on: z.boolean().exactOptional().describe('false = the block is there and counts for nothing'),
  })
  .refine(({ text, on }) => text !== null || on === undefined, {
    error: 'a change of the kind custom-mods takes no `on` when `text` is null',
  })
  .describe('Sets one block of custom modifiers of the config');

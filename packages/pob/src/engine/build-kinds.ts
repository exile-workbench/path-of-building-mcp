// The kinds of a change that carry the state of one build over to another: the whole tree, weapon sets, what is chosen for a skill, a new group, a block of custom modifiers.
import type { QuestReward } from './quest-rewards.ts';

export type GemState = {
  readonly level: number;
  readonly quality: number;
  readonly on: 'on' | 'off';
};
/** A gem of a group: `place` counts from 1 in `SkillGroup.gems`, `gem` is PoB's id of the one that has to stand there. */
export type PlacedGem = { readonly place: number; readonly gem: string };

/** PoE2: the weapon sets a skill runs on. */
export type SkillWeaponSets = readonly [1] | readonly [2] | readonly [1, 2];

/** Which skill of a build, and what is chosen for it. Absent = it stays. Names are PoB's. */
type SkillChoices = {
  readonly kind: 'skill-choices';
  /** A `SkillGroup.position`. */
  readonly group: number;
  /** The place in that group's `skills`, from 1. `part`, `stages`, `minion`, `minionSkill` and `secondEffect` are of this one. */
  readonly skill: number;
  /** The whole group. */
  readonly on?: 'on' | 'off';
  /** The part or mode, as `MainSkill.part` names it. */
  readonly part?: string;
  readonly stages?: number;
  /** As `MainSkill.minion` names it. */
  readonly minion?: string;
  /** The skill that minion is measured with, by PoB's name. */
  readonly minionSkill?: string;
  /** The second effect of a gem that has two, for example the ordinary aura of a Vaal one. */
  readonly secondEffect?: 'on' | 'off';
};

/** Whole, as in `Change`. */
export type BuildKind =
  /**
   * The whole tree of another build of this game, with the jewels in its sockets. `xml` is that build cut to
   * what the kind reads, with no `Import` and no `Notes`: a build keeps its changes, and those two can name a player.
   * `tree` is the place of the tree in its list, from 1.
   */
  | { readonly kind: 'tree'; readonly xml: string; readonly tree: number }
  /** PoE2: these and no other quest rewards, as modifiers where the tree has no passive for one. Of `compare` alone, no caller asks for it. */
  | { readonly kind: 'quest-rewards'; readonly taken: readonly QuestReward[] }
  /** PoE2. `group` is a `SkillGroup.position`, or every group that can run there. */
  | { readonly kind: 'weapon-sets'; readonly group: number | 'all'; readonly sets: SkillWeaponSets }
  /** `gem` switches one gem of the group. */
  | (SkillChoices & { readonly gem?: PlacedGem & Pick<GemState, 'on'> })
  /** A new group at the end of the list. `weaponSets` is PoE2's, absent = both. */
  | {
      readonly kind: 'skill-group';
      readonly gems: readonly ({ readonly gem: string } & GemState)[];
      readonly weaponSets?: SkillWeaponSets;
    }
  /** The block of custom modifiers of that title, made when there is none. */
  | {
      readonly kind: 'custom-mods';
      readonly act: 'set';
      readonly title: string;
      readonly text: string;
      readonly on: 'on' | 'off';
    }
  | { readonly kind: 'custom-mods'; readonly act: 'remove'; readonly title: string };

/** With something open, as in `OpenChange`. */
export type OpenBuildKind =
  /** Open: the place of the gem in its group. */
  | (SkillChoices & { readonly gem?: { readonly gem: string } & Pick<GemState, 'on'> })
  /** Open: the parts of a gem's state that are absent. */
  | {
      readonly kind: 'skill-group';
      readonly gems: readonly ({ readonly gem: string } & Partial<GemState>)[];
      readonly weaponSets?: SkillWeaponSets;
    };

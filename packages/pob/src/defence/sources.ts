// What a defence stands on that can end in play, or that nothing on the character proves (S43 R47, T6.1): each source with the change that takes it away.
import type { Game } from '@exile-workbench/contracts';
import type { UnsourcedAssumptions } from '../answers/basis.ts';
import { numberText, plainText } from '../answers/value.ts';
import { nameOf } from '../commands/assumption-rows.ts';
import { skillId } from '../commands/skills.ts';
import { unsourcedOf } from '../commands/unsourced.ts';
import { offValue } from '../config/off-value.ts';
import { SOURCES_POE1 } from '../config/sources-poe1.ts';
import { SOURCES_POE2 } from '../config/sources-poe2.ts';
import type { SourceTable } from '../config/source-rule.ts';
import { assumptionsOf } from '../config/sources.ts';
import type { Assumption, AssumptionState } from '../config/sources.ts';
import type { BuildFacts, Change, ConfigOption, PobValue, SkillGroup } from '../engine/protocol.ts';

const TABLES = { poe1: SOURCES_POE1, poe2: SOURCES_POE2 } as const satisfies Record<
  Game,
  SourceTable
>;

/**
 * PoB's skills of the type Guard that a gem or an item gives, by name. PoE2 has one more, Nature's Exchange of a support:
 * PoB gives it no defence, and it has no gem to switch.
 */
export const GUARD_SKILLS: Readonly<Record<Game, readonly string[]>> = {
  poe1: [
    'Arcane Cloak',
    'Bone Armour',
    'Immortal Call',
    'Molten Shell',
    'Steelskin',
    'Vaal Immortal Call',
    'Vaal Molten Shell',
  ],
  poe2: ['Encase in Jade'],
} as const;

// Whole families of PoB's options say it in their name: most have no row in the source table.
const TEMPORARY_OPTION = /Recently|InPast|Last\d|LastSecond|^use\w+Charges$|^buff/u;

export type DefenceSource = {
  /** Unique in a build. */
  readonly name: string;
  /** It ends by itself in play. Else it is here for its `note` alone. */
  readonly temporary: boolean;
  /** What the character does not prove of it, null when it has a source. */
  readonly note: string | null;
} & (
  | { readonly off: Change }
  /** Why it cannot be turned off. */
  | { readonly stays: string }
);

type DefenceSources = {
  readonly sources: readonly DefenceSource[];
  /** The assumptions of the same build, for the basis of the answer. */
  readonly unsourced: UnsourcedAssumptions;
};

const NOTES = {
  source: null,
  'under-credited': null,
  'no-source': 'no source found on the character',
  'switched-off': 'the only source on the character is switched off or not in use',
  'not-checked': 'source not checked',
  play: 'only play decides it',
} as const satisfies Readonly<Record<AssumptionState, string | null>>;

const UNPROVEN: readonly AssumptionState[] = ['no-source', 'switched-off', 'not-checked'] as const;

const heldText = (value: PobValue | null): string => {
  if (value === null || typeof value === 'boolean') {
    return '';
  }
  return ` = ${typeof value === 'number' ? numberText(value) : plainText(value)}`;
};

const named = (assumption: Assumption): string => {
  const label = plainText(assumption.label).replace(/:$/u, '');
  return `${label}${heldText(assumption.value)} [${nameOf(assumption)}]`;
};

const optionSource = (
  assumption: Assumption,
  option: ConfigOption,
  marks: Pick<DefenceSource, 'temporary'>,
): DefenceSource => {
  const { state, value, setBy, forbiddenBy } = assumption;
  const notes = [
    NOTES[state],
    forbiddenBy === null ? null : `taken away by ${plainText(forbiddenBy.name)}`,
    setBy === 'pob' ? 'assumed by Path of Building, nobody set it' : null,
  ].filter((note) => note !== null);
  const source = {
    ...marks,
    name: named(assumption),
    note: notes.length === 0 ? null : notes.join(', '),
  };
  const off = offValue(option);
  return off === value
    ? { ...source, stays: 'it stands at the default of Path of Building, which has no "off"' }
    : { ...source, off: { kind: 'config', option: option.name, value: off } };
};

const isGuard = (game: Game, name: string): boolean => GUARD_SKILLS[game].includes(name);

/** It holds no other skill, so it is switched as one. The main group counts in PoB even while it is off. */
const isGuardGroup = (
  game: Game,
  { mainSkill }: BuildFacts,
  { position, skills }: SkillGroup,
): boolean => position !== mainSkill?.group && skills.every((skill) => isGuard(game, skill));

type GuardGem = { readonly group: SkillGroup; readonly name: string; readonly place: number };

const guardGems = (game: Game, { skillGroups }: BuildFacts): readonly GuardGem[] =>
  skillGroups
    .filter(({ enabled }) => enabled)
    .flatMap((group) =>
      group.gems.flatMap(({ name, enabled, support }, at) =>
        enabled && !support && isGuard(game, name) ? [{ group, name, place: at + 1 }] : [],
      ),
    );

/** Whether a guard skill shares its group, so that its gem alone has to go and PoB's id of it is needed. */
export const needsGemIds = (game: Game, facts: BuildFacts): boolean =>
  guardGems(game, facts).some(({ group }) => !isGuardGroup(game, facts, group));

type Asked = {
  readonly game: Game;
  readonly facts: BuildFacts;
  readonly options: readonly ConfigOption[];
  /** PoB's ids of a gem by its name. Asked for only when `needsGemIds`. */
  readonly gemIds: ReadonlyMap<string, readonly string[]>;
};

const guardSources = ({ game, facts, gemIds }: Asked): readonly DefenceSource[] => {
  const marks = { temporary: true, note: null } as const;
  const byGroup = Map.groupBy(guardGems(game, facts), ({ group }) => group);
  return [...byGroup].flatMap(([group, gems]): readonly DefenceSource[] => {
    const inGroup = { kind: 'skill-choices', group: group.position } as const;
    if (isGuardGroup(game, facts, group)) {
      const name = `${gems.map((gem) => gem.name).join(' and ')} [${skillId(group.position, 1)}]`;
      return [{ ...marks, name, off: { ...inGroup, skill: 1, on: 'off' } }];
    }
    return gems.map(({ name, place }): DefenceSource => {
      const skill = Math.max(1, group.skills.indexOf(name) + 1);
      const id = skillId(group.position, skill);
      const source = { ...marks, name: `${name} [${id}, gem ${String(place)}]` };
      const [gem, ...others] = gemIds.get(name) ?? [];
      return gem === undefined || others.length > 0
        ? { ...source, stays: 'Path of Building names no single gem for it' }
        : { ...source, off: { ...inGroup, skill, gem: { place, gem, on: 'off' } } };
    });
  });
};

/** What a defence is looked at without: what is temporary, and what is on with no proven source. */
export const temporarySources = (asked: Asked): DefenceSources => {
  const { game, facts, options } = asked;
  const byName = new Map(options.map((option) => [option.name, option]));
  const on = assumptionsOf(game, facts, options).filter(({ value }) => value !== null);
  const sourceOf = (assumption: Assumption): readonly DefenceSource[] => {
    const { subject, state } = assumption;
    if (subject.kind === 'flask') {
      const off = { kind: 'flask', slot: subject.slot, on: 'off' } as const;
      return [{ name: named(assumption), temporary: true, note: null, off }];
    }
    const option = byName.get(subject.option);
    const rule = TABLES[game][subject.option];
    // One that needs another says only how much of it there is, and goes with it.
    if (option === undefined || rule?.needs !== undefined) {
      return [];
    }
    const temporary = rule?.temporary === true || TEMPORARY_OPTION.test(option.name);
    return temporary || UNPROVEN.includes(state)
      ? [optionSource(assumption, option, { temporary })]
      : [];
  };
  return {
    sources: [...on.flatMap(sourceOf), ...guardSources(asked)],
    unsourced: unsourcedOf(on),
  };
};

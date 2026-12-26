// A skill of a build by its name or its id (S40 R21, T5.1, T5.3): a name two skills share is refused with the ids, never guessed.
import type { Result } from '@exile-workbench/contracts';
import type { Refusal } from '../answers/answer.ts';
import { closest } from '../config/closest.ts';
import type { BuildFacts, SkillGroup } from '../engine/protocol.ts';
import { refuse } from './command.ts';

/** The id `show` prints: the place of the group and of the skill in it, valid for one build. */
export const skillId = (group: number, skill: number): string =>
  `#${String(group)}.${String(skill)}`;

export type ActiveSkill = {
  readonly id: string;
  readonly name: string;
  readonly group: SkillGroup;
  /** Its place in the group, from 1. */
  readonly skill: number;
};

const OFFERED = 3;

const skillsOf = ({ skillGroups }: BuildFacts): readonly ActiveSkill[] =>
  skillGroups.flatMap((group) =>
    group.skills.map((name, at) => ({
      id: skillId(group.position, at + 1),
      name,
      group,
      skill: at + 1,
    })),
  );

const whereText = ({ id, name, group }: ActiveSkill): string =>
  [
    `${id} "${name}"`,
    ...(group.slot === null ? [] : [`in ${group.slot}`]),
    ...(group.grantedBy === null ? [] : [`granted by ${group.grantedBy}`]),
    ...(group.weaponSets === null ? [] : [`weapon sets ${group.weaponSets.join(' and ')}`]),
    ...(group.enabled ? [] : ['switched off']),
  ].join(' ');

const unknown = (asked: string, skills: readonly ActiveSkill[]): Result<never, Refusal> => {
  const names = [...new Set(skills.map(({ name }) => name))];
  return refuse(
    'unknown-skill',
    `This build has no active skill "${asked}", nothing was changed.`,
    names.length === 0
      ? 'the active skill set holds no active skill'
      : `the closest ones: ${closest(asked, names, OFFERED)
          .map((name) => `"${name}"`)
          .join(', ')}. \`show\` with part \`skills\` lists all`,
  );
};

/** The active skill a caller names by its name in any case, or by its id. */
export const resolveSkill = (facts: BuildFacts, asked: string): Result<ActiveSkill, Refusal> => {
  const skills = skillsOf(facts);
  const wanted = asked.trim().toLowerCase();
  const found = skills.filter(({ id, name }) => id === wanted || name.toLowerCase() === wanted);
  const on = found.filter(({ group }) => group.enabled);
  const [first] = on;
  if (first === undefined) {
    return found.length === 0
      ? unknown(asked, skills)
      : refuse(
          'unknown-skill',
          `The skill "${asked}" stands in a group that is switched off, so PoB does not measure it. Nothing was changed.`,
          found.map(whereText).join('; '),
        );
  }
  return on.length === 1
    ? { ok: true, value: first }
    : refuse(
        'unknown-skill',
        `${String(on.length)} active skills of this build are "${asked}", nothing was changed.`,
        `name one by its id: ${on.map(whereText).join('; ')}`,
      );
};

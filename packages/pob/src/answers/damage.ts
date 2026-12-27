// The damage figures of a build: one table of kinds, each figure with its skill and its kind.
import type { BuildFacts, MainSkill, Outputs, SkillGroup } from '../engine/protocol.ts';
import type { SquireFacts } from '../engine/squire-facts.ts';
import { HIS_OUTPUT, NO_GEAR } from './squire.ts';
import { figureValue, isMeanOfBoth, numberOf, numberText, plainText, valueOf } from './value.ts';
import type { AnswerRow } from './value.ts';

/**
 * PoB's output behind each kind and the one name it has everywhere. PoB's sidebar says "Combined DPS", "Hit DPS",
 * "Average Damage", "Total DoT DPS" and "Full DPS" (`vendor/pob2/src/Modules/BuildDisplayStats.lua:47-100`, `:262`).
 * For a skill it shows as an average it hides the first two, and `CombinedDPS` is no rate then.
 */
const KINDS = {
  everything: { name: 'CombinedDPS', words: 'everything the skill does per second' },
  hits: { name: 'TotalDPS', words: 'hit damage per second' },
  oneUse: { name: 'CombinedDPS', words: 'damage of one use' },
  overTime: { name: 'TotalDotDPS', words: 'damage over time per second' },
} as const;

const SUM = { name: 'FullDPS', label: 'Sum over the marked skills per second', unit: '' } as const;

/** One who deals damage with the main skill. */
type Actor = {
  readonly title: string;
  /** Before each of its output names: 'Minion.' for the minion, 'Squire.' for the Squire, '' for the character. */
  readonly prefix: '' | 'Minion.' | typeof HIS_OUTPUT;
  readonly showsAverage: boolean;
  readonly notes: readonly string[];
};

const rowOf = (outputs: Outputs, actor: Actor, kind: keyof typeof KINDS): AnswerRow => {
  const name = `${actor.prefix}${KINDS[kind].name}`;
  const label = `${actor.title}, ${KINDS[kind].words}`;
  return { name, label, value: figureValue(outputs, name), unit: '', notes: [] };
};

// CombinedDPS = base x culling x reservation, CullingDPS = base x (culling - 1) (`vendor/pob2/src/Modules/CalcOffence.lua:6816-6819`).
// Read back from the figure: PoE1 may take the culling of a mirage, which `CullMultiplier` does not show (`vendor/pob1/src/Modules/CalcOffence.lua:6304`).
const multiplierNotes = (outputs: Outputs, { prefix }: Actor): readonly string[] => {
  const combined = numberOf(outputs, `${prefix}CombinedDPS`) ?? 0;
  if (combined === 0) {
    return [];
  }
  const reservation = numberOf(outputs, `${prefix}ReservationDpsMultiplier`) ?? 1;
  const cullingShare = (numberOf(outputs, `${prefix}CullingDPS`) ?? 0) / combined;
  const culling = 1 / (1 - reservation * cullingShare);
  return [
    ...(cullingShare > 0 ? [`multiplied by ${numberText(culling)} for culling`] : []),
    ...(reservation === 1
      ? []
      : [`multiplied by ${numberText(reservation)} for the enemy's reserved life`]),
  ];
};

const withNotes = (row: AnswerRow, notes: readonly string[]): AnswerRow => ({ ...row, notes });

const actorRows = (outputs: Outputs, actor: Actor): readonly AnswerRow[] => {
  const main = rowOf(outputs, actor, actor.showsAverage ? 'oneUse' : 'everything');
  const notes = [...multiplierNotes(outputs, actor), ...actor.notes];
  const overTime = rowOf(outputs, actor, 'overTime');
  const hasOverTime = numberOf(outputs, overTime.name) !== 0;
  // The figure per second holds the damage over time, the damage of one use does not.
  if (numberOf(outputs, main.name) === 0 && !(actor.showsAverage && hasOverTime)) {
    return [withNotes(main, ['PoB counts no damage for it as the build is set up', ...notes])];
  }
  if (!actor.showsAverage) {
    return [
      withNotes(main, notes),
      withNotes(rowOf(outputs, actor, 'hits'), ['counted in the line above']),
    ];
  }
  const both = isMeanOfBoth(outputs, main.name) ? ['both weapons hit'] : [];
  return [
    withNotes(main, ['not per second', ...both, ...notes]),
    ...(hasOverTime ? [withNotes(overTime, ['not counted in the damage of one use'])] : []),
  ];
};

// The facts say how PoB shows the main skill, not the minion's own one. `CombinedAvg` starts as `TotalDPS` for a figure
// per second and as `AverageDamage` for an average, and only an average adds to it (`vendor/pob2/src/Modules/CalcOffence.lua:6651-6668`).
const minionShowsAverage = (outputs: Outputs, prefix: Actor['prefix']): boolean =>
  numberOf(outputs, `${prefix}CombinedAvg`) !== numberOf(outputs, `${prefix}TotalDPS`);

/** The damage of the Squire with the skill he uses, whatever the build's main skill is. */
export const squireDamageRows = (
  outputs: Outputs,
  { itemSet, skill, disabled }: SquireFacts,
): readonly AnswerRow[] => {
  const actor: Actor = {
    title: `Squire's ${skill ?? 'damage'}`,
    prefix: HIS_OUTPUT,
    showsAverage: minionShowsAverage(outputs, HIS_OUTPUT),
    notes: disabled === null ? [] : [disabled],
  };
  return itemSet === null
    ? [{ ...rowOf(outputs, actor, 'everything'), value: { kind: 'not measured', reason: NO_GEAR } }]
    : actorRows(outputs, actor);
};

const minionRows = (outputs: Outputs, skill: MainSkill, minion: string): readonly AnswerRow[] => {
  const limit = numberOf(outputs, 'ActiveMinionLimit');
  return actorRows(outputs, {
    title: `${skill.name} by one ${minion}`,
    prefix: 'Minion.',
    showsAverage: minionShowsAverage(outputs, 'Minion.'),
    notes: limit === null ? [] : [`the build can have ${numberText(limit)} of them`],
  });
};

// PoB multiplies a skill in this sum by the count of its gem (`vendor/pob1/src/Modules/Calcs.lua:123-150`, `:263`).
const markedSkills = (
  groups: readonly SkillGroup[],
): readonly { readonly text: string; readonly count: number }[] =>
  groups
    .filter((group) => group.enabled && group.inFullDps)
    .flatMap((group) =>
      group.skills.map((skill) => {
        const count = group.gems.find((gem) => gem.name === skill)?.count ?? 1;
        const name = plainText(skill);
        return { text: count === 1 ? name : `${name} x${numberText(count)}`, count };
      }),
    );

const sumRow = (outputs: Outputs, { skillGroups, squire }: BuildFacts): AnswerRow => {
  const marked = markedSkills(skillGroups);
  if (marked.length === 0) {
    const reason = 'no skill of this build is marked for it';
    return { ...SUM, value: { kind: 'not measured', reason }, notes: [] };
  }
  const counted = `counted in it: ${marked.map(({ text }) => text).join(' + ')}`;
  const times = marked.some(({ count }) => count !== 1);
  const notes = [counted, ...(times ? ['xN is the count set on the gem in the build'] : [])];
  // `squire.lua` takes the sum away where PoB counts the player's gear on him in it.
  const isWithoutGear = squire?.itemSet === null && !outputs.has(SUM.name);
  const value = isWithoutGear
    ? ({ kind: 'not measured', reason: NO_GEAR } as const)
    : valueOf(outputs.get(SUM.name));
  return { ...SUM, value, notes };
};

/** The Squire is the minion of the main skill, so his damage stands among the main skill's. */
export const isMainSquire = ({ mainSkill, squire }: BuildFacts): boolean =>
  squire !== undefined && mainSkill?.minion === 'Squire';

/** The minion first: its damage is the skill's, the character's own figure reads 0 then. */
export const damageRows = (outputs: Outputs, facts: BuildFacts): readonly AnswerRow[] => {
  const { mainSkill: skill, squire } = facts;
  const sum = sumRow(outputs, facts);
  if (skill === null) {
    const reason = 'no main skill is set in this build';
    const value = { kind: 'not measured', reason } as const;
    return [{ name: KINDS.everything.name, label: 'Damage', value, unit: '', notes: [] }, sum];
  }
  const { minion } = skill;
  const character: Actor = {
    title: minion === null ? skill.name : `${skill.name} by the character itself`,
    prefix: '',
    showsAverage: skill.showsAverage,
    notes: [],
  };
  const minions = minion === null ? [] : minionRows(outputs, skill, minion);
  return [
    ...(squire !== undefined && isMainSquire(facts) ? squireDamageRows(outputs, squire) : minions),
    ...actorRows(outputs, character),
    sum,
  ];
};

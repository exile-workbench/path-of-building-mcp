// @layer unit. The states PoB asks about only where it found something that gives them: Exposure and Parried on the enemy, the Rage of the Squire.
import { describe, expect, it } from 'vitest';
import { corpusState, gem, group } from '../answers/answers.testkit.ts';
import { itemWithLines } from '../engine/equipped-item.testkit.ts';
import type { BuildFacts, ConfigOption, Gem, PobValue, SkillGroup } from '../engine/protocol.ts';
import { HIS_FACTS } from '../engine/squire-facts.testkit.ts';
import { assumptionsOf, type Assumption } from './sources.ts';

const EXPOSURE = 'conditionEnemyFireExposure';
const PARRIED = 'parryActive';
const RAGE = 'multiplierMinionRage';

const support = (name: string): Gem => ({ ...gem(name), support: true });

type Given = {
  readonly groups?: readonly SkillGroup[];
  /** The slot of an item whose line gives Rage. */
  readonly rageIn?: string;
  readonly read?: readonly string[];
  readonly input?: ReadonlyMap<string, PobValue>;
};

const asked = (name: string, given: Given): Assumption | undefined => {
  const { facts } = corpusState('p2-made-two-sets');
  const { groups = [], rageIn, read = [name], input = new Map() } = given;
  const bare: BuildFacts = {
    ...facts,
    ...{ skillGroups: groups, flasks: [], mainSkill: null },
    items: rageIn === undefined ? [] : [itemWithLines(rageIn, ['Gain 1 Rage on Melee Hit'])],
    passives: { ...facts.passives, allocated: [] },
    config: { ...facts.config, ...{ input, read, defaults: [], placeholder: new Map() } },
    squire: { ...HIS_FACTS, rage: { now: 0, most: 30 } },
  };
  const option = {
    ...{ name, label: name, section: 'Combat', choices: [] },
    ...{ type: 'check', defaultValue: null, defaultPlaceholder: null },
  } as const satisfies ConfigOption;
  return assumptionsOf('poe2', bare, [option])[0];
};

describe('a state PoB asks about only where something gives it', () => {
  const engage = group([gem('Engage'), support('Cold Exposure')]);

  it('is off with a source where the build reads it, and not told where it does not', () => {
    const groups = [engage];
    expect(asked(EXPOSURE, { groups })?.state).toBe('under-credited');
    expect(asked(EXPOSURE, { groups, read: [] })).toBeUndefined();
    expect(asked(EXPOSURE, {})).toBeUndefined();
    expect(asked(EXPOSURE, { groups, input: new Map([[EXPOSURE, true]]) })?.state).toBe('source');
  });

  it('is Parried by the skill that applies it', () => {
    expect(asked(PARRIED, { groups: [group([gem('Parry')])] })?.state).toBe('under-credited');
    expect(asked(PARRIED, { groups: [engage] })).toBeUndefined();
  });

  it('is the Rage of the Squire by what he wears and the gems in him alone, up to his most', () => {
    const inHim = (effect: string): readonly SkillGroup[] => [
      { ...group([gem('Summon Squire'), support('Rage III')]), effects: [effect] },
    ];
    const found = { state: 'under-credited', most: 30 };
    expect(asked(RAGE, { rageIn: 'Squire Gloves' })).toMatchObject(found);
    expect(asked(RAGE, { groups: inHim('SquireCompanionPlayer') })).toMatchObject(found);
    expect(asked(RAGE, { rageIn: 'Gloves' })).toBeUndefined();
    expect(asked(RAGE, { groups: inHim('LightningArrowPlayer') })).toBeUndefined();
  });
});

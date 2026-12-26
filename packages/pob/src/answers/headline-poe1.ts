// What the headline of a PoE1 build shows beside the parts both games have (S40 R16).
import { EVADED_ATTACKS } from './counted.ts';
import type { HeadlineTable } from './value.ts';

export const poe1Headline = (): HeadlineTable => ({
  title: 'Avoidance and mitigation',
  always: [],
  layers: [
    {
      name: 'EffectiveSpellSuppressionChance',
      label: 'Spell suppression chance',
      unit: '%',
      overCap: 'SpellSuppressionChanceOverCap',
    },
    {
      name: 'AttackDodgeChance',
      label: 'Attack dodge chance',
      unit: '%',
      overCap: 'AttackDodgeChanceOverCap',
    },
    {
      name: 'SpellDodgeChance',
      label: 'Spell dodge chance',
      unit: '%',
      overCap: 'SpellDodgeChanceOverCap',
    },
  ],
  evaded: EVADED_ATTACKS,
  ward: { label: 'Ward', notes: ['not in the whole pool'] },
  costs: [],
});

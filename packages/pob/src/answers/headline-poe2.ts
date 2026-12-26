// What the headline of a PoE2 build shows beside the parts both games have: spirit and deflection, no suppression (S40 R16, SC8.2).
import { EVADED_ATTACKS } from './counted.ts';
import type { HeadlineTable } from './value.ts';

export const poe2Headline = (): HeadlineTable => ({
  title: 'Avoidance, mitigation and spirit',
  always: [
    { name: 'DeflectChance', label: 'Chance to deflect', unit: '%' },
    { name: 'DeflectionRating', label: 'Deflection rating', unit: '' },
    { name: 'Spirit', label: 'Spirit', unit: '' },
    { name: 'SpiritUnreserved', label: 'Spirit left unreserved', unit: '' },
  ],
  layers: [],
  evaded: [
    ...EVADED_ATTACKS,
    { name: 'SpellEvadeChance', words: 'spells' },
    { name: 'SpellProjectileEvadeChance', words: 'spell projectiles' },
  ],
  ward: { label: 'Runic ward', notes: [] },
  costs: [
    {
      name: 'ESPercentCost',
      label: 'Energy shield cost of one use, share of the whole',
      unit: '%',
      flag: 'ESPercentHasCost',
    },
    { name: 'WardCost', flag: 'WardHasCost', label: 'Runic ward cost of one use', unit: '' },
    {
      name: 'WardPercentCost',
      flag: 'WardPercentHasCost',
      label: 'Runic ward cost of one use, share of the whole',
      unit: '%',
    },
    {
      name: 'WardPerSecondCost',
      flag: 'WardPerSecondHasCost',
      label: 'Runic ward cost per second',
      unit: '',
    },
  ],
});

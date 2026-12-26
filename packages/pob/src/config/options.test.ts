// @layer unit. S40 AC22: a config change is checked against PoB's own list. The options are PoB 2's, as its engine answers them, cut to what is asked here.
import { describe, expect, it } from 'vitest';
import type { ConfigOption, PobValue } from '../engine/protocol.ts';
import { checkChange } from './options.ts';

const option = (name: string, type: ConfigOption['type'], label = name): ConfigOption => ({
  name,
  label,
  section: 'When In Combat',
  type,
  choices: [],
  defaultValue: null,
  defaultPlaceholder: null,
});

const OPTIONS = [
  option('usePowerCharges', 'check', 'Do you use Power Charges?'),
  option('overridePowerCharges', 'count', '# of Power Charges (if not maximum):'),
  option('useFrenzyCharges', 'check'),
  option('conditionEnemyShocked', 'check'),
  option('sigilOfPowerStages', 'countAllowZero'),
  option('enemyFireResist', 'integer'),
  option('multiplierCharmChargesUsedPerSecond', 'float'),
  option('customNote', 'text'),
  {
    ...option('enemyIsBoss', 'list', 'Is the enemy a Boss?'),
    choices: [
      { value: 'None', label: 'No' },
      { value: 'Boss', label: 'Standard Boss' },
      { value: 'Pinnacle', label: 'Guardian/Pinnacle Boss' },
      { value: 'Uber', label: 'Uber Pinnacle Boss' },
    ],
    defaultValue: 'Pinnacle',
  },
  {
    ...option('resistancePenalty', 'list'),
    choices: [
      { value: 0, label: 'Act 1 (0%)' },
      { value: -60, label: 'Endgame (-60%)' },
    ],
    defaultValue: -60,
  },
] as const satisfies readonly ConfigOption[];

const refusal = (name: string, value: PobValue): string => {
  const checked = checkChange(OPTIONS, name, value);
  return checked.ok
    ? 'taken'
    : `${checked.error.code}: ${checked.error.message} ${checked.error.hint ?? ''}`;
};

describe('a config change', () => {
  it('refuses an unknown name or value and names the closest', () => {
    expect(refusal('usePowerCharge', true)).toBe(
      'unknown-option: PoB has no config option "usePowerCharge". The closest ones: usePowerCharges, useFrenzyCharges, overridePowerCharges.',
    );
    expect(refusal('enemyIsBoss', 'Ubr')).toBe(
      'bad-arguments: The config option enemyIsBoss ("Is the enemy a Boss?") does not take "Ubr". The closest choices: "Uber" (Uber Pinnacle Boss), "None" (No), "Boss" (Standard Boss).',
    );
  });

  it('refuses a name in another case and offers the right one first', () => {
    expect(refusal('USEPOWERCHARGES', true)).toContain('The closest ones: usePowerCharges,');
  });

  it('refuses a number, a text or a list where a yes or no is wanted', () => {
    const wanted = 'does not take 1. It is a yes or no: true or false.';
    expect(refusal('usePowerCharges', 1)).toContain(wanted);
    expect(refusal('usePowerCharges', 'true')).toContain('does not take "true". It is a yes or no');
  });

  it('offers the choice whose label was given instead of its value', () => {
    expect(refusal('enemyIsBoss', 'standard boss')).toContain(
      'The closest choices: "Boss" (Standard Boss),',
    );
    expect(refusal('resistancePenalty', '-60')).toContain('The closest choices: -60 (Endgame');
  });

  it.each([
    { name: 'overridePowerCharges', value: -1, wanted: 'a whole number from 0' },
    { name: 'overridePowerCharges', value: 2.5, wanted: 'a whole number from 0' },
    { name: 'sigilOfPowerStages', value: true, wanted: 'a whole number' },
    { name: 'enemyFireResist', value: '50', wanted: 'a whole number' },
    { name: 'multiplierCharmChargesUsedPerSecond', value: Infinity, wanted: 'a number' },
    { name: 'multiplierCharmChargesUsedPerSecond', value: NaN, wanted: 'a number' },
    { name: 'customNote', value: 3, wanted: 'a text' },
  ])('refuses $value for $name: it takes $wanted', ({ name, value, wanted }) => {
    expect(refusal(name, value)).toContain(`It takes ${wanted}.`);
  });

  it.each([
    { name: 'usePowerCharges', value: false },
    { name: 'overridePowerCharges', value: 0 },
    { name: 'enemyFireResist', value: -20 },
    { name: 'multiplierCharmChargesUsedPerSecond', value: 0.5 },
    { name: 'enemyIsBoss', value: 'Uber' },
    { name: 'resistancePenalty', value: 0 },
    { name: 'customNote', value: '' },
  ])('takes $value for $name', ({ name, value }) => {
    expect(checkChange(OPTIONS, name, value)).toEqual({
      ok: true,
      value: { kind: 'config', option: name, value },
    });
  });
});

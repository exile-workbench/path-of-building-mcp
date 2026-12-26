// The formulas of PoE2 for life, mana, spirit and the three attributes, as PoB counts them.
import type { FormulaTable, TableFormula } from '../table.ts';
import { CHARACTER, formulaOf, group, linesOf, number, restOf, step } from './parts-of-formula.ts';

const POOLS = { Life: 'life', Mana: 'mana', Spirit: 'spirit' } as const;

const lines = (type: 'BASE' | 'INC' | 'MORE' | 'OVERRIDE', label: string, ...names: string[]) =>
  linesOf(CHARACTER, type, { label, names });

/** `calcs.doActorLifeManaSpirit` (vendor/pob2/src/Modules/CalcDefence.lua). */
const pool = (output: keyof typeof POOLS): TableFormula => {
  const word = POOLS[output];
  const inoculation = linesOf(CHARACTER, 'FLAG', {
    ...{ label: 'Chaos Inoculation', names: ['ChaosInoculation'] },
  });
  return formulaOf({
    outputs: [output],
    steps: [
      {
        ...{ id: 'pool', output, label: `maximum ${word}`, joined: 'sum' },
        terms: [step('raised'), group(lines('BASE', `${word} added at the end`, `${output}Total`))],
        round: { how: 'nearest', digits: 0 },
        fixed: [
          ...(output === 'Life' ? [{ lines: inoculation, to: 1 }] : []),
          { lines: lines('OVERRIDE', `${word} set to a number`, output), to: null },
        ],
        // Spirit alone can be 0 (vendor/pob2/src/Modules/CalcDefence.lua:100).
        least: number(`the least ${word}`, output === 'Spirit' ? 0 : 1),
      },
      {
        ...{ id: 'raised', label: `${word} with its increases`, joined: 'product' },
        terms: [
          step('flat'),
          group(lines('INC', `maximum ${word}`, output)),
          group(lines('MORE', `maximum ${word}`, output)),
        ],
      },
      {
        ...{ id: 'flat', label: `flat ${word}`, joined: 'sum' },
        terms: [step('kept'), group(lines('BASE', `${word} from a conversion`, `Extra${output}`))],
      },
      {
        ...{ id: 'kept', label: `${word} that is not converted`, joined: 'product' },
        terms: [
          group(lines('BASE', `maximum ${word}`, output)),
          restOf('converted', `share of ${word} that stays`),
        ],
      },
      {
        ...{ id: 'converted', label: `share of ${word} that is converted`, joined: 'sum' },
        terms: [
          group(
            lines(
              ...(['BASE', `${word} converted to a defence`] as const),
              ...['EnergyShield', 'Armour', 'Evasion'].map((to) => `${output}ConvertTo${to}`),
            ),
          ),
        ],
        cap: number('all of it', 100),
      },
    ],
  });
};

const ATTRIBUTES = { Str: 'strength', Dex: 'dexterity', Int: 'intelligence' } as const;

/** `calculateAttributes` (vendor/pob2/src/Modules/CalcPerform.lua). */
const attribute = (output: keyof typeof ATTRIBUTES): TableFormula => {
  const word = ATTRIBUTES[output];
  return formulaOf({
    outputs: [output],
    steps: [
      {
        ...{ id: 'attribute', output, label: word, joined: 'product' },
        terms: (['BASE', 'INC', 'MORE'] as const).map((type) => group(lines(type, word, output))),
        round: { how: 'nearest', digits: 0 },
        least: number(`the least ${word}`, 0),
      },
    ],
  });
};

export const poolFormulas = (): FormulaTable => [
  ...(['Life', 'Mana', 'Spirit'] as const).map(pool),
  ...(['Str', 'Dex', 'Int'] as const).map(attribute),
];

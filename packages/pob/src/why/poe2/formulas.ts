// The table of the PoE2 formulas (S44 "The formulas"): data, held against PoB's numbers by proof.ts each time one is asked.
import type { FormulaTable } from '../table.ts';
import { critFormulas } from './crit.ts';
import { damageFormulas } from './damage.ts';
import { defenceFormulas } from './defence.ts';
import { poolFormulas } from './pools.ts';
import { speedFormulas } from './speed.ts';

export const poe2Formulas = (): FormulaTable => [
  ...poolFormulas(),
  ...defenceFormulas(),
  ...critFormulas(),
  ...speedFormulas(),
  ...damageFormulas(),
];

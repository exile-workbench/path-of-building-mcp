// The table of PoE1 (S44 R6, D-S44-3): every output whose number is rebuilt from its lines.
import type { FormulaTable } from '../table.ts';
import { critAndSpeedFormulas } from './crit-and-speed.ts';
import { defenceFormulas } from './defence.ts';
import { gemLevelFormulas } from './gem-level.ts';
import { poolFormulas } from './pools.ts';
import { damageFormulas } from './totals.ts';

export const poe1Formulas = (): FormulaTable => [
  ...poolFormulas(),
  ...defenceFormulas(),
  ...critAndSpeedFormulas(),
  ...gemLevelFormulas(),
  ...damageFormulas(),
];

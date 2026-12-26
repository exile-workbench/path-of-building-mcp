// The formulas of a game (S44 R6), made anew by each call: a table takes about 0.25 s, so a command asks once.
import type { Game } from '@exile-workbench/contracts';
import { poe1Formulas } from './poe1/formulas.ts';
import { poe2Formulas } from './poe2/formulas.ts';
import type { FormulaTable } from './table.ts';

export const formulasOf = (game: Game): FormulaTable => {
  switch (game) {
    case 'poe1':
      return poe1Formulas();
    case 'poe2':
      return poe2Formulas();
  }
};

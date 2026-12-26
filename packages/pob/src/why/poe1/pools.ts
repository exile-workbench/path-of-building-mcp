// The pools and the attributes of PoE1 (S44 "The formulas"), read in `P1:Modules/CalcPerform.lua` at the pin.
import type { FormulaTable, TableFormula } from '../table.ts';
import {
  constant,
  formula,
  group,
  left,
  lines,
  modOf,
  outputOf,
  override,
  ownOf,
  rule,
} from './terms.ts';
import type { Actor } from './terms.ts';

const WHOLE = { how: 'nearest', digits: 0 } as const;

// doActorLifeMana: Chaos Inoculation first, then the fixed value, then the product, at least 1.
const life = (actor: Actor): TableFormula => {
  const own = ownOf(actor);
  const name = outputOf(actor, 'Life');
  const converted = group(own, 'life converted to energy shield', {
    ...{ type: 'BASE', names: ['LifeConvertToEnergyShield'] },
  });
  return formula(
    [name],
    [
      {
        ...{ id: 'life', output: name, label: 'Maximum life', joined: 'product' },
        terms: [
          lines(group(own, 'maximum life', { type: 'BASE', names: ['Life'] })),
          ...modOf(own, 'maximum life', ['Life']),
          left('share that stays life', converted),
        ],
        round: WHOLE,
        fixed: [
          rule(own, 'Chaos Inoculation', { flag: 'ChaosInoculation', to: 1 }),
          override(own, 'maximum life', 'Life'),
        ],
        least: constant('the least life there is', 1),
      },
    ],
  );
};

// doActorLifeMana.
const mana = (actor: Actor): TableFormula => {
  const own = ownOf(actor);
  const name = outputOf(actor, 'Mana');
  const converted = group(own, 'mana converted to armour', {
    ...{ type: 'BASE', names: ['ManaConvertToArmour'] },
  });
  return formula(
    [name],
    [
      {
        ...{ id: 'mana', output: name, label: 'Maximum mana', joined: 'product' },
        terms: [
          lines(group(own, 'maximum mana', { type: 'BASE', names: ['Mana'] })),
          ...modOf(own, 'maximum mana', ['Mana']),
          left('share that stays mana', converted),
        ],
        round: WHOLE,
      },
    ],
  );
};

const ATTRIBUTES = { Str: 'Strength', Dex: 'Dexterity', Int: 'Intelligence' } as const;

// calculateAttributes. Omniscience (calculateOmniscience) is another rule: the number differs there and is listed.
const attribute = (name: keyof typeof ATTRIBUTES): TableFormula => {
  const own = ownOf('character');
  const label = ATTRIBUTES[name];
  return formula(
    [name],
    [
      {
        ...{ id: name, output: name, label, joined: 'product' },
        terms: [
          lines(group(own, label, { type: 'BASE', names: [name] })),
          ...modOf(own, label, [name]),
        ],
        round: WHOLE,
        least: constant('the least there is', 0),
      },
    ],
  );
};

export const poolFormulas = (): FormulaTable => [
  ...(['character', 'minion'] as const).flatMap((actor) => [life(actor), mana(actor)]),
  ...(['Str', 'Dex', 'Int'] as const).map(attribute),
];

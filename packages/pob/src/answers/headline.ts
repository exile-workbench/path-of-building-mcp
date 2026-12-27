// The short set of numbers that fits any build: damage, its cost, the pool, max hits, resistances, avoidance.
import type { Game } from '@exile-workbench/contracts';
import { listOf } from '../commands/words.ts';
import type { BuildFacts, Lost, MainSkill, Outputs } from '../engine/protocol.ts';
import { basisRows } from './basis.ts';
import type { WithBasis } from './basis.ts';
import { extraPoolNotes, kindsApart } from './counted.ts';
import { damageRows } from './damage.ts';
import { poe1Headline } from './headline-poe1.ts';
import { poe2Headline } from './headline-poe2.ts';
import { squireSections } from './headline-squire.ts';
import { numberOf, numberText, plainText, rowText, valueOf } from './value.ts';
import type { AnswerRow, HeadlineCell, HeadlineCost, HeadlineTable } from './value.ts';

type Section = {
  readonly title: string;
  readonly rows: readonly AnswerRow[];
  /** The labels PoB computed as 0: measured, not missing. */
  readonly atZero: readonly string[];
  /** What has to be read with all rows. */
  readonly notes?: readonly string[];
};

export type Headline = {
  /** PoB's own warnings and what else makes the numbers too good or too bad. */
  readonly warnings: readonly string[];
  readonly sections: readonly Section[];
};

const DAMAGE_TYPES = ['Physical', 'Fire', 'Cold', 'Lightning', 'Chaos'] as const;

const cellRow = (
  outputs: Outputs,
  cell: HeadlineCell,
  notes: readonly string[] = [],
): AnswerRow => {
  const over = cell.overCap === undefined ? 0 : (numberOf(outputs, cell.overCap) ?? 0);
  return {
    name: cell.name,
    label: cell.label,
    value: valueOf(outputs.get(cell.name)),
    unit: cell.unit,
    notes: [
      ...(over > 0 ? [`${numberText(over)} points above the cap give nothing`] : []),
      ...notes,
    ],
  };
};

const mana = { name: 'ManaUnreserved', words: 'unreserved mana', pays: true } as const;
const life = { name: 'LifeUnreserved', words: 'unreserved life', pays: true } as const;
const shield = { name: 'EnergyShield', words: 'energy shield', pays: true } as const;
const manaBack = {
  name: 'ManaRegenRecovery',
  words: 'mana regenerated per second',
  pays: false,
} as const;
const lifeBack = {
  name: 'LifeRegenRecovery',
  words: 'life regenerated per second',
  pays: false,
} as const;
const shieldBack = {
  name: 'EnergyShieldRegenRecovery',
  words: 'energy shield regenerated per second',
  pays: false,
} as const;

// PoB's cost rows (`vendor/pob2/src/Modules/BuildDisplayStats.lua:111-127`), each shown only while its flag is set.
const COSTS = [
  { name: 'ManaCost', label: 'Mana cost of one use', unit: '', flag: 'ManaHasCost', against: mana },
  {
    name: 'ManaPerSecondCost',
    label: 'Mana cost per second',
    unit: '',
    flag: 'ManaPerSecondHasCost',
    against: manaBack,
  },
  {
    name: 'ManaPercentCost',
    label: 'Mana cost of one use, share of the whole',
    unit: '%',
    flag: 'ManaPercentHasCost',
  },
  {
    name: 'ManaPercentPerSecondCost',
    label: 'Mana cost per second, share of the whole',
    unit: '%',
    flag: 'ManaPercentPerSecondHasCost',
  },
  { name: 'LifeCost', label: 'Life cost of one use', unit: '', flag: 'LifeHasCost', against: life },
  {
    name: 'LifePerSecondCost',
    label: 'Life cost per second',
    unit: '',
    flag: 'LifePerSecondHasCost',
    against: lifeBack,
  },
  {
    name: 'LifePercentCost',
    label: 'Life cost of one use, share of the whole',
    unit: '%',
    flag: 'LifePercentHasCost',
  },
  {
    name: 'LifePercentPerSecondCost',
    label: 'Life cost per second, share of the whole',
    unit: '%',
    flag: 'LifePercentPerSecondHasCost',
  },
  {
    name: 'ESCost',
    label: 'Energy shield cost of one use',
    unit: '',
    flag: 'ESHasCost',
    against: shield,
  },
  {
    name: 'ESPerSecondCost',
    label: 'Energy shield cost per second',
    unit: '',
    flag: 'ESPerSecondHasCost',
    against: shieldBack,
  },
  {
    name: 'ESPercentPerSecondCost',
    label: 'Energy shield cost per second, share of the whole',
    unit: '%',
    flag: 'ESPercentPerSecondHasCost',
  },
  { name: 'RageCost', label: 'Rage cost of one use', unit: '', flag: 'RageHasCost' },
  { name: 'SoulCost', label: 'Soul cost of one use', unit: '', flag: 'SoulHasCost' },
] as const satisfies readonly HeadlineCost[];

// PoB multiplies the cost of a triggered skill by the rate of its trigger (`vendor/pob2/src/Modules/CalcOffence.lua:6598-6603`).
const triggeredNote = ({ name }: HeadlineCost): string =>
  name.endsWith('PerSecondCost')
    ? 'at the rate of the trigger'
    : 'what PoB counts for each trigger';

const costRow = (outputs: Outputs, cost: HeadlineCost, by: 'hand' | 'trigger'): AnswerRow => {
  const { against } = cost;
  const left = against === undefined ? null : numberOf(outputs, against.name);
  const rest = left === null ? null : `${numberText(left)} ${against?.words ?? ''}`;
  if (by === 'trigger') {
    const beside = rest === null ? [] : [`beside ${rest}`];
    return cellRow(outputs, cost, [triggeredNote(cost), ...beside]);
  }
  const paid = against?.pays === true ? ' to pay it' : '';
  return cellRow(outputs, cost, rest === null ? [] : [`against ${rest}${paid}`]);
};

const costRows = (
  outputs: Outputs,
  table: HeadlineTable,
  by: 'hand' | 'trigger',
): readonly AnswerRow[] => {
  const costs: readonly HeadlineCost[] = [...COSTS, ...table.costs];
  const paid = costs.filter((cost) => outputs.get(cost.flag) === true);
  if (paid.length > 0) {
    return paid.map((cost) => costRow(outputs, cost, by));
  }
  const row = { name: 'ManaCost', label: 'Cost', unit: '', notes: [] } as const;
  const known = costs.some((cost) => outputs.has(cost.flag));
  return [{ ...row, value: known ? { kind: 'computed', value: 'nothing' } : valueOf(undefined) }];
};

const freeNotes = (outputs: Outputs, pool: 'Life' | 'Mana'): readonly string[] => {
  const whole = numberOf(outputs, pool) ?? 0;
  const free = numberOf(outputs, `${pool}Unreserved`) ?? whole;
  if (free >= whole) {
    return [];
  }
  return [free > 0 ? `only ${numberText(free)} of it is unreserved` : 'none of it is unreserved'];
};

// PoB's regeneration less what burns the pool: below 0 the pool empties by itself.
const drainNotes = (
  outputs: Outputs,
  pool: 'Life' | 'Mana' | 'EnergyShield',
): readonly string[] => {
  const back = numberOf(outputs, `${pool}RegenRecovery`) ?? 0;
  return back < 0 ? [`loses ${numberText(-back)} per second, leech and recharge not counted`] : [];
};

// The share of a hit that mana takes first: one for every type and, beside it, one per type (Mind over Matter and its kin).
const manaNotes = (outputs: Outputs): readonly string[] => {
  const shared = numberOf(outputs, 'sharedMindOverMatter') ?? 0;
  const typed = DAMAGE_TYPES.flatMap((type) => {
    const share = numberOf(outputs, `${type}MindOverMatter`) ?? 0;
    return share > 0
      ? [`takes ${numberText(shared + share)}% of ${type.toLowerCase()} damage before life`]
      : [];
  });
  const all = shared > 0 ? [`takes ${numberText(shared)}% of the damage before life`] : [];
  return [
    ...freeNotes(outputs, 'Mana'),
    ...drainNotes(outputs, 'Mana'),
    ...(all.length + typed.length === 0 ? ['takes no part of a hit'] : [...all, ...typed]),
  ];
};

const lifeNotes = (outputs: Outputs): readonly string[] => {
  const free = numberOf(outputs, 'LifeUnreserved') ?? 0;
  const back = numberOf(outputs, 'LifeRecoverable') ?? free;
  return [
    ...(outputs.get('ChaosInoculation') === true ? ['fixed at 1 by Chaos Inoculation'] : []),
    ...freeNotes(outputs, 'Life'),
    ...drainNotes(outputs, 'Life'),
    ...(back < free ? [`only ${numberText(back)} of it can be recovered`] : []),
  ];
};

const shieldNotes = (outputs: Outputs): readonly string[] => {
  const whole = numberOf(outputs, 'EnergyShield') ?? 0;
  const back = numberOf(outputs, 'EnergyShieldRecoveryCap') ?? whole;
  return [
    ...(back < whole ? [`only ${numberText(back)} of it can be recovered`] : []),
    ...drainNotes(outputs, 'EnergyShield'),
  ];
};

type Pool = { readonly words: string; readonly share: number; readonly row: AnswerRow };

// What each pool gives against a physical hit, as PoB adds it up (`vendor/pob2/src/Modules/CalcDefence.lua:3174-3210`):
// mana through Mind over Matter, the energy shield the hit does not go past, the life that can be recovered.
const poolsOf = (outputs: Outputs, table: HeadlineTable): readonly Pool[] => {
  const of = (name: string): number => numberOf(outputs, name) ?? 0;
  const cell = (name: string, label: string): HeadlineCell => ({ name, label, unit: '' });
  const recoverable = of('LifeRecoverable');
  const withMana = of('PhysicalManaEffectiveLife');
  const pools = [
    {
      words: 'life',
      share: recoverable,
      row: cellRow(outputs, cell('Life', 'Life'), lifeNotes(outputs)),
    },
    {
      words: 'energy shield',
      share: Math.min(of('EnergyShieldRecoveryCap'), of('PhysicalTotalPool') - withMana),
      row: cellRow(outputs, cell('EnergyShield', 'Energy shield'), shieldNotes(outputs)),
    },
    {
      words: 'mana',
      share: withMana - recoverable,
      row: cellRow(outputs, cell('Mana', 'Mana'), manaNotes(outputs)),
    },
    {
      words: table.ward.label.toLowerCase(),
      share: of('Ward'),
      row: cellRow(outputs, cell('Ward', table.ward.label), table.ward.notes),
    },
  ];
  return pools
    .filter((pool) => pool.row.name !== 'Ward' || pool.share !== 0)
    .sort((a, b) => b.share - a.share);
};

const poolRows = (outputs: Outputs, table: HeadlineTable): readonly AnswerRow[] => {
  const pools = poolsOf(outputs, table);
  const whole = (type: 'Physical' | 'Chaos', words: string): AnswerRow =>
    cellRow(outputs, { name: `${type}TotalPool`, label: words, unit: '' });
  const immune = outputs.get('ChaosMaximumHitTaken') === Infinity;
  const known = numberOf(outputs, 'PhysicalTotalPool') !== null;
  const leads = known ? `Lives mostly on ${pools[0]?.words ?? 'life'}. W` : 'W';
  return [
    whole('Physical', `${leads}hole pool against physical damage`),
    ...(immune ? [] : [whole('Chaos', 'Whole pool against chaos damage')]),
    ...pools.map((pool) => pool.row),
    cellRow(outputs, { name: 'TotalEHP', label: 'Effective hit pool', unit: '' }, [
      "damage of this enemy's hits until death, avoidance and mitigation counted",
    ]),
  ];
};

const maxHitRows = (outputs: Outputs): readonly AnswerRow[] =>
  DAMAGE_TYPES.map((type) => {
    const name = `${type}MaximumHitTaken`;
    const immune = outputs.get(name) === Infinity;
    const row = cellRow(
      outputs,
      { name, label: `Biggest ${type.toLowerCase()} hit survived`, unit: '' },
      immune ? ['immune'] : [],
    );
    return { row, size: numberOf(outputs, name) ?? -Infinity };
  })
    .sort((a, b) => (a.size === b.size ? 0 : a.size - b.size))
    .map(({ row }) => row);

const resistanceRows = (outputs: Outputs): readonly AnswerRow[] =>
  DAMAGE_TYPES.filter((type) => type !== 'Physical').map((type) => {
    const unused = type === 'Chaos' && outputs.get('ChaosInoculation') === true;
    const cell = {
      name: `${type}Resist`,
      label: `${type} resistance`,
      unit: '%',
      overCap: `${type}ResistOverCap`,
    } as const;
    return cellRow(outputs, cell, unused ? ['does not matter, immune by Chaos Inoculation'] : []);
  });

// Both games have these, each adds its own.
const LAYERS = [
  { name: 'Armour', label: 'Armour', unit: '' },
  {
    name: 'PhysicalDamageReduction',
    label: "Physical damage reduction against the enemy's hit",
    unit: '%',
  },
  { name: 'Evasion', label: 'Evasion rating', unit: '' },
  { name: 'EvadeChance', label: 'Chance to evade', unit: '%' },
  {
    name: 'EffectiveBlockChance',
    label: 'Attack block chance',
    unit: '%',
    overCap: 'BlockChanceOverCap',
  },
  {
    name: 'EffectiveSpellBlockChance',
    label: 'Spell block chance',
    unit: '%',
    overCap: 'SpellBlockChanceOverCap',
  },
] as const satisfies readonly HeadlineCell[];

// The output of the first kind when the kinds differ, with the chance of each.
const layerRow = (outputs: Outputs, cell: HeadlineCell): AnswerRow => {
  const kinds = kindsApart(outputs, cell.kinds);
  const name = kinds[0]?.name ?? cell.name;
  return cellRow(
    outputs,
    { ...cell, name },
    kinds.map(({ text }) => text),
  );
};

const layerSection = (outputs: Outputs, table: HeadlineTable): Section => {
  const shared = LAYERS.map((cell) =>
    cell.name === 'EvadeChance' ? { ...cell, kinds: table.evaded } : cell,
  );
  const layers: readonly HeadlineCell[] = [...shared, ...table.layers];
  const isZero = (cell: HeadlineCell): boolean =>
    numberOf(outputs, cell.name) === 0 && kindsApart(outputs, cell.kinds).length === 0;
  return {
    title: table.title,
    rows: [...layers.filter((cell) => !isZero(cell)), ...table.always].map((cell) =>
      layerRow(outputs, cell),
    ),
    atZero: layers.filter(isZero).map((cell) => cell.label),
  };
};

/** An item the text names and PoB did not take. */
export const lostItemText = ({
  slot,
  name,
}: Pick<Lost['items'][number], 'slot' | 'name'>): string => `${slot}: ${plainText(name)}`;

const warningsOf = (outputs: Outputs, facts: BuildFacts): readonly string[] => {
  const unknown = facts.passives.unknown.length;
  const { gems, items } = facts.lost;
  const unread = items.filter(({ why }) => why === 'unread');
  const guard =
    (numberOf(outputs, 'sharedGuardAbsorbRate') ?? 0) > 0 || outputs.get('AnyGuard') === true;
  return [
    ...facts.warnings.map(plainText),
    ...(unknown > 0
      ? [`${String(unknown)} passives of the build are unknown to this PoB and give nothing here`]
      : []),
    ...(gems.length === 0
      ? []
      : [
          `${String(gems.length)} gems of the build are unknown to this PoB and give nothing here: ${listOf(gems.map(plainText))}`,
        ]),
    ...(unread.length === 0
      ? []
      : [
          `${String(unread.length)} items of the build could not be read by this PoB and give nothing here: ${unread.map(lostItemText).join('; ')}`,
        ]),
    ...(guard ? ['The hits survived count a guard skill as up, without it they are smaller'] : []),
  ];
};

const costSection = (
  outputs: Outputs,
  { name, trigger }: MainSkill,
  table: HeadlineTable,
): Section => {
  const isTriggered = trigger?.counted === 'triggered';
  const means = isTriggered
    ? ', which is triggered: a cost above what is left does not prove that it cannot fire'
    : '';
  return {
    title: `Cost of ${name}${means}`,
    rows: costRows(outputs, table, isTriggered ? 'trigger' : 'hand'),
    atZero: [],
  };
};

export const headlineOf = (game: Game, outputs: Outputs, facts: BuildFacts): Headline => {
  const table = game === 'poe1' ? poe1Headline() : poe2Headline();
  return {
    warnings: warningsOf(outputs, facts),
    sections: [
      { title: 'Damage', rows: damageRows(outputs, facts), atZero: [] },
      ...(facts.mainSkill === null ? [] : [costSection(outputs, facts.mainSkill, table)]),
      ...squireSections(outputs, facts),
      { title: 'Pool', rows: poolRows(outputs, table), atZero: [] },
      {
        title:
          'Biggest single hit survived from a full pool, its size before mitigation, lowest first',
        rows: maxHitRows(outputs),
        atZero: [],
        notes: extraPoolNotes(outputs),
      },
      { title: 'Resistances', rows: resistanceRows(outputs), atZero: [] },
      layerSection(outputs, table),
    ],
  };
};

const sectionRows = ({ title, rows, atZero, notes = [] }: Section): readonly string[] => [
  '',
  `${title}:`,
  ...rows.map((row) => `- ${rowText(row)}`),
  ...notes.map((note) => `- ${note}`),
  ...(atZero.length === 0 ? [] : [`- Computed and 0: ${atZero.join('; ')}`]),
];

/** The warnings, then the numbers: for an answer that puts their basis under them. */
export const figureRows = ({ warnings, sections }: Headline): readonly string[] => [
  ...(warnings.length === 0
    ? ['Warnings: PoB gives none']
    : ['Warnings:', ...warnings.map((warning) => `- ${warning}`)]),
  ...sections.flatMap(sectionRows),
];

/** The whole text, line by line, for the caller to cut to the size: the basis, the warnings, then the numbers. */
export const headlineRows = ({ basis, numbers }: WithBasis<Headline>): readonly string[] => [
  ...basisRows(basis),
  '',
  ...figureRows(numbers),
];

export const headlineText = (told: WithBasis<Headline>): string => headlineRows(told).join('\n');

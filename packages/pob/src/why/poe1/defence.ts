// The defences of PoE1 (S44 "The formulas"), read in `P1:Modules/CalcDefence.lua` at the pin.
import type { FormulaTable, TableFormula } from '../table.ts';
import {
  constant,
  formula,
  group,
  held,
  lines,
  modOf,
  output,
  outputOf,
  override,
  ownOf,
  rule,
  step,
} from './terms.ts';
import type { Actor, DraftStep, Part } from './terms.ts';

const CUT = { how: 'cut', digits: 0 } as const;

const constantOf = (label: string, name: string): ReturnType<typeof held> =>
  held(label, { actor: 'character', of: 'constants', path: [name] });

const RESISTANCES = {
  Fire: ['ElementalResist', 'ElementalResistMax'],
  Cold: ['ElementalResist', 'ElementalResistMax'],
  Lightning: ['ElementalResist', 'ElementalResistMax'],
  Chaos: [],
} as const;

// calcs.resistances: the total and the cap are cut to whole numbers first, then the cap, then the floor.
const resistance = (actor: Actor, type: keyof typeof RESISTANCES): TableFormula => {
  const own = ownOf(actor);
  const [shared, sharedCap] = RESISTANCES[type];
  const names = [`${type}Resist`, ...(shared === undefined ? [] : [shared])];
  const capNames = [`${type}ResistMax`, ...(sharedCap === undefined ? [] : [sharedCap])];
  const label = `${type.toLowerCase()} resistance`;
  const [capped, total] = [outputOf(actor, `${type}Resist`), outputOf(actor, `${type}ResistTotal`)];
  return formula(
    [capped, total],
    [
      {
        ...{ id: capped, output: capped, label: `${type} resistance`, joined: 'sum' },
        terms: [step('before the cap', total)],
        cap: step(`maximum ${label}`, `${capped} cap`),
        least: constantOf('the lowest resistance there is', 'ResistFloor'),
      },
      {
        ...{ id: total, output: total, label: `${type} resistance before the cap` },
        joined: 'product',
        terms: [lines(group(own, label, { type: 'BASE', names })), ...modOf(own, label, names)],
        round: CUT,
        fixed: [override(own, label, `${type}Resist`)],
      },
      {
        ...{ id: `${capped} cap`, output: null, label: `Maximum ${label}`, joined: 'sum' },
        terms: [lines(group(own, `maximum ${label}`, { type: 'BASE', names: capNames }))],
        round: CUT,
        cap: constantOf('the highest maximum there is', 'MaxResistCap'),
        fixed: [override(own, `maximum ${label}`, `${type}ResistMax`)],
      },
    ],
  );
};

const SLOTS = ['Helmet', 'Gloves', 'Boots', 'Body Armour', 'Weapon 2', 'Weapon 3'] as const;

type Defence = {
  readonly name: 'Armour' | 'Evasion' | 'EnergyShield' | 'Ward';
  readonly label: string;
  /** The modifiers of the flat ones that stand on no item, and of the percentages. */
  readonly flat: readonly string[];
  readonly names: readonly string[];
  /** Whether a slot has modifiers of its own for it (`<slot>ESAndArmour`). */
  readonly ofSlot: boolean;
  readonly how: 'nearest' | 'down';
  /** What becomes this defence from elsewhere: a share of a base, with the modifiers of both. */
  readonly from: readonly {
    readonly label: string;
    readonly base: readonly string[];
    readonly share: readonly string[];
    readonly names: readonly string[];
  }[];
};

type Parts = Pick<Defence, 'name' | 'label' | 'flat' | 'names' | 'ofSlot'>;

/** Evasion as Iron Reflexes counts it. */
const EVASION_AS_ARMOUR = {
  ...{ name: 'Evasion', label: 'armour from evasion', ofSlot: false },
  flat: ['Evasion', 'ArmourAndEvasion'],
  names: ['Armour', 'Evasion', 'ArmourAndEvasion', 'Defences'],
} as const satisfies Parts;

const DEFENCES = [
  {
    ...{ name: 'Armour', label: 'armour', ofSlot: true, how: 'nearest', from: [] },
    flat: ['Armour', 'ArmourAndEvasion'],
    names: ['Armour', 'ArmourAndEvasion', 'Defences'],
  },
  {
    ...{ name: 'Evasion', label: 'evasion', ofSlot: false, how: 'nearest', from: [] },
    flat: ['Evasion', 'ArmourAndEvasion'],
    names: ['Evasion', 'ArmourAndEvasion', 'Defences'],
  },
  {
    ...{ name: 'EnergyShield', label: 'energy shield', ofSlot: true, how: 'nearest' },
    flat: ['EnergyShield'],
    names: ['EnergyShield', 'Defences'],
    from: [
      {
        ...{ label: 'mana gained as energy shield', base: ['Mana'] },
        share: ['ManaGainAsEnergyShield'],
        names: ['Mana', 'EnergyShield', 'Defences'],
      },
      {
        ...{ label: 'life converted to or gained as energy shield', base: ['Life'] },
        share: ['LifeConvertToEnergyShield', 'LifeGainAsEnergyShield'],
        names: ['Life', 'EnergyShield', 'Defences'],
      },
    ],
  },
  {
    ...{ name: 'Ward', label: 'ward', ofSlot: false, how: 'down', from: [] },
    flat: ['Ward'],
    names: ['Ward', 'Defences'],
  },
] as const satisfies readonly Defence[];

// calcs.defence, "Primary defences": every slot by itself, under the conditions of that slot.
const ofSlot = (
  actor: Actor,
  { name, label, names, ofSlot: hasOwn }: Parts,
  slot: string,
): DraftStep => ({
  ...{ id: `${actor} ${label} ${slot}`, output: null, joined: 'product' },
  label: `${label} of ${slot}`,
  terms: [
    held(`base of ${slot}`, { actor, of: 'armour', path: [slot, name] }, { absent: 0 }),
    ...modOf({ store: actor, under: { set: 'slot', slot } }, label, [
      ...names,
      ...(hasOwn ? [`${slot}ESAndArmour`] : []),
    ]),
  ],
  fixed: [
    rule(ownOf(actor), `no ${label} from ${slot}`, { flag: `GainNo${name}From${slot}`, to: 0 }),
  ],
});

/** Every slot, and the modifiers that stand on no item. */
const partsOf = (actor: Actor, wanted: Parts): readonly DraftStep[] => {
  const own = ownOf(actor);
  const { label, flat, names } = wanted;
  return [
    ...SLOTS.map((slot) => ofSlot(actor, wanted, slot)),
    {
      ...{ id: `${actor} ${label} global`, output: null, joined: 'product' },
      label: `${label} of no slot`,
      terms: [lines(group(own, label, { type: 'BASE', names: flat })), ...modOf(own, label, names)],
    },
  ];
};

// The same part of PoB's code. Armour or energy shield turned into ward and energy shield turned into life are other
// branches that no build of the corpus takes: the number differs there and is listed.
const defence = (actor: Actor, wanted: Defence): TableFormula => {
  const own = ownOf(actor);
  const { name, label, how, from } = wanted;
  const shown = outputOf(actor, name);
  const gained = from.map((each): DraftStep => ({
    ...{ id: `${shown} ${each.label}`, output: null, label: each.label, joined: 'product' },
    terms: [
      lines(
        group(own, `maximum ${each.base.join(' and ').toLowerCase()}`, {
          type: 'BASE',
          names: each.base,
        }),
      ),
      lines(group(own, each.label, { type: 'BASE', names: each.share }), 'share'),
      ...modOf(own, each.label, each.names),
    ],
  }));
  const parts = [...partsOf(actor, wanted), ...gained];
  const reflexed = name === 'Armour' ? partsOf(actor, EVASION_AS_ARMOUR) : [];
  const toSteps = (each: readonly DraftStep[]): readonly Part[] =>
    each.map(({ label: told, id }) => step(told, id));
  return formula(
    [shown],
    [
      {
        ...{ id: shown, output: shown, label: `Total ${label}`, joined: 'sum' },
        terms: toSteps(parts),
        ...(name === 'Armour' || name === 'Evasion'
          ? {
              instead: {
                flag: group(own, 'Iron Reflexes', { type: 'FLAG', names: ['IronReflexes'] }),
                joined: 'sum',
                terms:
                  name === 'Armour'
                    ? toSteps([...parts, ...reflexed])
                    : [constant('all of it is armour', 0)],
              } as const,
            }
          : {}),
        round: { how, digits: 0 },
        least: constant('the least there is', 0),
        ...(name === 'Armour' || name === 'EnergyShield'
          ? { fixed: [override(own, label, name)] }
          : {}),
      },
      ...parts,
      ...reflexed,
    ],
  );
};

// calcs.defence, "move speed".
const movement = (actor: Actor): TableFormula => {
  const own = ownOf(actor);
  const [plain, effective] = [
    outputOf(actor, 'MovementSpeedMod'),
    outputOf(actor, 'EffectiveMovementSpeedMod'),
  ];
  const label = 'movement speed';
  return formula(
    [effective, plain],
    [
      {
        ...{ id: effective, output: effective, label: 'Movement speed with the action speed' },
        joined: 'product',
        terms: [
          step('movement speed', plain),
          output('action speed', outputOf(actor, 'ActionSpeedMod')),
        ],
      },
      {
        ...{ id: plain, output: plain, label: 'Movement speed', joined: 'product' },
        terms: modOf(own, label, ['MovementSpeed']),
        instead: {
          flag: group(own, 'never below the base speed', {
            ...{ type: 'FLAG', names: ['MovementSpeedCannotBeBelowBase'] },
          }),
          joined: 'highest',
          terms: [step('movement speed', `${plain} free`), constant('the base speed', 1)],
        },
        fixed: [override(own, label, 'MovementSpeed')],
      },
      {
        ...{ id: `${plain} free`, output: null, label: 'Movement speed before its floor' },
        ...{ joined: 'product', terms: modOf(own, label, ['MovementSpeed']) },
      },
    ],
  );
};

// calcs.buildDefenceEstimations, "effective hit pool".
const effectivePool = (): TableFormula =>
  formula(
    ['TotalEHP'],
    [
      {
        ...{ id: 'TotalEHP', output: 'TotalEHP', label: 'Effective hit pool', joined: 'product' },
        terms: [
          output('hits survived', 'TotalNumberOfHits'),
          output('damage of one enemy hit', 'totalEnemyDamageIn'),
        ],
      },
    ],
  );

export const defenceFormulas = (): FormulaTable => [
  ...(['character', 'minion'] as const).flatMap((actor) => [
    ...(['Fire', 'Cold', 'Lightning', 'Chaos'] as const).map((type) => resistance(actor, type)),
    ...DEFENCES.map((each) => defence(actor, each)),
    movement(actor),
  ]),
  effectivePool(),
];

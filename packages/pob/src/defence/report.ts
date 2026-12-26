// Where a character is weakest: the binding max hit first, then pools, layers, resistances and ailments (S43 R44 to R50, SC8).
import type { Game } from '@exile-workbench/contracts';
import { DAMAGE_TYPES, kindsApart } from '../answers/counted.ts';
import { poe1Headline } from '../answers/headline-poe1.ts';
import { poe2Headline } from '../answers/headline-poe2.ts';
import { headlineOf } from '../answers/headline.ts';
import { numberOf, numberText, rowText, valueOf } from '../answers/value.ts';
import type { AnswerRow } from '../answers/value.ts';
import type { BuildFacts, Outputs } from '../engine/protocol.ts';
import { NOT_IN_MAX_HIT, poe1Defence } from './layers-poe1.ts';
import type { DefenceTable, Layer, LayerCell } from './layers-poe1.ts';
import { poe2Defence } from './layers-poe2.ts';
import { hitLines, maxHitLines, maxHitsOf } from './max-hits.ts';
import type { Hit, Line, MaxHits } from './max-hits.ts';

type DefenceSection = {
  readonly title: string;
  readonly rows: readonly AnswerRow[];
  /** What the build has none of, by name: PoB computed 0. */
  readonly none: readonly string[];
};

export type Defence = {
  readonly maxHits: MaxHits;
  /** The hit he names, beside the max hit of its type. Empty when he names none. */
  readonly hit: readonly Line[];
  /** What no max hit of this game counts. */
  readonly notInMaxHit: string;
  readonly warnings: readonly string[];
  readonly sections: readonly DefenceSection[];
};

type Source = {
  readonly outputs: Outputs;
  /** The headline's rows by output name, so one figure has the same words in both answers. */
  readonly headline: ReadonlyMap<string, AnswerRow>;
};

const withNotes = (row: AnswerRow, notes: readonly string[]): AnswerRow => ({ ...row, notes });

const capNote = (missing: number, cap: number): string =>
  missing > 0
    ? `${numberText(missing)} points under its cap of ${numberText(cap)}%`
    : `at its cap of ${numberText(cap)}%`;

const bypassNotes = (outputs: Outputs): readonly string[] =>
  DAMAGE_TYPES.flatMap(({ name, word }) => {
    const share = numberOf(outputs, `${name}EnergyShieldBypass`) ?? 0;
    const immune = outputs.get(`${name}MaximumHitTaken`) === Infinity;
    return share > 0 && !immune ? [`${numberText(share)}% of ${word} damage goes past it`] : [];
  });

// Mind over Matter and its kin: one share for every type and, beside it, one per type.
const manaTakesDamage = (outputs: Outputs): boolean =>
  ['shared', ...DAMAGE_TYPES.map(({ name }) => name)].some(
    (type) => numberOf(outputs, `${type}MindOverMatter`) !== 0,
  );

const averageNote =
  'average over hits of the configured enemy, avoidance and mitigation counted, it says nothing of one big hit';

const poolSection = (game: Game, { outputs, headline }: Source): DefenceSection => {
  const ward = (game === 'poe1' ? poe1Headline() : poe2Headline()).ward.label;
  const absent = [
    { name: 'EnergyShield', words: 'energy shield', is: numberOf(outputs, 'EnergyShield') === 0 },
    { name: 'Ward', words: ward.toLowerCase(), is: numberOf(outputs, 'Ward') === 0 },
    { name: 'Mana', words: 'mana that takes damage', is: !manaTakesDamage(outputs) },
  ].filter(({ is }) => is);
  const names = ['PhysicalTotalPool', 'ChaosTotalPool', 'Life', 'EnergyShield', 'Mana', 'Ward'];
  const pools = [...headline.values()].filter(
    (row) => names.includes(row.name) && !absent.some(({ name }) => name === row.name),
  );
  // The headline leaves a ward out when PoB holds no figure for it.
  const noWard = { name: 'Ward', label: ward, value: valueOf(outputs.get('Ward')) } as const;
  const average = headline.get('TotalEHP');
  return {
    title: 'Pools',
    rows: [
      ...pools.map((row) =>
        row.name === 'EnergyShield' ? withNotes(row, [...row.notes, ...bypassNotes(outputs)]) : row,
      ),
      ...(numberOf(outputs, 'Ward') === null ? [{ ...noWard, unit: '', notes: [] } as const] : []),
      ...(average === undefined ? [] : [withNotes(average, [averageNote])]),
    ],
    none: absent.map(({ words }) => words),
  };
};

// PoB's reduction is that of the one hit the config holds, a bigger hit loses a smaller share to armour
// (`vendor/pob1/src/Modules/CalcDefence.lua:2037-2068`, `vendor/pob2/src/Modules/CalcDefence.lua:2516-2569`).
const reductionNotes = (outputs: Outputs): readonly string[] => {
  const hit = numberOf(outputs, 'PhysicalTakenDamage');
  const flat = numberOf(outputs, 'BasePhysicalDamageReductionWhenHit') ?? 0;
  const size = hit === null ? 'its size is not computed here' : `${numberText(hit)} before it`;
  return [
    `only for the physical hit of the config, ${size}`,
    'armour takes a smaller share of a bigger hit, the max hits count it at their own size',
    ...(flat > 0 ? [`${numberText(flat)} points are not from armour`] : []),
  ];
};

const blockNotes = (outputs: Outputs): readonly string[] => {
  const through = numberOf(outputs, 'DamageTakenOnBlock') ?? 0;
  return [
    ...(through > 0 ? [`a blocked hit still deals ${numberText(through)}% of its damage`] : []),
    NOT_IN_MAX_HIT,
  ];
};

// Both games have these, each adds its own.
const LAYERS = [
  {
    name: 'armour',
    cells: [
      { name: 'Armour', label: 'Armour', unit: '' },
      {
        name: 'PhysicalDamageReduction',
        label: "Physical damage reduction against the enemy's hit",
        unit: '%',
        notes: reductionNotes,
      },
    ],
  },
  {
    name: 'attack block',
    cells: [
      {
        name: 'EffectiveBlockChance',
        label: 'Attack block chance',
        unit: '%',
        kinds: [
          { name: 'EffectiveBlockChance', words: 'melee attacks' },
          { name: 'EffectiveProjectileBlockChance', words: 'projectile attacks' },
        ],
        capped: { name: 'BlockChance', cap: 'BlockChanceMax' },
        notes: blockNotes,
      },
    ],
  },
  {
    name: 'spell block',
    cells: [
      {
        name: 'EffectiveSpellBlockChance',
        label: 'Spell block chance',
        unit: '%',
        kinds: [
          { name: 'EffectiveSpellBlockChance', words: 'spells' },
          { name: 'EffectiveSpellProjectileBlockChance', words: 'spell projectiles' },
        ],
        capped: { name: 'SpellBlockChance', cap: 'SpellBlockChanceMax' },
        notes: blockNotes,
      },
    ],
  },
] as const satisfies readonly Layer[];

const cappedNotes = (outputs: Outputs, { name, capped }: LayerCell): readonly string[] => {
  const before = capped === undefined ? null : numberOf(outputs, capped.name);
  const cap = capped === undefined ? null : numberOf(outputs, capped.cap);
  if (before === null || cap === null) {
    return [];
  }
  return [
    ...(before === numberOf(outputs, name)
      ? []
      : [`${numberText(before)}% before luck and what the enemy takes off`]),
    capNote(cap - before, cap),
  ];
};

const layerRow = ({ outputs, headline }: Source, cell: LayerCell): AnswerRow => {
  const { name, label, unit } = cell;
  const kinds = kindsApart(outputs, cell.kinds);
  return {
    name,
    label,
    unit,
    value: valueOf(outputs.get(kinds[0]?.name ?? name)),
    notes: [
      ...kinds.map(({ text }) => text),
      ...cappedNotes(outputs, cell),
      ...(headline.get(name)?.notes ?? []),
      ...(cell.notes?.(outputs) ?? []),
    ],
  };
};

const isZero = ({ value }: AnswerRow): boolean => value.kind === 'computed' && value.value === 0;

const layerSection = (source: Source, table: DefenceTable): DefenceSection => {
  const layers: readonly Layer[] = [...table.layers, ...LAYERS];
  const read = layers.map(({ name, cells }) => {
    const rows = cells.map((cell) => layerRow(source, cell));
    // One kind of hit can have a chance where the first has none.
    const none =
      rows.every(isZero) &&
      cells.every((cell) => kindsApart(source.outputs, cell.kinds).length === 0);
    return { name, rows, none };
  });
  return {
    title: 'Layers',
    rows: read.filter(({ none }) => !none).flatMap(({ rows }) => rows),
    none: read.filter(({ none }) => none).map(({ name }) => name),
  };
};

// PoB holds no output for a cap: it is the resistance and what is missing to it (`vendor/pob2/src/Modules/CalcDefence.lua:962-969`).
const resistanceSection = ({ outputs, headline }: Source): DefenceSection => ({
  title: 'Resistances',
  rows: DAMAGE_TYPES.flatMap(({ name }) => {
    const row = name === 'Physical' ? undefined : headline.get(`${name}Resist`);
    if (row === undefined) {
      return [];
    }
    const value = numberOf(outputs, row.name);
    const missing = numberOf(outputs, `Missing${name}Resist`);
    const unused = name === 'Chaos' && outputs.get('ChaosInoculation') === true;
    return value === null || missing === null || unused
      ? [row]
      : [withNotes(row, [capNote(missing, value + missing), ...row.notes])];
  }),
  none: [],
});

// PoB rounds the chance down, so 100 is never a 99.9 (`vendor/pob2/src/Modules/CalcDefence.lua:1967-1973`).
const ailmentNotes = (outputs: Outputs, name: string): readonly string[] => {
  const chance = numberOf(outputs, name);
  if (chance === null || chance >= 100) {
    return [];
  }
  return name === 'PoisonAvoidChance' && numberOf(outputs, 'ChaosTakenDotMult') === 0
    ? ['not safe', 'but PoB counts none of its chaos damage on him at this config']
    : ['not safe'];
};

const ailmentSection = (outputs: Outputs, { ailments }: DefenceTable): DefenceSection => ({
  title: 'Ailments',
  rows: ailments.map((ailment) => {
    const name = `${ailment.name}AvoidChance`;
    return {
      name,
      label: `Chance to avoid ${ailment.word}`,
      value: valueOf(outputs.get(name)),
      unit: '%',
      notes: ailmentNotes(outputs, name),
    };
  }),
  none: [],
});

export const defenceOf = (
  game: Game,
  outputs: Outputs,
  { facts, hit }: { readonly facts: BuildFacts; readonly hit?: Hit },
): Defence => {
  const table = game === 'poe1' ? poe1Defence() : poe2Defence();
  const { warnings, sections } = headlineOf(game, outputs, facts);
  const source = {
    outputs,
    headline: new Map(sections.flatMap(({ rows }) => rows.map((row) => [row.name, row] as const))),
  };
  return {
    maxHits: maxHitsOf(outputs),
    hit: hit === undefined ? [] : hitLines(outputs, hit),
    notInMaxHit: table.notInMaxHit,
    warnings,
    sections: [
      poolSection(game, source),
      layerSection(source, table),
      resistanceSection(source),
      ailmentSection(outputs, table),
      { title: 'Also', rows: table.also.map((cell) => layerRow(source, cell)), none: [] },
    ],
  };
};

const WITHOUT = 'without the temporary sources';

const splitLabel = (text: string): readonly [label: string, rest: string] => {
  const end = text.indexOf(': ');
  return [text.slice(0, end), text.slice(end + 2)];
};

const otherText = (text: string, other: string): string => {
  const [label] = splitLabel(text);
  const [otherLabel, rest] = splitLabel(other);
  return label === otherLabel ? rest : other;
};

/** R47: what another state changes is printed twice, and what only one of the two has says so. */
const twice = (lines: readonly Line[], without: readonly Line[] | undefined): readonly string[] => {
  if (without === undefined) {
    return lines.map(({ text }) => text);
  }
  const others = new Map(without.map(({ key, text }) => [key, text]));
  const held = new Set(lines.map(({ key }) => key));
  return [
    ...lines.map(({ key, text }) => {
      const other = others.get(key);
      if (other === text) {
        return text;
      }
      // Fewer sizes there are no loss: two types then have one max hit, which another line tells.
      if (other === undefined && (key === 'Next' || key === 'Then')) {
        return text;
      }
      return `${text}; ${WITHOUT}: ${other === undefined ? 'gone' : otherText(text, other)}`;
    }),
    ...without.filter(({ key }) => !held.has(key)).map(({ text }) => `Only ${WITHOUT}: ${text}`),
  ];
};

const warningLines = ({ warnings }: Defence): readonly Line[] =>
  warnings.map((text) => ({ key: text, text }));

const rowLines = (data: Defence, title: string): readonly Line[] =>
  data.sections
    .filter((section) => section.title === title)
    .flatMap(({ rows }) => rows.map((row) => ({ key: row.name, text: rowText(row) })));

const block = (title: string, lines: readonly string[]): readonly string[] => [
  '',
  `${title}:`,
  ...lines.map((line) => `- ${line}`),
];

/** `without` is the same build with its temporary sources off. The basis stands before the text, as before every answer. */
export const defenceText = (data: Defence, without?: Defence): string => {
  const both = (linesOf: (state: Defence) => readonly Line[]): readonly string[] =>
    twice(linesOf(data), without === undefined ? undefined : linesOf(without));
  const warnings = both(warningLines);
  const none = data.sections.flatMap((section) => section.none);
  return [
    ...both(({ maxHits }) => maxHitLines(maxHits)),
    ...both(({ hit }) => hit),
    `A max hit is PoB's biggest single hit survived from full pools, its size before mitigation. Not in it: ${data.notInMaxHit}`,
    ...(warnings.length === 0 ? ['', 'Warnings: PoB gives none'] : block('Warnings', warnings)),
    ...data.sections.flatMap(({ title }) =>
      block(
        title,
        both((state) => rowLines(state, title)),
      ),
    ),
    ...(none.length === 0 ? [] : ['', `None of: ${none.join(', ')}`]),
  ].join('\n');
};

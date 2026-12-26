// What PoB counted when it saved the text of a build against what it counts now (S40 R11b). The saved figures are told by `load` and used for nothing else.
import { damageRows } from '../answers/damage.ts';
import { numberOf, valueOf, valueText } from '../answers/value.ts';
import { elementsOf, parseBuildXml } from '../builds/build-id.ts';
import type { Measured, Outputs } from '../engine/protocol.ts';

/** One main figure that PoB saved otherwise. */
export type SavedDifference = {
  readonly name: string;
  readonly label: string;
  readonly saved: number;
  readonly now: number;
};

// `Build:Save` writes the character's figures and the minion's beside them (`vendor/pob2/src/Modules/Build.lua:1231-1249`).
const PREFIXES: Readonly<Record<string, string>> = {
  PlayerStat: '',
  MinionStat: 'Minion.',
} as const;

// Lua's `tostring`.
const numberIn = (text: string): number => {
  if (text === 'inf') {
    return Infinity;
  }
  return text.trim() === '' ? NaN : Number(text);
};

const savedStats = (xml: string): Outputs => {
  const root = parseBuildXml(xml);
  const build = root.ok ? elementsOf(root.value).find(({ name }) => name === 'Build') : undefined;
  return new Map(
    (build === undefined ? [] : elementsOf(build)).flatMap(({ name, attributes }) => {
      const prefix = PREFIXES[name];
      const stat = attributes.get('stat');
      const value = numberIn(attributes.get('value') ?? '');
      return prefix === undefined || stat === undefined || Number.isNaN(value)
        ? []
        : [[`${prefix}${stat}`, value] as const];
    }),
  );
};

type Figure = { readonly name: string; readonly label: string };

// PoB saves `CombinedDPS` only for a skill it shows per second, `AverageDamage` for the others (`vendor/pob2/src/Modules/BuildDisplayStats.lua`).
const damageFigure = ({ outputs, facts }: Measured, saved: Outputs): Figure | null => {
  const [row] = damageRows(outputs, facts);
  if (row === undefined || row.value.kind === 'not measured') {
    return null;
  }
  return saved.has(row.name)
    ? row
    : {
        name: row.name.replace('CombinedDPS', 'AverageDamage'),
        label: `${row.label.slice(0, row.label.lastIndexOf(', '))}, damage of one use, hits alone`,
      };
};

const POOLS = [
  { name: 'TotalEHP', label: 'Effective hit pool' },
  { name: 'Life', label: 'Life' },
  { name: 'Mana', label: 'Mana' },
  { name: 'EnergyShield', label: 'Energy shield' },
] as const satisfies readonly Figure[];

const HITS = [
  'PhysicalMaximumHitTaken',
  'FireMaximumHitTaken',
  'ColdMaximumHitTaken',
  'LightningMaximumHitTaken',
  'ChaosMaximumHitTaken',
] as const;

// Over the types the text has a figure for, so both ends are of the same hits.
const smallestHit = (saved: Outputs, now: Outputs): readonly SavedDifference[] => {
  const pairs = HITS.map((name) => [numberOf(saved, name), numberOf(now, name)] as const).filter(
    (pair): pair is readonly [number, number] => pair[0] !== null && pair[1] !== null,
  );
  const least = (end: 0 | 1): number => Math.min(...pairs.map((pair) => pair[end]));
  const label = 'Smallest of the biggest hits survived';
  return pairs.length === 0
    ? []
    : [{ name: 'MaximumHitTaken', label, saved: least(0), now: least(1) }];
};

const SHARE = 0.01;

const isOther = ({ saved, now }: SavedDifference): boolean =>
  saved !== now &&
  (!Number.isFinite(saved) ||
    !Number.isFinite(now) ||
    Math.abs(now - saved) > Math.abs(saved) * SHARE);

/** The main figures PoB counted otherwise when it saved `xml`. `measured` is the same text, with no change. */
export const savedDifferences = (xml: string, measured: Measured): readonly SavedDifference[] => {
  // The saved figures are of the skill the text names.
  if (measured.facts.lost.mainSkill !== null) {
    return [];
  }
  const saved = savedStats(xml);
  const damage = damageFigure(measured, saved);
  const figures: readonly Figure[] = [...(damage === null ? [] : [damage]), ...POOLS];
  const pairs = figures.flatMap(({ name, label }) => {
    const [then, now] = [numberOf(saved, name), numberOf(measured.outputs, name)];
    return then === null || now === null ? [] : [{ name, label, saved: then, now }];
  });
  return [...pairs, ...smallestHit(saved, measured.outputs)].filter(isOther);
};

const figureText = (value: number): string => valueText(valueOf(value));

/** The block of `load`, empty when nothing differs. `parent` = the id of the build on its saved sets, when the load went on to a stage. */
export const savedRows = (
  differences: readonly SavedDifference[],
  told: {
    readonly parent: string | null;
    readonly version: string;
    readonly hasLosses: boolean;
  },
): readonly string[] => {
  if (differences.length === 0) {
    return [];
  }
  const { parent, version, hasLosses } = told;
  const where =
    parent === null ? '' : `, on the sets it was saved on (held as ${parent}), not on this stage`;
  const left = hasLosses ? ', or what the load left out counted then' : '';
  return [
    '',
    `Path of Building counted other numbers when it saved this build${where}:`,
    ...differences.map(
      ({ label, saved, now }) => `- ${label}: ${figureText(saved)}, now ${figureText(now)}`,
    ),
    `Why it can be: another version of Path of Building counts a skill otherwise, or the file was changed by hand${left}. The numbers of this answer are those of version ${version}`,
  ];
};

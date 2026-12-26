// The Squire's section of the headline (S40 R16a): his damage and his pool, apart from the character's.
import type { BuildFacts, Outputs } from '../engine/protocol.ts';
import type { SquireFacts } from '../engine/squire-facts.ts';
import { isMainSquire, squireDamageRows } from './damage.ts';
import { HIS_OUTPUT, NO_GEAR } from './squire.ts';
import { numberOf, valueOf } from './value.ts';
import type { AnswerRow } from './value.ts';

const POOL = [
  { name: 'Life', label: 'life', unit: '' },
  { name: 'EnergyShield', label: 'energy shield', unit: '', isLeftOutAtZero: true },
  { name: 'Ward', label: 'runic ward', unit: '', isLeftOutAtZero: true },
  { name: 'Toughness', label: 'toughness', unit: '%' },
  { name: 'TotalEHP', label: 'effective hit pool', unit: '' },
] as const;

/** Without gear one row says why there is no number. */
const poolRows = (outputs: Outputs, { itemSet }: SquireFacts): readonly AnswerRow[] =>
  itemSet === null
    ? [
        {
          name: `${HIS_OUTPUT}TotalEHP`,
          label: "Squire's effective hit pool",
          value: { kind: 'not measured', reason: NO_GEAR },
          ...{ unit: '', notes: [] },
        },
      ]
    : POOL.filter(
        (cell) => !('isLeftOutAtZero' in cell) || numberOf(outputs, HIS_OUTPUT + cell.name) !== 0,
      ).map(({ name, label, unit }) => ({
        name: `${HIS_OUTPUT}${name}`,
        label: `Squire's ${label}`,
        value: valueOf(outputs.get(`${HIS_OUTPUT}${name}`)),
        ...{ unit, notes: [] },
      }));

/** None in a build without him. A Squire who is the main skill has his damage under `Damage`. */
export const squireSections = (
  outputs: Outputs,
  facts: BuildFacts,
): readonly {
  readonly title: string;
  readonly rows: readonly AnswerRow[];
  readonly atZero: readonly string[];
}[] => {
  const { squire } = facts;
  if (squire === undefined) {
    return [];
  }
  const damage = isMainSquire(facts) ? [] : squireDamageRows(outputs, squire);
  const rows = [...damage, ...poolRows(outputs, squire)];
  return [{ title: "The Squire, apart from the character's own numbers", rows, atZero: [] }];
};

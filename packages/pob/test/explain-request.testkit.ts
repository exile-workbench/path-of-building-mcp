// Test kit of explain-request.e2e.test.ts: what is asked of PoB, and PoB's own sums and products made again from the lines it answered.
// Test code only: nothing in the package imports it.
import { once } from 'node:events';
import { text } from 'node:stream/consumers';
import { spawnTracked } from '@exile-workbench/config/testing';
import type {
  ConditionSet,
  Explained,
  GroupAsk,
  ModifierStore,
  ModifierType,
  ReadAsk,
  ReadGroup,
  ReadLine,
  ReadSource,
  ReadValues,
} from '../src/engine/explain-request.ts';
import type { Change, EngineAnswer, Measurement, Outputs } from '../src/engine/protocol.ts';
import { outputDifferences, xmlOf, type Ask } from './corpus.testkit.ts';
const TYPES = ['BASE', 'INC', 'MORE', 'OVERRIDE', 'FLAG'] as const satisfies ModifierType[];

// The names of the formulas of S44, as PoB asks for them together.
const DEFENCE = [
  ['Life'],
  ['Mana'],
  ['Str'],
  ['MovementSpeed'],
  ['ChaosResist'],
  ['EnergyShield', 'Defences'],
  ['Armour', 'ArmourAndEvasion', 'Defences'],
  ['FireResist', 'ElementalResist'],
  ['FireResistMax', 'ElementalResistMax'],
] as const;
const HITS = [
  ['CritChance'],
  ['CritMultiplier'],
  ['Speed'],
  ['FireMin'],
  ['AreaOfEffect'],
  ['FireDamageConvertToChaos'],
  ['Damage', 'PhysicalDamage'],
  ['Damage', 'ColdDamage', 'ElementalDamage'],
  ['Damage', 'FireDamage', 'ElementalDamage'],
] as const;
const TAKEN = [
  ['DamageTaken', 'FireDamageTaken', 'ElementalDamageTaken'],
  ['FireResist', 'ElementalResist'],
] as const;

const idOf = ({ store, under, type, names }: Omit<GroupAsk, 'id'>): string =>
  [store, ...Object.values(under), type, ...names].join(' ');

const asksOf = (
  store: ModifierStore,
  under: ConditionSet,
  namesOf: readonly (readonly string[])[],
): readonly GroupAsk[] =>
  namesOf.flatMap((names) =>
    TYPES.map((type) => {
      const ask = { store, under, type, names };
      return { id: idOf(ask), ...ask };
    }),
  );

/** The groups asked of every build. */
export const commonGroups = (): readonly GroupAsk[] => [
  ...asksOf('character', { set: 'none' }, DEFENCE),
  ...asksOf('character', { set: 'slot', slot: 'Body Armour' }, DEFENCE),
  ...asksOf('skill', { set: 'skill', hit: 'any' }, HITS),
  ...asksOf('skill', { set: 'skill', hit: 'critical' }, HITS),
  ...asksOf('enemy', { set: 'skill', hit: 'not-critical' }, TAKEN),
];
/** And those of a skill that hits with the main hand. */
export const handGroups = (): readonly GroupAsk[] => [
  ...commonGroups(),
  ...asksOf('skill', { set: 'main-hand', hit: 'not-critical' }, HITS),
];
/** And those of a minion's. */
export const minionGroups = (): readonly GroupAsk[] => [
  ...commonGroups(),
  ...asksOf('minion', { set: 'none' }, DEFENCE),
  ...asksOf('minion-skill', { set: 'skill', hit: 'any' }, HITS),
  ...asksOf('minion-enemy', { set: 'skill', hit: 'not-critical' }, TAKEN),
];
/** What is asked of a corpus build. */
export type Question = {
  readonly build: string;
  readonly read: Partial<ReadAsk>;
  readonly changes?: readonly Change[];
};
export type Told = Explained<Measurement>;

/** The answer of an `explain`, or an error that holds why there is none. */
export const explained = async (
  ask: Ask,
  { build, read, changes = [] }: Question,
): Promise<Told> => {
  const whole = { groups: [], values: [], breakdowns: [], ...read };
  const answer: EngineAnswer<'explain'> = await ask({
    ...{ op: 'explain', xml: xmlOf(build), changes, read: whole },
  });
  if (!answer.ok) {
    throw new Error(`${answer.code}: ${answer.message}`);
  }
  return answer.value;
};

/** The build as it is. */
export const baseOf = (told: Told): Measurement & { readonly read: ReadValues } => {
  if ('refused' in told) {
    throw new Error(told.refused.message);
  }
  return told.base;
};

/** The build after its changes. */
export const afterOf = (told: Told): Measurement & { readonly read: ReadValues } => {
  if ('refused' in told || told.after === null) {
    throw new Error('the answer has no second end');
  }
  return told.after;
};

const sum = (values: readonly number[]): number => values.reduce((all, value) => all + value, 0);
const productOf = (values: readonly number[]): number =>
  values.reduce((all, value) => all * value, 1);

// `MoreInternal` of PoB's ModDB.lua: the product of one list is rounded name by name.
const moreOfList = (lines: readonly ReadLine[], names: readonly string[]): number => {
  let product = 1;
  let digits: number | null = null;
  for (const name of names) {
    const own = lines.filter(({ modifier }) => modifier === name);
    const ofName = productOf(own.map(({ value }) => 1 + Number(value) / 100));
    for (const line of own) {
      digits = line.digits === null ? digits : Math.max(digits ?? 0, line.digits);
    }
    const power = 10 ** (digits ?? 2);
    product =
      digits === null
        ? product * (Math.floor(ofName * power + 0.5) / power)
        : Math.floor(product * ofName * power) / power;
  }
  return product;
};

/** What the lines of a group make by PoB's rule for its type, a flag as 1 or 0. */
const madeOf = (
  type: ModifierType,
  lines: readonly ReadLine[],
  names: readonly string[],
): number | null => {
  switch (type) {
    case 'BASE':
    case 'INC':
      return sum(lines.map(({ value }) => Number(value)));
    case 'MORE': {
      const depths = [...new Set(lines.map(({ depth }) => depth))];
      const listAt = (depth: number) => lines.filter((line) => line.depth === depth);
      return productOf(depths.map((depth) => moreOfList(listAt(depth), names)));
    }
    case 'OVERRIDE':
      return lines[0] === undefined ? null : Number(lines[0].value);
    case 'FLAG':
      return Math.min(lines.length, 1);
  }
};

/** A group PoB did not answer, or whose lines do not make its total, in one line. */
export const wrongIn = (group: ReadGroup, names: readonly string[]): readonly string[] => {
  if (group.failed !== null) {
    return [`${group.id}: ${group.failed}`];
  }
  const asNumber = (value: number | boolean | null): Outputs =>
    new Map(value === null ? [] : [[group.id, Number(value)]]);
  return outputDifferences(asNumber(group.total), asNumber(madeOf(group.type, group.lines, names)));
};

/** How many of the asked groups have a line, and every wrong one. */
export const checked = (
  { groups }: ReadValues,
  asks: readonly GroupAsk[],
): { readonly withLines: number; readonly wrong: readonly string[] } => ({
  withLines: groups.filter((group) => group.failed === null && group.lines.length > 0).length,
  wrong: asks.flatMap((ask, at) => {
    const group = groups[at];
    return group?.id === ask.id ? wrongIn(group, ask.names) : [`${ask.id}: not answered`];
  }),
});

/** The group with this id, or an error that holds PoB's. */
export const groupIn = (
  { groups }: Pick<ReadValues, 'groups'>,
  id: string,
): Extract<ReadGroup, { readonly failed: null }> => {
  const group = groups.find((each) => each.id === id);
  if (group === undefined || group.failed !== null) {
    throw new Error(`${id}: ${group?.failed ?? 'not answered'}`);
  }
  return group;
};

/** Of every line, those that give nothing included. */
export const sourcesIn = ({ groups }: ReadValues): readonly ReadSource[] =>
  groups.flatMap((group) =>
    group.failed === null ? [...group.lines, ...group.off].map(({ source }) => source) : [],
  );

// An absolute path, so PATH cannot pick another one. Windows names the process of each socket in the last column.
const NETSTAT = String.raw`C:\Windows\System32\netstat.exe`;

/** The sockets a process holds, one line of netstat each. */
export const socketsOf = async (pid: number): Promise<readonly string[]> => {
  const child = spawnTracked(NETSTAT, ['-ano'], { stdio: ['ignore', 'pipe', 'ignore'] });
  const { stdout } = child;
  if (stdout === null) {
    throw new Error('netstat has no output');
  }
  const [table] = await Promise.all([text(stdout), once(child, 'exit')]);
  const lines = table.split('\n').map((line) => line.trim());
  if (!lines.some((line) => line.startsWith('TCP'))) {
    throw new Error('netstat names no socket at all');
  }
  return lines.filter((line) => line.endsWith(` ${String(pid)}`));
};

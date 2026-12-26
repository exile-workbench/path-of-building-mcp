// Test kit of the passive kinds: what paths.e2e.test.ts asks of a real PoB, one engine a game for all of it. Vitest ends a child with its test, so the answers outlive the engine.
// Test code only: nothing in the package imports it.
import { mkdtempDisposableSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { corpusBuilds, type Case } from '../../../tools/pob-corpus/src/builds.ts';
import type {
  Change,
  EngineAnswer,
  Listed,
  ListRow,
  NamedList,
  OpenChange,
  Passive,
} from '../src/engine/protocol.ts';
import type { Attribute } from '../src/engine/taken-passive.ts';
import type { ChangeRefusal, NamedPassive } from '../src/engine/try-notes.ts';
import {
  expectedOutputs,
  outputDifferences,
  withEngine,
  withItem,
  xmlOf,
  type Ask,
  type Vendor,
} from './corpus.testkit.ts';
import { refusalOf, toldOf } from './try.testkit.ts';

const FLAMEBLAST = 'p2-flameblast';
const TWO_SETS = 'p2-made-two-sets';
const VORTEX = 'p1-vortex';

type Added = Extract<OpenChange, { readonly kind: 'passive'; readonly act: 'add' }>;
type Told = ReturnType<typeof toldOf>;
type Row = { readonly row: ListRow; readonly told: Told | null };
type Rows = Extract<Listed, { readonly rows: unknown }>;

export const add = (passive: number, open: Partial<Added> = {}): Added => ({
  kind: 'passive',
  act: 'add',
  passive,
  weaponSet: 0,
  ...open,
});
export const remove = (passive: number): OpenChange => ({
  kind: 'passive',
  act: 'remove',
  passive,
});

const listedOf = (answer: EngineAnswer<'list'>): Rows => {
  if (!answer.ok) {
    throw new Error(`${answer.code}: ${answer.message}`);
  }
  if ('refused' in answer.value) {
    throw new Error(answer.value.refused.message);
  }
  return answer.value;
};

/** Each candidate made whole by the engine, then tried as `rank` and `try` do it. All of one build are asked in one list. */
export const rowsFor = async (
  ask: Ask,
  xml: string,
  asked: Readonly<Record<string, readonly OpenChange[]>>,
): Promise<readonly Row[]> => {
  const candidates = Object.entries(asked).map(([name, changes]) => ({ name, changes }));
  const { rows } = listedOf(await ask({ op: 'list', xml, ask: { candidates } }));
  const found: Row[] = [];
  for (const row of rows) {
    const told =
      'refused' in row ? null : toldOf(await ask({ op: 'try', xml, changes: row.changes }));
    found.push({ row, told });
  }
  return found;
};
/** Finds a row by its name. */
const finder =
  (rows: readonly Row[]) =>
  (name: string): Row => {
    const found = rows.find(({ row }) => row.name === name);
    if (found === undefined) {
      throw new Error(`no row ${name}`);
    }
    return found;
  };
const rowsOf = async (ask: Ask, id: string, list: NamedList): Promise<Rows> =>
  listedOf(await ask({ op: 'list', xml: xmlOf(id), ask: list }));

export const measured = ({ row, told }: Row): Told & { readonly marks: readonly string[] } => {
  if (told === null || 'refused' in row) {
    throw new Error(`refused: ${JSON.stringify(row)}`);
  }
  return { ...told, marks: row.marks };
};
export const refused = ({ row }: Row): ChangeRefusal => {
  if (!('refused' in row)) {
    throw new Error('the change was taken');
  }
  return row.refused;
};
export const pathOf = (row: Row): readonly number[] =>
  measured(row).notes.path?.passives.map(({ id }) => id) ?? [];
export const heldIn = (told: Told, id: number): Passive | undefined =>
  told.after.facts.passives.allocated.find((passive) => passive.id === id);
/** The passives of the base that are gone, told by the facts and not by the change itself. */
export const goneOf = ({ base, after }: Told): readonly NamedPassive[] => {
  const left = new Set(after.facts.passives.allocated.map(({ id }) => id));
  return base.facts.passives.allocated
    .filter(({ id }) => !left.has(id))
    .map(({ id, name }) => ({ id, name }));
};

const SHORT = {
  Strength: 'str',
  Dexterity: 'dex',
  Intelligence: 'int',
} as const satisfies Readonly<Record<string, Attribute>>;

/** A corpus case as a caller asks it: the target alone, the path is the engine's. Null for a kind that is not of the tree. */
const openOf = (wanted: Case): OpenChange | null => {
  switch (wanted.kind) {
    case 'add-passive':
      return add(
        wanted.path.at(-1) ?? 0,
        wanted.attribute === undefined ? {} : { attribute: SHORT[wanted.attribute] },
      );
    case 'mastery':
      return add(wanted.node, { pick: { effect: wanted.effect } });
    case 'tattoo':
      return add(wanted.node, { pick: { tattoo: wanted.tattoo } });
    case 'remove-passive':
      return remove(wanted.node);
    case 'empty-slot':
    case 'equip-text':
    case 'custom-mods':
    case 'refused':
    case 'anoint':
    case 'rune':
    case 'gem':
    case 'config':
    case 'main-skill':
    case 'flask':
    case 'stage':
    case 'sets':
      return null;
  }
};

type Compared = {
  readonly cases: number;
  readonly wrong: readonly string[];
  readonly removals: readonly Row[];
};

const compareBuild = async (ask: Ask, id: string, cases: readonly Case[]): Promise<Compared> => {
  const open = cases.flatMap((wanted) => {
    const change = openOf(wanted);
    return change === null ? [] : [{ wanted, change }];
  });
  if (open.length === 0) {
    return { cases: 0, wrong: [], removals: [] };
  }
  const asked = Object.fromEntries(open.map(({ wanted, change }) => [wanted.id, [change]]));
  const rows = await rowsFor(ask, xmlOf(id), asked);
  const wrong = rows.flatMap((row) => {
    const { base, after } = measured(row);
    return [
      ...outputDifferences(expectedOutputs(id), base.outputs).map((line) => `base ${line}`),
      ...outputDifferences(expectedOutputs(id, row.row.name), after.outputs),
    ].map((line) => `${id}, ${row.row.name}: ${line}`);
  });
  const removed = new Set(
    open.filter(({ wanted }) => wanted.kind === 'remove-passive').map(({ wanted }) => wanted.id),
  );
  return { cases: rows.length, wrong, removals: rows.filter(({ row }) => removed.has(row.name)) };
};

const compareCorpus = async (ask: Ask, vendor: Vendor): Promise<Compared> => {
  const found: Compared[] = [];
  for (const { id, cases } of corpusBuilds().filter((build) => build.vendor === vendor)) {
    found.push(await compareBuild(ask, id, cases));
  }
  return {
    cases: found.reduce((sum, { cases }) => sum + cases, 0),
    wrong: found.flatMap(({ wrong }) => wrong),
    removals: found.flatMap(({ removals }) => removals),
  };
};

const near = (types: 'notables and keystones' | 'all', weaponSet: 0 | 2 = 0): NamedList => ({
  list: 'passives',
  within: 5,
  types,
  weaponSet,
});
const ANOINTS = { list: 'anoints', slot: 'Amulet', line: 1 } as const;

// The kind `anoint` is of kinds-items.lua. Without that file a list may still name its rows.
const ANOINT_KIND = `local kinds = require("ew.changes").kinds
kinds.anoint = kinds.anoint or { apply = function() return { } end, readBack = function() end }`;

const withAnoints = async <T>(vendor: Vendor, use: (ask: Ask) => Promise<T>): Promise<T> => {
  using dir = mkdtempDisposableSync(join(tmpdir(), 'ew-paths-'));
  const file = join(dir.path, 'anoint-kind.lua');
  writeFileSync(file, ANOINT_KIND);
  return await withEngine(vendor, use, [file]);
};

type Answers = {
  readonly corpus: Compared;
  readonly rowOf: (name: string) => Row;
  readonly near: readonly Rows['rows'][];
  readonly anoints: Rows;
};
type Poe2Answers = Answers & {
  readonly tooMany: EngineAnswer<'list'>;
  readonly nearInSet: Rows['rows'];
  readonly anointsOfNewTree: Rows;
};
type Poe1Answers = Answers & { readonly effectTwiceWhole: ChangeRefusal };

const inPoe2 = async (ask: Ask): Promise<Poe2Answers> => {
  const flameblast = await rowsFor(ask, xmlOf(FLAMEBLAST), {
    // Two passives are one point nearer, 28774 and 52106.
    tie: [add(10_295)],
    asked: [add(10_295, { attribute: 'str' })],
    held: [add(57_513)],
    removed: [remove(63_021)],
    notHeld: [remove(10_295)],
    unknown: [add(999_999)],
  });
  const twoSets = await rowsFor(ask, xmlOf(TWO_SETS), {
    locked: [add(53_910)],
    throughSet: [add(27_176)],
    setTwo: [add(17_548, { weaponSet: 2 })],
    ofOtherSet: [add(34_168, { weaponSet: 2 })],
    socketInSet: [add(61_834, { weaponSet: 2 })],
    noChoice: [add(42_416)],
    choice: [add(42_416, { pick: { choice: 'point blank' } })],
    otherAscendancy: [add(42_151)],
    namesake: [add(1155)],
    otherNamesake: [add(48_006)],
  });
  return {
    corpus: await compareCorpus(ask, 'pob2'),
    rowOf: finder([...flameblast, ...twoSets]),
    near: [
      (await rowsOf(ask, FLAMEBLAST, near('notables and keystones'))).rows,
      (await rowsOf(ask, TWO_SETS, near('notables and keystones'))).rows,
      (await rowsOf(ask, TWO_SETS, near('all'))).rows,
    ],
    tooMany: await ask({ op: 'list', xml: xmlOf(FLAMEBLAST), ask: near('all') }),
    nearInSet: (await rowsOf(ask, TWO_SETS, near('notables and keystones', 2))).rows,
    anoints: await rowsOf(ask, FLAMEBLAST, ANOINTS),
    anointsOfNewTree: await rowsOf(ask, TWO_SETS, ANOINTS),
  };
};

// An item line that names a keystone gives it with no point.
const GRANTS_KEYSTONE = 'Rarity: RARE\nCorpus Cord\nLeather Belt\nImplicits: 0\nResolute Technique';
export const RESOLUTE_TECHNIQUE = 31_961;

const inPoe1 = async (ask: Ask): Promise<Poe1Answers> => {
  const vortex = xmlOf(VORTEX);
  const spectre = xmlOf('p1-spectre');
  const granted = withItem(vortex, { slot: 'Belt', text: GRANTS_KEYSTONE });
  const twice: readonly Change[] = [
    { kind: 'passive', act: 'add', path: [{ id: 54_849, as: { effect: 41_544 } }], weaponSet: 0 },
  ];
  const rows = [
    ...(await rowsFor(ask, vortex, {
      grantedNotable: [add(10_115)],
      inSet: [add(19_144, { weaponSet: 1 })],
      takenAndGiven: [add(19_144), remove(46_578)],
    })),
    ...(await rowsFor(ask, granted, {
      grantedKeystone: [add(RESOLUTE_TECHNIQUE)],
      removeGranted: [remove(RESOLUTE_TECHNIQUE)],
    })),
    ...(await rowsFor(ask, xmlOf('p1-perforate'), {
      cluster: [add(65_766)],
      clusterSocket: [remove(10_532)],
    })),
    ...(await rowsFor(ask, spectre, {
      noEffect: [add(12_125)],
      effectTwice: [add(54_849, { pick: { effect: 41_544 } })],
      noTattoo: [add(15_405, { pick: { tattoo: 'Tattoo of Nobody' } })],
      noPath: [add(38_706)],
    })),
    ...(await rowsFor(ask, xmlOf('p1-cospri-coc'), { leapt: [add(49_779)] })),
    // A Marauder of level 1 with 6 passives taken.
    ...(await rowsFor(ask, xmlOf('p1-dual-savior'), { levelOne: [add(RESOLUTE_TECHNIQUE)] })),
  ];
  return {
    corpus: await compareCorpus(ask, 'pob1'),
    rowOf: finder(rows),
    effectTwiceWhole: refusalOf(await ask({ op: 'try', xml: spectre, changes: twice })),
    near: [
      (await rowsOf(ask, VORTEX, near('notables and keystones'))).rows,
      (await rowsOf(ask, VORTEX, near('all'))).rows,
    ],
    anoints: await rowsOf(ask, VORTEX, ANOINTS),
  };
};

/** Everything the tests ask of PoE2, on one engine that ended. */
export const askPoe2 = async (): Promise<Poe2Answers> => await withAnoints('pob2', inPoe2);
/** The same of PoE1. */
export const askPoe1 = async (): Promise<Poe1Answers> => await withAnoints('pob1', inPoe1);
/** The row `tie` from a process of its own. */
export const askTie = async (): Promise<Row> =>
  await withEngine('pob2', async (ask) =>
    finder(await rowsFor(ask, xmlOf(FLAMEBLAST), { tie: [add(10_295)] }))('tie'),
  );

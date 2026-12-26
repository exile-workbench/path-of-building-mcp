// Test kit of the item kinds on a real engine: the changes in short, the corpus cases of items, and tries asked by name.
// Test code only: nothing in the package imports it.
import { corpusBuilds, type Case } from '../../../tools/pob-corpus/src/builds.ts';
import type {
  CarryPart,
  Change,
  EngineAnswer,
  EquippedItem,
  ListRow,
  NamedList,
} from '../src/engine/protocol.ts';
import type { TryNotes } from '../src/engine/try-notes.ts';
import {
  expectedOutputs,
  measuredOf,
  outputDifferences,
  xmlOf,
  type Ask,
  type Vendor,
} from './corpus.testkit.ts';
import { refusalOf, toldOf } from './try.testkit.ts';

export const put = (slot: string, text: string, ...carry: readonly CarryPart[]): Change => ({
  ...{ kind: 'item', slot, text, carry },
});
export const empty = (slot: string): Change => ({ kind: 'empty', slot });
export const anoint = (notable: number | 'none', line = 1, slot = 'Amulet'): Change => ({
  ...{ kind: 'anoint', slot, line, notable },
});
export const rune = (slot: string, socket: number, name: string): Change => ({
  ...{ kind: 'rune', slot, socket, rune: name },
});
export const rare = (base: string, ...lines: readonly string[]): string =>
  ['Rarity: RARE', 'Trial Piece', base, ...lines].join('\n');
export const plain = (base: string, ...lines: readonly string[]): string =>
  rare(base, 'Implicits: 0', ...lines);

/** The item changes of a corpus case, empty for another kind. */
const itemChanges = (wanted: Case): readonly Change[] => {
  if (wanted.kind === 'empty-slot') {
    return [empty(wanted.slot)];
  }
  if (wanted.kind === 'equip-text') {
    return [put(wanted.slot, wanted.text)];
  }
  if (wanted.kind === 'rune') {
    return [rune(wanted.slot, wanted.socket, wanted.rune)];
  }
  if (wanted.kind === 'anoint') {
    const worn = wanted.wear === undefined ? [] : [put(wanted.slot, wanted.wear)];
    return [...worn, anoint(wanted.notable, 1, wanted.slot)];
  }
  return [];
};

/** Every item case of a game as a `try`: how many of each kind, and each difference from its expected file. */
export const compareItemCases = async (ask: Ask, vendor: Vendor): Promise<unknown> => {
  const cases: Record<string, number> = {};
  const wrong: string[] = [];
  const asked = corpusBuilds()
    .filter((build) => build.vendor === vendor)
    .flatMap(({ id, cases: all }) => all.map((wanted) => ({ id, wanted })));
  for (const { id, wanted } of asked) {
    const changes = itemChanges(wanted);
    if (changes.length > 0) {
      const { base, after } = toldOf(await ask({ op: 'try', xml: xmlOf(id), changes }));
      const found = [
        ...outputDifferences(expectedOutputs(id), base.outputs),
        ...outputDifferences(expectedOutputs(id, wanted.id), after.outputs),
      ];
      wrong.push(...found.map((line) => `${id}, ${wanted.id}: ${line}`));
      cases[wanted.kind] = (cases[wanted.kind] ?? 0) + 1;
    }
  }
  return { cases, wrong };
};

/** Each worn item put in its slot again by its own text: the slots, every output that moved and every part that is named. */
export const compareWorn = async (ask: Ask, id: string): Promise<unknown> => {
  const xml = xmlOf(id);
  const { items } = measuredOf(await ask({ op: 'measure', xml, changes: [] })).facts;
  const moved: string[] = [];
  for (const { slot, text } of items) {
    const tried = toldOf(await ask({ op: 'try', xml, changes: [put(slot, text)] }));
    const { leftBehind, carried, assumed, removed } = tried.notes;
    const said = [...leftBehind, ...carried, ...assumed, ...removed];
    const found = outputDifferences(tried.base.outputs, tried.after.outputs);
    moved.push(...[...found, ...said.map((each) => JSON.stringify(each))].map((l) => slot + l));
  }
  return { slots: items.length, moved };
};

/** A build after `changes` as it is stored, loaded again by the same engine: the outputs that differ. */
export const storedApart = async (
  ask: Ask,
  build: string,
  changes: readonly Change[],
): Promise<readonly string[]> => {
  const made = measuredOf(await ask({ op: 'measure', xml: xmlOf(build), changes }));
  const again = measuredOf(await ask({ op: 'measure', xml: made.xml, changes: [] }));
  return outputDifferences(made.outputs, again.outputs);
};

type Listed = {
  readonly rows: readonly ListRow[];
  readonly note: string | null;
  readonly names: readonly string[];
};

export const listed = async (ask: Ask, build: string, list: NamedList): Promise<Listed> => {
  const answer = await ask({ op: 'list', xml: xmlOf(build), ask: list });
  if (!answer.ok || 'refused' in answer.value) {
    throw new Error(JSON.stringify(answer));
  }
  const { rows, note } = answer.value;
  return { rows, note, names: rows.map(({ name }) => name) };
};

export type Tries = Readonly<Record<string, readonly Change[]>>;
export type Refused = Readonly<
  Record<string, readonly [refusal: string, ...changes: readonly Change[]]>
>;
type Told = ReturnType<typeof toldOf>;

export const askAll = async (
  ask: Ask,
  build: string,
  tries: Tries,
): Promise<(name: string) => Told> => {
  const answers = new Map<string, EngineAnswer<'try'>>();
  for (const [name, changes] of Object.entries(tries)) {
    answers.set(name, await ask({ op: 'try', xml: xmlOf(build), changes }));
  }
  return (name: string): Told => {
    const answer = answers.get(name);
    if (answer === undefined) {
      throw new Error(`nothing was asked under the name ${name}`);
    }
    return toldOf(answer);
  };
};

const whyRefused = (answer: EngineAnswer<'try'>): string => {
  if (answer.ok && !('refused' in answer.value)) {
    return 'the change was taken';
  }
  const { code, message } = refusalOf(answer);
  return `${code}: ${message}`;
};

/** The refusals of a table that differ from what it expects. */
export const wrongRefusals = async (
  ask: Ask,
  build: string,
  refused: Refused,
): Promise<readonly string[]> => {
  const wrong: string[] = [];
  for (const [name, [wanted, ...changes]] of Object.entries(refused)) {
    const got = whyRefused(await ask({ op: 'try', xml: xmlOf(build), changes }));
    wrong.push(...(got === wanted ? [] : [`${name}: expected ${wanted}, got ${got}`]));
  }
  return wrong;
};

export const worn = ({ after }: Told, slot: string): EquippedItem | undefined =>
  after.facts.items.find((item) => item.slot === slot);
export const linesOf = (item: EquippedItem | undefined, section: string): readonly string[] =>
  item?.lines.filter((line) => line.section === section).map(({ text }) => text) ?? [];
export const apart = (one: Told, other: Told): readonly string[] =>
  outputDifferences(one.after.outputs, other.after.outputs);
export const movedBy = ({ base, after }: Told): readonly string[] =>
  outputDifferences(base.outputs, after.outputs);
type Parts = { readonly left: readonly string[]; readonly carried: readonly string[] };
export const partsIn = ({ leftBehind, carried }: TryNotes): Parts => ({
  left: leftBehind.map(({ kind, text }) => `${kind}: ${text}`),
  carried: carried.map(({ kind, text }) => `${kind}: ${text}`),
});

export const NO_BASE =
  'does-not-fit: the text names no base item Path of Building knows in this game';
export const noSlot = (slot: string): string =>
  `does-not-fit: the character has no slot ${slot} now: the passive or the item that gives it is missing`;
export const offHand = (held: string, main: string): string =>
  `does-not-fit: ${held} in Weapon 2 does not go with ${main} in Weapon 1: empty Weapon 2 before it in the same list`;

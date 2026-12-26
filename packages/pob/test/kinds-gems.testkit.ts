// Test kit of kinds-gems.e2e.test.ts: the questions about gems of one game, answered on one engine before its tests read them.
// Test code only: nothing in the package imports it.
import { beforeAll } from 'vitest';
import type {
  Change,
  EngineAnswer,
  Listed,
  NamedList,
  Names,
  OpenChange,
  Outputs,
} from '../src/engine/protocol.ts';
import type { ChangeRefusal } from '../src/engine/try-notes.ts';
import {
  expectedOutputs,
  outputDifferences,
  whatIfCases,
  withEngine,
  xmlOf,
  type Ask,
  type Vendor,
} from './corpus.testkit.ts';
import { toldOf } from './try.testkit.ts';

type Question = { readonly build: string; readonly changes: readonly OpenChange[] };
type Told = ReturnType<typeof toldOf> & { readonly changes: readonly Change[] };
type Seen = Told | { readonly refused: ChangeRefusal };
type Lists = Readonly<Record<string, { readonly build: string; readonly ask: NamedList }>>;
type Answers = { readonly seen: Map<string, Seen>; readonly lists: Map<string, Listed> };
type IdOf = (name: string) => string;

const listedOf = (answer: EngineAnswer<'list'>): Listed => {
  if (!answer.ok) {
    throw new Error(`${answer.code}: ${answer.message}`);
  }
  return answer.value;
};

const gemsOf = async (ask: Ask, vendor: Vendor): Promise<Names['gems']> => {
  const treeVersion = vendor === 'pob1' ? '3_25' : '1_0';
  const answer = await ask({ op: 'names', treeVersion });
  if (!answer.ok) {
    throw new Error(`${answer.code}: ${answer.message}`);
  }
  return answer.value.gems;
};

/** The questions name a gem, or give the end of its id where two share the name. */
const idsOf =
  (gems: Names['gems']): IdOf =>
  (name) => {
    const [found, ...others] = gems.filter(
      (gem) => gem.name === name || gem.id.endsWith(`/${name}`),
    );
    if (found === undefined || others.length > 0) {
      throw new Error(`not one gem is named ${name}`);
    }
    return found.id;
  };

const withIds = (change: OpenChange, idOf: IdOf): OpenChange => {
  if (change.kind !== 'gem') {
    return change;
  }
  return change.act === 'replace'
    ? { ...change, gem: idOf(change.gem), with: idOf(change.with) }
    : { ...change, gem: idOf(change.gem) };
};

// As a command asks: the list makes the changes whole, then they are tried.
const see = async (ask: Ask, { build, changes }: Question, idOf: IdOf): Promise<Seen> => {
  const xml = xmlOf(build);
  const open = changes.map((change) => withIds(change, idOf));
  const candidates = [{ name: 'asked', changes: open }];
  const listed = listedOf(await ask({ op: 'list', xml, ask: { candidates } }));
  const row = 'refused' in listed ? listed : listed.rows[0];
  if (row === undefined) {
    throw new Error('the list answers no row');
  }
  return 'refused' in row
    ? { refused: row.refused }
    : { ...toldOf(await ask({ op: 'try', xml, changes: row.changes })), changes: row.changes };
};

/** Answers every question and list of a game on one engine within `ms`, before the first test reads one. */
export const answersOf = (
  { vendor, ms }: { readonly vendor: Vendor; readonly ms: number },
  questions: Readonly<Record<string, Question>>,
  lists: Lists,
): Answers => {
  const answers: Answers = { seen: new Map(), lists: new Map() };
  beforeAll(async () => {
    await withEngine(vendor, async (ask) => {
      const idOf = idsOf(await gemsOf(ask, vendor));
      for (const [name, question] of Object.entries(questions)) {
        answers.seen.set(name, await see(ask, question, idOf));
      }
      for (const [name, { build, ask: asked }] of Object.entries(lists)) {
        const named =
          asked.list === 'supports' && asked.replace !== undefined
            ? { ...asked, replace: idOf(asked.replace) }
            : asked;
        answers.lists.set(name, listedOf(await ask({ op: 'list', xml: xmlOf(build), ask: named })));
      }
    });
  }, ms);
  return answers;
};

export const toldIn = ({ seen }: Answers, name: string): Told => {
  const found = seen.get(name);
  if (found === undefined || 'refused' in found) {
    throw new Error(`${name}: ${JSON.stringify(found)}`);
  }
  return found;
};

export const refusedIn = ({ seen }: Answers, name: string): ChangeRefusal => {
  const found = seen.get(name);
  if (found === undefined || !('refused' in found)) {
    throw new Error(`${name} was taken`);
  }
  return found.refused;
};

export const rowsIn = ({ lists }: Answers, name: string): Exclude<Listed, { refused: unknown }> => {
  const found = lists.get(name);
  if (found === undefined || 'refused' in found) {
    throw new Error(`${name}: ${JSON.stringify(found)}`);
  }
  return found;
};

export const damageIn = (answers: Answers, name: string): unknown =>
  toldIn(answers, name).after.outputs.get('CombinedDPS');
export const newWarnings = ({ base, after }: Told): readonly string[] =>
  after.facts.warnings.filter((line) => !base.facts.warnings.includes(line));
export const movedBy = ({ base, after }: Told): readonly string[] =>
  outputDifferences(base.outputs, after.outputs);

type State = { readonly level?: number; readonly quality?: number; readonly on?: 'on' | 'off' };

export const add = (group: number, gem: string, state: State = {}): OpenChange => ({
  ...state,
  kind: 'gem',
  act: 'add',
  group,
  gem,
});
export const remove = (group: number, gem: string): OpenChange => ({
  kind: 'gem',
  act: 'remove',
  group,
  gem,
});
export const replace = (
  group: number,
  [gem, next]: readonly [string, string],
  state: State = {},
): OpenChange => ({ ...state, kind: 'gem', act: 'replace', group, gem, with: next });
export const set = (group: number, gem: string, state: State): OpenChange => ({
  ...state,
  kind: 'gem',
  act: 'set',
  group,
  gem,
});

export const on = (build: string, ...changes: readonly OpenChange[]): Question => ({
  build,
  changes,
});

/** The gem cases of the corpus as questions, by the build and the id of the case. */
export const corpusQuestions = (vendor: Vendor): Readonly<Record<string, Question>> =>
  Object.fromEntries(
    whatIfCases(vendor).flatMap(({ build, wanted }): readonly (readonly [string, Question])[] => {
      if (wanted.kind !== 'gem') {
        return [];
      }
      const name = `${build}, ${wanted.id}`;
      if (wanted.action === 'remove') {
        return [[name, on(build, remove(wanted.group, wanted.gem))]];
      }
      const state = { level: wanted.level, quality: wanted.quality };
      return wanted.action === 'add'
        ? [[name, on(build, add(wanted.group, wanted.gem, state))]]
        : [[name, on(build, replace(wanted.group, [wanted.old, wanted.gem], state))]];
    }),
  );

export const corpusDifferences = (answers: Answers, vendor: Vendor): readonly string[] =>
  whatIfCases(vendor)
    .filter(({ wanted }) => wanted.kind === 'gem')
    .flatMap(({ build, wanted }) => {
      const name = `${build}, ${wanted.id}`;
      const { base, after } = toldIn(answers, name);
      const compare = (want: Outputs, got: Outputs): readonly string[] =>
        outputDifferences(want, got).map((line) => `${name}: ${line}`);
      return [
        ...compare(expectedOutputs(build), base.outputs),
        ...compare(expectedOutputs(build, wanted.id), after.outputs),
      ];
    });

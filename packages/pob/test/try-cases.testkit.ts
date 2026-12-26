// Test kit of the what-if cases through the commands: each corpus case in a caller's words, and the row it answers against the corpus file.
// Test code only: nothing in the package imports it.
import { z } from 'zod';
import { corpusBuilds, type Case } from '../../../tools/pob-corpus/src/builds.ts';
import type { AskedChange } from '../src/changes/change.ts';
import type { Outputs } from '../src/engine/protocol.ts';
import { RowSchema, type Row } from '../src/measure/row.ts';
import {
  differentNames,
  expectedOutputs,
  outputDifferences,
  fileOf,
  type Vendor,
} from './corpus.testkit.ts';
import { rawOf, toldOutputs, wrongOutputs, type Opened } from './pob.testkit.ts';

const SHORT = { Strength: 'str', Dexterity: 'dex', Intelligence: 'int' } as const;

/** The place of the skill that a group of the file has chosen, from 1. */
type ChosenIn = (group: number) => number;

const gemAsked = (wanted: Extract<Case, { readonly kind: 'gem' }>): AskedChange => {
  const gem = { kind: 'gem', skill: `#${String(wanted.group)}.1` } as const;
  if (wanted.action === 'remove') {
    return { ...gem, remove: wanted.gem };
  }
  const { level, quality } = wanted;
  return wanted.action === 'add'
    ? { ...gem, add: wanted.gem, level, quality }
    : { ...gem, replace: wanted.old, with: wanted.gem, level, quality };
};

type SetsCase = Extract<Case, { readonly kind: 'stage' | 'sets' }>;

const setsAsked = ({ tree, items, skills, config }: SetsCase): AskedChange => ({
  kind: 'sets',
  ...(tree === undefined ? {} : { tree: `#${String(tree)}` }),
  ...(items === undefined ? {} : { items: `#${String(items)}` }),
  ...(skills === undefined ? {} : { skills: `#${String(skills)}` }),
  ...(config === undefined ? {} : { config: `#${String(config)}` }),
});

/** A corpus case as a caller writes it, the target of a path alone. Null for a kind no command takes here. */
const askedOf = (wanted: Case, chosenIn: ChosenIn): readonly AskedChange[] | null => {
  switch (wanted.kind) {
    case 'empty-slot':
      return [{ kind: 'empty', slot: wanted.slot }];
    case 'equip-text':
      return [{ kind: 'item', slot: wanted.slot, text: wanted.text }];
    case 'anoint': {
      const { slot, notable, wear } = wanted;
      const worn = wear === undefined ? [] : [{ kind: 'item', slot, text: wear } as const];
      return [...worn, { kind: 'anoint', slot, notable }];
    }
    case 'rune':
      return [{ kind: 'rune', slot: wanted.slot, socket: wanted.socket, rune: wanted.rune }];
    case 'remove-passive':
      return [{ kind: 'passive', remove: wanted.node }];
    case 'add-passive': {
      const { path, attribute } = wanted;
      const given = attribute === undefined ? {} : { attribute: SHORT[attribute] };
      return [{ kind: 'passive', add: path.at(-1) ?? 0, ...given }];
    }
    case 'mastery':
      return [{ kind: 'passive', add: wanted.node, effect: wanted.effect }];
    case 'tattoo':
      return [{ kind: 'passive', add: wanted.node, tattoo: wanted.tattoo }];
    case 'gem':
      return [gemAsked(wanted)];
    case 'config':
      return wanted.steps.map((step) => ({ kind: 'config', ...step }));
    case 'main-skill': {
      const { group, skill = chosenIn(group) } = wanted;
      return [{ kind: 'main-skill', skill: `#${String(group)}.${String(skill)}` }];
    }
    case 'flask':
      return [{ kind: 'flask', slot: wanted.slot, on: wanted.on === 'on' }];
    case 'stage':
    case 'sets':
      return [setsAsked(wanted)];
    // `custom-mods` is tested in change-kinds-s43.e2e.test.ts, and a refused file becomes no build.
    case 'custom-mods':
    case 'refused':
      return null;
  }
};

/** What a row says moved against the corpus case `after`: a name too many, one too few, another value at either end. */
export const wrongCase = (row: Row, corpus: string, after: string): readonly string[] => {
  if (row.reason !== null) {
    return [`${row.status}: ${row.reason.message}`];
  }
  const [from, to] = [expectedOutputs(corpus), expectedOutputs(corpus, after)];
  const names = differentNames(from, to);
  const told = row.moved.map(({ name }) => name);
  const ends = (end: 'from' | 'to'): Outputs =>
    new Map(row.moved.flatMap((each) => rawOf(each.name, each[end])));
  // A row tells a not-a-number as "not computed here", so it has no value there.
  const moved = (outputs: Outputs): Outputs =>
    new Map([...outputs].filter(([name, value]) => names.includes(name) && !Number.isNaN(value)));
  return [
    ...names.filter((name) => !told.includes(name)).map((name) => `${name} is not told`),
    ...told.filter((name) => !names.includes(name)).map((name) => `${name} did not move`),
    ...outputDifferences(moved(from), ends('from')).map((line) => `before, ${line}`),
    ...outputDifferences(moved(to), ends('to')).map((line) => `after, ${line}`),
  ];
};

const RankedSchema = z.object({ rows: z.array(z.object({ row: RowSchema })) });
const SkillsSchema = z.object({
  skills: z.array(z.object({ position: z.number(), mainActiveSkill: z.number() })),
});
const TriedSchema = z.object({ row: RowSchema });

/** The row the command `try` answers. */
export const triedRow = async (
  pob: Opened,
  id: string,
  changes: readonly AskedChange[],
): Promise<Row> =>
  TriedSchema.parse((await pob.answered('try', { build_id: id, changes })).data).row;

/** The builds of a game with all their cases, the what-if ones beside the plain ones: both are of one file. */
const buildsOf = (
  vendor: Vendor,
): ReadonlyMap<string, readonly (Case & { readonly of: string })[]> => {
  const entries = corpusBuilds().filter((build) => build.vendor === vendor);
  const casesOf = (file: string) =>
    entries
      .filter((entry) => entry.file === file)
      .flatMap(({ id, cases }) => cases.map((each) => ({ ...each, of: id })));
  return new Map(
    entries
      .filter(({ whatIfOf }) => whatIfOf === undefined)
      .map(({ id, file }) => [id, casesOf(file)]),
  );
};

const chosenOf = async (pob: Opened, id: string): Promise<ChosenIn> => {
  const { data } = await pob.answered('show', { build_id: id, part: 'skills' });
  const { skills } = SkillsSchema.parse(data);
  return (group) => skills.find(({ position }) => position === group)?.mainActiveSkill ?? 1;
};

type Compared = {
  /** How many cases were asked, by kind. */
  readonly asked: Readonly<Record<string, number>>;
  readonly leftOut: Readonly<Record<string, number>>;
  readonly wrong: readonly string[];
  readonly enginesRefused: readonly string[];
  readonly lastDeath: unknown;
};

const countOf = (cases: readonly Case[]): Readonly<Record<string, number>> => {
  const kinds = cases.map(({ kind }) => kind);
  return Object.fromEntries(
    kinds.map((kind) => [kind, kinds.filter((each) => each === kind).length]),
  );
};

/**
 * Every corpus case of a game in a caller's words. Those of one build are one `rank`: each row is one `try` of the
 * engine, the next one follows on the same engine, and at the end `stats` reads the build as it was.
 */
export const compareCorpusCases = async (pob: Opened, vendor: Vendor): Promise<Compared> => {
  const asked: Case[] = [];
  const leftOut: Case[] = [];
  const wrong: string[] = [];
  for (const [corpus, cases] of buildsOf(vendor)) {
    const id = await pob.made('load', { xml: fileOf(corpus) });
    // One load less where no case leaves the skill of its group open.
    const isOpen = cases.some((each) => each.kind === 'main-skill' && each.skill === undefined);
    const chosenIn = isOpen ? await chosenOf(pob, id) : () => 1;
    const candidates = cases.flatMap((wanted) => {
      const changes = askedOf(wanted, chosenIn);
      (changes === null ? leftOut : asked).push(wanted);
      return changes === null ? [] : [{ of: wanted.of, name: wanted.id, changes }];
    });
    const args = {
      ...{ build_id: id, rows: candidates.length },
      candidates: candidates.map(({ name, changes }) => ({ name, changes })),
    };
    const { rows } = RankedSchema.parse((await pob.answered('rank', args)).data);
    for (const { of, name } of candidates) {
      const row = rows.find((each) => each.row.name === name)?.row;
      const found = row === undefined ? ['no row'] : wrongCase(row, of, name);
      wrong.push(...found.map((line) => `${of}, ${name}: ${line}`));
    }
    const left = await wrongOutputs(pob, id, toldOutputs(corpus));
    wrong.push(...left.map((line) => `${corpus}, after its cases: ${line}`));
  }
  return {
    ...{ asked: countOf(asked), leftOut: countOf(leftOut), wrong },
    ...{ enginesRefused: pob.enginesRefused(), lastDeath: pob.state().lastDeath },
  };
};

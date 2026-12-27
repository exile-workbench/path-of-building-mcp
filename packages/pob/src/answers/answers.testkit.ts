// The corpus builds as the answers see them: PoB's outputs from the expected files, the facts as each build's file holds them. Test code only.
import { bundleReader } from '@exile-workbench/config/testing';
import { parseJsonText } from '@exile-workbench/contracts';
import type { Game } from '@exile-workbench/contracts';
import { z } from 'zod';
import type { PobBuild, PobVersions } from '../builds/build.ts';
import type {
  BuildFacts,
  BuildSet,
  Gem,
  MainSkill,
  Outputs,
  PobValue,
  SkillGroup,
} from '../engine/protocol.ts';

const CorpusValue = z.union([z.null(), z.boolean(), z.string(), z.number()]);
const StateSchema = z.object({
  warnings: z.array(z.string()),
  weaponSet: z.number().nullable(),
  mainSkill: z.string(),
  level: z.number(),
});
// What the facts need of an expected file; its whole shape is the corpus tool's own (`tools/pob-corpus/src/measurement.ts`).
const ExpectedSchema = z.object({
  pobCommit: z.string(),
  outputs: z.record(z.string(), CorpusValue),
  identity: z.intersection(
    StateSchema,
    z.object({
      ascendancy: z.string(),
      class: z.string(),
      pobVersion: z.string(),
      tree: z.string(),
      ascendancyPassives: z.number(),
      passives: z.number(),
    }),
  ),
  cases: z.array(
    z.union([
      StateSchema.extend({
        changed: z.record(z.string(), z.tuple([CorpusValue, CorpusValue])),
        id: z.string(),
      }),
      z.object({ state: z.unknown(), id: z.string() }),
    ]),
  ),
});

/** The eleven builds of the corpus, by game. */
export const CORPUS = {
  poe1: [
    'p1-ci-winter-orb',
    'p1-cospri-coc',
    'p1-dual-savior',
    'p1-perforate',
    'p1-rf-stages',
    'p1-spectre',
    'p1-summoner-import',
    'p1-toxic-rain',
    'p1-vortex',
  ],
  poe2: ['p2-flameblast', 'p2-made-two-sets'],
} as const;

// The corpus writes what JSON cannot hold as a text.
const SPECIAL = { inf: Infinity, '-inf': -Infinity, nan: Number.NaN } as const;
const pobValue = (value: PobValue): PobValue =>
  value === 'inf' || value === '-inf' || value === 'nan' ? SPECIAL[value] : value;

export type CorpusState = {
  readonly game: Game;
  readonly outputs: Outputs;
  readonly facts: BuildFacts;
  readonly versions: PobVersions;
};

export const gem = (name: string, count = 1): Gem => ({
  name,
  support: false,
  enabled: true,
  level: 20,
  quality: 0,
  count,
});

export const group = (
  skills: readonly Gem[],
  marked: 'marked' | 'plain' = 'plain',
): SkillGroup => ({
  position: 1,
  label: '',
  enabled: true,
  inFullDps: marked === 'marked',
  slot: null,
  grantedBy: null,
  weaponSets: null,
  skills: skills.map((skill) => skill.name),
  effects: skills.map((skill) => skill.name),
  mainActiveSkill: 1,
  gems: skills,
});

export const sets = (
  active: number,
  ...titles: readonly string[]
): { readonly active: number; readonly all: readonly BuildSet[] } => ({
  active,
  all: titles.map((title, at) => ({ id: at + 1, title })),
});

export const mainSkill = (name: string, over: Partial<MainSkill> = {}): MainSkill => ({
  group: 1,
  name,
  part: null,
  stages: null,
  weaponSet: null,
  minion: null,
  showsAverage: false,
  hitsWith: [],
  trigger: null,
  ...over,
});

const expectedOf = (id: string): z.infer<typeof ExpectedSchema> => {
  const read = bundleReader(new URL('../../../../tools/pob-corpus/expected/', import.meta.url));
  const json = parseJsonText(new TextDecoder().decode(read(`${id}.json`)));
  return ExpectedSchema.parse(json.ok ? json.value : null);
};

/** A corpus build, or one of its cases: the outputs PoB gave, and facts with nothing but its identity and main skill. */
export const corpusState = (id: string, caseId?: string): CorpusState => {
  const { identity, outputs, cases, pobCommit } = expectedOf(id);
  const found = cases.find((each) => each.id === caseId);
  if (caseId !== undefined && (found === undefined || !('changed' in found))) {
    throw new Error(`the corpus build ${id} has no measured case "${caseId}"`);
  }
  const changed = found !== undefined && 'changed' in found ? found : null;
  const state = changed ?? identity;
  const values = new Map(Object.entries(outputs));
  for (const [name, [, after]] of Object.entries(changed?.changed ?? {})) {
    values.set(name, after);
  }
  const game = id.startsWith('p1') ? 'poe1' : 'poe2';
  return {
    game,
    // A null is a name PoB stopped holding: it is absent, as on the seam.
    outputs: new Map(
      [...values].flatMap(([name, value]) => (value === null ? [] : [[name, pobValue(value)]])),
    ),
    facts: {
      identity: {
        pobVersion: identity.pobVersion,
        treeVersion: identity.tree,
        className: identity.class,
        ascendancy: identity.ascendancy === 'None' ? '' : identity.ascendancy,
        level: state.level,
        passives: identity.passives,
        ascendancyPassives: identity.ascendancyPassives,
      },
      warnings: state.warnings,
      sets: { trees: sets(1, ''), items: sets(1, ''), skills: sets(1, ''), config: sets(1, '') },
      mainSkill: mainSkill(state.mainSkill, { weaponSet: state.weaponSet }),
      skillGroups: [group([gem(state.mainSkill)])],
      items: [],
      spareItems: [],
      passives: { allocated: [], asked: [], unknown: [], questRewards: null },
      config: { input: new Map(), defaults: [], placeholder: new Map(), customMods: [], read: [] },
      flasks: [],
      lost: { gems: [], items: [], elsewhere: [], mainSkill: null },
      enemy: { level: 84, boss: 'Pinnacle' },
    },
    versions: {
      game,
      pobVersion: identity.pobVersion,
      commit: pobCommit,
      targetVersion: game === 'poe1' ? '3_0' : '0_1',
      treeVersions: [identity.tree],
    },
  };
};

export const buildOf = (game: Game, over: Partial<PobBuild> = {}): PobBuild => ({
  id: 'b0123456789ab',
  game,
  label: 'a test build',
  source: { kind: 'code' },
  xml: '<PathOfBuilding/>',
  loadedAtMs: 0,
  fileStamp: null,
  measured: null,
  ...over,
});

/** Every output name the states hold, and the ones the engine adds to PoB's only where both weapons hit in each use. */
export const namesHeld = (states: readonly CorpusState[]): ReadonlySet<string> =>
  new Set([
    ...['HitsWithBothWeapons', 'Minion.HitsWithBothWeapons'],
    ...states.flatMap(({ outputs }) => [...outputs.keys()]),
  ]);

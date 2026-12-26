// Test kit of the e2e tests of an import: PoB's own PoE1 sample, a PoE2 character in the shapes of PoB's import tests, and an import through the module's reader.
// Test code only: nothing in the package imports it.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseJson } from '@exile-workbench/contracts';
import { z } from 'zod';
import type { BuildFacts, EngineAnswer, Imported } from '../src/engine/protocol.ts';
import { gapsOf, type Gap } from '../src/import/gaps.ts';
import { prepareCharacter, type Prepared } from '../src/import/prepare.ts';
import { measuredOf, xmlOf, type Ask } from './corpus.testkit.ts';

export const HASH = '0123456789abcdef0123456789abcdef01234567';

const SAMPLE = '../../../vendor/pob1/spec/System/SampleCharacter.json';
// What these tests read of the sample. Everything else goes to PoB as it stands.
const ItemSchema = z.looseObject({
  id: z.string(),
  inventoryId: z.string(),
  socketedItems: z.array(z.looseObject({ typeLine: z.string() })).exactOptional(),
});
const SampleSchema = z.object({
  character: z.looseObject({
    name: z.string(),
    level: z.number(),
    equipment: z.array(ItemSchema),
    jewels: z.array(ItemSchema),
    passives: z.looseObject({
      hashes: z.array(z.number()),
    }),
  }),
});

type SampleItem = Readonly<Record<string, unknown>> & {
  readonly id: string;
  readonly inventoryId: string;
  readonly socketedItems?: readonly (Record<string, unknown> & { typeLine: string })[];
};
type Sample = Readonly<Record<string, unknown>> & {
  readonly level: number;
  readonly equipment: readonly SampleItem[];
  readonly jewels: readonly SampleItem[];
  readonly passives: Readonly<Record<string, unknown>> & { readonly hashes: readonly number[] };
};

/** PoB's PoE1 sample, its name apart: the engine never gets it. */
export const poe1Sample = (): { readonly name: string; readonly character: Sample } => {
  const text = readFileSync(join(import.meta.dirname, SAMPLE), 'utf8');
  const parsed = parseJson(text, SampleSchema, 'Sample');
  if (!parsed.ok) {
    throw new Error('the sample has another shape');
  }
  const { name, ...character } = parsed.value.character;
  return { name, character };
};

const importedOf = (answer: EngineAnswer<'import'>): Imported => {
  if (!answer.ok) {
    throw new Error(`${answer.code}: ${answer.message}`);
  }
  return answer.value;
};

export const importOf = async (ask: Ask, character: object): Promise<Imported> =>
  importedOf(await ask({ op: 'import', character: JSON.stringify(character), nameHash: HASH }));

type Json = Readonly<Record<string, unknown>>;
/** Where it stands, and whatever else the JSON says of it. */
type Place = Json & { readonly inventoryId: string; readonly x?: number };
export type ItemJson = Place & { readonly id: string; readonly typeLine: string };
export const item = (
  id: string,
  typeLine: string,
  { inventoryId, x = 0, ...more }: Place,
): ItemJson => ({
  ...{ id, frameType: 0, name: '', typeLine, baseType: typeLine, inventoryId, x },
  ...{ ilvl: 80, properties: [], ...more },
});
export type GemJson = Json & {
  readonly typeLine: string;
  readonly socketedItems: readonly GemJson[];
};
export const gem = (typeLine: string, socketedItems: readonly GemJson[] = []): GemJson => ({
  ...{ typeLine, support: false, socketedItems },
  properties: [
    { name: 'Level', values: [['12', 0]] },
    { name: 'Quality', values: [['+7%', 0]] },
  ],
});
export const support = (typeLine: string): GemJson => ({ ...gem(typeLine), support: true });

const PICKED: readonly string[] = ['Strength', 'Dexterity', 'Intelligence'] as const;

type Poe2Json = Json & {
  readonly equipment: readonly ItemJson[];
  readonly skills: readonly GemJson[];
  readonly jewels: readonly ItemJson[];
  readonly passives: Json & { readonly hashes: readonly number[] };
};

/** A PoE2 character with the passives of a corpus build, its picks and its weapon sets. */
export const poe2Character = ({ allocated }: BuildFacts['passives']): Poe2Json => {
  // A class start is in the tree of a file and in no JSON.
  const taken = allocated.filter(({ type }) => !type.endsWith('ClassStart'));
  const idsOf = (set: number): readonly number[] =>
    taken.filter(({ weaponSet }) => weaponSet === set).map(({ id }) => id);
  const picks = taken.filter(({ name }) => PICKED.includes(name));
  return {
    ...{ class: 'Deadeye', league: 'Standard', level: 88 },
    equipment: [
      item('bow', 'Crude Bow', { inventoryId: 'Weapon' }),
      item('quiver', 'Broadhead Quiver', { inventoryId: 'Offhand' }),
      item('sceptre', 'Stoic Sceptre', { inventoryId: 'Weapon2' }),
      item('charm', 'Thawing Charm', { inventoryId: 'Flask', x: 2 }),
      item('nowhere', 'Iron Ring', { inventoryId: 'NoSuchPlace' }),
    ],
    skills: [
      gem('Ice Shot', [support('No Such Support')]),
      gem('Fireball', [support('Unleash')]),
      gem('No Such Skill', [support('Unleash'), support('Unleash')]),
    ],
    jewels: [item('jewel', 'Emerald', { inventoryId: 'PassiveJewels' })],
    passives: {
      hashes: idsOf(0),
      specialisations: { set1: idsOf(1), set2: idsOf(2) },
      skill_overrides: Object.fromEntries(picks.map(({ id, name }) => [id, { name }])),
      quest_stats: ['31 [BrokenFace|Broken Boss Faces]'],
      jewel_data: {},
    },
  };
};

export const corpusPassives = async (ask: Ask): Promise<BuildFacts['passives']> => {
  const xml = xmlOf('p2-made-two-sets');
  return measuredOf(await ask({ op: 'measure', xml, changes: [] })).facts.passives;
};

/** A character through the module's own reader, as the engine gets it, and what is missing of it in the build. */
export const gapsIn = async (
  ask: Ask,
  game: 'poe1' | 'poe2',
  character: object,
): Promise<{
  readonly made: Imported;
  readonly gaps: readonly Gap[];
  readonly prepared: Prepared;
}> => {
  const read = prepareCharacter(JSON.stringify({ name: 'nobody', ...character }), game);
  if (!read.ok) {
    throw new Error(read.error.message);
  }
  const prepared: Prepared = read.value;
  const asked = JSON.stringify(prepared.character);
  const made = importedOf(
    await ask({ op: 'import', character: asked, nameHash: prepared.nameHash }),
  );
  return { made, gaps: gapsOf(prepared, made), prepared };
};

export const kinds = (gaps: readonly Gap[], kind: Gap['kind']): readonly string[] =>
  gaps.filter((gap) => gap.kind === kind).map(({ what }) => what);

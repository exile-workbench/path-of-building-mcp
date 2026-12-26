// Test kit of `save`, `export` and the links: the corpus builds of a game, one changed build a game with its corpus case, and the lines PoB rewrites in a crafted item. Test code only.
import { readFileSync } from 'node:fs';
import type { Game } from '@exile-workbench/contracts';
import { z } from 'zod';
import { corpusBuilds } from '../../../tools/pob-corpus/src/builds.ts';
import { fileOf, type Vendor } from './corpus.testkit.ts';
import type { Answered, Opened } from './pob.testkit.ts';

export const VENDOR: Readonly<Record<Game, Vendor>> = { poe1: 'pob1', poe2: 'pob2' } as const;

/** The ids of every corpus build of a game, a what-if entry not among them. */
export const corpusOf = (game: Game): readonly string[] =>
  corpusBuilds()
    .filter(({ vendor, whatIfOf }) => whatIfOf === undefined && vendor === VENDOR[game])
    .map(({ id }) => id);

export type ChangedCase = {
  readonly corpus: string;
  /** The id of the case whose numbers the changed build has. */
  readonly after: string;
  readonly change: unknown;
};

const FIREBALL: ChangedCase = {
  corpus: 'p2-flameblast',
  after: 'main skill Fireball',
  change: { kind: 'main-skill', skill: 'Fireball' },
} as const;

/** A changed build holds PoB's own save of it, no longer the text it came with. */
export const CHANGED: Readonly<Record<Game, readonly ChangedCase[]>> = {
  poe1: [
    {
      corpus: 'p1-cospri-coc',
      after: 'conditionCritRecently off',
      change: { kind: 'config', option: 'conditionCritRecently', value: false },
    },
  ],
  poe2: [
    {
      corpus: 'p2-made-stages',
      after: 'stage Campaign',
      change: { kind: 'stage', title: 'Campaign' },
    },
    FIREBALL,
  ],
} as const;

/** The id of the held build after the change. */
export const madeChanged = async (
  pob: Opened,
  { corpus, change }: ChangedCase,
): Promise<string> => {
  const id = await pob.made('load', { xml: fileOf(corpus) });
  return await pob.made('change', { build_id: id, changes: [change] });
};

/** Where `save` put the file. */
export const pathOf = ({ data }: Answered): string =>
  z.object({ path: z.string() }).parse(data).path;

const ExportedSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('code'), code: z.string() }),
  z.object({ kind: z.literal('file'), path: z.string() }),
]);
/** The code of an answer of `export`, read from its file when it stands in one. */
export const codeOf = ({ data }: Answered): string => {
  const exported = ExportedSchema.parse(data);
  return exported.kind === 'code' ? exported.code : readFileSync(exported.path, 'utf8');
};

type Rewritten = {
  readonly changed: ChangedCase;
  /** Lines of one item of the file that PoB's save of it holds no more. */
  readonly old: readonly string[];
  /** What an answer says of them, among others. */
  readonly rows: readonly string[];
};

/**
 * A crafted PoE2 build whose file an older game wrote: PoB keeps four affixes of a rare jewel, drops the fifth, and
 * makes the others again at its own rolls (E12). The change of the main skill touches no item.
 */
export const REWRITTEN: Rewritten = {
  changed: FIREBALL,
  old: ['12% increased Ignite Magnitude', 'Recover 2% of maximum Mana on Kill'],
  rows: [
    'WARNING: Path of Building rewrote 30 lines of items nobody changed when it saved the change, and this text holds them so:',
    '- Jewel 46882, Behemoth Creed, Sapphire: was "12% increased Ignite Magnitude", is "11% increased Ignite Magnitude"',
    '- Jewel 46882, Behemoth Creed, Sapphire: was "Recover 2% of maximum Mana on Kill", is gone',
  ],
} as const;
/** The text of the item `name` in a build's XML. */
export const itemText = (xml: string, name: string): string =>
  [...xml.matchAll(/<Item [^>]*>([^<]*)/gu)]
    .map(([, text = '']) => text)
    .find((text) => text.includes(name)) ?? '';

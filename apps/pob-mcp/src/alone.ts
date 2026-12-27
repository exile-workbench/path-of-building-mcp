// Path of Building's commands without Exile Workbench around them: which are listed, how `load` is described, and what is said where a site would be asked. This program sends no request.
import { POB_COMMANDS, type DoorsPort, type MarketPort } from '@exile-workbench/pob';
import type { SaveRules } from '@exile-workbench/pob/host';
import type { PobCommand } from '@exile-workbench/contracts/pob';
import { z } from 'zod';
import { PROGRAM } from './flags.ts';

/** They ask the game's site for characters, or the trade and price sites. */
const NEED_A_SITE: readonly string[] = [
  'characters',
  'upgrades',
  'search',
  'outfit',
  'listing',
  'price',
] as const;
/** The arguments of `load` that ask one. */
const LOAD_NEEDS_A_SITE: readonly string[] = ['link', 'character', 'fresh', 'ladder'] as const;

const COPY_CODE =
  'open the page in a browser, copy the export code of the build there and give it as `code`';
const IMPORT_IT =
  'let the user import the character in Path of Building, save the build and give the path of its file as `file`';

const LOAD_HEAD =
  "Reads a Path of Exile 1 or 2 build and holds it: start here, every other command takes the id this one answers. It comes from a file, an export code, its XML, or the JSON of a character as GGG's API gives it.";
const LOAD_SITES = `This server asks no site. For a link, ${COPY_CODE}. For a character by its name, ${IMPORT_IT}.`;
/** Where what is true of every load begins in the command's own text. */
const LOAD_TAIL = /It returns what the build is,.+$/su;

const PropertiesSchema = z.record(z.string(), z.record(z.string(), z.json()));

const loadAlone = (load: PobCommand): PobCommand => {
  const all = PropertiesSchema.parse(load.args['properties']);
  const kept = Object.entries(all).filter(([name]) => !LOAD_NEEDS_A_SITE.includes(name));
  const game = {
    ...all['game'],
    description: 'The game of a JSON that names no realm. It is never guessed',
  };
  return {
    ...load,
    purpose: `${LOAD_HEAD} ${LOAD_SITES} ${LOAD_TAIL.exec(load.purpose)?.[0] ?? ''}`.trim(),
    args: { ...load.args, properties: { ...Object.fromEntries(kept), game } },
  };
};

export const aloneCommands = (): readonly PobCommand[] =>
  POB_COMMANDS.filter(({ name }) => !NEED_A_SITE.includes(name)).map((command) =>
    command.name === 'load' ? loadAlone(command) : command,
  );

const off = (what: string, instead: string) =>
  ({ ok: false, code: 'off', message: `This server asks no site, ${what}: ${instead}.` }) as const;

const noCharacter = async () =>
  Promise.resolve(off('so it reads no character by its name', IMPORT_IT));

/** A model may still give what `load` does not show: it reads what to do. */
export const NO_DOORS: DoorsPort = {
  character: noCharacter,
  characters: noCharacter,
  buildSite: async () => Promise.resolve(off('so it follows no link', COPY_CODE)),
  ladder: async () => Promise.resolve(off('so it has no ladder', COPY_CODE)),
  player: async () => Promise.resolve({ ok: true, player: null }),
} as const;

const noMarket = async () =>
  Promise.resolve({
    ok: false,
    kind: 'part-off',
    retryAfterS: null,
    text: 'this server asks for no prices, Exile Workbench does',
    spend: { searches: 0, fetches: 0 },
  } as const);

/** No listed command asks for a price. */
export const NO_MARKET: MarketPort = {
  search: noMarket,
  price: noMarket,
  rates: noMarket,
  ninja: noMarket,
  itemFilters: noMarket,
  itemCopy: noMarket,
  names: noMarket,
} as const;

/** No refusal offers what is not shown. */
export const HIDDEN_ARGUMENTS = { load: LOAD_NEEDS_A_SITE } as const;

/** A model alone decides what is written here, so a file of the user outside the folders they named is never replaced. */
export const SAVE_RULES: SaveRules = {
  ownFolder: PROGRAM,
  replacesOnlyInFolders: true,
  howToSet:
    'have the user add the flag --builds-poe1 or --builds-poe2, with the folder their Path of Building lists its builds in, to this server in their MCP configuration',
} as const;

/** The texts of the commands name the settings of Exile Workbench, which a settings file holds there. */
export const INSTRUCTIONS =
  'Path of Building for Path of Exile 1 and 2: every number comes from Path of Building itself, never from memory. Start with pob_load. Held builds stay on this PC and nothing is sent anywhere. In the answers the setting `pob.buildsFolder` is its flags --builds-poe1 and --builds-poe2, `pob.maxEngines` its flag --max-engines: the user sets them in the MCP configuration.';

// The command line of the MCP server read into what the program does: serve, or print its help or version. A flag that is wrong is refused by its name.
import { win32 } from 'node:path';
import { parseArgs } from 'node:util';
import type { Game, Result } from '@exile-workbench/contracts';
import { BuildsFolderSchema, MaxEnginesSchema } from '@exile-workbench/pob/settings';
import type { z } from 'zod';

export const PROGRAM = 'path-of-building-mcp';

export type ServeFlags = {
  readonly kind: 'serve';
  readonly dataDir: string;
  readonly buildsFolder: Readonly<Record<Game, string>>;
  readonly maxEngines: number | 'auto';
};
type Flags = ServeFlags | { readonly kind: 'help' | 'version' };

export const HELP = `${PROGRAM}: Path of Building for an AI assistant, Path of Exile 1 and 2, as an MCP server over standard input and output.
An MCP client starts it; by hand it waits for a client's messages.

  --data-dir <folder>      where held builds, saved copies and the log are kept (%LOCALAPPDATA%\\${PROGRAM})
  --builds-poe1 <folder>   the folder your Path of Building 1 lists its builds in: saved builds go into ${PROGRAM} there
  --builds-poe2 <folder>   the same of Path of Building 2
  --max-engines <1-16>     at most so many Path of Building processes at once (as many as the PC has room for)
  --version                print the version
  --help                   print this
`;

const OPTIONS = {
  'data-dir': { type: 'string' },
  'builds-poe1': { type: 'string', default: '' },
  'builds-poe2': { type: 'string', default: '' },
  'max-engines': { type: 'string', default: 'auto' },
  version: { type: 'boolean', default: false },
  help: { type: 'boolean', default: false },
} as const;

const refused = (error: string): Result<never, string> => ({ ok: false, error });

const valuesOf = (argv: readonly string[]) => {
  try {
    const { values } = parseArgs({ args: [...argv], options: OPTIONS, strict: true });
    return { ok: true, value: values } as const;
  } catch (error) {
    return refused(error instanceof Error ? error.message : String(error));
  }
};

const taken = <T>(flag: string, schema: z.ZodType<T>, given: unknown): Result<T, string> => {
  const read = schema.safeParse(given);
  return read.success
    ? { ok: true, value: read.data }
    : refused(`--${flag}: ${read.error.issues[0]?.message ?? 'not a value of it'}`);
};

const dataDirOf = (
  given: string | undefined,
  localAppData: string | undefined,
): Result<string, string> => {
  if (given === '') {
    return refused('--data-dir: an absolute path on a drive letter');
  }
  if (given !== undefined) {
    return taken('data-dir', BuildsFolderSchema, given);
  }
  return localAppData === undefined || localAppData === ''
    ? refused('Windows names no folder for local data: give one with --data-dir')
    : { ok: true, value: win32.join(localAppData, PROGRAM) };
};

/** `localAppData` is Windows' folder for a user's local data, where the program keeps its own. */
export const readFlags = (
  argv: readonly string[],
  localAppData: string | undefined,
): Result<Flags, string> => {
  const read = valuesOf(argv);
  if (!read.ok) {
    return read;
  }
  const { value } = read;
  if (value.help || value.version) {
    return { ok: true, value: { kind: value.help ? 'help' : 'version' } };
  }
  const dataDir = dataDirOf(value['data-dir'], localAppData);
  const poe1 = taken('builds-poe1', BuildsFolderSchema, value['builds-poe1']);
  const poe2 = taken('builds-poe2', BuildsFolderSchema, value['builds-poe2']);
  const most = value['max-engines'];
  const engines = taken('max-engines', MaxEnginesSchema, most === 'auto' ? most : Number(most));
  if (!dataDir.ok) {
    return dataDir;
  }
  if (!poe1.ok) {
    return poe1;
  }
  if (!poe2.ok) {
    return poe2;
  }
  return engines.ok
    ? {
        ok: true,
        value: {
          kind: 'serve',
          dataDir: dataDir.value,
          buildsFolder: { poe1: poe1.value, poe2: poe2.value },
          maxEngines: engines.value,
        },
      }
    : engines;
};

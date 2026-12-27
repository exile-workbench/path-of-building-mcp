// The standing states of characters on disk (Repository): one file per line with the text the state was taken from, beside the line files and apart from them, so a line that is dropped or broken, or a version that knows no states, takes nothing from it.
import { win32 } from 'node:path';
import type { Result } from '@exile-workbench/contracts';
import { z } from 'zod';
import type { BuildFiles } from '../builds/build-store.ts';
import type { Chains } from '../files/chains.ts';
import { codeOf, readJsonFile } from '../files/json-file.ts';
import type { KeptBuild, OfLine, TooManyLines } from './line-store.ts';

/** How many states are kept. None is dropped by itself: somebody set each. */
export const MAX_STATES = 200;

export type StateStore = {
  /** `atMs` = when it was set. */
  readonly get: (line: string) => Promise<OfLine<KeptBuild>>;
  /** Also writes a new file over a broken one. */
  readonly set: (
    line: string,
    state: Omit<KeptBuild, 'atMs'>,
  ) => Promise<Result<true, TooManyLines>>;
  readonly clear: (line: string) => Promise<void>;
};

type StateStoreDeps = {
  readonly files: BuildFiles;
  /** The folder of the lines. */
  readonly dir: string;
  readonly clock: { readonly nowMs: () => number };
  readonly inTurn: Chains['inTurn'];
};

const StateSchema: z.ZodType<KeptBuild> = z.strictObject({
  ...{ id: z.string(), label: z.string(), atMs: z.number(), xml: z.string() },
});

// No `.json`: the line store reads each file of that end as a line.
const STATE_END = '.state';

export const createStateStore = ({ files, dir, clock, inTurn }: StateStoreDeps): StateStore => {
  const nameOf = (line: string): string => `${line}${STATE_END}`;
  const pathOf = (line: string): string => win32.join(dir, nameOf(line));
  return {
    get: async (line) =>
      inTurn(dir, async () => {
        const asked = { path: pathOf(line), schema: StateSchema, what: 'state' } as const;
        const read = await readJsonFile(files, asked);
        switch (read.kind) {
          case 'value':
            return { kind: 'held', value: read.value };
          case 'absent':
            return { kind: 'none' };
          case 'broken':
          case 'unreadable':
            return { ...read, file: nameOf(line) };
        }
      }),
    set: async (line, { id, label, xml }) =>
      inTurn(dir, async () => {
        await files.makeDir(dir);
        const held = (await files.listNames(dir)).filter((name) => name.endsWith(STATE_END));
        if (held.length >= MAX_STATES && !held.includes(nameOf(line))) {
          const message = `There are ${String(MAX_STATES)} standing states already: clear one of another character first, \`state\` with \`clear\`.`;
          return { ok: false, error: { code: 'too-many', message } };
        }
        const text = JSON.stringify({ id, label, atMs: clock.nowMs(), xml });
        const temp = `${pathOf(line)}.tmp`;
        await files.writeBytes(temp, new TextEncoder().encode(text));
        await files.replaceFile(temp, pathOf(line));
        return { ok: true, value: true };
      }),
    clear: async (line) =>
      inTurn(dir, async () => {
        try {
          await files.removeFile(pathOf(line));
        } catch (error) {
          if (codeOf(error) !== 'ENOENT') {
            throw error;
          }
        }
      }),
  };
};

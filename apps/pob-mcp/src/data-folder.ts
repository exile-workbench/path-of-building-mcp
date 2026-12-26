// Which part of the data folder a server works in. A client starts a server of its own, so several run at once, and the stores of Path of Building's commands have one writer: each server holds a numbered folder while it runs.
import { join } from 'node:path';
import type { Result } from '@exile-workbench/contracts';

/** More servers at once than a PC has room for engines of. */
const MOST = 32;

/** Holds a file for this process alone and answers how to let it go, or null when another process has it. */
export type Hold = (path: string) => Promise<(() => Promise<void>) | null>;

type HeldFolder = { readonly dir: string; readonly release: () => Promise<void> };

/** The first folder no other server holds, so a server alone always finds the builds of the last one. */
export const holdFolder = async (
  dataDir: string,
  hold: Hold,
): Promise<Result<HeldFolder, string>> => {
  let why: string | null = null;
  try {
    for (let number = 1; number <= MOST; number += 1) {
      const dir = join(dataDir, String(number));
      const release = await hold(join(dir, 'in-use.lock'));
      if (release !== null) {
        return { ok: true, value: { dir, release } };
      }
    }
  } catch (error) {
    why = error instanceof Error ? error.message : String(error);
  }
  return why === null
    ? { ok: false, error: `every folder of ${dataDir} is in use by another server` }
    : { ok: false, error: `--data-dir: the folder ${dataDir} cannot be used: ${why}` };
};

// Which line a build begins or meets (S43 R10): his character by PoB's hash of its name, else the file, else the build itself. No name is stored.
import { createHash } from 'node:crypto';
import type { Game } from '@exile-workbench/contracts';
import { elementsOf, parseBuildXml } from '../builds/build-id.ts';

export type LineStart = {
  readonly game: Game;
  readonly xml: string;
  /** The real path of the file the text came from, null when it came from none. */
  readonly file: string | null;
  /** The build the line began with. */
  readonly buildId: string;
};

const SHA_1 = /^[0-9a-f]{40}$/iu;

// PoB writes the SHA-1 of the last imported character's name there (`Classes/ImportTab.lua`, Save).
const characterHashOf = (xml: string): string | null => {
  const root = parseBuildXml(xml);
  const hash = root.ok
    ? elementsOf(root.value)
        .find(({ name }) => name === 'Import')
        ?.attributes.get('lastCharacterHash')
    : undefined;
  return hash !== undefined && SHA_1.test(hash) ? hash.toLowerCase() : null;
};

/** `l` and 12 hex digits. One path in any letter case is one file on Windows. */
export const lineIdOf = ({ game, xml, file, buildId }: LineStart): string => {
  const character = characterHashOf(xml);
  const other = file === null ? ['build', buildId] : ['file', file.toLowerCase()];
  const start = character === null ? other : ['character', game, character];
  return `l${createHash('sha256').update(JSON.stringify(start)).digest('hex').slice(0, 12)}`;
};

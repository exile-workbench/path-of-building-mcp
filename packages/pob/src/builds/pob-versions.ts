// Which files a PoB checkout takes, read from the texts of its own GameVersions.lua and manifest.xml.
import type { Game, Result } from '@exile-workbench/contracts';
import type { PobVersions } from './build.ts';
import { elementsOf, parseBuildXml } from './build-id.ts';

export type PobVersionTexts = {
  readonly game: Game;
  readonly commit: string;
  /** `src/GameVersions.lua`. */
  readonly gameVersions: string;
  /** `manifest.xml`, where PoB reads its own version number (`vendor/pob1/src/Launch.lua:57-62`). */
  readonly manifest: string;
};

const TARGET = /^liveTargetVersion = "(\d+_\d+)"\s*$/gmu;
const TREES = /^treeVersionList = \{([^{}]*)\}\s*$/gmu;
const TREE = /^"(\d+_\d+(?:_[a-z]+)*)"$/u;

const changed = (file: string, what: string): Result<never, string> => ({
  ok: false,
  error: `${file} of this Path of Building is not as expected: ${what}`,
});

// What the one match of `line` holds, null when there is none or a second one.
const only = (text: string, line: RegExp): string | null => {
  const [first, ...more] = [...text.matchAll(line)];
  return more.length > 0 ? null : (first?.[1] ?? null);
};

// Every entry of the Lua list, null when one of them is no version. Lua allows a comma behind the last.
const treesOf = (list: string): readonly string[] | null => {
  const entries = list.split(',').map((entry) => entry.trim());
  const named = entries.at(-1) === '' ? entries.slice(0, -1) : entries;
  const versions = named.flatMap((entry) => TREE.exec(entry)?.[1] ?? []);
  return versions.length === named.length && versions.length > 0 ? versions : null;
};

const pobVersionOf = (manifest: string): string | null => {
  const root = parseBuildXml(manifest);
  const version = root.ok
    ? elementsOf(root.value).find(({ name }) => name === 'Version')
    : undefined;
  return version?.attributes.get('number') ?? null;
};

/** The versions, or the file and the line whose shape changed. */
export const readPobVersions = (texts: PobVersionTexts): Result<PobVersions, string> => {
  const targetVersion = only(texts.gameVersions, TARGET);
  if (targetVersion === null) {
    return changed('GameVersions.lua', 'it needs one line `liveTargetVersion = "<version>"`');
  }
  const treeVersions = treesOf(only(texts.gameVersions, TREES) ?? '');
  if (treeVersions === null) {
    return changed(
      'GameVersions.lua',
      'it needs one list `treeVersionList = { "<version>", ... }`',
    );
  }
  const pobVersion = pobVersionOf(texts.manifest);
  if (pobVersion === null) {
    return changed('manifest.xml', 'it needs a `Version` element with a `number`');
  }
  const { game, commit } = texts;
  return { ok: true, value: { game, pobVersion, commit, targetVersion, treeVersions } };
};

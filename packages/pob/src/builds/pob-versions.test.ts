// @layer module. S40 R9: the served versions out of both vendored checkouts, and a named error when a line of them changed its shape.
import { bundleReader } from '@exile-workbench/config/testing';
import { describe, expect, it } from 'vitest';
import { readPobVersions, type PobVersionTexts } from './pob-versions.ts';

const inPob = (pob: string, path: string): string =>
  Buffer.from(bundleReader(new URL(`../../../../vendor/${pob}/`, import.meta.url))(path)).toString(
    'utf8',
  );
const textsOf = (pob: 'pob1' | 'pob2'): PobVersionTexts => ({
  game: pob === 'pob1' ? 'poe1' : 'poe2',
  commit: 'a'.repeat(40),
  gameVersions: inPob(pob, 'src/GameVersions.lua'),
  manifest: inPob(pob, 'manifest.xml'),
});

const LUA = 'liveTargetVersion = "0_1"\ntreeVersionList = { "0_1", "0_2" }\n';
const MANIFEST = '<PoBVersion><Version number="1.2.3" /></PoBVersion>';
const read = (gameVersions: string, manifest = MANIFEST): ReturnType<typeof readPobVersions> =>
  readPobVersions({ game: 'poe2', commit: 'c', gameVersions, manifest });

const refusalOf = (gameVersions: string, manifest = MANIFEST): string => {
  const versions = read(gameVersions, manifest);
  return versions.ok ? 'taken' : versions.error;
};

describe('the versions a PoB serves', () => {
  it.each([
    { pob: 'pob1', game: 'poe1', target: '3_0', oldest: '2_6', newest: '3_30' },
    { pob: 'pob2', game: 'poe2', target: '0_1', oldest: '0_1', newest: '1_0' },
  ] as const)(
    "come out of $pob, the same trees as in PoB's own table",
    ({ pob, game, target, oldest, newest }) => {
      const texts = textsOf(pob);
      const versions = readPobVersions(texts);
      if (!versions.ok) {
        throw new Error(versions.error);
      }
      const { treeVersions, ...rest } = versions.value;
      expect(rest).toEqual({
        game,
        commit: texts.commit,
        targetVersion: target,
        pobVersion: /<Version number="([^"]+)"/u.exec(texts.manifest)?.[1],
      });
      expect([treeVersions.at(0), treeVersions.at(-1)]).toEqual([oldest, newest]);
      // The table PoB asks when it loads a `Spec` (`Classes/TreeTab.lua`, Load).
      const table = texts.gameVersions.split(/^treeVersions = \{$/mu)[1]?.split(/^\}/mu)[0] ?? '';
      const named = [...table.matchAll(/^\t\["(\w+)"\] = \{/gmu)].map(([, version]) => version);
      expect(named).toHaveLength(treeVersions.length);
      expect(new Set(treeVersions)).toEqual(new Set(named));
    },
  );

  it('are read over lines, with a comma behind the last and with Windows line ends', () => {
    const expected = {
      ok: true,
      value: {
        game: 'poe2',
        commit: 'c',
        pobVersion: '1.2.3',
        targetVersion: '0_1',
        treeVersions: ['0_1', '0_2'],
      },
    };
    expect(read(LUA)).toEqual(expected);
    expect(read(LUA.replace('"0_1", "0_2" }', '"0_1",\r\n\t"0_2", }\r'))).toEqual(expected);
  });

  it.each([
    ['no target', LUA.replace('liveTargetVersion', 'targetVersion'), 'liveTargetVersion'],
    ['a computed target', LUA.replace('"0_1"\n', 'other\n'), 'liveTargetVersion'],
    ['two targets', `${LUA}liveTargetVersion = "0_2"\n`, 'liveTargetVersion'],
    ['no list', LUA.replace('treeVersionList', 'trees'), 'treeVersionList'],
    ['an empty list', LUA.replace('"0_1", "0_2"', ''), 'treeVersionList'],
    ['an entry that is no version', LUA.replace('"0_2"', 'newest'), 'treeVersionList'],
    ['a comment in the list', LUA.replace('"0_2"', '"0_2" -- new'), 'treeVersionList'],
  ])('are refused with %s, the line named', (_, lua, line) => {
    expect(refusalOf(lua)).toMatch(/^GameVersions\.lua /u);
    expect(refusalOf(lua)).toContain(line);
  });

  it('are refused with a manifest that names no version', () => {
    expect(refusalOf(LUA, '<PoBVersion/>')).toMatch(/^manifest\.xml /u);
  });
});

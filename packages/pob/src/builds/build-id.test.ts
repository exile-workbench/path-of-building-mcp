// @layer module. S40 R8, AC29, T7.3: the id of a build over the eleven corpus builds and over small texts, where order and stored results move nothing and any real change does.
import { inflateSync } from 'node:zlib';
import { bundleReader, readFixture } from '@exile-workbench/config/testing';
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { buildId, parseBuildXml } from './build-id.ts';

const inRepo = (path: string): string =>
  Buffer.from(bundleReader(new URL('../../../../', import.meta.url))(path)).toString('utf8');
const ofCode = (path: string): string =>
  inflateSync(Buffer.from(readFixture(path).split('\n', 1)[0] ?? '', 'base64url')).toString('utf8');

const POB_TESTS = 'vendor/pob1/spec/TestBuilds/3.13';
const POBBIN = 'apps/browser-ext/test/fixtures/pobbin';
const XML_FILES: readonly string[] = [
  `${POB_TESTS}/Dual Savior.xml`,
  `${POB_TESTS}/OccVortex.xml`,
  `${POB_TESTS}/Dual Wield Cospris CoC.xml`,
  `${POB_TESTS}/Generals Perforate Zerker.xml`,
  `${POB_TESTS}/Mirage Archer Toxic Rain.xml`,
  'tools/pob-corpus/builds/p2-made-two-sets.xml',
] as const;
const CODE_FILES: readonly string[] = [
  `${POBBIN}/build1.pob.txt`,
  `${POBBIN}/build2.pob.txt`,
  `${POBBIN}/build3.pob.txt`,
  `${POBBIN}/build4.pob.txt`,
  `${POBBIN}/poe2/build-poe2.pob.txt`,
] as const;
const corpus = (): readonly (readonly [string, string])[] => [
  ...XML_FILES.map((file) => [file, inRepo(file)] as const),
  ...CODE_FILES.map((file) => [file, ofCode(file)] as const),
];

const attributesReversed = (xml: string): string =>
  xml.replaceAll(/<(\w+) ([^<>]+)>/gu, (_, name: string, list: string) => {
    const end = list.endsWith('/') ? '/' : '';
    const attributes = list
      .slice(0, list.length - end.length)
      .trimEnd()
      .split(/(?<=") /u);
    return `<${name} ${attributes.toReversed().join('\n')}${end}>`;
  });
const listsReversed = (xml: string): string =>
  xml
    .replaceAll(
      /\b(nodes|strNodes|dexNodes|intNodes)="([^"]*)"/gu,
      (_, name: string, list: string) => `${name}="${list.split(',').toReversed().join(',')}"`,
    )
    .replaceAll(
      /masteryEffects="([^"]*)"/gu,
      (_, list: string) =>
        `masteryEffects="${(list.match(/\{\d+,\d+\}/gu) ?? []).toReversed().join(',')}"`,
    );
const resultsChanged = (xml: string): string =>
  xml
    .replaceAll(/<(?:PlayerStat|MinionStat|FullDPSSkill|Buffs)\b[^>]*\/>/gu, '')
    .replace(/viewMode="\w+"/u, 'viewMode="NOTES"')
    .replace('<TreeView', '<TreeView more="1"');
const gemLevelUp = (xml: string): string =>
  xml.replace(/<Gem [^<>]+>/u, (gem) =>
    gem.replace(/ level="(\d+)"/u, (_, level: string) => ` level="${String(Number(level) + 1)}"`),
  );
const otherLineEnds = (xml: string): string =>
  xml.includes('\r\n') ? xml.replaceAll('\r\n', '\n') : xml.replaceAll('\n', '\r\n');

const spec = (attributes: string, inside = ''): string =>
  `<PathOfBuilding2><Build level="90"/><Tree><Spec ${attributes}>${inside}</Spec></Tree></PathOfBuilding2>`;

describe('the build id', () => {
  it('ignores order and stored results and sees one gem level', () => {
    const builds = corpus();
    expect(builds).toHaveLength(11);
    for (const [file, xml] of builds) {
      const id = buildId(xml);
      expect(id, file).toMatch(/^b[0-9a-f]{12}$/u);
      for (const same of [attributesReversed, listsReversed, resultsChanged, otherLineEnds]) {
        expect(same(xml), `${file} ${same.name}`).not.toBe(xml);
        expect(buildId(same(xml)), `${file} ${same.name}`).toBe(id);
      }
      expect(gemLevelUp(xml), file).not.toBe(xml);
      expect(buildId(gemLevelUp(xml)), file).not.toBe(id);
    }
    expect(new Set(builds.map(([, xml]) => buildId(xml))).size).toBe(11);
  });

  it('is one for every order of one passive set', () => {
    const text = (list: readonly number[]): string => {
      const ids = list.join(',');
      const attributes = `strNodes="${ids}" dexNodes="" intNodes=""`;
      return spec(
        `nodes="${ids}"`,
        `<WeaponSet1 nodes="${ids}"/><Overrides><AttributeOverride ${attributes}/></Overrides>`,
      );
    };
    const twoOrders = fc.uniqueArray(fc.nat(70_000)).chain((ids) => {
      const all = { minLength: ids.length, maxLength: ids.length };
      return fc.tuple(fc.constant(ids), fc.shuffledSubarray(ids, all));
    });
    fc.assert(
      fc.property(twoOrders, ([ids, shuffled]) => {
        expect(buildId(text(shuffled))).toBe(buildId(text(ids)));
      }),
    );
  });

  it('tells two passive sets apart, an empty one included, and the weapon set a passive counts for', () => {
    const ids = [
      spec('nodes=""'),
      spec('nodes="1"'),
      spec('nodes="1,2"'),
      spec('nodes="1,3"'),
      spec('nodes="12"'),
      spec('nodes="1"', '<WeaponSet1 nodes="1"/>'),
      spec('nodes="1"', '<WeaponSet2 nodes="1"/>'),
    ].map(buildId);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('keeps the last effect of a mastery that stands twice, as PoB does', () => {
    const id = (picks: string): string => buildId(spec(`nodes="1" masteryEffects="${picks}"`));
    expect(id('{5,6},{7,8}')).toBe(id('{7,8},{5,6}'));
    expect(id('{5,6},{5,9}')).toBe(id('{5,9}'));
    expect(id('{5,6},{5,9}')).not.toBe(id('{5,9},{5,6}'));
  });

  it.each([
    ['0x10', '16'],
    ['1e5', '100000'],
    ['007', '7'],
    ['1.0', '1'],
    [' 1', '1'],
    ['true', 'TRUE'],
  ])('reads the attribute %j as text, not as %j', (written, number) => {
    expect(buildId(spec(`title="${written}"`))).not.toBe(buildId(spec(`title="${number}"`)));
  });

  it('reads an entity and the character it stands for as one, in an attribute and in a text', () => {
    const text = (apostrophe: string, quote: string): string =>
      `<PathOfBuilding><Items><Item id="1">A${apostrophe}B ${quote}C${quote}</Item></Items><Tree><Spec title="it${apostrophe}s"/></Tree></PathOfBuilding>`;
    expect(buildId(text('&apos;', '&quot;'))).toBe(buildId(text("'", '"')));
    expect(buildId(spec('title="&amp;lt;"'))).not.toBe(buildId(spec('title="&lt;"')));
  });

  it('reads a build with more entities than the parser library allows by default', () => {
    const many = '&amp;'.repeat(150_000);
    const text = (item: string): string =>
      `<PathOfBuilding><Items><Item id="1">${many}${item}</Item></Items></PathOfBuilding>`;
    expect(buildId(text('a'))).not.toBe(buildId(text('b')));
  });

  it('leaves out the notes, the import state and the view state, and nothing in another place', () => {
    const id = (inside: string): string => buildId(`<PathOfBuilding2>${inside}</PathOfBuilding2>`);
    const input = '<Input name="a" number="1"/>';
    const bare = id(`<Calcs>${input}</Calcs>`);
    const state = '<Notes>mine</Notes><Import exportParty="true"/><TreeView zoomX="3"/>';
    expect(id(`${state}<Calcs>${input}<Section id="x" collapsed="true"/></Calcs>`)).toBe(bare);
    expect(id('<Calcs><Input name="a" number="2"/></Calcs>')).not.toBe(bare);
    expect(buildId(spec('nodes="1"', '<Notes><Note nodeId="1">x</Note></Notes>'))).toBe(
      buildId(spec('nodes="1"')),
    );
    expect(id('<Party><Notes>x</Notes></Party>')).not.toBe(id('<Party/>'));
  });

  it('throws for a text that is no build', () => {
    expect(() => buildId('<PathOfBuilding>')).toThrow('no id for this text');
  });
});

describe('the XML of a build', () => {
  it.each([
    ['', 'empty'],
    [' \n', 'empty'],
    ['MZ a program', 'no XML'],
    ['<A><B></A>', 'cut in the middle'],
    ['<A><B></A></B>', 'cut in the middle'],
    ['<A><B/>', 'cut in the middle'],
    ['<A b="1"', 'cut in the middle'],
    ['<A><!-- b</A>', 'cut in the middle'],
    ['<A/><B/>', 'behind its root'],
    ['<A></A></A>', 'behind its root'],
    ['<!DOCTYPE A><A/>', 'DOCTYPE'],
    ['<!DOCTYPE A [<!ENTITY a "aaaa"><!ENTITY b "&a;&a;&a;">]><A>&b;</A>', 'DOCTYPE'],
    ['<!doctype A><A/>', 'DOCTYPE'],
  ])('%j is refused: %s', (text, reason) => {
    const read = parseBuildXml(text);
    expect(read.ok ? 'taken' : read.error).toContain(reason);
  });

  it('is refused at every place the text is cut', () => {
    const whole = `<?xml version="1.0"?>\n<PathOfBuilding>\n<Build level="1"/><Items><Item id="1">a &amp; b</Item></Items></PathOfBuilding>`;
    expect(parseBuildXml(whole).ok).toBe(true);
    for (let end = 0; end < whole.length; end += 1) {
      expect(parseBuildXml(whole.slice(0, end)).ok, whole.slice(0, end)).toBe(false);
    }
  });

  it('may hold comments, CDATA and tags that cross lines', () => {
    const read = parseBuildXml(
      '<A\r\n b="1"><!-- c --><C>x</C\r\n>\r\n<D><![CDATA[<e>]]></D></A>\r\n',
    );
    const none = new Map<string, string>();
    expect(read).toEqual({
      ok: true,
      value: {
        name: 'A',
        attributes: new Map([['b', '1']]),
        children: [
          { name: 'C', attributes: none, children: ['x'] },
          '\n',
          { name: 'D', attributes: none, children: ['<e>'] },
        ],
      },
    });
  });
});

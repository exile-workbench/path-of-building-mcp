// Test kit of the Squire: the build of the pull request that brought him, the same build with him changed, and his gear in GGG's JSON.
// Test code only: nothing in the package imports it.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Outputs } from '../src/engine/protocol.ts';
import { gem, item, support, type GemJson, type ItemJson } from './import.testkit.ts';

/** Level 96, the Squire is the main skill. Not in the corpus: its cases are PoB's own names, and his `Squire.` ones are this module's. */
export const squireXml = (): string =>
  readFileSync(
    join(import.meta.dirname, '../../../tools/pob-corpus/builds/p2-squire.xml'),
    'utf8',
  ).replaceAll('\r\n', '\n');

/** `text` with each pair put in place, or an error where the build does not hold the first of it. */
const swapped = (text: string, ...pairs: readonly (readonly [string, string])[]): string =>
  pairs.reduce((now, [from, to]) => {
    if (!now.includes(from)) {
      throw new Error(`the build holds no ${from}`);
    }
    return now.replaceAll(from, to);
  }, text);

/** The first gem in the text by the name, or an error by `swapped` where there is none. */
const gemTag = (xml: string, name: string): string =>
  new RegExp(`<Gem [^>]*nameSpec="${name}"[^>]*/>`, 'u').exec(xml)?.[0] ?? name;

/** The same character with his Tornado as the main skill. */
export const otherMainXml = (): string =>
  swapped(squireXml(), ['mainSocketGroup="2"', 'mainSocketGroup="4"']);

/** The same with the group switched off that his passive grants: PoB switches the gem in it on again by itself. */
export const hisGroupOffXml = (): string =>
  otherMainXml().replace(
    /<Skill enabled="true"(?=[^>]*source="Tree:52006")/u,
    '<Skill enabled="false"',
  );

/** Two different skills in him, and the config says how many he used, or nothing of it. */
export const twoSkillsXml = (used: number | null): string => {
  const xml = squireXml();
  const first = gemTag(xml, 'Whirling Assault');
  const second = swapped(
    first,
    ['Whirling Assault', 'Ice Strike'],
    ['WhirlingAssault', 'IceStrike'],
  );
  const option = used === null ? '' : `<Input name="squireSkillsUsed" number="${String(used)}"/>`;
  return swapped(
    xml,
    [first, `${first}${second}`],
    ['<Input name="squireSkillsUsed" number="1"/>', option],
  );
};

/** Sunder in the place of his Whirling Assault. */
export const sunderXml = (): string => {
  const xml = squireXml();
  const whirling = gemTag(xml, 'Whirling Assault');
  return swapped(xml, [
    whirling,
    swapped(whirling, ['Whirling Assault', 'Sunder'], ['WhirlingAssault', 'Sunder']),
  ]);
};

/** Fire Penetration II in him beside his Whirling Assault: his hits ignore the fire resistance. */
export const ignoresFireXml = (): string => {
  const xml = squireXml();
  const whirling = gemTag(xml, 'Whirling Assault');
  const penetration =
    '<Gem level="1" quality="0" enabled="true" count="1" enableGlobal1="true" enableGlobal2="true" nameSpec="Fire Penetration II" gemId="Metadata/Items/Gems/SkillGemFirePenetrationSupportTwo" skillId="SupportFirePenetrationPlayerTwo"/>';
  return swapped(xml, [whirling, `${whirling}${penetration}`]);
};

/** A Tempest Bell before his Whirling Assault, for which PoB counts no damage. PoB itself always writes which one is the main skill, a site may not. */
export const bellFirstXml = (says: 'the first as main' | 'no main skill'): string => {
  const xml = squireXml();
  const first = gemTag(xml, 'Whirling Assault');
  const bell = swapped(
    first,
    ['Whirling Assault', 'Tempest Bell'],
    ['WhirlingAssault', 'TempestBell'],
  );
  const both = swapped(xml, [first, `${bell}${first}`]);
  return says === 'the first as main' ? both : swapped(both, [' skillMinionSkill="1"', '']);
};

/** The character at level 60: his passive grants the gem at level 14 then, which gives the Squire 84 of each attribute and not 120. */
export const weakXml = (): string =>
  swapped(squireXml(), ['className="Duelist" level="96"', 'className="Duelist" level="60"']);

/** The gem names no set, as in a code of a site that does not know him: PoB takes the player's then. */
export const noGearXml = (): string =>
  squireXml()
    .replaceAll(/ skillMinionItemSet(?:Calcs)?="2"/gu, '')
    .replace(/<ItemSet id="2" [^>]*>[\s\S]*?<\/ItemSet>/u, '');

/** No gear on him, and his group counted in PoB's sum over the marked skills. */
export const noGearInSumXml = (): string =>
  noGearXml().replace(
    /includeInFullDPS="false"(?=[^>]*source="Tree:52006")/u,
    'includeInFullDPS="true"',
  );

/** His gem names a set that is the player's: the one in use, or the first of the list while another one is in use. */
export const playersSetXml = (named: 'in use' | 'first'): string =>
  named === 'in use'
    ? swapped(squireXml(), ['activeItemSet="1"', 'activeItemSet="2"'])
    : swapped(
        squireXml(),
        ['activeItemSet="1"', 'activeItemSet="2"'],
        ['skillMinionItemSet="2"', 'skillMinionItemSet="1"'],
      );

/** His Holyflame Link, which the helmet grants, on weapon set 2 alone and with one gem in it switched off. */
export const linkOnSecondSetXml = (): string => {
  const xml = squireXml();
  const [group = 'no group of the helmet'] =
    /<Skill [^>]*slot="Helmet"[^>]*>[\s\S]*?<\/Skill>/u.exec(xml) ?? [];
  const at = group.lastIndexOf('enabled="true"');
  return swapped(xml, [
    group,
    `${group.slice(0, at)}enabled="false"${group.slice(at + 'enabled="true"'.length)}`
      .replace('set1="true"', 'set1="false"')
      .replace('set3="true"', 'set3="false"'),
  ]);
};

/** What PoB itself counts on this pin, read off its own pass. */
export const HIS = {
  'Squire.TotalDPS': 2_217_258.731_968_37,
  'Squire.CombinedDPS': 2_263_228.149_681_99,
  'Squire.Speed': 0.727_438_016_528_93,
  'Squire.Life': 2180,
  'Squire.Toughness': 48,
  'Squire.StunThreshold': 1832.8,
  'Squire.LifeRegenRecovery': 0,
  'Squire.MovementSpeedMod': 2.75,
  'Squire.TotalEHP': 106_726.283_650_99,
} as const;

export const hisOutputs = (outputs: Outputs): Outputs =>
  new Map([...outputs].filter(([name]) => name.startsWith('Squire.')));

export const playersOutputs = (outputs: Outputs): Outputs =>
  new Map([...outputs].filter(([name]) => !/^(?:Squire|Minion)\./u.test(name)));

export const normalItem = (base: string): string =>
  ['Rarity: NORMAL', base, 'Implicits: 0'].join('\n');

export const PLAIN_GLOVES = 'Rarity: NORMAL\nKnightly Mitts\nImplicits: 0';

/** The skill in GGG's JSON, by the shape of its other skills. */
export const summonSquire = (): GemJson =>
  gem('Summon Squire', [gem('Whirling Assault'), support('Rage III')]);

/** His gear as PoB's importer reads it (`vendor/pob2/src/Classes/ImportTab.lua`, `charData.squire`). No answer of GGG with a Squire was seen yet. */
export const hisGear = (): readonly ItemJson[] => [
  item('his-staff', 'Bolting Quarterstaff', {
    inventoryId: 'MercenaryCompanionWeapon',
    frameType: 2,
    name: 'Some Post',
    explicitMods: ['Adds 100 to 200 Physical Damage', 'A line nobody knows'],
  }),
  item('his-gloves', 'Knightly Mitts', { inventoryId: 'MercenaryCompanionGloves' }),
];

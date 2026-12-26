// @layer module. S43 R38, AC28: a tree that was put on another build is whole, or the missing part has a name. The level's points are held against PoB's own tables.
import { bundleReader } from '@exile-workbench/config/testing';
import { describe, expect, it } from 'vitest';
import { xmlOf } from '../../test/corpus.testkit.ts';
import type { Passive } from '../engine/protocol.ts';
import { missingParts, pointsOver, treeParts, type SpentPoints } from './tree.ts';

const item = (id: string, name: string): string =>
  `<Item id="${id}">Rarity: RARE\n${name}\nCobalt Jewel\nImplicits: 0\n</Item>`;

const POE1 = `<PathOfBuilding><Items>${item('4', 'Kraken Eye')}${item('9', 'Storm Bliss')}</Items>
<Tree activeSpec="2"><Spec title="levelling" treeVersion="3_26" classId="1" ascendClassId="1" nodes="1"/>
<Spec treeVersion="3_27" classId="3" ascendClassId="2" secondaryAscendClassId="nil" clusterHashFormatVersion="2"
 nodes="10,20,30,65600,65601" masteryEffects="{20,777}">
<Sockets><Socket nodeId="30" itemId="4"/><Socket nodeId="31" itemId="0"/></Sockets>
<Overrides><Override nodeId="10" dn="Tattoo of the Ngamahu Firewalker" icon="" activeEffectImage="">x</Override></Overrides>
</Spec></Tree></PathOfBuilding>`;

const POE2 = `<PathOfBuilding2><Items/><Tree activeSpec="1"><Spec treeVersion="1_0" classId="2" classInternalId="2" ascendClassId="1"
 ascendancyInternalId="Ranger1" secondaryAscendClassId="nil" nodes="10,20,30,40" masteryEffects="">
<WeaponSet1 nodes="20"/><WeaponSet2 nodes="30"/>
<Overrides><VariantOverride nodeId="40" effectId="5"/><AttributeOverride strNodes="10" dexNodes="" intNodes=""/></Overrides>
</Spec></Tree></PathOfBuilding2>`;

/** The part that is missing when `from` of the asked build came back as `to`. */
const lost = (xml: string, from: string, to: string): readonly string[] => {
  const readBack = xml.replace(from, to);
  expect(readBack, from).not.toBe(xml);
  return missingParts(treeParts(xml), treeParts(readBack));
};

describe('a tree read back', () => {
  it('is refused with the part that is missing', () => {
    expect({
      version: lost(POE1, '"3_27"', '"3_26"'),
      class: lost(POE1, 'classId="3"', 'classId="4"'),
      ascendancy: lost(POE1, 'ascendClassId="2"', 'ascendClassId="0"'),
      second: lost(POE1, 'secondaryAscendClassId="nil"', 'secondaryAscendClassId="1"'),
      passive: lost(POE1, '"10,20,', '"20,'),
      cluster: lost(POE1, ',65601"', '"'),
      mastery: lost(POE1, '{20,777}', '{20,778}'),
      tattoo: lost(POE1, 'Ngamahu Firewalker', 'Ngamahu Shaman'),
      jewel: lost(POE1, '<Socket nodeId="30" itemId="4"/>', ''),
      otherJewel: lost(POE1, 'itemId="4"', 'itemId="9"'),
      ownJewelLeft: lost(POE1, 'itemId="0"', 'itemId="9"'),
    }).toStrictEqual({
      version: ['tree version'],
      class: ['class'],
      ascendancy: ['ascendancy'],
      second: ['ascendancy'],
      passive: ['passives'],
      cluster: ['cluster jewel passives'],
      mastery: ['mastery picks'],
      tattoo: ['tattoos'],
      jewel: ['jewels'],
      otherJewel: ['jewels'],
      ownJewelLeft: ['jewels'],
    });
    expect({
      ascendancy: lost(POE2, '"Ranger1"', '"Ranger2"'),
      onSet1: lost(POE2, '<WeaponSet1 nodes="20"/>', ''),
      onOtherSet: lost(POE2, '<WeaponSet2 nodes="30"/>', '<WeaponSet3 nodes="30"/>'),
      variant: lost(POE2, 'effectId="5"', 'effectId="6"'),
      attribute: lost(POE2, 'strNodes="10" dexNodes=""', 'strNodes="" dexNodes="10"'),
    }).toStrictEqual({
      ascendancy: ['ascendancy'],
      onSet1: ['weapon-set passives'],
      onOtherSet: ['weapon-set passives'],
      variant: ['variant picks'],
      attribute: ['attribute picks'],
    });
  });

  it('is whole with new item ids, other names, start passives PoB added and an attribute of a passive not taken', () => {
    const renumbered = POE1.replaceAll(/(itemI|Item i)d="4"/gu, '$1d="44"').replace(
      ' nodes="10,',
      ' nodes="5,10,',
    );
    expect(renumbered).toContain('itemId="44"');
    expect(missingParts(treeParts(POE1), treeParts(renumbered))).toStrictEqual([]);
    expect(lost(POE2, 'strNodes="10"', 'strNodes="10,99"')).toStrictEqual([]);
    expect(
      missingParts(treeParts(POE2.replace('strNodes="10"', 'strNodes="10,99"')), treeParts(POE2)),
    ).toStrictEqual([]);
  });

  it('is whole when a file older than PoB 2s class ids or cluster ids comes back with the new ones', () => {
    const oldClass = POE2.replace(
      'treeVersion="1_0" classId="2" classInternalId="2" ascendClassId="1"\n ascendancyInternalId="Ranger1"',
      'treeVersion="0_2" classId="1" ascendClassId="1"',
    );
    const newClass = POE2.replace('"1_0" classId="2"', '"0_2" classId="8"');
    expect(missingParts(treeParts(oldClass), treeParts(newClass))).toStrictEqual([]);

    const oldClusters = POE1.replace(' clusterHashFormatVersion="2"', '');
    const newClusters = POE1.replace('65600,65601', '70000,70001');
    expect(missingParts(treeParts(oldClusters), treeParts(newClusters))).toStrictEqual([]);
    expect(
      missingParts(treeParts(oldClusters), treeParts(POE1.replace('65600,65601', '70000'))),
    ).toStrictEqual(['cluster jewel passives']);
  });

  it('names what one corpus tree lacks of another and nothing of itself', () => {
    const twoSets = treeParts(xmlOf('p2-made-two-sets'));
    const clusters = treeParts(xmlOf('p1-cospri-coc'));
    const tattooed = treeParts(xmlOf('p1-rf-stages'));

    expect([twoSets.weaponSets.size, twoSets.attributes.size].every((size) => size > 0)).toBe(true);
    expect([...clusters.passives].some((id) => Number(id) >= 65_536)).toBe(true);
    expect(clusters.jewels.size).toBeGreaterThan(0);
    expect(tattooed.tattoos.size + tattooed.masteries.size).toBeGreaterThan(0);
    for (const tree of [twoSets, clusters, tattooed]) {
      expect(missingParts(tree, tree)).toStrictEqual([]);
    }
    expect(missingParts(twoSets, treeParts(xmlOf('p2-flameblast')))).toEqual(
      expect.arrayContaining(['class', 'passives', 'weapon-set passives', 'attribute picks']),
    );
  });
});

const passives = (counts: Readonly<Record<'0' | '1' | '2', number>>): readonly Passive[] =>
  Object.entries(counts).flatMap(([set, count]) =>
    Array.from({ length: count }, (_, index) => ({
      id: Number(set) * 1000 + index,
      name: 'Travel',
      type: 'Normal',
      ascendancy: null,
      isQuestReward: false,
      choice: null,
      weaponSet: Number(set),
      lines: [],
    })),
  );
const spent = (
  counts: Readonly<Record<'0' | '1' | '2', number>>,
  outputs: SpentPoints['outputs'] = new Map(),
): SpentPoints => {
  const allocated = passives(counts);
  return {
    facts: {
      identity: { passives: allocated.length, ascendancyPassives: 8 },
      passives: { allocated, asked: [], unknown: [], questRewards: null },
    },
    outputs,
  };
};

describe('the points of a level', () => {
  it('cover a tree or say how many are missing, in each weapon set', () => {
    // Level 90 gives 89 and the quests 24: 93 for both sets and 20 of one set cost 113.
    expect(pointsOver(spent({ 0: 93, 1: 20, 2: 20 }), 90, 'poe2')).toStrictEqual([]);
    expect(pointsOver(spent({ 0: 95, 1: 20, 2: 20 }), 90, 'poe2')).toStrictEqual([
      { of: 'passives', over: 2 },
    ]);
    expect(pointsOver(spent({ 0: 40, 1: 25, 2: 27 }), 90, 'poe2')).toStrictEqual([
      { of: 'weapon set 1', over: 1 },
      { of: 'weapon set 2', over: 3 },
    ]);
    const extra = new Map([
      ['ExtraPoints', 2],
      ['PassivePointsToWeaponSetPoints', 3],
    ]);
    expect(pointsOver(spent({ 0: 95, 1: 20, 2: 20 }, extra), 90, 'poe2')).toStrictEqual([]);
    expect(pointsOver(spent({ 0: 40, 1: 25, 2: 27 }, extra), 90, 'poe2')).toStrictEqual([]);
    expect(pointsOver(spent({ 0: 123, 1: 0, 2: 0 }), 100, 'poe1')).toStrictEqual([
      { of: 'passives', over: 1 },
    ]);
    expect(pointsOver(spent({ 0: 12, 1: 0, 2: 0 }), 11, 'poe1')).toStrictEqual([
      { of: 'passives', over: 2 },
    ]);
  });

  it('are those of the quest tables of both PoBs', () => {
    const read = (path: string): string =>
      Buffer.from(bundleReader(new URL('../../../../', import.meta.url))(path)).toString('utf8');
    const given = (game: 'poe1' | 'poe2', level: number): number =>
      1000 - (pointsOver(spent({ 0: 1000, 1: 0, 2: 0 }), level, game)[0]?.over ?? 0) - (level - 1);
    for (const [game, vendor, count] of [
      ['poe1', 'pob1', 11],
      ['poe2', 'pob2', 7],
    ] as const) {
      const acts = [
        ...read(`vendor/${vendor}/src/Modules/Build.lua`).matchAll(
          /^\t+(?:\[\d+\] = )?\{ level = (\d+), questPoints = (\d+) \},/gmu,
        ),
      ].map(([, level, points]) => [Number(level), Number(points)] as const);
      expect(acts).toHaveLength(count);
      expect(acts.map(([level]) => [level, given(game, level)])).toStrictEqual(acts);
    }
  });
});

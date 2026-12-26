// @layer module. S43 R34, AC30: two texts are the same build or the difference has a name, and a part without one is told by its element.
import { describe, expect, it } from 'vitest';
import { xmlOf } from '../../test/corpus.testkit.ts';
import type { Difference } from './difference.ts';
import { differencesOf } from './same.ts';

const inWords = ({ part, set, place, what, mine, theirs }: Difference): string => {
  const idle = set?.active === 'no' ? `${set.title}: ` : '';
  return `${idle}${[part, place, what].filter((word) => word !== '').join(' ')}: ${String(mine)} -> ${String(theirs)}`;
};

const told = (mine: string, theirs: string): unknown => {
  const answer = differencesOf(mine, theirs);
  return answer.kind === 'same'
    ? 'same'
    : {
        named: answer.named.map(inWords),
        notNamed: answer.notNamed.map(({ element, where }) => `${element} | ${where}`),
      };
};

const changed = (xml: string, from: string | RegExp, to: string): string => {
  const other = xml.replace(from, to);
  expect(other, String(from)).not.toBe(xml);
  return other;
};
const compared = (xml: string, from: string | RegExp, to: string): unknown =>
  told(xml, changed(xml, from, to));
const named = (...lines: readonly string[]): unknown => ({ named: lines, notNamed: [] });

const listsReversed = (xml: string): string =>
  xml.replaceAll(
    / nodes="([\d,]+)"/gu,
    (_, list: string) => ` nodes="${list.split(',').toReversed().join(',')}"`,
  );

describe('two saves', () => {
  it('are the same build in another order and differ by one gem level', () => {
    for (const build of ['p2-made-two-sets', 'p1-cospri-coc']) {
      const xml = xmlOf(build);
      const other = changed(
        listsReversed(xml),
        /<Gem ([^ ]+="[^"]*") ([^ ]+="[^"]*")/u,
        '<Gem $2 $1',
      );

      expect(listsReversed(xml), build).not.toBe(xml);
      expect(told(xml, other), build).toBe('same');
    }
    expect(compared(xmlOf('p2-made-two-sets'), / level="19"/u, ' level="20"')).toStrictEqual(
      named('gem Lightning Arrow in Lightning Arrow level: 19 -> 20'),
    );
  });

  it('of two games or with a broken text have no answer', () => {
    expect(() => differencesOf('<PathOfBuilding>', '<PathOfBuilding/>')).toThrow(/no build/u);
  });
});

const gem = (name: string, more = ''): string =>
  `<Gem nameSpec="${name}" skillId="${name.replaceAll(' ', '')}" level="20" quality="0"${more}/>`;
const group = (gems: string, more = ''): string => `<Skill enabled="true"${more}>${gems}</Skill>`;
const skills = (...groups: readonly string[]): string =>
  `<PathOfBuilding><Skills activeSkillSet="1"><SkillSet id="1" title="">${groups.join('')}</SkillSet></Skills></PathOfBuilding>`;

describe('two sets of skills', () => {
  it('pair a group by its skill and name the gems that differ', () => {
    const mine = skills(
      group(gem('Spark') + gem('Support Crit') + gem('Support Pierce')),
      group(gem('Spark') + gem('Support Chain')),
    );
    const theirs = skills(
      group(gem('Spark') + gem('Support Chain')),
      group(gem('Spark') + gem('Support Crit') + gem('Support Fork')),
    );
    expect(told(mine, theirs)).toStrictEqual({
      named: ['gem Spark gem: Support Pierce -> null', 'gem Spark gem: null -> Support Fork'],
      notNamed: ['Skills/SkillSet/Skill (the order) | set 1'],
    });
  });

  it('name a group by a skill an item gives, by one of two skills, and when only one build has it', () => {
    const fromItem = group(gem('Spark'), ' source="Item:3:Bow"');
    const two = group(gem('Ice Shot') + gem('Frenzy'));
    expect(told(skills(fromItem, two), skills(group(gem('Spark')), two))).toStrictEqual(
      named('skill-group Spark source: Item:3:Bow -> null'),
    );
    expect(told(skills(two), skills(group(gem('Frenzy'))))).toStrictEqual(
      named('gem Ice Shot, Frenzy gem: Ice Shot -> null'),
    );
    expect(told(skills(two), skills(two, fromItem))).toStrictEqual(
      named('skill-group Spark group: null -> Spark'),
    );
    expect(told(skills(group(gem('Spark'))), skills(group(gem('Arc'))))).toStrictEqual(
      named('skill-group Spark group: Spark -> null', 'skill-group Arc group: null -> Arc'),
    );
  });

  it('name each copy of a gem with another level or quality', () => {
    const mine = skills(group(gem('Spark') + gem('Spark')));
    const second = mine.replace(
      /level="20" quality="0"\/><\/Skill>/u,
      'level="3" quality="20"/></Skill>',
    );
    expect(told(mine, second)).toStrictEqual(
      named(
        'gem Spark in Spark, Spark level: 20 -> 3',
        'gem Spark in Spark, Spark quality: 0 -> 20',
      ),
    );
  });
});

const RING = 'Rarity: RARE\nStorm Bliss\nIron Ring\nUnique ID: 1\nImplicits: 0\n';
const items = (ring: string, more = ''): string =>
  `<PathOfBuilding2><Items activeItemSet="1"><Item id="1">${ring}</Item>${more}<ItemSet id="1" title="Mapping"><Slot name="Ring 1" itemId="1"/><Slot name="Charm 1" itemId="0"/></ItemSet></Items></PathOfBuilding2>`;

describe('two sets of items', () => {
  it('name the lines that differ by slot, at their rolls', () => {
    const mine = items(`${RING}{range:0.5}+(10-20) to maximum Life\n+5 to Strength`);
    const theirs = items(`${RING}{range:1}+(10-20) to maximum Life\nCorrupted`);
    expect(told(mine, theirs)).toStrictEqual(
      named(
        'item Ring 1 line: +15 to maximum Life -> +20 to maximum Life',
        'item Ring 1 line: +5 to Strength -> null',
        'item Ring 1 mark: null -> Corrupted',
      ),
    );
  });

  it('tell what has no name: another number of an item, another order or writing of its lines', () => {
    const text = `${RING}+5 to Strength\n+5 to Dexterity`;
    const xml = items(text);
    expect(told(xml, xml.replaceAll(/(itemI|Item i)d="1"/gu, '$1d="8"'))).toStrictEqual({
      named: [],
      notNamed: ['Items/ItemSet/Slot@itemId | Ring 1', 'Items/Item@id | not worn, item 1'],
    });
    expect(told(xml, items(`${RING}+5 to Dexterity\n+5 to Strength`))).toStrictEqual({
      named: [],
      notNamed: ['Items/Item (its lines) (the order) | Ring 1'],
    });
    expect(told(xml, items(text.replace('\n+5 to D', '\n  +5 to D')))).toStrictEqual({
      named: [],
      notNamed: ['Items/Item (how its text is written) | Ring 1'],
    });
  });

  it('tell a roll that stands beside the text alone, also next to a line that differs', () => {
    const rolls = (...list: readonly string[]): string =>
      list.map((roll, index) => `<ModRange id="${String(index + 1)}" range="${roll}"/>`).join('');
    const line = '(10-20)% increased Damage\n{range:0.5}+(1-9) to Strength';
    const mine = items(`${RING}{range:0.2}${line}${rolls('0.2', '0.5')}`);
    const both = items(`${RING}{range:0.4}${line}${rolls('0.4', '0.5')}`);
    const hidden = items(`${RING}{range:0.4}${line}${rolls('0.4', '0.9')}`);
    const difference = 'item Ring 1 line: 12% increased Damage -> 14% increased Damage';
    expect(told(mine, both)).toStrictEqual(named(difference));
    expect(told(mine, hidden)).toStrictEqual({
      named: [difference],
      notNamed: ['Items/Item/ModRange | Ring 1'],
    });
  });

  it('name an item nothing wears and one that only one build wears', () => {
    const spare = `<Item id="2">Rarity: UNIQUE\nCirclet\nRing\nImplicits: 0\n</Item>`;
    expect(told(items(RING), items(RING, spare))).toStrictEqual(
      named('item not worn, item 2 item: null -> Circlet, Ring'),
    );
    expect(
      compared(items(RING), 'name="Ring 1" itemId="1"', 'name="Ring 1" itemId="0"'),
    ).toStrictEqual(named('item Ring 1 item: Storm Bliss, Iron Ring -> null'));
  });
});

const tree = (specs: string, active = '1'): string =>
  `<PathOfBuilding2><Tree activeSpec="${active}">${specs}</Tree></PathOfBuilding2>`;
const spec = (nodes: string, more = '', title = 'Mapping'): string =>
  `<Spec title="${title}" treeVersion="1_0" classId="2" nodes="${nodes}">${more}</Spec>`;

describe('two trees', () => {
  it('name passives, picks, the class and the version', () => {
    const picks = (dex: string, variant: string): string =>
      `<WeaponSet1 nodes="2"/><Overrides><VariantOverride nodeId="3" effectId="${variant}"/><AttributeOverride strNodes="" dexNodes="${dex}" intNodes=""/></Overrides>`;
    const theirs = tree(spec('2,3,4', picks('', '8'))).replace('"1_0"', '"0_4"');
    expect(told(tree(spec('1,2,3', picks('1', '7'))), theirs)).toStrictEqual(
      named(
        'tree tree version: 1_0 -> 0_4',
        'passive 1 taken: taken -> null',
        'passive 4 taken: null -> taken',
        'attribute pick 1 pick: Dexterity -> null',
        'variant pick 3 pick: 7 -> 8',
      ),
    );
    expect(
      compared(tree(spec('1,2', picks('1', '7'))), '<WeaponSet1', '<WeaponSet2'),
    ).toStrictEqual(named('weapon-set passive 2 pick: 1 -> 2'));
  });

  it('name a mastery, a tattoo and the jewels by socket', () => {
    const xml = `<PathOfBuilding><Items><Item id="4">Rarity: RARE\nKraken Eye\nCobalt Jewel\nImplicits: 0\n</Item></Items><Tree activeSpec="1"><Spec nodes="1,2" masteryEffects="{1,70}"><Sockets><Socket nodeId="2" itemId="4"/></Sockets><Overrides><Override nodeId="1" dn="Tattoo of the Turtle" icon="a">x</Override></Overrides></Spec></Tree></PathOfBuilding>`;
    expect(compared(xml, '{1,70}', '{1,71}')).toStrictEqual(named('mastery pick 1 pick: 70 -> 71'));
    expect(compared(xml, 'Turtle', 'Whale')).toStrictEqual(
      named('tattoo 1 pick: Tattoo of the Turtle -> Tattoo of the Whale'),
    );
    expect(compared(xml, 'icon="a"', 'icon="b"')).toStrictEqual({
      named: [],
      notNamed: ['Tree/Spec/Overrides/Override@icon | 1'],
    });
    expect(compared(xml, 'nodeId="2" itemId="4"', 'nodeId="2" itemId="0"')).toStrictEqual(
      named('jewel Jewel 2 item: Kraken Eye, Cobalt Jewel -> null'),
    );
  });

  it('say which sets are in use, and in which of the others the difference stands', () => {
    const both = spec('1', '', 'Campaign') + spec('1,2', '', 'Endgame');
    expect(told(tree(both), tree(both, '2'))).toStrictEqual(
      named('active-set tree in use: Campaign (1) -> Endgame (2)'),
    );
    expect(
      told(tree(both), tree(spec('1', '', 'Campaign') + spec('1', '', 'Endgame'))),
    ).toStrictEqual(named('Endgame: passive 2 taken: taken -> null'));
    // Another build: the trees in use belong together, whatever they are called.
    expect(told(tree(spec('1,3', '', 'Mine')), tree(both, '2'))).toStrictEqual(
      named(
        'active-set tree in use: Mine (1) -> Endgame (2)',
        'set tree title: Mine -> Endgame',
        'set tree set: null -> Campaign',
        'passive 3 taken: taken -> null',
        'passive 2 taken: null -> taken',
      ),
    );
  });
});

describe('two other builds', () => {
  it('are compared by the sets in use, under two ids', () => {
    const config = (id: string, value: string): string =>
      `<PathOfBuilding2><Config activeConfigSet="${id}"><ConfigSet id="1" title="Mapping"/><ConfigSet id="${id}" title="Boss"><Input name="enemyIsBoss" string="${value}"/></ConfigSet></Config></PathOfBuilding2>`;
    expect(told(config('2', 'None'), config('3', 'Uber'))).toStrictEqual(
      named(
        'active-set config in use: Boss (2) -> Boss (3)',
        'config enemyIsBoss value: None -> Uber',
      ),
    );
  });
});

describe('a config and a character', () => {
  it('name each option with both values, each line of custom modifiers and the main skill', () => {
    const config = (inside: string): string =>
      `<PathOfBuilding2><Config activeConfigSet="1"><ConfigSet id="1" title="">${inside}</ConfigSet></Config></PathOfBuilding2>`;
    const mine = config(
      '<Input name="enemyIsBoss" string="None"/><Input name="buffOnslaught" boolean="true"/><CustomModifierBlock title="Mine" enabled="true">+5 to Strength\n+6 to Dexterity</CustomModifierBlock>',
    );
    const theirs = config(
      '<Input name="enemyIsBoss" string="Pinnacle"/><CustomModifierBlock title="Mine" enabled="true">+6 to Dexterity</CustomModifierBlock>',
    );
    expect(told(mine, theirs)).toStrictEqual(
      named(
        'config enemyIsBoss value: None -> Pinnacle',
        'config buffOnslaught value: true -> null',
        'custom-mods Mine line: +5 to Strength -> null',
      ),
    );
    expect(compared(mine, 'boolean="true"', 'string="true"')).toStrictEqual({
      named: [],
      notNamed: [
        'Config/ConfigSet/Input@boolean | buffOnslaught',
        'Config/ConfigSet/Input@string | buffOnslaught',
      ],
    });
    expect(
      compared(xmlOf('p2-made-two-sets'), 'mainSocketGroup="1"', 'mainSocketGroup="2"'),
    ).toStrictEqual(
      named('main-skill skill: Lightning Arrow (group 1) -> Whirling Slash (group 2)'),
    );
  });
});

describe("the Squire's set", () => {
  const his = '<ItemSet id="9" title="sq"><Slot name="Gloves" itemId="1"/></ItemSet>';
  const xml = xmlOf('p2-made-two-sets');
  const withHim = changed(xml, '</Items>', `${his}</Items>`);
  const findings = (mine: string, theirs: string, ids: Parameters<typeof differencesOf>[2]) => {
    const answer = differencesOf(mine, theirs, ids);
    return answer.kind === 'same' ? [] : answer.named;
  };

  it('is no stage where one build has it', () => {
    expect(findings(xml, withHim, { mine: null, theirs: 9 })).toContainEqual({
      ...{ part: 'set', set: null, place: 'squire', what: 'set', mine: null, theirs: 'sq' },
    });
    expect(findings(xml, withHim, { mine: null, theirs: null })).toContainEqual({
      ...{ part: 'set', set: null, place: 'items', what: 'set', mine: null, theirs: 'sq' },
    });
  });

  it('is never paired with a stage, and holds his slots, in use', () => {
    const stage = changed(xml, '</Items>', '<ItemSet id="9" title="low"/></Items>');
    const lone = findings(stage, withHim, { mine: null, theirs: 9 });
    expect(lone.map(({ place, mine, theirs }) => [place, mine, theirs])).toEqual([
      ['items', 'low', null],
      ['squire', null, 'sq'],
    ]);

    const empty = changed(withHim, '<Slot name="Gloves" itemId="1"/></ItemSet>', '</ItemSet>');
    const [item] = findings(withHim, empty, { mine: 9, theirs: 9 });
    expect(item).toMatchObject({ part: 'item', place: 'Squire Gloves', set: { active: 'yes' } });
  });
});

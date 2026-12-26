// @layer unit. S43 R36 to R39: what the other build has and the first one has not, each as a list of changes of its own.
import { describe, expect, it } from 'vitest';
import { corpusState, mainSkill } from '../answers/answers.testkit.ts';
import type {
  BuildFacts,
  EquippedItem,
  Gem,
  ListRow,
  Passive,
  SkillGroup,
} from '../engine/protocol.ts';
import { groupWith, worn } from './compare.testkit.ts';
import { withBothHands } from './item-pieces.ts';
import { piecesOf, treeCandidate } from './pieces.ts';
import type { Pieces } from './piece.ts';

const BASE = corpusState('p2-made-two-sets').facts;

const facts = (over: Partial<BuildFacts> = {}): BuildFacts => ({
  ...{ ...BASE, skillGroups: [], items: [] },
  ...over,
});

const between = (mine: Partial<BuildFacts>, theirs: Partial<BuildFacts>): Pieces =>
  piecesOf('poe2', facts(mine), { other: { id: 'b1', facts: facts(theirs) }, config: [] });

const told = ({ pieces }: Pieces): unknown =>
  pieces.map((piece) => ('changes' in piece ? [piece.name, piece.changes] : [piece.name]));

const text = (rarity: string, name: string, ...lines: readonly string[]): string =>
  [`Rarity: ${rarity}`, name, 'Gold Ring', 'Implicits: 0', ...lines].join('\n');

const ring = (slot: string, name: string, ...lines: readonly string[]): EquippedItem =>
  worn(slot, lines, { name, text: text('RARE', name, ...lines) });

describe('a weapon', () => {
  const [sword, foil] = [ring('Weapon 1', 'Old Sword'), ring('Weapon 2', 'Old Foil')];
  const [bow, quiver] = [ring('Weapon 1', 'New Bow'), ring('Weapon 2', 'New Quiver')];
  const put = ({ slot, text: lines }: EquippedItem) => ({ kind: 'item', slot, text: lines });
  const toldWith = (found: Pieces, fitting: readonly string[]): unknown =>
    told(withBothHands(found, ({ name }) => fitting.some((slot) => name.startsWith(slot))));

  it('that does not go in alone is one piece with the other hand, each slot named once', () => {
    expect(toldWith(between({ items: [sword, foil] }, { items: [bow, quiver] }), [])).toEqual([
      [
        'Both hands: New Bow, Gold Ring and New Quiver, Gold Ring for Old Sword, Gold Ring and Old Foil, Gold Ring',
        [put(bow), put(quiver)],
      ],
    ]);
  });

  it('that goes in alone stays alone beside one that does not', () => {
    const found = between({ items: [sword] }, { items: [bow, quiver] });

    expect(toldWith(found, ['Weapon 1'])).toEqual([
      ['Weapon 1: New Bow, Gold Ring for Old Sword, Gold Ring', [put(bow)]],
      [expect.stringMatching(/^Both hands: /u), [put(bow), put(quiver)]],
    ]);
  });

  it('leaves no off hand that theirs has not', () => {
    const staff = ring('Weapon 1 Swap', 'New Staff');
    const own = [ring('Weapon 1 Swap', 'Old Sword'), ring('Weapon 2 Swap', 'Old Foil')];

    expect(toldWith(between({ items: own }, { items: [staff] }), [])).toEqual([
      [
        expect.stringMatching(
          /^Both hands of the second weapon set: New Staff, Gold Ring for Old/u,
        ),
        [put(staff), { kind: 'empty', slot: 'Weapon 2 Swap' }],
      ],
    ]);
  });
});

describe('an item', () => {
  it('is a piece in its slot, and none where both wear the same', () => {
    const same = ring('Ring 1', 'Doom Loop', '+50 to maximum Life');
    const next = ring('Ring 2', 'Storm Coil', '+30% to Fire Resistance');
    const old = ring('Ring 2', 'Rift Turn', '+10 to Strength');

    expect(told(between({ items: [same, old] }, { items: [same, next] }))).toEqual([
      [
        'Ring 2: Storm Coil, Gold Ring for Rift Turn, Gold Ring',
        [{ kind: 'item', slot: 'Ring 2', text: next.text }],
      ],
    ]);
  });

  it('that stands in the other ring slot is the same one, and the new ring takes the place of the one that goes', () => {
    const [a, b] = [ring('Ring 1', 'Going'), ring('Ring 2', 'Staying')];
    const [c, d] = [ring('Ring 1', 'Staying'), ring('Ring 2', 'Coming')];

    expect(told(between({ items: [a, b] }, { items: [c, d] }))).toEqual([
      [
        'Ring 1: Coming, Gold Ring for Going, Gold Ring',
        [{ kind: 'item', slot: 'Ring 1', text: d.text }],
      ],
    ]);
  });

  it('that is another copy of one unique names the lines that differ, with both values', () => {
    const copy = (roll: string): EquippedItem =>
      worn('Ring 1', [], {
        ...{ id: `i${roll}`, name: 'Blackheart', rarity: 'UNIQUE' },
        text: text('UNIQUE', 'Blackheart', `+${roll} to maximum Life`),
      });
    const pieces = between({ items: [copy('20')] }, { items: [copy('40')] });

    expect(pieces.pieces[0]?.about).toEqual([
      'Two copies of one unique: yours "+20 to maximum Life", theirs "+40 to maximum Life"',
    ]);
    expect(pieces.lacks).toEqual([]);
  });

  it('only one of the two wears: theirs is a piece, yours is only named', () => {
    const belt = worn('Belt', [], {
      ...{ name: 'Headhunter', rarity: 'UNIQUE', text: text('UNIQUE', 'Headhunter') },
    });
    const boots = ring('Boots', 'Dread Track');
    const pieces = between({ items: [boots] }, { items: [belt] });

    expect(pieces.pieces.map(({ name }) => name)).toEqual([
      'Belt: Headhunter, Gold Ring for nothing',
    ]);
    expect(pieces.onlyMine).toEqual(['Boots: Dread Track, Gold Ring']);
    expect(pieces.lacks).toEqual(['Headhunter, Gold Ring']);
  });

  it('in a socket of the tree goes with the tree', () => {
    const { pieces } = between({}, { items: [ring('Jewel 7960', 'Kraken Eye')] });

    expect(pieces).toMatchObject([{ changes: [{ kind: 'tree', fromBuildId: 'b1' }] }]);
  });
});

const gem = (name: string, over: Partial<Gem> = {}): Gem => ({
  ...{ name, support: true, enabled: true, level: 1, quality: 0, count: 1 },
  ...over,
});
const active = (name: string, over: Partial<Gem> = {}): Gem =>
  gem(name, { support: false, level: 20, ...over });

const arrow = (gems: readonly Gem[], over: Partial<SkillGroup> = {}): SkillGroup =>
  groupWith(['Lightning Arrow'], { gems, ...over });

describe('a skill group', () => {
  it('with another support and level is one piece, a gem for a gem, and its weapon sets are one of their own', () => {
    const mine = arrow([active('Lightning Arrow'), gem('Brutality I'), gem('Pierce')], {
      ...{ position: 2, weaponSets: [1, 2] },
    });
    const theirs = arrow(
      [active('Lightning Arrow', { level: 21 }), gem('Pierce'), gem('Bloodlust')],
      { weaponSets: [1] },
    );

    expect(told(between({ skillGroups: [mine] }, { skillGroups: [theirs] }))).toEqual([
      [
        'Lightning Arrow as they have it: Lightning Arrow, Pierce, Bloodlust',
        [
          { kind: 'gem', skill: '#2.1', set: 'Lightning Arrow', level: 21 },
          {
            ...{ kind: 'gem', skill: '#2.1', replace: 'Brutality I', with: 'Bloodlust' },
            ...{ level: 1, quality: 0, on: true },
          },
        ],
      ],
      [
        'Lightning Arrow in the weapon sets they use it in: 1',
        [{ kind: 'weapon-sets', skill: '#2.1', sets: [1] }],
      ],
    ]);
  });

  it('takes the part, the stages and the minion of the main skill', () => {
    const group = arrow([active('Lightning Arrow')]);
    const side = (part: string): Partial<BuildFacts> => ({
      skillGroups: [group],
      mainSkill: mainSkill('Lightning Arrow', { part, stages: 2 }),
    });

    expect(told(between(side('Arrow'), side('Beam')))).toEqual([
      [
        'Lightning Arrow as they have it: Lightning Arrow',
        [{ kind: 'skill-choices', skill: '#1.1', part: 'Beam' }],
      ],
    ]);
  });

  it('only they have is a new group, unless it is off or an item grants it', () => {
    const herald = groupWith(['Herald of Ash'], {
      ...{ position: 1, gems: [active('Herald of Ash'), gem('Clarity')], weaponSets: [2] },
    });
    const off = groupWith(['Frost Wall'], { position: 2, enabled: false });
    const granted = groupWith(['Purity of Ice'], { position: 3, grantedBy: 'Doom Veil' });
    const pieces = between(
      { skillGroups: [groupWith(['Barrage'])] },
      { skillGroups: [herald, off, granted] },
    );

    expect(told(pieces)).toEqual([
      [
        'Skill only they have: Herald of Ash, Clarity',
        [
          {
            kind: 'skill-group',
            gems: [
              { name: 'Herald of Ash', level: 20, quality: 0, on: true },
              { name: 'Clarity', level: 1, quality: 0, on: true },
            ],
            weaponSets: [2],
          },
        ],
      ],
    ]);
    expect(pieces.onlyMine).toEqual(['Skill: Barrage']);
    expect(pieces.onlyTheirs).toEqual([
      'Skill: Frost Wall, switched off there',
      'Skill: Purity of Ice, granted by Doom Veil',
    ]);
    expect(pieces.lacks).toEqual(['Herald of Ash']);
  });
});

describe('a gem this PoB does not know', () => {
  it('is no part of a piece, which says so, and a group in both weapon sets asks for none', () => {
    const lost = { ...BASE.lost, gems: ['Increased Duration'] };
    const phase = groupWith(['Phase Run'], {
      gems: [active('Phase Run'), gem('Increased Duration')],
      weaponSets: [1, 2],
    });
    const own = arrow([active('Lightning Arrow')]);
    const its = arrow([active('Lightning Arrow', { level: 21 }), gem('Increased Duration')]);
    const { pieces } = between({ skillGroups: [own] }, { lost, skillGroups: [its, phase] });

    const about = ['Without what this PoB does not know: Increased Duration'];
    expect(pieces).toEqual([
      {
        ...{ name: 'Lightning Arrow as they have it: Lightning Arrow', about, from: 'build' },
        changes: [{ kind: 'gem', skill: '#1.1', set: 'Lightning Arrow', level: 21 }],
      },
      {
        ...{ name: 'Skill only they have: Phase Run', about, from: 'build' },
        changes: [
          { kind: 'skill-group', gems: [{ name: 'Phase Run', level: 20, quality: 0, on: true }] },
        ],
      },
    ]);
  });
});

const passive = (id: number, line: string): Passive => ({
  ...{
    id,
    name: 'Attribute',
    type: 'Normal',
    ascendancy: null,
    isQuestReward: false,
    choice: null,
    weaponSet: 0,
    lines: [line],
  },
});
const taken = (...allocated: readonly Passive[]): Partial<BuildFacts> => ({
  passives: { ...BASE.passives, allocated },
});

describe('the tree', () => {
  it('is one piece when one pick alone differs, and none when it is the same', () => {
    const mine = taken(passive(1, '+5 to Strength'));
    const theirs = taken(passive(1, '+5 to Dexterity'));

    expect(between(mine, mine).pieces).toEqual([]);
    expect(between(mine, theirs).pieces).toMatchObject([
      { changes: [{ kind: 'tree', fromBuildId: 'b1' }] },
    ]);
  });

  it('of a stage says so, and two versions of the tree are named', () => {
    const other = facts({ identity: { ...BASE.identity, treeVersion: '0_1' } });
    const { pieces } = piecesOf('poe2', facts(), {
      other: { id: 'b1', stage: 'Late', facts: other },
      config: [],
    });

    expect(pieces).toMatchObject([
      { changes: [{ kind: 'tree', fromBuildId: 'b1', stage: 'Late' }] },
    ]);
    expect(pieces[0]?.about.join()).toContain(BASE.identity.treeVersion);
    expect(pieces[0]?.about.join()).toContain('0_1');
  });

  it('of another class is refused, the gear is not', () => {
    const { pieces } = between(
      {},
      { identity: { ...BASE.identity, className: 'Witch' }, items: [ring('Ring 1', 'Doom Loop')] },
    );

    expect(pieces).toMatchObject([
      { name: 'Ring 1: Doom Loop, Gold Ring for nothing', changes: [{ kind: 'item' }] },
      { refused: { code: 'does-not-fit' } },
    ]);
  });

  const xml = (nodes: string): string =>
    `<PathOfBuilding2><Items/><Tree activeSpec="1"><Spec treeVersion="1_0" classId="2" ascendClassId="1" nodes="${nodes}"/></Tree></PathOfBuilding2>`;
  const candidate = { name: 'the tree', changes: [], marks: [] } as const;
  const put = (nodes: string, passives: number): ListRow =>
    treeCandidate(candidate, {
      asked: xml('10,20'),
      after: {
        ...{ xml: xml(nodes), writesRefused: 0, outputs: new Map() },
        facts: facts({ identity: { ...BASE.identity, passives, ascendancyPassives: 0 } }),
      },
      ...{ level: 90, game: 'poe2' },
    });

  it('that PoB did not hold whole is no row and names the part', () => {
    const row = put('10', 1);

    expect(row).toMatchObject({ refused: { code: 'not-applied' } });
    expect('refused' in row ? row.refused.message : '').toMatch(/put on: passives$/u);
  });

  it('that needs more points than the level gives says so', () => {
    expect(put('10,20', 1)).toEqual(candidate);
    const row = put('10,20', 500);
    expect('marks' in row ? row.marks : []).toEqual([
      expect.stringMatching(/^needs \d+ more .+ than your level gives$/u),
    ]);
  });
});

describe('a config value', () => {
  it('and a block typed by hand are pieces, a block of yours alone is named', () => {
    const blocks = (...held: readonly (readonly [string, string])[]): Partial<BuildFacts> => ({
      config: {
        ...BASE.config,
        customMods: held.map(([title, line]) => ({ title, enabled: true, text: line })),
      },
    });
    const pieces = piecesOf('poe2', facts(blocks(['a', 'x'], ['mine', 'z'])), {
      other: { id: 'b1', facts: facts(blocks(['a', 'y'])) },
      config: [{ option: 'usePowerCharges', label: 'Charges?', mine: false, theirs: true }],
    });

    expect(pieces.pieces).toMatchObject([
      { changes: [{ kind: 'config', option: 'usePowerCharges', value: true }] },
      { changes: [{ kind: 'custom-mods', title: 'a', text: 'y', on: true }] },
    ]);
    expect(pieces.onlyMine).toEqual(['Custom modifiers "mine"']);
  });
});

describe('what the Squire wears', () => {
  const squire = {
    itemSetId: 2,
    itemSet: 'sq',
    skill: 'Sunder',
    disabled: null,
    read: [],
  } as const;
  const gloves = ring('Squire Gloves', 'New Mitts');

  it('is a piece where the first build has him, and nothing to put on where it has not', () => {
    expect(told(between({ squire }, { squire, items: [gloves] }))).toEqual([
      [
        'Squire Gloves: New Mitts, Gold Ring for nothing',
        [{ kind: 'item', slot: 'Squire Gloves', text: gloves.text }],
      ],
    ]);
    expect(told(between({}, { squire, items: [gloves] }))).toEqual([]);
  });
});

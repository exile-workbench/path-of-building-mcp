// The corpus: which builds are measured and which one change each case makes (the corpus spec C2, C3).
import type { Change } from '@exile-workbench/pob/protocol';

import { whatIfsOn, type WhatIf } from './what-ifs.ts';

type ConfigStep = { readonly option: string; readonly value: string | boolean };

export type Case = { readonly id: string } & (
  | WhatIf
  | { readonly kind: 'empty-slot'; readonly slot: string }
  | { readonly kind: 'equip-text'; readonly slot: string; readonly text: string }
  | { readonly kind: 'remove-passive'; readonly node: number }
  | { readonly kind: 'config'; readonly steps: readonly ConfigStep[] }
  | { readonly kind: 'custom-mods'; readonly text: string }
  // `skill` is the place in the group, from 1. Absent = the one the file chose.
  | { readonly kind: 'main-skill'; readonly group: number; readonly skill?: number }
  // Asked exactly as the engine is asked.
  | Extract<Change, { readonly kind: 'flask' | 'stage' | 'sets' }>
  | { readonly kind: 'refused'; readonly broken: 'root' | 'tree' | 'target' }
);

/** Lines on a ring that had none. `asks` is the output such a line is expected to leave as it was. */
type StillLines = {
  readonly slot: string;
  /** The ring with no lines: a line goes below it. */
  readonly ring: string;
  readonly lines: readonly {
    readonly id: string;
    readonly line: string;
    readonly asks: string;
  }[];
};

export type CorpusBuild = {
  readonly id: string;
  readonly vendor: 'pob1' | 'pob2';
  /** From the repo root: an XML file, or an export code on the first line. */
  readonly file: string;
  /** The build whose file this is, when the entry holds only the what-if cases on it: they have an expected file of their own. */
  readonly whatIfOf?: string;
  readonly cases: readonly Case[];
  readonly still?: StillLines;
};

const POB_TESTS = 'vendor/pob1/spec/TestBuilds/3.13';
const POBBIN = 'apps/browser-ext/test/fixtures/pobbin';

const empty = (slot: string): Case => ({ id: `empty ${slot}`, kind: 'empty-slot', slot });
const remove = (node: number, name: string): Case => ({
  id: `remove ${name}`,
  kind: 'remove-passive',
  node,
});
const boss = (...values: readonly string[]): Case => ({
  id: `boss ${values.join(', then ')}`,
  kind: 'config',
  steps: values.map((value) => ({ option: 'enemyIsBoss', value })),
});
const off = (option: string): Case => ({
  id: `${option} off`,
  kind: 'config',
  steps: [{ option, value: false }],
});
const mainSkill = (group: number, name: string): Case => ({
  id: `main skill ${name}`,
  kind: 'main-skill',
  group,
});

const flaskOff = (slot: string): Case => ({ id: `${slot} off`, kind: 'flask', slot, on: 'off' });

type Stage = {
  readonly name: string;
  readonly tree: number;
  readonly items: number;
  readonly skills: number;
  readonly config: number;
};
const stage = ({ name, ...sets }: Stage): Case => ({ id: `stage ${name}`, kind: 'stage', ...sets });

const UNREAD_LINE = 'Projectiles Return to you';
const bareRing = (base: string): string => `Rarity: RARE\nCorpus Loop\n${base}\nImplicits: 0`;
const ring = (base: string): readonly Case[] => {
  const text = `${bareRing(base)}\n+60 to maximum Life`;
  return [
    { id: 'equip a ring', kind: 'equip-text', slot: 'Ring 1', text },
    {
      id: 'equip a ring with a line PoB cannot read',
      kind: 'equip-text',
      slot: 'Ring 1',
      text: `${text}\n${UNREAD_LINE}`,
    },
  ];
};

// The same lines on both games: which of them stand still is the build's doing.
const still = (): StillLines => ({
  slot: 'Ring 1',
  ring: bareRing('Iron Ring'),
  lines: [
    { id: 'life', line: '+60 to maximum Life', asks: 'Life' },
    { id: 'cold resistance', line: '+40% to Cold Resistance', asks: 'ColdResist' },
    {
      id: 'damage on low life',
      line: '25% increased Damage while on Low Life',
      asks: 'CombinedDPS',
    },
    { id: 'attack damage', line: '25% increased Attack Damage', asks: 'CombinedDPS' },
    { id: 'cold damage', line: '25% increased Cold Damage', asks: 'CombinedDPS' },
    {
      id: 'a line read in part',
      line: "4% increased Cast Speed for each different Spell you've Cast in the last eight seconds",
      asks: 'Speed',
    },
  ],
});

// The kinds that need no detail of the build: run on the plainest build of each game.
const common = (): readonly Case[] => [
  boss('None'),
  boss('Uber'),
  boss('Uber', 'Pinnacle'),
  {
    id: 'mods immunity',
    kind: 'custom-mods',
    text: 'Maximum Life becomes 1, Immune to Chaos Damage',
  },
  { id: 'mods a line PoB cannot read', kind: 'custom-mods', text: UNREAD_LINE },
  { id: 'refused another root', kind: 'refused', broken: 'root' },
  { id: 'refused an unknown target version', kind: 'refused', broken: 'target' },
  // Last: after it PoB loads no build at all until it is started again.
  { id: 'refused an unknown tree', kind: 'refused', broken: 'tree' },
];

const poe1Plain = (): readonly CorpusBuild[] => [
  {
    id: 'p1-dual-savior',
    vendor: 'pob1',
    file: `${POB_TESTS}/Dual Savior.xml`,
    cases: [empty('Weapon 2'), mainSkill(1, 'Double Strike')],
  },
  {
    id: 'p1-vortex',
    vendor: 'pob1',
    file: `${POB_TESTS}/OccVortex.xml`,
    cases: [
      empty('Weapon 1'),
      empty('Body Armour'),
      empty('Amulet'),
      ...ring('Coral Ring'),
      remove(46_408, 'Fangs of the Viper'),
      remove(21_958, 'Cruel Preparation'),
      mainSkill(2, 'Storm Brand'),
      ...common(),
    ],
    still: still(),
  },
];

const poe1Clusters = (): readonly CorpusBuild[] => [
  {
    id: 'p1-cospri-coc',
    vendor: 'pob1',
    file: `${POB_TESTS}/Dual Wield Cospris CoC.xml`,
    cases: [
      empty('Ring 1'),
      empty('Ring 2'),
      empty('Flask 3'),
      empty('Jewel 2311'),
      empty('Jewel 7960'),
      remove(47_306, 'Throatseeker'),
      remove(35_894, 'Trickery'),
      off('conditionCritRecently'),
      mainSkill(6, 'Ice Spear'),
    ],
  },
  {
    id: 'p1-perforate',
    vendor: 'pob1',
    file: `${POB_TESTS}/Generals Perforate Zerker.xml`,
    cases: [
      empty('Gloves'),
      empty('Ring 1'),
      empty('Weapon 1 Swap'),
      empty('Jewel 2491'),
      remove(53_118, 'Barbarism'),
      remove(34_009, 'Master of the Arena'),
      off('conditionEnemyTaunted'),
    ],
  },
  {
    id: 'p1-toxic-rain',
    vendor: 'pob1',
    file: `${POB_TESTS}/Mirage Archer Toxic Rain.xml`,
    cases: [
      empty('Ring 2'),
      empty('Gloves'),
      empty('Jewel 21984'),
      remove(9864, 'Growth and Decay'),
      remove(8001, 'Lethal Assault'),
      mainSkill(2, 'Toxic Rain with Ballista Totem'),
      stage({ name: 'tree 1', tree: 1, items: 1, skills: 1, config: 1 }),
    ],
  },
];

const pobbin = (): readonly CorpusBuild[] => [
  {
    id: 'p1-rf-stages',
    vendor: 'pob1',
    file: `${POBBIN}/build1.pob.txt`,
    cases: [
      stage({ name: 'level 61-80', tree: 5, items: 7, skills: 6, config: 1 }),
      stage({ name: 'Cogwork', tree: 10, items: 9, skills: 8, config: 2 }),
    ],
  },
  {
    id: 'p1-spectre',
    vendor: 'pob1',
    file: `${POBBIN}/build2.pob.txt`,
    cases: [
      empty('Helmet'),
      empty('Belt Abyssal Socket 1'),
      empty('Jewel 36931'),
      mainSkill(2, 'Raise Spectre'),
      stage({ name: 'Bonemeld', tree: 16, items: 3, skills: 9, config: 6 }),
    ],
  },
  {
    id: 'p1-ci-winter-orb',
    vendor: 'pob1',
    file: `${POBBIN}/build3.pob.txt`,
    cases: [
      empty('Ring 1'),
      empty('Jewel 36634'),
      empty('Jewel 7960'),
      remove(34_173, 'Overcharge'),
      stage({ name: 'entering maps', tree: 1, items: 3, skills: 3, config: 3 }),
    ],
  },
  {
    id: 'p1-summoner-import',
    vendor: 'pob1',
    file: `${POBBIN}/build4.pob.txt`,
    cases: [empty('Weapon 1'), empty('Jewel 55190'), mainSkill(6, 'Raise Spectre in the gloves')],
  },
  {
    id: 'p2-flameblast',
    vendor: 'pob2',
    file: `${POBBIN}/poe2/build-poe2.pob.txt`,
    cases: [
      empty('Weapon 1'),
      empty('Ring 1'),
      empty('Jewel 7960'),
      empty('Jewel 21984'),
      remove(39_884, 'Searing Heat'),
      remove(3567, 'Raw Mana'),
      mainSkill(2, 'Fireball'),
    ],
    still: still(),
  },
];

const made = (): CorpusBuild => ({
  id: 'p2-made-two-sets',
  vendor: 'pob2',
  file: 'tools/pob-corpus/builds/p2-made-two-sets.xml',
  cases: [
    empty('Weapon 1 Swap'),
    empty('Weapon 2 Swap'),
    empty('Charm 1'),
    ...ring('Iron Ring'),
    remove(44_527, 'Cautious Concoctions'),
    remove(35_987, 'Blur'),
    mainSkill(2, 'Whirling Slash on weapon set 2'),
    ...common(),
  ],
});

const stages = (): CorpusBuild => ({
  id: 'p2-made-stages',
  vendor: 'pob2',
  file: 'tools/pob-corpus/builds/p2-made-stages.xml',
  cases: [
    off('buffOnslaught'),
    off('conditionEnemyShocked'),
    flaskOff('Flask 1'),
    flaskOff('Charm 1'),
    { id: 'main skill Ice Shot, second of its group', kind: 'main-skill', group: 1, skill: 2 },
    stage({ name: 'Campaign', tree: 1, items: 1, skills: 1, config: 1 }),
    stage({ name: 'Endgame', tree: 3, items: 3, skills: 3, config: 3 }),
    { id: 'the items of Endgame', kind: 'sets', items: 3 },
    { id: 'the tree of Endgame, the config of Campaign', kind: 'sets', tree: 3, config: 1 },
  ],
});

const plainBuilds = (): readonly CorpusBuild[] => [
  ...poe1Plain(),
  ...poe1Clusters(),
  ...pobbin(),
  made(),
  stages(),
];

// They stand in expected files of their own, so the file of a plain build never changes with them.
const whatIfs = (build: CorpusBuild): readonly CorpusBuild[] => {
  const cases = whatIfsOn(build.id);
  return cases.length === 0
    ? []
    : [{ ...build, id: `${build.id}-what-if`, whatIfOf: build.id, cases }];
};

export const corpusBuilds = (): readonly CorpusBuild[] => {
  const plain = plainBuilds();
  return [...plain, ...plain.flatMap(whatIfs)];
};

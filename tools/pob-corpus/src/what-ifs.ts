// The what-if cases of the corpus: which change of the kinds the pob module measures is made on which build.

type GemChoice = { readonly gem: string; readonly level: number; readonly quality: number };

/** The changes the pob module measures as candidates, each made with the buttons of PoB's window (`lua/changes.lua`). */
export type WhatIf =
  // `notable` is the passive's id. `wear` is an item text put in the slot before.
  | {
      readonly kind: 'anoint';
      readonly slot: string;
      readonly notable: number;
      readonly wear?: string;
    }
  // PoE2. `socket` counts from 1, `rune` is its name.
  | {
      readonly kind: 'rune';
      readonly slot: string;
      readonly socket: number;
      readonly rune: string;
    }
  // Every passive from the tree to the target. `attribute` is what the attribute passives among them become (PoE2).
  | {
      readonly kind: 'add-passive';
      readonly path: readonly number[];
      readonly attribute?: 'Strength' | 'Dexterity' | 'Intelligence';
    }
  // `group` counts from 1, gems are named. `old` is the gem that goes.
  | ({ readonly kind: 'gem'; readonly group: number } & (
      | (GemChoice & { readonly action: 'add' })
      | (GemChoice & { readonly action: 'replace'; readonly old: string })
      | { readonly action: 'remove'; readonly gem: string }
    ))
  // PoE1. `node` is a mastery, allocated or one point away, `effect` the id of one of its effects.
  | { readonly kind: 'mastery'; readonly node: number; readonly effect: number }
  // PoE1. `node` is an allocated passive, `tattoo` a name.
  | { readonly kind: 'tattoo'; readonly node: number; readonly tattoo: string };

type WhatIfCase = { readonly id: string } & WhatIf;

const anoint = (notable: number, name: string): WhatIfCase => ({
  id: `anoint ${name}`,
  kind: 'anoint',
  slot: 'Amulet',
  notable,
});
const rune = (slot: string, socket: number, name: string): WhatIfCase => ({
  id: `rune ${name} in ${slot}`,
  kind: 'rune',
  slot,
  socket,
  rune: name,
});

// A corrupted amulet of PoE2 with both lines PoB calls enchants: the corruption's own and the anoint.
const twoEnchants = (...enchants: readonly string[]): string => `Rarity: RARE
Corpus Noose
Azure Amulet
Item Level: 82
LevelReq: 0
Implicits: 3
${enchants.map((line) => `{enchant}${line}`).join('\n')}
25% increased Mana Regeneration Rate
+150 to maximum Mana
+4 to Level of all Spell Skills
25% increased Cast Speed
Corrupted`;
const WORN_ANOINT = 'Allocates Gem Enthusiast';
const CORRUPTION = '+1% to all Maximum Elemental Resistances';

const flameblastWhatIfs = (): readonly WhatIfCase[] => [
  anoint(10_423, 'Exposed to the Inferno'),
  {
    id: 'anoint over the old one, the enchant of a corruption below it',
    kind: 'anoint',
    slot: 'Amulet',
    notable: 10_423,
    wear: twoEnchants(WORN_ANOINT, CORRUPTION),
  },
  // PoB's `Anoint...` takes the place of the first enchant, whatever it is: here the corruption's line goes.
  {
    id: 'anoint with the enchant of a corruption above the old one',
    kind: 'anoint',
    slot: 'Amulet',
    notable: 10_423,
    wear: twoEnchants(CORRUPTION, WORN_ANOINT),
  },
  // The body armour has rolled lines: PoB's own save loses them once a rune line stands before them.
  rune('Body Armour', 1, 'Soul Core of Zalatl'),
  rune('Weapon 1', 1, 'Greater Glacial Rune'),
  {
    id: 'add Illuminated Crown through an attribute passive, Intelligence',
    kind: 'add-passive',
    path: [11_679, 7424, 1823],
    attribute: 'Intelligence',
  },
  {
    id: 'add Illuminated Crown through an attribute passive, Strength',
    kind: 'add-passive',
    path: [11_679, 7424, 1823],
    attribute: 'Strength',
  },
  { id: 'add Cremation', kind: 'add-passive', path: [39_228, 62_603, 19_715] },
  { id: 'add Endless Circuit, moves nothing', kind: 'add-passive', path: [25_565, 8273] },
  {
    id: 'replace Considered Casting with Rapid Casting II',
    kind: 'gem',
    group: 1,
    action: 'replace',
    old: 'Considered Casting',
    gem: 'Rapid Casting II',
    level: 1,
    quality: 0,
  },
  { id: "remove Dialla's Desire", kind: 'gem', group: 1, action: 'remove', gem: "Dialla's Desire" },
];

const twoSetsWhatIfs = (): readonly WhatIfCase[] => [
  rune('Body Armour', 2, 'Greater Glacial Rune'),
  {
    id: 'add The Power Within through an attribute passive, Dexterity',
    kind: 'add-passive',
    path: [58_329, 56_360, 64_643, 27_176],
    attribute: 'Dexterity',
  },
  {
    id: 'add Elemental Armament I',
    kind: 'gem',
    group: 1,
    action: 'add',
    gem: 'Elemental Armament I',
    level: 1,
    quality: 0,
  },
];

const vortexWhatIfs = (): readonly WhatIfCase[] => [
  anoint(19_144, 'Sentinel'),
  { id: 'add Prodigal Perfection', kind: 'add-passive', path: [11_551, 43_000, 10_115] },
  { id: 'add Sentinel', kind: 'add-passive', path: [46_578, 28_330, 19_144] },
  { id: 'add Lord of the Dead, moves nothing', kind: 'add-passive', path: [27_611] },
  {
    id: 'replace Controlled Destruction with Bonechill',
    kind: 'gem',
    group: 5,
    action: 'replace',
    old: 'Controlled Destruction',
    gem: 'Bonechill',
    level: 20,
    quality: 0,
  },
  { id: 'remove Hypothermia', kind: 'gem', group: 5, action: 'remove', gem: 'Hypothermia' },
];

const gemAdded = (group: number, gem: string): WhatIfCase => ({
  id: `add ${gem}`,
  kind: 'gem',
  group,
  action: 'add',
  gem,
  level: 20,
  quality: 0,
});

/** The what-if cases on the corpus build of that id. */
export const whatIfsOn = (id: string): readonly WhatIfCase[] => {
  switch (id) {
    case 'p1-vortex':
      return vortexWhatIfs();
    case 'p1-toxic-rain':
      return [gemAdded(5, 'Precision'), gemAdded(5, 'Determination')];
    case 'p1-ci-winter-orb':
      return [{ id: 'mastery, another effect', kind: 'mastery', node: 60_170, effect: 38_814 }];
    case 'p1-spectre':
      return [
        { id: 'mastery added', kind: 'mastery', node: 12_125, effect: 47_642 },
        {
          id: 'tattoo of fire resistance on Strength',
          kind: 'tattoo',
          node: 15_405,
          tattoo: 'Tattoo of the Ngamahu Firewalker',
        },
      ];
    case 'p2-flameblast':
      return flameblastWhatIfs();
    case 'p2-made-two-sets':
      return twoSetsWhatIfs();
    default:
      return [];
  }
};

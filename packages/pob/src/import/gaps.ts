// What of a character did not come into the build, each with its reason, and the text of an import before its first number. PoB leaves things out with no message, so the JSON is compared with the build read back.
import type { Game } from '@exile-workbench/contracts';
import { z } from 'zod';
import { hisSlotsText } from '../answers/squire.ts';
import { plainText } from '../answers/value.ts';
import { firstOf, listOf } from '../commands/words.ts';
import { poe1Breaks } from '../compare/breaks-poe1.ts';
import { poe2Breaks } from '../compare/breaks-poe2.ts';
import type { EquippedItem, Imported, SkillGroup } from '../engine/protocol.ts';
import type { Item, Thing } from './character-json.ts';
import type { Prepared } from './prepare.ts';

export type Gap = {
  readonly kind: 'item' | 'jewel' | 'rune' | 'skill' | 'passive' | 'line';
  /** The thing by its name in the JSON. */
  readonly what: string;
  readonly reason: string;
};

/** What the engine said of the import. */
export type Came = Pick<Imported, 'facts' | 'placed' | 'unknownGems' | 'unusable'>;

/** The places PoB has a slot for: `slotMap` and `ImportItem` of `vendor/pob2/src/Classes/ImportTab.lua` and pob1. */
const PLACES = {
  poe1: [
    ...['Weapon', 'Offhand', 'Weapon2', 'Offhand2', 'Helm', 'BodyArmour', 'Gloves', 'Boots'],
    ...['Amulet', 'Ring', 'Ring2', 'Ring3', 'Belt', 'Flask', 'PassiveJewels'],
    ...[
      'BrequelGrafts',
      'BrequelGrafts2',
      'VisceraHead',
      'VisceraBody',
      'VisceraArm',
      'VisceraLeg',
    ],
  ],
  poe2: [
    ...['Weapon', 'Offhand', 'Weapon2', 'Offhand2', 'Weapon3', 'Offhand3', 'Helm', 'BodyArmour'],
    ...['Gloves', 'Boots', 'Amulet', 'Ring', 'Ring2', 'Ring3', 'Belt', 'Flask', 'PassiveJewels'],
    ...['IncursionArmLeft', 'IncursionArmRight', 'IncursionLegLeft', 'IncursionLegRight'],
    ...['AssassinCoin1', 'AssassinCoin2', 'Chakra'],
    ...['Weapon', 'Offhand', 'Helm', 'BodyArmour', 'Gloves', 'Boots'].map(
      (place) => `MercenaryCompanion${place}`,
    ),
  ],
} as const satisfies Readonly<Record<Game, readonly string[]>>;

/** The bases PoB 2 takes for a jewel in an item's socket, all else is a rune (`ImportSocketedItems`). */
const JEWEL_BASES: readonly string[] = ['Diamond', 'Emerald', 'Ruby', 'Sapphire'] as const;

const TEXT_SHOWN = 120;
const shown = (text: string): string => {
  const plain = plainText(text);
  return plain.length > TEXT_SHOWN ? `${plain.slice(0, TEXT_SHOWN)}...` : plain;
};

const titleOf = ({ name = '', typeLine = '', baseType = '' }: Thing): string => {
  const base = typeLine === '' ? baseType : typeLine;
  const title = [name, base].filter((part) => part !== '').join(', ');
  return title === '' ? 'a thing with no name' : shown(title);
};

/** A thing with an id that has to be in a slot. */
type Asked = { readonly kind: 'item' | 'jewel'; readonly thing: Thing; readonly inSocket: boolean };

const isJewelIn = (game: Game, { abyssJewel, baseType = '' }: Thing): boolean =>
  game === 'poe1' ? abyssJewel === true : JEWEL_BASES.includes(baseType);

/** PoE1's site lists the bag among the worn items: what is in it is not worn. */
const isWorn = ({ inventoryId = '' }: Thing): boolean => !inventoryId.endsWith('Inventory');

const wornItems = (prepared: Prepared): readonly Item[] =>
  prepared.game === 'poe1'
    ? [...prepared.character.equipment, ...(prepared.character.guardian ?? [])].filter(isWorn)
    : [...prepared.character.equipment, ...(prepared.character.squire ?? [])];

const askedOf = (prepared: Prepared): readonly Asked[] => [
  ...wornItems(prepared).flatMap((item): readonly Asked[] => [
    { kind: 'item', thing: item, inSocket: false },
    ...(item.socketedItems ?? [])
      .filter((each) => isJewelIn(prepared.game, each))
      .map((thing) => ({ kind: 'jewel', thing, inSocket: true }) as const),
  ]),
  ...prepared.character.jewels.map((thing) => ({ kind: 'jewel', thing, inSocket: false }) as const),
];

type Compared = { readonly prepared: Prepared; readonly came: Came };

const reasonOf = ({ thing, inSocket }: Asked, { prepared, came }: Compared): string | null => {
  const { id = '', inventoryId = '' } = thing;
  const places: readonly string[] = PLACES[prepared.game];
  if (id !== '' && came.placed.some((each) => each.id === id)) {
    return null;
  }
  if (!inSocket && !places.includes(inventoryId)) {
    return `Path of Building has no slot for its place "${shown(inventoryId)}"`;
  }
  if (inventoryId === 'Chakra') {
    return 'it is a rune on the character itself: whether PoB took it was not checked';
  }
  if (id === '') {
    return 'the JSON gives it no id: whether PoB took it was not checked';
  }
  return came.facts.spareItems.some(({ text }) => text.split('\n').includes(`Unique ID: ${id}`))
    ? 'the build holds it, in no slot'
    : 'Path of Building made no item of it: it does not know its base or its rarity';
};

const itemGaps = (compared: Compared): readonly Gap[] => {
  const asked = askedOf(compared.prepared);
  return asked.flatMap((each, at) => {
    const { kind, thing } = each;
    // PoB keeps one item an id, the last one read.
    const isRepeated =
      thing.id !== undefined && asked.slice(at + 1).some((later) => later.thing.id === thing.id);
    const reason = isRepeated
      ? 'another item of the JSON has the same id, and PoB keeps the last one alone'
      : reasonOf(each, compared);
    return reason === null ? [] : [{ kind, what: titleOf(thing), reason }];
  });
};

/** A build that has him and a JSON without his gear. His numbers would be 0 or the player's. */
const squireGaps = ({ prepared, came }: Compared): readonly Gap[] => {
  if (prepared.game === 'poe1') {
    return [];
  }
  const { squire } = prepared.character;
  if (squire !== null && came.facts.squire?.itemSet !== null) {
    return [];
  }
  const lacking =
    squire === undefined
      ? 'the JSON has no `squire` list'
      : 'nothing of the `squire` list of the JSON is on him';
  const why = squire === null ? 'the `squire` list of the JSON could not be read' : lacking;
  return [
    {
      kind: 'item',
      what: 'the gear of the Squire',
      reason: `${why}: his damage and his hit pool are not measured. Give his items by \`change\` in the slots ${hisSlotsText()}`,
    },
  ];
};

const slotItem = ({ facts, placed }: Came, { id }: Thing): EquippedItem | undefined => {
  const slot = placed.find((each) => each.id === id)?.slot;
  return facts.items.find((item) => item.slot === slot);
};

/** The entries of `asked` beyond those of `held`, one for one. */
const beyond = (asked: readonly string[], held: readonly string[]): readonly string[] => {
  const left = [...held];
  return asked.filter((name) => {
    const at = left.indexOf(name);
    if (at !== -1) {
      left.splice(at, 1);
    }
    return at === -1;
  });
};

/** GGG lists the gem of a skill the item gives among what sits in its sockets. Gems alone say whether they support. */
const isGrantedGem = (thing: Thing): boolean => typeof thing['support'] === 'boolean';

const runeGaps = ({ prepared, came }: Compared): readonly Gap[] =>
  prepared.game === 'poe1'
    ? []
    : wornItems(prepared).flatMap((item) => {
        const runes = (item.socketedItems ?? [])
          .filter((each) => !isJewelIn('poe2', each) && !isGrantedGem(each))
          .map((each) => each.baseType ?? titleOf(each));
        const found = slotItem(came, item);
        const held = (found?.sockets ?? []).flatMap((socket) =>
          'rune' in socket && socket.rune !== null ? [socket.rune] : [],
        );
        const reason =
          found === undefined
            ? `its item is not in the build: ${titleOf(item)}`
            : `it is not on the item in the build under this name: ${titleOf(item)}`;
        return beyond(runes, held).map((what): Gap => ({
          kind: 'rune',
          what: shown(what),
          reason,
        }));
      });

/** Two worn copies of one item have one gap a line, with the slots of both. */
const lineGaps = ({ prepared, came }: Compared): readonly Gap[] => {
  const unread = askedOf(prepared).flatMap(({ thing }) => {
    const { slot = '', lines = [] } = slotItem(came, thing) ?? {};
    return lines
      .filter(({ understood }) => !understood)
      .map(({ text }) => ({ what: `"${shown(text)}" of ${titleOf(thing)}`, slot }));
  });
  return [...Map.groupBy(unread, ({ what }) => what)].map(([what, same]): Gap => {
    const slots = [...new Set(same.map(({ slot }) => slot))];
    return {
      kind: 'line',
      what: slots.length === 1 ? what : `${what} in ${slots.join(' and ')}`,
      reason: 'Path of Building does not understand the line, it counts for nothing',
    };
  });
};

const supportsOf = (prepared: Prepared, skill: string): readonly string[] =>
  prepared.game === 'poe1'
    ? []
    : prepared.character.skills
        .filter(({ typeLine }) => typeLine === skill)
        .flatMap(({ socketedItems = [] }) => socketedItems.map(titleOf));

const unknownGemGaps = ({ prepared, came }: Compared): readonly Gap[] =>
  came.unknownGems.map((name) => {
    const supports = supportsOf(prepared, name);
    const lost =
      supports.length === 0 ? '' : `, and its supports went with it: ${listOf(supports)}`;
    return {
      kind: 'skill',
      what: shown(name),
      reason: `Path of Building does not know this gem, it is not in the build${lost}`,
    };
  });

/** PoE1: a gem falls with the item it sits in. */
const fallenGemGaps = ({ prepared, came }: Compared): readonly Gap[] =>
  prepared.game === 'poe2'
    ? []
    : wornItems(prepared)
        .filter(({ id }) => !came.placed.some((each) => each.id === id))
        .flatMap((item) =>
          (item.socketedItems ?? [])
            .filter((each) => !isJewelIn('poe1', each))
            .map((gem): Gap => ({
              kind: 'skill',
              what: titleOf(gem),
              reason: `its item is not in the build: ${titleOf(item)}`,
            })),
        );

const groupTitle = ({ gems, grantedBy, position }: SkillGroup): string => {
  const gem = gems.find(({ support }) => !support) ?? gems[0];
  return shown(gem?.name ?? grantedBy ?? `the group ${String(position)}`);
};

const groupReason = ({ enabled, gems, skills, weaponSets }: SkillGroup): string | null => {
  if (!enabled) {
    return 'its group is off';
  }
  if (weaponSets?.length === 0) {
    return 'it can run in no weapon set';
  }
  if (skills.length > 0 || gems.length === 0) {
    return null;
  }
  return gems.every(({ support }) => support)
    ? 'its group holds supports alone, no skill'
    : 'Path of Building makes no usable skill of it';
};

const groupGaps = ({ came }: Compared): readonly Gap[] =>
  came.facts.skillGroups.flatMap((group) => {
    const reason = groupReason(group);
    return reason === null ? [] : [{ kind: 'skill', what: groupTitle(group), reason }];
  });

const unusableGaps = ({ came }: Compared): readonly Gap[] =>
  came.unusable.map(({ skill, reason }) => ({
    kind: 'skill',
    what: shown(skill),
    reason: `Path of Building counts it for nothing: ${plainText(reason)}`,
  }));

const RESERVED = /^Your unreserved (?<pool>\w+) is (?<state>negative|below 1)$/u;

/** PoB names no skill when the reservations do not fit. */
const reservedGaps = ({ came }: Compared): readonly Gap[] =>
  came.facts.warnings.flatMap((warning) => {
    const { pool, state } = RESERVED.exec(plainText(warning))?.groups ?? {};
    return pool === undefined || state === undefined
      ? []
      : [
          {
            kind: 'skill',
            what: `one or more that reserve ${pool}`,
            reason: `the unreserved ${pool} is ${state}, so not all of them can be on at once. Path of Building does not say which`,
          },
        ];
  });

/** The skills PoB warns cannot be paid for: its warnings are the one place that says it. */
const unpaidGaps = ({ prepared, came }: Compared): readonly Gap[] => {
  const { warnings } = prepared.game === 'poe1' ? poe1Breaks() : poe2Breaks();
  const costs = warnings.filter(({ meaning }) => meaning === 'cost');
  return came.facts.warnings.map(plainText).flatMap((warning) =>
    costs.flatMap(({ pattern, what }) =>
      (pattern.exec(warning)?.[1]?.split(', ') ?? []).map((name): Gap => ({
        kind: 'skill',
        what: name,
        reason: `it cannot be paid for: ${what} it`,
      })),
    ),
  );
};

const IDS_SHOWN = 40;
/** The passives behind a cluster jewel have ids of PoB's own from here on (`vendor/pob1/src/Classes/PassiveSpec.lua`, `BuildSubgraph`). */
const CLUSTER_IDS = 65_536;

const passiveGap = (count: number, what: string, reason: string): readonly Gap[] =>
  count === 0 ? [] : [{ kind: 'passive', what: `${String(count)} ${what}`, reason }];

/** What GGG says of the passives a jewel of the tree makes, by the ids of `hashes_ex`. */
const ClusterSchema = z.looseObject({
  subgraph: z.looseObject({
    nodes: z.record(z.string(), z.looseObject({ name: z.string() })),
  }),
});

const clusterNames = (jewelData: Readonly<Record<string, unknown>> | readonly unknown[]) =>
  new Map(
    Object.values(jewelData).flatMap((jewel) => {
      const read = ClusterSchema.safeParse(jewel);
      return read.success
        ? Object.entries(read.data.subgraph.nodes).map(([id, { name }]) => [id, name] as const)
        : [];
    }),
  );

/** GGG and PoB number the passives of cluster jewels differently, so they are compared by name. Their sockets have ids of the tree in PoB. */
const clusterGaps = ({ prepared, came }: Compared): readonly Gap[] => {
  if (prepared.game === 'poe2') {
    return [];
  }
  const { hashes, hashes_ex: behind, jewel_data: jewelData } = prepared.character.passives;
  const names = clusterNames(jewelData);
  const asked = behind.flatMap((id) => names.get(String(id)) ?? []);
  const { allocated } = came.facts.passives;
  const held = allocated
    .filter(({ id, type }) => id >= CLUSTER_IDS || (type === 'Socket' && !hashes.includes(id)))
    .map(({ name }) => name);
  const lost = beyond(asked, held);
  const unnamed = behind.length - asked.length;
  const heldUnnamed = held.length - (asked.length - lost.length);
  return [
    ...passiveGap(
      lost.length,
      `passives of cluster jewels: ${firstOf(lost.map(shown), IDS_SHOWN)}`,
      'PoB did not allocate them, and does not say why',
    ),
    ...passiveGap(
      Math.max(0, unnamed - heldUnnamed),
      'passives of cluster jewels',
      'PoB did not allocate them, and the JSON does not name them',
    ),
  ];
};

const passiveGaps = ({ prepared, came }: Compared): readonly Gap[] => {
  const { allocated, unknown } = came.facts.passives;
  const held = new Set(allocated.map(({ id }) => id));
  const asked =
    prepared.game === 'poe1'
      ? prepared.character.passives.hashes
      : [
          ...prepared.character.passives.hashes,
          ...Object.values(prepared.character.passives.specialisations).flat(),
        ];
  const lost = [...new Set(asked)].filter((id) => !held.has(id)).sort((a, b) => a - b);
  const strange = lost.filter((id) => unknown.includes(id));
  const dropped = lost.filter((id) => !unknown.includes(id));
  const unpicked = allocated.filter(({ choice }) => choice === 'missing').map(({ id }) => id);
  const named = (ids: readonly number[]): string =>
    `passives, by id: ${firstOf(ids.map(String), IDS_SHOWN)}`;

  return [
    ...passiveGap(strange.length, named(strange), "this PoB's tree does not hold them"),
    ...passiveGap(
      dropped.length,
      named(dropped),
      'PoB did not allocate them, and does not say why',
    ),
    ...passiveGap(
      unpicked.length,
      named(unpicked),
      'they are taken and give nothing, PoB does not know the choice made there',
    ),
    ...clusterGaps({ prepared, came }),
  ];
};

/** The things first and the lines last. */
export const gapsOf = (prepared: Prepared, came: Came): readonly Gap[] => {
  const compared = { prepared, came };
  return [
    ...itemGaps(compared),
    ...squireGaps(compared),
    ...runeGaps(compared),
    ...unknownGemGaps(compared),
    ...fallenGemGaps(compared),
    ...groupGaps(compared),
    ...unusableGaps(compared),
    ...unpaidGaps(compared),
    ...reservedGaps(compared),
    ...passiveGaps(compared),
    ...lineGaps(compared),
  ];
};

/** What stands before every number of a bare import. */
const GUESSED =
  "The main skill was guessed and the config is Path of Building's default: every number below stands on that, not on how he plays";

const rowsUnder = (title: string, rows: readonly string[]): readonly string[] =>
  rows.length === 0 ? [] : [title, ...rows.map((row) => `- ${row}`)];

type ImportText = {
  readonly gaps: readonly Gap[];
  /** `statesOf` of the same import. Null = the numbers below are of a build that has a state of its own. */
  readonly states: readonly string[] | null;
  readonly missing: Prepared['missing'];
};

/** The text of an import before its headline, one fact a line. */
export const importText = ({ gaps, states, missing }: ImportText): readonly string[] => [
  ...(states === null
    ? []
    : [GUESSED, ...rowsUnder('Not in this import, GGG does not say it:', states)]),
  ...rowsUnder('Not in the JSON, taken as empty:', missing),
  ...(gaps.length === 0
    ? [
        'Left out of the build: nothing was found. Each item, jewel and passive of the JSON was looked for in it, and PoB named no gem it does not know',
      ]
    : rowsUnder(
        'In the JSON and not working in the build:',
        gaps.map(({ kind, what, reason }) =>
          kind === 'passive' ? `${what}: ${reason}` : `${kind} ${what}: ${reason}`,
        ),
      )),
];

// The command `show`: one part of a held build in the words and the ids the other commands take.
import { z } from 'zod';
import { basisRows } from '../answers/basis.ts';
import { lostItemText } from '../answers/headline.ts';
import { plainText, valueOf, valueText } from '../answers/value.ts';
import type { LostSince, PobBuild } from '../builds/build.ts';
import type { ItemUse } from '../engine/item-parts.ts';
import type {
  BuildFacts,
  ConfigOption,
  CustomMods,
  EquippedItem,
  Gem,
  ItemLine,
  Lost,
  Passive,
  PobValue,
  SkillGroup,
  SpareItem,
} from '../engine/protocol.ts';
import { configOptions, measure } from './ask-engine.ts';
import { assumedSetsOf } from './assumed-sets.ts';
import type { AssumedSets } from './assumed-sets.ts';
import { answer, buildIdArgument, command } from './command.ts';
import type { Call, Command } from './command.ts';
import { fileNoteRows, readHeld } from './held-build.ts';
import type { Read } from './held-build.ts';
import { lostIn } from './lost-since.ts';
import { pageArgument, pageOf } from './pages.ts';
import { skillId } from './skills.ts';
import { stageListRows, stagesOf, standsOn } from './stages.ts';
import { after } from './words.ts';

const USE_WORDS = {
  on: '',
  'switched-off': 'switched off',
  disabled: 'its slot is forbidden by',
  'over-limit': 'more of these are worn than count:',
  'other-weapon-set': 'in the weapon set the main skill does not use',
  'no-slot': 'its jewel socket is not allocated, or nothing gives this slot',
} as const satisfies Readonly<Record<ItemUse, string>>;

const useText = ({ use, useCause }: EquippedItem): string => {
  const cause = after(' ', useCause ?? '');
  return use === 'on' ? '' : `, ${USE_WORDS[use]}${cause}: it gives nothing`;
};

const lineText = (
  { text, section, understood }: ItemLine,
  also: readonly string[] = [],
): string => {
  const where = also.length === 0 ? '' : ` here and in ${also.join(' and ')}`;
  const unread = ` [PoB does not understand this line${where}, it counts for nothing]`;
  return `  - ${section}: ${text}${understood ? '' : unread}`;
};

const titleOf = ({ name, base, rarity }: EquippedItem | SpareItem): string =>
  `${name}${name === '' ? '' : ', '}${base} (${rarity.toLowerCase()})`;

const spareRow = (item: SpareItem): string =>
  [`Not worn: ${titleOf(item)} [id ${item.id}]`, ...item.lines.map((line) => lineText(line))].join(
    '\n',
  );

/** The slots of the worn copies of an item that hold the same unread line, in the order they are printed. */
const slotsOf = (
  { section, text }: ItemLine,
  item: EquippedItem,
  items: readonly EquippedItem[],
): readonly string[] =>
  items
    .filter((other) => titleOf(other) === titleOf(item))
    .filter(({ lines }) =>
      lines.some((line) => !line.understood && line.text === text && line.section === section),
    )
    .map(({ slot }) => slot);

/** Two worn copies can have other rolls, so each is a row, but a line PoB does not read stands under the first alone. */
const wornRow = (item: EquippedItem, items: readonly EquippedItem[]): string => {
  const told = item.lines.map((line) => {
    const [first = item.slot, ...others] = line.understood ? [] : slotsOf(line, item, items);
    return { line, first, others };
  });
  const under = told.filter(({ first }) => first !== item.slot).map(({ first }) => first);
  return [
    `${item.slot}: ${titleOf(item)}${useText(item)} [id ${item.id}]`,
    ...told.flatMap(({ line, first, others }) =>
      first === item.slot ? [lineText(line, others)] : [],
    ),
    ...(under.length === 0
      ? []
      : [
          `  - unread lines that stand under ${[...new Set(under)].join(' and ')} already: ${String(under.length)}`,
        ]),
  ].join('\n');
};

const lostRow = (item: Lost['items'][number]): string => {
  const why = item.why === 'unread' ? 'PoB could not read it' : 'PoB did not put it on';
  return `${lostItemText(item)}, ${why}: it gives nothing`;
};

const sinceRow = (item: LostSince): string =>
  `${lostItemText(item)}, not in this build since the load of ${item.since}: it gives nothing`;

const itemRows = (
  { items, spareItems, lost }: BuildFacts,
  since: readonly LostSince[],
): readonly string[] => [
  ...(items.length + lost.items.length + since.length === 0
    ? ['The active item set holds no item']
    : [
        ...items.map((item) => wornRow(item, items)),
        ...lost.items.map(lostRow),
        ...since.map(sinceRow),
      ]),
  ...spareItems.map(spareRow),
];

const gemText = ({ name, support, enabled, level, quality, count }: Gem): string =>
  [
    `${name}${support ? ' (support)' : ''} level ${String(level)}`,
    ...(quality === 0 ? [] : [`quality ${String(quality)}`]),
    ...(count === 1 ? [] : [`x${String(count)}`]),
    ...(enabled ? [] : ['switched off']),
  ].join(' ');

const setsText = (group: SkillGroup, assumed: AssumedSets | null): readonly string[] =>
  group.weaponSets === null
    ? []
    : [
        `weapon set ${group.weaponSets.join(' and ')}${assumed?.isAssumed(group) === true ? ' (assumed)' : ''}`,
      ];

const groupRow = (
  group: SkillGroup,
  main: BuildFacts['mainSkill'],
  assumed: AssumedSets | null,
): string => {
  const isMain = main?.group === group.position;
  const told = [
    ...(group.enabled ? [] : ['switched off']),
    ...(group.inFullDps ? ['counted in FullDPS'] : []),
    ...(group.slot === null ? [] : [`in ${group.slot}`]),
    ...(group.grantedBy === null ? [] : [`granted by ${group.grantedBy}`]),
    ...setsText(group, assumed),
  ];
  const label = group.label === '' ? '' : ` "${plainText(group.label)}"`;
  return [
    `Group ${String(group.position)}${label}${after(': ', told.join(', '))}`,
    ...(group.skills.length === 0 ? ['  - no active skill'] : []),
    ...group.skills.map(
      (skill, at) =>
        `  - skill ${skillId(group.position, at + 1)} "${skill}"${isMain && group.mainActiveSkill === at + 1 ? ', the main skill of the build' : ''}`,
    ),
    `  - gems: ${group.gems.length === 0 ? 'none' : group.gems.map(gemText).join('; ')}`,
  ].join('\n');
};

const assumedOf = async (build: PobBuild, call: Call): ReturnType<typeof assumedSetsOf> =>
  assumedSetsOf(build, {
    get: call.builds.get,
    made: async (before, changes) => {
      const measured = await measure(before, changes, call);
      return measured.ok ? measured.value : null;
    },
  });

const assumedRows = (
  groups: readonly SkillGroup[],
  assumed: AssumedSets | null,
): readonly string[] => {
  if (assumed === null || !groups.some(assumed.isAssumed)) {
    return [];
  }
  const since = assumed.isWhole
    ? 'no change set it since'
    : 'whether an earlier change set it is not known, a build before this one cannot be read now';
  return [
    `A weapon set with "(assumed)" is not the character's own choice: the game does not tell it, Path of Building took each set the weapons allow, and ${since}. A \`weapon-sets\` change sets it`,
  ];
};

const skillRows = (
  { skillGroups, mainSkill }: BuildFacts,
  assumed: AssumedSets | null,
): readonly string[] =>
  skillGroups.length === 0
    ? ['The active skill set holds no skill']
    : [
        'A `main-skill` change takes the name of a skill, or its #id where two share a name. The ids are of this `build_id` alone',
        ...assumedRows(skillGroups, assumed),
        ...skillGroups.map((group) => groupRow(group, mainSkill, assumed)),
      ];

const passiveText = ({ name, type, ascendancy, weaponSet, lines }: Passive): string => {
  const about = [
    type,
    ...(ascendancy === null ? [] : [ascendancy]),
    ...(weaponSet === null || weaponSet === 0 ? [] : [`weapon set ${String(weaponSet)}`]),
  ];
  return `${name} (${about.join(', ')}): ${lines.length === 0 ? 'gives no line' : lines.join('; ')}`;
};

const SMALL = 'Normal';

// Many small passives are the same: one row for each kind, with how many and their ids.
const passiveGroups = (passives: readonly Passive[]): readonly string[] => {
  const ids = new Map<string, number[]>();
  for (const passive of passives) {
    const text = passiveText(passive);
    ids.set(text, [...(ids.get(text) ?? []), passive.id]);
  }
  return [...ids].map(([text, same]) => {
    const times = same.length === 1 ? '' : `${String(same.length)}x `;
    return `- ${times}${text} [id ${same.join(', ')}]`;
  });
};

const passiveRows = ({ passives }: BuildFacts): readonly string[] => {
  const { allocated, unknown } = passives;
  return [
    `Allocated passives: ${String(allocated.length)}, the start of the class counted`,
    ...(unknown.length === 0
      ? []
      : [
          `Unknown to this PoB, they give nothing: ${String(unknown.length)} [id ${unknown.join(', ')}]`,
        ]),
    ...passiveGroups(allocated.filter(({ type }) => type !== SMALL)),
    ...passiveGroups(allocated.filter(({ type }) => type === SMALL)),
  ];
};

const settingRow = (
  [name, value]: readonly [string, PobValue],
  options: ReadonlyMap<string, ConfigOption>,
): string => {
  const option = options.get(name);
  const choice = option?.choices.find((each) => each.value === value)?.label;
  const label = option === undefined || option.label === '' ? '' : ` "${option.label}"`;
  return `- ${name}${label} = ${valueText(valueOf(value))}${after(', the choice ', choice ?? '')}`;
};

const typedRows = ({ title, enabled, text }: CustomMods): readonly string[] => [
  `Modifiers typed by hand${after(', under the title ', plainText(title))}${enabled ? '' : ', switched off'}:`,
  ...text
    .split('\n')
    .map(plainText)
    .filter((line) => line !== '')
    .map((line) => `- ${line}`),
];

const configRows = (
  { config }: BuildFacts,
  options: ReadonlyMap<string, ConfigOption>,
): readonly string[] => {
  const isDefault = ([name]: readonly [string, PobValue]): boolean =>
    config.defaults.includes(name);
  const set = [...config.input].filter((each) => !isDefault(each));
  const defaults = [...config.input].filter(isDefault);
  const assumed = [...config.placeholder].filter(([name]) => !config.input.has(name));
  return [
    'A `config` change takes the name of an option as it stands first in its row',
    set.length === 0 ? 'Set in the active config set: nothing' : 'Set in the active config set:',
    ...set.map((each) => settingRow(each, options)),
    ...(defaults.length === 0
      ? []
      : [
          'At the default of Path of Building, not set in the build:',
          ...defaults.map((each) => settingRow(each, options)),
        ]),
    ...(assumed.length === 0
      ? []
      : [
          'Assumed by PoB while nothing is set:',
          ...assumed.map((each) => settingRow(each, options)),
        ]),
    ...config.customMods.flatMap(typedRows),
  ];
};

const PARTS = ['items', 'skills', 'passives', 'config', 'stages'] as const;
type Part = (typeof PARTS)[number];

type Beside = {
  readonly options: ReadonlyMap<string, ConfigOption>;
  readonly assumed: AssumedSets | null;
};

const partRows = (
  part: Part,
  { build, measured: { facts } }: Read,
  { options, assumed }: Beside,
): readonly string[] => {
  switch (part) {
    case 'items':
      return itemRows(facts, lostIn(build, facts));
    case 'skills':
      return skillRows(facts, assumed);
    case 'passives':
      return passiveRows(facts);
    case 'config':
      return configRows(facts, options);
    case 'stages':
      return stageListRows(facts.sets);
  }
};

const plainMap = (values: ReadonlyMap<string, PobValue>): Readonly<Record<string, unknown>> =>
  Object.fromEntries([...values].map(([name, value]) => [name, valueOf(value)]));

const partData = (part: Part, facts: BuildFacts): unknown => {
  switch (part) {
    case 'items':
      return [...facts.items, ...facts.spareItems];
    case 'skills':
      return facts.skillGroups.map((group) => ({
        ...group,
        skills: group.skills.map((name, at) => ({ id: skillId(group.position, at + 1), name })),
      }));
    case 'passives':
      return facts.passives;
    case 'config':
      return {
        set: plainMap(facts.config.input),
        assumed: plainMap(facts.config.placeholder),
        typed: facts.config.customMods,
      };
    case 'stages':
      return {
        stages: stagesOf(facts.sets).map(({ title, ids }) => ({
          title,
          active: standsOn(facts.sets, ids),
          ids,
        })),
        sets: facts.sets,
      };
  }
};

export const showCommand: Command = command({
  name: 'show',
  purpose:
    'Shows one part of a held build: use it to see what the character wears, runs and has allocated, and to get the exact names and ids `change` takes. It returns the part as Path of Building holds it, each item line it does not understand marked, and what the build stands on. It measures no difference: `stats` has the numbers.',
  args: z.strictObject({
    build_id: buildIdArgument(),
    part: z
      .enum(PARTS)
      .describe(
        '`items`: every item, worn or not, with its id and its lines; `skills`: groups, gems and the ids of skills; `passives`: what is allocated; `config`: the options set and assumed; `stages`: the stages and the single sets',
      ),
    page: pageArgument(),
  }),
  otherWords: { values: { part: { tree: 'passives' } } },
  run: async ({ build_id: id, part, page }, call) => {
    const read = await readHeld(id, call);
    if (!read.ok) {
      return read;
    }
    const { build, basis, file, measured } = read.value;
    const options = part === 'config' ? await configOptions(build, call) : null;
    if (options !== null && !options.ok) {
      return options;
    }
    const assumed = part === 'skills' ? await assumedOf(build, call) : null;
    if (assumed !== null && !assumed.ok) {
      return assumed;
    }
    const beside = {
      options: new Map(options?.value.map((option) => [option.name, option])),
      assumed: assumed?.value ?? null,
    };
    const shown = pageOf(partRows(part, read.value, beside), page, {
      name: 'show',
      head: fileNoteRows(file),
      foot: ['', ...basisRows(basis)],
    });
    return shown.ok
      ? answer(shown.value, '`page`', {
          build_id: build.id,
          file,
          basis,
          part,
          [part]: partData(part, measured.facts),
        })
      : shown;
  },
});

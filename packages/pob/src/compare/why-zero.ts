// Why a row reads as it does: the first reason that fits when no output moved, and the parts of a row that explain its numbers.
import type { Game } from '@exile-workbench/contracts';
import { numberOf, numberText } from '../answers/value.ts';
import { otherMoved } from '../commands/moved.ts';
import { after as behind, listOf } from '../commands/words.ts';
import { unreadOptionsText } from '../config/minion-twins.ts';
import type { BuildFacts, EquippedItem, Measurement, SkillGroup } from '../engine/protocol.ts';
import type { Touched, TouchedLine } from '../engine/try-notes.ts';
import type { WhyParts, Zero } from '../measure/row.ts';
import { chosenSkill, itemTitle } from './breaks.ts';
import type { Tried } from './breaks.ts';
import { gainsOf, standing, touchedLines } from './conditions.ts';
import { handledLines, unmodelledEffects } from './no-model.ts';

type Reason = (tried: Tried, game: Game) => string | null;

const quoted = (lines: readonly TouchedLine[]): string =>
  lines.map(({ of, line }) => `"${line}" of ${of}`).join('; ');

type Unmodelled = TouchedLine & { readonly what: string };

/** The lines PoB counts for nothing, the known effects among them apart. */
const unreadOf = (
  game: Game,
  tried: Tried,
): {
  readonly unread: readonly TouchedLine[];
  readonly effects: readonly Unmodelled[];
  readonly noModel: readonly TouchedLine[];
} => {
  const [known, handled] = [unmodelledEffects(game), handledLines(game)];
  const stood = standing(tried);
  const matters = (each: TouchedLine): boolean =>
    !stood(each) && !handled.some(({ pattern }) => pattern.test(each.line));
  const effectOf = (line: string): string | undefined =>
    known.find(({ pattern }) => pattern.test(line))?.what;
  const [notRead, noModel] = [
    tried.notes.notRead.filter(matters),
    tried.notes.noModel.filter(matters),
  ];
  const isPlain = ({ line }: TouchedLine): boolean => effectOf(line) === undefined;
  return {
    unread: notRead.filter(isPlain),
    noModel: noModel.filter(isPlain),
    effects: [...notRead, ...noModel].flatMap((each) => {
      const what = effectOf(each.line);
      return what === undefined ? [] : [{ ...each, what }];
    }),
  };
};

const notRead: Reason = (tried, game) => {
  const { unread } = unreadOf(game, tried);
  return unread.length === 0
    ? null
    : `PoB does not read ${quoted(unread)}, so it counts for nothing here. What it is worth is not known`;
};

const noModel: Reason = (tried, game) => {
  const { effects, noModel: without } = unreadOf(game, tried);
  const said = [
    ...effects.map((each) => `${quoted([each])} (${each.what})`),
    ...(without.length === 0 ? [] : [quoted(without)]),
  ];
  return said.length === 0
    ? null
    : `PoB has no model for ${said.join('; ')}. What it is worth is not known`;
};

const USE_WORDS = {
  'switched-off': 'it is switched off',
  'other-weapon-set': 'it belongs to the weapon set the main skill does not run on',
  disabled: 'its slot is disabled',
  'over-limit': 'more of its kind are worn than count',
  'no-slot': 'the character does not have its slot or socket',
} as const satisfies Readonly<Record<Exclude<EquippedItem['use'], 'on'>, string>>;

const idleItem = (item: EquippedItem): string | null => {
  if (item.use === 'on') {
    return null;
  }
  const cause = item.useCause === null ? '' : `: ${item.useCause}`;
  return `${itemTitle(item)} in ${item.slot} gives nothing, ${USE_WORDS[item.use]}${cause}`;
};

const groupWords = ({ skills, gems }: SkillGroup): string =>
  listOf(skills.length > 0 ? skills : gems.map(({ name }) => name));

/** Why one touched thing gives nothing on either side. Null when it can give something. */
const idleWords = (touched: Touched, { base, after }: Tried): string | null => {
  const sides = [after.facts, base.facts];
  switch (touched.kind) {
    case 'slot': {
      const items = sides.flatMap((facts) => facts.items.filter((i) => i.slot === touched.slot));
      const words = items.map(idleItem);
      return words.includes(null) ? null : (words[0] ?? null);
    }
    case 'passive': {
      const passive = sides
        .flatMap((facts) => facts.passives.allocated)
        .find(({ id }) => id === touched.id);
      const set = after.facts.mainSkill?.weaponSet ?? null;
      const other = passive?.weaponSet ?? 0;
      return passive === undefined || set === null || other === 0 || other === set
        ? null
        : `${passive.name} counts for weapon set ${String(other)} alone, the main skill runs on set ${String(set)}`;
    }
    case 'group': {
      const group = after.facts.skillGroups.find(({ position }) => position === touched.position);
      return group === undefined || group.enabled
        ? null
        : `the gem group of ${groupWords(group)} is switched off`;
    }
    case 'option':
    case 'set':
      return null;
  }
};

const slotGivesNothing: Reason = (tried) => {
  const words = tried.notes.touched.map((each) => idleWords(each, tried));
  return words.length === 0 || words.includes(null) ? null : [...new Set(words)].join('; ');
};

/** The lines that came or went with the touched items and passives. */
const changedLines = (tried: Tried): readonly TouchedLine[] => {
  const stood = standing(tried);
  return tried.notes.touched
    .flatMap((touched) => [
      ...touchedLines(tried.after.facts, touched),
      ...touchedLines(tried.base.facts, touched),
    ])
    .filter((each) => !stood(each));
};

type Cap = { readonly line: RegExp; readonly outputs: readonly string[]; readonly cap: number };

// Whole lines only: one with a condition behind it is the next reason's. A resistance, a block or a suppression over
// its cap moves an output of its own, so it never makes a zero. 75 = `AvoidChanceCap` (`vendor/pob2/src/Modules/Data.lua:265`).
const CAPS: readonly Cap[] = [
  { line: /^\d+% chance to avoid being stunned$/i, outputs: ['StunAvoidChance'], cap: 100 },
  { line: /^\d+% chance to avoid being frozen$/i, outputs: ['FreezeAvoidChance'], cap: 100 },
  { line: /^\d+% chance to avoid being chilled$/i, outputs: ['ChillAvoidChance'], cap: 100 },
  { line: /^\d+% chance to avoid being ignited$/i, outputs: ['IgniteAvoidChance'], cap: 100 },
  { line: /^\d+% chance to avoid being shocked$/i, outputs: ['ShockAvoidChance'], cap: 100 },
  { line: /^\d+% chance to avoid being poisoned$/i, outputs: ['PoisonAvoidChance'], cap: 100 },
  { line: /^\d+% chance to avoid bleeding$/i, outputs: ['BleedAvoidChance'], cap: 100 },
  {
    line: /^\d+% chance to avoid elemental ailments$/i,
    outputs: ['FreezeAvoidChance', 'ChillAvoidChance', 'IgniteAvoidChance', 'ShockAvoidChance'],
    cap: 100,
  },
  {
    line: /^(?:cannot be|immune to) (?:frozen|freeze)$/i,
    outputs: ['FreezeAvoidChance'],
    cap: 100,
  },
  { line: /^(?:cannot be|immune to) (?:chilled|chill)$/i, outputs: ['ChillAvoidChance'], cap: 100 },
  { line: /^(?:cannot be|immune to) ignited?$/i, outputs: ['IgniteAvoidChance'], cap: 100 },
  { line: /^(?:cannot be|immune to) (?:shocked|shock)$/i, outputs: ['ShockAvoidChance'], cap: 100 },
  { line: /^(?:cannot be|immune to) poison(?:ed)?$/i, outputs: ['PoisonAvoidChance'], cap: 100 },
  { line: /^(?:cannot be|immune to) blind(?:ed)?$/i, outputs: ['BlindAvoidChance'], cap: 100 },
  { line: /^cannot be stunned$/i, outputs: ['StunAvoidChance'], cap: 100 },
  { line: /^\d+% chance to avoid projectiles$/i, outputs: ['AvoidProjectilesChance'], cap: 75 },
  {
    line: /^\d+% chance to avoid all damage from hits$/i,
    outputs: ['AvoidAllDamageFromHitsChance'],
    cap: 75,
  },
  ...(['Physical', 'Fire', 'Cold', 'Lightning', 'Chaos'] as const).map((type) => ({
    line: new RegExp(String.raw`^\d+% chance to avoid ${type} damage from hits$`, 'i'),
    outputs: [`Avoid${type}DamageChance`],
    cap: 75,
  })),
] as const;

const atCap: Reason = (tried) => {
  const stands = (output: string, cap: number): boolean =>
    [tried.base, tried.after].every(({ outputs }) => (numberOf(outputs, output) ?? 0) >= cap);
  const found = changedLines(tried).flatMap((each) => {
    const rule = CAPS.find(({ line }) => line.test(each.line));
    return rule?.outputs.every((output) => stands(output, rule.cap)) === true
      ? [
          `"${each.line}" of ${each.of} adds to ${rule.outputs.join(', ')}, at the cap of ${String(rule.cap)}% with it and without it`,
        ]
      : [];
  });
  return found.length === 0 ? null : found.join('; ');
};

const conditionOff: Reason = (tried) => {
  const stood = standing(tried);
  const off = tried.notes.conditions.filter((each) => !each.countsNow && !stood(each));
  const said = off.map(
    ({ of, line, condition }) => `"${line}" of ${of} counts only under a condition: ${condition}`,
  );
  return said.length === 0
    ? null
    : `${[...new Set(said)].join('; ')}. The config does not count that as true`;
};

const LESS_NEEDED = /\battribute requirements\b|\bno (?:level|attribute) requirements?\b/i;

/** The numbers of a build without a lack of attributes, as "Strength 35 spare". Null with a lack. */
const spareOf = ({ outputs }: Measurement): string | null => {
  const rows = (['Str', 'Dex', 'Int'] as const).flatMap((name) => {
    const need = numberOf(outputs, `Req${name}`);
    return need === null ? [] : [{ name, spare: (numberOf(outputs, name) ?? 0) - need }];
  });
  if (rows.some(({ spare }) => spare < 0)) {
    return null;
  }
  const words = { Str: 'Strength', Dex: 'Dexterity', Int: 'Intelligence' } as const;
  return rows.map(({ name, spare }) => `${words[name]} ${numberText(spare)}`).join(', ');
};

const requirementMet: Reason = (tried) => {
  const lines = changedLines(tried).filter(({ line }) => LESS_NEEDED.test(line));
  const spare = spareOf(tried.base);
  if (lines.length === 0 || spare === null) {
    return null;
  }
  const said = `${quoted(lines)} helps with requirements that are met already`;
  return spare === '' ? said : `${said}, to spare: ${spare}`;
};

// PoB's window marks no anoint as unscalable, the game's export does: the same anoint put in again reads the same.
const textOf = (item: EquippedItem): string =>
  item.text.replaceAll('{unscalable}{enchant}Allocates ', '{enchant}Allocates ');

/** All a change can lay hands on, as far as the facts show it. */
const stateOf = ({
  items,
  passives,
  skillGroups,
  config,
  sets,
  flasks,
  mainSkill,
}: BuildFacts): string =>
  JSON.stringify([
    items.map((item) => [item.slot, textOf(item), item.use]),
    passives.allocated,
    [...config.input].toSorted(([a], [b]) => (a < b ? -1 : Number(a > b))),
    config.customMods,
    [sets.trees, sets.items, sets.skills, sets.config].map(({ active }) => active),
    ...[skillGroups, flasks, mainSkill],
  ]);

const sameAsNow: Reason = ({ base, after, notes }) => {
  if (stateOf(base.facts) !== stateOf(after.facts)) {
    return null;
  }
  return notes.touched.length === 0
    ? 'The same as now: nothing was changed'
    : 'The same as now: the build holds exactly this already';
};

/** Every touched thing is an option, and neither side reads one of them. */
const optionNotRead: Reason = ({ base, after, notes }) => {
  const options = notes.touched.flatMap((each) => (each.kind === 'option' ? [each.option] : []));
  return options.length < notes.touched.length
    ? null
    : unreadOptionsText(options, [after.facts, base.facts]);
};

/** The numbers are those of one skill, so a gem of another group can do nothing to them. */
const otherGroup: Reason = ({ after, notes }) => {
  const main = after.facts.mainSkill;
  const others = notes.touched.flatMap((touched) => {
    const group =
      touched.kind === 'group' && touched.position !== main?.group
        ? after.facts.skillGroups.find(({ position }) => position === touched.position)
        : undefined;
    return group === undefined || group.inFullDps ? [] : [groupWords(group)];
  });
  return main === null || others.length === 0 || others.length < notes.touched.length
    ? null
    : `The numbers are those of the main skill ${main.name}, and the gem group of ${listOf(others)} changes none of them`;
};

// How the engine words a change that counts for nothing (`src/engine/lua/kinds-gems.lua`, `kinds-items.lua`). What else it
// writes into `assumed` is a choice, and no choice explains a zero.
const ENGINE_REASON =
  /\bcounts? for nothing\b|\bsupports no skill of\b|\bhighest PoB has numbers for$|\bis allocated on the tree already$/;

const saidByEngine: Reason = ({ notes }) => {
  const said = notes.assumed.filter((line) => ENGINE_REASON.test(line));
  return said.length === 0 ? null : said.join('; ');
};

/**
 * The first that fits is told. A build that did not change stands first: it explains its zero for certain, whatever its lines say.
 */
const REASONS: readonly (readonly [Zero['code'], Reason])[] = [
  ['same-as-now', sameAsNow],
  ['option-not-read', optionNotRead],
  ['not-read', notRead],
  ['no-model', noModel],
  ['slot-gives-nothing', slotGivesNothing],
  ['at-cap', atCap],
  ['condition-off', conditionOff],
  ['requirement-met', requirementMet],
  ['slot-gives-nothing', saidByEngine],
  ['slot-gives-nothing', otherGroup],
] as const;

/** The unread lines that leave no number wrong, for a row that found no other reason. */
const harmlessWords = (game: Game, tried: Tried): string => {
  const stood = standing(tried);
  const lines = tried.notes.notRead.filter((each) => !stood(each));
  const said = handledLines(game).flatMap(({ pattern, reason }) =>
    lines.filter(({ line }) => pattern.test(line)).map((each) => `${quoted([each])}: ${reason}`),
  );
  return behind('. What PoB does not read leaves no number wrong. ', [...new Set(said)].join('; '));
};

/** What PoB 2 keeps for its warning of an empty charm slot: no number of the build, a charm that is off moves it too (10783419a). */
const EMPTY_CHARMS = 'EmptyCharms';

/** Null when an output moved, a shown one or not. */
export const zeroOf = (game: Game, tried: Tried): Zero | null => {
  const moved = otherMoved(tried.base.outputs, tried.after.outputs, []);
  if (moved.some((name) => name !== EMPTY_CHARMS)) {
    return null;
  }
  for (const [code, reason] of REASONS) {
    const text = reason(tried, game);
    if (text !== null) {
      return { code, text };
    }
  }
  return {
    code: 'no-reason-found',
    text: `No reason found: PoB answers the same for every output${harmlessWords(game, tried)}`,
  };
};

/** What `gains`, `notRead`, `zero` and `assumed` of a row hold. A row with anything in `notRead` is "not modelled". */
export const whyOf = (game: Game, tried: Tried): WhyParts => {
  const { notes } = tried;
  const { unread, effects, noModel: without } = unreadOf(game, tried);
  return {
    gains: gainsOf(game, tried),
    notRead: [
      ...unread.map(({ of, line }) => `${of}: ${line}`),
      ...effects.map(({ of, line, what }) => `${of}: ${line} (PoB has no model for ${what})`),
      ...without.map(({ of, line }) => `${of}: ${line} (PoB has no model for it)`),
    ],
    zero: zeroOf(game, tried),
    assumed: [
      ...chosenSkill(tried),
      ...notes.assumed,
      ...notes.carried.map(({ kind, text }) => `carried over from the old item: ${kind} ${text}`),
      ...(notes.removed.length === 0
        ? []
        : [`passives that went: ${listOf(notes.removed.map(({ name }) => name))}`]),
    ],
  };
};

// What a change breaks (S41 R14, R19): a need no longer met, a cost no longer paid, a limit passed, a cap or an immunity lost, a main skill that moved.
import type { Game } from '@exile-workbench/contracts';
import { isHisSlot } from '../answers/squire.ts';
import { numberOf, numberText, plainText, valueOf, valueText } from '../answers/value.ts';
import type { AnswerValue } from '../answers/value.ts';
import { listOf } from '../commands/words.ts';
import type {
  BuildFacts,
  Change,
  EquippedItem,
  MainSkill,
  Measurement,
  Outputs,
  PobValue,
  SkillGroup,
} from '../engine/protocol.ts';
import type { TryNotes } from '../engine/try-notes.ts';
import type { Loss, Wearable } from '../measure/row.ts';
import { poe1Breaks } from './breaks-poe1.ts';
import { poe2Breaks } from './breaks-poe2.ts';
import type { BreakKind, BreakTable, Immunity, Marker, WarningRule } from './breaks-poe2.ts';

/** A measured change: the build before it, after it, and what the engine said of it. */
export type Tried = {
  readonly base: Measurement;
  readonly after: Measurement;
  readonly notes: TryNotes;
  /** As they were measured: what the caller chose himself is no break. */
  readonly changes: readonly Change[];
};

export type Break = {
  readonly loss: Loss;
  /** The output this break speaks for, so that no plain loss says it again. */
  readonly output: string | null;
};

type Ends = Pick<Loss, 'from' | 'to'>;

const NO_ENDS = { from: null, to: null } as const satisfies Ends;

const broken = (
  kind: BreakKind,
  what: string,
  { from, to, output }: Ends & { readonly output?: string },
): Break => ({ loss: { breaks: true, kind, what, from, to }, output: output ?? null });

const said = (value: PobValue): AnswerValue => ({ kind: 'computed', value });

const outputEnds = ({ base, after }: Tried, name: string): Ends => ({
  from: valueOf(base.outputs.get(name)),
  to: valueOf(after.outputs.get(name)),
});

const NOISE = 1e-9;
// Two finite figures: the last digits of a sum are no fall.
const fell = (from: number, to: number): boolean =>
  from - to > NOISE * Math.max(Math.abs(from), Math.abs(to));

export const itemTitle = ({ name, base }: Pick<EquippedItem, 'name' | 'base'>): string =>
  name === '' ? base : `${name}, ${base}`;

const itemIn = ({ items }: BuildFacts, slot: string): EquippedItem | undefined =>
  items.find((item) => item.slot === slot);

/** The same item with another anoint or other runes: nobody puts a new one on. */
const isRedressed = (worn: EquippedItem, now: EquippedItem): boolean => {
  const own = ({ name, base, rarity, lines }: EquippedItem): string =>
    JSON.stringify([
      name,
      base,
      rarity,
      lines.filter(({ section }) => section !== 'enchant' && section !== 'rune'),
    ]);
  return own(worn) === own(now);
};

const itemsThatCame = ({ base, after, notes }: Tried): readonly EquippedItem[] =>
  notes.touched.flatMap((touched) => {
    // What a Squire's item asks for is no need of the character.
    const isWorn = touched.kind === 'slot' && !isHisSlot(touched.slot);
    const now = isWorn ? itemIn(after.facts, touched.slot) : undefined;
    const worn = now === undefined ? undefined : itemIn(base.facts, now.slot);
    return now === undefined || (worn !== undefined && isRedressed(worn, now)) ? [] : [now];
  });

type Missing = Extract<Wearable, { readonly ok: false }>['missing'][number];

const ATTRIBUTES = [
  { what: 'str', output: 'Str', word: 'Strength' },
  { what: 'dex', output: 'Dex', word: 'Dexterity' },
  { what: 'int', output: 'Int', word: 'Intelligence' },
] as const;

const missingOf = (item: EquippedItem, { outputs, facts }: Measurement): readonly Missing[] => {
  const { level } = facts.identity;
  const isShort = (output: string, need: number, have: number): boolean => {
    // PoB counts the needs of what is in use, with all that lowers or ignores them. The rest is compared as it stands.
    const counted = numberOf(outputs, `Req${output}`) ?? 0;
    return need > have && (item.use !== 'on' || counted > have);
  };
  return [
    ...(item.requires.level > level
      ? [{ what: 'level', need: item.requires.level, have: level } as const]
      : []),
    ...ATTRIBUTES.flatMap(({ what, output }) => {
      const [need, have] = [item.requires[what], numberOf(outputs, output) ?? 0];
      return isShort(output, need, have) ? [{ what, need, have }] : [];
    }),
  ];
};

/** Whether the character can wear today what the changes put on (T12.3). Null when they put nothing on. */
export const wearableOf = (tried: Tried): Wearable | null => {
  const came = itemsThatCame(tried);
  const missing = came.flatMap((item) => missingOf(item, tried.after));
  if (came.length === 0) {
    return null;
  }
  return missing.length === 0 ? { ok: true } : { ok: false, missing };
};

const NEED_WORDS = {
  level: 'level',
  str: 'Strength',
  dex: 'Dexterity',
  int: 'Intelligence',
} as const;

const wearBreaks = (tried: Tried): readonly Break[] =>
  itemsThatCame(tried).flatMap((item) =>
    missingOf(item, tried.after).map(({ what, need, have }) =>
      broken(
        'requirement',
        `cannot be worn now: ${itemTitle(item)} asks for ${NEED_WORDS[what]} ${numberText(need)}`,
        {
          from:
            what === 'level'
              ? said(tried.base.facts.identity.level)
              : outputEnds(tried, ATTRIBUTES.find((each) => each.what === what)?.output ?? '').from,
          to: said(have),
        },
      ),
    ),
  );

export const namesIn = (
  { pattern, lists }: WarningRule,
  { warnings }: BuildFacts,
): readonly string[] =>
  warnings.flatMap((warning) => {
    const found = pattern.exec(plainText(warning));
    const name = found?.[1] ?? '';
    if (found === null) {
      return [];
    }
    return lists === true ? name.split(', ') : [name];
  });

/** The entries of `now` beyond those of `before`: PoB lists a skill once per group it stands in. */
const beyond = (now: readonly string[], before: readonly string[]): readonly string[] => {
  const left = [...before];
  return now.filter((name) => {
    const at = left.indexOf(name);
    if (at !== -1) {
      left.splice(at, 1);
    }
    return at === -1;
  });
};

const holds = ({ items, skillGroups }: BuildFacts, name: string): boolean =>
  // PoB 2 sums up the needs of the supports under a name of its own.
  name.startsWith('your total ') ||
  items.some(
    (item) => itemTitle(item) === name || (item.name === '' && name.includes(item.base)),
  ) ||
  skillGroups.some(({ gems }) => gems.some((gem) => gem.name === name));

/**
 * PoB names only the biggest need of an attribute. So a new name can be an old lack that stood behind a bigger one:
 * it is a break when the lack grew, or when the thing is new on the character. A name PoB warned of before the change
 * is no break (R14): a lack of it that grew is a loss.
 */
const needBreaks = (rule: WarningRule, tried: Tried): readonly Break[] => {
  const { base, after } = tried;
  const { need = '', ends = '' } = rule;
  const [before, now] = [namesIn(rule, base.facts), namesIn(rule, after.facts)];
  const lack = ({ outputs }: Measurement): number =>
    (numberOf(outputs, need) ?? 0) - (numberOf(outputs, ends) ?? 0);
  const grew = before.length === 0 || fell(lack(after), lack(base));
  // What `wearBreaks` says of a new item is not said twice.
  const told = new Set(
    itemsThatCame(tried)
      .filter((item) =>
        missingOf(item, after).some(({ what }) =>
          ATTRIBUTES.some((a) => a.what === what && a.output === ends),
        ),
      )
      .map(itemTitle),
  );
  return now
    .filter(
      (name) => !told.has(name) && (grew || !(before.includes(name) || holds(base.facts, name))),
    )
    .map((name) => {
      const asked = numberText(numberOf(after.outputs, need) ?? 0);
      if (before.includes(name)) {
        const what = `${rule.what} ${name}, short before too, which asks for ${asked}`;
        return {
          loss: { breaks: false, kind: 'output', what, ...outputEnds(tried, ends) },
          output: ends,
        };
      }
      return broken(
        'requirement',
        `${rule.what} ${name}, which asks for ${asked}`,
        outputEnds(tried, ends),
      );
    });
};

/** The main skill stands first, with what one use of it costs: the pool can stand still while the cost grows. */
const mainFirst = (names: readonly string[], rule: WarningRule, after: Measurement): string => {
  const main = after.facts.mainSkill?.name;
  const others = names.filter((name) => name !== main);
  if (main === undefined || others.length === names.length) {
    return listOf(others);
  }
  const cost = rule.cost === undefined ? null : numberOf(after.outputs, rule.cost);
  const asks = cost === null ? '' : `, which costs ${numberText(cost)}`;
  return listOf([`${main} (the main skill${asks})`, ...others]);
};

const ruleBreaks = (rule: WarningRule, tried: Tried): readonly Break[] => {
  const { base, after, notes } = tried;
  const { meaning } = rule;
  if (meaning === 'said elsewhere' || (rule.exceptAddedPassive === true && notes.path !== null)) {
    return [];
  }
  if (rule.need !== undefined) {
    return needBreaks(rule, tried);
  }
  const fresh = beyond(namesIn(rule, after.facts), namesIn(rule, base.facts));
  if (fresh.length === 0) {
    return [];
  }
  const what = `${rule.what} ${mainFirst(fresh, rule, after)}`.trim();
  if (meaning === 'note') {
    return [{ loss: { breaks: false, kind: 'output', what, ...NO_ENDS }, output: null }];
  }
  const { ends } = rule;
  return [
    broken(
      meaning,
      what,
      ends === undefined ? NO_ENDS : { ...outputEnds(tried, ends), output: ends },
    ),
  ];
};

/** A warning the table does not know is a break: a new pin can bring one, and silence would hide it. */
const unknownWarnings = ({ warnings }: BreakTable, { base, after }: Tried): readonly Break[] =>
  beyond(after.facts.warnings, base.facts.warnings)
    .map(plainText)
    .filter((warning) => !warnings.some(({ pattern }) => pattern.test(warning)))
    .map((warning) => broken('limit', `PoB warns: ${warning}`, NO_ENDS));

const reservedBreaks = ({ unreserved }: BreakTable, tried: Tried): readonly Break[] =>
  unreserved.flatMap(({ output, label, least }) => {
    const from = numberOf(tried.base.outputs, output);
    const to = numberOf(tried.after.outputs, output);
    const isBroken = to !== null && to < least && (from === null || fell(from, to));
    return isBroken
      ? [
          broken('cost', `${label} under ${String(least)}`, {
            ...outputEnds(tried, output),
            output,
          }),
        ]
      : [];
  });

export const isChaosInoculated = (outputs: Outputs): boolean =>
  outputs.get('ChaosInoculation') === true;

const capBreaks = ({ resistances }: BreakTable, tried: Tried): readonly Break[] => {
  const { base, after } = tried;
  return resistances.flatMap((type) => {
    const name = `${type}Resist`;
    const [from, to] = [numberOf(base.outputs, name), numberOf(after.outputs, name)];
    const lacks = numberOf(after.outputs, `Missing${name}`) ?? 0;
    const unused = type === 'Chaos' && isChaosInoculated(after.outputs);
    return from === null || to === null || unused || lacks <= 0 || !fell(from, to)
      ? []
      : [
          broken('cap', `${type} resistance (%), its cap is ${numberText(to + lacks)}`, {
            ...outputEnds(tried, name),
            output: name,
          }),
        ];
  });
};

const isWhole = ({ output, whole }: Marker, outputs: Outputs): boolean => {
  const value = outputs.get(output);
  switch (whole) {
    case 'full':
      return typeof value === 'number' && value >= 100;
    case 'none':
      return typeof value === 'number' && value <= 0;
    case 'on':
      return value === true;
    case 'infinite':
      return value === Infinity;
  }
};

const MARKER_WORDS = {
  full: ', chance to avoid it (%)',
  none: ', how much of it is felt (%)',
  on: '',
  infinite: ', biggest hit survived',
} as const satisfies Readonly<Record<Marker['whole'], string>>;

const immunityBreaks = ({ immunities }: BreakTable, tried: Tried): readonly Break[] =>
  immunities.flatMap(({ to, markers }: Immunity) => {
    const marker = markers.find((each) => isWhole(each, tried.base.outputs));
    if (marker === undefined || markers.some((each) => isWhole(each, tried.after.outputs))) {
      return [];
    }
    const { from, to: now } = outputEnds(tried, marker.output);
    // PoB leaves out a flag that is off.
    const ends = { from, to: marker.whole === 'on' ? said(false) : now, output: marker.output };
    return [broken('immunity', `Immunity to ${to}${MARKER_WORDS[marker.whole]}`, ends)];
  });

const groupOf = ({ skillGroups }: BuildFacts, { group }: MainSkill): string | null => {
  const found = skillGroups.find(({ position }) => position === group);
  return found === undefined ? null : groupKey(found);
};
// A position moves with the groups PoB adds (E9), so a group is known by what it holds.
const groupKey = ({ slot, label, grantedBy, gems }: SkillGroup): string =>
  JSON.stringify([slot, label, grantedBy, gems.map(({ name }) => name)]);

type SkillMove = Ends & { readonly word: string; readonly what: string };

const skillMoves = (
  was: MainSkill,
  now: MainSkill,
  { base, after }: Tried,
): readonly SkillMove[] => {
  const end = (value: string | number | null): AnswerValue | null =>
    value === null ? null : said(value);
  if (was.name !== now.name) {
    return [
      { word: 'main skill', what: 'Another main skill', from: end(was.name), to: end(now.name) },
    ];
  }
  const oldGroup = groupOf(base.facts, was);
  const leftIt =
    oldGroup !== groupOf(after.facts, now) &&
    after.facts.skillGroups.some((group) => groupKey(group) === oldGroup);
  const inOther = `${now.name} in another gem group`;
  return [
    ...(leftIt
      ? [{ word: 'main skill', what: 'Another main skill', from: end(was.name), to: end(inOther) }]
      : []),
    ...(was.part === now.part
      ? []
      : [
          {
            word: 'part',
            what: `Another part of ${now.name}`,
            from: end(was.part),
            to: end(now.part),
          },
        ]),
    ...(was.minion === now.minion
      ? []
      : [
          {
            ...{ word: 'minion', what: `Another minion of ${now.name}` },
            ...{ from: end(was.minion), to: end(now.minion) },
          },
        ]),
  ];
};

const movesOf = (tried: Tried): readonly SkillMove[] => {
  const [was, now] = [tried.base.facts.mainSkill, tried.after.facts.mainSkill];
  if (was === null || now === null) {
    return [];
  }
  const [from, to] = [was.weaponSet, now.weaponSet];
  return [
    ...skillMoves(was, now, tried),
    ...(from === null || to === null || from === to
      ? []
      : [
          {
            ...{ word: 'weapon set', what: `Another weapon set for ${now.name}` },
            ...{ from: said(from), to: said(to) },
          },
        ]),
  ];
};

/** The caller switched the skills himself, or named this very skill. One that did not come of it moved by another change. */
const isChosen = ({ base, after, changes }: Tried): boolean => {
  const isSwitched = changes.some(
    (change) => change.kind === 'stage' || (change.kind === 'sets' && change.skills !== undefined),
  );
  const named = changes.findLast((change) => change.kind === 'main-skill');
  if (isSwitched || named === undefined) {
    return isSwitched;
  }
  const group = base.facts.skillGroups.find(({ position }) => position === named.group);
  const asked = group?.skills[named.skill - 1];
  return asked === undefined || asked === after.facts.mainSkill?.name;
};

const wordsOf = (value: AnswerValue | null): string => (value === null ? 'none' : valueText(value));

/** What the caller switched of the main skill, one plain line each. */
export const chosenSkill = (tried: Tried): readonly string[] =>
  isChosen(tried)
    ? movesOf(tried).map(({ word, from, to }) => `${word}: ${wordsOf(from)}, now ${wordsOf(to)}`)
    : [];

const skillBreaks = (tried: Tried): readonly Break[] => {
  const [was, now] = [tried.base.facts.mainSkill, tried.after.facts.mainSkill];
  if (was !== null && now === null) {
    const ends = { from: said(was.name), to: null };
    return [broken('skill', 'No skill is left, the main skill was', ends)];
  }
  return isChosen(tried)
    ? []
    : movesOf(tried).map(({ what, from, to }) => broken('skill', what, { from, to }));
};

const KIND_ORDER = ['requirement', 'cost', 'limit'] as const;

/** What breaks, in the order of R14, then the notes, which break nothing. */
export const breaksOf = (game: Game, tried: Tried): readonly Break[] => {
  const table = game === 'poe1' ? poe1Breaks() : poe2Breaks();
  const warned = [
    ...wearBreaks(tried),
    ...table.warnings.flatMap((rule) => ruleBreaks(rule, tried)),
    ...unknownWarnings(table, tried),
  ];
  return [
    ...KIND_ORDER.flatMap((kind) => warned.filter(({ loss }) => loss.kind === kind)),
    ...reservedBreaks(table, tried),
    ...capBreaks(table, tried),
    ...immunityBreaks(table, tried),
    ...skillBreaks(tried),
    ...warned.filter(({ loss }) => !loss.breaks),
  ];
};

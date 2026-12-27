// The command `stats`: the headline, asked outputs by PoB's name, and the figures of the game against PoB's.
import { z } from 'zod';
import { figureRows } from '../answers/headline.ts';
import type { Headline } from '../answers/headline.ts';
import { HIS_OUTPUT } from '../answers/squire.ts';
import { isMeanOfBoth, numberText, rowText, valueOf, valueText } from '../answers/value.ts';
import type { AnswerRow, AnswerValue } from '../answers/value.ts';
import { closest } from '../config/closest.ts';
import type { Measurement, Outputs } from '../engine/protocol.ts';
import { buildIdArgument, command } from './command.ts';
import type { Command } from './command.ts';
import { fileNoteRows, readHeld } from './held-build.ts';
import type { Read } from './held-build.ts';
import { answerOnBasis } from './measured-answer.ts';

const OFFERED = 3;

const DAMAGE = /DPS$|Dot|Damage$/u;
const MINION = 'Minion.';

// Two kinds of damage the headline leaves out for some skills.
const KIND_WORDS: Readonly<Record<string, string>> = {
  TotalDPS: 'hit damage per second',
  AverageDamage: 'damage of one use, hits alone',
} as const;

// The same two where both weapons hit in each use.
const BOTH_WORDS: Readonly<Record<string, string>> = {
  TotalDPS:
    'hit damage per second, the damage of one use with both weapons times the uses per second',
  AverageDamage: 'hits of one weapon alone, the mean of the two: one use deals both',
} as const;

/** What a row is read from: a build at one state. */
type Shown = { readonly headline: Headline; readonly measured: Measurement };

/** The skill and the kind behind a damage output, null for any other one. */
const damageLabel = (name: string, { measured }: Shown): string | null => {
  const { mainSkill } = measured.facts;
  const bare = name.startsWith(MINION) ? name.slice(MINION.length) : name;
  if (!DAMAGE.test(bare)) {
    return null;
  }
  const isMean = isMeanOfBoth(measured.outputs, name);
  if (isHis(name)) {
    const his = `of the Squire's ${measured.facts.squire?.skill ?? 'damage'}`;
    const kind = BOTH_WORDS[name.slice(HIS_OUTPUT.length)];
    return isMean && kind !== undefined ? `${his}, ${kind}` : his;
  }
  if (mainSkill === null) {
    return 'no main skill is set in this build, PoB measures a bare attack of its own';
  }
  const by =
    bare === name ? mainSkill.name : `${mainSkill.name} by one ${mainSkill.minion ?? 'minion'}`;
  const kind = (isMean ? BOTH_WORDS[bare] : undefined) ?? KIND_WORDS[bare];
  const hidden = bare === 'TotalDPS' && mainSkill.showsAverage;
  return [
    kind === undefined ? `of ${by}` : `${by}, ${kind}`,
    ...(hidden ? ['PoB itself shows this skill as damage of one use and hides this figure'] : []),
  ].join(', ');
};

/** The closest names of this build, null once the searches of one call are spent. */
type Near = (name: string) => readonly string[] | null;

const isHis = (name: string): boolean => name.startsWith(HIS_OUTPUT);

// His names and the others apart: together one search goes through three times as many.
const nearIn = (outputs: Outputs): Near => {
  const names = [...outputs.keys()];
  const [his, others] = [names.filter(isHis), names.filter((name) => !isHis(name))];
  let searched = 0;
  return (name) => {
    searched += 1;
    const known = isHis(name) && his.length > 0 ? his : others;
    return searched > SEARCHED ? null : closest(name, known, OFFERED);
  };
};

/** One asked name: PoB's value, or the closest names when PoB computes none. */
type AskedOutput =
  | { readonly name: string; readonly row: AnswerRow }
  | { readonly name: string; readonly closest: readonly string[] | null };

// One search goes through some 900 names: 200 of them would hold the daemon for over a second.
const SEARCHED = 30;

const headlineRow = (name: string, { headline }: Shown): AnswerRow | undefined =>
  headline.sections.flatMap(({ rows }) => rows).find((row) => row.name === name);

export const askedOutput = (name: string, read: Shown, near: Near): AskedOutput => {
  const { outputs } = read.measured;
  const shown = read.headline.sections.flatMap(({ rows }) => rows).find((row) => row.name === name);
  if (shown !== undefined && (outputs.has(name) || shown.value.kind === 'not measured')) {
    return { name, row: shown };
  }
  if (!outputs.has(name)) {
    return { name, closest: near(name) };
  }
  const label = damageLabel(name, read) ?? '';
  return { name, row: { name, label, value: valueOf(outputs.get(name)), unit: '', notes: [] } };
};

const notComputed = (name: string, near: readonly string[] | null): string => {
  const names =
    near === null
      ? 'The closest names were not searched, ask fewer in one call'
      : `The closest names: ${near.join(', ')}`;
  return `PoB does not compute ${name} here. ${names}`;
};

const askedText = (asked: AskedOutput): string => {
  if ('closest' in asked) {
    return `- ${notComputed(asked.name, asked.closest)}`;
  }
  const { name, row } = asked;
  return row.label === '' ? `- ${rowText({ ...row, label: name })}` : `- ${name}, ${rowText(row)}`;
};

// The share of a whole the game may show without: parts PoB adds to the figure (`vendor/pob2/src/Modules/CalcOffence.lua`).
const DAMAGE_PARTS = [
  'TotalDotDPS',
  'IgniteDPS',
  'BleedDPS',
  'PoisonDPS',
  'ImpaleDPS',
  'DecayDPS',
  'CausticGroundDPS',
  'BurningGroundDPS',
  'CorruptingBloodDPS',
  'MirageDPS',
  'CullingDPS',
  'ReservationDPS',
] as const;

const partNames = (name: string): readonly string[] => {
  const prefix = name.startsWith(MINION) ? MINION : '';
  return DAMAGE.test(name)
    ? DAMAGE_PARTS.map((part) => `${prefix}${part}`).filter((part) => part !== name)
    : [`${name}OverCap`, `${name}Reserved`, name.replace('Unreserved', 'Reserved')].filter(
        (part) => part !== name,
      );
};

// The game rounds what it shows: a figure counts as equal within one step of its last given digit.
const stepOf = (value: number): number =>
  10 ** -(/\.(\d+)$/u.exec(String(value))?.[1]?.length ?? 0);

const PART_TOLERANCE = 0.005;

type Compared = {
  readonly name: string;
  readonly game: number;
  readonly pob: AnswerValue;
} & (
  | { readonly result: 'match' }
  | {
      readonly result: 'different';
      /** PoB's figure less the game's. */
      readonly difference: number;
      /** The output that is as big as the difference, null when none of the known parts is. */
      readonly part: { readonly name: string; readonly value: number } | null;
    }
  | { readonly result: 'not compared'; readonly why: string }
);

const partOf = (
  outputs: Outputs,
  name: string,
  { difference, step }: { readonly difference: number; readonly step: number },
): { readonly name: string; readonly value: number } | null => {
  for (const part of partNames(name)) {
    const value = outputs.get(part);
    if (
      typeof value === 'number' &&
      value > 0 &&
      Math.abs(Math.abs(difference) - value) <= Math.max(step, value * PART_TOLERANCE)
    ) {
      return { name: part, value };
    }
  }
  return null;
};

const compared = ([name, game]: readonly [string, number], read: Read, near: Near): Compared => {
  const { outputs } = read.measured;
  const raw = outputs.get(name);
  const pob = valueOf(raw);
  const unmeasured = headlineRow(name, read)?.value;
  if (unmeasured?.kind === 'not measured') {
    return { name, game, pob: unmeasured, result: 'not compared', why: unmeasured.reason };
  }
  if (raw === undefined) {
    return { name, game, pob, result: 'not compared', why: notComputed(name, near(name)) };
  }
  if (typeof raw !== 'number' || !Number.isFinite(raw)) {
    const why = `PoB's value is ${valueText(pob)}, no finite number`;
    return { name, game, pob, result: 'not compared', why };
  }
  const step = stepOf(game);
  const difference = raw - game;
  return Math.abs(difference) < step
    ? { name, game, pob, result: 'match' }
    : {
        ...{ name, game, pob, result: 'different', difference },
        part: partOf(outputs, name, { difference, step }),
      };
};

const percentText = (difference: number, game: number): string =>
  game === 0 ? '' : `, ${numberText(Math.abs(difference / game) * 100)}% of the game's figure`;

const partText = (
  part: Extract<Compared, { readonly result: 'different' }>['part'],
  difference: number,
): string => {
  if (part === null) {
    return 'No known part of the figure is as big as the difference';
  }
  const why =
    difference > 0 ? 'the game may show the figure without it' : 'the game may count it on top';
  return `The difference is as big as ${part.name} (${numberText(part.value)}): ${why}, which is a guess from the size alone`;
};

const comparedText = (each: Compared): string => {
  const { name, game, pob } = each;
  const ends = `${name}: the game ${numberText(game)}, PoB ${valueText(pob)}`;
  switch (each.result) {
    case 'match':
      return `- ${ends}: match`;
    case 'not compared':
      return `- ${name}: the game ${numberText(game)}, not compared: ${each.why}`;
    case 'different': {
      const { difference, part } = each;
      const side = difference > 0 ? 'higher' : 'lower';
      return [
        `- ${ends}: PoB is ${side} by ${numberText(Math.abs(difference))}${percentText(difference, game)}`,
        partText(part, difference),
      ].join('. ');
    }
  }
};

const MATCH_RULE =
  'Figures of the game against PoB, a match is a difference under one step of the last digit you gave:';

const statsRows = (
  { headline, file }: Read,
  asked: readonly AskedOutput[],
  game: readonly Compared[],
): readonly string[] => {
  const single = asked.length + game.length > 0;
  return [
    ...fileNoteRows(file),
    ...figureRows(single ? { ...headline, sections: [] } : headline),
    ...(game.length === 0 ? [] : ['', MATCH_RULE, ...game.map(comparedText)]),
    ...(asked.length === 0 ? [] : ['', 'Asked outputs:', ...asked.map(askedText)]),
  ];
};

/** One name for the Squire's damage by type: what a hit deals, what the enemy makes of it, and the resistances that stand behind that. */
const HIS_DAMAGE = `${HIS_OUTPUT}DamageByType`;
const TYPES = ['Physical', 'Fire', 'Cold', 'Lightning', 'Chaos'] as const;

const hisDamageNames = (outputs: Outputs): readonly string[] =>
  TYPES.flatMap((type) => [
    `MainHand.${type}HitAverage`,
    `OffHand.${type}HitAverage`,
    `MainHand.${type}EffMult`,
    `OffHand.${type}EffMult`,
    `Enemy${type}Resist`,
    `Enemy${type}ResistAfterPenetration`,
  ])
    .map((name) => `${HIS_OUTPUT}${name}`)
    .filter((name) => outputs.has(name));

/** The names as asked, each view as the names it stands for. One that finds none stays, so it is answered as unknown. */
const expanded = (names: readonly string[], outputs: Outputs): readonly string[] => {
  const his = hisDamageNames(outputs);
  return [
    ...new Set(names.flatMap((name) => (name === HIS_DAMAGE && his.length > 0 ? his : [name]))),
  ];
};

const outputName = (): z.ZodString => z.string().min(1).max(100);

export const statsCommand: Command = command({
  name: 'stats',
  purpose:
    'Reads the numbers of a held build: use it for damage, pools, hits survived, resistances and costs, for any single output of Path of Building by its name, or to test the numbers against what the game shows. Without `names` and `game_values` it returns the main numbers with what they stand on. They count the config of the build as true: `check-config` says which of it has no source.',
  args: z.strictObject({
    build_id: buildIdArgument(),
    names: z
      .array(outputName())
      .max(200)
      .optional()
      .describe(
        'Outputs by the exact name Path of Building gives them, for example TotalEHP or Minion.CombinedDPS. Every number of a Squire is there as `Squire.<name>`, for example Squire.FireEffMult or Squire.EnemyColdResist, and Squire.DamageByType stands for his damage by type with the enemy resistances. A wrong one is answered with the closest three',
      ),
    game_values: z
      .record(outputName(), z.number())
      .optional()
      .describe(
        'Figures the game shows, by the output name of Path of Building, for example {"Life": 1639, "FireResist": 75}. Each is answered with match or the difference',
      ),
  }),
  run: async ({ build_id: id, names = [], game_values: values = {} }, call) => {
    const read = await readHeld(id, call);
    if (!read.ok) {
      return read;
    }
    const { build, measured, basis, headline, file } = read.value;
    const outputs = new Map([...(measured.hisOutputs ?? []), ...measured.outputs]);
    const near = nearIn(outputs);
    const all = { ...read.value, measured: { ...measured, outputs } };
    const asked = expanded(names, outputs).map((name) => askedOutput(name, all, near));
    const game = Object.entries(values).map((each) => compared(each, all, near));
    const single = asked.length + game.length > 0;
    return answerOnBasis(statsRows(read.value, asked, game), {
      basis,
      more: single ? 'fewer `names` in one call' : 'the output by its name in `names`',
      data: {
        build_id: build.id,
        file,
        basis,
        warnings: headline.warnings,
        ...(single ? { asked, game } : { sections: headline.sections }),
      },
    });
  },
});

// The gains of a row, each with the condition it hangs on (S41 R17, SC5.7).
import type { Game } from '@exile-workbench/contracts';
import type { BuildFacts } from '../engine/protocol.ts';
import type { ConditionalLine, Touched, TouchedLine } from '../engine/try-notes.ts';
import type { Gain } from '../measure/row.ts';
import { itemTitle } from './breaks.ts';
import type { Tried } from './breaks.ts';
import { figureLabel, figuresOf } from './difference.ts';

/** The lines of a touched item or passive on one side. A gem has none in the facts. */
export const touchedLines = (
  { items, passives }: BuildFacts,
  touched: Touched,
): readonly TouchedLine[] => {
  if (touched.kind === 'slot') {
    return items
      .filter(({ slot }) => slot === touched.slot)
      .flatMap((item) => item.lines.map(({ text }) => ({ of: itemTitle(item), line: text })));
  }
  return touched.kind === 'passive'
    ? passives.allocated
        .filter(({ id }) => id === touched.id)
        .flatMap(({ name, lines }) => lines.map((line) => ({ of: name, line })))
    : [];
};

/**
 * Tells a line that stood there before and stands there still: an amulet keeps its lines under another anoint. Such a
 * line is no reason of any difference, and what PoB does with it weighs on both sides alike.
 */
export const standing = ({ base, after, notes }: Tried): ((each: TouchedLine) => boolean) => {
  const stood = new Set(
    notes.touched.flatMap((touched) => {
      const before = new Set(touchedLines(base.facts, touched).map(({ line }) => line));
      return touchedLines(after.facts, touched)
        .map(({ line }) => line)
        .filter((line) => before.has(line));
    }),
  );
  // The lines of an anointed passive are named after it: they stand with the anoint.
  return ({ of, line }) => stood.has(line) || stood.has(`Allocates ${of}`);
};

/** PoB's names of modifiers that only strengthen the hits (`modNameList`, `vendor/pob2/src/Modules/ModParser.lua`). */
const OFFENSIVE = [
  /^(?:Physical|Fire|Cold|Lightning|Chaos|Elemental|NonChaos)?(?:Min|Max)?Damage$/,
  /^(?:CritChance|CritMultiplier|Accuracy)$/,
  /(?:Penetration|DotMultiplier)$/,
] as const;
/** What no such modifier can raise. Leech and costs can follow the hits, so they are not here. */
const DEFENSIVE = [
  /(?:MaximumHitTaken|Resist|TotalPool|AvoidChance)$/,
  /^(?:Life|Mana|EnergyShield|Ward|TotalEHP|Spirit|EffectiveMovementSpeedMod)$/,
  /^(?:Armour|Evasion|EvadeChance|DeflectChance|DeflectionRating)$/,
] as const;

const isOneOf = (patterns: readonly RegExp[], name: string): boolean =>
  patterns.some((pattern) => pattern.test(name));

/**
 * Which part of a gain comes from which line nobody measured, so a condition stands beside every gain it can have made.
 * One the config does not count has no part in the number: it is told as what could come on top.
 */
const conditionFor = (name: string, conditions: readonly ConditionalLine[]): Gain['condition'] => {
  const near = conditions.filter(
    ({ modifier }) => !(isOneOf(OFFENSIVE, modifier) && isOneOf(DEFENSIVE, name)),
  );
  const wordsOf = (lines: readonly ConditionalLine[]): string =>
    [...new Set(lines.map(({ of, line, condition }) => `${condition} ("${line}" of ${of})`))].join(
      '; ',
    );
  const [counted, idle] = [
    wordsOf(near.filter(({ countsNow }) => countsNow)),
    wordsOf(near.filter(({ countsNow }) => !countsNow)),
  ];
  if (counted === '') {
    return idle === '' ? null : { text: idle, countsNow: false };
  }
  const beside = idle === '' ? '' : `. Not counted: ${idle}`;
  return { text: `${counted}${beside}`, countsNow: true };
};

/** The shown figures that got better, in the order of SC4. */
export const gainsOf = (game: Game, tried: Tried): readonly Gain[] => {
  const stood = standing(tried);
  const conditions = tried.notes.conditions.filter((each) => !stood(each));
  return figuresOf(game, tried)
    .filter(({ direction }) => direction === 'better')
    .map((figure) => ({
      what: figureLabel(figure),
      from: figure.before.value,
      to: figure.after.value,
      condition: conditionFor(figure.name, conditions),
    }));
};

// What an earlier build of a line hands on to a newer one: one list of changes in the caller's words, and by name all that stays behind.
import type { Game } from '@exile-workbench/contracts';
import { plainText } from '../answers/value.ts';
import type { BuildFacts, ConfigOption, FlaskSlot } from '../engine/protocol.ts';
import {
  carryConfig,
  carryOptions,
  joinCarries,
  type CarriedItem,
  type Carry,
} from './carry-config.ts';
import { carrySkills } from './carry-skills.ts';
import type { CarrySide } from './gem-texts.ts';

/** The parts. */
export const CARRY_PARTS = [
  'config',
  'main-skill',
  'weapon-sets',
  'flasks',
  'skill-choices',
] as const;
export type CarryPartName = (typeof CARRY_PARTS)[number];
/** `options` = the config without its custom modifiers, which are what-ifs. No caller of a command names it. */
export type CarryPart = CarryPartName | 'options';

type CarryAsk = {
  readonly game: Game;
  readonly earlier: CarrySide;
  readonly now: CarrySide;
  readonly parts: readonly CarryPart[];
  /** The weapon set all skills of the earlier build stand on that can run there, for they go in one change then. */
  readonly setOfAll: 1 | 2 | null;
  /** PoB's config options of the game. */
  readonly options: readonly ConfigOption[];
  /** The options the import read out of the character itself, as the bandit of GGG's own JSON. They stay. */
  readonly given: readonly string[];
};

const baseIn = ({ items }: BuildFacts, slot: string): string | null =>
  items.find((item) => item.slot === slot)?.base ?? null;

const carryFlask = ({ slot, name, on }: FlaskSlot, earlier: BuildFacts, now: BuildFacts): Carry => {
  const held = now.flasks.find((flask) => flask.slot === slot);
  const base = baseIn(earlier, slot);
  if (held === undefined || base === null || base !== baseIn(now, slot)) {
    const there = held === undefined ? 'nothing' : plainText(held.name);
    const gone = `${slot}: ${plainText(name)} was on, the character has ${there} there`;
    return { changes: [], leftOut: on ? [gone] : [] };
  }
  const item: CarriedItem = {
    change: { kind: 'flask', slot, on },
    name: `${slot} (${plainText(held.name)})`,
    now: held.on ? 'on' : 'off',
    then: on ? 'on' : 'off',
    mark: null,
  };
  return { changes: held.on === on ? [] : [item], leftOut: [] };
};

// An option whose only source is a flask that goes over as on has that source.
const withFlasks = (facts: BuildFacts, { changes }: Carry): BuildFacts => {
  const switched = new Map(
    changes.flatMap(({ change }) =>
      change.kind === 'flask' ? [[change.slot, change.on] as const] : [],
    ),
  );
  return {
    ...facts,
    flasks: facts.flasks.map((flask) => ({ ...flask, on: switched.get(flask.slot) ?? flask.on })),
    items: facts.items.map((item) =>
      switched.get(item.slot) === true && item.use === 'switched-off'
        ? { ...item, use: 'on' }
        : item,
    ),
  };
};

/** The changes in the order they have to be made. */
export const carryPlan = ({
  game,
  earlier,
  now,
  parts,
  setOfAll,
  options,
  given,
}: CarryAsk): Carry => {
  const flasks = joinCarries(
    parts.includes('flasks')
      ? earlier.facts.flasks.map((flask) => carryFlask(flask, earlier.facts, now.facts))
      : [],
  );
  const config = {
    game,
    earlier: earlier.facts,
    options,
    given,
    now: withFlasks(now.facts, flasks),
  };
  return joinCarries([
    flasks,
    ...(parts.includes('config') ? [carryConfig(config)] : []),
    ...(parts.includes('options') ? [carryOptions(config)] : []),
    carrySkills(
      { game, earlier, now, setOfAll },
      parts.filter((part) => part !== 'config' && part !== 'options' && part !== 'flasks'),
    ),
  ]);
};

// What of the earlier config goes over to a newer build of the line (S43 R12, AC8): the values set there that differ, each with how sure its source is. What the character has no source for stays behind by name.
import type { Game } from '@exile-workbench/contracts';
import { plainText, valueOf, valueText } from '../answers/value.ts';
import type { AskedChange } from '../changes/change.ts';
import { checkChange } from '../config/options.ts';
import { assumptionsOf, type Assumption } from '../config/sources.ts';
import type { BuildFacts, ConfigOption, CustomMods, PobValue } from '../engine/protocol.ts';

/** One thing that goes over, in the caller's words and in those of a reader. */
export type CarriedItem = {
  readonly change: AskedChange;
  readonly name: string;
  readonly now: string;
  readonly then: string;
  /** What has to be read with it, null when there is nothing. */
  readonly mark: string | null;
};

/** `leftOut` holds a sentence each. */
export type Carry = {
  readonly changes: readonly CarriedItem[];
  readonly leftOut: readonly string[];
};

export const joinCarries = (carries: readonly Carry[]): Carry => ({
  changes: carries.flatMap(({ changes }) => changes),
  leftOut: carries.flatMap(({ leftOut }) => leftOut),
});

/** PoE1: the player's own choices, which no item or gem can prove. */
export const OWN_CHOICES = ['bandit', 'pantheonMajorGod', 'pantheonMinorGod'] as const;
const RESISTANCE_PENALTY = 'resistancePenalty';
const QUEST_OPTION = /^quest[A-Z]/u;

const isOwnChoice = (name: string): boolean => OWN_CHOICES.some((choice) => choice === name);

type ConfigAsk = {
  readonly game: Game;
  readonly earlier: BuildFacts;
  /** With the flasks on that go over too: an option can have its source in one. */
  readonly now: BuildFacts;
  readonly options: readonly ConfigOption[];
  /** The options the import read out of the character itself. */
  readonly given: readonly string[];
};

const labelled = (name: string, options: readonly ConfigOption[]): string => {
  const label = plainText(options.find((option) => option.name === name)?.label ?? '');
  const said = label.replace(/:$/u, '');
  return said === '' || said === name ? name : `${said} [${name}]`;
};

const nowText = (name: string, { config }: BuildFacts): string => {
  const value = config.input.get(name);
  if (value !== undefined) {
    return valueText(valueOf(value));
  }
  const assumed = config.placeholder.get(name);
  return assumed === undefined
    ? 'not set'
    : `not set, Path of Building takes ${valueText(valueOf(assumed))}`;
};

// An option that is absent and one that is switched off are the same to PoB.
const sameValue = (a: PobValue | undefined, b: PobValue | undefined): boolean =>
  (a ?? false) === (b ?? false);

/** The names of the options that read another value there, in PoB's order where it has one. */
const differing = ({ earlier, now, options }: ConfigAsk): readonly string[] => {
  const names = new Set([
    ...options.map(({ name }) => name),
    ...earlier.config.input.keys(),
    ...now.config.input.keys(),
  ]);
  return [...names].filter(
    (name) => !sameValue(earlier.config.input.get(name), now.config.input.get(name)),
  );
};

/** What becomes of an option that reads otherwise. */
type Fate = { readonly name: string } & (
  | { readonly kind: 'candidate'; readonly value: PobValue }
  | { readonly kind: 'left'; readonly reason: string }
  /** A reward of a quest, which PoB 2 held in its config until a88756563 and holds on the tree now. */
  | { readonly kind: 'quest' }
  /** Nobody chose it in the earlier build, and the import read it. */
  | { readonly kind: 'nothing' }
);

const fateOf = (name: string, { earlier, now, options, given }: ConfigAsk): Fate => {
  const value = earlier.config.input.get(name);
  const isSet = value !== undefined && !earlier.config.defaults.includes(name);
  const stays = `it stays ${nowText(name, now)}`;
  if (name === RESISTANCE_PENALTY || given.includes(name)) {
    if (!isSet) {
      return { name, kind: 'nothing' };
    }
    const reason = `it is a fact of the character and no choice, so ${stays}`;
    return { name, kind: 'left', reason };
  }
  if (QUEST_OPTION.test(name) && !options.some((option) => option.name === name)) {
    return { name, kind: 'quest' };
  }
  if (!isSet) {
    return { name, kind: 'left', reason: `nobody set it in the earlier build, so ${stays}` };
  }
  const checked = checkChange(options, name, value);
  return checked.ok
    ? { name, kind: 'candidate', value }
    : { name, kind: 'left', reason: checked.error.message };
};

const MARKS = {
  'no-source': null,
  source: null,
  'under-credited': null,
  'not-checked': 'source not checked',
  play: 'a forecast, only play decides it',
  'switched-off': 'what gives it is switched off or in the other weapon set',
} as const satisfies Readonly<Record<Assumption['state'], string | null>>;

const noSource = ({ forbiddenBy }: Assumption): string =>
  forbiddenBy === null
    ? 'no source was found on the character'
    : `${plainText(forbiddenBy.name)} takes it away on the character`;

type Candidate = Extract<Fate, { readonly kind: 'candidate' }>;

/** Each assumption of the newer build as it would stand with every candidate in. */
const assumptionsWith = (
  { game, now, options }: ConfigAsk,
  candidates: readonly Candidate[],
): ReadonlyMap<string, Assumption> => {
  const input = new Map([
    ...now.config.input,
    ...candidates.map(({ name, value }) => [name, value] as const),
  ]);
  const held = { ...now, config: { ...now.config, input } };
  return new Map(
    assumptionsOf(game, held, options).flatMap((one) =>
      one.subject.kind === 'config' ? [[one.subject.option, one] as const] : [],
    ),
  );
};

const questsText = (count: number): readonly string[] =>
  count === 0
    ? []
    : [
        `Quest rewards: ${String(count)} stand in the earlier config. They are passives of the tree now and facts of the character, so they stay as the newer build has them`,
      ];

/** The options alone. */
export const carryOptions = (ask: ConfigAsk): Carry => {
  const { now, options } = ask;
  const fates = differing(ask).map((name) => fateOf(name, ask));
  const candidates = fates.flatMap((fate) => (fate.kind === 'candidate' ? [fate] : []));
  const assumptions = assumptionsWith(ask, candidates);
  const carried = candidates.map(({ name, value }): Carry => {
    const found = isOwnChoice(name) ? undefined : assumptions.get(name);
    if (found?.state === 'no-source') {
      return { changes: [], leftOut: [`${labelled(name, options)}: ${noSource(found)}`] };
    }
    const item: CarriedItem = {
      change: { kind: 'config', option: name, value },
      name: labelled(name, options),
      now: nowText(name, now),
      then: valueText(valueOf(value)),
      mark: found === undefined ? null : MARKS[found.state],
    };
    return { changes: [item], leftOut: [] };
  });
  const left = fates.flatMap((fate) =>
    fate.kind === 'left' ? [`${labelled(fate.name, options)}: ${fate.reason}`] : [],
  );
  const quests = questsText(fates.filter(({ kind }) => kind === 'quest').length);
  return joinCarries([...carried, { changes: [], leftOut: [...left, ...quests] }]);
};

const blockText = ({ text, enabled }: CustomMods): string =>
  `${enabled ? 'on' : 'off'}, "${text.split('\n').map(plainText).join(' / ')}"`;

const carryBlock = (
  title: string,
  before: readonly CustomMods[],
  after: readonly CustomMods[],
): Carry => {
  const name = `Custom modifiers "${plainText(title)}"`;
  const [block, twin] = before.filter((one) => one.title === title);
  const [held, heldTwin] = after.filter((one) => one.title === title);
  if (block === undefined) {
    const reason = 'the earlier build has no block of that title, so it stays';
    return { changes: [], leftOut: [`${name}: ${reason}`] };
  }
  if (twin !== undefined || heldTwin !== undefined) {
    const reason = 'several blocks have that title, so a change cannot name one';
    return { changes: [], leftOut: [`${name}: ${reason}`] };
  }
  if (held?.text === block.text && held.enabled === block.enabled) {
    return { changes: [], leftOut: [] };
  }
  const item: CarriedItem = {
    change: { kind: 'custom-mods', title, text: block.text, on: block.enabled },
    name,
    now: held === undefined ? 'not there' : blockText(held),
    then: blockText(block),
    mark: 'source not checked',
  };
  return { changes: [item], leftOut: [] };
};

export const carryConfig = (ask: ConfigAsk): Carry => {
  const [before, after] = [ask.earlier.config.customMods, ask.now.config.customMods];
  const titles = [...new Set([...before, ...after].map(({ title }) => title))];
  return joinCarries([
    carryOptions(ask),
    ...titles.map((title) => carryBlock(title, before, after)),
  ]);
};

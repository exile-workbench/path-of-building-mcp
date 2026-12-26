// The kinds of a change that are resolved and proven here (registered handlers, S40 R21, R21a): one row a kind, how it becomes the engine's change, and how the result proves it. The kinds of S41 are made whole and proven by the engine, so `change.ts` has them of there.
import type { Result } from '@exile-workbench/contracts';
import type { Refusal } from '../answers/answer.ts';
import { plainText, valueOf, valueText } from '../answers/value.ts';
import type { AskedChange } from '../changes/change.ts';
import { checkChange } from '../config/options.ts';
import type { BuildFacts, Change, ConfigOption, FlaskSlot, PobValue } from '../engine/protocol.ts';
import { refuse } from './command.ts';
import { resolveSkill } from './skills.ts';
import { resolveSets, resolveStage, standsOn } from './stages.ts';
import type { SetIds, SetPicks } from './stages.ts';

/** What a change is resolved against: the build after the changes before it. */
export type ChangeState = {
  readonly facts: BuildFacts;
  readonly options: readonly ConfigOption[];
  /** True once a change before this one may have moved what an id of `show` points to. */
  readonly idsMoved: boolean;
};

/** A change that fits the build. */
export type ResolvedChange = {
  /** What the engine is asked, null when the build stands so already. */
  readonly change: Change | null;
  /** What it does, short, for the new build's label. */
  readonly label: string;
  /** What stood there before, null when that says nothing. */
  readonly was: string | null;
  /** Null when the measured build holds the change, else what it holds instead (T5.2). */
  readonly missing: (facts: BuildFacts) => string | null;
};

type Kind = 'config' | 'main-skill' | 'flask' | 'stage' | 'sets';
/** A change whose words alone and the facts make the engine's. */
export type OwnChange = Extract<AskedChange, { readonly kind: Kind }>;
type AskedBy = { readonly [K in Kind]: Extract<OwnChange, { readonly kind: K }> };

type Resolve<Asked> = (asked: Asked, state: ChangeState) => Result<ResolvedChange, Refusal>;

const resolved = (
  value: ResolvedChange,
): { readonly ok: true; readonly value: ResolvedChange } => ({ ok: true, value });

const shown = (value: PobValue | undefined): string =>
  value === undefined ? 'not set' : valueText(valueOf(value));

const resolveConfig: Resolve<AskedBy['config']> = ({ option, value }, { facts, options }) => {
  const checked = checkChange(options, option, value);
  if (!checked.ok) {
    return checked;
  }
  const now = facts.config.input.get(option);
  const isSo = now === value || (now === undefined && value === false);
  return resolved({
    change: isSo ? null : checked.value,
    label: `${option} = ${shown(value)}`,
    was: shown(now),
    missing: ({ config }) => {
      const held = config.input.get(option);
      return held === value || (held === undefined && value === false)
        ? null
        : `the config option ${option} reads ${shown(held)}`;
    },
  });
};

const resolveMainSkill: Resolve<AskedBy['main-skill']> = (
  { skill: asked },
  { facts, idsMoved },
) => {
  if (idsMoved && asked.startsWith('#')) {
    return refuse(
      'unknown-skill',
      `The skill id ${asked} is of the build before the changes that stand before it in the list, nothing was changed.`,
      'name the skill by its name, or make the earlier changes in a call of their own and take the ids of the new build',
    );
  }
  const found = resolveSkill(facts, asked);
  if (!found.ok) {
    return found;
  }
  const { group, skill, name } = found.value;
  const { mainSkill } = facts;
  const isSo =
    mainSkill?.group === group.position &&
    group.mainActiveSkill === skill &&
    mainSkill.name === name;
  return resolved({
    change: isSo ? null : { kind: 'main-skill', group: group.position, skill },
    label: `main skill ${name}`,
    was: mainSkill?.name ?? 'none',
    missing: (after) =>
      after.mainSkill?.name === name
        ? null
        : `the main skill reads ${after.mainSkill?.name ?? 'none'}, not ${name}`,
  });
};

const flaskText = ({ slot, name }: FlaskSlot): string => `${slot} (${plainText(name)})`;

const resolveFlask: Resolve<AskedBy['flask']> = ({ slot, on }, { facts }) => {
  const { flasks } = facts;
  const flask = flasks.find((each) => each.slot.toLowerCase() === slot.trim().toLowerCase());
  if (flask === undefined) {
    return refuse(
      'bad-arguments',
      `No flask, charm or tincture stands in a slot "${slot}" of this build, nothing was changed.`,
      flasks.length === 0
        ? 'the active item set holds none'
        : `the slots that hold one: ${flasks.map(flaskText).join(', ')}`,
    );
  }
  const word = on ? 'on' : 'off';
  return resolved({
    change: flask.on === on ? null : { kind: 'flask', slot: flask.slot, on: word },
    label: `${flaskText(flask)} ${word}`,
    was: flask.on ? 'on' : 'off',
    missing: (after) =>
      after.flasks.find((each) => each.slot === flask.slot)?.on === on
        ? null
        : `${flask.slot} is not ${word}`,
  });
};

const standing = (ids: SetIds): ResolvedChange['missing'] => {
  const missing = ({ sets }: BuildFacts): string | null =>
    standsOn(sets, ids) ? null : 'the active tree, items, skills and config are not the asked ones';
  return missing;
};

const resolveStageChange: Resolve<AskedBy['stage']> = ({ title }, { facts }) => {
  const stage = resolveStage(facts.sets, title);
  if (!stage.ok) {
    return stage;
  }
  const { ids } = stage.value;
  return resolved({
    change: standsOn(facts.sets, ids) ? null : { kind: 'stage', ...ids },
    label: `stage "${stage.value.title}"`,
    was: null,
    missing: standing(ids),
  });
};

// Only what was named goes to PoB: it estimates the level anew when the tree is among it, and leaves it else.
const pickedSets = (picks: SetPicks, ids: SetIds): Change => ({
  kind: 'sets',
  ...(picks.tree === undefined ? {} : { tree: ids.tree }),
  ...(picks.items === undefined ? {} : { items: ids.items }),
  ...(picks.skills === undefined ? {} : { skills: ids.skills }),
  ...(picks.config === undefined ? {} : { config: ids.config }),
});

const resolveSetsChange: Resolve<AskedBy['sets']> = (
  { tree, items, skills, config },
  { facts },
) => {
  const picks = { tree, items, skills, config };
  const named = Object.entries(picks).flatMap(([list, title]) =>
    title === undefined ? [] : [`${list} "${title}"`],
  );
  const ids = resolveSets(facts.sets, picks);
  if (!ids.ok) {
    return ids;
  }
  return resolved({
    change: standsOn(facts.sets, ids.value) ? null : pickedSets(picks, ids.value),
    label: `sets ${named.join(', ')}`,
    was: null,
    missing: standing(ids.value),
  });
};

type KindRow<Asked> = {
  readonly resolve: Resolve<Asked>;
  /** What the change is about: a list names each thing once. */
  readonly about: (asked: Asked) => string;
  /** True = it switches sets, so what comes after it is resolved against the build after it. */
  readonly switchesSets: boolean;
};

type KindTable = { readonly [K in Kind]: KindRow<AskedBy[K]> };

const KINDS = {
  config: {
    resolve: resolveConfig,
    about: ({ option }) => `the config option ${option}`,
    switchesSets: false,
  },
  'main-skill': {
    resolve: resolveMainSkill,
    about: () => 'the main skill',
    switchesSets: false,
  },
  flask: {
    resolve: resolveFlask,
    about: ({ slot }) => `the slot ${slot.trim().toLowerCase()}`,
    switchesSets: false,
  },
  stage: {
    resolve: resolveStageChange,
    about: () => 'the stage',
    switchesSets: true,
  },
  sets: {
    resolve: resolveSetsChange,
    about: () => 'the single sets',
    switchesSets: true,
  },
} as const satisfies KindTable;

// The same rows by the kind alone.
const HANDLERS: KindTable = KINDS;

const isOwn = (asked: AskedChange): asked is OwnChange => asked.kind in HANDLERS;

/** Null when the engine makes it whole. */
export const ownOf = (asked: AskedChange): OwnChange | null => (isOwn(asked) ? asked : null);

export const switchesSets = (asked: AskedChange): boolean =>
  isOwn(asked) && HANDLERS[asked.kind].switchesSets;

const resolveAs = <K extends Kind>(
  kind: K,
  asked: AskedBy[K],
  state: ChangeState,
): Result<ResolvedChange, Refusal> => HANDLERS[kind].resolve(asked, state);

const aboutAs = <K extends Kind>(kind: K, asked: AskedBy[K]): string => HANDLERS[kind].about(asked);

export const resolveChange = (
  asked: OwnChange,
  state: ChangeState,
): Result<ResolvedChange, Refusal> => resolveAs(asked.kind, asked, state);

/** What two changes of one list are both about, null when each thing is named once. */
export const namedTwice = (changes: readonly AskedChange[]): string | null => {
  const about = changes.flatMap((asked) => {
    if (isOwn(asked)) {
      return [aboutAs(asked.kind, asked)];
    }
    // Two passives or two gems are two things, but a slot holds one item.
    return asked.kind === 'item' || asked.kind === 'empty'
      ? [`the item in the slot ${asked.slot.trim().toLowerCase()}`]
      : [];
  });
  return about.find((each, at) => about.indexOf(each) !== at) ?? null;
};

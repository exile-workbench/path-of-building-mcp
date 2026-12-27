// The standing or the earlier state carried over into a second build beside the newer one: nothing goes into the newer build itself, each row names the build it comes from, and what found no place is named.
import { ageText } from '../answers/age.ts';
import type { Result } from '@exile-workbench/contracts';
import type { Refusal } from '../answers/answer.ts';
import { headlineRows } from '../answers/headline.ts';
import { plainText } from '../answers/value.ts';
import { readBuild } from '../builds/read-build.ts';
import { isAllSkills } from '../changes/build-words.ts';
import type { AskedChange } from '../changes/change.ts';
import { configOptions, measure } from '../commands/ask-engine.ts';
import type { Call } from '../commands/command.ts';
import { stored, type Read } from '../commands/held-build.ts';
import type { BuildFacts } from '../engine/protocol.ts';
import { ChangeRefusalSchema } from '../engine/try-notes.ts';
import { OWN_CHOICES, type CarriedItem, type Carry } from './carry-config.ts';
import { maybeSetOfAll } from './carry-skills.ts';
import { carryPlan, CARRY_PARTS, type CarryPart } from './carry.ts';
import type { CarrySide } from './gem-texts.ts';
import type { LineStore } from './line-store.ts';
import type { StateStore } from './state-store.ts';

/** A changed build that is measured and read back, and not held yet. */
type MadeChange = {
  readonly facts: BuildFacts;
  /** What the engine chose or saw while it made them. */
  readonly told: readonly string[];
  readonly hold: () => Promise<Result<Read, Refusal>>;
};

/** Makes a list of changes on a held build, all or none, as `change` does. A list that is only tried leaves no build behind. */
export type MakeChange = (
  build: Read,
  changes: readonly AskedChange[],
  call: Call,
) => Promise<Result<MadeChange, Refusal>>;

/** The build the state comes from, with its own text: it may be held no more. */
export type EarlierBuild = {
  readonly id: string;
  readonly label: string;
  readonly xml: string;
  /** When it joined its line, was held, or was set as the standing state. */
  readonly atMs: number;
};

type CarriedOver = Carry & {
  /** Which skills went to the weapon set of all, and which cannot run there: nothing refuses those. */
  readonly told: readonly string[];
  /** The second build measures the Squire with the skill the earlier one had. */
  readonly hasHisSkill: boolean;
  readonly earlier: EarlierBuild;
  /** Null when nothing went over: no second build was made then. */
  readonly build: Read | null;
};

type CarryOver = {
  readonly earlier: EarlierBuild;
  readonly now: Read;
  readonly parts?: readonly CarryPart[] | undefined;
  /** The options the character's own JSON named, those at PoB's default too. */
  readonly given?: readonly string[];
};

export type CarryDeps = {
  readonly lines: Pick<LineStore, 'earlier' | 'join' | 'lineOf'>;
  readonly make: MakeChange;
  readonly nowMs: () => number;
};

type Fitting = Carry & { readonly made: MadeChange | null };

type Attempt = (items: readonly CarriedItem[]) => Promise<Result<MadeChange, Refusal>>;

/** Whether a refusal is about a change and not about the engine, the disk or the build. */
const isOfChange = ({ code }: Refusal): boolean =>
  ChangeRefusalSchema.safeParse({ code, message: '' }).success;

/**
 * The most of `items` PoB takes after `kept`. One it refuses, as a weapon set its skill cannot run in, is halved out of
 * the list and named, so it does not cost the others.
 */
const fitting = async (
  kept: readonly CarriedItem[],
  items: readonly CarriedItem[],
  attempt: Attempt,
): Promise<Result<Fitting, Refusal>> => {
  const all = [...kept, ...items];
  const made = await attempt(all);
  if (made.ok) {
    return { ok: true, value: { changes: all, leftOut: [], made: made.value } };
  }
  if (!isOfChange(made.error)) {
    return made;
  }
  const [one] = items;
  if (one === undefined || items.length === 1) {
    const { message, hint } = made.error;
    const why = hint === undefined ? message : `${message} ${hint}`;
    const leftOut =
      one === undefined ? [] : [`${one.name}: it did not go over as ${one.then}. ${why}`];
    return { ok: true, value: { changes: kept, leftOut, made: null } };
  }
  const half = Math.ceil(items.length / 2);
  const first = await fitting(kept, items.slice(0, half), attempt);
  if (!first.ok) {
    return first;
  }
  const rest = await fitting(first.value.changes, items.slice(half), attempt);
  return rest.ok
    ? {
        ok: true,
        value: {
          changes: rest.value.changes,
          leftOut: [...first.value.leftOut, ...rest.value.leftOut],
          made: rest.value.made ?? first.value.made,
        },
      }
    : rest;
};

/** A build that was removed is held again from the text its line kept, so its id works. */
const heldAgain = async (
  { id, label, xml }: EarlierBuild,
  call: Call,
): Promise<Result<true, Refusal>> =>
  stored(async (): Promise<true> => {
    const read =
      (await call.builds.get(id)) === null
        ? readBuild({ kind: 'xml', text: xml }, call.versions)
        : null;
    if (read?.ok === true) {
      await call.builds.put({ ...read.value, label, source: { kind: 'xml' }, fileStamp: null });
    }
    return true;
  });

// PoB numbers the skills of a group anew after some changes, so the name is read once more.
const mainSkillNote = (
  items: readonly CarriedItem[],
  { mainSkill }: BuildFacts,
): readonly string[] =>
  items
    .filter(({ change, then }) => change.kind === 'main-skill' && then !== mainSkill?.name)
    .map(
      ({ then }) =>
        `WARNING: the main skill reads ${mainSkill?.name ?? 'none'} after all changes, not ${then}: pick it with \`change\``,
    );

const toldOfSets = (items: readonly CarriedItem[], { told }: MadeChange): readonly string[] =>
  items.some(({ change }) => change.kind === 'weapon-sets' && isAllSkills(change.skill))
    ? told
    : [];

// What an import set beside PoB's defaults it read out of the character.
const readByImport = ({ build, measured: { facts } }: Read): readonly string[] =>
  build.source.kind === 'import'
    ? OWN_CHOICES.filter(
        (name) => facts.config.input.has(name) && !facts.config.defaults.includes(name),
      )
    : [];

/** The weapon set every skill of the earlier build stands on that can run there: PoB moves none of them there any more. */
const setOfAll = async (
  sides: { readonly earlier: CarrySide; readonly now: CarrySide },
  build: Pick<Read['build'], 'id' | 'game' | 'xml'>,
  call: Call,
): Promise<Result<1 | 2 | null, Refusal>> => {
  const set = build.game === 'poe2' ? maybeSetOfAll(sides) : null;
  if (set === null) {
    return { ok: true, value: null };
  }
  const change = { kind: 'weapon-sets', group: 'all', sets: [set] } as const;
  const moved = await measure(build, [change], call);
  if (!moved.ok) {
    return isOfChange(moved.error) ? { ok: true, value: null } : moved;
  }
  const setsOf = ({ skillGroups }: BuildFacts): string =>
    JSON.stringify(skillGroups.map(({ weaponSets }) => weaponSets));
  const stood = setsOf(moved.value.facts) === setsOf(sides.earlier.facts);
  return { ok: true, value: stood ? set : null };
};

/** The newer build with the parts of the earlier one, held beside it. */
export const carryOver = async (
  { earlier, now, parts = CARRY_PARTS, given = readByImport(now) }: CarryOver,
  make: MakeChange,
  call: Call,
): Promise<Result<CarriedOver, Refusal>> => {
  const { game } = now.build;
  const held = await heldAgain(earlier, call);
  if (!held.ok) {
    return held;
  }
  const source = { id: earlier.id, game, xml: earlier.xml };
  const before = await measure(source, [], call);
  if (!before.ok) {
    return before;
  }
  const options = await configOptions(now.build, call);
  if (!options.ok) {
    return options;
  }
  const sides = {
    earlier: { facts: before.value.facts, xml: earlier.xml },
    now: { facts: now.measured.facts, xml: now.build.xml },
  };
  const all = await setOfAll(sides, source, call);
  if (!all.ok) {
    return all;
  }
  const plan = carryPlan({
    ...{ ...sides, game, parts, given, options: options.value, setOfAll: all.value },
  });
  if (plan.changes.length === 0) {
    return { ok: true, value: { ...plan, told: [], hasHisSkill: false, earlier, build: null } };
  }
  const fits = await fitting([], plan.changes, async (items) =>
    make(
      now,
      items.map(({ change }) => change),
      call,
    ),
  );
  if (!fits.ok) {
    return fits;
  }
  const { changes, made } = fits.value;
  const leftOut = [...plan.leftOut, ...fits.value.leftOut];
  if (made === null) {
    const none = { changes: [], told: [], hasHisSkill: false, build: null } as const;
    return { ok: true, value: { ...none, leftOut, earlier } };
  }
  const build = await made.hold();
  const notes = mainSkillNote(changes, made.facts);
  const told = toldOfSets(changes, made);
  const his = before.value.facts.squire?.skill ?? null;
  const hasHisSkill = his !== null && his === made.facts.squire?.skill;
  const over = { changes, told, hasHisSkill, leftOut: [...notes, ...leftOut], earlier };
  return build.ok ? { ok: true, value: { ...over, build: build.value } } : build;
};

export const earlierText = ({ id, label, atMs }: EarlierBuild, nowMs: number): string =>
  `${id} "${plainText(label)}", ${ageText(nowMs - atMs)} old`;

/** `atMs` is of the moment it was set. */
export const standingText = ({ id, label, atMs }: EarlierBuild, nowMs: number): string =>
  `${id} "${plainText(label)}", set ${ageText(nowMs - atMs)} ago`;

/** What went over, each row with the build it comes from, and what did not. */
export const carryRows = ({
  earlier: { id },
  changes,
  told,
  leftOut,
}: CarriedOver): readonly string[] => [
  ...changes.map(({ name, now, then, mark }) =>
    [`- ${name}: now ${now}, then ${then}`, ...(mark === null ? [] : [mark]), `from ${id}`].join(
      ', ',
    ),
  ),
  ...told.map((words) => `- measured with: ${words}`),
  leftOut.length === 0
    ? `Nothing of the parts asked of ${id} stayed behind`
    : `Not carried over from ${id}:`,
  ...leftOut.map((sentence) => `- ${sentence}`),
];

/** The same as data. */
export const carryData = ({
  earlier,
  changes,
  told,
  leftOut,
  build,
}: CarriedOver): Readonly<Record<string, unknown>> => ({
  from_build: { build_id: earlier.id, label: earlier.label, at_ms: earlier.atMs },
  carried: changes.map(({ change, name, now, then, mark }) => ({
    ...{ name, now, then, mark, change, from_build_id: earlier.id },
  })),
  told,
  not_carried: leftOut,
  build_id: build?.build.id ?? null,
});

/** The numbers of the two, the newer build first. */
export const bothHeadlines = (now: Read, carried: Read): readonly string[] =>
  [
    { read: now, what: 'as it is' },
    { read: carried, what: 'with the earlier state' },
  ].flatMap(({ read: { build, basis, headline }, what }) => [
    '',
    `The numbers of ${build.id}, ${what}`,
    ...headlineRows({ basis, numbers: headline }),
  ]);

/** The numbers of a build that has the standing state. Those of the import itself would mislead beside them. */
const standingHeadline = (now: Read, { build, basis, headline }: Read): readonly string[] => [
  '',
  `The numbers of ${build.id}, with the standing state. \`stats\` with \`build_id\` ${now.build.id} gives those of the character as it came`,
  ...headlineRows({ basis, numbers: headline }),
];

type ProposalAsk = Omit<CarryOver, 'earlier'> & { readonly line: string };

type Proposal = {
  /** The second build, null when none was made. */
  readonly build: Read | null;
  /** The state is the standing one of the character, so a second build is the one to use. */
  readonly isStanding: boolean;
  /** The second build measures the Squire with the skill of the state. */
  readonly hasHisSkill: boolean;
  readonly rows: readonly string[];
  /** The headlines, after the rows. */
  readonly numbers: readonly string[];
  /** Null when there was no state to carry. */
  readonly data: Readonly<Record<string, unknown>> | null;
};

const toSet = ({ game }: Read['build']): string =>
  `Set with \`change\` what an import lacks: the main skill, the flasks${game === 'poe2' ? ' and charms, the weapon set of each skill' : ''}, the enemy and the conditions of the config${game === 'poe1' ? '. Bandit, major and minor pantheon are not known unless the JSON named them' : ''}. Then name that build with \`state\`: each later \`load\` of this character gives it to a second build`;

type ProposeDeps = CarryDeps & { readonly states: Pick<StateStore, 'get'> };

/** The state a load takes: the standing one, whatever joined the line since, else the earlier one. */
const stateFor = async (line: string, { lines, states }: ProposeDeps) => {
  const standing = await states.get(line);
  return standing.kind === 'none'
    ? { isStanding: false, state: await lines.earlier(line) }
    : { isStanding: true, state: standing };
};

const proposedRow = (now: Read, { build }: Read, from: string): string =>
  `Two builds: ${now.build.id} is the character as it came, ${build.id} is a proposal, the same with the earlier state of ${from}. Nothing was put into ${now.build.id}; give the id of the one you take to the next command`;

const standingRow = (now: Read, { build }: Read, from: string): string =>
  `Use ${build.id} and not ${now.build.id}: it is the same character with its standing state, that of ${from}. Give ${build.id} as \`build_id\` to the other commands. \`state\` shows or clears the state`;

/**
 * What a load of a character says of the standing or the earlier state of its line. The newer build has joined the line already, and
 * a refusal here takes nothing from it: the caller prints the sentence beside the bare import.
 */
export const propose = async (
  { line, ...ask }: ProposalAsk,
  deps: ProposeDeps,
  call: Call,
): Promise<Result<Proposal, Refusal>> => {
  const { lines, make, nowMs } = deps;
  const { build } = ask.now;
  const found = await stored(async () => stateFor(line, deps));
  if (!found.ok) {
    return found;
  }
  const { isStanding, state: earlier } = found.value;
  const none = { build: null, isStanding, hasHisSkill: false, numbers: [] } as const;
  if (earlier.kind !== 'held') {
    const first =
      earlier.kind === 'none'
        ? `No earlier state: no file, change or carry stands in the line of ${build.id}, so nothing is proposed`
        : `WARNING: whether there is an earlier state is not known, the file ${earlier.file} of the line gives none: ${earlier.reason}. Nothing is proposed`;
    return { ok: true, value: { ...none, rows: [first, toSet(build)], data: null } };
  }
  const done = await carryOver({ ...ask, earlier: earlier.value }, make, call);
  if (!done.ok) {
    return done;
  }
  const { value } = done;
  const from = (isStanding ? standingText : earlierText)(value.earlier, nowMs());
  const data = { ...carryData(value), standing: isStanding };
  if (value.build === null) {
    const first = `${isStanding ? 'Standing' : 'Earlier'} state: ${from}. Nothing of it goes over to ${build.id}, no second build was made`;
    return { ok: true, value: { ...none, rows: [first, ...carryRows(value)], data } };
  }
  const second = value.build;
  const joined = await stored(async () =>
    lines.join({ ...second.build, file: null }, 'proposal', build.id),
  );
  if (!joined.ok) {
    return joined;
  }
  if (!joined.value.ok) {
    return joined.value;
  }
  const first = (isStanding ? standingRow : proposedRow)(ask.now, second, from);
  const numbers = (isStanding ? standingHeadline : bothHeadlines)(ask.now, second);
  const rows = [first, ...carryRows(value)];
  const { hasHisSkill } = value;
  return { ok: true, value: { build: second, isStanding, hasHisSkill, rows, numbers, data } };
};

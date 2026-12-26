// The earlier state carried over into a second build beside the newer one (S43 R12 to R14, D-S43-2): nothing goes into the newer build itself, each row names the build it comes from, and what found no place is named.
import { ageText } from '../answers/age.ts';
import type { Result } from '@exile-workbench/contracts';
import type { Refusal } from '../answers/answer.ts';
import { headlineRows } from '../answers/headline.ts';
import { plainText } from '../answers/value.ts';
import { readBuild } from '../builds/read-build.ts';
import type { AskedChange } from '../changes/change.ts';
import { configOptions, measure } from '../commands/ask-engine.ts';
import type { Call } from '../commands/command.ts';
import { stored, type Read } from '../commands/held-build.ts';
import type { BuildFacts } from '../engine/protocol.ts';
import { ChangeRefusalSchema } from '../engine/try-notes.ts';
import { OWN_CHOICES, type CarriedItem, type Carry } from './carry-config.ts';
import { carryPlan, CARRY_PARTS, type CarryPart } from './carry.ts';
import type { LineStore } from './line-store.ts';

/** A changed build that is measured and read back, and not held yet. */
type MadeChange = {
  readonly facts: BuildFacts;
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
  /** When it joined its line or was held. */
  readonly atMs: number;
};

type CarriedOver = Carry & {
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

/** A build that was removed is held again from the text its line kept, so its id works (R11). */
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

// What an import set beside PoB's defaults it read out of the character.
const readByImport = ({ build, measured: { facts } }: Read): readonly string[] =>
  build.source.kind === 'import'
    ? OWN_CHOICES.filter(
        (name) => facts.config.input.has(name) && !facts.config.defaults.includes(name),
      )
    : [];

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
  const before = await measure({ id: earlier.id, game, xml: earlier.xml }, [], call);
  if (!before.ok) {
    return before;
  }
  const options = await configOptions(now.build, call);
  if (!options.ok) {
    return options;
  }
  const plan = carryPlan({
    ...{ game, parts, given, options: options.value },
    earlier: { facts: before.value.facts, xml: earlier.xml },
    now: { facts: now.measured.facts, xml: now.build.xml },
  });
  if (plan.changes.length === 0) {
    return { ok: true, value: { ...plan, earlier, build: null } };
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
    return { ok: true, value: { changes: [], leftOut, earlier, build: null } };
  }
  const build = await made.hold();
  const notes = mainSkillNote(changes, made.facts);
  return build.ok
    ? { ok: true, value: { changes, leftOut: [...notes, ...leftOut], earlier, build: build.value } }
    : build;
};

export const earlierText = ({ id, label, atMs }: EarlierBuild, nowMs: number): string =>
  `${id} "${plainText(label)}", ${ageText(nowMs - atMs)} old`;

/** What went over, each row with the build it comes from, and what did not. */
export const carryRows = ({
  earlier: { id },
  changes,
  leftOut,
}: CarriedOver): readonly string[] => [
  ...changes.map(({ name, now, then, mark }) =>
    [`- ${name}: now ${now}, then ${then}`, ...(mark === null ? [] : [mark]), `from ${id}`].join(
      ', ',
    ),
  ),
  leftOut.length === 0
    ? `Nothing of the parts asked of ${id} stayed behind`
    : `Not carried over from ${id}:`,
  ...leftOut.map((sentence) => `- ${sentence}`),
];

/** The same as data. */
export const carryData = ({
  earlier,
  changes,
  leftOut,
  build,
}: CarriedOver): Readonly<Record<string, unknown>> => ({
  from_build: { build_id: earlier.id, label: earlier.label, at_ms: earlier.atMs },
  carried: changes.map(({ change, name, now, then, mark }) => ({
    ...{ name, now, then, mark, change, from_build_id: earlier.id },
  })),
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

type ProposalAsk = Omit<CarryOver, 'earlier'> & { readonly line: string };

type Proposal = {
  /** The second build, null when none was made. */
  readonly build: Read | null;
  readonly rows: readonly string[];
  /** Null when there was no state to carry. */
  readonly data: Readonly<Record<string, unknown>> | null;
};

const toSet = ({ game }: Read['build']): string =>
  `Set with \`change\` what an import lacks: the main skill, the flasks${game === 'poe2' ? ' and charms, the weapon set of each skill' : ''}, the enemy and the conditions of the config${game === 'poe1' ? '. Bandit, major and minor pantheon are not known unless the JSON named them' : ''}`;

/**
 * R14: what a load of a character says of the earlier state of its line. The newer build has joined the line already, and
 * a refusal here takes nothing from it: the caller prints the sentence beside the bare import.
 */
export const propose = async (
  { line, ...ask }: ProposalAsk,
  { lines, make, nowMs }: CarryDeps,
  call: Call,
): Promise<Result<Proposal, Refusal>> => {
  const { build } = ask.now;
  const found = await stored(async () => lines.earlier(line));
  if (!found.ok) {
    return found;
  }
  const earlier = found.value;
  if (earlier.kind !== 'held') {
    const first =
      earlier.kind === 'none'
        ? `No earlier state: no file, change or carry stands in the line of ${build.id}, so nothing is proposed`
        : `WARNING: whether there is an earlier state is not known, the file ${earlier.file} of the line gives none: ${earlier.reason}. Nothing is proposed`;
    return { ok: true, value: { build: null, rows: [first, toSet(build)], data: null } };
  }
  const done = await carryOver({ ...ask, earlier: earlier.value }, make, call);
  if (!done.ok) {
    return done;
  }
  const { value } = done;
  const from = earlierText(value.earlier, nowMs());
  if (value.build === null) {
    const first = `Earlier state: ${from}. Nothing of it goes over to ${build.id}, no second build was made`;
    return {
      ok: true,
      value: { build: null, rows: [first, ...carryRows(value)], data: carryData(value) },
    };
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
  const first = `Two builds: ${build.id} is the character as it came, ${second.build.id} is a proposal, the same with the earlier state of ${from}. Nothing was put into ${build.id}; give the id of the one you take to the next command`;
  const rows = [first, ...carryRows(value), ...bothHeadlines(ask.now, second)];
  return { ok: true, value: { build: second, rows, data: carryData(value) } };
};

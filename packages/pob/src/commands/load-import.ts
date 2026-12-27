// A character made into a held build by PoB's own import: the bare import first, then the proposal with the standing or the earlier state of its line. The numbers are those of the text that is held.
import type { Game, Result } from '@exile-workbench/contracts';
import type { Refusal } from '../answers/answer.ts';
import { headlineRows } from '../answers/headline.ts';
import { hisSkillRows } from '../answers/squire.ts';
import type { PobBuild } from '../builds/build.ts';
import { readBuild, readFileText } from '../builds/read-build.ts';
import { unmetNeeds, unmetRows } from '../compare/unmet-needs.ts';
import type { Imported } from '../engine/protocol.ts';
import type { HisSkill } from '../engine/squire-facts.ts';
import { fromCharacter } from '../import/character.ts';
import { GAME_NAMES } from '../import/door-words.ts';
import { gapsOf, importText, type Gap } from '../import/gaps.ts';
import { loadedCharacter } from '../import/loaded-character.ts';
import { pointsAtLeastOf } from '../import/points.ts';
import { prepareCharacter, type Prepared } from '../import/prepare.ts';
import { statesOf } from '../import/states.ts';
import type { CarryPart } from '../lines/carry.ts';
import { propose } from '../lines/proposal.ts';
import { importCharacter, measure } from './ask-engine.ts';
import { makeChange } from './change.ts';
import { answer } from './command.ts';
import type { Answered, Call } from './command.ts';
import { lineFor } from './guide.ts';
import { characterLabel, heldWith, readOf, stored } from './held-build.ts';
import type { Read } from './held-build.ts';
import { passivesRefusal } from './left-out.ts';

export type ImportForm = { readonly game: Game | undefined } & (
  | {
      readonly kind: 'character';
      readonly name: string;
      readonly fresh: boolean;
      /** What the proposal takes of that state. Absent = all of it. */
      readonly parts?: readonly CarryPart[];
    }
  | { readonly kind: 'json'; readonly text: string }
  | { readonly kind: 'file'; readonly path: string }
);

/** What a run of it tells before its end. */
type Told = {
  readonly step: (text: string) => void;
  /** The whole answer about the bare import, while the proposal is still made. */
  readonly ready: (answered: Answered) => void;
};

type Given = { readonly prepared: Prepared; readonly notes: readonly string[] };

/** GGG gives a name only of the user's account, a JSON can be of anybody. */
const sourceOf = ({
  kind,
}: ImportForm): Extract<PobBuild['source'], { readonly kind: 'import' }> =>
  kind === 'character' ? { kind: 'import' } : { kind: 'import', given: 'json' };

const givenOf = async (
  form: ImportForm,
  { doors, files, signal }: Call,
): Promise<Result<Given, Refusal>> => {
  if (form.kind === 'character') {
    // `load` has refused a name without a game.
    const { name: character, game = 'poe2', fresh } = form;
    const found = await fromCharacter({ character, game, fresh }, doors, signal);
    if (!found.ok) {
      return found;
    }
    const prepared = prepareCharacter(found.value.answer, game);
    return prepared.ok
      ? { ok: true, value: { prepared: prepared.value, notes: found.value.notes } }
      : prepared;
  }
  const read =
    form.kind === 'json'
      ? ({ ok: true, value: { text: form.text } } as const)
      : await readFileText(form.path, files);
  const prepared = read.ok ? prepareCharacter(read.value.text, form.game ?? null) : read;
  return prepared.ok ? { ok: true, value: { prepared: prepared.value, notes: [] } } : prepared;
};

/** The new build as PoB saved it, held and measured as it is held. */
const heldImport = async (
  { prepared, source }: Pick<Given, 'prepared'> & { readonly source: PobBuild['source'] },
  imported: Imported,
  call: Call,
): Promise<Result<Read, Refusal>> => {
  const read = readBuild({ kind: 'xml', text: imported.xml }, call.versions);
  if (!read.ok) {
    return read;
  }
  const refusal = passivesRefusal(read.value.id, imported.facts);
  if (refusal !== null) {
    const { code, message } = refusal.error;
    const hint = `this Path of Building does not know the passive tree ${GAME_NAMES[prepared.game]} has now: it has to wait for its update`;
    return { ok: false, error: { code, message, hint } };
  }
  const measured = await measure(read.value, [], call);
  if (!measured.ok) {
    return measured;
  }
  const { facts } = measured.value;
  const label = characterLabel(facts);
  const pointsAtLeast = pointsAtLeastOf(prepared.game, facts);
  const importedWith = call.versions[prepared.game].commit;
  const input = { ...read.value, label, source, fileStamp: null, pointsAtLeast, importedWith };
  const build = await heldWith(input, measured.value, call);
  if (!build.ok) {
    return build;
  }
  await call.history.joined(build.value, source);
  return readOf(build.value, measured.value, call);
};

type Bare = Given & {
  readonly read: Read;
  readonly gaps: readonly Gap[];
  readonly states: readonly string[];
  readonly hisSkill: HisSkill | undefined;
  /** A standing state is set for the character, so another build than this one is the one to use. */
  readonly isStateSet: boolean;
};

type Proposed = Awaited<ReturnType<typeof propose>>;
type Standing = { readonly build: Read; readonly hasHisSkill: boolean };

// Under a standing state that names no skill of his the one the load chose stands, with the damage it has in the bare build.
const hisRows = ({ hisSkill, read }: Bare, standing: Standing | null): readonly string[] => {
  const rows = hisSkillRows(hisSkill);
  if (standing === null) {
    return rows;
  }
  return standing.hasHisSkill
    ? []
    : rows.map((row) => `${row}. The numbers in this row are of ${read.build.id}`);
};

/** What an import says before its numbers. `standing` has the build the numbers are of, null when they are its own. */
const importRows = (bare: Bare, standing: Standing | null): readonly string[] => {
  const { read, gaps, states, prepared, notes } = bare;
  const { build, measured } = standing?.build ?? read;
  const { passives, ascendancyPassives } = read.measured.facts.identity;
  return [
    ...unmetRows(unmetNeeds(build.game, measured)),
    ...notes,
    ...importText({
      ...{ gaps, missing: prepared.missing },
      states: standing === null ? states : null,
    }),
    ...hisRows(bare, standing),
    `Passive points spent: ${String(passives)}, and ${String(ascendancyPassives)} of the ascendancy`,
  ];
};

const isWaiting = ({ isStateSet }: Bare, proposed: Proposed | null): boolean =>
  proposed === null && isStateSet;

const notMadeYet = ({ id }: Read['build']): string =>
  `Do not use it yet: the build with its standing state is not made yet, and that is the one to use. \`run\` with the \`run_id\` above answers that build once it is made, and where the run was ended the same \`load\` does. ${id} has nothing of the state, and so the numbers here`;

/** `proposed` is null while it is not known yet. */
const answerRows = (bare: Bare, proposed: Proposed | null): readonly string[] => {
  const { build, basis, headline } = bare.read;
  const loaded = `Loaded build ${build.id} "${build.label}", the character as it came.`;
  const proposal = proposed?.ok === true ? proposed.value : null;
  if (proposal?.isStanding === true && proposal.build !== null) {
    const { rows, numbers, hasHisSkill } = proposal;
    const standing = { build: proposal.build, hasHisSkill };
    const [use, ...carried] = rows;
    return [`${loaded} ${use ?? ''}`, ...carried, ...importRows(bare, standing), ...numbers];
  }
  const refused = proposed?.ok === false ? proposed.error.message : null;
  const use = isWaiting(bare, proposed)
    ? notMadeYet(build)
    : `Give ${build.id} as \`build_id\` to the other commands`;
  return [
    `${loaded} ${use}`,
    ...(refused === null
      ? []
      : [`WARNING: no build with the standing or the earlier state was made. ${refused}`]),
    ...importRows(bare, null),
    // A proposal prints both headlines, this one first.
    ...(proposal?.build ? [] : ['', ...headlineRows({ basis, numbers: headline })]),
    ...(proposal === null ? [] : ['', ...proposal.rows, ...proposal.numbers]),
  ];
};

/** `proposed` is null while it is not known yet. */
const importAnswer = (bare: Bare, proposed: Proposed | null): { ok: true; value: Answered } => {
  const { build, measured, basis, headline } = bare.read;
  const proposal = proposed?.ok === true ? proposed.value : null;
  const refusal = proposed?.ok === false ? proposed.error : null;
  const use = proposal?.isStanding === true ? (proposal.build?.build.id ?? null) : null;
  const waits = isWaiting(bare, proposed);
  return answer(
    answerRows(bare, proposed),
    waits
      ? '`run` with the `run_id` above'
      : `\`stats\` with \`build_id\` ${use ?? build.id}, its \`names\` take single numbers`,
    {
      ...{ build_id: build.id, use_build_id: use, parent_id: null, source_notes: bare.notes },
      is_standing_state_pending: waits,
      unmet_needs: unmetNeeds(build.game, measured),
      his_skill: bare.hisSkill ?? null,
      ...{ not_in_import: bare.states, missing: bare.prepared.missing, gaps: bare.gaps },
      proposal:
        proposal === null ? null : { build_id: proposal.build?.build.id ?? null, ...proposal.data },
      proposal_refused: refusal,
      ...{ basis, ...headline },
    },
  );
};

/** The proposal stands on the line the import just joined. One that cannot be read takes nothing from the import. */
const proposalFor = async (
  { now, line }: { readonly now: Read; readonly line: string },
  form: ImportForm,
  call: Call,
): Promise<Proposed> => {
  const parts = form.kind === 'character' ? form.parts : undefined;
  const { lines, states, clock } = call;
  const deps = { lines, states, make: makeChange, nowMs: clock.nowMs };
  return propose({ now, parts, line }, deps, call);
};

/** A file of it that cannot be read is told of by the proposal. */
const isStateSetFor = async (line: string, { states }: Call): Promise<boolean> => {
  const found = await stored(async () => states.get(line));
  return found.ok && found.value.kind === 'held';
};

// Only one of his own characters is told of, with the main skill of the proposal once that is held.
const tellLoaded = (form: ImportForm, prepared: Prepared, call: Call): ((read: Read) => void) => {
  if (form.kind !== 'character') {
    return () => undefined;
  }
  const loadedAtMs = call.clock.nowMs();
  const told = call.characterLoading(prepared.game);
  return ({ measured, build }) => {
    told(loadedCharacter(prepared, { facts: measured.facts, build }, loadedAtMs));
  };
};

/** The character held, and what came of its standing or earlier state: a refusal there leaves the bare import held. */
export const importOf = async (
  form: ImportForm,
  call: Call,
  { step, ready }: Told,
): Promise<Result<{ readonly bare: Bare; readonly proposed: Proposed }, Refusal>> => {
  const given = await givenOf(form, call);
  if (!given.ok) {
    return given;
  }
  if (form.kind === 'character') {
    step('GGG answered');
  }
  const { prepared } = given.value;
  const imported = await importCharacter(prepared, call);
  if (!imported.ok) {
    return imported;
  }
  const read = await heldImport({ prepared, source: sourceOf(form) }, imported.value, call);
  if (!read.ok) {
    return read;
  }
  const tell = tellLoaded(form, prepared, call);
  tell(read.value);
  const line = await lineFor(read.value.build, call);
  const bare: Bare = {
    ...{ ...given.value, read: read.value },
    gaps: gapsOf(prepared, imported.value),
    states: statesOf(prepared, imported.value),
    hisSkill: imported.value.hisSkill,
    isStateSet: line.ok && (await isStateSetFor(line.value, call)),
  };
  step(`the bare import is held as ${read.value.build.id}`);
  ready(importAnswer(bare, null).value);
  const proposed = line.ok
    ? await proposalFor({ now: read.value, line: line.value }, form, call)
    : line;
  call.signal.throwIfAborted();
  if (proposed.ok && proposed.value.build !== null) {
    tell(proposed.value.build);
  }
  step('the proposal');
  return { ok: true, value: { bare, proposed } };
};

export const loadImport = async (
  form: ImportForm,
  call: Call,
  told: Told,
): Promise<Result<Answered, Refusal>> => {
  const done = await importOf(form, call, told);
  return done.ok ? importAnswer(done.value.bare, done.value.proposed) : done;
};

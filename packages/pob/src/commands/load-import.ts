// A character made into a held build by PoB's own import (S43 R1, R6 to R9, R14): the bare import first, then the proposal with the earlier state of its line. The numbers are those of the text that is held.
import type { Game, Result } from '@exile-workbench/contracts';
import type { Refusal } from '../answers/answer.ts';
import { headlineRows } from '../answers/headline.ts';
import type { PobBuild } from '../builds/build.ts';
import { readBuild, readJsonFileText } from '../builds/read-build.ts';
import { unmetNeeds, unmetRows } from '../compare/unmet-needs.ts';
import type { Imported } from '../engine/protocol.ts';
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
import { characterLabel, heldWith, readOf, stored } from './held-build.ts';
import type { Read } from './held-build.ts';
import { passivesRefusal } from './left-out.ts';

export type ImportForm = { readonly game: Game | undefined } & (
  | {
      readonly kind: 'character';
      readonly name: string;
      readonly fresh: boolean;
      /** What the proposal takes of the earlier state. Absent = all of it. */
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
  const text =
    form.kind === 'json'
      ? ({ ok: true, value: form.text } as const)
      : await readJsonFileText(form.path, files);
  const prepared = text.ok ? prepareCharacter(text.value, form.game ?? null) : text;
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
};

const bareRows = ({ read, gaps, states, prepared, notes }: Bare): readonly string[] => {
  const { build, measured } = read;
  const { passives, ascendancyPassives } = measured.facts.identity;
  return [
    `Loaded build ${build.id} "${build.label}", the character as it came. Give ${build.id} as \`build_id\` to the other commands`,
    ...unmetRows(unmetNeeds(build.game, measured)),
    ...notes,
    ...importText({ gaps, states, missing: prepared.missing }),
    `Passive points spent: ${String(passives)}, and ${String(ascendancyPassives)} of the ascendancy`,
  ];
};

type Proposed = Awaited<ReturnType<typeof propose>>;

/** `proposed` is null while it is not known yet. */
const importAnswer = (bare: Bare, proposed: Proposed | null): { ok: true; value: Answered } => {
  const { build, measured, basis, headline } = bare.read;
  const own = ['', ...headlineRows({ basis, numbers: headline })];
  const proposal = proposed?.ok === true ? proposed.value : null;
  const refusal = proposed?.ok === false ? proposed.error : null;
  return answer(
    [
      ...bareRows(bare),
      // A proposal prints both headlines, this one first.
      ...(proposal?.build ? [] : own),
      ...(proposal === null ? [] : ['', ...proposal.rows]),
      ...(refusal === null
        ? []
        : ['', `WARNING: no build with the earlier state was made. ${refusal.message}`]),
    ],
    `\`stats\` with \`build_id\` ${build.id}, its \`names\` take single numbers`,
    {
      ...{ build_id: build.id, parent_id: null, source_notes: bare.notes },
      unmet_needs: unmetNeeds(build.game, measured),
      ...{ not_in_import: bare.states, missing: bare.prepared.missing, gaps: bare.gaps },
      proposal:
        proposal === null ? null : { build_id: proposal.build?.build.id ?? null, ...proposal.data },
      proposal_refused: refusal,
      ...{ basis, ...headline },
    },
  );
};

/** The proposal stands on the line the import just joined. One that cannot be read takes nothing from the import. */
const proposalFor = async (now: Read, form: ImportForm, call: Call): Promise<Proposed> => {
  const parts = form.kind === 'character' ? form.parts : undefined;
  const line = await stored(async () => call.history.lineFor(now.build));
  const joined = line.ok ? line.value : line;
  const { lines, clock } = call;
  return joined.ok
    ? propose(
        { now, parts, line: joined.value },
        { lines, make: makeChange, nowMs: clock.nowMs },
        call,
      )
    : joined;
};

// S48 R29: only one of his own characters is told of, with the main skill of the proposal once that is held.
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

/** The character held, and what came of its earlier state: a refusal there leaves the bare import held. */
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
  const bare: Bare = {
    ...{ ...given.value, read: read.value },
    gaps: gapsOf(prepared, imported.value),
    states: statesOf(prepared, imported.value),
  };
  step(`the bare import is held as ${read.value.build.id}`);
  ready(importAnswer(bare, null).value);
  const proposed = await proposalFor(read.value, form, call);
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

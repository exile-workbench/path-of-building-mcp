// The command `load`: reads a build, lets PoB measure it, holds it, and says what the load left out.
import { GameSchema, type Result } from '@exile-workbench/contracts';
import { z } from 'zod';
import type { Refusal } from '../answers/answer.ts';
import { headlineRows } from '../answers/headline.ts';
import { hisSkillRows } from '../answers/squire.ts';
import { plainText, valueOf } from '../answers/value.ts';
import { readBuild } from '../builds/read-build.ts';
import { unmetNeeds, unmetRows } from '../compare/unmet-needs.ts';
import type { BuildFacts, Change, Identity, Measured } from '../engine/protocol.ts';
import type { OlderRewards } from '../engine/quest-rewards.ts';
import type { HisSkill } from '../engine/squire-facts.ts';
import { measure, measureFile } from './ask-engine.ts';
import { answer, command } from './command.ts';
import type { Answered, Call, Command } from './command.ts';
import { characterLabel, fileNoteRows, heldSaved, heldWith, readOf, stored } from './held-build.ts';
import type { Read } from './held-build.ts';
import { waitArgument } from './held-run.ts';
import {
  answerHeldLoad,
  argumentsRefusal,
  contentOf,
  isHeldLoad,
  readInput,
} from './load-forms.ts';
import type { Input, LoadArgs, Loading, Told } from './load-forms.ts';
import {
  lacksSomething,
  leftOutOf,
  leftOutRows,
  mainSkillRefusal,
  passivesRefusal,
} from './left-out.ts';
import { loadImport } from './load-import.ts';
import { lostAfter } from './lost-since.ts';
import { savedDifferences, savedRows } from './saved-stats.ts';
import type { SavedDifference } from './saved-stats.ts';
import { resolveStage, stageRows, stagesOf, standsOn } from './stages.ts';

/** The build as its text has it, and what is needed to switch it to a stage. */
type Loaded = { readonly input: Input; readonly measured: Measured; readonly label: string };

/** The text the numbers are of: the engine puts the quest rewards of a file where its tree has a place for them. */
const asMeasured = (
  input: Input,
  { xml }: Measured,
  { versions }: Call,
): Result<Input, Refusal> => {
  if (xml === input.xml) {
    return { ok: true, value: input };
  }
  const read = readBuild({ kind: 'xml', text: xml }, versions);
  return read.ok ? { ok: true, value: { ...input, ...read.value } } : read;
};

const loadedOf = async (
  args: LoadArgs,
  call: Call,
  step: Told['step'],
): Promise<Result<Loaded, Refusal>> => {
  const came = await readInput(args, call);
  if (!came.ok) {
    return came;
  }
  step(args.link === undefined ? 'the build is read' : 'the site gave the build');
  const measured = await measureFile(came.value, call);
  if (!measured.ok) {
    return measured;
  }
  const input = asMeasured(came.value, measured.value, call);
  if (!input.ok) {
    return input;
  }
  const { facts } = measured.value;
  const { id } = input.value;
  const refusal = passivesRefusal(id, facts) ?? mainSkillRefusal(id, facts);
  const label = input.value.label ?? characterLabel(facts);
  return refusal ?? { ok: true, value: { input: input.value, measured: measured.value, label } };
};

/** Forms that can be the text of a held build come back. It knows neither the name nor the file of that build. */
const COMES_BACK: readonly string[] = ['code', 'xml', 'file'] as const;

const heldLoad = async (
  { input, measured, label }: Loaded,
  call: Call,
): Promise<Result<Read, Refusal>> => {
  const { id, game, xml, source, fileStamp } = input;
  const nameless = input.label === null && COMES_BACK.includes(source.kind);
  const before = await stored(async () => (nameless ? call.builds.get(id) : null));
  if (!before.ok) {
    return before;
  }
  const origin = before.value ?? { label, source, fileStamp };
  const build = await heldWith(
    { id, game, xml, label: origin.label, source: origin.source, fileStamp: origin.fileStamp },
    measured,
    call,
  );
  if (!build.ok) {
    return build;
  }
  await call.history.joined(build.value, origin.source);
  return readOf(build.value, measured, call);
};

// A stage is a change of the build as it was read: both are held, so the file stays the source of the first.
const heldStage = async (
  loaded: Loaded,
  change: Change,
  { title, call }: { readonly title: string; readonly call: Call },
): Promise<Result<Read, Refusal>> => {
  const { input } = loaded;
  const measured = await measure(input, [change], call);
  if (!measured.ok) {
    return measured;
  }
  const { facts } = measured.value;
  const refusal = passivesRefusal(input.id, facts) ?? mainSkillRefusal(input.id, facts);
  if (refusal !== null) {
    return refusal;
  }
  const read = readBuild({ kind: 'xml', text: measured.value.xml }, call.versions);
  if (!read.ok) {
    return read;
  }
  const parent = await heldLoad(loaded, call);
  if (!parent.ok) {
    return parent;
  }
  const source = { kind: 'change', parent: parent.value.build.id, changes: [change] } as const;
  const label = input.label ?? characterLabel(measured.value.facts);
  const lost = lostAfter(parent.value.build, facts, [change]);
  const held = { ...read.value, label: `${label}, stage ${title}`, source, fileStamp: null };
  const build = await heldSaved({ ...held, lost }, measured.value, call);
  if (!build.ok) {
    return build;
  }
  await call.history.joined(build.value, source);
  return readOf(build.value, measured.value, call);
};

type Done = {
  readonly notes: Input['notes'];
  readonly read: Read;
  readonly stage: string | null;
  readonly hisSkill: HisSkill | undefined;
  readonly parent: string | null;
  /** Of the build as its text has it, never of the stage. */
  readonly saved: {
    readonly differences: readonly SavedDifference[];
    readonly hasLosses: boolean;
    readonly olderRewards: OlderRewards | null;
  };
};

const load = async (
  args: LoadArgs,
  call: Call,
  step: Told['step'],
): Promise<Result<Done, Refusal>> => {
  const loaded = await loadedOf(args, call, step);
  if (!loaded.ok) {
    return loaded;
  }
  const { sets } = loaded.value.measured.facts;
  const stage = args.stage === undefined ? null : resolveStage(sets, args.stage);
  const { input, measured } = loaded.value;
  const { notes } = input;
  const { hisSkill } = measured;
  const saved = {
    differences: savedDifferences(input.xml, measured),
    hasLosses: lacksSomething(leftOutOf(measured.facts)),
    olderRewards: measured.olderRewards ?? null,
  };
  if (stage !== null && !stage.ok) {
    return stage;
  }
  if (stage === null || standsOn(sets, stage.value.ids)) {
    const read = await heldLoad(loaded.value, call);
    return read.ok
      ? {
          ok: true,
          value: {
            ...{ notes, read: read.value, saved, hisSkill },
            ...{ stage: stage?.value.title ?? null, parent: null },
          },
        }
      : read;
  }
  const { title, ids } = stage.value;
  const read = await heldStage(loaded.value, { kind: 'stage', ...ids }, { title, call });
  const parent = loaded.value.input.id;
  return read.ok
    ? { ok: true, value: { notes, read: read.value, stage: title, parent, saved, hisSkill } }
    : read;
};

const pointsRow = ({ passives, ascendancyPassives }: Identity): string =>
  `Passive points spent: ${String(passives)}, and ${String(ascendancyPassives)} of the ascendancy`;

const olderRewardsRows = (older: OlderRewards | null): readonly string[] => {
  if (older === null) {
    return [];
  }
  const { taken, noPassive, unread, isUnsure, dropped } = older;
  if (dropped.length > 0) {
    return [
      `Quest rewards: the file holds ${String(dropped.length)} more as modifiers, left out as its tree has not taken them: ${dropped.map(plainText).join(', ')}`,
    ];
  }
  if (isUnsure) {
    return [
      'Quest rewards: the file holds none and its character is under level 65, so none is counted: the numbers are too low where the character has some',
    ];
  }
  return [
    [
      `Quest rewards: the file holds none, ${String(taken)} are counted, those without a choice and the choices its config holds, as an older Path of Building did. A new file that took none looks the same, then these numbers are too high`,
      ...(noPassive.length === 0
        ? []
        : [`Not counted, the tree has no passive for it: ${noPassive.map(plainText).join('; ')}`]),
      ...(unread === 0
        ? []
        : [
            `Not counted then either: ${String(unread)} saved under a name no Path of Building reads`,
          ]),
    ].join('. '),
  ];
};

const mainSkillRow = ({ mainSkill, lost }: BuildFacts): string => {
  const others =
    '`show` with part `skills` lists the others, `change` with kind `main-skill` picks one';
  if (lost.mainSkill !== null) {
    const taken = mainSkill === null ? 'none' : mainSkill.name;
    return `Main skill: PoB took ${taken}, the file names ${plainText(lost.mainSkill.name)}. Every figure of damage and cost below is of ${taken}: ${others}`;
  }
  return mainSkill === null
    ? 'Main skill: none is set in this build, so no damage is measured'
    : `Main skill: ${mainSkill.name}, as the build was saved. After an import of a character PoB guesses it: ${others}`;
};

const loadText = ({ notes, read, stage, parent, saved, hisSkill }: Done): readonly string[] => {
  const { build, measured, basis, headline, file } = read;
  const { facts } = measured;
  return [
    `Loaded build ${build.id} "${build.label}". Give ${build.id} as \`build_id\` to the other commands`,
    ...unmetRows(unmetNeeds(build.game, measured)),
    ...notes,
    ...(parent === null || stage === null
      ? []
      : [
          `It stands on the stage "${stage}", at level ${String(facts.identity.level)} as PoB estimates it from the passives. The build as the text has it is held as ${parent}`,
        ]),
    ...fileNoteRows(file),
    mainSkillRow(facts),
    ...hisSkillRows(hisSkill),
    pointsRow(facts.identity),
    ...olderRewardsRows(saved.olderRewards),
    ...leftOutRows(facts),
    ...stageRows(facts.sets),
    ...savedRows(saved.differences, {
      ...{ parent, version: facts.identity.pobVersion, hasLosses: saved.hasLosses },
    }),
    '',
    ...headlineRows({ basis, numbers: headline }),
  ];
};

const loadAnswer = (done: Done): { readonly ok: true; readonly value: Answered } => {
  const { build, measured, basis, headline, file } = done.read;
  const { facts } = measured;
  return answer(
    loadText(done),
    `\`stats\` with \`build_id\` ${build.id}, its \`names\` take single numbers`,
    {
      build_id: build.id,
      parent_id: done.parent,
      unmet_needs: unmetNeeds(build.game, measured),
      source_notes: done.notes,
      file,
      left_out: leftOutOf(facts),
      saved_differences: done.saved.differences.map(({ saved, now, ...figure }) => ({
        ...{ ...figure, saved: valueOf(saved), now: valueOf(now) },
      })),
      passives: {
        spent: facts.identity.passives,
        ascendancy: facts.identity.ascendancyPassives,
      },
      his_skill: done.hisSkill ?? null,
      older_quest_rewards: done.saved.olderRewards,
      stages: stagesOf(facts.sets).map(({ title, ids }) => ({
        title,
        active: standsOn(facts.sets, ids),
      })),
      basis,
      ...headline,
    },
  );
};

const loaded: Loading = async (args, call, told) => {
  const form = await contentOf(args, call);
  if (!form.ok) {
    return form;
  }
  if (form.value !== null) {
    return loadImport(form.value, call, told);
  }
  const done = await load(args, call, told.step);
  return done.ok ? loadAnswer(done.value) : done;
};

const NOBODY_READS: Told = { step: () => undefined, ready: () => undefined } as const;

const answered = async (
  { waitS, ...args }: LoadArgs & { readonly waitS: number },
  call: Call,
): Promise<Result<Answered, Refusal>> => {
  const refusal = argumentsRefusal(args, call.hiddenArguments?.['load']);
  if (refusal !== null) {
    return refusal;
  }
  return isHeldLoad(args)
    ? answerHeldLoad({ ...args, waitS }, call, loaded)
    : loaded(args, call, NOBODY_READS);
};

export const loadCommand: Command = command({
  name: 'load',
  purpose:
    "Reads a Path of Exile 1 or 2 build and holds it: start here, every other command takes the id this one answers. It comes from a file, an export code, its XML, a link of a build site, a ladder player, or one of the user's characters: GGG gives no config and no main skill, so such a load also makes a second build with the standing state that `state` set, else proposes one with the earlier state. It returns what the build is, what the load left out, its stages, the warnings of Path of Building and the main numbers with what they stand on. It writes no build file, and the numbers count the config as it was saved: `check-config` tests that.",
  args: z.strictObject({
    file: z
      .string()
      .min(1)
      .max(1024)
      .meta({ format: 'path' })
      .optional()
      .describe(
        'The path of a build file on this PC: .xml as Path of Building saves it, .txt with an export code, .json with a character of GGG, or .html, a page of a build on mobalytics.gg as a browser saved it. Absolute, on a drive letter, at most 10 MB',
      ),
    code: z.string().min(1).optional().describe('An export code of Path of Building, not a link'),
    xml: z.string().min(1).optional().describe('The XML text of a build'),
    link: z
      .string()
      .min(1)
      .max(500)
      .optional()
      .describe(
        'The address of one build on a build site as the browser shows it, for example https://pobb.in/abc. A site that is not known is answered with those that are. mobalytics.gg lets no program in: its page is saved in a browser and goes as `file`',
      ),
    character: z
      .string()
      .trim()
      .min(1)
      .max(100)
      .optional()
      .describe(
        "The name of one of the user's own characters, with `game`: the daemon asks GGG. `characters` lists them",
      ),
    character_json: z
      .string()
      .min(1)
      .optional()
      .describe(
        "The JSON of a whole character as GGG's API gives it, as text. One in a file goes as `file`, with `game` when it names no realm",
      ),
    fresh: z
      .literal(true)
      .optional()
      .describe(
        'With `character`: asks GGG now. Without it an answer of the last five minutes serves again and costs no request',
      ),
    ladder: z
      .string()
      .min(1)
      .max(260)
      .optional()
      .describe(
        'A ladder player as one text `<account>/<name>`, for example `Account-1234/Character`, with `game`: his newest build in the store of met players, where a plugin keeps one, or in the ladder archive, which ended with the old harvest',
      ),
    game: GameSchema.optional().describe(
      'The game of `character` and `ladder`, and of a JSON that names no realm. It is never guessed',
    ),
    stage: z
      .string()
      .min(1)
      .max(200)
      .optional()
      .describe(
        'The title of a stage to switch tree, items, skills and config to. Absent = the sets the build was saved on',
      ),
    wait_s: waitArgument(),
  }),
  run: async ({ wait_s: waitS, character_json: characterJson, ...args }, call) =>
    answered({ ...args, characterJson, waitS }, call),
});

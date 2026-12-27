// The command `guide`: sets, shows or clears the guide of a build's line. The line keeps the guide's own text, so it stays through new imports and after the held build was removed.
import type { Result } from '@exile-workbench/contracts';
import { z } from 'zod';
import type { Refusal } from '../answers/answer.ts';
import { plainText } from '../answers/value.ts';
import type { PobBuild } from '../builds/build.ts';
import { readBuild } from '../builds/read-build.ts';
import type { OfLine } from '../lines/line-store.ts';
import { measure } from './ask-engine.ts';
import { answer, buildIdArgument, command, refuse } from './command.ts';
import type { Answered, Call, Command } from './command.ts';
import { foundBuild, readHeld, stored } from './held-build.ts';
import { resolveStage, stagesOf, standsOn } from './stages.ts';

type GuideArgs = {
  readonly id: string;
  readonly guideId: string | undefined;
  readonly stage: string | undefined;
  readonly clear: boolean;
};

/** The line of a build. One that was held before there were lines begins or meets its own now. */
export const lineFor = async (
  build: PobBuild,
  { history }: Call,
): Promise<Result<string, Refusal>> => {
  const line = await stored(async () => history.lineFor(build));
  return line.ok ? line.value : line;
};

type Guide = Pick<PobBuild, 'id' | 'label' | 'xml'> & { readonly stage: string | null };

/** The guide as it stands on its stage. Another stage than the saved one is a change of it, held beside it. */
const guideAt = async (
  guideId: string,
  { stage: asked, game }: { readonly stage: string | undefined; readonly game: PobBuild['game'] },
  call: Call,
): Promise<Result<Guide, Refusal>> => {
  const read = await readHeld(guideId, call);
  if (!read.ok) {
    return read;
  }
  const { build, measured } = read.value;
  if (build.game !== game) {
    return refuse(
      'bad-arguments',
      `The guide ${build.id} is of ${build.game}, the build of ${game}: no guide was set.`,
    );
  }
  const { sets } = measured.facts;
  const stage =
    asked === undefined
      ? stagesOf(sets).find(({ ids }) => standsOn(sets, ids))
      : resolveStage(sets, asked);
  if (stage === undefined) {
    return { ok: true, value: { ...build, stage: null } };
  }
  if ('ok' in stage && !stage.ok) {
    return stage;
  }
  const { title, ids } = 'ok' in stage ? stage.value : stage;
  if (standsOn(sets, ids)) {
    return { ok: true, value: { ...build, stage: title } };
  }
  const change = { kind: 'stage', ...ids } as const;
  const staged = await measure(build, [change], call);
  if (!staged.ok) {
    return staged;
  }
  const text = readBuild({ kind: 'xml', text: staged.value.xml }, call.versions);
  if (!text.ok) {
    return text;
  }
  const source = { kind: 'change', parent: build.id, changes: [change] } as const;
  const label = `${build.label}, stage ${title}`;
  const held = await stored(async () =>
    call.builds.put({ ...text.value, label, source, fileStamp: null }),
  );
  return held.ok ? { ok: true, value: { ...held.value, stage: title } } : held;
};

const guideText = ({ id, label, stage }: Omit<Guide, 'xml'>): string => {
  const at = stage === null ? 'its sets as they were saved' : `at stage "${plainText(stage)}"`;
  return `${id} "${plainText(label)}", ${at}`;
};

const USE =
  'Its item of the slot stands beside every item that is offered to buy, unless `skip_guide` gives a reason';

const dataOf = (id: string, guide: Omit<Guide, 'xml'> | null) => ({
  build_id: id,
  guide: guide === null ? null : { build_id: guide.id, label: guide.label, stage: guide.stage },
});

const MORE = '`show` with the id of the guide';

/** Why a part of a line is not known. `writes` is the call that writes its file anew. */
export const notReadOfLine = (
  { kind, file, reason }: Extract<OfLine<unknown>, { readonly file: string }>,
  { what, writes }: { readonly what: string; readonly writes: string },
): ReturnType<typeof refuse> =>
  refuse(
    'file-unreadable',
    `Whether ${what} is not known, the file ${file} of its line is ${kind}: ${reason}.`,
    kind === 'broken' ? `${writes} writes a new file in its place` : 'try the same call again',
  );

const shown = async (
  { id, label }: PobBuild,
  line: string,
  { lines }: Call,
): Promise<Result<Answered, Refusal>> => {
  const found = await stored(async () => lines.guide(line));
  if (!found.ok) {
    return found;
  }
  const guide = found.value;
  switch (guide.kind) {
    case 'held':
      return answer(
        [`The guide of ${id} "${label}" is ${guideText(guide.value)}`, USE],
        MORE,
        dataOf(id, guide.value),
      );
    case 'none':
      return answer(
        [`No guide is set for ${id} "${label}": \`guide\` with \`guide_build_id\` sets one`],
        MORE,
        dataOf(id, null),
      );
    case 'broken':
    case 'unreadable':
      return notReadOfLine(guide, {
        what: `${id} has a guide`,
        writes: '`guide` with `guide_build_id`',
      });
  }
};

const guideOf = async (
  { id, guideId, stage, clear }: GuideArgs,
  call: Call,
): Promise<Result<Answered, Refusal>> => {
  if ((clear && guideId !== undefined) || (stage !== undefined && guideId === undefined)) {
    return refuse(
      'bad-arguments',
      '`clear` stands alone and `stage` needs `guide_build_id`, nothing was changed.',
    );
  }
  const found = await foundBuild(id, call);
  if (!found.ok) {
    return found;
  }
  const build = found.value;
  const line = await lineFor(build, call);
  if (!line.ok) {
    return line;
  }
  if (clear) {
    const cleared = await stored(async () => call.lines.clearGuide(line.value));
    return cleared.ok
      ? answer([`${id} "${build.label}" has no guide now`], MORE, dataOf(id, null))
      : cleared;
  }
  if (guideId === undefined) {
    return shown(build, line.value, call);
  }
  const guide = await guideAt(guideId, { stage, game: build.game }, call);
  if (!guide.ok) {
    return guide;
  }
  const { id: heldId, label, xml, stage: title } = guide.value;
  const kept = { id: heldId, label, xml, stage: title };
  const set = await stored(async () => call.lines.setGuide(line.value, kept));
  if (!set.ok) {
    return set;
  }
  return set.value.ok
    ? answer(
        [
          `The guide of ${id} "${build.label}" is now ${guideText(kept)}`,
          'It stays through new imports and changes of this build, also when the guide itself is held no more',
          USE,
        ],
        MORE,
        dataOf(id, kept),
      )
    : set.value;
};

export const guideCommand: Command = command({
  name: 'guide',
  purpose:
    "Sets, shows or clears the guide a build follows: use it once for a character, then every answer that offers an item to buy measures the guide's item of the slot beside it. With `build_id` alone it shows the guide. It holds for all builds of the same character, new imports included, and it changes no build.",
  args: z.strictObject({
    build_id: buildIdArgument(),
    guide_build_id: buildIdArgument()
      .optional()
      .describe('The held build that is the guide. `load` holds one from a file, a code or a link'),
    stage: z
      .string()
      .min(1)
      .max(200)
      .optional()
      .describe('The title of the stage of the guide that counts. Without it: as it was saved'),
    clear: z.boolean().optional().describe('true = the build has no guide any more'),
  }),
  run: async ({ build_id: id, guide_build_id: guideId, stage, clear }, call) =>
    guideOf({ id, guideId, stage, clear: clear === true }, call),
});

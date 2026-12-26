// The command `export` (S43 R32): the export code of a held build, in the answer or in a file of the data folder.
import type { Result } from '@exile-workbench/contracts';
import { z } from 'zod';
import type { Refusal } from '../answers/answer.ts';
import { cutRows, TEXT_LIMIT } from '../answers/cut.ts';
import { exportBuild, MAX_EXPORTS } from '../save/export.ts';
import type { Exported } from '../save/export.ts';
import { rewrittenOf, rewrittenRows } from '../save/save.ts';
import { buildIdArgument, command } from './command.ts';
import type { Answered, Call, Command } from './command.ts';
import { fileNoteOf, fileNoteRows, heldBuild, stored } from './held-build.ts';

const placeRows = (exported: Exported): readonly string[] =>
  exported.kind === 'code'
    ? ['The last line is the code. It is for the import box of Path of Building']
    : [
        `It is too long for an answer and stands in ${exported.path}. \`load\` takes this path as \`file\`, and the text of the file is for the import box of Path of Building`,
        `The file is not for keeping: the folder holds the ${String(MAX_EXPORTS)} newest exports, the next ones remove the oldest. \`save\` writes a file that stays`,
        ...(exported.notCleared === null
          ? []
          : [`WARNING: older exports could not be removed: ${exported.notCleared}`]),
      ];

const exportHeld = async (id: string, call: Call): Promise<Result<Answered, Refusal>> => {
  const held = await heldBuild(id, call);
  if (!held.ok) {
    return held;
  }
  const all = await stored(call.builds.list);
  if (!all.ok) {
    return all;
  }
  const build = held.value;
  const rewritten = await rewrittenOf(build, call.builds);
  const file = await fileNoteOf(build, all.value, call);
  const done = await exportBuild(build, call.exports);
  if (!done.ok) {
    return done;
  }
  const exported = done.value;
  const rows = [
    `The export code of build ${id} "${build.label}" has ${String(exported.length)} characters. Nothing was uploaded`,
    ...placeRows(exported),
    ...fileNoteRows(file),
    ...rewrittenRows(rewritten),
  ];
  const about = cutRows(rows, TEXT_LIMIT, 'the data of this answer has them all');
  return {
    ok: true,
    value: {
      // A code of 12,000 characters is answered whole, so only the words about it are held to the limit of a text.
      text: exported.kind === 'code' ? `${about}\n\n${exported.code}` : about,
      data: { build_id: id, label: build.label, ...exported, rewritten, source_file: file },
    },
  };
};

export const exportCommand: Command = command({
  name: 'export',
  purpose:
    'Gives the export code of a held build: use it when the user wants to paste a build into Path of Building or hand it to somebody. It returns the code, or the path of a file when the code has over 12,000 characters, which is the usual case. It uploads nothing, makes no link and does not measure the build; `save` writes a file that stays.',
  args: z.strictObject({ build_id: buildIdArgument() }),
  run: async ({ build_id: id }, call) => exportHeld(id, call),
});

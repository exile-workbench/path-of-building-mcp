// The command `save` (S43 R24 to R31): a held build into a file Path of Building opens, the user's own file only on their words.
import type { Result } from '@exile-workbench/contracts';
import { z } from 'zod';
import type { Refusal } from '../answers/answer.ts';
import { basisOf } from '../answers/basis.ts';
import { headlineRows } from '../answers/headline.ts';
import { GAME_NAMES } from '../import/door-words.ts';
import { rewrittenRows } from '../save/save.ts';
import type { OldFile, SaveAsk, SavedBuild } from '../save/types.ts';
import { answer, buildIdArgument, command, refuse } from './command.ts';
import type { Answered, Call, Command } from './command.ts';
import { fileNoteOf, fileNoteRows, heldBuild, readNow, stored } from './held-build.ts';
import type { Read } from './held-build.ts';

type SaveArgs = {
  readonly id: string;
  readonly name?: string | undefined;
  readonly file?: string | undefined;
  readonly replace?: SaveAsk['replace'] | undefined;
  readonly ownerWords?: string | undefined;
};

const placeOf = ({ name, file }: SaveArgs): Result<SaveAsk['to'], Refusal> => {
  if (name !== undefined && file === undefined) {
    return { ok: true, value: { name } };
  }
  return file !== undefined && name === undefined
    ? { ok: true, value: { file } }
    : refuse(
        'bad-arguments',
        '`save` takes exactly one of `name` and `file`. Nothing was written.',
        '`name`: the name of a file in the folder of saved builds; `file`: an absolute path that ends in .xml',
      );
};

const NOTES_ROWS = {
  'all there': [],
  'left out': [
    'WARNING: the old file held notes that are not in the new one. They are in the copy above',
  ],
  'not known': [
    'Whether the old file held notes is not known: it is no build that can be read. The copy above has all of it',
  ],
} as const satisfies Readonly<
  Record<Extract<OldFile, { readonly kind: 'replaced' }>['notes'], readonly string[]>
>;

const oldFileRows = (old: OldFile, ownerWords: string | null): readonly string[] =>
  old.kind === 'replaced'
    ? [
        ownerWords === null
          ? 'It replaced an earlier file of this module'
          : `It replaced the file that stood there, on the user's words: "${ownerWords}"`,
        `The old file is kept as ${old.heldIn.join(' and as ')}`,
        ...NOTES_ROWS[old.notes],
      ]
    : [];

const savedRows = (
  { path, build, read, old, notCompared, rewritten, isListedByPob, unfinished }: SavedBuild<Read>,
  ownerWords: string | null,
): readonly string[] => [
  old.kind === 'same'
    ? `Already so: ${path} holds build ${build.id} byte for byte. Nothing was written and no copy was made`
    : `Saved build ${build.id} to ${path}`,
  `The build is named "${build.label}" from now on`,
  ...oldFileRows(old, ownerWords),
  ...(unfinished.length === 0
    ? []
    : [
        'WARNING: the file is whole, and this was not done after it:',
        ...unfinished.map((what) => `- ${what}`),
      ]),
  'If Path of Building has this file open, open it again, or its next save puts the old one back',
  ...(isListedByPob
    ? []
    : [
        `Path of Building does not list this file: the setting \`pob.buildsFolder\` for ${GAME_NAMES[build.game]} is empty, so it stands in the data folder. With the folder of builds set there, saves go where Path of Building lists them`,
      ]),
  notCompared === null
    ? 'An engine loaded the saved text: every output equals the one the build was measured at'
    : `An engine loaded the saved text and gave the numbers below. There was nothing to compare them with: ${notCompared}`,
  ...rewrittenRows(rewritten),
  ...fileNoteRows(read.file),
  '',
  ...headlineRows({ basis: read.basis, numbers: read.headline }),
];

const save = async (args: SaveArgs, call: Call): Promise<Result<Answered, Refusal>> => {
  const to = placeOf(args);
  if (!to.ok) {
    return to;
  }
  const { id, replace = null, ownerWords = null } = args;
  const held = await heldBuild(id, call);
  if (!held.ok) {
    return held;
  }
  const build = held.value;
  const done = await call.saves.save({
    ...{ build, to: to.value, replace, ownerWords },
    measure: async () => readNow(build, call),
  });
  if (!done.ok) {
    return done;
  }
  const { path, build: named, old, notCompared, rewritten, unfinished, isListedByPob } = done.value;
  const { measured, headline } = done.value.read;
  // The numbers were read before the build got its new name.
  const basis = basisOf(named, measured.facts, call.versions[named.game]);
  // The save can have replaced the file the build came from.
  const all = await stored(call.builds.list);
  const file = all.ok ? await fileNoteOf(named, all.value, call) : done.value.read.file;
  const read = { ...done.value.read, basis, file };
  return answer(
    savedRows({ ...done.value, read }, ownerWords),
    `\`stats\` with \`build_id\` ${named.id}, its \`names\` take single numbers`,
    {
      ...{ build_id: named.id, label: named.label, path, old_file: old, file },
      ...{ owner_words: old.kind === 'replaced' ? ownerWords : null, not_compared: notCompared },
      ...{ rewritten, unfinished, listed_by_pob: isListedByPob, basis, ...headline },
    },
  );
};

export const saveCommand: Command = command({
  name: 'save',
  purpose:
    "Writes a held build into a .xml file that Path of Building opens: use it when the user wants a build kept or wants to look at it there. It returns the path, the main numbers read back from the saved text, and where the copy of a replaced file is. A file that exists is refused: one of the user's is replaced only with their own words in `owner_words`, so ask them first, and a copy is always made before.",
  args: z.strictObject({
    build_id: buildIdArgument(),
    name: z
      .string()
      .max(1024)
      .optional()
      .describe(
        'The name of the new file without .xml, at most 100 characters. It goes into the folder of saved builds. This or `file`',
      ),
    file: z
      .string()
      .max(1024)
      .meta({ format: 'path' })
      .optional()
      .describe(
        'The absolute path of a .xml on this PC. One that does not exist yet has to lie in the folder of builds of Path of Building. This or `name`',
      ),
    replace: z
      .literal('module-file')
      .optional()
      .describe(
        "Allows to replace a file this module wrote and nobody changed since. It never allows one of the user's",
      ),
    owner_words: z
      .string()
      .max(1000)
      .regex(/\S/u, 'has to quote what the user said, it is empty')
      .optional()
      .describe(
        'What the user said that lets this file be replaced, quoted word for word. A file this module did not write last is theirs: ask them, never write their words for them. A copy of the old file is made first, and the words are kept with the save',
      ),
  }),
  run: async ({ build_id: id, owner_words: ownerWords, ...args }, call) =>
    save({ ...args, id, ownerWords }, call),
});

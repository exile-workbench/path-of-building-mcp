// The command `builds`: the held builds, newest first, each with the state of its file, and the stored files that give no build.
import { z } from 'zod';
import type { BuildSource, FileNote } from '../builds/build.ts';
import type { BrokenBuildFile, HeldBuild } from '../builds/build-store.ts';
import { answer, command } from './command.ts';
import type { Command } from './command.ts';
import { fileNoteOf, stored } from './held-build.ts';
import { pageArgument, pageOf } from './pages.ts';

type Listed = { readonly build: HeldBuild; readonly file: FileNote };

const GAMES = { poe1: 'Path of Exile 1', poe2: 'Path of Exile 2' } as const;

const fromText = (source: BuildSource): string => {
  switch (source.kind) {
    case 'file':
      return `from the file ${source.path}`;
    case 'code':
      return 'from an export code';
    case 'xml':
      return 'from an XML text';
    case 'change':
      return `a change of ${source.parent}`;
    case 'import':
      return 'from a character';
    case 'link':
      return `from a link of ${source.site}`;
    case 'ladder':
      return `a ladder player, as of ${source.asOf}`;
  }
};

const sourceText = ({ source, auto }: HeldBuild): string =>
  auto === true
    ? `${fromText(source)}, held by the daemon itself until it imports the character again, or for good once you \`change\` it`
    : fromText(source);

const FILE_WORDS = {
  'no-file': '',
  same: '',
  changed: ', WARNING: that file changed since',
  unreadable: ', WARNING: whether that file changed since is not known, it cannot be read',
  'parent-gone': ', whether its file changed since is not known',
} as const satisfies Readonly<Record<FileNote['state'], string>>;

const SAVED_WORDS = {
  changed: ', WARNING: it was saved to a file that changed since,',
  unreadable: ', WARNING: it was saved to a file that cannot be read now,',
} as const;

const savedWords = ({ saved = [] }: FileNote): string =>
  saved.map(({ state, path }) => `${SAVED_WORDS[state]} ${path}`).join('');

const timeText = (ms: number): string =>
  `${new Date(ms).toISOString().slice(0, 16).replace('T', ' ')} UTC`;

const buildRow = ({ build, file }: Listed): string =>
  `- ${build.id} "${build.label}", ${GAMES[build.game]}, ${sourceText(build)}, loaded ${timeText(build.loadedAtMs)}${FILE_WORDS[file.state]}${savedWords(file)}`;

const brokenRows = (broken: readonly BrokenBuildFile[]): readonly string[] =>
  broken.length === 0
    ? []
    : [
        '',
        'Stored files that give no build, left as they are:',
        ...broken.map(({ file, reason }) => `- ${file}: ${reason}`),
      ];

export const buildsCommand: Command = command({
  name: 'builds',
  purpose:
    "Lists the builds that are held, newest first: use it when you need a `build_id` and have none, or to see which file a build came from. It returns no numbers. At most 200 of the user's are kept, the longest unused goes first, and they outlive a restart.",
  args: z.strictObject({ page: pageArgument() }),
  run: async ({ page }, call) => {
    const known = await stored(async () => ({
      held: await call.builds.list(),
      broken: await call.builds.broken(),
    }));
    if (!known.ok) {
      return known;
    }
    const { held, broken } = known.value;
    const listed = await Promise.all(
      held.map(async (build) => ({ build, file: await fileNoteOf(build, held, call) })),
    );
    const title =
      held.length === 0
        ? 'No build is held: `load` with `file`, `code` or `xml` reads one'
        : `Held builds: ${String(held.length)}, newest first`;
    const shown = pageOf([...listed.map(buildRow), ...brokenRows(broken)], page, {
      name: 'builds',
      head: [title],
    });
    return shown.ok
      ? answer(shown.value, '`page`', {
          builds: listed.map(({ build: { id, ...rest }, file }) => ({
            build_id: id,
            ...rest,
            file,
          })),
          broken,
        })
      : shown;
  },
});

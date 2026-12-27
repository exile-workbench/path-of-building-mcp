// The export code of a build page of Mobalytics. The site lets no program in, so nothing is asked: a browser saves the page, and the author's code is read from that file. It stands in the field the page shows, and in the page's state where the site sent the build with it.
import { parseJsonText, type Result } from '@exile-workbench/contracts';
import { z } from 'zod';
import type { Refusal } from '../answers/answer.ts';
import { plainText } from '../answers/value.ts';
import { readFileText } from '../builds/read-build.ts';
import type { BuildFileReader, BuildText } from '../builds/read-build.ts';
import { refuse } from '../commands/command.ts';
import type { FileStamp } from '../builds/build.ts';
import { type Refused, timeText } from './door-words.ts';

const HOST = 'mobalytics.gg';
const LINK = /^\s*(?:https?:\/\/)?(?:[\w-]+\.)*mobalytics\.gg(?:[:/?#]|\s*$)/iu;

/** What a browser saves of a page. */
export const PAGE_FILE: RegExp = /\.html?$/iu;
const STATE_FILE = /\.json$/iu;

const SAVE_IT =
  'open the page of the build in a browser. Where it shows "Path of Building Code", press Copy Code and give that as `code`. Or reload it, wait until the build shows, save it (Ctrl+S, "Webpage, Complete") and give the absolute path of the saved .html as `file`: the same code is read from it';

/** The refusal of a link to the site, null for every other link. */
export const closedSiteRefusal = (link: string): Refused | null =>
  LINK.test(link)
    ? refuse(
        'needs-browser',
        `${HOST} answers no program: a check in front of it lets only a browser in. Nothing was sent.`,
        SAVE_IT,
      )
    : null;

const STATE_OPENS = /window\.__PRELOADED_STATE__\s*=/u;
const STATE_CLOSES = '</script>';

const stateTextOf = (html: string): string | null => {
  const opens = STATE_OPENS.exec(html);
  if (opens === null) {
    return null;
  }
  const from = opens.index + opens[0].length;
  const to = html.indexOf(STATE_CLOSES, from);
  return (to === -1 ? html.slice(from) : html.slice(from, to)).trim().replace(/;$/u, '');
};

// The site asks for a document by one of two names, so its key ends in either.
const DOCUMENT_KEY = /^userGeneratedDocumentBy/u;

const DocumentSchema = z.object({
  updatedAt: z.iso.datetime().nullable().catch(null),
  data: z.object({
    name: z.string().catch(''),
    pobCode: z.string().nullable().catch(null),
    buildVariants: z.object({ values: z.array(z.unknown()) }).catch({ values: [] }),
  }),
});
type PageDocument = z.infer<typeof DocumentSchema>;

const FoundSchema = z.object({ data: DocumentSchema });

const isObject = (value: unknown): value is object => typeof value === 'object' && value !== null;

/** Every member of a parsed JSON with its key. */
function* membersOf(root: unknown): Generator<readonly [string, unknown]> {
  const open = [root].filter(isObject);
  for (let next = open.pop(); next !== undefined; next = open.pop()) {
    const members: readonly (readonly [string, unknown])[] = Object.entries(next);
    yield* members;
    open.push(...members.map(([, value]) => value).filter(isObject));
  }
}

const documentIn = (state: unknown): PageDocument | null => {
  for (const [key, value] of membersOf(state)) {
    const found = DOCUMENT_KEY.test(key) ? FoundSchema.safeParse(value) : null;
    if (found?.success === true) {
      return found.data.data;
    }
  }
  return null;
};

/** It stands at the root of the state of every page of the site. */
const STATE_PART = 'environmentState';

const isState = (json: unknown): boolean => {
  const keys = isObject(json) ? Object.keys(json) : [];
  return keys.includes(STATE_PART) || documentIn(json) !== null;
};

const PASTE = /https:\/\/pobb\.in\/[\w-]{4,40}(?![\w%/-])/gu;
const MOST_NAMED = 5;
const MOST_NAME = 100;

// JSON may write a slash as an escape.
const pastesOf = (page: string): readonly string[] =>
  [...new Set(page.replaceAll(/\\u002f|\\\//giu, '/').match(PASTE))].slice(0, MOST_NAMED);

const noCodeRefusal = (
  document: PageDocument,
  pastes: readonly string[],
  hidden: readonly string[],
): Refused => {
  const { name, buildVariants } = document.data;
  const stages = buildVariants.values.length;
  const planner =
    stages === 0
      ? ''
      : ` Its ${String(stages)} stages stand in the site's own planner, which is not read.`;
  const what = `The page "${plainText(name).slice(0, MOST_NAME)}" of ${HOST} holds no export code of Path of Building.${planner} Nothing was loaded.`;
  if (pastes.length === 0) {
    return refuse(
      'not-a-build',
      what,
      'nothing on this page can be loaded. An export code its author gives elsewhere, a video for example, goes as `code`',
    );
  }
  const named = pastes.join(', ');
  return refuse(
    'not-a-build',
    what,
    !hidden.includes('link')
      ? `the page names ${named}: give the one you want as \`link\``
      : `the page names ${named}: open the one you want in a browser and give the code it shows as \`code\``,
  );
};

export type PageBuild = { readonly text: BuildText; readonly notes: readonly string[] };

const notesOf = ({ updatedAt, data: { name, buildVariants } }: PageDocument): readonly string[] => [
  [
    `The export code of the page "${plainText(name).slice(0, MOST_NAME)}" of ${HOST} as it was saved`,
    ...(updatedAt === null ? [] : [`last changed there ${timeText(updatedAt)}`]),
  ].join(', '),
  ...(buildVariants.values.length === 0
    ? []
    : [
        `The page also shows ${String(buildVariants.values.length)} stages in the site's own planner: they can differ from this code and are not read`,
      ]),
];

/** A code, and no link its author gave in its place. */
const isCode = (text: string): boolean => text !== '' && !/^https?:/iu.test(text);

const SHOWN_FIELD = /<input\b[^>]*\bid="poe2PobCode"[^>]*>/u;
const FIELD_VALUE = /\bvalue="([^"]*)"/u;
const TITLE = /<title\b[^>]*>([^<]*)/u;

/** The code in the field of a page the browser had built up: that of the build it showed, whatever its state is of. */
const shownBuild = (html: string): PageBuild | null => {
  const code = FIELD_VALUE.exec(SHOWN_FIELD.exec(html)?.[0] ?? '')?.[1]?.trim() ?? '';
  const title = plainText(TITLE.exec(html)?.[1] ?? '').slice(0, MOST_NAME);
  return isCode(code)
    ? {
        text: { kind: 'code', text: code },
        notes: [
          `The export code the page "${title}" of ${HOST} showed when it was saved. The stages of the site's own planner can differ from it and are not read`,
        ],
      }
    : null;
};

type Texts = { readonly page: string; readonly state: string };

const stateBuild = (
  { page, state }: Texts,
  hidden: readonly string[],
): Result<PageBuild, Refusal> => {
  const json = parseJsonText(state);
  if (!json.ok) {
    return refuse(
      'not-a-build',
      `The state of the saved page of ${HOST} is cut or broken.`,
      SAVE_IT,
    );
  }
  const document = documentIn(json.value);
  if (document === null) {
    return refuse(
      'not-a-build',
      `The saved page of ${HOST} holds no build and shows no export code: it is not the page of one build, its author gives no code, or it was saved before the build showed. Nothing was loaded.`,
      SAVE_IT,
    );
  }
  const code = document.data.pobCode?.trim() ?? '';
  return isCode(code)
    ? { ok: true, value: { text: { kind: 'code', text: code }, notes: notesOf(document) } }
    : noCodeRefusal(document, pastesOf(page), hidden);
};

type PageFile = {
  readonly path: string;
  readonly files: BuildFileReader;
  /** The arguments of `load` this host does not show, so no refusal offers them. */
  readonly hidden: readonly string[];
};

/** The build of a page a browser saved, or of its state alone in a .json. */
export const fromSavedPage = async ({
  path,
  files,
  hidden,
}: PageFile): Promise<Result<PageBuild & { readonly fileStamp: FileStamp }, Refusal>> => {
  const read = await readFileText(path, files);
  if (!read.ok) {
    return read;
  }
  const { text, fileStamp } = read.value;
  const isPage = PAGE_FILE.test(path);
  const state = isPage ? stateTextOf(text) : text;
  if (state === null) {
    return refuse(
      'not-a-build',
      `This web page holds no build. Of saved pages only that of a build on ${HOST} is read.`,
      'the export code the page shows goes as `code`',
    );
  }
  const shown = isPage ? shownBuild(text) : null;
  if (shown !== null) {
    return { ok: true, value: { ...shown, fileStamp } };
  }
  const build = stateBuild({ page: text, state }, hidden);
  return build.ok ? { ok: true, value: { ...build.value, fileStamp } } : build;
};

/** Whether a .json is the state of a page and no character. False for a file that cannot be read: its reader says why. */
export const isPageState = async (path: string, files: BuildFileReader): Promise<boolean> => {
  if (!STATE_FILE.test(path)) {
    return false;
  }
  const read = await readFileText(path, files);
  const json = read.ok ? parseJsonText(read.value.text) : read;
  return json.ok && isState(json.value);
};

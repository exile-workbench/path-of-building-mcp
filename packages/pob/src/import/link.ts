// The build behind a link of a build site: the daemon's door reads it, here it gets its source and what the reader has to know.
import { AgentBuildSiteQuerySchema } from '@exile-workbench/contracts';
import type { AgentBuildSiteAnswer, Game, Result } from '@exile-workbench/contracts';
import type { Refusal } from '../answers/answer.ts';
import type { BuildSource } from '../builds/build.ts';
import type { BuildText } from '../builds/read-build.ts';
import { refuse } from '../commands/command.ts';
import type { DoorsPort } from '../doors/port.ts';
import { doorRefusal, GAME_NAMES, timeText } from './door-words.ts';
import { closedSiteRefusal } from './saved-page.ts';

export type LinkedBuild = {
  /** The game of the build itself, whatever the link said. */
  readonly game: Game;
  readonly text: BuildText;
  readonly source: Extract<BuildSource, { readonly kind: 'link' }>;
  /** When the site gave it. */
  readonly asOf: string;
  readonly notes: readonly string[];
};

const textOf = (code: string): BuildText => {
  const text = code.trim();
  return { kind: text.startsWith('<') ? 'xml' : 'code', text };
};

// A longer id can begin with its author's name, which goes into no build.
const lastPart = (id: string): string => id.slice(id.lastIndexOf('/') + 1);

const notesOf = ({
  site,
  game,
  fetchedAt,
  linkGame,
  askedAs,
}: AgentBuildSiteAnswer): readonly string[] => [
  `The site ${site} gave this build at ${timeText(fetchedAt)}. A later change of it there is not in it`,
  ...(linkGame === undefined
    ? []
    : [
        `WARNING: the link is one of ${GAME_NAMES[linkGame]}, the build behind it is of ${GAME_NAMES[game]} and is loaded as that`,
      ]),
  ...(askedAs === undefined
    ? []
    : [
        `The site has an address for each game and the link does not say which: that of ${GAME_NAMES[askedAs]} gave this build`,
      ]),
];

export const fromLink = async (
  { link }: { readonly link: string },
  port: Pick<DoorsPort, 'buildSite'>,
  signal: AbortSignal,
): Promise<Result<LinkedBuild, Refusal>> => {
  if (!AgentBuildSiteQuerySchema.safeParse({ link }).success) {
    return refuse(
      'bad-arguments',
      'The link is empty or longer than any link of a build site, nothing was asked.',
      '`link`: the address of one build as the browser shows it',
    );
  }
  const closed = closedSiteRefusal(link);
  if (closed !== null) {
    return closed;
  }
  const answer = await port.buildSite({ link }, signal);
  if (!answer.ok) {
    return doorRefusal(answer);
  }
  const { site, game, id, code, fetchedAt } = answer;
  return {
    ok: true,
    value: {
      game,
      text: textOf(code),
      source: { kind: 'link', site, id: lastPart(id) },
      asOf: fetchedAt,
      notes: notesOf(answer),
    },
  };
};

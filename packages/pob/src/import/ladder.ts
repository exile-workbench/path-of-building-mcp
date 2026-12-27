// The build of a ladder player: the newer one of what the store of met players and the daemon's archive have of exactly that account and name. The archive ended with the old harvest, so what it lacks says nothing about a player.
import type { AgentBuildsQuery, AgentBuildsRow, Game, Result } from '@exile-workbench/contracts';
import type { Refusal } from '../answers/answer.ts';
import type { BuildSource } from '../builds/build.ts';
import type { BuildText } from '../builds/read-build.ts';
import { refuse } from '../commands/command.ts';
import { closest } from '../config/closest.ts';
import type { DoorRefusal, DoorsPort } from '../doors/port.ts';
import { doorRefusal, GAME_NAMES, timeText } from './door-words.ts';
import type { Refused } from './door-words.ts';
import { heldBuild, heldIn, unmetOf, withUnmet } from './met-player.ts';

export type LadderArgs = {
  /** `<account>/<name>`. */
  readonly ladder: string;
  readonly game: Game;
};

export type LadderBuild = {
  readonly game: Game;
  readonly text: BuildText;
  readonly source: Extract<BuildSource, { readonly kind: 'ladder' }>;
  /** When the character was first seen so. */
  readonly asOf: string;
  readonly notes: readonly string[];
};

type Player = { readonly account: string; readonly name: string };

type Archive = {
  readonly game: Game;
  readonly port: Pick<DoorsPort, 'ladder' | 'player'>;
  readonly signal: AbortSignal;
};

/** The longest label the door takes. */
const MAX_LABEL = 128;

const playerOf = (ladder: string): Player | null => {
  const [account = '', name = '', ...more] = ladder.split('/').map((part) => part.trim());
  const fits = (part: string): boolean => part !== '' && part.length <= MAX_LABEL;
  return more.length === 0 && fits(account) && fits(name) ? { account, name } : null;
};

/** The door answers one row a character. Should it give more, the newest counts. */
const ROWS = 10;
const MOST_ROWS = 500;
const NAMES_SHOWN = 5;

const ENDED = 'The archive ended with the old harvest, nothing adds to it';
const OTHER_WAY =
  'give an export code of the character as `code`, or a link to its build as `link`';

const notRead = (refusal: DoorRefusal): Refused =>
  doorRefusal(refusal, {
    what: 'The ladder archive was not read, nothing was loaded.',
    hint: 'this says nothing about the player',
  });

const query = (game: Game, over: Partial<AgentBuildsQuery> = {}): AgentBuildsQuery => ({
  game,
  limit: 1,
  offset: 0,
  includePob: false,
  ...over,
});

/** Why the archive gave no row: it is empty, or it holds others. Both reads are of the daemon's own file. */
const noRow = async (
  { account, name }: Player,
  { game, port, signal }: Archive,
): Promise<Refused> => {
  const others = await port.ladder(query(game, { account, limit: MOST_ROWS }), signal);
  if (!others.ok) {
    return notRead(others);
  }
  const archive = `The ladder archive of ${GAME_NAMES[game]}, league ${others.league},`;
  const missing = `${archive} holds no row of that account and name. ${ENDED}: whoever came later is not in it.`;
  if (others.rows.length > 0) {
    const names = others.rows.map((row) => row.name);
    return refuse(
      'not-found',
      missing,
      `the closest characters of that account in the archive: ${closest(name, names, NAMES_SHOWN).join(', ')}. Capital letters count`,
    );
  }
  const any = await port.ladder(query(game), signal);
  if (!any.ok) {
    return notRead(any);
  }
  return any.total === 0
    ? refuse(
        'not-found',
        `${archive} is empty. ${ENDED}, so this says nothing about the player.`,
        OTHER_WAY,
      )
    : refuse('not-found', missing, OTHER_WAY);
};

const newest = (rows: readonly AgentBuildsRow[]): AgentBuildsRow | undefined => {
  const [first] = [...rows].sort((a, b) => {
    const later = Date.parse(b.asOf) - Date.parse(a.asOf);
    return later === 0 ? b.snapshotId - a.snapshotId : later;
  });
  return first;
};

export const fromLadder = async (
  { ladder, game }: LadderArgs,
  port: Pick<DoorsPort, 'ladder' | 'player'>,
  signal: AbortSignal,
): Promise<Result<LadderBuild, Refusal>> => {
  const player = playerOf(ladder);
  if (player === null) {
    return refuse(
      'bad-arguments',
      'The ladder character is not written as an account and a name, nothing was read.',
      '`ladder`: `<account>/<name>`, for example `Account-1234/Character`',
    );
  }
  const met = await port.player({ game, ...player }, signal);
  const held = heldIn(met);
  const unmet = unmetOf(met, player.name);
  const answer = await port.ladder(
    query(game, { ...player, limit: ROWS, includePob: true }),
    signal,
  );
  const row = answer.ok ? newest(answer.rows) : undefined;
  // A row without a code gives nothing, however new it is.
  const archivedAtMs = typeof row?.pob === 'string' ? Date.parse(row.asOf) : -Infinity;
  if (held !== null && held.takenAtMs >= archivedAtMs) {
    return { ok: true, value: { game, ...heldBuild(held) } };
  }
  if (!answer.ok) {
    return withUnmet(unmet, notRead(answer));
  }
  if (row === undefined) {
    return withUnmet(unmet, await noRow(player, { game, port, signal }));
  }
  const { asOf, lastSeen, pob } = row;
  if (pob === undefined || pob === null) {
    return withUnmet(
      unmet,
      refuse(
        'not-found',
        `The ladder archive holds that character as of ${timeText(asOf)}, its row has no export code.`,
        OTHER_WAY,
      ),
    );
  }
  return {
    ok: true,
    value: {
      game,
      text: { kind: 'code', text: pob },
      source: { kind: 'ladder', asOf },
      asOf,
      notes: [
        `A ladder build of the league ${answer.league} as of ${timeText(asOf)}, seen unchanged until ${timeText(lastSeen)}. ${ENDED}: the player can wear other things now`,
        ...(unmet === null ? [] : [unmet.said]),
      ],
    },
  };
};

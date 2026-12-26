// A pool of engines that counts what its answers told on the way: the writes of PoB refused, the engines thrown away. Test code only.
import type { Game } from '@exile-workbench/contracts';
import type { EngineReply, NotAccepted, Submitted } from '../src/engine/ask.ts';
import { poolAsking } from '../src/engine/guarded-pool.ts';
import type { Pool } from '../src/engine/pool.ts';
import type { EngineRequest } from '../src/engine/protocol.ts';

const cutTo = (reply: EngineReply, names: readonly string[]): EngineReply =>
  reply.ok && 'note' in reply.value
    ? {
        ...reply,
        value: {
          ...reply.value,
          rows: reply.value.rows.filter(({ name }) => names.includes(name)),
        },
      }
    : reply;

/** What a test leaves out of the engine's work. Every row and line that stays is the engine's own. */
export type Cut = {
  /** The names a list by name is cut to: all rows of `anoints` take minutes. */
  readonly onlyRows?: readonly string[];
  /** The lines of a slot are weighed from the first trade id after this one: each line is a calculation of the build. */
  readonly linesAfter?: string;
};

export type Watched = {
  readonly engines: Pool;
  /** The most writes of PoB any answer counted. */
  readonly writesRefused: () => number;
  readonly enginesRefused: () => readonly string[];
  /** Within `read` a build is measured once, however many commands ask for it. */
  readonly inOneRead: <T>(read: () => Promise<T>) => Promise<T>;
};

const rowText = (request: EngineRequest): string =>
  'changes' in request ? JSON.stringify(request.changes) : request.op;

export const watched = (engines: Pool, { onlyRows, linesAfter }: Cut = {}): Watched => {
  let refused = 0;
  let before = 'nothing';
  const thrownAway: string[] = [];
  let held: Map<string, Promise<EngineReply | NotAccepted>> | null = null;
  const ask = async (
    game: Game,
    whole: EngineRequest,
    o: Submitted,
  ): Promise<EngineReply | NotAccepted> => {
    const request =
      whole.op === 'weights' && linesAfter !== undefined ? { after: linesAfter, ...whole } : whole;
    const { accept } = o;
    const look = (value: Parameters<NonNullable<typeof accept>>[0]): boolean => {
      const isTaken = accept?.(value) ?? true;
      if (!isTaken) {
        thrownAway.push(`${rowText(request)} after ${before}`);
      }
      before = rowText(request);
      return isTaken;
    };
    const key = JSON.stringify(request);
    const asked = held?.get(key) ?? engines.ask(game, request, { ...o, accept: look });
    held?.set(key, asked);
    const reply = await asked;
    if (reply.ok && 'writesRefused' in reply.value) {
      refused = Math.max(refused, reply.value.writesRefused);
    }
    const isNamed = request.op === 'list' && 'list' in request.ask;
    return isNamed && onlyRows !== undefined && reply.ok ? cutTo(reply, onlyRows) : reply;
  };
  return {
    engines: poolAsking(engines, ask),
    writesRefused: () => refused,
    enginesRefused: () => thrownAway,
    inOneRead: async (read) => {
      held = new Map();
      try {
        return await read();
      } finally {
        held = null;
      }
    },
  };
};

// The pool behind a guard (Decorator, S40 R2): a game whose checkout moved answers `off`, the other one works on. Asked each time, since a new engine reads the files of that moment.
import type { Game } from '@exile-workbench/contracts';
import type { EngineReply, NotAccepted, Submitted, Unchecked } from './ask.ts';
import type { Pool } from './pool.ts';
import type { EngineRequest } from './protocol.ts';

/** The same pool asked another way: `answer` takes both kinds of a question. */
export const poolAsking = (
  pool: Pool,
  answer: (game: Game, request: EngineRequest, o: Submitted) => Promise<EngineReply | NotAccepted>,
): Pool => {
  async function ask(game: Game, request: EngineRequest, o: Unchecked): Promise<EngineReply>;
  async function ask(
    game: Game,
    request: EngineRequest,
    o: Submitted,
  ): Promise<EngineReply | NotAccepted>;
  async function ask(
    game: Game,
    request: EngineRequest,
    o: Submitted,
  ): Promise<EngineReply | NotAccepted> {
    return answer(game, request, o);
  }
  return { ...pool, ask };
};

/** `moved` says why a game cannot be asked now, or null. */
export const guardedPool = (pool: Pool, moved: (game: Game) => Promise<string | null>): Pool =>
  poolAsking(pool, async (game, request, o) => {
    const why = await moved(game);
    return why === null
      ? pool.ask(game, request, o)
      : { ok: false, code: 'off', message: why, printed: [] };
  });

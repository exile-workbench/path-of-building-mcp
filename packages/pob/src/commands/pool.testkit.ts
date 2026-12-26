// A pool with one engine that a test plays. Test code only.
import type { Game } from '@exile-workbench/contracts';
import type { EngineReply, NotAccepted, Submitted, Unchecked } from '../engine/ask.ts';
import type { EnginesState } from '../engine/engine.ts';
import type { Pool } from '../engine/pool.ts';
import type { EngineRequest } from '../engine/protocol.ts';

/** Keeps the pool's promise on `accept`: an answer that is not taken is asked once more, of another engine. */
export const fakePool = (
  answerTo: (request: EngineRequest, o: Submitted) => Promise<EngineReply>,
): Pool => {
  async function ask(_: Game, request: EngineRequest, o: Unchecked): Promise<EngineReply>;
  async function ask(
    _: Game,
    request: EngineRequest,
    o: Submitted,
  ): Promise<EngineReply | NotAccepted>;
  async function ask(
    _: Game,
    request: EngineRequest,
    o: Submitted,
  ): Promise<EngineReply | NotAccepted> {
    const isTaken = (reply: EngineReply): boolean => !reply.ok || (o.accept?.(reply.value) ?? true);
    const first = await answerTo(request, o);
    const reply = isTaken(first) ? first : await answerTo(request, o);
    return reply === first || isTaken(reply)
      ? reply
      : { ok: false, code: 'not-accepted', message: 'twice', printed: [] };
  }
  const state: EnginesState = {
    ...{ alive: { poe1: 0, poe2: 1 }, lastDeath: null },
    cap: { engines: 2, setBy: 'game' },
  };
  return { ask, state: () => state, stop: async () => Promise.resolve() };
};

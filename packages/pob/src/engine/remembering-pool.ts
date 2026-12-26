// The pool behind a memory of its answers (Decorator, S41 R4a): a request asked again, by any command, costs no engine. An answer hangs on
// the game and the request alone, which holds the whole build and every change. PoB's files, our Lua and the pin stand for the life of
// the process: a checkout that moved is refused by the guard before this one is asked (guarded-pool.ts).
import { createHash } from 'node:crypto';
import { deserialize, serialize } from 'node:v8';
import { zstdCompressSync, zstdDecompressSync } from 'node:zlib';
import type { Game } from '@exile-workbench/contracts';
import { z } from 'zod';
import { IDLE_MS } from './engine.ts';
import type { Submitted } from './ask.ts';
import type { ReadValues } from './explain-request.ts';
import { poolAsking } from './guarded-pool.ts';
import type { PlaceDeps } from './place.ts';
import type { Pool } from './pool.ts';
import type { EngineRequest, EngineValues } from './protocol.ts';

type EngineValue = EngineValues[keyof EngineValues];
type Clock = Pick<PlaceDeps['clock'], 'setTimer'>;

/** An answer takes some 20 KB, packed. The bound of the bytes holds for the few large ones. */
export const ANSWERS_KEPT = 500;
export const BYTES_KEPT: number = 16 * 1024 * 1024;

const ValueSchema = z.custom<EngineValue>();

/** What explain.lua itself says of a reading the build has no place for. Any other text is an error of PoB. */
const NO_PLACE = /^(?:the main skill |PoB calculated no main skill$)/u;

const hasFailed = ({ groups, breakdowns }: ReadValues): boolean =>
  [...groups, ...breakdowns.flatMap((each) => each.groups)].some(
    ({ failed }) => failed !== null && !NO_PLACE.test(failed),
  );

/** One end of an `explain`: no other answer holds what was read. */
const isRead = (end: object | null): end is { readonly read: ReadValues } =>
  end !== null && 'read' in end;

/** A part of an answer can fail and the rest stand. It is measured again the next time. */
const isWhole = (value: EngineValue): boolean => {
  if ('refused' in value) {
    return false;
  }
  if ('rows' in value) {
    return value.rows.every((row) => !('ok' in row) || row.ok);
  }
  return !(
    'after' in value && [value.base, value.after].some((end) => isRead(end) && hasFailed(end.read))
  );
};

/** The packed answers by their keys, the one used last at the end. */
class Memory {
  readonly #clock: Clock;
  readonly #kept = new Map<string, Buffer>();
  #bytes = 0;
  #cancel: () => void = () => undefined;

  constructor(clock: Clock) {
    this.#clock = clock;
  }

  read(key: string): EngineValue | null {
    const packed = this.#kept.get(key);
    if (packed === undefined) {
      return null;
    }
    this.#put(key, packed);
    // A copy each time: what a caller does to it reaches nobody else.
    return ValueSchema.parse(deserialize(zstdDecompressSync(packed)));
  }

  keep(key: string, value: EngineValue): void {
    const bytes = serialize(value);
    // The state of the machine, not of the request. v8 writes such a text as it is.
    if (!isWhole(value) || bytes.includes('not enough memory')) {
      return;
    }
    this.#put(key, zstdCompressSync(bytes));
    for (const oldest of this.#kept.keys()) {
      if (this.#kept.size <= ANSWERS_KEPT && this.#bytes <= BYTES_KEPT) {
        return;
      }
      this.drop(oldest);
    }
  }

  drop(key: string): void {
    this.#bytes -= this.#kept.get(key)?.length ?? 0;
    this.#kept.delete(key);
  }

  clear(): void {
    this.#cancel();
    this.#kept.clear();
    this.#bytes = 0;
  }

  #put(key: string, packed: Buffer): void {
    this.drop(key);
    this.#kept.set(key, packed);
    this.#bytes += packed.length;
    this.#cancel();
    this.#cancel = this.#clock.setTimer(IDLE_MS, () => {
      this.clear();
    });
  }
}

/** An answer no caller looked at is never given to one who does: the record of a build is held against what it accepts (R3). */
const keyOf = (game: Game, request: EngineRequest, { accept }: Submitted): string =>
  createHash('sha256')
    .update(serialize([game, request, accept !== undefined]))
    .digest('base64');

/** The same pool. An `import` is asked each time, and no loss, error or refusal is kept. */
export const rememberingPool = (pool: Pool, clock: Clock): Pool => {
  const memory = new Memory(clock);
  const asking = poolAsking(pool, async (game, request, o) => {
    if (request.op === 'import' || o.signal.aborted) {
      return await pool.ask(game, request, o);
    }
    const key = keyOf(game, request, o);
    const kept = memory.read(key);
    if (kept !== null) {
      if (o.accept?.(kept) !== false) {
        return { ok: true, value: kept };
      }
      memory.drop(key);
    }
    const reply = await pool.ask(game, request, o);
    if (reply.ok) {
      memory.keep(key, reply.value);
    }
    return reply;
  });
  return {
    ...asking,
    stop: async () => {
      memory.clear();
      await pool.stop();
    },
  };
};

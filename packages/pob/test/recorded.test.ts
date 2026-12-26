// @layer module. The recorded engine over a made one: who answers a request, what counts as another answer, and which editions go (docs/standard/tests.md, "The recorded engine").
import { existsSync, readdirSync, symlinkSync, truncateSync, utimesSync } from 'node:fs';
import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { POB_ENGINE_ENV } from '@exile-workbench/config/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { StartEngine } from '../src/engine/place.ts';
import type { EngineAnswer, FromEngine, ToEngine } from '../src/engine/protocol.ts';
import { bookIn, dropOldEditions, type Book } from './answer-book.testkit.ts';
import { withFolder } from './pob.testkit.ts';
import { checkKept, differenceAt, overBook } from './recorded.testkit.ts';

const refused = (message: string, printed = 'Loaded in 125 ms'): EngineAnswer => ({
  ...{ ok: false, code: 'refused-by-pob', message, printed: [printed] },
});
const outOfMemory = (): EngineAnswer => ({
  ok: true,
  value: { rows: [{ ok: false, message: 'not enough memory' }], base: new Map() },
});
const NAMES = { id: 1, request: { op: 'options' } } as const satisfies ToEngine;

/**
 * Asks one new process over the kept answers of `dir`: its answer, how often the engine of the product started and how often the
 * one that loads anew. `said` is what both say, `product` what that of the product says otherwise.
 */
const askOver = async (
  dir: string,
  said = refused('of the engine'),
  product = said,
): Promise<{ answer: FromEngine; starts: number; anew: number }> => {
  const starts = { product: 0, anew: 0 };
  const saying =
    (which: keyof typeof starts, answer: EngineAnswer): StartEngine =>
    (_, { onMessage }) => {
      starts[which] += 1;
      queueMicrotask(() => {
        onMessage({ ready: true });
      });
      return {
        send: ({ id }) => {
          onMessage({ id, answer });
        },
        kill: () => undefined,
      };
    };
  const both = { product: saying('product', product), anew: saying('anew', said) };
  const answer = await new Promise<FromEngine>((resolve, reject) => {
    const engine = overBook(both, { book: Promise.resolve(bookIn(dir)), before: '' })('pob1', {
      onMessage: (message) => {
        if ('ready' in message) {
          engine.send(NAMES);
        } else {
          resolve(message);
        }
      },
      onPrinted: () => undefined,
      onError: reject,
      onExit: () => undefined,
    });
  });
  return { answer, starts: starts.product, anew: starts.anew };
};

describe('a recorded engine', () => {
  // These hold in the run before an install too, where the variable is set.
  beforeEach(() => {
    vi.stubEnv(POB_ENGINE_ENV, undefined);
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it('asks the engine once, and a later process answers the same without one', async () => {
    const [first, second] = await withFolder(async (dir) => [
      await askOver(dir),
      await askOver(dir),
    ]);

    expect([first.anew, second.anew]).toEqual([1, 0]);
    expect([first.starts, second.starts]).toEqual([0, 0]);
    expect(second.answer).toEqual(first.answer);
  });

  it('asks the engine of the product in the contract run, and no other one for an answer that is kept', async () => {
    const second = await withFolder(async (dir) => {
      await askOver(dir);
      vi.stubEnv(POB_ENGINE_ENV, 'real');
      return await askOver(dir);
    });

    expect([second.starts, second.anew]).toEqual([1, 0]);
  });

  it('holds an answer nobody recorded against an engine that loads anew, and records that one', async () => {
    const [first, second] = await withFolder(async (dir) => {
      vi.stubEnv(POB_ENGINE_ENV, 'real');
      return [await askOver(dir), await askOver(dir)];
    });

    expect([first.starts, first.anew]).toEqual([1, 1]);
    expect([second.starts, second.anew]).toEqual([1, 0]);
  });

  it('fails a contract run whose product differs, though nothing was recorded before', async () => {
    await withFolder(async (dir) => {
      vi.stubEnv(POB_ENGINE_ENV, 'real');
      // The kit throws the failure past the pool, for vitest to show it: here it is looked at.
      vi.spyOn(globalThis, 'queueMicrotask').mockImplementation((run) => {
        Promise.resolve()
          .then(run)
          .catch(() => undefined);
      });

      await expect(askOver(dir, refused('loaded anew'), refused('left behind'))).rejects.toThrow(
        'options.message: loaded anew, then left behind.',
      );
    });
  });

  it('asks again for an answer whose file a power cut left empty, and keeps the new one', async () => {
    const starts = await withFolder(async (dir) => {
      await askOver(dir);
      for (const file of readdirSync(dir)) {
        truncateSync(join(dir, file));
      }
      return [(await askOver(dir)).anew, (await askOver(dir)).anew];
    });

    expect(starts).toEqual([1, 0]);
  });

  it('keeps no answer that ran out of memory in one part', async () => {
    const second = await withFolder(async (dir) => {
      await askOver(dir, outOfMemory());
      return await askOver(dir);
    });

    expect(second.anew).toBe(1);
  });

  it('tells how the engine ended and what it was asked last', async () => {
    const printed: string[] = [];
    const start: StartEngine = (_, { onMessage, onExit }) => {
      queueMicrotask(() => {
        onMessage({ ready: true });
      });
      return {
        send: () => {
          onExit(3);
        },
        kill: () => undefined,
      };
    };

    const code = await withFolder(
      async (dir) =>
        await new Promise((resolve, reject) => {
          const both = { product: start, anew: start };
          const engine = overBook(both, { book: Promise.resolve(bookIn(dir)), before: '' })(
            'pob1',
            {
              onMessage: () => {
                engine.send(NAMES);
              },
              onPrinted: (line) => printed.push(line),
              onError: reject,
              onExit: resolve,
            },
          );
        }),
    );

    expect(code).toBe(3);
    expect(printed).toEqual(['the engine ended with 3, asked last: {"op":"options"}']);
  });
});

describe('two answers to one request', () => {
  it('are named where they differ, but not for what PoB printed', () => {
    const asked = { key: 'key', message: NAMES };
    const kept: Book = {
      ...{ read: () => refused('no such set'), isNew: () => false },
      ...{ keep: () => undefined, drop: () => undefined },
    };

    expect(() => {
      checkKept(kept, asked, refused('no such tree'));
    }).toThrow('options.message: no such set, then no such tree. Fix: ');
    // This one would throw here.
    checkKept(kept, asked, refused('no such set', 'Loaded in 90 ms'));
  });

  it('are one when only the order of the modifiers of a sum differs, and two when one of them does', () => {
    const explained = (...values: readonly number[]): unknown => ({
      base: { read: { groups: [{ id: 'flat', lines: values.map((value) => ({ value })) }] } },
    });

    expect(differenceAt(explained(29, 40), explained(40, 29), 'explain')).toBeNull();
    expect(differenceAt(explained(29, 40), explained(40, 30), 'explain')).toBe(
      'explain.base.read.groups.0.lines.0: {"value":29}, then {"value":30}',
    );
  });
});

describe('an answer that is not the kept one', () => {
  it('goes with the kept one, so the next run asks the engine', async () => {
    await withFolder(async (dir) => {
      const book = bookIn(dir);
      book.keep('key', refused('no such set'));

      expect(() => {
        checkKept(book, { key: 'key', message: NAMES }, refused('no such tree'));
      }).toThrow('two answers');
      expect(book.read('key')).toBeNull();
      return Promise.resolve();
    });
  });
});

describe('the editions of a game', () => {
  it('that another worker holds or drops at the same moment stop nobody, and the others go', async () => {
    await withFolder(async (shelf) => {
      const names = Array.from({ length: 11 }, (_, at) => `pob1-${String(at).padStart(32, '0')}`);
      const [held = '', gone = '', free = '', ...left] = names;
      for (const [at, name] of names.entries()) {
        if (name === gone) {
          // Listed, and no longer there when it is looked at.
          symlinkSync(join(shelf, 'none'), join(shelf, name), 'junction');
        } else {
          await mkdir(join(shelf, name));
          utimesSync(join(shelf, name), at + 1, at + 1);
        }
      }
      const home = process.cwd();
      process.chdir(join(shelf, held));
      try {
        dropOldEditions(shelf, 'pob1');
      } finally {
        process.chdir(home);
      }

      expect(readdirSync(shelf)).toEqual([held, ...left]);
      expect(left).not.toContain(free);
    });
  });

  it('are dropped but for the eight used last, and nothing else in the folder is touched', async () => {
    await withFolder(async (shelf) => {
      const edition = (at: number): string => `pob1-${String(at).repeat(32)}`;
      const others = ['pob2-'.padEnd(37, '1'), 'pob1-notes', 'pob1', 'pob1-'.padEnd(38, '1')];
      for (const [at, name] of [...others, ...[9, 6, 1, 7, 5, 2, 8, 4, 3].map(edition)].entries()) {
        await mkdir(join(shelf, name, 'inner'), { recursive: true });
        const seconds = at < others.length ? 1 : Number(name.at(-1)) * 100;
        utimesSync(join(shelf, name), seconds, seconds);
      }

      dropOldEditions(shelf, 'pob1');

      expect(new Set(readdirSync(shelf))).toEqual(
        new Set([...others, ...[2, 3, 4, 5, 6, 7, 8, 9].map(edition)]),
      );
      expect(existsSync(join(shelf, edition(6), 'inner'))).toBe(true);
    });
  });
});

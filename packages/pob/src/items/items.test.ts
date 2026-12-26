// @layer unit. S41 R5, R5a, AC40, AC49, AC53: the item texts over a folder in memory: one id for one text, an id from the build, from an earlier call and from another source, and what is removed.
import { basename } from 'node:path';
import { describe, expect, it } from 'vitest';
import { corpusState } from '../answers/answers.testkit.ts';
import type { BuildFacts } from '../engine/protocol.ts';
import { equippedItem } from '../engine/equipped-item.testkit.ts';
import { itemIdOf } from './item-id.ts';
import { createItemStore, MAX_ITEMS, type ItemSource, type ItemStore } from './items.ts';

const DIR = 'D:\\data\\pob\\items';

const failure = (code: string): Error => Object.assign(new Error(`${code}: planted`), { code });

type Stored = { readonly bytes: Uint8Array; readonly modifiedAtMs: number };

type Folder = {
  /** By file name. */
  readonly held: Map<string, Stored>;
  /** The disk calls that fail, as `<call> <file name>` with the error code. */
  readonly failing: Map<string, string>;
  /** A store that starts now and reads the folder anew. */
  readonly start: () => ItemStore;
};

// Every call gives its turn away once, so two calls that are not kept apart meet in the middle.
const folder = (planted: Readonly<Record<string, string>> = {}): Folder => {
  const time = { ms: 1000 };
  const now = (): number => {
    time.ms += 1;
    return time.ms;
  };
  const texts = Object.entries(planted);
  const held = new Map<string, Stored>(
    texts.map(([name, text]) => [name, { bytes: Buffer.from(text), modifiedAtMs: now() }]),
  );
  const failing = new Map<string, string>();
  const call = async (what: string, path: string): Promise<string> => {
    await Promise.resolve();
    const name = basename(path);
    const code = failing.get(`${what} ${name}`);
    if (code !== undefined) {
      throw failure(code);
    }
    return name;
  };
  const fileOf = async (what: string, path: string): Promise<Stored> => {
    const file = held.get(await call(what, path));
    if (file === undefined) {
      throw failure('ENOENT');
    }
    return file;
  };
  const files: Parameters<typeof createItemStore>[0]['files'] = {
    makeDir: async (path) => {
      await call('makeDir', path);
    },
    listNames: async (path) => {
      await call('listNames', path);
      return [...held.keys()];
    },
    fileStamp: async (path) => {
      const { bytes, modifiedAtMs } = await fileOf('fileStamp', path);
      return { sizeBytes: bytes.length, modifiedAtMs };
    },
    readBytes: async (path) => (await fileOf('readBytes', path)).bytes,
    writeBytes: async (path, bytes) => {
      held.set(basename(path), { bytes: bytes.subarray(0, 3), modifiedAtMs: now() });
      held.set(await call('writeBytes', path), { bytes, modifiedAtMs: now() });
    },
    replaceFile: async (from, to) => {
      const file = await fileOf('replaceFile', from);
      held.delete(basename(from));
      held.set(basename(to), file);
    },
    removeFile: async (path) => {
      held.delete(await call('removeFile', path));
    },
  };
  return { held, failing, start: () => createItemStore({ files, dir: DIR }) };
};

const textOf = (item: number): string =>
  `Rarity: RARE\nDoom Coil ${String(item)}\nAmethyst Ring\n--------\n+${String(item)} to maximum Life`;
const textsOf = (from: number, count: number): readonly string[] =>
  Array.from({ length: count }, (_, at) => textOf(from + at));
const fileOf = (text: string): string => `${itemIdOf(text)}.txt`;

const WORN = 'Rarity: RARE\nStorm Band\nSapphire Ring\nImplicits: 1\n+25% to Cold Resistance';
const SPARE =
  "Rarity: UNIQUE\nKaom's Heart\nGlorious Plate\nImplicits: 0\n{range:0.5}+(400-600) Life";

const facts = (over: Partial<BuildFacts> = {}): BuildFacts => ({
  ...corpusState('p2-made-two-sets').facts,
  items: [
    equippedItem({ slot: 'Ring 1', name: 'Storm Band', id: itemIdOf(WORN), text: WORN }),
    equippedItem({ slot: 'Belt', base: 'Utility Belt', id: 'i00000000be17', text: 'a belt' }),
  ],
  spareItems: [
    {
      ...equippedItem({ name: "Kaom's Heart", id: itemIdOf(SPARE), text: SPARE }),
      slot: null,
      use: 'not-worn',
      useCause: null,
    },
  ],
  ...over,
});
const BARE = { items: [], spareItems: [] } as const;

/** The text of an id, or the refusal as a model reads it. */
const found = async (store: ItemStore, id: string, over?: Partial<BuildFacts>): Promise<string> => {
  const answer = await store.find(id, { facts: facts(over), game: 'poe2' });
  return answer.ok
    ? answer.value
    : `${answer.error.code}: ${answer.error.message}\nhint: ${answer.error.hint ?? 'none'}`;
};

const refusedPut = async (store: ItemStore, text: string): Promise<string> => {
  const answer = await store.put(text);
  return answer.ok ? 'held' : `${answer.error.code}: ${answer.error.message}`;
};

const putAll = async (store: ItemStore, texts: readonly string[]): Promise<void> => {
  for (const text of texts) {
    await store.put(text);
  }
};

describe('an item id', () => {
  it('gives back the same text from the build and from the store after a restart', async () => {
    const disk = folder();
    const text = '\uFEFFRarity: RARE\r\nMjölner – x\r\n\r\n{range:0.5}+(10-20) to maximum Life\r\n';
    const put = await disk.start().put(text);
    expect(put).toEqual({ ok: true, value: itemIdOf(text) });
    const restarted = disk.start();
    expect(await found(restarted, itemIdOf(text))).toBe(text);
    expect(await found(restarted, itemIdOf(WORN))).toBe(WORN);
    expect(await found(restarted, itemIdOf(SPARE))).toBe(SPARE);
    expect([...disk.held.keys()]).toEqual([fileOf(text)]);
  });

  it('is one for a text with Windows and with Unix line ends, and one file', async () => {
    const disk = folder();
    const store = disk.start();
    const ids = [textOf(1), `\r\n${textOf(1).replaceAll('\n', '\r\n')}\r\n`].map(store.idOf);
    await putAll(store, [textOf(1), `\r\n${textOf(1).replaceAll('\n', '\r\n')}\r\n`]);
    expect(ids).toEqual([itemIdOf(textOf(1)), itemIdOf(textOf(1))]);
    expect(disk.held.size).toBe(1);
  });

  it('that nothing has is refused with the closest three', async () => {
    const store = folder().start();
    expect(await found(store, 'i00000000be18')).toBe(
      [
        'unknown-item: No item "i00000000be18" is known: this build has none, and no text of an earlier call has that id.',
        `hint: the closest ones: i00000000be17 (Belt, Utility Belt), ${itemIdOf(SPARE)} (not worn, Kaom's Heart), ${itemIdOf(WORN)} (Ring 1, Storm Band). \`show\` with part \`items\` prints the id of every item, or give the item by \`text\``,
      ].join('\n'),
    );
    expect(await found(store, 'i00000000be18', BARE)).toContain(
      'hint: this build holds no item, or give the item by `text`',
    );
  });

  it('offers the texts of earlier calls too', async () => {
    const store = folder().start();
    await store.put(textOf(1));
    const id = itemIdOf(textOf(1));
    expect(await found(store, `${id}0`, BARE)).toContain(`${id} (a text of an earlier call)`);
  });
});

describe('a handle', () => {
  const listings =
    (asked: string[]): ItemSource =>
    async (id) => {
      await Promise.resolve();
      asked.push(id);
      switch (id) {
        case 'L0a1b2c3d4e':
          return { ok: true, game: 'poe2', text: textOf(7) };
        case 'L00000000a1':
          return { ok: true, game: 'poe1', text: textOf(8) };
        default:
          return { ok: false, code: 'unknown-handle', message: `No listing "${id}" is held.` };
      }
    };

  it('goes to its registered source, an unknown one or another case is refused', async () => {
    const asked: string[] = [];
    const store = folder().start();
    expect(await found(store, 'L0a1b2c3d4e')).toContain(
      'unknown-handle: "L0a1b2c3d4e" is no id of an item: an id begins with `i`, and its case counts.',
    );
    store.registerSource('L', listings(asked));
    expect(await found(store, 'L0a1b2c3d4e')).toBe(textOf(7));
    expect(await found(store, 'L0A1B2C3D4E')).toBe(
      'unknown-handle: No listing "L0A1B2C3D4E" is held.\nhint: none',
    );
    expect(await found(store, 'l0a1b2c3d4e')).toContain(
      'unknown-handle: "l0a1b2c3d4e" is no id of an item: an id begins with `i` or `L`, and its case counts.',
    );
    expect(asked).toEqual(['L0a1b2c3d4e', 'L0A1B2C3D4E']);
  });

  it('of an item of the other game is refused', async () => {
    const store = folder().start();
    store.registerSource('L', listings([]));
    expect(await found(store, 'L00000000a1')).toBe(
      'does-not-fit: "L00000000a1" is an item of poe1, this build is of poe2.\nhint: name an item of poe2',
    );
  });

  it('is not an own id in another case, which names the right one', async () => {
    const store = folder().start();
    const asked = itemIdOf(WORN).toUpperCase();
    expect(await found(store, asked)).toMatch(
      new RegExp(
        `^unknown-handle: .*\nhint: the closest ones: ${itemIdOf(WORN)} \\(Ring 1, Storm`,
        'u',
      ),
    );
    expect(await found(store, "Kaom's Heart")).toMatch(
      new RegExp(
        `^unknown-handle: .*\nhint: the closest ones: ${itemIdOf(SPARE)} \\(not worn`,
        'u',
      ),
    );
    expect(await found(store, '')).toContain('unknown-handle: "" is no id of an item');
  });

  it('gets no second source and none for the letter of the store', () => {
    const store = folder().start();
    store.registerSource('L', listings([]));
    for (const letter of ['L', 'i', '', 'Li', '1']) {
      expect(() => {
        store.registerSource(letter, listings([]));
      }, letter).toThrow('cannot get a source');
    }
  });
});

describe('a text that is put', () => {
  it('is refused when it is empty or over 16 kB of UTF-8, and nothing is written', async () => {
    const disk = folder();
    const store = disk.start();
    expect(await refusedPut(store, ' \r\n\t\n')).toBe('bad-arguments: The item text is empty.');
    expect(await refusedPut(store, 'ö'.repeat(8193))).toBe(
      'bad-arguments: The item text has 16386 bytes, an item has at most 16384.',
    );
    expect(disk.held.size).toBe(0);
    expect(await refusedPut(store, 'ö'.repeat(8192))).toBe('held');
  });

  it('is whole when it is written twice at once', async () => {
    const disk = folder();
    const store = disk.start();
    const [one, two] = await Promise.all([store.put(textOf(1)), store.put(textOf(1))]);
    expect(one).toEqual(two);
    expect([...disk.held.keys()]).toEqual([fileOf(textOf(1))]);
    expect(await found(disk.start(), itemIdOf(textOf(1)))).toBe(textOf(1));
  });

  it('is refused while the disk does not take it, and the next call tries again', async () => {
    const disk = folder();
    const store = disk.start();
    disk.failing.set(`replaceFile ${fileOf(textOf(1))}.tmp`, 'ENOSPC');
    expect(await refusedPut(store, textOf(1))).toBe(
      'file-unreadable: The item text cannot be held now: ENOSPC. Nothing was measured.',
    );
    expect(await found(store, itemIdOf(textOf(1)))).toContain('unknown-item');
    disk.failing.clear();
    expect(await refusedPut(store, textOf(1))).toBe('held');
    expect(await found(store, itemIdOf(textOf(1)))).toBe(textOf(1));
  });
});

describe('the folder', () => {
  it('that cannot be read still lets an id of the build answer', async () => {
    const disk = folder({ [fileOf(textOf(1))]: textOf(1) });
    disk.failing.set('listNames items', 'EACCES');
    const store = disk.start();
    expect(await found(store, itemIdOf(WORN))).toBe(WORN);
    expect(await found(store, itemIdOf(textOf(1)))).toContain(
      'and the texts of earlier calls cannot be read now: EACCES.',
    );
    disk.failing.clear();
    expect(await found(store, itemIdOf(textOf(1)))).toBe(textOf(1));
  });

  it('names a file whose hash is not its name, never uses it, and takes the text anew', async () => {
    const wrong = fileOf(textOf(1));
    const cut = fileOf(textOf(2));
    const disk = folder({
      [wrong]: textOf(9),
      [cut]: textOf(2).slice(0, 10),
      [`${fileOf(textOf(3))}.tmp`]: 'half',
      'readme.txt': 'mine',
    });
    const store = disk.start();
    expect(await store.broken()).toEqual([
      { file: wrong, reason: 'it holds another text than its name says' },
      { file: cut, reason: 'it holds another text than its name says' },
    ]);
    expect([...disk.held.keys()]).toEqual([wrong, cut, 'readme.txt']);
    expect(await found(store, itemIdOf(textOf(1)))).toContain(
      `unknown-item: The stored text of "${itemIdOf(textOf(1))}" is broken: it holds another text than its name says.`,
    );
    await store.put(textOf(1));
    expect(await found(store, itemIdOf(textOf(1)))).toBe(textOf(1));
    expect((await store.broken()).map(({ file }) => file)).toEqual([cut]);
  });

  it('names a file that changed behind the store', async () => {
    const disk = folder();
    const store = disk.start();
    await store.put(textOf(1));
    disk.held.set(fileOf(textOf(1)), { bytes: Buffer.from(textOf(2)), modifiedAtMs: 0 });
    expect(await found(store, itemIdOf(textOf(1)))).toContain('is broken');
    expect(await store.broken()).toHaveLength(1);
  });
});

describe('the 2,000 texts', () => {
  it('never lose one a live run uses', async () => {
    const disk = folder();
    const store = disk.start();
    const first = textsOf(0, 1500);
    const release = store.pin(first.map(store.idOf));
    await putAll(store, first);
    await putAll(store, textsOf(5000, 1500));
    const missing = first.filter((text) => !disk.held.has(fileOf(text)));
    expect(missing).toEqual([]);
    expect(disk.held.size).toBe(MAX_ITEMS);
    release();
    await putAll(store, textsOf(9000, 1));
    expect(disk.held.has(fileOf(textOf(0)))).toBe(false);
  });

  it('are more while every one is pinned: the new text is held too', async () => {
    const disk = folder();
    const store = disk.start();
    const all = textsOf(0, MAX_ITEMS);
    const release = store.pin(all.map(store.idOf));
    await putAll(store, [...all, textOf(5000)]);
    expect(MAX_ITEMS).toBe(2000);
    expect(disk.held.size).toBe(2001);
    expect(await found(store, itemIdOf(textOf(5000)))).toBe(textOf(5000));
    release();
    await store.put(textOf(5001));
    expect(disk.held.size).toBe(2000);
  });

  it('keep an id that two runs pinned until both let it go', async () => {
    const disk = folder(
      Object.fromEntries(textsOf(0, MAX_ITEMS).map((text) => [fileOf(text), text])),
    );
    const store = disk.start();
    const releases = [store.pin([itemIdOf(textOf(0))]), store.pin([itemIdOf(textOf(0))])];
    releases[0]?.();
    releases[0]?.();
    await store.put(textOf(5000));
    expect(disk.held.has(fileOf(textOf(0)))).toBe(true);
    expect(disk.held.has(fileOf(textOf(1)))).toBe(false);
    releases[1]?.();
    await store.put(textOf(5001));
    expect(disk.held.has(fileOf(textOf(0)))).toBe(false);
  });

  it('lose the longest unused first, and name one that does not go', async () => {
    const disk = folder(
      Object.fromEntries(textsOf(0, MAX_ITEMS).map((text) => [fileOf(text), text])),
    );
    const store = disk.start();
    await found(store, itemIdOf(textOf(0)));
    disk.failing.set(`removeFile ${fileOf(textOf(1))}`, 'EBUSY');
    expect(await refusedPut(store, textOf(5000))).toBe('held');
    expect(await store.broken()).toEqual([
      { file: fileOf(textOf(1)), reason: 'it cannot be removed: EBUSY' },
    ]);
    disk.failing.clear();
    await store.put(textOf(5001));
    expect(disk.held.size).toBe(2000);
    expect([0, 1, 2, 3].map((item) => disk.held.has(fileOf(textOf(item))))).toEqual([
      true,
      false,
      false,
      true,
    ]);
    expect(await store.broken()).toEqual([]);
  });
});

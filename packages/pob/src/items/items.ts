// The held item texts (Repository, S41 R5, R5a): one file per text under the hash of its content, at most 2,000 kept, and the door of every other kind of item id. One disk call at a time, so two writes never meet.
import { join } from 'node:path';
import type { Game, Result } from '@exile-workbench/contracts';
import type { Refusal } from '../answers/answer.ts';
import { plainText } from '../answers/value.ts';
import { ordinal } from '../builds/build-id.ts';
import type { BrokenBuildFile, BuildFiles } from '../builds/build-store.ts';
import type { BuildFileReader } from '../builds/read-build.ts';
import { closest } from '../config/closest.ts';
import type { BuildFacts } from '../engine/protocol.ts';
import { itemIdOf } from './item-id.ts';

/** R5: how many texts are kept. More only while live runs pin more. */
export const MAX_ITEMS = 2000;
/** R5: the longest text, in bytes of UTF-8. */
const MAX_ITEM_BYTES = 16_384;

const OFFERED = 3;

/** The letter of the ids this store owns itself. */
const OWN_LETTER = 'i';

/** What a source answers for one of its ids. */
type SourceAnswer =
  | { readonly ok: true; readonly game: Game; readonly text: string }
  | { readonly ok: false; readonly code: 'unknown-handle'; readonly message: string };

/** Gets the whole id as the caller wrote it, the letter included. An id it does not know is an answer, never a rejection. */
export type ItemSource = (id: string) => Promise<SourceAnswer>;

export type ItemStore = {
  readonly idOf: (text: string) => string;
  /** Holds a text and answers its id. Refused: an empty text, one over 16 kB, a disk that does not take it. */
  readonly put: (text: string) => Promise<Result<string, Refusal>>;
  /**
   * The text of an id: of an item of the build, else of a text of an earlier call, else what the source of its letter
   * answers. A held text names no game: whether it fits this one is PoB's to say.
   */
  readonly find: (
    id: string,
    build: { readonly facts: BuildFacts; readonly game: Game },
  ) => Promise<Result<string, Refusal>>;
  /** Gives the ids that begin with `letter` to `resolve`. A letter has one source. */
  readonly registerSource: (letter: string, resolve: ItemSource) => void;
  /**
   * Keeps these ids until the answered function is called. An id needs no text yet, so a run pins `idOf` of each text
   * BEFORE it puts the first one: another call can remove a text between its write and a later pin.
   */
  readonly pin: (ids: readonly string[]) => () => void;
  /** The files of the folder that give no text, or that could not be removed. */
  readonly broken: () => Promise<readonly BrokenBuildFile[]>;
};

type ItemStoreDeps = {
  /** `fileStamp` gives the order of the files after a start. */
  readonly files: BuildFiles & Pick<BuildFileReader, 'fileStamp'>;
  readonly dir: string;
};

type Refused = { readonly ok: false; readonly error: Refusal };

const refused = (code: Refusal['code'], message: string, hint: string): Refused => ({
  ok: false,
  error: { code, message, hint },
});

const reasonOf = (error: unknown): string => {
  const code = error instanceof Error && 'code' in error ? error.code : null;
  return typeof code === 'string' ? code : String(error);
};

const ITEM_FILE = /^(i[0-9a-f]{12})\.txt$/u;
const TEMP_FILE = /^i[0-9a-f]{12}\.txt\.tmp$/u;
const fileOf = (id: string): string => `${id}.txt`;

const ONE_ITEM = 'give the text of one item as the game or Path of Building copies it';
const GIVE_TEXT = 'or give the item by `text`';

/** An id a refusal offers, with the words a reader knows it by. */
type Offer = { readonly id: string; readonly name: string; readonly told: string };

const offersOf = ({ items, spareItems }: BuildFacts): readonly Offer[] =>
  [...items, ...spareItems].map(({ id, name, base, slot }) => {
    const known = plainText(name === '' ? base : name);
    return { id, name: known, told: `${id} (${slot ?? 'not worn'}, ${known})` };
  });

const offerHint = (asked: string, offers: readonly Offer[]): string => {
  const texts = offers.flatMap(({ id, name }) => [id, name]);
  const near = closest(asked, texts, texts.length).flatMap((text) =>
    offers.filter(({ id, name }) => id === text || name === text),
  );
  const told = [...new Set(near.map((offer) => offer.told))].slice(0, OFFERED);
  return told.length === 0
    ? `this build holds no item, ${GIVE_TEXT}`
    : `the closest ones: ${told.join(', ')}. \`show\` with part \`items\` prints the id of every item, ${GIVE_TEXT}`;
};

const sourceText = (answer: SourceAnswer, id: string, game: Game): Result<string, Refusal> => {
  if (!answer.ok) {
    const { code, message } = answer;
    return { ok: false, error: { code, message } };
  }
  return answer.game === game
    ? { ok: true, value: answer.text }
    : refused(
        'does-not-fit',
        `"${id}" is an item of ${answer.game}, this build is of ${game}.`,
        `name an item of ${game}`,
      );
};

class FolderItemStore implements ItemStore {
  readonly #deps: ItemStoreDeps;
  /** The longest unused first: a use moves an id to the end. After a start the order is that of the writes. */
  readonly #held = new Set<string>();
  readonly #broken = new Map<string, string>();
  readonly #sources = new Map<string, ItemSource>();
  /** How many live runs use an id. */
  readonly #pins = new Map<string, number>();
  #opened = false;
  #last: Promise<unknown> = Promise.resolve();

  constructor(deps: ItemStoreDeps) {
    this.#deps = deps;
  }

  readonly idOf: ItemStore['idOf'] = itemIdOf;

  readonly put: ItemStore['put'] = async (text) => {
    if (text.trim() === '') {
      return refused('bad-arguments', 'The item text is empty.', ONE_ITEM);
    }
    const bytes = new TextEncoder().encode(text);
    if (bytes.length > MAX_ITEM_BYTES) {
      const size = `${String(bytes.length)} bytes, an item has at most ${String(MAX_ITEM_BYTES)}`;
      return refused('bad-arguments', `The item text has ${size}.`, ONE_ITEM);
    }
    const id = itemIdOf(text);
    try {
      await this.#inTurn(async () => this.#write(id, bytes));
      return { ok: true, value: id };
    } catch (error) {
      return refused(
        'file-unreadable',
        `The item text cannot be held now: ${reasonOf(error)}. Nothing was measured.`,
        String.raw`try the same call again: the texts are files under pob\items in the data folder`,
      );
    }
  };

  readonly find: ItemStore['find'] = async (id, { facts, game }) => {
    const letter = id.slice(0, 1);
    const source = this.#sources.get(letter);
    if (source !== undefined) {
      return sourceText(await source(id), id, game);
    }
    const offers = offersOf(facts);
    if (letter !== OWN_LETTER) {
      const letters = [OWN_LETTER, ...this.#sources.keys()].map((each) => `\`${each}\``);
      return refused(
        'unknown-handle',
        `"${id}" is no id of an item: an id begins with ${letters.join(' or ')}, and its case counts.`,
        offerHint(id, offers),
      );
    }
    const own = [...facts.items, ...facts.spareItems].find((item) => item.id === id);
    return own === undefined ? this.#stored(id, offers) : { ok: true, value: own.text };
  };

  readonly registerSource: ItemStore['registerSource'] = (letter, resolve) => {
    if (!/^[A-Za-z]$/u.test(letter) || letter === OWN_LETTER || this.#sources.has(letter)) {
      throw new Error(`the letter "${letter}" of an item id cannot get a source`);
    }
    this.#sources.set(letter, resolve);
  };

  readonly pin: ItemStore['pin'] = (ids) => {
    const own = new Set(ids);
    for (const id of own) {
      this.#pins.set(id, (this.#pins.get(id) ?? 0) + 1);
    }
    return () => {
      for (const id of own) {
        const left = (this.#pins.get(id) ?? 0) - 1;
        if (left > 0) {
          this.#pins.set(id, left);
        } else {
          this.#pins.delete(id);
        }
      }
      // A second call takes nothing from another run.
      own.clear();
    };
  };

  readonly broken: ItemStore['broken'] = async () =>
    this.#inTurn(() => [...this.#broken].map(([file, reason]) => ({ file, reason })));

  async #stored(id: string, offers: readonly Offer[]): Promise<Result<string, Refusal>> {
    try {
      const text = await this.#inTurn(async () => this.#textOf(id));
      return text === null ? this.#unknown(id, offers) : { ok: true, value: text };
    } catch (error) {
      return refused(
        'unknown-item',
        `This build has no item "${id}", and the texts of earlier calls cannot be read now: ${reasonOf(error)}.`,
        offerHint(id, offers),
      );
    }
  }

  #unknown(id: string, offers: readonly Offer[]): Refused {
    const why = this.#broken.get(fileOf(id));
    const earlier = [...this.#held].map((held) => ({
      id: held,
      name: held,
      told: `${held} (a text of an earlier call)`,
    }));
    return refused(
      'unknown-item',
      why === undefined
        ? `No item "${id}" is known: this build has none, and no text of an earlier call has that id.`
        : `The stored text of "${id}" is broken: ${why}.`,
      offerHint(id, [...offers, ...earlier]),
    );
  }

  async #inTurn<T>(work: () => T | Promise<T>): Promise<T> {
    const run = this.#last.then(async () => {
      if (!this.#opened) {
        await this.#open();
      }
      return work();
    });
    this.#last = run.catch(() => undefined);
    return run;
  }

  // Once, at the first call. A folder that cannot be read fails that call, the next one tries again.
  async #open(): Promise<void> {
    const { files, dir } = this.#deps;
    await files.makeDir(dir);
    const found: { readonly id: string; readonly writtenMs: number }[] = [];
    for (const name of await files.listNames(dir)) {
      const id = ITEM_FILE.exec(name)?.[1];
      const writtenMs = id === undefined ? null : await this.#checked(id);
      if (id !== undefined && writtenMs !== null) {
        found.push({ id, writtenMs });
      }
      if (TEMP_FILE.test(name)) {
        await this.#remove(name);
      }
    }
    const oldestFirst = found.toSorted((a, b) =>
      a.writtenMs === b.writtenMs ? ordinal(a.id, b.id) : a.writtenMs - b.writtenMs,
    );
    for (const { id } of oldestFirst) {
      this.#held.add(id);
    }
    this.#opened = true;
  }

  /** When a file was written, null when it gives no text. */
  async #checked(id: string): Promise<number | null> {
    const { files, dir } = this.#deps;
    let writtenMs: number | null = null;
    try {
      const { modifiedAtMs } = await files.fileStamp(join(dir, fileOf(id)));
      writtenMs = (await this.#read(id)) === null ? null : modifiedAtMs;
    } catch (error) {
      this.#broken.set(fileOf(id), reasonOf(error));
    }
    return writtenMs;
  }

  async #textOf(id: string): Promise<string | null> {
    const text = this.#held.has(id) ? await this.#read(id) : null;
    if (text !== null) {
      this.#use(id);
    }
    return text;
  }

  /** Null = the file does not hold the text of its name, and is named in `broken`. */
  async #read(id: string): Promise<string | null> {
    const { files, dir } = this.#deps;
    const bytes = await files.readBytes(join(dir, fileOf(id)));
    // A byte that is no UTF-8 is read as another letter, so the hash is another one too. A BOM is a letter of the text.
    const text = new TextDecoder('utf-8', { ignoreBOM: true }).decode(bytes);
    if (itemIdOf(text) === id) {
      return text;
    }
    this.#held.delete(id);
    this.#broken.set(fileOf(id), 'it holds another text than its name says');
    return null;
  }

  async #write(id: string, bytes: Uint8Array): Promise<void> {
    const { files, dir } = this.#deps;
    const path = join(dir, fileOf(id));
    await files.writeBytes(`${path}.tmp`, bytes);
    await files.replaceFile(`${path}.tmp`, path);
    this.#broken.delete(fileOf(id));
    this.#use(id);
    await this.#dropUnused(id);
  }

  #use(id: string): void {
    this.#held.delete(id);
    this.#held.add(id);
  }

  // The text that was just written stays even when every other one is pinned: its caller was told that it is held.
  async #dropUnused(written: string): Promise<void> {
    const over = this.#held.size - MAX_ITEMS;
    if (over <= 0) {
      return;
    }
    const free = [...this.#held].filter((id) => id !== written && !this.#pins.has(id));
    for (const id of free.slice(0, over)) {
      if (await this.#remove(fileOf(id))) {
        this.#held.delete(id);
      }
    }
  }

  // A file that does not go fails no call: it is named, and the next write tries again.
  async #remove(file: string): Promise<boolean> {
    const { files, dir } = this.#deps;
    try {
      await files.removeFile(join(dir, file));
      this.#broken.delete(file);
      return true;
    } catch (error) {
      this.#broken.set(file, `it cannot be removed: ${reasonOf(error)}`);
    }
    return false;
  }
}

export const createItemStore = (deps: ItemStoreDeps): ItemStore => new FolderItemStore(deps);

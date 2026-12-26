// A Path of Building process that answers from what a real one answered before (Self-Initializing Fake): the first run asks the engine and keeps its
// answer, every later one reads it. An answer is found by everything that made it, so a changed engine file or PoB pin asks anew.
// Test code only: nothing in the package imports it. How the runs use it: docs/standard/tests.md, "The recorded engine".
import { join } from 'node:path';
import { serialize } from 'node:v8';
import { ordinal } from '../src/builds/build-id.ts';
import type { StartEngine } from '../src/engine/place.ts';
import type { EngineAnswer, FromEngine, ToEngine } from '../src/engine/protocol.ts';
import { sameOutputs } from '../src/engine/reference.ts';
import { bookOf, hashOf, hashOfFiles, isContractRun, type Book } from './answer-book.testkit.ts';

type EngineEvents = Parameters<StartEngine>[1];
type EngineProcess = ReturnType<StartEngine>;

/** PoB 1 gathers the modifiers of a sum by the passives in the order of a Lua table. `why` puts them in an order of its own. */
const isUnordered = (path: string): boolean => /\.groups\.\d+\.(?:lines|off)$/u.test(path);

/** The fields of an object, a list or a map by their names, null for any other value. */
const fieldsOf = (value: unknown, path: string): ReadonlyMap<unknown, unknown> | null => {
  if (Array.isArray(value) && isUnordered(path)) {
    const texts = value.map((each) => JSON.stringify(each)).toSorted(ordinal);
    return new Map(texts.entries());
  }
  if (value instanceof Map) {
    return value;
  }
  return typeof value === 'object' && value !== null ? new Map(Object.entries(value)) : null;
};

/** Where two answers differ first, null for equal ones. The order of a map says nothing, and numbers are equal within the margin. */
export const differenceAt = (a: unknown, b: unknown, path: string): string | null => {
  const [mine, theirs] = [fieldsOf(a, path), fieldsOf(b, path)];
  if (mine === null || theirs === null) {
    const isSame =
      Object.is(a, b) ||
      (typeof a === 'number' &&
        typeof b === 'number' &&
        sameOutputs(new Map([['', a]]), new Map([['', b]])));
    return isSame ? null : `${path}: ${String(a).slice(0, 200)}, then ${String(b).slice(0, 200)}`;
  }
  for (const name of new Set([...mine.keys(), ...theirs.keys()])) {
    const found = differenceAt(mine.get(name), theirs.get(name), `${path}.${String(name)}`);
    if (found !== null) {
      return found;
    }
  }
  return null;
};

/** The Lua file that has an engine load its build anew for each request. */
export const loadAnew = (): string => join(import.meta.dirname, 'load-anew.lua');

/** What hangs on the process and not on the request: how long PoB says it took, and the writes it refused since its start. */
export const ofRequest = (answer: EngineAnswer): EngineAnswer => {
  if (!answer.ok) {
    return { ...answer, printed: [] };
  }
  return 'writesRefused' in answer.value
    ? { ...answer, value: { ...answer.value, writesRefused: 0 } }
    : answer;
};

type Asked = { readonly key: string; readonly message: ToEngine };
/** What the answer of the product is held against, null = nothing: the partner had its share. */
type Compared = Asked & { readonly recorded: Promise<EngineAnswer> | null };

/**
 * How many answers of one process its partner gives in a contract run. Each is kept, so the next run compares as many more. Twelve
 * made the PoB leg after a changed .lua 576 s long, from 343 s.
 */
const PARTNER_ANSWERS = 4;

/** A whole run counts these lines. */
const NOT_COMPARED = 'pob contract: an answer was not compared';

/** Throws where an answer is not the kept one. Nobody knows which of the two is right, so none stays. */
export const checkKept = (
  book: Book,
  { key, message: { request } }: Asked,
  answer: EngineAnswer,
): void => {
  const kept = book.read(key);
  const found = kept === null ? null : differenceAt(ofRequest(kept), ofRequest(answer), request.op);
  if (found !== null) {
    book.drop(key);
    throw new Error(
      `Path of Building gives two answers to one request: ${found}. Fix: find in packages/pob/src/engine/lua what an earlier request left behind (held.lua puts a build back), or a list read in the order of a Lua table, which is another one in every process`,
    );
  }
};

/** An engine whose last printed line tells how it ended and what it was asked last, the text of its build left out. */
export const tellsItsEnd =
  (start: StartEngine): StartEngine =>
  (pob, events) => {
    let asked = 'nothing';
    const engine = start(pob, {
      ...events,
      onExit: (code) => {
        events.onPrinted(`the engine ended with ${String(code)}, asked last: ${asked}`);
        events.onExit(code);
      },
    });
    return {
      ...engine,
      send: (message) => {
        asked = JSON.stringify(message.request, (name, value: unknown) =>
          name === 'xml' ? undefined : value,
        ).slice(0, 500);
        engine.send(message);
      },
    };
  };

/** A real process, started by its first message, that gets each one once it is ready. */
class RealProcess {
  readonly #start: (events: EngineEvents) => EngineProcess;
  readonly #events: EngineEvents;
  readonly #ended = Promise.withResolvers<undefined>();
  #unsent: readonly ToEngine[] = [];
  #process: EngineProcess | null = null;
  #isReady = false;

  constructor(start: (events: EngineEvents) => EngineProcess, events: EngineEvents) {
    this.#start = start;
    this.#events = events;
  }

  get isStarted(): boolean {
    return this.#process !== null;
  }

  readonly send = (message: ToEngine): void => {
    this.#process ??= this.#start({
      ...this.#events,
      onMessage: (said) => {
        if ('ready' in said) {
          this.#isReady = true;
          this.#unsent.forEach(this.send);
          this.#unsent = [];
        } else {
          this.#events.onMessage(said);
        }
      },
      onExit: (code) => {
        this.#ended.resolve(undefined);
        this.#events.onExit(code);
      },
    });
    if (this.#isReady) {
      this.#process.send(message);
    } else {
      this.#unsent = [...this.#unsent, message];
    }
  };

  /** Resolves once the process is gone. */
  async end(): Promise<void> {
    if (this.#process !== null) {
      this.#process.kill();
      await this.#ended.promise;
    }
  }

  kill(): void {
    this.#process?.kill();
  }
}

/** The engine that loads each build anew, beside the product's in a contract run: it records what nobody recorded. */
class Partner {
  readonly #real: RealProcess;
  readonly #asked = new Map<number, PromiseWithResolvers<EngineAnswer>>();
  #left = PARTNER_ANSWERS;
  /** Not sent to it, and a part of what the next answer hangs on. */
  #missed: readonly ToEngine[] = [];

  constructor(start: (events: EngineEvents) => EngineProcess, onError: EngineEvents['onError']) {
    this.#real = new RealProcess(start, {
      onMessage: (message) => {
        if ('id' in message) {
          this.#asked.get(message.id)?.resolve(message.answer);
        }
      },
      onPrinted: () => undefined,
      onError,
      onExit: (code) => {
        for (const { reject } of this.#asked.values()) {
          reject(new Error(`the engine that loads anew ended with ${String(code)}`));
        }
      },
    });
  }

  /** Null once it gave its share. */
  ask(message: ToEngine): Promise<EngineAnswer> | null {
    if (this.#left === 0) {
      return null;
    }
    this.#left -= 1;
    this.#missed.forEach(this.#real.send);
    this.#missed = [];
    const asked = Promise.withResolvers<EngineAnswer>();
    // A process that ends rejects it, and its reader may be gone by then.
    asked.promise.catch(() => undefined);
    this.#asked.set(message.id, asked);
    this.#real.send(message);
    return asked.promise;
  }

  miss(message: ToEngine): void {
    this.#missed = [...this.#missed, message];
  }

  async end(): Promise<void> {
    await this.#real.end();
  }
}

/** One process: kept answers, and the real process behind them from the first request nobody asked before. */
class RecordedProcess {
  readonly #events: EngineEvents;
  readonly #book: Promise<Book>;
  readonly #asked = new Map<number, Compared>();
  readonly #real: RealProcess;
  readonly #partner: Partner;
  /**
   * Empty while an answer hangs on its request alone, as each one stands on its build as loaded. A test's own Lua may count the
   * requests, and an engine is spent after one PoB refused: from there on what was asked before is a part of the key.
   */
  #before: string;
  /** Answered from the book and a part of the key: the real process gets them first. */
  #owed: readonly ToEngine[] = [];
  #isEnded = false;

  constructor(
    start: Record<'product' | 'anew', (events: EngineEvents) => EngineProcess>,
    events: EngineEvents,
    { book, before }: { readonly book: Promise<Book>; readonly before: string },
  ) {
    this.#real = new RealProcess(isContractRun() ? start.product : start.anew, {
      ...events,
      onMessage: (message) => {
        this.#onReal(message).catch(this.#fail);
      },
      onExit: (code) => {
        // Who waits for the end of this engine is told once both are gone.
        this.#partner
          .end()
          .then(() => {
            events.onExit(code);
          })
          .catch(this.#fail);
      },
    });
    this.#partner = new Partner(start.anew, (error) => {
      this.#fail(error);
    });
    this.#events = events;
    this.#book = book;
    this.#before = before;
  }

  /** A new process is ready by itself. */
  begin(): this {
    this.#tell({ ready: true }).catch(this.#fail);
    return this;
  }

  readonly send = (message: ToEngine): void => {
    this.#answer(message).catch(this.#fail);
  };

  readonly kill = (): void => {
    this.#isEnded = true;
    if (this.#real.isStarted) {
      this.#real.kill();
    } else {
      queueMicrotask(() => {
        this.#events.onExit(null);
      });
    }
  };

  /** A pool only logs an error of a process: thrown past it, so vitest shows this one and no late timeout. */
  readonly #fail = (error: unknown): void => {
    const failure = error instanceof Error ? error : new Error(String(error));
    this.#events.onError(failure);
    this.kill();
    queueMicrotask(() => {
      throw failure;
    });
  };

  /** After the call that made it, as a message of a process comes, and never after the end. */
  async #tell(message: FromEngine): Promise<void> {
    await this.#book;
    if (!this.#isEnded) {
      this.#events.onMessage(message);
    }
  }

  async #answer(message: ToEngine): Promise<void> {
    const book = await this.#book;
    const key = hashOf([this.#before, serialize(message.request)]);
    if (isContractRun()) {
      const kept = book.read(key);
      const recorded = kept === null ? this.#partner.ask(message) : Promise.resolve(kept);
      if (this.#before !== '' && (kept !== null || recorded === null)) {
        this.#partner.miss(message);
      }
      this.#asked.set(message.id, { key, message, recorded });
      this.#real.send(message);
      return;
    }
    const isBehind = this.#before !== '' && this.#real.isStarted;
    const kept = isBehind || book.isNew(key) ? null : book.read(key);
    if (kept === null) {
      this.#owed.forEach(this.#real.send);
      this.#owed = [];
      this.#asked.set(message.id, { key, message, recorded: null });
      this.#real.send(message);
      return;
    }
    this.#wentOn(key, kept);
    if (this.#before !== '') {
      this.#owed = [...this.#owed, message];
    }
    await this.#tell({ id: message.id, answer: kept });
  }

  #wentOn(key: string, answer: EngineAnswer): void {
    if (this.#before !== '' || !answer.ok) {
      this.#before = hashOf([this.#before, key]);
    }
  }

  /** Holds the product's answer against the recorded one. It is never kept itself. */
  async #compare(book: Book, one: Compared, answer: EngineAnswer): Promise<void> {
    const recorded = await one.recorded;
    if (recorded === null) {
      process.stderr.write(`${NOT_COMPARED}\n`);
    } else {
      book.keep(one.key, recorded);
      checkKept({ ...book, read: () => recorded }, one, answer);
    }
  }

  async #onReal(message: FromEngine): Promise<void> {
    if ('ready' in message) {
      return;
    }
    const one = this.#asked.get(message.id);
    // Any other was answered from the book: it only brings the process to where it has to be.
    if (one !== undefined) {
      const { answer } = message;
      this.#asked.delete(message.id);
      const book = await this.#book;
      if (isContractRun()) {
        await this.#compare(book, one, answer);
      } else {
        checkKept(book, one, answer);
        book.keep(one.key, answer);
      }
      this.#wentOn(one.key, answer);
      this.#events.onMessage(message);
    }
  }
}

/** The engine of the product, and one that loads its build anew for each request. */
type Starts = Readonly<Record<'product' | 'anew', StartEngine>>;

/** `start` over a book. `before` = what an answer hangs on beside its request. */
export const overBook =
  (
    { product, anew }: Starts,
    kept: { readonly book: Promise<Book>; readonly before: string },
  ): StartEngine =>
  (pob, events) =>
    new RecordedProcess(
      {
        product: (real) => tellsItsEnd(product)(pob, real),
        anew: (real) => tellsItsEnd(anew)(pob, real),
      },
      events,
      kept,
    ).begin();

/**
 * An engine over the kept answers. `startWith` starts a real one with these Lua files after its own, `added` are its test's. An
 * engine of the product puts a loaded build back: what it did wrong there would be kept as the truth. So a kept answer always
 * comes from a build loaded anew, and the contract run asks the engine of the product and holds it against that.
 */
export const recordedStart =
  (
    startWith: (files: readonly string[]) => StartEngine,
    added: readonly string[] = [],
  ): StartEngine =>
  (pob, events) =>
    overBook(
      { product: startWith(added), anew: startWith([...added, loadAnew()]) },
      { book: bookOf(pob), before: added.length === 0 ? '' : hashOfFiles(added) },
    )(pob, events);

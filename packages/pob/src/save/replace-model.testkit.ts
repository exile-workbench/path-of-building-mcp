// One replace as a model: a folder in memory goes through a replace and the starts after it, the old bytes are looked for at every change, and at the end every file has to be in its place.
import {
  COPIES,
  MemoryDisk,
  type Moment,
  type Planted,
  RECORDS,
  saverOver,
} from './disk.testkit.ts';
import { sha256Of } from './records.ts';
import type { SaveOutcome } from './replace.ts';

const TARGET = 'D:\\Builds\\orb.xml';
const CAPTURED = `${TARGET}.ew-old`;
const OLD = 'the old bytes';
const NEW = 'the new text of the build';
const THEIRS = 'what another program wrote meanwhile';
const MOMENTS: readonly Moment[] = ['before', 'half', 'after'] as const;

const bytes = (text: string): Uint8Array => Buffer.from(text);
const REPLACING = {
  bytes: bytes(NEW),
  for: { buildId: 'b0123456789ab', ownerWords: null },
  seenHash: sha256Of(bytes(OLD)),
} as const;

/** How another program touches the file. The handle is one it opened before the save and kept. */
export const OTHERS = ['writes', 'replaces', 'removes', 'writes by a handle'] as const;
type Other = (typeof OTHERS)[number];
type Place = Pick<Planted, 'call' | 'moment'>;

// What a program writes by an old handle is kept while the captured file is still looked at, or gets its name back. After
// the last look the file goes, and a write into a file that is gone is lost with it: no disk call can see it.
const isLookedAtAfter = (calls: readonly string[], { call, moment }: Place): boolean =>
  calls
    .slice(moment === 'after' ? call + 1 : call)
    .some((line) => /^(?:readBytes|linkNoReplace) orb\.xml\.ew-old$/u.test(line));

// One folder through a replace and the starts after it. `losses` are the instants at which a promise did not hold.
export class Run {
  readonly disk: MemoryDisk = new MemoryDisk({ [TARGET]: OLD });
  readonly losses: string[] = [];
  readonly #handle = this.disk.openHandle(TARGET);
  /** Another program itself wrote over the one place of the old bytes: none of ours to keep. */
  #oldIsGone = false;
  #other: Other | null = null;
  #isSeen = false;

  constructor() {
    this.disk.onChange(() => {
      this.#look();
    });
  }

  /** The disk with this planted, until the next start. */
  async replace(planted: readonly Planted[]): Promise<readonly string[]> {
    this.disk.start(planted);
    const outcome = await saverOver(this.disk).replace(TARGET, REPLACING);
    const calls = [...this.disk.calls];
    if (planted.every(({ act }) => act.kind !== 'stop')) {
      this.#judgeAnswer(outcome);
    }
    return calls;
  }

  async finish(planted: readonly Planted[] = []): Promise<readonly string[]> {
    this.disk.start(planted);
    const saver = saverOver(this.disk);
    try {
      const { waiting, broken } = await saver.finishPending();
      if (planted.length === 0) {
        this.#expect([...waiting, ...broken].length === 0, 'the start finishes everything');
      }
    } catch (error) {
      this.#expect(planted.length > 0, `the start fails: ${String(error)}`);
    }
    return [...this.disk.calls];
  }

  other(how: Other, at: Place, calls: readonly string[]): () => void {
    return () => {
      this.#other = how;
      this.#isSeen = how !== 'writes by a handle' || isLookedAtAfter(calls, at);
      // It wrote over or took away the old file itself, under a name the file still had or had again. The captured name
      // is a second place only while it is another file than that.
      const isHandle = how === 'writes by a handle';
      const hit = isHandle ? this.#handle.text() : this.disk.text(TARGET);
      const isBeside =
        !isHandle && this.disk.text(CAPTURED) === OLD && !this.disk.isOneFile(TARGET, CAPTURED);
      this.#oldIsGone ||= hit === OLD && !isBeside && !this.#copies().includes(OLD);
      switch (how) {
        case 'writes': {
          this.disk.writeInto(TARGET, THEIRS);
          break;
        }
        case 'replaces': {
          this.disk.create(TARGET, THEIRS);
          break;
        }
        case 'removes': {
          this.disk.remove(TARGET);
          break;
        }
        case 'writes by a handle': {
          this.#handle.write(THEIRS);
        }
      }
    };
  }

  /** After a start that nothing disturbed: every file is in its place, and nothing is left to finish. */
  async judge(): Promise<readonly string[]> {
    const now = this.disk.text(TARGET);
    this.#expect(this.disk.text(CAPTURED) === null, 'no captured file is left');
    this.#expect(now !== null || this.#other === 'removes', 'the name is not empty');
    if (now === NEW) {
      const owner = await saverOver(this.disk).ownerOf(TARGET, bytes(now));
      this.#expect(this.#copies().includes(OLD) || this.#oldIsGone, 'a copy of the replaced file');
      this.#expect(owner === 'module', 'the new file is known as the own one');
    }
    if (this.#other !== null && this.#other !== 'removes' && this.#isSeen) {
      this.#expect([now, ...this.#copies()].includes(THEIRS), 'the bytes of the other program');
    }
    if (this.#other === 'writes' || this.#other === 'replaces') {
      this.#expect(now === THEIRS, 'the bytes of the other program keep the name');
    }
    const records = this.disk.paths().filter((path) => path.startsWith(RECORDS));
    const open = records.filter((path) => !(this.disk.text(path) ?? '').includes('"pending":null'));
    this.#expect(open.length === 0, 'no record waits');
    return this.losses;
  }

  // What the caller is told: whose bytes have the name, and where the old ones are.
  #judgeAnswer(outcome: SaveOutcome): void {
    const { kind, copy, beside } = { copy: null, beside: null, ...outcome };
    if (this.#other === null) {
      this.#expect((kind === 'saved') === (this.disk.text(TARGET) === NEW), 'the answer is true');
    }
    this.#expect(this.disk.text(CAPTURED) === null || beside === CAPTURED, 'beside is named');
    this.#expect(copy === null || this.disk.text(copy) !== null, 'the named copy is there');
    if (kind === 'saved') {
      this.#expect(copy !== null || beside !== null, 'the old bytes of a saved file are named');
    }
  }

  #look(): void {
    const places = [this.disk.text(TARGET), this.disk.text(CAPTURED), ...this.#copies()];
    this.#expect(places.includes(OLD) || this.#oldIsGone, 'the old bytes are whole somewhere');
    const halves = this.disk
      .paths()
      .filter((path) => path.endsWith('.xml'))
      .filter((path) => ![OLD, NEW, THEIRS].includes(this.disk.text(path) ?? ''));
    this.#expect(halves.length === 0, 'no .xml is half written');
  }

  #copies(): readonly (string | null)[] {
    return this.disk
      .paths()
      .filter((path) => path.startsWith(COPIES) && path.endsWith('.xml'))
      .map((path) => this.disk.text(path));
  }

  #expect(...[holds, promise]: readonly [holds: boolean, promise: string]): void {
    if (!holds) {
      this.losses.push(`${promise}, after ${this.disk.calls.at(-1) ?? 'the start'}`);
    }
  }
}

export class Sweep {
  readonly lost: string[] = [];
  #tried = 0;

  get tried(): number {
    return this.#tried;
  }

  /** Starts the run once more, with nothing in its way, and judges it. */
  async end(run: Run, name: string): Promise<readonly string[]> {
    const calls = await run.finish();
    const losses = await run.judge();
    this.#tried += 1;
    this.lost.push(...losses.map((loss) => `${name}: ${loss}`));
    return calls;
  }
}

// Both sides of every call; only a write has a middle.
export const placesOf = (calls: readonly string[]): readonly Place[] =>
  calls.flatMap((line, call) =>
    MOMENTS.filter((moment) => moment !== 'half' || line.startsWith('writeFlushed')).map(
      (moment) => ({ call, moment }),
    ),
  );

// The same instants behind a first one, each once: after a call is before the next.
export const instantsOf = (calls: readonly string[], from = 0): readonly Place[] =>
  placesOf(calls).filter(
    ({ call, moment }) => call >= from && (moment !== 'after' || call === calls.length - 1),
  );
export const nameOf = (calls: readonly string[], { call, moment, act }: Planted): string =>
  `${act.kind} ${moment} call ${String(call)} (${(calls[call] ?? '').replace(/ ew-.*/u, ' temp')})`;

export const STOP = { kind: 'stop' } as const;

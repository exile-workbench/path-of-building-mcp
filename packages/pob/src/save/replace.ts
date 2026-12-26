// A build file gets its name in one step or not at all, and an old file is never lost: captured under another name, copied, and only then gone. The record says at every moment what a start has to finish.
import { win32 } from 'node:path';
import { MAX_BUILD_BYTES } from '../builds/read-build.ts';
import { codeOf, reasonOf, removeIfPossible } from '../files/json-file.ts';
import {
  createPendingWork,
  type Finished,
  firstFree,
  type KeptCopy,
  linkIfFree,
  type OpenRecord,
  type PendingWork,
  type SaveDeps,
  tempName,
} from './pending.ts';
import {
  CAPTURED_END,
  createRecords,
  patiently,
  pathKey,
  type SaveRecord,
  type SaveRecords,
  sha256Of,
  type WrittenFor,
  writeWhole,
} from './records.ts';

type SaveStep =
  | 'an earlier replace'
  | 'the size'
  | 'the old file'
  | 'the temp file'
  | 'a link in the folder'
  | 'the record'
  | 'the capture'
  | 'the captured file'
  | 'the copy'
  | 'the name';

/** Where the old bytes are when they are not under the name. */
type OldBytes = {
  /** The copy in `copies\`. */
  readonly copy: string | null;
  /** The captured file, when it could not get its name back or go. The next start or save tries again. */
  readonly beside: string | null;
};

export type SaveOutcome =
  /** `unfinished`: the file is whole under its name, and this was not done after it. */
  | ({ readonly kind: 'saved'; readonly unfinished: string | null } & OldBytes)
  /** The file holds these bytes already: nothing was written. */
  | { readonly kind: 'same' }
  /** Only of `putNew`. */
  | { readonly kind: 'exists' }
  /** Another program wrote the file since it was read: its bytes stay. */
  | ({ readonly kind: 'changed' } & OldBytes)
  | ({ readonly kind: 'failed'; readonly step: SaveStep; readonly reason: string } & OldBytes);

type NewText = { readonly bytes: Uint8Array; readonly for: WrittenFor };

/** `seenHash`: of the bytes the file had when it was decided that it may go. */
export type ReplacingText = NewText & { readonly seenHash: string };

/** Its calls take their turn per file by themselves, so a caller never asks for that turn around them. */
export type Saver = {
  /** Writes a file that is not there yet. `target` is the real path `targetOf` gave. */
  readonly putNew: (target: string, text: NewText) => Promise<SaveOutcome>;
  /** Replaces a file that still holds the bytes it was judged by. */
  readonly replace: (target: string, text: ReplacingText) => Promise<SaveOutcome>;
  readonly finishPending: () => Promise<Finished>;
  /** Whose a file with these bytes is. */
  readonly ownerOf: (path: string, bytes: Uint8Array) => Promise<'module' | 'owner'>;
};

const NOWHERE: OldBytes = { copy: null, beside: null } as const;
const CHANGED = { kind: 'changed', ...NOWHERE } as const;
const TEMP = /^ew-[0-9a-f-]{36}\.tmp$/u;
/** No save takes so long: a younger one can be of another program that saves here now. */
const TEMP_LEFT_MS = 3_600_000;

/** How far a save came. */
class Swap {
  #step: SaveStep = 'the size';
  #kept: KeptCopy | null = null;

  get kept(): KeptCopy | null {
    return this.#kept;
  }

  at(step: SaveStep): void {
    this.#step = step;
  }

  keep(copy: KeptCopy): void {
    this.#kept = copy;
  }

  failed(error: unknown): Extract<SwapEnd, { kind: 'failed' }> {
    return { kind: 'failed', step: this.#step, reason: reasonOf(error) };
  }

  /** The file went away under the capture: another program took it. */
  isGone(error: unknown): boolean {
    return this.#step === 'the capture' && codeOf(error) === 'ENOENT';
  }
}

type SwapEnd =
  | { readonly kind: 'named' }
  | { readonly kind: 'changed' }
  | { readonly kind: 'failed'; readonly step: SaveStep; readonly reason: string };

const refusedAt = (swap: Swap, error: unknown): SaveOutcome => ({
  ...swap.failed(error),
  ...NOWHERE,
});

/** `isNamed`: the new file has the name, whatever the link that gave it answered. */
type Closed = { readonly isNamed: boolean; readonly unfinished: string | null };

const notClosed = (isNamed: Closed['isNamed'], error: unknown): Closed => ({
  isNamed,
  unfinished: `the record of this save is not complete: ${reasonOf(error)}`,
});

class FolderSaver implements Saver {
  readonly #deps: SaveDeps;
  readonly #records: SaveRecords;
  readonly #pending: PendingWork;
  /** The temp files of saves that run now. */
  readonly #temps = new Set<string>();

  constructor(deps: SaveDeps) {
    const { files, dataDir, wait } = deps;
    this.#deps = deps;
    this.#records = createRecords({ files, dir: win32.join(dataDir, 'pob', 'saves'), wait });
    this.#pending = createPendingWork(deps, this.#records);
  }

  readonly putNew: Saver['putNew'] = async (target, text) =>
    this.#guarded(target, text, async (swap) =>
      this.#withTemp(target, { bytes: text.bytes, swap }, async (temp) => {
        swap.at('the name');
        if (!(await linkIfFree(this.#deps.files, temp, target))) {
          return { kind: 'exists' };
        }
        return { kind: 'saved', unfinished: await this.#recordNew(target, text), ...NOWHERE };
      }),
    );

  readonly replace: Saver['replace'] = async (target, text) =>
    this.#guarded(target, text, async (swap, before) => {
      swap.at('the old file');
      const now = await this.#hashOf(target);
      if (now !== text.seenHash) {
        return CHANGED;
      }
      if (now === sha256Of(text.bytes)) {
        return { kind: 'same' };
      }
      return this.#withTemp(target, { bytes: text.bytes, swap }, async (temp) => {
        swap.at('the record');
        return this.#replaceBy(temp, await this.#begin(target, text, before), swap);
      });
    });

  readonly finishPending: Saver['finishPending'] = async () => this.#pending.finishPending();

  readonly ownerOf: Saver['ownerOf'] = async (path, bytes) => {
    const read = await this.#records.read(path);
    return read.kind === 'value' && read.value.saved?.sha256 === sha256Of(bytes)
      ? 'module'
      : 'owner';
  };

  // The turn of the file, an earlier replace of it ended, and a failure with its step.
  async #guarded(
    target: string,
    { bytes }: NewText,
    work: (swap: Swap, before: SaveRecord | null) => Promise<SaveOutcome>,
  ): Promise<SaveOutcome> {
    return this.#deps.inTurn(pathKey(target), async () => {
      const swap = new Swap();
      try {
        if (bytes.length > MAX_BUILD_BYTES) {
          throw new Error('the text is over 10 MB, and no file of that size is loaded again');
        }
        swap.at('an earlier replace');
        return await work(swap, await this.#pending.settled(target));
      } catch (error) {
        return refusedAt(swap, error);
      }
    });
  }

  // The whole text in the folder under a name nobody lists, and the proof that this folder can hold a link: a failure here has touched no file of anyone.
  async #withTemp(
    target: string,
    { bytes, swap }: { readonly bytes: Uint8Array; readonly swap: Swap },
    work: (temp: string) => Promise<SaveOutcome>,
  ): Promise<SaveOutcome> {
    const { files } = this.#deps;
    const dir = win32.dirname(target);
    const temp = win32.join(dir, tempName());
    const second = win32.join(dir, tempName());
    this.#temps.add(temp).add(second);
    try {
      swap.at('the temp file');
      await files.makeDir(dir);
      await this.#removeOldTemps(dir);
      await writeWhole(files, temp, bytes);
      swap.at('a link in the folder');
      await files.linkNoReplace(temp, second);
      await removeIfPossible(files, second);
      return await work(temp);
    } finally {
      await removeIfPossible(files, second);
      await removeIfPossible(files, temp);
      this.#temps.delete(temp);
      this.#temps.delete(second);
    }
  }

  async #begin(
    target: string,
    text: ReplacingText,
    before: SaveRecord | null,
  ): Promise<OpenRecord> {
    const { files } = this.#deps;
    const capturedAs = await firstFree(
      (count) => `${target}${CAPTURED_END}${count}`,
      async (name) => (await files.kind(name)) === 'absent',
    );
    const next = { ...text.for, sha256: sha256Of(text.bytes) };
    const pending = { capturedAs, sha256: text.seenHash, next };
    const record = { path: target, saved: before?.saved ?? null, pending };
    await this.#records.write(record);
    return record;
  }

  // The whole replace, its ends included.
  async #replaceBy(temp: string, record: OpenRecord, swap: Swap): Promise<SaveOutcome> {
    const end = await this.#swap(temp, record, swap);
    let copy = swap.kept;
    let closed: Closed = { isNamed: end.kind === 'named', unfinished: null };
    let beside: string | null = null;
    try {
      copy =
        end.kind === 'named'
          ? await this.#pending.retire(record, copy)
          : await this.#pending.settle(record, copy);
    } catch (error) {
      closed = { ...closed, unfinished: `the old file stays beside the name: ${reasonOf(error)}` };
      beside = record.pending.capturedAs;
    }
    if (beside === null) {
      closed = await this.#closed(record, closed);
    }
    const old = { copy: copy?.path ?? null, beside };
    return end.kind === 'named' || closed.isNamed
      ? { kind: 'saved', unfinished: closed.unfinished, ...old }
      : { ...end, ...old };
  }

  // The steps from the temp file to the new name. What it leaves behind is ended by its caller, whatever it answers.
  async #swap(temp: string, { path, pending }: OpenRecord, swap: Swap): Promise<SwapEnd> {
    const { files, wait } = this.#deps;
    try {
      swap.at('the capture');
      await patiently(wait, async () => files.replaceFile(path, pending.capturedAs));
      swap.at('the captured file');
      const bytes = await files.readBytes(pending.capturedAs);
      if (sha256Of(bytes) !== pending.sha256) {
        return { kind: 'changed' };
      }
      swap.at('the copy');
      swap.keep(await this.#pending.keepCopy(path, bytes));
      swap.at('the name');
      return (await linkIfFree(files, temp, path)) ? { kind: 'named' } : { kind: 'changed' };
    } catch (error) {
      return swap.isGone(error) ? { kind: 'changed' } : swap.failed(error);
    }
  }

  async #closed(record: OpenRecord, { isNamed }: Closed): Promise<Closed> {
    try {
      return { isNamed: (await this.#pending.close(record)) === 'named', unfinished: null };
    } catch (error) {
      return notClosed(isNamed, error);
    }
  }

  async #recordNew(path: string, text: NewText): Promise<string | null> {
    const next = { ...text.for, sha256: sha256Of(text.bytes) };
    try {
      const stamp = await this.#deps.files.fileStamp(path);
      await this.#records.write({ path, saved: { ...next, ...stamp }, pending: null });
      return null;
    } catch (error) {
      return `the file has no record and counts as the user's: ${reasonOf(error)}`;
    }
  }

  // Null when there is no file.
  async #hashOf(path: string): Promise<string | null> {
    const { files } = this.#deps;
    return (await files.kind(path)) === 'file' ? sha256Of(await files.readBytes(path)) : null;
  }

  async #isLeft(temp: string): Promise<boolean> {
    const { files, clock } = this.#deps;
    let ageMs = 0;
    try {
      ageMs = clock.nowMs() - (await files.fileStamp(temp)).modifiedAtMs;
    } catch {
      // Its own save took it away meanwhile.
    }
    return ageMs > TEMP_LEFT_MS;
  }

  // What a stop left here. A save of another file of this folder can run now, in this program or another: its temp files stay.
  async #removeOldTemps(dir: string): Promise<void> {
    const { files } = this.#deps;
    for (const name of await files.listNames(dir)) {
      const path = win32.join(dir, name);
      if (TEMP.test(name) && !this.#temps.has(path) && (await this.#isLeft(path))) {
        await removeIfPossible(files, path);
      }
    }
  }
}

export const createSaver = (deps: SaveDeps): Saver => new FolderSaver(deps);

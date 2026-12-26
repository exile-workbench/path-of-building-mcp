// What a save is asked and what it answers (S43 R24 to R31): the types of `save.ts` apart from its work, so a call can carry the saves.
import type { Result } from '@exile-workbench/contracts';
import type { Refusal } from '../answers/answer.ts';
import type { FileState, PobBuild } from '../builds/build.ts';
import type { Outputs } from '../engine/protocol.ts';
import type { Finished, SaveDeps } from './pending.ts';
import type { RewrittenLine } from './rewritten.ts';

/** What PoB rewrote on the way from the text the build began with, or why that is not known. */
export type RewrittenCheck =
  | { readonly kind: 'compared'; readonly lines: readonly RewrittenLine[] }
  | { readonly kind: 'not compared'; readonly why: string };

/** What a save needs of a measured build. The rest of it goes back to the caller as it came. */
type MeasuredText = {
  readonly measured: { readonly outputs: Outputs };
  /** The checkout that measured it. */
  readonly basis: { readonly commit: string };
};

export type SaveAsk<Read extends MeasuredText = MeasuredText> = {
  readonly build: PobBuild;
  readonly to: { readonly name: string } | { readonly file: string };
  /** The module's own file of this name may go. */
  readonly replace: 'module-file' | null;
  /** The user's own words that let this file go, whoever wrote it. */
  readonly ownerWords: string | null;
  /** Has an engine load the held text and reads it. Asked before anything is written. */
  readonly measure: () => Promise<Result<Read, Refusal>>;
};

/** What became of the file that stood there. */
export type OldFile =
  | { readonly kind: 'none' }
  /** It holds this text already: nothing was written. */
  | { readonly kind: 'same' }
  | {
      readonly kind: 'replaced';
      /** Every place that holds its bytes now. */
      readonly heldIn: readonly string[];
      /** Its notes against those of the new text. */
      readonly notes: 'all there' | 'left out' | 'not known';
    };

export type SavedBuild<Read extends MeasuredText = MeasuredText> = {
  /** The real path. */
  readonly path: string;
  /** Under its new name. */
  readonly build: PobBuild;
  readonly read: Read;
  /** Why the numbers of the text were held against nothing. Null = they were compared and are equal. */
  readonly notCompared: string | null;
  readonly old: OldFile;
  readonly rewritten: RewrittenCheck;
  /** False = it stands in the data folder, as the setting for the builds folder is empty (R24). */
  readonly isListedByPob: boolean;
  /** What was not done after the file had its name. */
  readonly unfinished: readonly string[];
};

export type SavesHeld = {
  /** The files with a record: the ones the module wrote last. */
  readonly records: number;
  /** Never cleaned by the module: they are the user's only way back. */
  readonly copies: { readonly files: number; readonly bytes: number };
  /** The records that gave nothing at the start, by the names of their files. */
  readonly broken: readonly string[];
};

export type BuildSaves = {
  readonly save: <Read extends MeasuredText>(
    ask: SaveAsk<Read>,
  ) => Promise<Result<SavedBuild<Read>, Refusal>>;
  /** Whether the file holds the bytes the module wrote last: then a change of it is the module's own (R31). */
  readonly isOwnWrite: (path: string) => Promise<boolean>;
  /** The files whose last save was of this build, each with its state now (R31). */
  readonly savesOf: (buildId: string) => Promise<readonly FileState[]>;
  /** What stands on the disk of the saves now. */
  readonly held: () => Promise<SavesHeld>;
  /** Once at the module's start, before the first save: ends what a stop left open and learns the saved files. */
  readonly start: () => Promise<Finished>;
};

/** What an export writes with. */
export type ExportDeps = Pick<SaveDeps, 'files' | 'dataDir' | 'wait' | 'inTurn'>;

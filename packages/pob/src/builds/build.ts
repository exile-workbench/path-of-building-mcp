// A held build, an immutable snapshot with an id (S40 R8, R11, D-S40-3), and the versions a PoB serves (R9).
import type { AgentBuildSiteAnswer, Game } from '@exile-workbench/contracts';
import type { Change, Lost, Outputs } from '../engine/protocol.ts';
import type { PointsAtLeast } from '../import/points.ts';

/** What one PoB checkout is and which files it takes, read once at the start (R2, R9). */
export type PobVersions = {
  readonly game: Game;
  readonly pobVersion: string;
  /** The full hash of the checkout. */
  readonly commit: string;
  /** The one `targetVersion` this PoB calculates, for example '3_0' or '0_1'. */
  readonly targetVersion: string;
  /** Every `treeVersion` it has a tree for, oldest first, for example '3_25'. */
  readonly treeVersions: readonly string[];
};

/** Where a build came from. A changed build names its parent, which stays as it was (R11). */
export type BuildSource =
  /** An absolute path, as the caller gave it. */
  | { readonly kind: 'file'; readonly path: string }
  | { readonly kind: 'code' }
  | { readonly kind: 'xml' }
  | { readonly kind: 'change'; readonly parent: string; readonly changes: readonly Change[] }
  /**
   * A character, from GGG's JSON. Its name stands nowhere here (S43 R6). `given` = the caller brought the JSON, so it can be
   * anybody's; absent = his account gave it, or it was imported before 24.12.2026.
   */
  | { readonly kind: 'import'; readonly given?: 'json' }
  /** `id` is the last part of the link's id: a longer one can hold its author's name. */
  | { readonly kind: 'link'; readonly site: AgentBuildSiteAnswer['site']; readonly id: string }
  /** A build of the daemon's ladder archive, as of the row's date. */
  | { readonly kind: 'ladder'; readonly asOf: string };

/** The file as it was at the load: another size or time later means it changed on disk (R12). */
export type FileStamp = { readonly sizeBytes: number; readonly modifiedAtMs: number };

/** Whether a file is still the one that was read or written. */
export type FileState =
  | { readonly state: 'no-file' | 'same' }
  | { readonly state: 'changed'; readonly path: string }
  | { readonly state: 'unreadable'; readonly path: string; readonly reason: string }
  /** A parent of this build is held no more, so its file is not known. */
  | { readonly state: 'parent-gone'; readonly parent: string };

/** The file a build came from, through its parents too, and the files it was saved to. */
export type FileNote = FileState & {
  /** The files whose last save was of this build and that hold something else now, or cannot be read (S43 R31). Absent = none. */
  readonly saved?: readonly Exclude<
    FileState,
    { readonly state: 'no-file' | 'same' | 'parent-gone' }
  >[];
};

/** The outputs of a build's first measurement, and the checkout that gave them (S41 R3). */
export type MeasuredOutputs = {
  /** The full hash of PoB's checkout, `PobVersions.commit`. */
  readonly pin: string;
  readonly outputs: Outputs;
};

/** An item an ancestor of the build named and PoB did not take: PoB's save drops it, so the build's own text says nothing of it (R11a). */
export type LostSince = Lost['items'][number] & {
  /** The item set it stood in, the passive tree for a jewel of the tree, by PoB's id. */
  readonly set: number;
  /** The id of the build whose load lost it. */
  readonly since: string;
};

export type PobBuild = {
  /** `b` and the first 12 hex digits of the SHA-256 over the canonical form of `xml` (R8). */
  readonly id: string;
  readonly game: Game;
  /** What a list shows, kept byte for byte. PoB never gets it. */
  readonly label: string;
  readonly source: BuildSource;
  /** The whole build as PoB's XML, Unicode text. */
  readonly xml: string;
  /** UTC epoch milliseconds. */
  readonly loadedAtMs: number;
  /** Null when `source` is no file. */
  readonly fileStamp: FileStamp | null;
  /** A character's import: the commit of the checkout that made it. A later measurement by another one moves `measured` alone. */
  readonly importedWith?: string;
  /** Null until the build was measured. */
  readonly measured: MeasuredOutputs | null;
  /** Absent = nothing is known to be lost. */
  readonly lost?: readonly LostSince[];
  /** The daemon imported this character by itself, or made this build of such an import (S40 R31): the next one takes its place. */
  readonly auto?: true;
  /** A character's build and those made of it by a change: the points it spent at the import (S45 R6). Absent for any other. */
  readonly pointsAtLeast?: PointsAtLeast;
};

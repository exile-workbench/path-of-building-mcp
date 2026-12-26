// What the log keeps of a held run (S41 R29).
import type { Game } from '@exile-workbench/contracts';

export type EndedRun = {
  readonly command: string;
  readonly game: Game;
  /** The commit of PoB's checkout. */
  readonly pin: string;
  readonly buildId: string;
  readonly tookMs: number;
  /** What was measured, one entry a row: its changes, as plain data. */
  readonly measured: readonly unknown[];
};

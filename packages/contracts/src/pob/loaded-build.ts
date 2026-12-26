// The loaded build (S48 R29, D-S48-15): what the last `load` of one of the user's own characters held, with no name in it.

export type LoadedBuild = {
  /** The ascendancy as PoB names it, the class while unascended. */
  readonly class: string;
  /** PoB's name of the active skill it measured, null when there is none. Never a DPS label. */
  readonly mainSkill: string | null;
  readonly level: number;
  /** As GGG sent it. Absent = it sent none. */
  readonly league?: string;
  /** Wall ms of the import. */
  readonly loadedAtMs: number;
};

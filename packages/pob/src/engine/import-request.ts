// What the engine request `import` takes, and what its answer holds beside a measured build (S43 R6).

/** Makes a new build of a character with PoB's own import. */
export type ImportRequest = {
  readonly op: 'import';
  /** The object PoB's import reads, as JSON text. */
  readonly character: string;
  /** The SHA-1 of the character's name, as PoB writes it into a build: the name itself goes into none. */
  readonly nameHash: string;
};

/** What of the character found a place in the new build. */
export type ImportFound = {
  /** Each item and jewel PoB put in a slot, by its `id` in the character. */
  readonly placed: readonly { readonly id: string; readonly slot: string }[];
  /** The names of the skills and supports PoB does not know. */
  readonly unknownGems: readonly string[];
  /** The active skills PoB made and counts for nothing, as one whose weapon is not worn: `group` is its `SkillGroup.position`, `reason` PoB's own words. */
  readonly unusable: readonly {
    readonly group: number;
    readonly skill: string;
    readonly reason: string;
  }[];
};

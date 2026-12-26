// The characters of a game (S48 R35, R36, D-S48-19): what a `load` of one of the user's hands on, and the list made of those and of the names the game's client log shows.
import type { LoadedBuild } from './loaded-build.ts';

/** One of the user's own characters, as its last `load` held it. */
export type LoadedCharacter = {
  /** As GGG spells it. */
  readonly name: string;
  /** Path of Building's export code of the held build. */
  readonly code: string;
  /** The class it was made with, `build.class` while unascended. */
  readonly baseClass: string;
  readonly build: LoadedBuild;
};

export type GameCharacter = {
  readonly name: string;
  /** The ascendancy, the class while unascended. */
  readonly class: string;
  readonly level: number;
  /** Wall ms of its last line in the client log or of its load, the later one. */
  readonly lastSeenAtMs: number;
  /** Absent = neither source named it. It can be old: the log names a league only in the answer of `/whois`. */
  readonly league?: string;
  /**
   * The build last loaded of it. Not null = the character is certainly the user's. Null = it was only SEEN in the
   * client log, which names party members in the same lines as the user: it can be somebody else's.
   */
  readonly build: {
    /** Path of Building's export code. */
    readonly code: string;
    /** PoB's name of the active skill, null when it is not known. */
    readonly mainSkill: string | null;
    /** Wall ms of the import. */
    readonly loadedAtMs: number;
  } | null;
};

// The characters of a game: what a `load` of one of the user's hands on, the list made of those and of the names the game's client log shows, and a ladder player of the store of met players.
import type { Game } from '../common/ids.ts';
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

/** Whom `load` asks the store of met players for, which a plugin keeps. */
export type PlayerAsk = { readonly game: Game; readonly account: string; readonly name: string };

/** What the store has of him. */
export type MetPlayer =
  | {
      readonly state: 'held';
      readonly league: string;
      /** Path of Building's export code of the newest state that has one. */
      readonly code: string;
      /** Wall ms that state is of. */
      readonly takenAtMs: number;
      /** Wall ms of a later state the store has no code of, null with none. */
      readonly changedAtMs: number | null;
    }
  | {
      /** Met, and no code of his is held. */
      readonly state: 'no-code';
      readonly metAtMs: number;
      /** Why, a whole sentence for the reader. */
      readonly reason: string;
      /** The code was asked for: the same call can find it a little later. */
      readonly isAsked: boolean;
    }
  | {
      readonly state: 'unknown';
      /** The characters the store has of that account, at most 500. */
      readonly names: readonly string[];
    };

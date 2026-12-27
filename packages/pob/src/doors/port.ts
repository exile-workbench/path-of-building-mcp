// The module's one way to characters, links and ladder builds (a port, its adapter is the daemon's pob module over the peer `agentDoors`).
import type {
  AgentBuildsAnswer,
  AgentBuildSiteAnswer,
  AgentBuildSiteQuery,
  AgentBuildSiteRefusal,
  AgentBuildsQuery,
  AgentCharacterAnswer,
  AgentCharacterPoe2Answer,
  AgentCharacterQuery,
  AgentCharactersAnswer,
  AgentCharactersQuery,
  Game,
} from '@exile-workbench/contracts';
import type { MetPlayer, PlayerAsk } from '@exile-workbench/contracts/pob';

/** The doors take an absent game for PoE1. Here it is said: a game is never guessed. */
type WithGame<Query> = Omit<Query, 'game'> & { readonly game: Game };

type CharacterAsk = WithGame<AgentCharacterQuery>;
type CharactersAsk = WithGame<AgentCharactersQuery>;

/** Why the daemon gave no answer: `daemon-refused` in its own words, `off` when the part that answers is not there. */
export type DoorRefusal = {
  readonly ok: false;
  readonly code: 'daemon-refused' | 'off';
  /** For the reader as it is. */
  readonly message: string;
  readonly retryAfterS?: number;
};

/**
 * A function of the port. An expected failure is a refusal. It rejects with the signal's reason once the signal is
 * aborted, and a request still queued is withdrawn unsent.
 */
type DoorCall<Ask, Answer> = (ask: Ask, signal: AbortSignal) => Promise<Answer>;

export type DoorsPort = {
  /** PoE2 has `game` in its answer, PoE1 has not: `'game' in answer` tells them apart. */
  readonly character: DoorCall<
    CharacterAsk,
    AgentCharacterAnswer | AgentCharacterPoe2Answer | DoorRefusal
  >;
  readonly characters: DoorCall<CharactersAsk, AgentCharactersAnswer | DoorRefusal>;
  readonly buildSite: DoorCall<AgentBuildSiteQuery, AgentBuildSiteAnswer | AgentBuildSiteRefusal>;
  readonly ladder: DoorCall<AgentBuildsQuery, AgentBuildsAnswer | DoorRefusal>;
  /** A player of the store of met players, null where no plugin keeps one. */
  readonly player: DoorCall<
    PlayerAsk,
    { readonly ok: true; readonly player: MetPlayer | null } | DoorRefusal
  >;
};

// One of his characters by its name (S43 R1, R2): the answer of the daemon's character door, when GGG gave it, and why there is none. The name stands in no source of a build.
import type {
  AgentCharacterAnswer,
  AgentCharacterPoe2Answer,
  Game,
  Result,
} from '@exile-workbench/contracts';
import type { Refusal } from '../answers/answer.ts';
import type { BuildSource } from '../builds/build.ts';
import { closest } from '../config/closest.ts';
import type { DoorRefusal, DoorsPort } from '../doors/port.ts';
import { doorRefusal, GAME_NAMES, timeText } from './door-words.ts';

export type CharacterArgs = {
  readonly character: string;
  readonly game: Game;
  /** Asks GGG now. Without it a repeat within five minutes costs none of the daemon's calls. */
  readonly fresh?: boolean;
};

export type FoundCharacter = {
  readonly game: Game;
  /** The door's whole answer, what `prepareCharacter` takes. */
  readonly answer: AgentCharacterAnswer | AgentCharacterPoe2Answer;
  readonly source: Extract<BuildSource, { readonly kind: 'import' }>;
  /** When GGG gave it. */
  readonly asOf: string;
  /** For the reader. None names the character. */
  readonly notes: readonly string[];
};

const NAMES_SHOWN = 5;

// The door's words in both games (`errors.notFound` of its two fixtures): all its refusals have one code.
const isUnknown = ({ message }: DoorRefusal): boolean => message.includes('character not found');

/** What his list says about a name GGG does not know. The list can cost one call of the allowance. */
const namesHint = async (
  { character, game }: CharacterArgs,
  port: Pick<DoorsPort, 'characters'>,
  signal: AbortSignal,
): Promise<string> => {
  const list = await port.characters({ game }, signal);
  if (!list.ok) {
    return `which names there are is not known, the list was not read: ${list.message}`;
  }
  const asOf = timeText(list.fetchedAt);
  if (list.characters.length === 0) {
    return `the account has no character in ${GAME_NAMES[game]}, as of ${asOf}`;
  }
  const names = closest(
    character,
    list.characters.map(({ name }) => name),
    NAMES_SHOWN,
  );
  return `the closest of the ${String(list.characters.length)} characters in ${GAME_NAMES[game]}, as of ${asOf}: ${names.join(', ')}. \`characters\` lists them all`;
};

const ageNote = ({ cached, ageMinutes, fetchedAt }: FoundCharacter['answer']): string =>
  cached
    ? `GGG gave this character at ${timeText(fetchedAt)}, ${String(ageMinutes)} minutes ago, and the daemon kept it: \`fresh\` asks GGG again`
    : `GGG gave this character now, at ${timeText(fetchedAt)}`;

export const fromCharacter = async (
  args: CharacterArgs,
  port: Pick<DoorsPort, 'character' | 'characters'>,
  signal: AbortSignal,
): Promise<Result<FoundCharacter, Refusal>> => {
  const { character, game, fresh } = args;
  const answer = await port.character(
    { name: character, game, ...(fresh === true ? { maxAgeMinutes: 0 } : {}) },
    signal,
  );
  if (!answer.ok) {
    return doorRefusal(answer, {
      what: 'The character was not read, nothing was loaded.',
      ...(isUnknown(answer) ? { hint: await namesHint(args, port, signal) } : {}),
    });
  }
  return {
    ok: true,
    value: {
      game,
      answer,
      source: { kind: 'import' },
      asOf: answer.fetchedAt,
      notes: [ageNote(answer)],
    },
  };
};

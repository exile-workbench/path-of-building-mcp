// The command `characters` (S43 R3): his characters of one game as GGG lists them. The account stands in no answer.
import { GameSchema } from '@exile-workbench/contracts';
import type { Game, Result } from '@exile-workbench/contracts';
import { z } from 'zod';
import type { Refusal } from '../answers/answer.ts';
import type { DoorsPort } from '../doors/port.ts';
import { doorRefusal, GAME_NAMES, timeText } from '../import/door-words.ts';
import { answer, command } from './command.ts';
import type { Answered, Command } from './command.ts';
import { pageArgument, pageOf } from './pages.ts';

type Doors = Pick<DoorsPort, 'characters'>;
type CharactersArgs = { readonly game: Game; readonly page?: number | undefined };

export const listCharacters = async (
  { game, page }: CharactersArgs,
  doors: Doors,
  signal: AbortSignal,
): Promise<Result<Answered, Refusal>> => {
  const list = await doors.characters({ game }, signal);
  if (!list.ok) {
    return doorRefusal(list, { what: 'The characters were not read.' });
  }
  const { characters, fetchedAt } = list;
  const asOf = timeText(fetchedAt);
  const title =
    characters.length === 0
      ? `GGG lists no character of ${GAME_NAMES[game]} on the account, as of ${asOf}`
      : `Characters of ${GAME_NAMES[game]}: ${String(characters.length)}, as of ${asOf}. \`load\` takes a name as \`character\``;
  const rows = characters.map(
    (each) => `- ${each.name}: ${each.class}, level ${String(each.level)}, ${each.league}`,
  );
  const shown = pageOf([title, ...rows], page, { name: 'characters' });
  return shown.ok ? answer(shown.value, '`page`', { game, as_of: fetchedAt, characters }) : shown;
};

export const charactersCommand: Command = command({
  name: 'characters',
  purpose:
    "Lists the user's characters of one game with class, level and league: use it when you need the exact name that `load` takes as `character`. It returns no items and no numbers. It can cost one of the 20 calls an hour the daemon may make for characters, a repeat within five minutes costs none.",
  args: z.strictObject({
    game: GameSchema.describe('The game. It is never guessed'),
    page: pageArgument(),
  }),
  run: async (args, { doors, signal }) => listCharacters(args, doors, signal),
});

// The command `state`: sets, shows or clears the standing state of a character. A file of its line keeps the text the state was taken from, so it stays through new imports and what-ifs and after the held build was removed.
import type { Result } from '@exile-workbench/contracts';
import { z } from 'zod';
import type { Refusal } from '../answers/answer.ts';
import { plainText } from '../answers/value.ts';
import type { PobBuild } from '../builds/build.ts';
import { characterLineOf } from '../lines/line-id.ts';
import { standingText } from '../lines/proposal.ts';
import { heldRows } from '../lines/standing.ts';
import { measure } from './ask-engine.ts';
import { answer, buildIdArgument, command, refuse } from './command.ts';
import type { Answered, Call, Command } from './command.ts';
import { lineFor, notReadOfLine } from './guide.ts';
import { foundBuild, stored } from './held-build.ts';

type StateArgs = {
  readonly id: string;
  readonly stateId: string | undefined;
  readonly clear: boolean;
};

type Source = Pick<PobBuild, 'id' | 'label' | 'xml'>;

const MORE = '`show` with the id of the build it was taken from';
const USE =
  'Each `load` that imports this character, by `character` or `character_json`, makes a second build with it, whatever is tried meanwhile, and says to use that one';

const dataOf = (id: string, state: Source | null) => ({
  build_id: id,
  state: state === null ? null : { build_id: state.id, label: state.label },
});

/** What it holds, read from the kept text: the build itself may be held no more. */
const rowsOf = async (
  { id, xml }: Source,
  game: PobBuild['game'],
  call: Call,
): Promise<Result<readonly string[], Refusal>> => {
  const measured = await measure({ id, game, xml }, [], call);
  return measured.ok
    ? { ok: true, value: heldRows({ facts: measured.value.facts, xml }) }
    : measured;
};

const shown = async (
  { id, label, game }: PobBuild,
  line: string,
  call: Call,
): Promise<Result<Answered, Refusal>> => {
  const found = await stored(async () => call.states.get(line));
  if (!found.ok) {
    return found;
  }
  const state = found.value;
  switch (state.kind) {
    case 'held': {
      const rows = await rowsOf(state.value, game, call);
      const from = standingText(state.value, call.clock.nowMs());
      return rows.ok
        ? answer(
            [`The standing state of the character of ${id} is that of ${from}`, USE, ...rows.value],
            MORE,
            dataOf(id, state.value),
          )
        : rows;
    }
    case 'none':
      return answer(
        [
          `No standing state is set for the character of ${id} "${label}": \`state\` with \`state_build_id\` sets one`,
        ],
        MORE,
        dataOf(id, null),
      );
    case 'broken':
    case 'unreadable':
      return notReadOfLine(state, {
        what: `the character of ${id} has a standing state`,
        writes: '`state` with `state_build_id`',
      });
  }
};

/** The build the state is taken from: one of the same character, and no bare import. */
const sourceOf = async (
  stateId: string,
  { build: { id, game }, line }: { readonly build: PobBuild; readonly line: string },
  call: Call,
): Promise<Result<PobBuild, Refusal>> => {
  const found = await foundBuild(stateId, call);
  if (!found.ok) {
    return found;
  }
  const source = found.value;
  if (source.game !== game) {
    return refuse(
      'bad-arguments',
      `Build ${id} is of ${game} and ${stateId} of ${source.game}: no state goes from one game to the other. Nothing was set.`,
    );
  }
  if (source.source.kind === 'import') {
    return refuse(
      'bad-arguments',
      `Build ${stateId} is a character as it came, it carries no state. Nothing was set.`,
      'put the config, the main skill, the weapon sets and the flasks right with `change`, and set the state of the build it answers',
    );
  }
  const own = await lineFor(source, call);
  if (!own.ok) {
    return own;
  }
  return own.value === line
    ? { ok: true, value: source }
    : refuse(
        'bad-arguments',
        `Build ${stateId} is not known as one of the character of ${id}: a state of one character is never set for another. Nothing was set.`,
        `\`carry\` with \`build_id\` ${id} and \`from_build_id\` ${stateId} makes a build of this character with that state: set the state of that one`,
      );
};

const setState = async (
  {
    build,
    line,
    stateId,
  }: { readonly build: PobBuild; readonly line: string } & {
    readonly stateId: string;
  },
  call: Call,
): Promise<Result<Answered, Refusal>> => {
  const { id, game } = build;
  const source = await sourceOf(stateId, { build, line }, call);
  if (!source.ok) {
    return source;
  }
  const rows = await rowsOf(source.value, game, call);
  if (!rows.ok) {
    return rows;
  }
  const set = await stored(async () => call.states.set(line, source.value));
  if (!set.ok) {
    return set;
  }
  return set.value.ok
    ? answer(
        [
          `The standing state of the character of ${id} is now that of ${stateId} "${plainText(source.value.label)}"`,
          USE,
          'It stays also when that build is held no more. What a later import has no place for is named there',
          ...rows.value,
        ],
        MORE,
        dataOf(id, source.value),
      )
    : set.value;
};

const stateOf = async (
  { id, stateId, clear }: StateArgs,
  call: Call,
): Promise<Result<Answered, Refusal>> => {
  if (clear && stateId !== undefined) {
    return refuse('bad-arguments', '`clear` stands alone, nothing was changed.');
  }
  const found = await foundBuild(id, call);
  if (!found.ok) {
    return found;
  }
  const build = found.value;
  const line = await lineFor(build, call);
  if (!line.ok) {
    return line;
  }
  if (characterLineOf(build) !== line.value) {
    return refuse(
      'bad-arguments',
      `Build ${id} is of no character of the game, its text names none: a standing state is given to the later imports of a character, and no \`load\` would give this one to anything. Nothing was changed.`,
      'take the id a `load` with `character` answered. `carry` puts the state of one build into another once',
    );
  }
  if (clear) {
    const cleared = await stored(async () => call.states.clear(line.value));
    return cleared.ok
      ? answer([`The character of ${id} has no standing state now`], MORE, dataOf(id, null))
      : cleared;
  }
  return stateId === undefined
    ? shown(build, line.value, call)
    : setState({ build, line: line.value, stateId }, call);
};

export const stateCommand: Command = command({
  name: 'state',
  purpose:
    "Sets, shows or clears the standing state of a character: use it once, as soon as a build of the character has the config, main skill, weapon sets, flasks and skill choices he plays with. GGG gives none of these, so from then on every `load` of that character makes a second build with this state and says to use it, whatever was tried in between. With `build_id` alone it shows the state. It changes no build, and one character's state is never set for another.",
  args: z.strictObject({
    build_id: buildIdArgument().describe('The id of any held build of the character'),
    state_build_id: buildIdArgument()
      .optional()
      .describe(
        'The held build of the same character whose state it is. It can be `build_id` itself',
      ),
    clear: z.boolean().optional().describe('true = the character has no standing state any more'),
  }),
  run: async ({ build_id: id, state_build_id: stateId, clear }, call) =>
    stateOf({ id, stateId, clear: clear === true }, call),
});

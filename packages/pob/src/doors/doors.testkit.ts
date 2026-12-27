// The fake doors: the port over the contract's recorded answers, or over a test's own answers in order. A test reads what each door was asked. Test code only.
import { readFixture } from '@exile-workbench/config/testing';
import {
  AgentBuildsAnswerSchema,
  AgentBuildSiteAnswerSchema,
  AgentCharacterAnswerSchema,
  AgentCharacterPoe2AnswerSchema,
  AgentCharactersAnswerSchema,
  parseJson,
  withoutComment,
} from '@exile-workbench/contracts';
import { z } from 'zod';
import type { Refusal } from '../answers/answer.ts';
import type { DoorRefusal, DoorsPort } from './port.ts';

type Door = keyof DoorsPort;
type AskOf<D extends Door> = Parameters<DoorsPort[D]>[0];
type AnswerOf<D extends Door> = Awaited<ReturnType<DoorsPort[D]>>;

const CHARACTER = { poe1: 'agent-character.json', poe2: 'agent-character-poe2.json' } as const;

const MembersSchema = z.record(z.string(), z.unknown());

/** The member `name` of a recorded file, its comment dropped, parsed by the contract's own schema. */
export const recorded = <T>(file: string, name: string, schema: z.ZodType<T>): T => {
  const read = parseJson(
    readFixture(`packages/contracts/fixtures/agent/${file}`),
    MembersSchema,
    file,
  );
  if (!read.ok) {
    throw new Error(`the fake doors: ${file} is no JSON object`);
  }
  return schema.parse(withoutComment(read.value[name]));
};

/** The refusals a recorded file names, in the daemon's words, by their names there. */
export const recordedRefusals = (file: string): ReadonlyMap<string, DoorRefusal> => {
  const BodySchema = z.object({ error: z.string(), retryAfterSec: z.number().optional() });
  const errors = recorded(file, 'errors', z.record(z.string(), z.object({ body: BodySchema })));
  return new Map(
    Object.entries(errors).map(([name, { body }]) => [
      name,
      {
        ok: false,
        code: 'daemon-refused',
        message: body.error,
        ...(body.retryAfterSec === undefined ? {} : { retryAfterS: body.retryAfterSec }),
      },
    ]),
  );
};

// The file writes `body` as a pointer to the character it recorded from GGG.
const poe2Character = (): AnswerOf<'character'> =>
  AgentCharacterPoe2AnswerSchema.parse({
    ...recorded(CHARACTER.poe2, 'response', MembersSchema),
    body: recorded(CHARACTER.poe2, 'upstream', MembersSchema)['character'],
  });

const RECORDED: { readonly [D in Door]: (ask: AskOf<D>) => AnswerOf<D> } = {
  character: ({ game }) =>
    game === 'poe1'
      ? recorded(CHARACTER.poe1, 'response', AgentCharacterAnswerSchema)
      : poe2Character(),
  characters: ({ game }) => recorded(CHARACTER[game], 'listResponse', AgentCharactersAnswerSchema),
  buildSite: () => recorded('agent-build-site.json', 'response', AgentBuildSiteAnswerSchema),
  // The one recorded ask for a single character with its code.
  ladder: () => recorded('agent-builds.json', 'accountResponse', AgentBuildsAnswerSchema),
  player: () => ({ ok: true, player: null }),
} as const;

const untilGone = async (signal: AbortSignal): Promise<never> =>
  new Promise((_resolve, reject) => {
    signal.addEventListener('abort', () => {
      reject(signal.reason instanceof Error ? signal.reason : new Error('aborted'));
    });
  });

type Script = { readonly [D in Door]?: readonly AnswerOf<D>[] };

export type FakeDoors = {
  readonly port: DoorsPort;
  /** Each call in order: the door and what it was asked. */
  readonly asked: readonly (readonly [Door, unknown])[];
};

/**
 * A door `script` names gives its answers in order. With none left a call stays open until its caller is gone, then
 * rejects with his reason as the port says. Every other door gives its recorded answer.
 */
export const fakeDoors = (script: Script = {}): FakeDoors => {
  const asked: (readonly [Door, unknown])[] = [];
  const door =
    <Ask, Answer>(name: Door, played: readonly Answer[] | undefined, play: (ask: Ask) => Answer) =>
    async (ask: Ask, signal: AbortSignal): Promise<Answer> => {
      signal.throwIfAborted();
      const at = asked.filter(([each]) => each === name).length;
      asked.push([name, ask]);
      return played === undefined ? play(ask) : (played[at] ?? untilGone(signal));
    };
  return {
    asked,
    port: {
      character: door('character', script.character, RECORDED.character),
      characters: door('characters', script.characters, RECORDED.characters),
      buildSite: door('buildSite', script.buildSite, RECORDED.buildSite),
      ladder: door('ladder', script.ladder, RECORDED.ladder),
      player: door('player', script.player, RECORDED.player),
    },
  };
};

type Outcome = { readonly ok: true } | { readonly ok: false; readonly error: Refusal };

/** A refusal as its reader meets it. */
export const refusalText = (outcome: Outcome): string =>
  outcome.ok
    ? 'no refusal'
    : `${outcome.error.code}: ${outcome.error.message}\nhint: ${outcome.error.hint ?? 'none'}`;

export const nobodyLeaves = (): AbortSignal => new AbortController().signal;

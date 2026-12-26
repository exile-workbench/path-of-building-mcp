// @layer unit
// A character by its name and the list of his characters (S43 R1 to R3, AC9) over the recorded answers of the daemon's doors.
import {
  AgentCharacterAnswerSchema,
  AgentCharactersAnswerSchema,
} from '@exile-workbench/contracts';
import type { AgentCharacterAnswer, AgentCharactersAnswer } from '@exile-workbench/contracts';
import { describe, expect, it } from 'vitest';
import { charactersCommand, listCharacters } from '../commands/characters.ts';
import type { DoorRefusal } from '../doors/port.ts';
import { fromCharacter } from './character.ts';
import {
  nobodyLeaves,
  fakeDoors,
  recorded,
  recordedRefusals,
  refusalText,
} from '../doors/doors.testkit.ts';

const FILE = 'agent-character.json';
const answered = (): AgentCharacterAnswer => recorded(FILE, 'response', AgentCharacterAnswerSchema);
const listed = (): AgentCharactersAnswer =>
  recorded(FILE, 'listResponse', AgentCharactersAnswerSchema);
const asked = { character: 'Character2', game: 'poe1' } as const;

const refusalOf = (name: string, file = FILE): DoorRefusal => {
  const refusal = recordedRefusals(file).get(name);
  if (refusal === undefined) {
    throw new Error(`the recorded file has no refusal ${name}`);
  }
  return refusal;
};

describe('a character by name', () => {
  it('asks the port alone and prints its refusal with the wait', async () => {
    const names = ['cap', 'budget', 'profilePrivate', 'sessionRefused', 'partial'] as const;
    const doors = fakeDoors({ character: names.map((name) => refusalOf(name)) });
    const texts: string[] = [];
    while (texts.length < names.length) {
      texts.push(refusalText(await fromCharacter(asked, doors.port, nobodyLeaves())));
    }
    const said = 'daemon-refused: The character was not read, nothing was loaded. The answer was:';
    expect(texts).toEqual([
      `${said} agent cap\nhint: wait 3600 s, then give the same call again`,
      `${said} budget\nhint: wait 120 s, then give the same call again`,
      `${said} profile private\nhint: none`,
      `${said} trade session refused (401)\nhint: none`,
      `${said} egress: character answered 500: {"error":{"code":1,"message":"Internal error"}}\nhint: none`,
    ]);
    expect(doors.asked).toEqual(
      names.map(() => ['character', { name: 'Character2', game: 'poe1' }]),
    );
  });

  it('prints every refusal of the PoE2 door in its own words', async () => {
    const refusals = [...recordedRefusals('agent-character-poe2.json')].flatMap(([name, each]) =>
      name === 'notFound' ? [] : [each],
    );
    const { port } = fakeDoors({ character: refusals });
    const poe2 = { ...asked, game: 'poe2' } as const;
    expect(refusals.length).toBeGreaterThan(5);
    for (const { message } of refusals) {
      expect(refusalText(await fromCharacter(poe2, port, nobodyLeaves()))).toContain(
        `The answer was: ${message}\n`,
      );
    }
  });

  it('answers off as the port does when the agent module is off', async () => {
    const off = { ok: false, code: 'off', message: 'the agent module is off' } as const;
    const { port } = fakeDoors({ character: [off] });
    expect(refusalText(await fromCharacter(asked, port, nobodyLeaves()))).toBe(
      'off: The character was not read, nothing was loaded. The answer was: the agent module is off\nhint: none',
    );
  });

  it('gives the answer whole, its date, and a source that names nobody', async () => {
    const doors = fakeDoors({
      character: [answered(), { ...answered(), cached: true, ageMinutes: 3 }],
    });
    const now = await fromCharacter({ ...asked, fresh: true }, doors.port, nobodyLeaves());
    const kept = await fromCharacter({ ...asked, fresh: false }, doors.port, nobodyLeaves());
    expect(now).toEqual({
      ok: true,
      value: {
        game: 'poe1',
        answer: answered(),
        source: { kind: 'import' },
        asOf: '2026-09-17T08:00:00.000Z',
        notes: ['GGG gave this character now, at 2026-09-17 08:00 UTC'],
      },
    });
    expect(kept).toMatchObject({
      value: {
        notes: [
          'GGG gave this character at 2026-09-17 08:00 UTC, 3 minutes ago, and the daemon kept it: `fresh` asks GGG again',
        ],
      },
    });
    expect(doors.asked).toEqual([
      ['character', { name: 'Character2', game: 'poe1', maxAgeMinutes: 0 }],
      ['character', { name: 'Character2', game: 'poe1' }],
    ]);
  });

  it('names the closest characters for a name GGG does not know', async () => {
    const doors = fakeDoors({ character: [refusalOf('notFound')], characters: [listed()] });
    const misspelt = { ...asked, character: 'caracter3' } as const;
    const text = refusalText(await fromCharacter(misspelt, doors.port, nobodyLeaves()));
    expect(text).toMatch(
      /^daemon-refused: .* The answer was: character not found\nhint: the closest of the \d+ characters in Path of Exile 1, as of 2026-09-17 08:00 UTC: Character3, .*`characters` lists them all$/u,
    );
    expect(text).not.toContain('Account1');
    expect(doors.asked.map(([door]) => door)).toEqual(['character', 'characters']);
  });

  it('says that the account has no character, or that the list was not read', async () => {
    const unknown = refusalOf('notFound', 'agent-character-poe2.json');
    const { port } = fakeDoors({
      character: [unknown, unknown],
      characters: [{ ...listed(), characters: [] }, refusalOf('cap')],
    });
    const poe2 = { ...asked, game: 'poe2' } as const;
    expect(refusalText(await fromCharacter(poe2, port, nobodyLeaves()))).toContain(
      'hint: the account has no character in Path of Exile 2, as of 2026-09-17 08:00 UTC',
    );
    expect(refusalText(await fromCharacter(poe2, port, nobodyLeaves()))).toContain(
      'hint: which names there are is not known, the list was not read: agent cap',
    );
  });

  it('ends with the reason of a caller who leaves, in the first call and in the second', async () => {
    const doors = fakeDoors({ character: [refusalOf('notFound')], characters: [] });
    const leaves = new AbortController();
    const second = fromCharacter(asked, doors.port, leaves.signal);
    const first = fromCharacter(asked, fakeDoors({ character: [] }).port, leaves.signal);
    await expect.poll(() => doors.asked.length).toBe(2);
    leaves.abort(new Error('the caller is gone'));
    await expect(second).rejects.toThrow('the caller is gone');
    await expect(first).rejects.toThrow('the caller is gone');
  });
});

describe('the command characters', () => {
  it('lists name, class, level and league, and no account', async () => {
    const { port } = fakeDoors({ characters: [listed()] });
    const list = await listCharacters({ game: 'poe1' }, port, nobodyLeaves());
    expect(list).toMatchObject({
      ok: true,
      value: {
        data: { game: 'poe1', as_of: '2026-09-17T08:00:00.000Z', characters: listed().characters },
      },
    });
    const text = list.ok ? list.value.text : '';
    expect(text).toContain('as of 2026-09-17 08:00 UTC. `load` takes a name as `character`\n');
    expect(text).toContain('\n- Character2: Chieftain, level 100, Allflame');
    expect(JSON.stringify(list)).not.toContain('Account1');
  });

  it('says that the list is empty, and refuses in the words of the daemon', async () => {
    const { port } = fakeDoors({
      characters: [{ ...listed(), characters: [] }, refusalOf('budget')],
    });
    expect(await listCharacters({ game: 'poe2' }, port, nobodyLeaves())).toMatchObject({
      value: {
        text: 'GGG lists no character of Path of Exile 2 on the account, as of 2026-09-17 08:00 UTC',
      },
    });
    expect(refusalText(await listCharacters({ game: 'poe2' }, port, nobodyLeaves()))).toBe(
      'daemon-refused: The characters were not read. The answer was: budget\nhint: wait 120 s, then give the same call again',
    );
  });

  it('never guesses the game', () => {
    const { misfit } = charactersCommand;
    expect(misfit({})?.refusal).toMatchObject({ code: 'bad-arguments' });
    expect(misfit({ game: 'poe2' })).toBeNull();
  });
});

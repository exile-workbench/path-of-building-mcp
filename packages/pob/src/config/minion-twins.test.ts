// @layer module. The options that say for the minion what another says for the player, against PoB's own file, and the words for an option nothing reads.
import { describe, expect, it } from 'vitest';
import { corpusState } from '../answers/answers.testkit.ts';
import type { BuildFacts } from '../engine/protocol.ts';
import { HIS_FACTS } from '../engine/squire-facts.testkit.ts';
import { MINION_TWINS, unreadOptionsText } from './minion-twins.ts';
import { readPob } from './pob-files.testkit.ts';

/** What PoB writes for each option: the text of its row, up to the next one. */
const rowsOfPob = (): ReadonlyMap<string, string> =>
  new Map(
    readPob('poe2', 'Modules/ConfigOptions.lua')
      .split('{ var = "')
      .slice(1)
      .map((row) => [row.slice(0, row.indexOf('"')), row] as const),
  );

const factsReading = (config: readonly string[], his: readonly string[] = []): BuildFacts => {
  const { facts } = corpusState('p2-made-two-sets');
  return {
    ...facts,
    config: { ...facts.config, read: config },
    squire: { ...HIS_FACTS, read: his },
  };
};

const UNREAD =
  'Nothing in this build reads the config option multiplierRage, so no value of it moves a number';

it('a twin writes into the minion the modifier its option writes into the player', () => {
  const rows = rowsOfPob();
  const apart = Object.entries(MINION_TWINS).filter(([player, minion]) => {
    const [, name] = /modList:NewMod\("([^"]+)"/u.exec(rows.get(player) ?? '') ?? [];
    return (
      name === undefined ||
      !(rows.get(minion) ?? '').includes(
        `"MinionModifier", "LIST", { mod = modLib.createMod("${name}"`,
      )
    );
  });
  expect(apart).toEqual([]);
});

describe('an option nothing in the build reads', () => {
  it('is told so, with the one of the minion where that is read', () => {
    expect(
      unreadOptionsText(['multiplierRage'], [factsReading([], ['multiplierMinionRage'])]),
    ).toBe(`${UNREAD}. The one read for the minion is multiplierMinionRage`);
    expect(unreadOptionsText(['multiplierRage'], [factsReading([])])).toBe(UNREAD);
    expect(unreadOptionsText(['conditionEnemyShocked'], [factsReading([])])).toBe(
      UNREAD.replace('multiplierRage', 'conditionEnemyShocked'),
    );
  });

  it('is no answer once a side reads one of them, or with no option', () => {
    const [none, one] = [factsReading([]), factsReading(['multiplierRage'])];
    expect(unreadOptionsText(['multiplierRage'], [none, one])).toBeNull();
    expect(unreadOptionsText(['conditionLowLife', 'multiplierRage'], [one])).toBeNull();
    expect(unreadOptionsText([], [none])).toBeNull();
  });
});

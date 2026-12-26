// @layer unit. S40 R11b, AC56: what PoB counted when it saved the file against what it counts now, told by `load` alone.
import { describe, expect, it } from 'vitest';
import { corpusState, mainSkill } from '../answers/answers.testkit.ts';
import type { BuildFacts } from '../engine/protocol.ts';
import { bench, stagedFacts, twoSetsWorld, xmlOf } from './commands.testkit.ts';

const { outputs, versions } = corpusState('p2-made-two-sets');
const HITS = [
  'PhysicalMaximumHitTaken',
  'FireMaximumHitTaken',
  'ColdMaximumHitTaken',
  'LightningMaximumHitTaken',
  'ChaosMaximumHitTaken',
] as const;
const NAMES = ['CombinedDPS', 'TotalEHP', 'Life', 'Mana', 'EnergyShield', ...HITS] as const;
const now = (name: string): number => Number(outputs.get(name));

type Saved = Readonly<Record<string, number | string>>;
const agreeing = (): Saved => Object.fromEntries(NAMES.map((name) => [name, now(name)]));

/** The text as PoB saves it: its numbers are children of `Build`. */
const savedXml = (stats: Saved): string =>
  xmlOf('poe2').replace(/(<Build [^>]*)\/>/u, (_, open: string) => {
    const rows = Object.entries(stats).map(
      ([name, value]) => `<PlayerStat stat="${name}" value="${String(value)}"/>`,
    );
    return `${open}>${rows.join('')}</Build>`;
  });

const loadText = async (
  stats: Saved,
  facts: Partial<BuildFacts> = {},
  stage?: string,
): Promise<string> =>
  bench({ world: twoSetsWorld(facts) }).text('load', {
    xml: savedXml(stats),
    ...(stage === undefined ? {} : { stage }),
  });

const BLOCK = 'Path of Building counted other numbers when it saved this';

describe('the numbers the file was saved with', () => {
  it('are told beside the fresh ones where they differ by more than 1 %', async () => {
    const text = await loadText({
      ...agreeing(),
      ...{ CombinedDPS: 406_505.512_569_12, TotalEHP: now('TotalEHP') * 1.005 },
      ...{ Mana: now('Mana') * 1.02, PhysicalMaximumHitTaken: 7 },
    });
    const block = text.slice(text.indexOf(BLOCK)).split('\n\n', 1)[0] ?? '';
    expect(block.split('\n').map((row) => row.replace(/, now .*/u, ', now'))).toEqual([
      `${BLOCK} build:`,
      '- Lightning Arrow, everything the skill does per second: 406,506, now',
      expect.stringMatching(/^- Mana: [\d.,]+, now$/u),
      '- Smallest of the biggest hits survived: 7, now',
      `Why it can be: another version of Path of Building counts a skill otherwise, or the file was changed by hand. The numbers of this answer are those of version ${versions.pobVersion}`,
    ]);
    expect(text.split('406,506')).toHaveLength(2);
  });

  it('are no word when all agree, when the file has none and when its skill is another one', async () => {
    const other = { ...agreeing(), CombinedDPS: 5 };
    const lost = {
      ...{ gems: [], items: [], elsewhere: [] },
      mainSkill: { name: 'Ice Shot', known: true },
    };
    expect(await loadText(other)).toContain(BLOCK);
    expect(await loadText(agreeing())).not.toContain(BLOCK);
    expect(await loadText({})).not.toContain(BLOCK);
    expect(await loadText({ Life: 'nan' })).not.toContain(BLOCK);
    expect(await loadText(other, { lost })).not.toContain(BLOCK);
  });

  it('hold the damage of one use where PoB saves no figure per second', async () => {
    const facts = { mainSkill: mainSkill('Comet', { showsAverage: true }) };
    expect(await loadText({ AverageDamage: now('AverageDamage') }, facts)).not.toContain(BLOCK);
    expect(await loadText({ AverageDamage: 5 }, facts)).toContain(
      '- Comet, damage of one use, hits alone: 5, now ',
    );
  });

  it('compare an infinite hit, and name what the load left out as one more reason', async () => {
    const hits = Object.fromEntries(HITS.map((name) => [name, 'inf']));
    const lost = { ...{ gems: ['Bogus'], items: [], elsewhere: [] }, mainSkill: null };
    const text = await loadText({ ...agreeing(), ...hits }, { lost });
    expect(text).toContain('- Smallest of the biggest hits survived: infinite, now ');
    expect(text).toContain('or what the load left out counted then');
  });

  it('are those of the saved sets, not of the stage the load goes to', async () => {
    const text = await loadText({ Life: 5 }, stagedFacts(), 'Late');
    expect(text).toMatch(
      /saved this build, on the sets it was saved on \(held as b[0-9a-f]{12}\), not on this stage:/u,
    );
  });
});

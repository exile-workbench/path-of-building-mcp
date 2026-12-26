// The four builds whose whole text is kept under fixtures/golden/. Outputs, warnings, titles, flasks, gem counts and config come from the corpus; the enemy's level, the minion's name and the ids are set by hand. Test code only.
import { readFixture } from '@exile-workbench/config/testing';
import type { PobBuild } from '../builds/build.ts';
import type { BuildFacts, FlaskSlot } from '../engine/protocol.ts';
import { buildOf, corpusState, gem, group, mainSkill, sets } from './answers.testkit.ts';
import type { CorpusState } from './answers.testkit.ts';

type GoldenState = CorpusState & { readonly build: PobBuild };

type Over = { readonly build: Partial<PobBuild>; readonly facts: Partial<BuildFacts> };

const golden = (state: CorpusState, { build, facts }: Over): GoldenState => ({
  ...state,
  facts: { ...state.facts, ...facts },
  build: buildOf(state.game, build),
});

const on = (slot: string, name: string): FlaskSlot => ({ slot, kind: 'flask', name, on: true });

const TYPED_MODS = [
  '620% more ignite magnitude',
  'Cat Charm',
  '100% increased critical hit chance',
  '30% increased skill speed',
  '15% increased movement speed',
] as const;

const flameblast = (): GoldenState => {
  const state = corpusState('p2-flameblast');
  const { passives, config } = state.facts;
  return golden(state, {
    build: { id: 'b5f0a11ce2b01', label: 'Flameblast Gemling' },
    facts: {
      mainSkill: mainSkill('Flameblast', { stages: 10, weaponSet: 1, showsAverage: true }),
      passives: { ...passives, unknown: Array.from({ length: 14 }, (_, at) => 60_000 + at) },
      config: {
        ...config,
        customMods: [{ title: 'Default', enabled: true, text: TYPED_MODS.join('\n') }],
      },
      enemy: { level: 85, boss: 'Pinnacle' },
    },
  });
};

const twoSets = (): GoldenState =>
  golden(corpusState('p2-made-two-sets'), {
    build: {
      id: 'b2a77e0c91d34',
      label: 'made two sets',
      source: { kind: 'file', path: String.raw`C:\Builds\made two sets.xml` },
    },
    facts: {
      flasks: [{ slot: 'Charm 1', kind: 'charm', name: 'Staunching Charm', on: false }],
      enemy: { level: 85, boss: 'Pinnacle' },
    },
  });

const STAGES = [
  'Entering maps',
  'Early game',
  'Mid game',
  'Optional Clear setup',
  'Endgame Optional',
  'Pcharge Stack',
  'Uber Pcharge',
] as const;

const winterOrb = (): GoldenState => {
  const state = corpusState('p1-ci-winter-orb');
  const stage = sets(STAGES.length, ...STAGES);
  return golden(state, {
    build: { id: 'b91c3d5e7f001', label: 'CI Winter Orb' },
    facts: {
      sets: { trees: stage, items: stage, skills: stage, config: stage },
      mainSkill: mainSkill('Winter Orb', { part: 'Channelling', stages: 11 }),
      skillGroups: [group([gem('Winter Orb', 5)], 'marked')],
      config: {
        ...state.facts.config,
        input: new Map<string, string | number | boolean>([
          ['conditionEnemyShocked', true],
          ['conditionEnemyChilledEffect', 30],
          ['conditionEnemyFrozen', true],
          ['conditionEnemyUnnerved', true],
          ['conditionEnemyChilled', true],
          ['usePowerCharges', true],
          ['enemyIsBoss', 'Boss'],
        ]),
      },
      flasks: [
        on('Flask 1', "Rumi's Concoction, Granite Flask"),
        on('Flask 2', "Alchemist's Quicksilver Flask of Incision"),
        on('Flask 3', 'Stormblood, Topaz Flask'),
        on('Flask 4', "Brewer's Silver Flask of the Owl"),
        on('Flask 5', 'Dying Sun, Ruby Flask'),
      ],
      enemy: { level: 83, boss: 'Boss' },
    },
  });
};

/** The corpus build's own titles: PoB's colour codes inside, one `{link}` mark per stage. */
export const spectreSets = (items: number): BuildFacts['sets'] => ({
  trees: sets(2, '^2LvLing lvl 92 ^1Trigger wand {1}^2^1', '^2Early lvl 92 ^5+1 Spectre {2}'),
  items: sets(items, '^2Early 6L Rare {1}', '^2Early 6L ^5+1 Spectre {2}'),
  skills: sets(2, '^2Early Rare 6 link {1}', '^2Early ^5+1 Spectre {2}'),
  config: sets(2, '^2Early {1}', '^2Early {2}'),
});

const spectre = (): GoldenState => {
  const state = corpusState('p1-spectre', 'main skill Raise Spectre');
  return golden(state, {
    build: { id: 'b77aa0e4c1d20', label: 'Spectre starter' },
    facts: {
      sets: spectreSets(2),
      mainSkill: mainSkill('Raise Spectre', { minion: 'Frostbearer' }),
      skillGroups: [
        group([gem('Raise Spectre', 25)], 'marked'),
        group([gem('Raise Zombie', 8)], 'marked'),
      ],
      config: { ...state.facts.config, input: new Map([['conditionEnemyColdExposure', true]]) },
      flasks: [on('Flask 3', "Rumi's Concoction, Granite Flask")],
    },
  });
};

/** By the corpus id, which is the golden file's name too. */
export const goldenStates = (): Readonly<Record<string, GoldenState>> => ({
  'p2-flameblast': flameblast(),
  'p2-made-two-sets': twoSets(),
  'p1-ci-winter-orb': winterOrb(),
  'p1-spectre': spectre(),
});

export const goldenText = (id: string): string =>
  readFixture(`packages/pob/src/answers/fixtures/golden/${id}.txt`);

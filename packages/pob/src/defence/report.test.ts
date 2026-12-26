// @layer unit
// The defence report on the corpus builds: what binds, the layers of each game, caps, ailments, a hit he names, two states side by side (S43 R44 to R50).
import { describe, expect, it } from 'vitest';
import { CORPUS, corpusState as readState } from '../answers/answers.testkit.ts';
import type { CorpusState } from '../answers/answers.testkit.ts';
import { headlineOf } from '../answers/headline.ts';
import type { PobValue } from '../engine/protocol.ts';
import type { Hit } from './max-hits.ts';
import { defenceOf, defenceText } from './report.ts';
import type { Defence } from './report.ts';

const reportOf = ({ game, outputs, facts }: CorpusState, hit?: Hit): Defence =>
  defenceOf(game, outputs, hit === undefined ? { facts } : { facts, hit });

const linesOf = (state: CorpusState, hit?: Hit): readonly string[] =>
  defenceText(reportOf(state, hit)).split('\n');

/** The one line that starts with these words, without its dash. */
const lineOf = (state: CorpusState, start: string, hit?: Hit): string | undefined =>
  linesOf(state, hit)
    .map((line) => line.replace(/^- /u, ''))
    .find((line) => line.startsWith(start));

const withOutputs = (
  state: CorpusState,
  over: Readonly<Record<string, PobValue>>,
): CorpusState => ({ ...state, outputs: new Map([...state.outputs, ...Object.entries(over)]) });

const lacking = (state: CorpusState, ...names: readonly string[]): CorpusState => ({
  ...state,
  outputs: new Map([...state.outputs].filter(([name]) => !names.includes(name))),
});

const MAX_HITS = ['Physical', 'Fire', 'Cold', 'Lightning', 'Chaos'].map(
  (type) => `${type}MaximumHitTaken`,
);

// Read once: each state is whole and never changed by a test.
const STATES = [...CORPUS.poe1, ...CORPUS.poe2, 'p2-made-stages'].map((id) => ({
  id,
  state: readState(id),
}));

const corpusState = (id: string, caseId?: string): CorpusState =>
  (caseId === undefined ? STATES.find((each) => each.id === id)?.state : undefined) ??
  readState(id, caseId);

describe('the binding max hit', () => {
  it.each([
    [
      'p2-flameblast',
      'physical 9,132\nNext: lightning 15,847\nThen: fire 26,568, cold 32,261\nImmune: chaos\n',
    ],
    [
      'p2-made-two-sets',
      'lightning 1,366\nNext: physical and fire 1,639 each\nThen: cold 1,672, chaos 1,821\n',
    ],
    [
      'p1-ci-winter-orb',
      'physical 22,839\nNext: cold 62,541\nThen: lightning 78,176, fire 97,721\nImmune: chaos\n',
    ],
  ])('leads, then the next, equal types together, infinite as immune: %s', (id, lead) => {
    const text = defenceText(reportOf(corpusState(id)));

    expect(text.slice(0, 17 + lead.length)).toBe(`Binding max hit: ${lead}`);
  });

  it('is two types when both are the lowest', () => {
    const state = withOutputs(corpusState('p2-made-two-sets'), { ColdMaximumHitTaken: 1366 });

    expect(linesOf(state).slice(0, 2)).toEqual([
      'Binding max hit: cold and lightning 1,366 each',
      'Next: physical and fire 1,639 each',
    ]);
  });

  it('is none for a character immune to every type', () => {
    const immune = Object.fromEntries(MAX_HITS.map((name) => [name, Infinity]));
    const lines = linesOf(withOutputs(corpusState('p1-vortex'), immune));

    expect(lines[0]).toBe('Binding max hit: none, immune to every type of hit at this config');
    expect(lines.join('\n')).not.toMatch(/^Next|^Then/mu);
  });

  it('is not sure while one type is not computed', () => {
    const lines = linesOf(lacking(corpusState('p2-made-two-sets'), 'FireMaximumHitTaken'));

    expect(lines.slice(0, 3)).toEqual([
      'Binding max hit: lightning 1,366',
      'Max hit not computed here: fire, so the binding one can be among them',
      'Next: physical 1,639',
    ]);
  });

  it('that is no number is told in words', () => {
    const state = corpusState('p1-vortex');
    const below = withOutputs(state, { ColdMaximumHitTaken: -Infinity });

    expect(linesOf(lacking(state, ...MAX_HITS))[0]).toBe('Binding max hit: unknown');
    expect(linesOf(below)[0]).toBe('Binding max hit: cold minus infinite');
  });

  it('names what PoB counts beyond the pool, and an enemy whose damage the config changes', () => {
    const pool =
      'Counted in them beyond the whole pool (ward, an aegis, a guard skill, an ally or life loss held back): ';

    expect(lineOf(corpusState('p1-perforate'), pool)).toBe(
      `${pool}physical and fire and cold and lightning 6,517 against 5,064, chaos 6,414 against 4,961`,
    );
    expect(lineOf(corpusState('p1-vortex'), pool)).toBeUndefined();
    expect(lineOf(corpusState('p1-ci-winter-orb'), 'Counted in them, this enemy')).toBe(
      "Counted in them, this enemy's damage as curses and other states of the config set it: physical and fire and cold and lightning at 90%",
    );
  });
});

describe('the pools', () => {
  it('of Chaos Inoculation lead with the energy shield, life is 1', () => {
    const lines = linesOf(corpusState('p1-ci-winter-orb'));
    const from = lines.indexOf('Pools:') + 1;

    expect(lines.slice(from, from + 4)).toEqual([
      '- Lives mostly on energy shield. Whole pool against physical damage: 11,051',
      '- Energy shield: 11,050, loses 409 per second, leech and recharge not counted',
      '- Life: 1, fixed at 1 by Chaos Inoculation',
      '- Effective hit pool: 158,048, average over hits of the configured enemy, avoidance and mitigation counted, it says nothing of one big hit',
    ]);
  });

  it('show mana only when it takes damage', () => {
    expect(lineOf(corpusState('p2-flameblast'), 'Mana:')).toBe(
      'Mana: 9,032, takes 100% of the damage before life',
    );
    expect(lineOf(corpusState('p1-vortex'), 'Mana:')).toBeUndefined();
    expect(lineOf(corpusState('p1-vortex'), 'None of:')).toContain('mana that takes damage');
  });

  it.each([
    ['p2-made-two-sets', 'Runic ward', 'Runic ward: 900'],
    ['p1-vortex', 'Ward', 'Ward: 900, not in the whole pool'],
  ])('show the ward of the game: %s', (id, label, row) => {
    const state = corpusState(id);
    const unknown = lacking(state, 'Ward');

    expect(lineOf(withOutputs(state, { Ward: 900 }), `${label}:`)).toBe(row);
    expect(lineOf(state, 'None of:')).toContain(label.toLowerCase());
    expect(lineOf(unknown, `${label}:`)).toBe(`${label}: not computed here`);
    expect(lineOf(unknown, 'None of:')).not.toContain(label.toLowerCase());
  });

  it('say which damage goes past the energy shield', () => {
    const state = withOutputs(corpusState('p1-vortex'), { PhysicalEnergyShieldBypass: 30 });

    expect(lineOf(corpusState('p1-vortex'), 'Energy shield:')).toBe(
      'Energy shield: 1,611, 100% of chaos damage goes past it',
    );
    expect(lineOf(state, 'Energy shield:')).toBe(
      'Energy shield: 1,611, 30% of physical damage goes past it, 100% of chaos damage goes past it',
    );
  });
});

describe('the layers', () => {
  it("are those of the build's game only", () => {
    const poe2 = defenceText(reportOf(corpusState('p2-made-two-sets')));
    const none = defenceText(reportOf(corpusState('p2-flameblast')));
    const poe1 = defenceText(reportOf(corpusState('p1-spectre')));

    expect(poe2).toContain('- Deflection rating: 353\n- Chance to deflect: 3%');
    expect(poe2).toContain('- Spirit: 112\n- Spirit left unreserved: 82');
    expect(none).toMatch(/None of: .*deflection/u);
    expect(none).toContain('- Spirit: 50\n');
    expect(`${poe2}${none}`).not.toMatch(/suppress|dodge|\btraps?\b|\bmines?\b|boss/iu);
    expect(poe1).toContain('- Spell suppression chance: 10%');
    for (const id of CORPUS.poe1) {
      expect(defenceText(reportOf(corpusState(id)))).not.toMatch(/deflect|spirit/iu);
    }
  });

  it('the build has none of stand in one line, one PoB did not compute does not', () => {
    const state = corpusState('p1-vortex');
    const unknown = lacking(state, 'EffectiveSpellBlockChance');

    expect(linesOf(state).at(-1)).toBe(
      'None of: ward, mana that takes damage, spell suppression, attack dodge, spell dodge, spell block',
    );
    expect(linesOf(unknown).at(-1)).not.toContain('spell block');
    expect(lineOf(unknown, 'Spell block chance')).toContain('not computed here');
  });

  it('a max hit counts only at 100% say so at both sides of it', () => {
    const poe2 = corpusState('p2-made-two-sets');
    const poe1 = corpusState('p1-spectre');
    const whole = withOutputs(poe1, { EffectiveSpellSuppressionChance: 100 });

    expect(lineOf(withOutputs(poe2, { DeflectChance: 99.75 }), 'Chance to deflect')).toBe(
      'Chance to deflect: 99.75%, takes 40% off a deflected hit, not in the max hits, PoB counts it there only at 100%',
    );
    expect(lineOf(withOutputs(poe2, { DeflectChance: 100 }), 'Chance to deflect')).toBe(
      'Chance to deflect: 100%, takes 40% off a deflected hit, in the max hits',
    );
    expect(lineOf(poe1, 'Spell suppression chance')).toBe(
      'Spell suppression chance: 10%, takes 40% off a suppressed spell hit, not in the max hits, PoB counts it there only at 100%',
    );
    expect(lineOf(whole, 'Spell suppression chance')).toBe(
      "Spell suppression chance: 100%, takes 40% off a suppressed spell hit, in the max hits while the config's enemy deals spell hits, by half for the average of all hits, not for attacks",
    );
  });

  it('armour says which hit its reduction is for, the max hit shows what is left of it', () => {
    const state = corpusState('p2-flameblast');

    expect(lineOf(state, 'Physical damage reduction')).toBe(
      "Physical damage reduction against the enemy's hit: 9%, only for the physical hit of the config, 975.42 before it, armour takes a smaller share of a bigger hit, the max hits count it at their own size",
    );
    // 9 % of a hit of 975, and of the biggest one hardly anything: 9,132 against a pool of 9,033.
    expect(linesOf(state)[0]).toBe('Binding max hit: physical 9,132');
    expect(lineOf(state, 'Lives mostly')).toContain('9,033');
    expect(lineOf(corpusState('p1-spectre'), 'Physical damage reduction')).toMatch(
      /, 34 points are not from armour$/u,
    );
  });

  it('block at its cap and under it', () => {
    const state = corpusState('p1-spectre');

    expect(lineOf(state, 'Attack block')).toBe(
      'Attack block chance: 75%, at its cap of 75%, not in the max hits',
    );
    expect(lineOf(state, 'Spell block')).toBe(
      'Spell block chance: 78%, at its cap of 78%, 2 points above the cap give nothing, not in the max hits',
    );
    expect(lineOf(corpusState('p1-vortex'), 'Attack block')).toBe(
      'Attack block chance: 24%, 51 points under its cap of 75%, not in the max hits',
    );
  });

  it('block changed by luck, other for projectiles and not taking the whole hit', () => {
    const state = withOutputs(corpusState('p1-vortex'), {
      EffectiveBlockChance: 42.24,
      EffectiveProjectileBlockChance: 51,
      DamageTakenOnBlock: 35,
    });

    expect(lineOf(state, 'Attack block')).toBe(
      'Attack block chance: 42.24%, 42.24% against melee attacks, 51% against projectile attacks, 24% before luck and what the enemy takes off, 51 points under its cap of 75%, a blocked hit still deals 35% of its damage, not in the max hits',
    );
  });

  it('evasion with another chance by kind of hit gives the chance of each', () => {
    const state = withOutputs(corpusState('p1-vortex'), {
      EvadeChance: 97,
      MeleeEvadeChance: 0,
      ProjectileEvadeChance: 95,
    });

    expect(lineOf(state, 'Chance to evade')).toBe(
      'Chance to evade: 0%, 0% against melee attacks, 95% against projectile attacks, attacks only, not spells, not in the max hits',
    );
  });
});

describe('resistance over the cap', () => {
  it('is printed and credited with nothing', () => {
    const state = corpusState('p2-flameblast');
    const more = withOutputs(state, { ColdResistOverCap: 90 });
    const cold = (points: number): string =>
      `- Cold resistance: 75%, at its cap of 75%, ${String(points)} points above the cap give nothing`;

    expect(linesOf(state)).toContain(cold(26));
    expect(lineOf(state, 'Fire resistance')).toBe(
      'Fire resistance: 69%, 6 points under its cap of 75%',
    );
    expect(linesOf(more)).toEqual(
      linesOf(state).map((line) => (line === cold(26) ? cold(90) : line)),
    );
  });

  it('is told at a raised cap too, and what is missing under it', () => {
    const state = corpusState('p1-rf-stages', 'stage Cogwork');

    expect(lineOf(state, 'Fire resistance')).toMatch(
      /^Fire resistance: 90%, at its cap of 90%, \d+ points above the cap give nothing$/u,
    );
    expect(lineOf(corpusState('p2-flameblast'), 'Lightning resistance')).toBe(
      'Lightning resistance: 46%, 29 points under its cap of 75%',
    );
    expect(lineOf(corpusState('p1-ci-winter-orb'), 'Chaos resistance')).toBe(
      'Chaos resistance: -35%, does not matter, immune by Chaos Inoculation',
    );
  });
});

describe('an ailment', () => {
  it('below 100% is not safe, at 100% it is avoided', () => {
    const state = corpusState('p1-vortex');

    expect(lineOf(withOutputs(state, { FreezeAvoidChance: 99 }), 'Chance to avoid freeze')).toBe(
      'Chance to avoid freeze: 99%, not safe',
    );
    expect(lineOf(state, 'Chance to avoid freeze')).toBe('Chance to avoid freeze: 100%');
    expect(lineOf(lacking(state, 'FreezeAvoidChance'), 'Chance to avoid freeze')).toBe(
      'Chance to avoid freeze: not computed here',
    );
  });

  it.each([
    ['p1-vortex', 9],
    ['p2-flameblast', 6],
  ])('of every kind of the game has its line: %s', (id, count) => {
    const lines = linesOf(corpusState(id)).filter((line) => line.startsWith('- Chance to avoid'));

    expect(lines.filter((line) => !line.includes('stun'))).toHaveLength(count);
  });

  it('poison of a character immune to chaos is told with what it deals', () => {
    expect(lineOf(corpusState('p1-ci-winter-orb'), 'Chance to avoid poison')).toBe(
      'Chance to avoid poison: 0%, not safe, but PoB counts none of its chaos damage on him at this config',
    );
    expect(lineOf(corpusState('p1-perforate'), 'Chance to avoid poison')).toBe(
      'Chance to avoid poison: 0%, not safe',
    );
  });
});

describe('a stun', () => {
  it('has the chance of PoE1, with how long energy shield helps, and the threshold of PoE2', () => {
    expect(lineOf(corpusState('p1-ci-winter-orb'), 'Chance to avoid a stun')).toBe(
      'Chance to avoid a stun: 50%, counts the help of energy shield, only while the shield is larger than the hit, here 980.75 after mitigation',
    );
    expect(lineOf(corpusState('p1-perforate'), 'Chance to avoid a stun')).toBe(
      'Chance to avoid a stun: 26%',
    );
    expect(lineOf(corpusState('p2-flameblast'), 'Stun threshold')).toBe('Stun threshold: 1,295');
  });
});

describe('a hit that killed him', () => {
  const state = corpusState('p2-flameblast');
  const counts =
    "A max hit is PoB's biggest single hit survived from full pools, its size before mitigation. Not in it: evasion, block, a deflect chance below 100%, a second hit, damage over time";
  const sizes =
    'Both are the size before mitigation, a size read after it cannot be set beside a max hit';
  const alone = 'by this count one such hit from full pools does not kill';
  const others =
    'What can still kill: pools that were not full, another hit close to it, damage over time, a flask, charge or guard skill counted here that was not up';

  it.each([
    [
      12_000,
      '12,000: above the physical max hit of 9,132 by 2,868, one such hit kills from full pools',
    ],
    [8000, `8,000: below the physical max hit of 9,132 by 1,132, ${alone}`],
    [9132, `9,132: equal to the physical max hit of 9,132, ${alone}`],
  ])('stands beside the max hit of its type: %s', (amount, beside) => {
    const lines = linesOf(state, { type: 'physical', amount });
    const from = lines.indexOf(`A physical hit of ${beside}`);
    const more = amount > 9132 ? [] : [others];

    expect(lines.slice(from + 1, lines.indexOf(counts) + 1)).toEqual([sizes, ...more, counts]);
  });

  it('of a type he is immune to, or PoB computes no max hit for, is not compared', () => {
    const chaos = { type: 'chaos', amount: 5000 } as const;

    expect(lineOf(state, 'A chaos hit', chaos)).toBe(
      'A chaos hit of 5,000: no max hit for chaos, PoB counts him immune to it at this config. If such a hit did damage, the build or its state was another one then',
    );
    expect(lineOf(lacking(state, 'ChaosMaximumHitTaken'), 'A chaos hit', chaos)).toBe(
      'A chaos hit of 5,000: PoB computes no max hit for chaos here, so nothing to set it beside',
    );
  });
});

describe('without the temporary sources', () => {
  const state = corpusState('p2-made-stages');
  const off = corpusState('p2-made-stages', 'Charm 1 off');
  const both = (hit?: Hit): readonly string[] =>
    defenceText(reportOf(state, hit), reportOf(off, hit)).split('\n');

  it('a line that changes is printed twice, one that stays once', () => {
    expect(both()).toEqual(
      expect.arrayContaining([
        'Binding max hit: cold and lightning 714 each; without the temporary sources: fire and cold and lightning 714 each',
        'Next: fire 857; without the temporary sources: physical and chaos 1,071 each',
        'Then: physical and chaos 1,071 each',
        '- Fire resistance: -25%, 100 points under its cap of 75%; without the temporary sources: -50%, 125 points under its cap of 75%',
        '- Cold resistance: -50%, 125 points under its cap of 75%',
      ]),
    );
  });

  it('a hit between the two max hits is told on both sides', () => {
    const line = both({ type: 'fire', amount: 800 }).find((each) => each.startsWith('A fire hit'));

    expect(line).toBe(
      'A fire hit of 800: below the fire max hit of 857 by 57, by this count one such hit from full pools does not kill; without the temporary sources: above the fire max hit of 714 by 86, one such hit kills from full pools',
    );
  });

  it('an immunity that goes is told, and what only the other state has', () => {
    const now = reportOf(corpusState('p1-ci-winter-orb'));
    const then = reportOf(corpusState('p1-ci-winter-orb', 'stage entering maps'));
    const text = defenceText(now, then);

    expect(text.split('\n')).toContain('Immune: chaos; without the temporary sources: gone');
    expect(text).toContain(
      '- Only without the temporary sources: Whole pool against chaos damage: ',
    );
  });
});

describe('any corpus build', () => {
  // PoB's own warnings are quoted as they come.
  const states = STATES.map(({ state }) => ({ ...state, facts: { ...state.facts, warnings: [] } }));

  it('gets no rating word and no content tier', () => {
    for (const state of states) {
      const text = defenceText(reportOf(state, { type: 'fire', amount: 3000 }));

      expect(text).not.toMatch(
        /\b(?:good|great|excellent|strong|solid|tanky|decent|fine|ok|okay|bad|poor|weak|low|high|squishy|enough|overall|recommended)\b/iu,
      );
      expect(text).not.toMatch(
        /\b(?:maps?|tiers?|t1\d|boss(?:es)?|uber|pinnacle|endgame|campaign|delve|simulacrum|content)\b/iu,
      );
      expect(text.replaceAll('not safe', '')).not.toMatch(/\bsafe\b/iu);
    }
  });

  it("names PoB's average pool as one, never first", () => {
    for (const state of states) {
      const lines = linesOf(state);
      const at = lines.findIndex((line) => line.startsWith('- Effective hit pool'));

      expect(at).toBeGreaterThan(lines.indexOf('Pools:') + 1);
      expect(lines[at]).toContain('average over hits of the configured enemy');
    }
  });

  it('has the label and the value the headline has for the same output', () => {
    for (const state of states) {
      const headline = headlineOf(state.game, state.outputs, state.facts).sections;
      const rows = new Map(headline.flatMap((part) => part.rows).map((row) => [row.name, row]));
      const labels = new Set([
        ...[...rows.values()].map(({ label }) => label),
        ...headline.flatMap(({ atZero }) => atZero),
      ]);
      const own = reportOf(state).sections.flatMap((part) => part.rows);
      const shared = own.filter(({ name }) => rows.has(name));
      const unlike = own.filter(({ label }) => !labels.has(label)).map(({ name }) => name);

      expect(shared.length).toBeGreaterThan(8);
      expect(shared.map(({ label, value }) => ({ label, value }))).toEqual(
        shared.map(({ name }) => ({ label: rows.get(name)?.label, value: rows.get(name)?.value })),
      );
      expect(unlike.filter((name) => !/AvoidChance$|^StunThreshold$/u.test(name))).toEqual([]);
    }
  });

  it.each(['poe1', 'poe2'] as const)('reads only outputs a %s corpus build holds', (game) => {
    const played = states.filter((state) => state.game === game);
    const held = new Set(played.flatMap(({ outputs }) => [...outputs.keys()]));
    const read = new Set<string>();
    for (const state of played) {
      const outputs = new Map(state.outputs);
      outputs.get = (name) => {
        read.add(name);
        return state.outputs.get(name);
      };
      reportOf({ ...state, outputs });
    }

    expect(read.size).toBeGreaterThan(80);
    expect([...read].filter((name) => !held.has(name))).toEqual([]);
  });
});

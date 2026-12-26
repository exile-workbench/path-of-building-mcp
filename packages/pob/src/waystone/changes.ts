// The changes of a build that stand for modifiers of a waystone (S41 R38), several as one state: what two of them share is added up.
import type { Change, ConfigFacts } from '../engine/protocol.ts';
import type { Effect, ReadModifier } from './lines.ts';

const ELEMENTS = ['Lightning', 'Cold', 'Fire'] as const;
const DAMAGE_TYPES = ['Physical', ...ELEMENTS, 'Chaos'] as const;

/** A modifier that sets something. */
export type SettingModifier = Extract<ReadModifier, { readonly kind: 'sets' }>;

/** The enemy's number the calculation used: the set one, else PoB's own for this enemy, else none. */
const enemyNumber = ({ input, placeholder }: ConfigFacts, option: string): number => {
  const value = input.get(option) ?? placeholder.get(option);
  return typeof value === 'number' ? value : 0;
};

const option = (name: string, value: number | boolean): Change => ({
  kind: 'config',
  option: name,
  value,
});

const sum = (numbers: readonly number[]): number => numbers.reduce((all, each) => all + each, 0);

const harderHit = (effects: readonly Effect[], config: ConfigFacts): readonly Change[] => {
  const dealt = (type: string): number => enemyNumber(config, `enemy${type}Damage`);
  const whole = sum(DAMAGE_TYPES.map(dealt));
  return DAMAGE_TYPES.flatMap((type) => {
    const percent = sum(
      effects.map((effect) =>
        effect.kind === 'extra' && effect.type === type ? effect.percent : 0,
      ),
    );
    return percent === 0
      ? []
      : [option(`enemy${type}Damage`, dealt(type) + (whole * percent) / 100)];
  });
};

const deeperHit = (effects: readonly Effect[], config: ConfigFacts): readonly Change[] => {
  const percent = sum(
    effects.map((effect) => (effect.kind === 'penetration' ? effect.percent : 0)),
  );
  return percent === 0
    ? []
    : ELEMENTS.map((type) => {
        const name = `enemy${type}Pen`;
        return option(name, enemyNumber(config, name) + percent);
      });
};

/** What the block of a modifier's lines is called in PoB, by the modifier's place in the list. */
export const blockTitle = (at: number): string => `Waystone modifier ${String(at + 1)}`;

/** A curse or an ailment is on the player or is not: a second one of its kind adds nothing. */
const linesOf = (effect: Effect, { isAgain }: { readonly isAgain: boolean }): readonly string[] => {
  switch (effect.kind) {
    case 'line':
      return [effect.text];
    case 'curse':
      return isAgain ? [] : [`You are cursed with ${effect.curse}`];
    case 'condition':
      return isAgain || effect.line === undefined ? [] : [effect.line];
    case 'extra':
    case 'penetration':
      return [];
  }
};

const block = (
  { effects, text: words }: SettingModifier,
  at: number,
  all: readonly SettingModifier[],
): readonly Change[] => {
  const isAgain = all.slice(0, at).some((earlier) => earlier.text === words);
  const lines = effects.flatMap((effect) => linesOf(effect, { isAgain }));
  const text = lines.join('\n');
  return lines.length === 0
    ? []
    : [{ kind: 'custom-mods', act: 'set', title: blockTitle(at), text, on: 'on' }];
};

/** One state out of `modifiers`. The lines of each stand in a block of their own, so the engine names the block it cannot read. */
export const changesOf = (
  modifiers: readonly SettingModifier[],
  config: ConfigFacts,
): readonly Change[] => {
  const effects = modifiers.flatMap((modifier) => modifier.effects);
  const conditions = new Set(
    effects.flatMap((effect) => (effect.kind === 'condition' ? [effect.option] : [])),
  );
  return [
    ...modifiers.flatMap(block),
    ...harderHit(effects, config),
    ...deeperHit(effects, config),
    ...Array.from(conditions, (name) => option(name, true)),
  ];
};

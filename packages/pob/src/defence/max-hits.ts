// The biggest single hits survived: the binding one first, then the next, equal types together (S43 R44, R49).
import { DAMAGE_TYPES, countedNotes, extraPoolNotes } from '../answers/counted.ts';
import type { DamageType } from '../answers/counted.ts';
import { numberOf, numberText, valueOf, valueText } from '../answers/value.ts';
import type { AnswerValue } from '../answers/value.ts';
import type { Outputs } from '../engine/protocol.ts';

/** A hit to set beside the max hit of its type. */
export type Hit = {
  readonly type: DamageType['word'];
  /** Its size before mitigation. */
  readonly amount: number;
};

/** Damage types with one and the same max hit. */
type HitGroup = { readonly types: readonly Hit['type'][]; readonly value: AnswerValue };

export type MaxHits = {
  /** Null when there is no finite one: he is immune to all, or PoB computed none. */
  readonly binding: HitGroup | null;
  readonly next: HitGroup | null;
  readonly others: readonly HitGroup[];
  readonly immune: readonly Hit['type'][];
  readonly notComputed: readonly Hit['type'][];
  /** What PoB counts in these sizes that the pools and the layers do not show. */
  readonly notes: readonly string[];
};

/** A line of the report. The key pairs it with the same line of another state. */
export type Line = { readonly key: string; readonly text: string };

const maxHitOf = (outputs: Outputs, { name }: DamageType): number | null =>
  numberOf(outputs, `${name}MaximumHitTaken`);

// A max hit is the size before the enemy's own damage modifiers (`vendor/pob2/src/Modules/CalcDefence.lua:3732-3768`).
const enemyPart = (outputs: Outputs, { name }: DamageType): string | null => {
  const share = numberOf(outputs, `${name}EnemyDamageMult`) ?? 1;
  return share === 1 ? null : `at ${numberText(share * 100)}%`;
};

export const maxHitsOf = (outputs: Outputs): MaxHits => {
  const all = DAMAGE_TYPES.map((type) => ({ type: type.word, size: maxHitOf(outputs, type) }));
  const finite = all.flatMap(({ type, size }) =>
    size === null || size === Infinity ? [] : [{ type, size }],
  );
  const sizes = [...new Set(finite.map(({ size }) => size))].sort((a, b) => (a < b ? -1 : 1));
  const [binding = null, next = null, ...others] = sizes.map((size) => ({
    types: finite.filter((each) => each.size === size).map(({ type }) => type),
    value: valueOf(size),
  }));
  return {
    binding,
    next,
    others,
    immune: all.filter(({ size }) => size === Infinity).map(({ type }) => type),
    notComputed: all.filter(({ size }) => size === null).map(({ type }) => type),
    notes: [
      ...extraPoolNotes(outputs),
      ...countedNotes(
        outputs,
        "Counted in them, this enemy's damage as curses and other states of the config set it",
        enemyPart,
      ),
    ],
  };
};

const groupText = ({ types, value }: HitGroup): string =>
  `${types.join(' and ')} ${valueText(value)}${types.length > 1 ? ' each' : ''}`;

const bindingText = ({ binding, notComputed }: MaxHits): string => {
  if (binding !== null) {
    return groupText(binding);
  }
  return notComputed.length === 0 ? 'none, immune to every type of hit at this config' : 'unknown';
};

const listLine = (key: string, parts: readonly string[], more = ''): readonly Line[] =>
  parts.length === 0 ? [] : [{ key, text: `${key}: ${parts.join(', ')}${more}` }];

export const maxHitLines = (hits: MaxHits): readonly Line[] => [
  { key: 'Binding', text: `Binding max hit: ${bindingText(hits)}` },
  // Before the other sizes: with one unknown the binding one is the lowest of the known only.
  ...listLine(
    'Max hit not computed here',
    hits.notComputed,
    ', so the binding one can be among them',
  ),
  ...listLine('Next', hits.next === null ? [] : [groupText(hits.next)]),
  ...listLine('Then', hits.others.map(groupText)),
  ...listLine('Immune', hits.immune),
  ...hits.notes.map((text) => ({ key: text.slice(0, text.indexOf(':')), text })),
];

const besideText = ({ type, amount }: Hit, max: number | null): string => {
  if (max === null) {
    return `PoB computes no max hit for ${type} here, so nothing to set it beside`;
  }
  if (max === Infinity) {
    return `no max hit for ${type}, PoB counts him immune to it at this config. If such a hit did damage, the build or its state was another one then`;
  }
  const named = `the ${type} max hit of ${valueText(valueOf(max))}`;
  const by = Number.isFinite(max) ? ` by ${numberText(Math.abs(amount - max))}` : '';
  if (amount > max) {
    return `above ${named}${by}, one such hit kills from full pools`;
  }
  const alone = 'by this count one such hit from full pools does not kill';
  return amount === max ? `equal to ${named}, ${alone}` : `below ${named}${by}, ${alone}`;
};

/** R49: the hit beside the max hit of its type, and what the two do not say. */
export const hitLines = (outputs: Outputs, hit: Hit): readonly Line[] => {
  const type = DAMAGE_TYPES.find(({ word }) => word === hit.type);
  const max = type === undefined ? null : maxHitOf(outputs, type);
  const beside = {
    key: 'hit',
    text: `A ${hit.type} hit of ${numberText(hit.amount)}: ${besideText(hit, max)}`,
  };
  if (max === null || max === Infinity) {
    return [beside];
  }
  return [
    beside,
    {
      key: 'one hit',
      text: 'Both are the size before mitigation, a size read after it cannot be set beside a max hit',
    },
    ...(hit.amount > max
      ? []
      : [
          {
            key: 'what else',
            text: 'What can still kill: pools that were not full, another hit close to it, damage over time, a flask, charge or guard skill counted here that was not up',
          },
        ]),
  ];
};

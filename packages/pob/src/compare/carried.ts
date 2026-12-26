// What the old item gave beside its numbers and the new one lacks (S41 R14, SC4.4): granted skills, jewels in its sockets, runes, an anoint, avoidance, reservation efficiency.
import type { AnswerValue } from '../answers/value.ts';
import { numberText } from '../answers/value.ts';
import type { BuildFacts, EquippedItem, Gem, SkillGroup } from '../engine/protocol.ts';
import type { ItemPart } from '../engine/try-notes.ts';
import type { Loss } from '../measure/row.ts';
import { itemTitle } from './breaks.ts';
import type { Tried } from './breaks.ts';

const text = (value: string): AnswerValue => ({ kind: 'computed', value });

const carried = (what: string, from: string, to: string | null): Loss => ({
  breaks: false,
  kind: 'carried',
  what,
  from: text(from),
  to: to === null ? null : text(to),
});

const PART_WORDS = {
  anoint: 'Anoint',
  rune: 'Rune',
  implicit: 'Implicit',
} as const satisfies Record<ItemPart['kind'], string>;

/** A line of equal runes that shrank is told with what is left of it. */
const partLosses = ({ after, notes: { leftBehind, touched } }: Tried): readonly Loss[] => {
  const changed = new Set(touched.map((each) => (each.kind === 'slot' ? each.slot : '')));
  const runes = after.facts.items
    .filter(({ slot }) => changed.has(slot))
    .flatMap(({ lines }) => lines.filter(({ section }) => section === 'rune'));
  return leftBehind.map(({ kind, text: part }) => {
    const now =
      kind === 'rune' ? runes.find((line) => shapeOf(line.text) === shapeOf(part)) : undefined;
    return carried(`${PART_WORDS[kind]} of the old item`, part, now?.text ?? null);
  });
};

const grantedSkills = ({ skillGroups }: BuildFacts): readonly (readonly [string, string])[] => {
  const isSkill = ({ support, enabled }: Gem): boolean => enabled && !support;
  const granted = (group: SkillGroup): readonly (readonly [string, string])[] =>
    // PoB 2 makes a group for the bare attack of each weapon: a swap changes it, nothing is lost with it.
    group.grantedBy === null || group.grantedBy === 'Default Attack'
      ? []
      : group.gems.filter(isSkill).map(({ name }) => [name, group.grantedBy ?? ''] as const);
  return skillGroups.flatMap(granted);
};

const skillLosses = ({ base, after }: Tried): readonly Loss[] => {
  const kept = new Set(grantedSkills(after.facts).map(([name]) => name));
  return grantedSkills(base.facts)
    .filter(([name]) => !kept.has(name))
    .map(([name, by]) => carried('Granted skill', `${name}, from ${by}`, null));
};

const USE_WORDS = {
  'no-slot': 'its socket or slot is gone',
  disabled: 'it is disabled',
  'over-limit': 'more are worn than count',
} as const;

// Another weapon set in use is told as the main skill that moved.
const lostUse = (now: EquippedItem | undefined): string | null => {
  if (now === undefined) {
    return USE_WORDS['no-slot'];
  }
  switch (now.use) {
    case 'on':
    case 'switched-off':
    case 'other-weapon-set':
      return null;
    case 'no-slot':
    case 'disabled':
    case 'over-limit':
      return now.useCause === null ? USE_WORDS[now.use] : `${USE_WORDS[now.use]}: ${now.useCause}`;
  }
};

/** Worn items the changes did not name that give nothing after them: a jewel whose socket went, gloves a unique forbids. */
const idleLosses = ({ base, after, notes }: Tried): readonly Loss[] => {
  const named = new Set(notes.touched.map((each) => (each.kind === 'slot' ? each.slot : '')));
  return base.facts.items
    .filter(({ use, slot }) => use === 'on' && !named.has(slot))
    .flatMap((item) => {
      const reason = lostUse(after.facts.items.find(({ slot }) => slot === item.slot));
      return reason === null
        ? []
        : [carried(`${itemTitle(item)} in ${item.slot}`, 'in use', `gives nothing, ${reason}`)];
    });
};

const PROTECTS =
  /\bavoid\b|\bimmun|\bunaffected by\b|\bcannot be (?:blinded|bleeding|chilled|cursed|frozen|hindered|ignited|knocked back|light stunned|maimed|poisoned|shocked|stunned)|\bcannot be inflicted on you\b/i;
const RESERVES =
  /\bincreased (?:[\w ]+ )?reservation efficiency|\breduced (?:[\w ]+ )?reservation(?! efficiency)/i;

const NUMBER = /\d+(?:\.\d+)?/g;
const numbersOf = (line: string): readonly number[] =>
  Array.from(line.matchAll(NUMBER), ([n]) => Number(n));
const shapeOf = (line: string): string => line.replaceAll(NUMBER, '#').toLowerCase();

const lineLosses = ({ base, after }: Tried): readonly Loss[] =>
  base.facts.items
    .filter(({ use }) => use === 'on')
    .flatMap((worn) => {
      const now = after.facts.items.find(({ slot }) => slot === worn.slot);
      if (now?.id === worn.id) {
        return [];
      }
      const others = now?.lines.map((line) => line.text) ?? [];
      return worn.lines
        .map((line) => line.text)
        .filter((line) => PROTECTS.test(line) || RESERVES.test(line))
        .flatMap((line) => {
          const same = others.find((other) => shapeOf(other) === shapeOf(line));
          const [was, is] = [numbersOf(line)[0] ?? 0, numbersOf(same ?? '')[0] ?? 0];
          if (same !== undefined && is >= was) {
            return [];
          }
          const to = same === undefined ? null : `only ${numberText(is)}`;
          return [carried(`Line of ${itemTitle(worn)}`, line, to)];
        });
    });

/** Every part of it, one loss each. With a whole item set switched nothing was swapped, so only its notes are told. */
export const carriedOf = (tried: Tried): readonly Loss[] => {
  const parts = partLosses(tried);
  const isOtherSet = tried.notes.touched.some(
    (each) => each.kind === 'set' && each.list === 'items',
  );
  return isOtherSet
    ? parts
    : [...skillLosses(tried), ...idleLosses(tried), ...parts, ...lineLosses(tried)];
};

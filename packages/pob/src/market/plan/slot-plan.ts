// The plan of one slot made from the build: the blank item, the needs, the weights, the worn item's own sum and what the character can wear.
import type { Result } from '@exile-workbench/contracts';
import type { Refusal } from '../../answers/answer.ts';
import { HIS_OUTPUT, isHisSlot } from '../../answers/squire.ts';
import { numberOf, type AnswerValue } from '../../answers/value.ts';
import type { Change, EquippedItem, Measurement, Outputs } from '../../engine/protocol.ts';
import type { Candidate } from '../../measure/measure.ts';
import type { Row } from '../../measure/row.ts';
import type { By } from '../../measure/score.ts';
import type { MarketCaller } from '../port.ts';
import { namesRead, type CalledBy } from '../price/names.ts';
import { isUnique, modsOfLines } from '../price/read-lines.ts';
import type { Cap, MustLine, SlotPlan, SlotRow, WearLimits } from '../types.ts';
import type { PlanNotes, UpgradeBuild, UpgradeParts } from '../upgrade-types.ts';
import { needsOf, type SlotInState } from './needs.ts';
import { knownWeights, mustOf, withFloor, wornSum, type WornLine } from './query.ts';
import { ownerless, slotRowOf } from './slots.ts';

type PlanParts = Pick<UpgradeParts, 'port' | 'weightsOf' | 'siteStats'>;

/** What holds for every slot of one run. */
export type PlanBase = {
  readonly build: UpgradeBuild;
  readonly caller: MarketCaller;
  /** The build as it is. */
  readonly base: Measurement;
  readonly by?: By;
  /** As asked: each slot reads them on its own base. */
  readonly must: readonly string[];
  readonly cap: Cap | null;
  readonly later: boolean;
};

const refused = (
  code: Refusal['code'],
  message: string,
  hint?: string,
): { readonly ok: false; readonly error: Refusal } => ({
  ok: false,
  error: { code, message, ...(hint === undefined ? {} : { hint }) },
});

type Asked = { readonly caller: MarketCaller; readonly signal: AbortSignal };

const MUST_NOT_READ = 'The must lines were not read: ';

/** A slot's refusal for its must lines. */
export const isMustRefusal = ({ code, message }: Refusal): boolean =>
  code === 'line-not-mapped' || message.startsWith(MUST_NOT_READ);

/**
 * The must lines as the trade site's filters on the slot's base: no parser reads an item with no base. The first
 * line it cannot be asked for refuses the slot before its search.
 */
const mustLines = async (
  { lines, baseType }: { readonly lines: readonly string[]; readonly baseType: string },
  { port, siteStats }: PlanParts,
  { caller, signal }: Asked,
): Promise<Result<readonly MustLine[], Refusal>> => {
  if (lines.length === 0) {
    return { ok: true, value: [] };
  }
  const mods = { explicit: lines.map((line) => [line]) };
  const answer = await port.itemFilters({ ...caller, rarity: 'rare', baseType, mods }, signal);
  if (!answer.ok) {
    return refused('market-refused', `${MUST_NOT_READ}${answer.text}.`);
  }
  const found = mustOf(lines, answer, siteStats(caller.game));
  if (found.ok) {
    return { ok: true, value: found.must };
  }
  const why = found.lines.map(({ line, reason }) => `"${line}": ${reason}`).join('; ');
  return refused(
    'line-not-mapped',
    `The trade site cannot be asked for ${found.lines.length === 1 ? 'a must line' : 'some must lines'}, so nothing was searched. ${why}.`,
    'write the line as the game prints it, with its number',
  );
};

const typeOf = ({ type, subType }: EquippedItem): string =>
  subType === null ? type : `${type}: ${subType}`;

const OTHER_HAND = { 'Weapon 1': 'Weapon 2', 'Weapon 2': 'Weapon 1' } as const;

/** What stands in the other hand of the same weapon set. */
const otherHandOf = (
  { slot, game }: { readonly slot: string; readonly game: UpgradeBuild['game'] },
  items: readonly EquippedItem[],
): EquippedItem | undefined => {
  const other = Object.entries(OTHER_HAND).find(([hand]) => ownerless(game, slot).startsWith(hand));
  return other === undefined
    ? undefined
    : items.find((item) => item.slot === slot.replace(other[0], other[1]));
};

export const wornIn = (slot: string, { facts }: Measurement): EquippedItem | null =>
  facts.items.find((item) => item.slot === slot) ?? null;

/** How the slot is searched, by what is worn in it or by `type`. */
export const rowFor = (
  slot: string,
  type: string | null,
  { build, base }: Pick<PlanBase, 'build' | 'base'>,
): Result<SlotRow, Refusal> => {
  const worn = wornIn(slot, base);
  const other =
    worn === null ? otherHandOf({ slot, game: build.game }, base.facts.items) : undefined;
  const found = slotRowOf(build.game, {
    ...{ slot, type, baseType: worn === null ? null : typeOf(worn), tags: worn?.tags ?? [] },
    ...(other === undefined ? {} : { otherHand: typeOf(other) }),
  });
  if (found.ok) {
    return { ok: true, value: found.row };
  }
  const { refusal } = found;
  return refused(
    refusal.code,
    `${slot} was not searched: ${refusal.reason}.`,
    ...('types' in refusal ? [refusal.types.join(', ')] : []),
  );
};

/** The worn base with no line on it, to be measured once by the real way. Null for an empty slot: the build is it. */
export const blankOf = (
  worn: EquippedItem | null,
): Extract<Candidate, { readonly changes: unknown }> | null =>
  worn === null
    ? null
    : {
        name: `blank ${worn.slot}`,
        changes: [
          {
            ...{ kind: 'item', slot: worn.slot, carry: [] },
            text: `Rarity: RARE\nBlank\n${worn.base}`,
          },
        ] satisfies readonly Change[],
        marks: [],
      };

const INFINITE = {
  ...{ infinite: Infinity, 'minus infinite': -Infinity },
  ...{ 'not computed here': undefined, 'not measured': undefined },
} as const satisfies Readonly<Record<Exclude<AnswerValue['kind'], 'computed'>, number | undefined>>;

/** Every output of the build with a row's change in it: a row holds each one that moved. */
export const outputsAfter = ({ outputs }: Measurement, { moved }: Pick<Row, 'moved'>): Outputs => {
  const after = new Map(outputs);
  for (const { name, to } of moved) {
    const raw = to.kind === 'computed' ? to.value : INFINITE[to.kind];
    if (raw === undefined) {
      after.delete(name);
    } else {
      after.set(name, raw);
    }
  }
  return after;
};

const wholeOf = (outputs: Outputs, name: string): number => {
  const value = outputs.get(name);
  return typeof value === 'number' && Number.isFinite(value) ? Math.max(0, Math.floor(value)) : 0;
};

const limitsOf = (
  { later, build, base: { facts } }: PlanBase,
  { slot, blank }: { readonly slot: string; readonly blank: Outputs },
): WearLimits => {
  if (later) {
    return { kind: 'later' };
  }
  // Without the Squire's level nothing of his was weighed, and no plan is made.
  const [level, of] = isHisSlot(slot)
    ? [facts.squire?.level ?? facts.identity.level, HIS_OUTPUT]
    : [facts.identity.level, ''];
  return build.game === 'poe1'
    ? { kind: 'level', level }
    : {
        ...{ kind: 'level-and-attributes', level, str: wholeOf(blank, `${of}Str`) },
        ...{ dex: wholeOf(blank, `${of}Dex`), int: wholeOf(blank, `${of}Int`) },
      };
};

const HIS_DAMAGE = `${HIS_OUTPUT}TotalDPS` as const;

/** The slots of the weapons that count in the damage: of the Squire's PoB says none, so his is one when a blank in it lowers his hits. */
const hitsWith = (
  slot: string,
  { facts, outputs }: Measurement,
  blank: Outputs,
): readonly string[] => {
  if (!isHisSlot(slot)) {
    return facts.mainSkill?.hitsWith ?? [];
  }
  const [now, without] = [numberOf(outputs, HIS_DAMAGE), numberOf(blank, HIS_DAMAGE)];
  return (now ?? 0) > (without ?? 0) ? [slot] : [];
};

/** PoE1: the linked sockets the main skill's group takes in the worn item. */
const linksIn = (worn: EquippedItem, { facts }: Measurement): number | null => {
  const group = facts.skillGroups.find(({ position }) => position === facts.mainSkill?.group);
  if (group?.slot !== worn.slot) {
    return null;
  }
  const sizes = new Map<number, number>();
  for (const socket of worn.sockets) {
    if ('group' in socket) {
      sizes.set(socket.group, (sizes.get(socket.group) ?? 0) + 1);
    }
  }
  const gems = group.gems.filter(({ enabled }) => enabled).length;
  return sizes.size === 0 ? null : Math.min(gems, Math.max(...sizes.values()));
};

/** Not the item's own: they can be put on another one. */
const isOwnLine = ({ section, text }: EquippedItem['lines'][number]): boolean =>
  section !== 'rune' && !/^allocates /iu.test(text);

/** The worn item's lines under the site's ids, or why they were not read. A unique is read by its name: its record. */
const wornLines = async (
  { worn, called }: { readonly worn: EquippedItem; readonly called: CalledBy },
  { port }: PlanParts,
  { caller, signal }: Asked,
): Promise<Result<readonly WornLine[], string>> => {
  const mods = modsOfLines(worn.lines.filter(isOwnLine), caller.game);
  if (Object.keys(mods).length === 0) {
    return { ok: true, value: [] };
  }
  const rarity = isUnique(worn) ? 'unique' : 'rare';
  const answer = await port.itemFilters(
    {
      ...{ ...caller, rarity, baseType: called(worn.base, ['item']).name, mods },
      ...(rarity === 'unique' ? { name: called(worn.name, ['unique']).name } : {}),
    },
    signal,
  );
  if (!answer.ok) {
    return { ok: false, error: answer.text };
  }
  return {
    ok: true,
    // A total of the site adds several lines up: each line is counted under its own id.
    value: answer.stats.flatMap(({ filters, roll }) => {
      const own = filters.filter(({ id }) => !id.startsWith('pseudo.'));
      const value = roll ?? own[0]?.value.min;
      return own.length === 0 || value === undefined
        ? []
        : [{ ids: own.map(({ id }) => id), value }];
    }),
  };
};

/** The must lines PoB does not list for this kind of item, by the number of the line: its kind can be another there. */
const notOfThisKind = (must: readonly MustLine[], ids: readonly string[]): readonly string[] => {
  const numberOf = (id: string): string => id.replace(/^[^.]+\./u, '');
  const listed = new Set(ids.map(numberOf));
  return must
    .filter(({ filters }) =>
      filters.every(({ id }) => !id.startsWith('pseudo.') && !listed.has(numberOf(id))),
    )
    .map(({ text }) => text);
};

export type PlannedSlot =
  | {
      readonly kind: 'planned';
      readonly plan: SlotPlan;
      readonly worn: readonly WornLine[];
      readonly notes: PlanNotes;
    }
  | { readonly kind: 'not-weighed'; readonly weighed: number }
  | { readonly kind: 'refused'; readonly refusal: Refusal };

type SlotAsked = {
  readonly row: SlotRow;
  readonly worn: EquippedItem | null;
  /** The build with the blank item in the slot. */
  readonly blank: Outputs;
  /** The other states of the build a found item is measured in. */
  readonly states: readonly SlotInState[];
};

/** Everything a query of the slot is built from. Rejects with the signal's reason, but for the weighing, which says how far it came. */
export const planSlot = async (
  { row, worn, blank, states }: SlotAsked,
  of: PlanBase,
  { parts, signal }: { readonly parts: PlanParts; readonly signal: AbortSignal },
): Promise<PlannedSlot> => {
  const { build, caller, base, by, must, cap } = of;
  const weighed = await parts.weightsOf({
    ...{ build, state: base, row, worn: worn?.base ?? null, signal },
    ...(by === undefined ? {} : { by }),
  });
  if (!weighed.ok) {
    return { kind: 'refused', refusal: weighed.error };
  }
  if (!weighed.value.complete) {
    return { kind: 'not-weighed', weighed: weighed.value.lines.length };
  }
  const { called, notRead } = await namesRead(parts.port, caller.game, signal);
  // The lines were put on this base: the must lines are read on it too.
  const baseType = called(weighed.value.base, ['item']).name;
  const asked = await mustLines({ lines: must, baseType }, parts, { caller, signal });
  if (!asked.ok) {
    return { kind: 'refused', refusal: asked.error };
  }
  const { weights, notSent } = knownWeights(weighed.value, parts.siteStats(build.game));
  const main = {
    hitsWith: hitsWith(row.slot, base, blank),
    links: worn === null || build.game === 'poe2' ? null : linksIn(worn, base),
  };
  const side =
    worn === null
      ? null
      : {
          ...{ slot: row.slot, outputs: base.outputs, states },
          weaponDps: worn.weapon?.totalDps ?? null,
        };
  const lines = worn === null ? null : await wornLines({ worn, called }, parts, { caller, signal });
  const plan: SlotPlan = {
    ...{ row, weights, must: asked.value, cap, floor: null },
    needs: needsOf(blank, side, main),
    limits: limitsOf(of, { slot: row.slot, blank }),
  };
  const own = lines?.ok === true ? lines.value : [];
  return {
    kind: 'planned',
    plan: lines?.ok === true ? withFloor(plan, wornSum(plan, own)) : plan,
    worn: own,
    notes: {
      base: weights.base,
      unweighed: weights.unweighed,
      notListed: notSent.map(({ id, text }) => ({ id, text })),
      mustNotOfKind: notOfThisKind(asked.value, weighed.value.ids),
      noFloor: lines?.ok === false ? lines.error : null,
      namesNotRead: notRead,
    },
  };
};

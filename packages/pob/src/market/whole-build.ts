// `upgrades` for a whole build: which slots are searched, one page for each, then deeper for the three with the biggest gain, then the loosening of those that found too few.
import type { Result } from '@exile-workbench/contracts';
import type { Refusal } from '../answers/answer.ts';
import { isHisSlot } from '../answers/squire.ts';
import type { EquippedItem } from '../engine/protocol.ts';
import type { Candidate } from '../measure/measure.ts';
import { orderRows } from '../measure/order.ts';
import type { Row } from '../measure/row.ts';
import { isMustRefusal, rowFor, wornIn } from './plan/slot-plan.ts';
import { tooFew } from './repairs.ts';
import type { SlotLooks } from './slot-looks.ts';
import type { SlotOutcome, Upgrades } from './upgrade-types.ts';
import {
  endedOutcome,
  finishedOf,
  isOpen,
  openSlot,
  upgradesOf,
  type Opened,
  type OpenSlot,
} from './upgrade-run.ts';
import { endText } from './end-text.ts';

const WEAPONS = ['Weapon 1', 'Weapon 2', 'Weapon 1 Swap', 'Weapon 2 Swap'] as const;
const ARMOUR = ['Helmet', 'Body Armour', 'Gloves', 'Boots', 'Amulet', 'Belt'] as const;
const RINGS = ['Ring 1', 'Ring 2'] as const;
const DEEPER = 3;

export type Place = Pick<SlotOutcome, 'slot' | 'worn'>;
type Skipped = Extract<SlotOutcome, { readonly kind: 'skipped' }>;

export const skip = (slot: string, why: string, worn: EquippedItem | null = null): Skipped => ({
  ...{ slot, worn, kind: 'skipped', why },
});

const emptied = ({ slot }: EquippedItem): Candidate => ({
  name: slot,
  changes: [{ kind: 'empty', slot }],
  marks: [],
});

/** The one whose removal costs the score least, so its place is the cheapest to give up. */
const leastMissed = (items: readonly EquippedItem[], rows: readonly Row[]): EquippedItem | null => {
  const ranked = orderRows(rows.filter(({ name }) => items.some(({ slot }) => slot === name)));
  const bySize = ranked.toSorted((a, b) => (a.rank ?? Infinity) - (b.rank ?? Infinity));
  // `orderRows` puts what breaks something behind, and here the loss alone decides.
  const best = bySize.reduce<Row | null>((least, { row }) => {
    const [mine, held] = [row.score, least?.score ?? null];
    return typeof mine === 'number' && (typeof held !== 'number' || mine > held) ? row : least;
  }, null);
  return items.find(({ slot }) => slot === best?.name) ?? items[0] ?? null;
};

const IDLE = 'it is on the weapon set that is not in use, so the score counts nothing it does';
/** PoB's sum over the marked skills, those of both weapon sets. */
const BOTH_SETS = 'FullDPS';

type Chosen = { readonly places: readonly Place[]; readonly skipped: readonly Skipped[] };

/** Each weapon in use, the armour, the amulet, the belt, one ring and one jewel. */
export const chosenSlots = async ({ ask, run, parts, plan, head }: Opened): Promise<Chosen> => {
  const { base } = plan;
  const { items } = base.facts;
  const jewels = items.filter(({ slot, use }) => /^Jewel /u.test(slot) && use === 'on');
  const rings = items.filter(({ slot }) => /^Ring \d$/u.test(slot));
  const freeRing = RINGS.find((slot) => wornIn(slot, base) === null);
  const tried = [...(freeRing === undefined ? rings : []), ...jewels];
  const measured =
    tried.length === 0
      ? null
      : await parts.measure({
          ...{ build: ask.build, candidates: tried.map(emptied), signal: run.signal },
          ...(ask.by === undefined ? {} : { by: ask.by }),
        });
  run.signal.throwIfAborted();
  const rows = measured?.ok === true ? measured.value.rows : [];
  const ring = freeRing === undefined ? leastMissed(rings, rows) : null;
  const jewel = leastMissed(jewels, rows);
  const worn = (slot: string): Place => ({ slot, worn: wornIn(slot, base) });
  const weapons = WEAPONS.map(worn);
  const { stats, leftOut } = head.ruler;
  const countsBoth = [...stats, ...leftOut].some(({ stat }) => stat === BOTH_SETS);
  const idle = countsBoth ? [] : weapons.filter((place) => place.worn?.use === 'other-weapon-set');
  const left = [...rings, ...jewels].filter((item) => item !== ring && item !== jewel);
  return {
    places: [
      ...weapons.filter((place) => place.worn !== null && !idle.includes(place)),
      ...ARMOUR.map(worn),
      worn(ring?.slot ?? freeRing ?? 'Ring 1'),
      ...(jewel === null ? [] : [worn(jewel.slot)]),
    ],
    skipped: [
      ...idle.map(({ slot, worn: item }) => skip(slot, IDLE, item)),
      ...weapons
        .filter((place) => place.worn === null)
        .map(({ slot }) => skip(slot, 'it is empty: ask for it by its name with a `type`')),
      ...items
        .filter(({ slot }) => isHisSlot(slot))
        .map((item) => skip(item.slot, 'the Squire wears it: ask for it by its name', item)),
      ...(jewels.length === 0 ? [skip('Jewel', 'no jewel is worn in a socket that counts')] : []),
      ...left.map((item) =>
        skip(
          item.slot,
          `taking it off costs more than ${item.slot.startsWith('Ring') ? (ring?.slot ?? freeRing ?? '') : (jewel?.slot ?? '')}, and one of a kind is searched`,
          item,
        ),
      ),
    ],
  };
};

type Found = { readonly place: Place; readonly open: OpenSlot };

/** The one must-line refusal every searched slot gave alike, the command's own; null when one slot differs. */
const sameMustRefusal = (outcomes: readonly SlotOutcome[]): Refusal | null => {
  const refusals = outcomes.flatMap((o) => (o.kind === 'refused' ? [o.refusal] : []));
  const [first] = refusals;
  const alike = (r: Refusal): boolean =>
    isMustRefusal(r) && JSON.stringify(r) === JSON.stringify(first);
  return first !== undefined && refusals.length === outcomes.length && refusals.every(alike)
    ? first
    : null;
};

const gainOf = ({ rows }: SlotLooks): number => {
  const [best] = orderRows(rows.map(({ row }) => row));
  const score = best?.rank === null ? null : (best?.row.score ?? null);
  if (score === 'infinite') {
    return Infinity;
  }
  return typeof score === 'number' ? score : -Infinity;
};

const countOf = ({ looks: [first] }: SlotLooks): number | null =>
  first === undefined ? null : (first.total ?? first.idsAvailable);

class BuildSearch {
  readonly #opened: Opened;
  /** In the order of the search. */
  readonly #outcomes = new Map<string, () => SlotOutcome>();
  readonly #found: Found[] = [];

  constructor(opened: Opened) {
    this.#opened = opened;
  }

  async run(): Promise<Result<Upgrades, Refusal>> {
    const { run } = this.#opened;
    let ended: string | null = null;
    try {
      const { places, skipped } = await chosenSlots(this.#opened);
      for (const place of places) {
        this.#outcomes.set(place.slot, () => endedOutcome(place, ended ?? 'it was not reached'));
      }
      for (const each of skipped) {
        this.#outcomes.set(each.slot, () => each);
      }
      for (const place of places) {
        await this.#look(place);
      }
      const must = sameMustRefusal(
        places.flatMap(({ slot }) => this.#outcomes.get(slot)?.() ?? []),
      );
      if (must !== null) {
        return { ok: false, error: must };
      }
      await this.#deeper();
      await this.#loosen();
      await this.#uniques();
    } catch (error) {
      ended = endText(run.signal, error);
      if (ended === null) {
        throw error;
      }
    }
    return { ok: true, value: await finishedOf(this.#opened, this.#slots()) };
  }

  #slots(): readonly SlotOutcome[] {
    return [...this.#outcomes.values()].map((outcome) => outcome());
  }

  readonly #report = (): void => {
    this.#opened.run.report(upgradesOf(this.#opened, this.#slots(), { ended: null, done: false }));
  };

  /** Look 1, page 1. */
  async #look(place: Place): Promise<void> {
    const { plan, run } = this.#opened;
    const { slot, worn } = place;
    run.signal.throwIfAborted();
    const row = rowFor(slot, null, plan);
    if (!row.ok) {
      this.#outcomes.set(slot, () => ({ ...place, kind: 'refused', refusal: row.error }));
      return;
    }
    const caller = { ...plan.caller, purpose: `pob upgrades ${slot}` };
    const open = await openSlot(this.#opened, { row: row.value, worn, caller }, this.#report);
    if (!isOpen(open)) {
      this.#outcomes.set(slot, () => open);
      return;
    }
    this.#outcomes.set(slot, () => open.outcome(open.search.result()));
    this.#found.push({ place, open });
    run.step(`searching ${slot}`);
    await open.search.firstLook(1);
  }

  /** Page 2, or page 1 above a higher floor, and look 2 for the biggest gains, the earlier slot first where two are equal. */
  async #deeper(): Promise<void> {
    const { run } = this.#opened;
    const biggest = this.#found
      .map((found) => ({ found, gain: gainOf(found.open.search.result()) }))
      .toSorted((a, b) => (a.gain === b.gain ? 0 : b.gain - a.gain))
      .slice(0, DEEPER);
    for (const { found } of biggest) {
      run.step(`searching ${found.place.slot} deeper`);
      // One raise: a second one would take the search the later steps are left.
      await found.open.search.raise({ times: 1, pages: 1, instead: 1 });
      await found.open.search.deeper({ bestSum: 2, cheapest: 1 });
    }
  }

  async #loosen(): Promise<void> {
    for (const { place, open } of this.#found) {
      const found = countOf(open.search.result());
      if (found !== null && tooFew(found)) {
        this.#opened.run.step(`searching ${place.slot} with fewer conditions`);
        await open.search.repair(1);
      }
    }
  }

  /** Last: an engine row for each unique, and with must lines one search a slot out of what is left. */
  async #uniques(): Promise<void> {
    const searches = this.#found.map(({ open }) => open.search);
    for (const search of searches) {
      await search.measureUniques();
    }
    // A slot PoB has such a unique for goes first: the others can use up what is left.
    const isLikely = (search: OpenSlot['search']): boolean =>
      (search.result().uniques?.carriers ?? 0) > 0;
    for (const search of searches.toSorted((a, b) => Number(isLikely(b)) - Number(isLikely(a)))) {
      await search.lookUpMustUniques();
    }
  }
}

export const searchBuild = async (opened: Opened): Promise<Result<Upgrades, Refusal>> =>
  new BuildSearch(opened).run();

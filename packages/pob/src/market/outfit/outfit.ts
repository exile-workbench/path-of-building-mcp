// The run of `outfit`: candidates for every slot from the market, sets of them measured whole, the best ones and the order to buy the best in. It answers what was ready whenever the run ends.
import { DivineSchema, type Result } from '@exile-workbench/contracts';
import type { Refusal } from '../../answers/answer.ts';
import type { Candidate } from '../../measure/measure.ts';
import type { Row } from '../../measure/row.ts';
import { endText } from '../end-text.ts';
import { carriesParts, withParts } from '../second-column.ts';
import { storeListing } from '../shown.ts';
import { SPEND_LIMITS } from '../types.ts';
import { openRun, upgradesOf, type Opened } from '../upgrade-run.ts';
import type { SlotOutcome, UpgradeParts } from '../upgrade-types.ts';
import { BLIND, SetBook } from './book.ts';
import { SetMarket } from './find.ts';
import { orderOf, type BuyOrder } from './order.ts';
import { holdsRefusal, placesOf, slotsOf } from './places.ts';
import { scoreFloors, speedFloor, squireHolds, type Hold } from './rules.ts';
import { BANNER, BANNER_DOWN, SetState, stateRefusal } from './states.ts';
import type { AskedState } from './states.ts';
import { searchSets } from './search.ts';
import {
  priceOf,
  setKey,
  type ItemSet,
  type MeasuredSet,
  type MeasureSets,
  type SetItem,
} from './sets.ts';
import type { Dressed, Outfit, OutfitAsk, OutfitItem, OutfitRun, OutfitSet } from './types.ts';

/** Six batches of the search: a state takes about half a second of an engine. */
const MOST_SETS = 144;
const MOST_ORDER_SETS = 60;
/** Of the finalists in the other states, each state counted. */
const MOST_IN_STATES = 48;
/** What the looks of a slot are judged by. */
const LOOK_TOP = 10;

type State = { readonly ended: string | null; readonly done: boolean };

type SearchParts = {
  readonly opened: Opened;
  readonly ask: OutfitAsk;
  readonly tell: OutfitRun['report'];
  readonly states: readonly SetState[];
  /** Those of the default score. */
  readonly floors: readonly Hold[];
  readonly speed: readonly Hold[];
};

const countsBanner = ({ head: { base } }: Opened): boolean =>
  base.facts.config.input.get(BANNER) === true;

class OutfitSearch {
  readonly #opened: Opened;
  readonly #ask: OutfitAsk;
  readonly #tell: OutfitRun['report'];
  readonly #book: SetBook;
  readonly #floors: readonly Hold[];
  readonly #speed: readonly Hold[];
  readonly #startedMs: number;
  #market: SetMarket | null = null;
  #skipped: readonly SlotOutcome[] = [];
  readonly #dressed = new Map<string, Dressed>();
  readonly #handles = new Map<string, Result<string, string>>();
  #tried: readonly ItemSet[] = [];
  #order: BuyOrder | null = null;
  #setsMeasured = 0;
  #withoutNumbers: Outfit['withoutNumbers'] = null;
  #inStates = { asked: 0, measured: 0, isCut: false };
  #stopped: string | null = null;

  constructor({ opened, ask, tell, states, floors, speed }: SearchParts) {
    this.#opened = opened;
    this.#ask = ask;
    this.#tell = tell;
    this.#startedMs = opened.parts.clock.monoMs();
    const { base, control, ruler } = opened.head;
    this.#floors = floors;
    this.#speed = speed;
    this.#book = new SetBook({
      ask: { ...ask, hold: [...ask.hold, ...floors, ...speed] },
      ...{ base, control, states, ruler },
    });
  }

  async run(): Promise<Result<Outfit, Refusal>> {
    const { signal } = this.#opened.run;
    let ended: string | null = null;
    try {
      await this.#work();
    } catch (error) {
      ended = endText(signal, error);
      if (ended === null) {
        throw error;
      }
    }
    const [refused, ...others] = this.#outcomes(ended);
    if (refused?.kind === 'refused' && others.every(({ kind }) => kind === 'refused')) {
      return { ok: false, error: refused.refusal };
    }
    await this.#store();
    return { ok: true, value: this.#answer({ ended, done: true }) };
  }

  async #work(): Promise<void> {
    const { run } = this.#opened;
    const book = this.#book;
    const { places, skipped } = await placesOf(this.#opened, this.#ask);
    this.#skipped = skipped;
    this.#market = new SetMarket({
      ...{ opened: this.#opened, places, budget: this.#ask.budget },
      startedMs: this.#startedMs,
      report: () => {
        this.#tell(this.#answer({ ended: null, done: false }));
      },
    });
    await this.#market.run();
    book.take(this.#outcomes(null));
    this.#tried = book.candidates();
    run.step('measuring sets of the found items');
    await searchSets({
      ...{ slots: this.#tried, margins: book.now, caps: book.caps, budget: this.#ask.budget },
      ...{ known: book.known(), measure: this.#measure, limit: MOST_SETS },
    });
    await this.#proveInStates();
    const [best] = book.chosen();
    if (best !== undefined && best.set.items.length > 1) {
      run.step('measuring the order to buy the best set in');
      this.#order = await orderOf({
        ...{ set: best.set, known: book.known(), limit: MOST_ORDER_SETS },
        ...{ isOk: (set) => book.isStep(set), measure: this.#measure },
      });
    }
    await this.#dress();
  }

  /** The sets that would be answered, in every other state, until all that are left hold there. */
  async #proveInStates(): Promise<void> {
    const book = this.#book;
    const { states } = book;
    for (;;) {
      const waiting = book.unproven();
      if (waiting.length === 0) {
        return;
      }
      this.#opened.run.step('measuring the best sets in the other states');
      const room = Math.floor((MOST_IN_STATES - this.#inStates.asked) / states.length);
      const sets = waiting.slice(0, room);
      const rows = await this.#rowsOf(
        sets.flatMap(({ items }) => {
          const set = book.changedBy(items);
          return states.map(({ asked: { changes } }) => ({
            ...{ ...set, changes: [...changes, ...set.changes] },
          }));
        }),
      );
      for (const [i, set] of sets.entries()) {
        const own = rows
          .slice(i * states.length, (i + 1) * states.length)
          .filter((row) => row !== undefined);
        if (own.length === states.length) {
          book.tell(
            set,
            states.flatMap((state, at) => (own[at] === undefined ? [] : [state.told(own[at])])),
          );
        }
      }
      this.#countBlind(rows);
      const reached = sets.map((set) => book.toldOf(set)).filter((each) => each.length > 0);
      const told = reached.length;
      const numbered = reached.flat().filter(({ noNumbers }) => noNumbers === undefined).length;
      this.#inStates = {
        asked: this.#inStates.asked + told * states.length,
        measured: this.#inStates.measured + numbered,
        isCut: told < sets.length || room === 0,
      };
      this.#opened.run.signal.throwIfAborted();
      if (this.#inStates.isCut) {
        return;
      }
      this.#tell(this.#answer({ ended: null, done: false }));
    }
  }

  #outcomes(ended: string | null): readonly SlotOutcome[] {
    return [...(this.#market?.outcomes(ended) ?? []), ...this.#skipped];
  }

  /** In their order, a gap for each one the run ended before. */
  async #rowsOf(candidates: readonly Candidate[]): Promise<readonly (Row | undefined)[]> {
    const { ask, parts, run } = this.#opened;
    const measured = await parts.measure({
      ...{ build: ask.build, candidates, signal: run.signal },
      ...(ask.by === undefined ? {} : { by: ask.by }),
    });
    if (!measured.ok) {
      this.#stopped = measured.error.message;
      return [];
    }
    // One the engine alone failed on keeps its row: the others go on.
    return measured.value.rows.map((row) =>
      run.signal.aborted && row.status === 'not-measured' ? undefined : row,
    );
  }

  #countBlind(rows: readonly (Row | undefined)[]): void {
    const blind = rows.filter((row) => row?.status === 'not-measured');
    const why = this.#withoutNumbers?.why ?? blind[0]?.reason?.message;
    if (blind.length > 0 && why !== undefined) {
      this.#withoutNumbers = { count: (this.#withoutNumbers?.count ?? 0) + blind.length, why };
    }
  }

  readonly #measure: MeasureSets = async (sets) => {
    const rows = await this.#rowsOf(sets.map((items) => this.#book.changedBy(items)));
    const measured = sets.flatMap((items, i) => {
      const row = rows[i];
      return row === undefined ? [] : [this.#book.keep(items, row)];
    });
    this.#countBlind(rows);
    this.#setsMeasured +=
      measured.length - rows.filter((row) => row?.status === 'not-measured').length;
    this.#tell(this.#answer({ ended: null, done: false }));
    this.#opened.run.signal.throwIfAborted();
    return measured;
  };

  /** Each answered set once more with what the worn items can hand over. */
  async #dress(): Promise<void> {
    const book = this.#book;
    const sets = book
      .chosen()
      .map(({ set }) => set)
      .filter(({ items }) => items.some((item) => carriesParts(book.singleOf(item).slot.worn)));
    if (sets.length === 0) {
      return;
    }
    this.#opened.run.step('measuring the sets with the worn runes and anoints');
    const rows = await this.#rowsOf(sets.map(({ items }) => withParts(book.changedBy(items))));
    for (const [i, { items }] of sets.entries()) {
      const row = rows[i];
      const dressed: Dressed =
        row === undefined || row.reason !== null
          ? { kind: 'not-measured', why: row?.reason.message ?? 'the run ended before it' }
          : { kind: 'measured', row, broken: book.rules.brokenBy(row).map(({ text }) => text) };
      this.#dressed.set(setKey(items), dressed);
    }
  }

  /** The other commands know an item of the answer by its handle. */
  async #store(): Promise<void> {
    const { parts, head } = this.#opened;
    this.#book.take(this.#outcomes(null));
    const sets = this.#book.chosen().map(({ set }) => set);
    const answered = sets.length === 0 ? [this.#book.mostScored()] : sets;
    const items = answered.flatMap((set) => set?.items ?? []);
    await Promise.all(
      items.map(async (item) => {
        const { found, slot } = this.#book.singleOf(item);
        const { listing } = found;
        const look = slot.looks.looks.find(({ listings }) =>
          listings.some(({ id }) => id === listing.id),
        );
        const handle: Result<string, string> =
          look === undefined
            ? { ok: false, error: 'its search is gone' }
            : await storeListing({ game: head.build.game, look, listing }, parts);
        this.#handles.set(listing.id, handle);
      }),
    );
  }

  #answer(state: State): Outfit {
    const book = this.#book;
    const slots = this.#outcomes(state.ended);
    book.take(slots);
    const { budget, hold, later } = this.#ask;
    const chosen = book.chosen();
    return {
      ...{
        budget,
        hold,
        later,
        ...{ floors: this.#floors, speed: this.#speed },
        withoutNumbers: this.#withoutNumbers,
        capped: book.rules.capped,
        stopped: this.#stopped,
      },
      squireHeld: squireHolds(this.#opened.head.base),
      found: upgradesOf(this.#opened, slots, state),
      counts: (this.#market?.outcomes(state.ended) ?? []).map(({ slot }) => ({
        ...{ slot, measured: book.countOf(slot) },
        tried: this.#tried.flat().filter((item) => item.slot === slot).length,
      })),
      ...{ missed: this.#market?.missed() ?? [], setsMeasured: this.#setsMeasured },
      sets: chosen.map(({ role, set }): OutfitSet => ({
        ...{ role, ...this.#told(set) },
        dressed: this.#dressed.get(setKey(set.items)) ?? null,
        states: book.toldOf(set),
      })),
      inStates: {
        measured: this.#inStates.measured,
        isCut: this.#inStates.isCut || book.isOpen(),
        names: book.states.map(({ asked }) => asked.name),
        ...{ isWaiting: book.isWaiting(), refused: book.refusedThere() },
        floors: book.states.flatMap(({ asked: { name }, floors }) =>
          floors.length === 0 ? [] : [{ state: name, floors }],
        ),
      },
      banner: this.#banner(),
      broken: chosen.length > 0 ? null : this.#bestBroken(),
      order: this.#orderTold(),
    };
  }

  #banner(): Outfit['banner'] {
    const { alsoIn } = this.#ask;
    if (!countsBanner(this.#opened) || (alsoIn !== null && alsoIn.length > 0)) {
      return null;
    }
    if (alsoIn !== null) {
      return 'off';
    }
    return this.#book.states.length > 0 ? 'held' : 'failed';
  }

  #told(set: MeasuredSet): Pick<OutfitSet, 'items' | 'price' | 'row'> {
    return {
      ...{ price: priceOf(set.items), row: this.#book.rowOf(set) },
      items: this.#book.inPlace(set.items).map((item) => this.#itemOf(item)),
    };
  }

  #itemOf(item: SetItem): OutfitItem {
    const { found, slot } = this.#book.singleOf(item);
    const { look, listing } = found;
    return {
      ...{ look, listing, slot: item.slot, divine: item.divine, worn: slot.worn },
      handle: this.#handles.get(listing.id) ?? null,
    };
  }

  #bestBroken(): Outfit['broken'] {
    const best = this.#book.mostScored();
    if (best === null) {
      return null;
    }
    const why = best.broken.filter(({ what }) => what !== BLIND).map(({ text }) => text);
    const blind = best.broken.find(({ what }) => what === BLIND);
    return { ...this.#told(best), why, noNumbers: blind?.text ?? null };
  }

  #orderTold(): Outfit['order'] {
    const order = this.#order;
    return order === null
      ? null
      : {
          isProven: order.isProven,
          steps: order.steps.map(({ items, after }) => ({
            items: items.map((item) => this.#itemOf(item)),
            ...{ spent: priceOf(after.items), row: this.#book.rowOf(after) },
          })),
        };
  }
}

/** The build in each of the asked states, or why one of them has no numbers. */
const statesOf = async (
  { parts, run, head: { base } }: Opened,
  {
    build,
    alsoIn,
    hold,
    later,
  }: Omit<OutfitAsk, 'alsoIn'> & {
    readonly alsoIn: readonly AskedState[];
  },
): Promise<Result<readonly SetState[], Refusal>> => {
  if (alsoIn.length === 0) {
    return { ok: true, value: [] };
  }
  run.step('measuring the build in the other states');
  const candidates = alsoIn.map(({ name, changes }) => ({ name, changes, marks: [] }));
  const measured = await parts.measure({ build, candidates, signal: run.signal });
  if (!measured.ok) {
    return measured;
  }
  run.signal.throwIfAborted();
  const states: SetState[] = [];
  for (const [i, state] of alsoIn.entries()) {
    const row = measured.value.rows[i];
    if (row === undefined || row.reason !== null) {
      return { ok: false, error: stateRefusal(state.name, row ?? { reason: null }) };
    }
    states.push(new SetState({ state, row, base, hold, later }));
  }
  return { ok: true, value: states };
};

/** Rejects with the signal's reason only while the build itself is read. */
export const createOutfit =
  (parts: UpgradeParts) =>
  async (ask: OutfitAsk, run: OutfitRun): Promise<Result<Outfit, Refusal>> => {
    const { build, by, budget, later } = ask;
    const opened = await openRun(parts, {
      ask: {
        ...{ build, cap: DivineSchema.parse(budget), must: [], later, top: LOOK_TOP },
        ...(by === undefined ? {} : { by }),
      },
      run: { ...run, report: () => undefined },
      ...{ purpose: 'pob outfit', scope: 'all', limits: SPEND_LIMITS.outfit, slots: [] },
      bySlots: slotsOf(ask),
    });
    if (!opened.ok) {
      return opened;
    }
    const refusal = holdsRefusal(ask.hold, opened.value.head.base);
    if (refusal !== null) {
      return { ok: false, error: refusal };
    }
    const { base, control } = opened.value.head;
    const floors =
      by === undefined ? scoreFloors(control, { outputs: base.outputs, hold: ask.hold }) : [];
    const speed = speedFloor(base.outputs, ask.hold);
    const alsoIn = ask.alsoIn ?? (countsBanner(opened.value) ? BANNER_DOWN : []);
    const hold = [...ask.hold, ...floors, ...speed];
    const states = await statesOf(opened.value, { ...ask, alsoIn, hold });
    // A state nobody asked for keeps nobody from an answer: it says that the sets were not measured there.
    if (!states.ok && ask.alsoIn !== null) {
      return states;
    }
    return new OutfitSearch({
      ...{ opened: opened.value, ask, tell: run.report, floors, speed },
      states: states.ok ? states.value : [],
    }).run();
  };

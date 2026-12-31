// What both runs of `upgrades` are made of: the opening with the rates, the must lines and the base, and a slot weighed and ready to be searched.
import type { Result } from '@exile-workbench/contracts';
import type { Refusal } from '../answers/answer.ts';
import { numberText } from '../answers/value.ts';
import type { EquippedItem, Measurement, Outputs } from '../engine/protocol.ts';
import { guideLines } from '../measure/guide.ts';
import { endText } from './end-text.ts';
import { capOf } from './cap.ts';
import { createSlotSearch } from './looks.ts';
import { shownParts } from './shown.ts';
import {
  blankOf,
  outputsAfter,
  planSlot,
  type PlanBase,
  type PlannedSlot,
} from './plan/slot-plan.ts';
import type { SlotInState } from './plan/needs.ts';
import type { MarketCaller } from './port.ts';
import type { SlotLooks, SlotSearch } from './slot-looks.ts';
import { noGearRefusal, squireBy } from './squire-by.ts';
import type { Cap, SlotRow, SpendLimit } from './types.ts';
import { bestUniques, uniquePrices, type MeasureRows } from './uniques.ts';
import type {
  FoundRows,
  LookedSlot,
  SlotOutcome,
  UpgradeAsk,
  UpgradeParts,
  UpgradeRun,
  Upgrades,
} from './upgrade-types.ts';
import { createAsker, type Asker } from './waits.ts';

/** What every slot of a run shares. */
export type Opened = {
  readonly ask: UpgradeAsk;
  readonly run: UpgradeRun;
  readonly parts: UpgradeParts;
  readonly asker: Asker;
  readonly plan: PlanBase;
  /** Everything of the answer but the slots, the shown parts and the spend. */
  readonly head: Omit<Upgrades, 'slots' | 'shown' | 'spend' | 'ended' | 'done'>;
};

/** A slot with the search that is opened for it. */
export type OpenSlot = {
  readonly search: SlotSearch;
  readonly outcome: (looks: SlotLooks) => LookedSlot;
};

const capFor = async (
  { build, cap }: UpgradeAsk,
  caller: MarketCaller,
  { parts, signal }: { readonly parts: UpgradeParts; readonly signal: AbortSignal },
): Promise<
  Result<Pick<Upgrades, 'rates' | 'ratesRefused'> & { readonly cap: Cap | null }, Refusal>
> => {
  const answer = await parts.port.rates(caller, signal);
  const rates = answer.ok ? answer : null;
  const ratesRefused = answer.ok ? null : answer;
  if (cap === null) {
    return { ok: true, value: { rates, ratesRefused, cap: null } };
  }
  const held = capOf(cap, rates, build.game);
  if (held.ok) {
    return { ok: true, value: { rates, ratesRefused, cap: held.value } };
  }
  const why = ratesRefused === null ? '' : ` ${ratesRefused.text}.`;
  return {
    ok: false,
    error: {
      code: 'no-rates',
      message: `Nothing was searched: there are no rates, so a budget of ${numberText(cap)} divine cannot be held.${why}`,
      hint: 'ask again without `cap`, or once the rates are there',
    },
  };
};

type OpenAsk = {
  readonly ask: UpgradeAsk;
  readonly run: UpgradeRun;
  readonly scope: Upgrades['scope'];
  readonly purpose: string;
  readonly limits: SpendLimit;
  /** For the guide's item. */
  readonly slots: readonly string[];
  /** The slots the score goes by, where they are not those of the guide's item. */
  readonly bySlots?: (base: Measurement) => readonly string[];
};

export const openRun = async (
  parts: UpgradeParts,
  { ask, run, scope, purpose, limits, slots, bySlots = () => slots }: OpenAsk,
): Promise<Result<Opened, Refusal>> => {
  const { build, by, must, top, later, skipGuide, alsoIn = [] } = ask;
  const { signal } = run;
  const caller = { purpose, build: build.id, game: build.game };
  run.step('reading the rates and the build');
  const priced = await capFor(ask, caller, { parts, signal });
  if (!priced.ok) {
    return priced;
  }
  const guide = await parts.guide.planOf({
    ...{ build, slots },
    ...(skipGuide === undefined ? {} : { skip: skipGuide }),
  });
  if (!guide.ok) {
    return guide;
  }
  const measured = await parts.measure({
    ...{ build, candidates: [], guide: guide.value.candidates, alsoIn, signal },
    by: by ?? ((state) => squireBy(state, bySlots(state))?.by),
  });
  if (!measured.ok) {
    return measured;
  }
  const { base, control, ruler, states, guide: rows } = measured.value;
  const noGear = noGearRefusal(base, bySlots(base));
  if (noGear !== null) {
    return { ok: false, error: noGear };
  }
  const his = by === undefined ? squireBy(base, bySlots(base)) : null;
  const chosen = his === null ? ask : { ...ask, by: his.by };
  const { cap, rates, ratesRefused } = priced.value;
  const asker = createAsker({
    ...{ port: parts.port, clock: parts.clock, limits, rates },
    report: run.wait,
  });
  return {
    ok: true,
    value: {
      ...{ ask: chosen, run, parts, asker },
      plan: {
        ...{ build, caller, base, cap, later, must },
        ...(chosen.by === undefined ? {} : { by: chosen.by }),
      },
      head: {
        ...{ scope, build: { id: build.id, game: build.game }, top, cap, must },
        ...{ rates, ratesRefused, base, control, ruler, states },
        bySquire: his?.reason ?? null,
        guide: { first: guideLines(guide.value, rows), rows },
      },
    },
  };
};

/** The answer with these slots. */
export const upgradesOf = (
  { head, asker }: Opened,
  slots: readonly SlotOutcome[],
  state: Pick<Upgrades, 'ended' | 'done'>,
): Upgrades => ({ ...head, slots, shown: [], spend: asker.spend(), ...state });

/** An answer at its end, with what only its printed rows get. Never rejects for the run's own end. */
export const withShown = async <Answer extends FoundRows>(
  opened: Opened,
  answer: Answer,
): Promise<Answer & Pick<Upgrades, 'shown' | 'ended'>> => {
  const { run, parts, plan } = opened;
  const { signal } = run;
  if (!signal.aborted) {
    run.step('measuring the shown items with the worn runes and anoint');
  }
  const shown = await shownParts(answer, { parts, caller: plan.caller, ask: opened.ask, signal });
  return { ...answer, shown, ended: signal.aborted ? endText(signal, signal.reason) : null };
};

export const finishedOf = async (
  opened: Opened,
  slots: readonly SlotOutcome[],
): Promise<Upgrades> => withShown(opened, upgradesOf(opened, slots, { ended: null, done: true }));

type SlotAsked = {
  readonly row: SlotRow;
  readonly worn: EquippedItem | null;
  readonly caller: MarketCaller;
};

type Blanked = { readonly blank: Outputs; readonly states: readonly SlotInState[] };

/** The build with a blank item in the slot, as it is given and in each other state, or why it was not measured. */
const blankOutputs = async (
  { ask: { build, by, alsoIn = [] }, run: { signal }, parts, plan: { base } }: Opened,
  { row: { slot }, worn }: SlotAsked,
): Promise<Result<Blanked, Refusal>> => {
  const blank = blankOf(worn);
  if (blank === null) {
    return { ok: true, value: { blank: base.outputs, states: [] } };
  }
  const measured = await parts.measure({
    candidates: [
      blank,
      ...alsoIn.flatMap(({ name, changes }) => [
        { name, changes, marks: [] },
        {
          ...{ ...blank, changes: [...changes, ...blank.changes] },
          stateChanges: changes.length,
        },
      ]),
    ],
    ...{ build, signal },
    ...(by === undefined ? {} : { by }),
  });
  if (!measured.ok) {
    return measured;
  }
  signal.throwIfAborted();
  const { rows } = measured.value;
  const outputs = rows.flatMap((row) => (row.reason === null ? [outputsAfter(base, row)] : []));
  const [first, ...others] = outputs;
  if (first === undefined || outputs.length <= 2 * alsoIn.length) {
    const why = rows.find(({ reason }) => reason !== null)?.reason?.message ?? 'no row came back';
    const message = `${slot} was not searched: a blank item in it was not measured, ${why}.`;
    return { ok: false, error: { code: 'not-applied', message } };
  }
  const states = alsoIn.flatMap((_, i) => {
    const [state, without] = others.slice(2 * i, 2 * i + 2);
    return state === undefined || without === undefined ? [] : [{ outputs: state, blank: without }];
  });
  return { ok: true, value: { blank: first, states } };
};

type SearchOf = {
  readonly slot: string;
  readonly caller: MarketCaller;
  readonly report: (looks: SlotLooks) => void;
};

const searchFor = (
  { ask: { build, by, top, must, alsoIn = [] }, run, parts, asker }: Opened,
  { slot, caller, report }: SearchOf,
  { plan, worn, notes }: Extract<PlannedSlot, { readonly kind: 'planned' }>,
): ReturnType<typeof createSlotSearch> => {
  const measureIn =
    (states: typeof alsoIn): MeasureRows =>
    async (candidates, signal) =>
      parts.measure({
        ...{ build, candidates, signal, alsoIn: states },
        ...(by === undefined ? {} : { by }),
      });
  return createSlotSearch({
    ...{ plan, caller, asker, top, worn, report, signal: run.signal },
    measure: measureIn(alsoIn),
    onlyUniques: notes.mustNotOfKind.length > 0,
    read: async (listing, signal) => parts.read(build, { slot, listing }, signal),
    uniques: async (signal) => {
      run.step(`measuring the uniques for ${slot}`);
      const list = await parts.uniqueList(build, slot, signal);
      const prices = uniquePrices({ port: parts.port, caller });
      // By name alone: the ones that are looked up are found as listings.
      const entries = { prices, measure: measureIn([]), plan, must };
      return list.ok ? bestUniques({ ...entries, entries: list.value }, signal) : list;
    },
  });
};

/** A slot with its plan, which a search can take with another cap or other needs. */
export type WeighedSlot = Pick<SlotAsked, 'worn' | 'caller'> & {
  readonly kind: 'weighed';
  readonly planned: Extract<PlannedSlot, { readonly kind: 'planned' }>;
};

/** Weighs the lines of a slot, or says why it cannot be searched. Rejects with the signal's reason. */
export const weighSlot = async (
  opened: Opened,
  asked: SlotAsked,
): Promise<WeighedSlot | SlotOutcome> => {
  const { row, worn, caller } = asked;
  const { run, parts, plan: shared } = opened;
  const { slot } = row;
  const place = { slot, worn };
  const blank = await blankOutputs(opened, asked);
  if (!blank.ok) {
    return { ...place, kind: 'refused', refusal: blank.error };
  }
  run.step(`weighing the lines of ${slot}`);
  const planned = await planSlot(
    { row, worn, ...blank.value },
    { ...shared, caller },
    { parts, signal: run.signal },
  );
  return planned.kind === 'planned'
    ? { kind: 'weighed', worn, caller, planned }
    : { ...place, ...planned };
};

/** Opens the search of a weighed slot, or says why there is none. */
export const searchWeighed = (
  opened: Opened,
  { worn, caller, planned }: WeighedSlot,
  report: (soFar: LookedSlot) => void,
): OpenSlot | SlotOutcome => {
  const { plan, notes } = planned;
  const { slot } = plan.row;
  const place = { slot, worn };
  const outcome = (looks: SlotLooks): LookedSlot => ({
    ...place,
    ...{ kind: 'looked', plan, notes, looks },
  });
  const search = searchFor(
    opened,
    {
      ...{ slot, caller },
      report: (looks) => {
        report(outcome(looks));
      },
    },
    planned,
  );
  if (!search.ok) {
    const { code, reason } = search.error;
    const message = `${slot} was not searched: ${reason}.`;
    return { ...place, kind: 'refused', refusal: { code, message } };
  }
  return { search: search.value, outcome };
};

/** Both at once: a slot weighed and its search opened. */
export const openSlot = async (
  opened: Opened,
  asked: SlotAsked,
  report: (soFar: LookedSlot) => void,
): Promise<OpenSlot | SlotOutcome> => {
  const weighed = await weighSlot(opened, asked);
  return weighed.kind === 'weighed' ? searchWeighed(opened, weighed, report) : weighed;
};

export const isOpen = (slot: OpenSlot | SlotOutcome): slot is OpenSlot => 'search' in slot;

/** A slot's outcome when the run ends before it was searched. */
export const endedOutcome = (
  place: Pick<SlotOutcome, 'slot' | 'worn'>,
  ended: string,
): SlotOutcome => ({ ...place, kind: 'skipped', why: `the run ended before it, ${ended}` });

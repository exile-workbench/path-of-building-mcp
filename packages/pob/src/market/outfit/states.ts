// The build in another state, for example with its banner down: what a set may not take away there. A set is measured in it, and until then its margins there are guessed for the search.
import type { Result } from '@exile-workbench/contracts';
import type { Refusal } from '../../answers/answer.ts';
import { numberOf, valueOf } from '../../answers/value.ts';
import type { BuildFacts, Measurement, Outputs, SkillGroup } from '../../engine/protocol.ts';
import { stateRefusal } from '../../measure/no-numbers.ts';
import type { AskedState } from '../../measure/place.ts';
import type { MeasuredRow, Row } from '../../measure/row.ts';
import { outputsAfter } from '../plan/slot-plan.ts';
import type { Opened } from '../upgrade-run.ts';
import type { UpgradeBuild } from '../upgrade-types.ts';
import { ELEMENTS, KEPT_SHARE, setRules, squireHolds, type Hold, type SetRules } from './rules.ts';
import type { Broken } from './sets.ts';

/** PoB's config option of both games (`vendor/pob2/src/Modules/ConfigOptions.lua:203`). */
export const BANNER = 'bannerPlanted';

const bannerIn = ({ enabled, gems }: SkillGroup): string | null =>
  (enabled ? gems.find((gem) => gem.enabled && gem.name.endsWith(' Banner'))?.name : null) ?? null;

/**
 * The state a build with a planted banner is in when it is down, none where no banner of it goes down. `bannerPlanted` is one switch for
 * every banner, those an item casts by itself too: beside one of these only what the player plants by hand is switched off.
 */
export const bannerDown = ({ config, skillGroups }: BuildFacts): readonly AskedState[] => {
  if (config.input.get(BANNER) !== true) {
    return [];
  }
  const banners = skillGroups.flatMap((group) => {
    const name = bannerIn(group);
    return name === null ? [] : [{ name, group }];
  });
  if (banners.every(({ group }) => group.grantedBy === null)) {
    return [
      { name: `${BANNER} = false`, changes: [{ kind: 'config', option: BANNER, value: false }] },
    ];
  }
  const byHand = banners.filter(({ group }) => group.grantedBy === null);
  return byHand.length === 0
    ? []
    : [
        {
          name: `${byHand.map(({ name }) => name).join(' and ')} planted by hand: off`,
          changes: byHand.map(({ group: { position: group } }) => ({
            ...{ kind: 'skill-choices', group, skill: 1, on: 'off' },
          })),
        },
      ];
};

/** What a set has in a state, beside the build now in the same state. */
export type StateTold = {
  readonly name: string;
  readonly figures: readonly {
    readonly what: string;
    readonly now: number | null;
    readonly after: number | null;
  }[];
  readonly broken: readonly Broken[];
  /** Why it has no numbers there. Absent = it has. */
  readonly noNumbers?: string;
};

type StatesAsk = {
  readonly build: UpgradeBuild;
  readonly alsoIn: readonly AskedState[];
  readonly hold: readonly Hold[];
  readonly later: boolean;
};

type StateAsk = {
  readonly state: AskedState;
  /** The build with the changes of the state alone. */
  readonly row: MeasuredRow;
  readonly base: Measurement;
  readonly hold: readonly Hold[];
  readonly later: boolean;
};

const shareKept = (asked: number, now: number | null): number => {
  if (now === Infinity) {
    return KEPT_SHARE;
  }
  return now === null || now <= 0 ? 1 : Math.min(1, Math.max(KEPT_SHARE, asked / now));
};

/** A floor the build itself is under in a state: what was asked, what it has there, and what the sets are held to there. */
export type LowerFloor = Hold & { readonly asked: number; readonly has: number };

/**
 * A floor the build misses in the state is held there at what the build has there, less the room the floor leaves as the build is given,
 * and never more than the 1% that is rounding: a floor far under what the build has now would let a set take as much there unsaid.
 */
const lowerFloors = (
  hold: readonly Hold[],
  { given, there }: { readonly given: Outputs; readonly there: Outputs },
): readonly LowerFloor[] =>
  hold.flatMap(({ stat, least: asked }) => {
    const [now, has] = [numberOf(given, stat), numberOf(there, stat)];
    if (has === null || has >= asked) {
      return [];
    }
    return [{ stat, asked, has, least: has <= 0 ? has : has * shareKept(asked, now) }];
  });

/** Every output of `after` told against `from`. */
const movedBetween = (from: Outputs, after: Outputs): MeasuredRow['moved'] =>
  [...new Set([...from.keys(), ...after.keys()])]
    .filter((name) => !Object.is(from.get(name), after.get(name)))
    .map((name) => ({ name, from: valueOf(from.get(name)), to: valueOf(after.get(name)) }));

export class SetState {
  readonly asked: AskedState;
  /** The floors the build itself is under here. */
  readonly floors: readonly LowerFloor[];
  readonly #base: Measurement;
  /** The build in the state. */
  readonly #now: Outputs;
  readonly #rules: SetRules;
  /** What the state itself breaks: no set can answer for it. */
  readonly #brokenNow: ReadonlySet<string>;
  readonly #figures: readonly string[];
  /** The figures with a floor that are no resistance: damage and pools multiply. */
  readonly #shares: ReadonlySet<string>;

  constructor({ state, row, base, hold, later }: StateAsk) {
    this.asked = state;
    this.#base = base;
    this.#now = outputsAfter(base, row);
    const there: Measurement = { outputs: this.#now, facts: base.facts };
    this.floors = lowerFloors(hold, { given: base.outputs, there: this.#now });
    const asAsked = hold.filter(({ stat }) => !this.floors.some((floor) => floor.stat === stat));
    const held = [...asAsked, ...this.floors, ...squireHolds(there)];
    this.#rules = setRules({ base: there, hold: held, later });
    this.#brokenNow = new Set(this.#rules.brokenBy({ ...row, moved: [] }).map(({ what }) => what));
    this.#shares = new Set(hold.map(({ stat }) => stat).filter((stat) => !stat.includes('Resist')));
    this.#figures = [
      ...new Set([...ELEMENTS.map((type) => `${type}Resist`), ...held.map(({ stat }) => stat)]),
    ];
  }

  /**
   * A guess: the state takes from a set what it takes from the build now, a resistance point by point and a figure with a floor by its
   * share. So a set that loses a cap here is known without being measured.
   */
  marginsOf(row: Pick<Row, 'moved'>): readonly number[] {
    const [given, set] = [this.#base.outputs, outputsAfter(this.#base, row)];
    const guessed = new Map(this.#now);
    for (const [name, value] of set) {
      const [now, before] = [numberOf(this.#now, name), numberOf(given, name)];
      if (typeof value === 'number' && now !== null && before !== null) {
        guessed.set(name, this.#guess(name, { now, before, after: value }));
      }
    }
    // What has no size is counted in the state as given, and here only once it is measured.
    const moved = movedBetween(this.#now, guessed);
    return this.#rules.marginsOf({ moved, losses: [], wearable: null });
  }

  #guess(
    name: string,
    { now, before, after }: Readonly<Record<'now' | 'before' | 'after', number>>,
  ): number {
    if (before === Infinity) {
      return Math.min(now, after);
    }
    return this.#shares.has(name) && before > 0 ? (now * after) / before : now + after - before;
  }

  /** `row` = the set and the changes of the state together, told against the build as it is given. */
  told(row: Row): StateTold {
    const { name } = this.asked;
    if (row.reason !== null) {
      return { name, figures: [], broken: [], noNumbers: row.reason.message };
    }
    const after = outputsAfter(this.#base, row);
    const there = { ...row, moved: movedBetween(this.#now, after) };
    return {
      name,
      figures: this.#figures.map((what) => ({
        ...{ what, now: numberOf(this.#now, what), after: numberOf(after, what) },
      })),
      broken: this.#rules.brokenBy(there).filter(({ what }) => !this.#brokenNow.has(what)),
    };
  }
}

/** The build in each of the asked states, or why one of them has no numbers. */
export const statesOf = async (
  { parts, run, head: { base } }: Pick<Opened, 'parts' | 'run' | 'head'>,
  { build, alsoIn, hold, later }: StatesAsk,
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
      const why = row?.reason.message ?? 'no row came back';
      return { ok: false, error: stateRefusal(state.name, why) };
    }
    states.push(new SetState({ state, row, base, hold, later }));
  }
  return { ok: true, value: states };
};

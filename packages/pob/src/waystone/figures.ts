// What a state with modifiers of a waystone costs against the build as it is (S41 R38): hits survived, damage and recovery, or why there is no such number.
import { damageRows } from '../answers/damage.ts';
import { numberOf } from '../answers/value.ts';
import type { Measurement, Outputs } from '../engine/protocol.ts';
import { differingOutputs } from '../engine/reference.ts';

/** In %, one decimal, positive = lost. */
export type Losses = {
  readonly hitsLostPct: number;
  readonly damageLostPct: number;
  readonly recoveryLostPct: number;
};

export type Verdict =
  | ({ readonly kind: 'measured' } & Losses)
  /** PoB reads it and nothing of this build moves. */
  | { readonly kind: 'no-effect' }
  /** Dangerous, and no number exists for it. It is never safe. */
  | { readonly kind: 'not-measured' };

/** Never `TotalEHP`: it adds up the damage dealt until death, so an enemy that hits harder raises it. */
const HITS = 'TotalNumberOfHits';

const RECOVERY = [
  'LifeRegenRecovery',
  'EnergyShieldRegenRecovery',
  'EnergyShieldRecharge',
  'LifeLeechGainRate',
  'EnergyShieldLeechGainRate',
] as const;

/**
 * What the enemy sends before the build meets it, and how far a resistance is from its cap. These move also when the build
 * takes the modifier with no loss: chaos damage on a build immune to it, a curse on one far over its caps.
 */
const NOT_THE_BUILD =
  /[Ee]nemy|TakenDamage$|^TotalEHP$|^Missing[A-Z][a-z]+Resist$|Resist(?:OverCap|Total)$/;

const lostPct = (from: number, to: number): number => {
  if (from <= 0 || from === to) {
    return 0;
  }
  // From no end to an end everything is lost. The other way there is no end to the gain, which JSON cannot hold.
  const share = Number.isFinite(from) ? 1 - to / from : 1;
  return Number.isFinite(share) ? Math.round(share * 1000) / 10 : -100;
};

/** The main skill's figure, its minion's where a minion deals the damage. */
const damageName = ({ outputs, facts }: Measurement): string =>
  damageRows(outputs, facts)[0]?.name ?? 'CombinedDPS';

/** The losses of a state. The recovery is the figure of it that moves the most. */
export const lossesOf = (base: Measurement, after: Outputs): Losses => {
  const lost = (name: string): number =>
    lostPct(numberOf(base.outputs, name) ?? 0, numberOf(after, name) ?? 0);
  return {
    hitsLostPct: lost(HITS),
    damageLostPct: lost(damageName(base)),
    recoveryLostPct: RECOVERY.map(lost).reduce(
      (most, each) => (Math.abs(each) > Math.abs(most) ? each : most),
      0,
    ),
  };
};

/**
 * 'no-effect' only when PoB moved nothing of the build. When another number of it moved, for example the cast speed of a skill
 * PoB shows by one use, or the build has no figure that could move, the loss exists and is not known.
 */
export const verdictOf = (base: Measurement, after: Outputs): Verdict => {
  const losses = lossesOf(base, after);
  if (Object.values(losses).some((lost) => lost !== 0)) {
    return { kind: 'measured', ...losses };
  }
  const hasFigures = [HITS, damageName(base)].every(
    (name) => (numberOf(base.outputs, name) ?? 0) > 0,
  );
  const isStill = differingOutputs(base.outputs, after).every((name) => NOT_THE_BUILD.test(name));
  return { kind: hasFigures && isStill ? 'no-effect' : 'not-measured' };
};

// The options of PoB that say for the minion what another one says for the player, and the words for an option no number of a build hangs on.
import { isRead } from '../answers/squire.ts';
import type { BuildFacts } from '../engine/protocol.ts';

/** By the player's option. A test holds each pair against PoB's file: both write the same modifier, the second one into the minion. */
export const MINION_TWINS: Readonly<Record<string, string>> = {
  conditionFullLife: 'minionsConditionFullLife',
  conditionLowLife: 'minionsConditionLowLife',
  conditionFullEnergyShield: 'minionsConditionFullEnergyShield',
  conditionLeechingEnergyShield: 'minionsConditionLeechingEnergyShield',
  usePowerCharges: 'minionsUsePowerCharges',
  useFrenzyCharges: 'minionsUseFrenzyCharges',
  useEnduranceCharges: 'minionsUseEnduranceCharges',
  overridePowerCharges: 'minionsOverridePowerCharges',
  overrideFrenzyCharges: 'minionsOverrideFrenzyCharges',
  overrideEnduranceCharges: 'minionsOverrideEnduranceCharges',
  buffOnslaught: 'minionBuffOnslaught',
  buffUnholyMight: 'minionbuffUnholyMight',
  buffChaoticMight: 'minionbuffChaoticMight',
  multiplierRage: 'multiplierMinionRage',
} as const;

type Side = Pick<BuildFacts, 'config' | 'squire'>;

const unreadText = (option: string, sides: readonly Side[]): string => {
  const twin = MINION_TWINS[option];
  const isTwinRead = twin !== undefined && sides.some((facts) => isRead(facts, twin));
  const said = `Nothing in this build reads the config option ${option}, so no value of it moves a number`;
  return isTwinRead ? `${said}. The one read for the minion is ${twin}` : said;
};

/** Null when there is none, or when a build of `sides` reads one of them. */
export const unreadOptionsText = (
  options: readonly string[],
  sides: readonly Side[],
): string | null =>
  options.length === 0 || options.some((option) => sides.some((facts) => isRead(facts, option)))
    ? null
    : options.map((option) => unreadText(option, sides)).join('. ');

// The run of `upgrades` (S42 R18 to R21): one slot whole, or a whole build. It answers what was ready whenever the run ends.
import type { Result } from '@exile-workbench/contracts';
import type { Refusal } from '../answers/answer.ts';
import { searchSlot } from './looks.ts';
import { rowFor, wornIn } from './plan/slot-plan.ts';
import { SPEND_LIMITS, type SlotRow } from './types.ts';
import {
  endedOutcome,
  finishedOf,
  isOpen,
  openRun,
  openSlot,
  upgradesOf,
  type Opened,
} from './upgrade-run.ts';
import { endText } from './end-text.ts';
import type {
  SlotOutcome,
  UpgradeAsk,
  UpgradeParts,
  UpgradeRun,
  Upgrades,
} from './upgrade-types.ts';
import { searchBuild } from './whole-build.ts';

const oneSlot = async (opened: Opened, row: SlotRow): Promise<Result<Upgrades, Refusal>> => {
  const { run, plan } = opened;
  const worn = wornIn(row.slot, plan.base);
  let outcome: SlotOutcome;
  try {
    const slot = await openSlot(opened, { row, worn, caller: plan.caller }, (soFar) => {
      run.report(upgradesOf(opened, [soFar], { ended: null, done: false }));
    });
    if (isOpen(slot)) {
      run.step(`searching ${row.slot}`);
      await searchSlot(slot.search);
      outcome = slot.outcome(slot.search.result());
    } else {
      outcome = slot;
    }
  } catch (error) {
    const ended = endText(run.signal, error);
    if (ended === null) {
      throw error;
    }
    outcome = endedOutcome({ slot: row.slot, worn }, ended);
  }
  if (outcome.kind === 'refused') {
    return { ok: false, error: outcome.refusal };
  }
  return { ok: true, value: await finishedOf(opened, [outcome]) };
};

export type UpgradesRun = {
  /** `type` names the kind of item for an empty slot that takes several (R6a). */
  readonly slot: (
    ask: UpgradeAsk & { readonly slot: string; readonly type: string | null },
    run: UpgradeRun,
  ) => Promise<Result<Upgrades, Refusal>>;
  readonly all: (ask: UpgradeAsk, run: UpgradeRun) => Promise<Result<Upgrades, Refusal>>;
};

/** Both reject with the signal's reason only while nothing is measured yet. */
export const createUpgrades = (parts: UpgradeParts): UpgradesRun => ({
  slot: async (ask, run) => {
    const { slot, type } = ask;
    const purpose = `pob upgrades ${slot}`;
    const opened = await openRun(parts, {
      ...{ ask, run, purpose, scope: 'slot', limits: SPEND_LIMITS.slot, slots: [slot] },
    });
    if (!opened.ok) {
      return opened;
    }
    const row = rowFor(slot, type, opened.value.plan);
    return row.ok ? oneSlot(opened.value, row.value) : row;
  },
  all: async (ask, run) => {
    const purpose = 'pob upgrades all';
    const opened = await openRun(parts, {
      ...{ ask, run, purpose, scope: 'all', limits: SPEND_LIMITS.build, slots: [] },
    });
    return opened.ok ? searchBuild(opened.value) : opened;
  },
});

// What every call of a command has in common, made once for a Pob: the one way to measure, the held runs, what is read once, and the guide of a line beside what is offered to buy (S41 R37, S43 R42).
import { lossesOf } from '../compare/difference.ts';
import { followSources } from '../compare/sources-follow.ts';
import { whyOf } from '../compare/why-zero.ts';
import { createGuideRows } from '../guide/guide-row.ts';
import { createGuide } from '../measure/guide.ts';
import { createMeasureOnRecord } from '../measure/on-record.ts';
import { createRuns } from '../runs/runs.ts';
import { createWeights } from '../market/plan/weights.ts';
import { measure } from './ask-engine.ts';
import type { Call, PobDeps } from './command.ts';
import { weighPage } from './market-parts.ts';
import { createRunLog } from './run-log.ts';

export const inCommonOf = (deps: PobDeps): Omit<Call, 'signal'> => {
  const { engines, builds, lines, versions, clock } = deps;
  const guide = createGuide();
  const inCommon: Omit<Call, 'signal'> = {
    ...{ ...deps, guide, optionsHeld: new Map(), namesHeld: new Map() },
    runs: createRuns({ clock, newId: deps.newRunId }),
    logRun: createRunLog(deps),
    weightsOf: createWeights({ ask: weighPage(engines) }).weightsOf,
    measure: createMeasureOnRecord({
      ...{ ask: engines.ask, builds, versions },
      prepare: followSources,
      describe: (game, tried) => ({ ...lossesOf(game, tried), ...whyOf(game, tried) }),
    }),
  };
  // Several calls share one reading of a guide, so it belongs to none of them: the pool's own limit ends it.
  const { signal } = new AbortController();
  guide.registerGuide(
    createGuideRows({
      lines,
      factsOf: async (build) => {
        const read = await measure(build, [], { ...inCommon, signal });
        return read.ok ? { ok: true, value: read.value.facts } : read;
      },
    }),
  );
  return inCommon;
};

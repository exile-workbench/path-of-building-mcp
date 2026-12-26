// What a played `measure` says of a row whose numbers alone are looked at. Test code only.
import type { TryNotes } from '../engine/try-notes.ts';
import type { createMeasure } from './measure.ts';

type Described = ReturnType<Parameters<typeof createMeasure>[0]['describe']>;

/** No loss, no gain, nothing moved, carried or left behind. */
export const nothingTold = (): Described => ({
  ...{ losses: [], gains: [], moved: [], wearable: null, carried: [], leftBehind: [] },
  ...{ notRead: [], zero: null, assumed: [] },
});

/** The notes of a try that met nothing worth a word. */
export const NO_NOTES: TryNotes = {
  ...{ notRead: [], noModel: [], conditions: [], carried: [], leftBehind: [], assumed: [] },
  ...{ removed: [], path: null, touched: [] },
} as const;

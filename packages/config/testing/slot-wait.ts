// The longest wait for a slot of a run (run-slots.ts): the hooks note each wait on their task, and the budget reporter prints the longest. Apart from run-slots.ts, whose hooks load only in a test. Exports SLOT_WAIT and longestWait.

/** The meta key of a task's wait, in ms. */
export const SLOT_WAIT = 'slotWaitMs';

type Waited = { readonly name: string; readonly meta: object };

/** `slots: longest wait <s> s: <task>`, or null where nothing took a slot. */
export const longestWait = (tasks: readonly Waited[]): string | null => {
  const waits = tasks
    .map(({ name, meta }) => ({ name, ms: Number(Reflect.get(meta, SLOT_WAIT)) }))
    .filter(({ ms }) => Number.isFinite(ms))
    .toSorted((a, b) => b.ms - a.ms);
  const [longest] = waits;
  return longest === undefined
    ? null
    : `slots: longest wait ${(longest.ms / 1000).toFixed(1)} s of ${String(waits.length)}: ${longest.name}`;
};

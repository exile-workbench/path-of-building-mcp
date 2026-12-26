// @layer unit. The timer that ends a stop that hangs: it fires at its time, and never once it is cancelled.
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { createClock } from './clock.ts';

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

it('fires a timer at its time, and not one that was cancelled', () => {
  const clock = createClock();
  const fired: string[] = [];
  clock.setTimer(50, () => fired.push('kept'));
  const cancel = clock.setTimer(50, () => fired.push('cancelled'));
  cancel();

  vi.advanceTimersByTime(49);
  expect(fired).toEqual([]);
  vi.advanceTimersByTime(1);
  expect(fired).toEqual(['kept']);
});

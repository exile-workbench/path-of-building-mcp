// @layer unit. S42 R23, R28: an age reads in minutes, hours or days, and past a day it is old.
import { describe, expect, it } from 'vitest';
import { ageText, agoText, isOld } from './age.ts';

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

describe('an age', () => {
  it('reads in minutes under 2 hours, in hours under 2 days, then in days', () => {
    const ages = [MINUTE, 119 * MINUTE, 2 * HOUR, 47 * HOUR, 2 * DAY, 105_143 * MINUTE];
    expect(ages.map(ageText)).toEqual([
      ...['1 minute', '119 minutes', '2 hours', '47 hours', '2 days', '73 days'],
    ]);
  });

  it('is just now under a minute, and never below 0', () => {
    expect([59_000, -5 * MINUTE, MINUTE].map(agoText)).toEqual([
      ...['just now', 'just now', '1 minute ago'],
    ]);
    expect(ageText(-5 * MINUTE)).toBe('0 minutes');
  });

  it('is old past a day', () => {
    expect([DAY, DAY + 1].map(isOld)).toEqual([false, true]);
  });
});

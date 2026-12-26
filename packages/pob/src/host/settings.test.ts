// @layer unit. What a host accepts as the most engines and as a folder of builds: the ends of the range, a drive letter, and no share.
import { describe, expect, it } from 'vitest';
import { BuildsFolderSchema, MaxEnginesSchema } from './settings.ts';

describe('the most engines', () => {
  it.each([
    ['auto', true],
    [1, true],
    [16, true],
    [0, false],
    [17, false],
    [1.5, false],
    ['4', false],
  ])('%j is accepted: %s', (value, accepted) => {
    expect(MaxEnginesSchema.safeParse(value).success).toBe(accepted);
  });
});

describe('a folder of builds', () => {
  it.each([
    ['', true],
    ['C:\\Builds', true],
    ['d:/Builds', true],
    ['Builds', false],
    ['C:Builds', false],
    ['\\\\server\\share', false],
    [`C:\\${'b'.repeat(258)}`, false],
  ])('%j is accepted: %s', (value, accepted) => {
    expect(BuildsFolderSchema.safeParse(value).success).toBe(accepted);
  });
});

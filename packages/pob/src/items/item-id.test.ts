// @layer unit. S41 R5: one id for one item text, whatever its line ends and the blank lines around it.
import { describe, expect, it } from 'vitest';
import { itemIdOf } from './item-id.ts';

const TEXT = 'Rarity: UNIQUE\nMjölner – x\n\nGavel';

describe('the id of an item text', () => {
  it('is i and 12 hex digits of the SHA-256 of its UTF-8 text', () => {
    // sha256 of 'abc', the first vector of FIPS 180-2.
    expect(itemIdOf('abc')).toBe('iba7816bf8f01');
  });

  it('is the same with Windows line ends and blank lines around it', () => {
    expect(itemIdOf(`\r\n  \r\n${TEXT.replaceAll('\n', '\r\n')}\r\n\r\n`)).toBe(itemIdOf(TEXT));
  });

  it('is another one for another line, a blank line inside, or a blank before a word', () => {
    const others = [TEXT, TEXT.replace('\n\n', '\n'), ` ${TEXT}`, TEXT.replace('ö', 'o')];
    expect(new Set(others.map(itemIdOf)).size).toBe(others.length);
  });

  it('is there for an empty text too', () => {
    expect(itemIdOf('\n \n')).toBe(itemIdOf(''));
  });
});

// @layer unit. S40 R9, R9b: an export code gives back its bytes, and every broken one is refused by name, a small code that grows past the limit at that limit.
import { deflateRawSync, deflateSync, gzipSync } from 'node:zlib';
import { readFixture } from '@exile-workbench/config/testing';
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { decodeExportCode } from './export-code.ts';

const LIMIT = 10_000_000;
const codeOf = (bytes: Uint8Array): string => Buffer.from(bytes).toString('base64url');
const refusalOf = (code: string, limit = LIMIT): string => {
  const read = decodeExportCode(code, limit);
  return read.ok ? 'taken' : read.error;
};
const TEXT = Buffer.from('<PathOfBuilding>some text to pack</PathOfBuilding>');
const CODE = codeOf(deflateSync(TEXT));

describe('an export code', () => {
  it('gives back the bytes it was made of, padded, broken into lines or not', () => {
    fc.assert(
      fc.property(fc.uint8Array(), (bytes) => {
        const read = decodeExportCode(codeOf(deflateSync(bytes)), LIMIT);
        expect(read.ok && Buffer.from(read.value).equals(bytes)).toBe(true);
      }),
    );
    const padded = `${CODE}${'='.repeat((4 - (CODE.length % 4)) % 4)}`;
    for (const code of [padded, `\n ${CODE}\r\n`, `${CODE.slice(0, 20)}\n${CODE.slice(20)}`]) {
      const read = decodeExportCode(code, LIMIT);
      expect(read.ok && Buffer.from(read.value).equals(TEXT)).toBe(true);
    }
  });

  it('is taken in both alphabets, as PoB takes them', () => {
    // Stored, not packed: the bytes of the text stand in the code as they are.
    const bytes = Buffer.from([0, 0, 0xfb, 0xff, 0xbf, 0xfb, 0xff, 0xbf]);
    const packed = deflateSync(bytes, { level: 0 });
    const urlSafe = packed.toString('base64url');
    const standard = packed.toString('base64');
    expect(
      ['-', '_'].every((char) => urlSafe.includes(char)),
      urlSafe,
    ).toBe(true);
    expect(
      ['+', '/'].every((char) => standard.includes(char)),
      standard,
    ).toBe(true);
    for (const code of [urlSafe, standard, urlSafe.replace('-', '+'), ` ${standard}\r\n`]) {
      const read = decodeExportCode(code, LIMIT);
      expect(read.ok ? Buffer.from(read.value) : read.error, code).toEqual(bytes);
    }
  });

  it('of a recorded build opens on its XML', () => {
    const file = readFixture('apps/browser-ext/test/fixtures/pobbin/build1.pob.txt');
    const read = decodeExportCode(file.split('\n', 1)[0] ?? '', LIMIT);
    expect(read.ok && Buffer.from(read.value).toString('utf8', 0, 38)).toBe(
      '<?xml version="1.0" encoding="UTF-8"?>',
    );
    expect(refusalOf(file)).toContain('outside base64');
  });

  it.each([
    ['nothing', ' \n', 'is empty'],
    ['a link', 'https://pobb.in/abc', 'outside base64'],
    ['a pad in the middle', `${CODE.slice(0, 8)}=${CODE.slice(8)}`, 'outside base64'],
    ['a cut stream', codeOf(deflateSync(TEXT).subarray(0, -6)), 'is cut'],
    ['bytes behind the stream', codeOf(Buffer.concat([deflateSync(TEXT), TEXT])), 'behind its end'],
    [
      'a second stream behind it',
      codeOf(Buffer.concat([deflateSync(TEXT), deflateSync(TEXT)])),
      'behind its end',
    ],
    ['gzip', codeOf(gzipSync(TEXT)), 'no whole zlib stream'],
    ['a raw stream', codeOf(deflateRawSync(TEXT)), 'no whole zlib stream'],
    ['plain text', codeOf(TEXT), 'no whole zlib stream'],
  ])('with %s is refused', (_, code, reason) => {
    expect(refusalOf(code)).toContain(reason);
  });

  it('is cut at any place and never taken', () => {
    const bytes = deflateSync(TEXT);
    for (let end = 1; end < bytes.length; end += 1) {
      expect(refusalOf(codeOf(bytes.subarray(0, end)))).toContain('is cut');
    }
  });

  it('may hold the limit and not one byte more', () => {
    const code = codeOf(deflateSync(Buffer.alloc(5000)));
    expect(refusalOf(code, 5000)).toBe('taken');
    expect(refusalOf(code, 4999)).toContain('past the size limit');
  });
});

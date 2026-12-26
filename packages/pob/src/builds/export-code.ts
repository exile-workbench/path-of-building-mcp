// An export code of Path of Building into its bytes: base64 over zlib, the inflate itself held to a limit (S40 R9, R9b).
import { inflateSync } from 'node:zlib';
import type { Result } from '@exile-workbench/contracts';
import { z } from 'zod';

// Both alphabets, as PoB takes them (`Classes/ImportTab.lua`).
const ALPHABET = /^[\w+/-]+={0,2}$/u;

// With `info` zlib answers its engine too, whose count says how much of the input the stream took. Its types name the buffer alone.
const InflatedSchema = z.object({
  buffer: z.instanceof(Uint8Array),
  engine: z.object({ bytesWritten: z.number() }),
});

const refused = (error: string): Result<never, string> => ({ ok: false, error });

const inflateRefusal = (error: unknown): string => {
  const code = error instanceof Error && 'code' in error ? error.code : undefined;
  if (code === 'ERR_BUFFER_TOO_LARGE') {
    return 'the export code grows past the size limit';
  }
  return code === 'Z_BUF_ERROR'
    ? 'the export code is cut: its zlib stream has no end'
    : 'the export code holds no whole zlib stream';
};

/** The bytes of a code, at most `maxBytes` of them, or why it is none. White space is dropped, line breaks inside a code too, anything behind its end is not. */
export const decodeExportCode = (code: string, maxBytes: number): Result<Uint8Array, string> => {
  const packed = code.replaceAll(/\s+/gu, '');
  if (packed === '') {
    return refused('the export code is empty');
  }
  if (!ALPHABET.test(packed)) {
    return refused('the export code holds characters outside base64');
  }
  const bytes = Buffer.from(packed, 'base64');
  let raw: unknown;
  try {
    raw = inflateSync(bytes, { maxOutputLength: maxBytes, info: true });
  } catch (error) {
    return refused(inflateRefusal(error));
  }
  const inflated = InflatedSchema.safeParse(raw);
  if (!inflated.success) {
    throw new Error('zlib answered another shape than its info form', { cause: inflated.error });
  }
  const { buffer, engine } = inflated.data;
  return engine.bytesWritten === bytes.length
    ? { ok: true, value: buffer }
    : refused('the export code has something behind its end');
};

// One file of the module on disk, its errors named: JSON read as a value, as absent, as broken or as not readable now, so no caller takes one for another.
import { parseJson } from '@exile-workbench/contracts';
import type { z } from 'zod';

/** The system's code of a failed disk call, null when it has none. */
export const codeOf = (error: unknown): string | null =>
  error instanceof Error && 'code' in error && typeof error.code === 'string' ? error.code : null;

/** Why a disk call failed, with no path and no content in it when the system gave a code. */
export const reasonOf = (error: unknown): string =>
  codeOf(error) ?? (error instanceof Error ? error.message : 'unknown error');

export type JsonFile<T> =
  | { readonly kind: 'value'; readonly value: T }
  | { readonly kind: 'absent' }
  /** Its bytes were read and are no such value. */
  | { readonly kind: 'broken'; readonly reason: string }
  | { readonly kind: 'unreadable'; readonly reason: string };

type Asked<T> = {
  readonly path: string;
  readonly schema: z.ZodType<T>;
  /** What the file is, for the reason. */
  readonly what: string;
};

const broken = (reason: string): JsonFile<never> => ({ kind: 'broken', reason });
const unread = (error: unknown): JsonFile<never> =>
  codeOf(error) === 'ENOENT' ? { kind: 'absent' } : { kind: 'unreadable', reason: reasonOf(error) };

const valueOf = <T>(bytes: Uint8Array, { schema, what }: Asked<T>): JsonFile<T> => {
  let text: string;
  try {
    text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    return broken('it is not UTF-8');
  }
  const read = parseJson(text, schema, what);
  return read.ok ? { kind: 'value', value: read.value } : broken(`it holds no ${what}`);
};

export const readJsonFile = async <T>(
  files: { readonly readBytes: (path: string) => Promise<Uint8Array> },
  asked: Asked<T>,
): Promise<JsonFile<T>> => {
  let bytes: Uint8Array;
  try {
    bytes = await files.readBytes(asked.path);
  } catch (error) {
    return unread(error);
  }
  return valueOf(bytes, asked);
};

/** Removes a file that may stay when it has to: answers why it stays, null when it is gone. */
export const removeIfPossible = async (
  files: { readonly removeFile: (path: string) => Promise<void> },
  path: string,
): Promise<string | null> => {
  try {
    await files.removeFile(path);
    return null;
  } catch (error) {
    return reasonOf(error);
  }
};

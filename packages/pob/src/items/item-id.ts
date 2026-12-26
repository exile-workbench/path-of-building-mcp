// The id of an item text (S41 R5): its content, so one text has one id on every machine and after every restart.
import { createHash } from 'node:crypto';

/** `i` and the first 12 hex digits of the SHA-256 of the text, with line ends made `\n` and outer blank lines cut. */
export const itemIdOf = (text: string): string => {
  const lines = text.replaceAll(/\r\n?/gu, '\n').split('\n');
  const isFilled = (line: string): boolean => line.trim() !== '';
  const form = lines.slice(lines.findIndex(isFilled), lines.findLastIndex(isFilled) + 1).join('\n');
  return `i${createHash('sha256').update(form).digest('hex').slice(0, 12)}`;
};

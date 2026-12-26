// The lines that name a modifier of the formula and give nothing now, each with its reason (S44 R15).
import { ordinal } from '../builds/build-id.ts';
import type { OffLine, ReadValues } from '../engine/explain-request.ts';
import type { LineOff } from './explanation.ts';
import { madeBy, modifierWords } from './item-line.ts';
import { nameOfSource } from './sources.ts';
import type { SourceFacts } from './taken-off.ts';

export type IdleLine = LineOff & { readonly code: OffLine['reason']['code'] };

const reasonText = (reason: OffLine['reason']): string =>
  reason.code === 'condition-off'
    ? `it counts only under a condition that is not met: ${reason.condition}`
    : `it counts for other skills or hits: ${reason.types.map(modifierWords).join(', ')}`;

/** Each line once, in a fixed order. One that counts in another group of the formula does count. */
export const offLines = (
  { groups }: Pick<ReadValues, 'groups'>,
  about: SourceFacts,
): readonly IdleLine[] => {
  const read = groups.flatMap((group) => (group.failed === null ? [group] : []));
  const wordsOf = (line: Pick<OffLine, 'source' | 'modifier'>): Pick<LineOff, 'of' | 'line'> => ({
    of: nameOfSource(line.source, about),
    line: madeBy(line, about.facts) ?? modifierWords(line.modifier),
  });
  const counted = new Set(
    read.flatMap(({ lines }) => lines.map((line) => JSON.stringify(wordsOf(line)))),
  );
  const idle = read
    .flatMap(({ off }) => off)
    .flatMap((line): readonly IdleLine[] => {
      const words = wordsOf(line);
      return counted.has(JSON.stringify(words))
        ? []
        : [{ ...words, reason: reasonText(line.reason), code: line.reason.code }];
    });
  const once = new Map(idle.map((line) => [JSON.stringify(line), line]));
  return [...once].toSorted(([a], [b]) => ordinal(a, b)).map(([, line]) => line);
};

// The end of a held run in the words of an answer (S42 R21).
import { isReasonOf } from '../measure/measure.ts';

/** The run's own end in words, null when `error` is a fault. */
export const endText = (signal: AbortSignal, error: unknown): string | null => {
  if (!signal.aborted || !isReasonOf(signal, error)) {
    return null;
  }
  const reason: unknown = signal.reason;
  return reason instanceof Error ? reason.message : 'cancelled';
};

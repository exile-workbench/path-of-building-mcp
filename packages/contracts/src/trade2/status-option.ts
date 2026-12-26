// TradeStatusOption (S1 R7): the four trade2 `query.status.option` values.
import { z } from 'zod';
import type { SameType } from '../common/type-equal.ts';

/** `securable` = instant buyout (verified live 11.10.2026, probe 34 `f/summary.json`). Another value answers 400 "Unknown status type". */
export type TradeStatusOption = 'securable' | 'available' | 'online' | 'any';

const tradeStatusOptionRaw = z.enum(['securable', 'available', 'online', 'any']);
export const TradeStatusOptionSchema: z.ZodType<TradeStatusOption> =
  tradeStatusOptionRaw satisfies SameType<TradeStatusOption, typeof tradeStatusOptionRaw>;

// Branded amounts of S1 data and R3: Chaos and Divine (finite, >= 0) and Money, an amount in a named currency.
import { z } from 'zod';
import type { SameType } from './type-equal.ts';
import { CurrencyIdSchema, type CurrencyId } from './ids.ts';

export type Chaos = number & z.$brand<'Chaos'>;

const chaosRaw = z.number().min(0).brand<'Chaos'>();
export const ChaosSchema: z.core.$ZodBranded<z.ZodNumber, 'Chaos'> = chaosRaw satisfies SameType<
  Chaos,
  typeof chaosRaw
>;

export type Divine = number & z.$brand<'Divine'>;

const divineRaw = z.number().min(0).brand<'Divine'>();
export const DivineSchema: z.core.$ZodBranded<z.ZodNumber, 'Divine'> = divineRaw satisfies SameType<
  Divine,
  typeof divineRaw
>;

export type Money = {
  readonly amount: number;
  readonly currency: CurrencyId;
};

const moneyRaw = z.strictObject({
  amount: z.number(),
  currency: CurrencyIdSchema,
});
export const MoneySchema: z.ZodType<Money> = moneyRaw satisfies SameType<Money, typeof moneyRaw>;

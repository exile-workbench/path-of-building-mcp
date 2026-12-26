// Trade2SearchBody (S1 R7): the strict search body M1 sends, status securable and sort price asc only.
import { z } from 'zod';
import type { SameType } from '../common/type-equal.ts';
import type { TradeStatusOption } from './status-option.ts';

/**
 * `securable` = instant buyout (verified live 11.10.2026): another option neither compiles nor parses.
 * `stats` and `filters` are passed as GGG reads them. S3 builds them.
 */
export type Trade2SearchBody = {
  readonly query: {
    readonly status: { readonly option: Extract<TradeStatusOption, 'securable'> };
    readonly type?: string;
    readonly name?: string;
    readonly stats?: readonly Readonly<Record<string, unknown>>[];
    readonly filters?: Readonly<Record<string, unknown>>;
  };
  readonly sort: { readonly price: 'asc' };
};

const trade2SearchBodyRaw = z.strictObject({
  query: z.strictObject({
    status: z.strictObject({ option: z.literal('securable') }),
    type: z.string().exactOptional(),
    name: z.string().exactOptional(),
    stats: z.array(z.record(z.string(), z.unknown())).exactOptional(),
    filters: z.record(z.string(), z.unknown()).exactOptional(),
  }),
  sort: z.strictObject({ price: z.literal('asc') }),
});
export const Trade2SearchBodySchema: z.ZodType<Trade2SearchBody> =
  trade2SearchBodyRaw satisfies SameType<Trade2SearchBody, typeof trade2SearchBodyRaw>;

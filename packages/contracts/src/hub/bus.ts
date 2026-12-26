// The Hub bus frames (S14 HS4, R12, R14, R15): the client's one auth frame, the daemon's hello, event and telemetry frames, and the kind grammar.
import { z } from 'zod';
import { DaemonTokenSchema } from '../common/daemon.ts';
import type { SameType } from '../common/type-equal.ts';

/**
 * A plain JSON object (finite numbers only), checked at runtime by the publisher and by the schema. Its
 * values are typed unknown: SameType's DeepMutable over a recursive JSON type is too deep (TS2589), and
 * a consumer parses each kind's data by that kind's own schema.
 */
export type JsonObject = { readonly [key: string]: unknown };

/** `<calling module name>.<name>`. */
export const BUS_KIND: RegExp = /^[a-z][a-z0-9-]*\.[a-z][a-z0-9.-]{0,63}$/u;

/** The only frame a client sends: the first one, within the auth window. */
export type BusAuthFrame = { readonly type: 'auth'; readonly token: string };

export type BusFrame =
  | {
      readonly type: 'hello';
      readonly protocol: 1;
      readonly version: string;
      readonly revision: string;
      readonly seq: number;
    }
  | {
      readonly type: 'event' | 'telemetry';
      readonly seq: number;
      readonly at: number;
      readonly kind: string;
      readonly data: JsonObject;
    };

const busAuthFrameRaw = z.strictObject({
  type: z.literal('auth'),
  token: DaemonTokenSchema,
});
export const BusAuthFrameSchema: z.ZodType<BusAuthFrame> = busAuthFrameRaw satisfies SameType<
  BusAuthFrame,
  typeof busAuthFrameRaw
>;

const seq = z.int().min(0);

const isJson = (data: unknown): boolean => z.json().safeParse(data).success;

const busFrameRaw = z.union([
  z.strictObject({
    type: z.literal('hello'),
    protocol: z.literal(1),
    version: z.string(),
    revision: z.string(),
    seq,
  }),
  z.strictObject({
    type: z.enum(['event', 'telemetry']),
    seq,
    at: z.number(),
    kind: z.string().regex(BUS_KIND),
    data: z.record(z.string(), z.unknown()).refine(isJson, 'data is not a JSON object'),
  }),
]);
export const BusFrameSchema: z.ZodType<BusFrame> = busFrameRaw satisfies SameType<
  BusFrame,
  typeof busFrameRaw
>;

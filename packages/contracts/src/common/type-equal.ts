// S1 R4 / AC4: the compile-time check that a schema's z.output and its declared type are one type. Declared types are readonly (TS-TYPE-30) and zod infers mutable members, so both sides pass through one DeepMutable, brands kept.
import type { z } from 'zod';

type Primitive = string | number | boolean | bigint | symbol | null | undefined;

/** Drops readonly at every depth. A primitive, a branded one included, stays as it is. */
type DeepMutable<T> = T extends Primitive ? T : { -readonly [K in keyof T]: DeepMutable<T[K]> };

/** True exactly when A and B are the same type, not only assignable both ways. */
type Equal<A, B> =
  // eslint-disable-next-line @typescript-eslint/no-unnecessary-type-parameters -- the identity test needs a generic G read once on each side
  (<G>() => G extends A ? 1 : 2) extends <G>() => G extends B ? 1 : 2 ? true : false;

/**
 * Raw itself when its output equals Declared, else never. Each family file writes
 * `export const XSchema: ... = xRaw satisfies SameType<X, typeof xRaw>`, so any difference fails tsc.
 */
export type SameType<Declared, Raw extends z.core.$ZodType> =
  Equal<DeepMutable<Declared>, DeepMutable<z.output<Raw>>> extends true ? Raw : never;

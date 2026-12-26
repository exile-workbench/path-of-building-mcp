// Status (S1 R19): the strict answer of GET /status, built from memory, with StoreHealth and S2's BankStatus as its parts.
import { z } from 'zod';
import type { SameType } from '../common/type-equal.ts';
import { BankStatusSchema, type BankStatus } from '../bank/status.ts';
import { GameSchema, type Game } from '../common/ids.ts';
import { parseWith } from '../common/parse.ts';
import type { ContractViolation } from '../common/violation.ts';
import type { Result } from '../result.ts';
import { WorkerRowSchema, type WorkerRow } from '../jobs/worker-row.ts';
import { GGG_SCHEMA_NAMES, type GggSchemaName } from './ggg-schema-name.ts';
import { StoreHealthSchema, type StoreHealth } from './store-health.ts';
import { LeagueWatchesSchema, type LeagueWatches } from '../settings/league-watch.ts';

export type ModuleState = 'starting' | 'ready' | 'failed' | 'off';

/** The trade module's error with no plain e-mail as its contact (S3 R3): then nothing leaves this PC, poe.ninja's reads included. */
export const NO_CONTACT_ERROR = 'Add your e-mail in Configure';

/** The same module while an e-mail saved since its start waits: it reads the contact at a start alone. */
export const CONTACT_WAITS_ERROR = 'Your e-mail is saved, it applies after the daemon restarts';

/** Why nothing is sent: the trade module's error when it is for want of a contact, else null. */
export const unsentReason = (modules: Status['modules']): string | null =>
  modules.find(
    ({ name, error }) =>
      name === 'trade' && (error === NO_CONTACT_ERROR || error === CONTACT_WAITS_ERROR),
  )?.error ?? null;

/** One `/status` workers row (S10 R1): the jobs family's row, `kind` and `progress` included. */
export type WorkerStatus = WorkerRow;

export type ViolationCount = {
  readonly count: number;
  readonly lastAtMs: number;
  readonly lastPath: string;
};

export type Status = {
  readonly ok: true;
  readonly version: string;
  readonly revision: string;
  readonly protocol: 1;
  readonly uptimeMs: number;
  readonly ready: boolean;
  readonly config: {
    readonly port: number;
    readonly poe2League: string;
    /** S25 R11: the PoE1 league, '' when none is set. Exact-optional, the daemon always sends it (D-S25-5). */
    readonly poe1League?: string;
    readonly accountName: string;
  };
  readonly session: boolean;
  /** PROPOSED 11.12.2026: true = a cookie is stored and the site refused it on its last use; absent = not so. */
  readonly sessionRefused?: true;
  readonly store: StoreHealth | null;
  /** S25 R11: the PoE1 store's health, null when its open failed. Exact-optional, the daemon always sends it (D-S25-5). */
  readonly storePoe1?: StoreHealth | null;
  readonly modules: readonly {
    readonly name: string;
    readonly state: ModuleState;
    readonly error: string | null;
  }[];
  readonly workers: readonly WorkerStatus[];
  /** S8 R33, spec Q9: the poe.ninja pass age, null while no ninja module runs. S17 R28: the age of the served row that read a unique type. */
  readonly ninja: {
    readonly passAgeMs: number | null;
    readonly uniquesAgeMs: number | null;
    /** S23 R26: the stored PoE1 dense pass's age, null with none; absent while no ninja-poe1 module runs (D-S23X-3). */
    readonly poe1PassAgeMs?: number | null;
  } | null;
  /** S13 R40 (plan decision P8): the learning drain from memory, null while no liquidity module runs. */
  readonly liquidity: {
    readonly backlog: number;
    readonly unreadable: number;
    readonly stuck: { readonly checkId: number; readonly failures: number } | null;
  } | null;
  /** S30 R1, D-S30P-4: PoE1's drain and its last error's code, null with no PoE1 drain; absent while no liquidity module runs. */
  readonly liquidityPoe1?: {
    readonly backlog: number;
    readonly unreadable: number;
    readonly stuck: { readonly checkId: number; readonly failures: number } | null;
    readonly error: string | null;
  } | null;
  readonly budget: BankStatus | null;
  /** Always null since 26.12.2026: the guard of the old service that set it is gone; a contract only grows (TS-MOD-27). */
  readonly paused: { readonly reason: 'old-service-running'; readonly sinceMs: number } | null;
  readonly game: {
    readonly running: boolean | null;
    readonly reportedAtMs: number | null;
    readonly game?: Game;
  };
  readonly contracts: {
    readonly violations: Partial<Readonly<Record<GggSchemaName, ViolationCount>>>;
  };

  /** S48 R11: the plugins' counts only, names and errors sit behind the token in GET /v1/plugins. Exact-optional. */
  readonly plugins?: {
    readonly ready: number;
    readonly failed: number;
    readonly off: number;
    readonly identities: number;
  };
  /** S34 R10: the agent doors' hour counters, sent while the agent module runs. */
  readonly agent?: StatusAgent;
  /** S16 R37 (amendment of 09.12.2026): each game's league against the trade site's list. Exact-optional, the daemon always sends it. */
  readonly leagues?: LeagueWatches;
};

/** S34 R10, S35 R7: searches and fetches the agent doors sent this hour (no cap: the bank alone paces), and the character allowance. */
export type StatusAgent = {
  readonly searchesThisHour: number;
  readonly fetchesThisHour: number;
  readonly cap: null;
  readonly fetchCap: null;
  readonly characterCallsThisHour: number;
  readonly characterCap: number;
};

/** The agent counters' member schemas (isolatedDeclarations wants the type spelled out). */
export type StatusAgentShape = {
  readonly searchesThisHour: z.ZodInt;
  readonly fetchesThisHour: z.ZodInt;
  readonly cap: z.ZodNull;
  readonly fetchCap: z.ZodNull;
  readonly characterCallsThisHour: z.ZodInt;
  readonly characterCap: z.ZodInt;
};

export const statusAgentRaw: z.ZodObject<StatusAgentShape, z.core.$strict> = z.strictObject({
  searchesThisHour: z.int().min(0),
  fetchesThisHour: z.int().min(0),
  cap: z.null(),
  fetchCap: z.null(),
  characterCallsThisHour: z.int().min(0),
  characterCap: z.int().min(0),
});

const violationCountSchema = z.strictObject({
  count: z.int(),
  lastAtMs: z.int(),
  lastPath: z.string(),
});

// S13 R40's drain members, PoE2's as they are, PoE1's with its read error (S30 R1).
const drainRaw = z.strictObject({
  backlog: z.int().min(0),
  unreadable: z.int().min(0),
  stuck: z.strictObject({ checkId: z.int().min(1), failures: z.int().min(1) }).nullable(),
});

// S27 R13's and S48 R11's counts: no name, no error.
const countsRaw = z.strictObject({
  ready: z.int().min(0),
  failed: z.int().min(0),
  off: z.int().min(0),
  identities: z.int().min(0),
});

const statusRaw = z.strictObject({
  ok: z.literal(true),
  version: z.string(),
  revision: z.string(),
  protocol: z.literal(1),
  uptimeMs: z.int(),
  ready: z.boolean(),
  config: z.strictObject({
    port: z.int(),
    poe2League: z.string(),
    poe1League: z.string().exactOptional(),
    accountName: z.string(),
  }),
  session: z.boolean(),
  sessionRefused: z.literal(true).exactOptional(),
  store: StoreHealthSchema.nullable(),
  storePoe1: StoreHealthSchema.nullable().exactOptional(),
  modules: z.array(
    z.strictObject({
      name: z.string(),
      state: z.enum(['starting', 'ready', 'failed', 'off']),
      error: z.string().nullable(),
    }),
  ),
  workers: z.array(WorkerRowSchema),
  ninja: z
    .strictObject({
      passAgeMs: z.int().nullable(),
      uniquesAgeMs: z.int().nullable(),
      poe1PassAgeMs: z.int().min(0).nullable().exactOptional(),
    })
    .nullable(),
  liquidity: drainRaw.nullable(),
  liquidityPoe1: drainRaw.extend({ error: z.string().nullable() }).nullable().exactOptional(),
  budget: BankStatusSchema.nullable(),
  paused: z.strictObject({ reason: z.literal('old-service-running'), sinceMs: z.int() }).nullable(),
  game: z.strictObject({
    running: z.boolean().nullable(),
    reportedAtMs: z.int().nullable(),
    game: GameSchema.exactOptional(),
  }),
  contracts: z.strictObject({
    // Keys only from GGG_SCHEMA_NAMES (R26): a key outside them fails, an absent one is "no violation yet".
    violations: z.partialRecord(z.enum(GGG_SCHEMA_NAMES), violationCountSchema),
  }),
  plugins: countsRaw.exactOptional(),
  agent: statusAgentRaw.exactOptional(),
  leagues: LeagueWatchesSchema.exactOptional(),
});
export const StatusSchema: z.ZodType<Status> = statusRaw satisfies SameType<
  Status,
  typeof statusRaw
>;

type Present<T> = Exclude<T, undefined>;

/**
 * Status's member schemas for GET /v1/status's extension (agent/status-v1.ts), spelled out for isolatedDeclarations:
 * `config` and `agent` as objects to extend, every other member as the schema of its Status type.
 */
export type StatusShape = {
  readonly [K in Exclude<keyof Status, 'config' | 'agent'>]-?: undefined extends Status[K]
    ? z.ZodExactOptional<z.ZodType<Present<Status[K]>>>
    : z.ZodType<Status[K]>;
} & {
  readonly config: z.ZodObject<
    {
      readonly port: z.ZodInt;
      readonly poe2League: z.ZodString;
      readonly poe1League: z.ZodExactOptional<z.ZodString>;
      readonly accountName: z.ZodString;
    },
    z.core.$strict
  >;
  readonly agent: z.ZodExactOptional<typeof statusAgentRaw>;
};

export const statusShape: StatusShape = statusRaw.shape;

/**
 * The two league members the overlay's league follower reads from a /status body (S16 R43): loose at every level, so
 * a Status of a later shape still answers its league (review W6).
 */
type StatusLeagues = {
  readonly config: {
    readonly poe2League: string;
    readonly poe1League?: string;
    readonly [member: string]: unknown;
  };
  readonly [member: string]: unknown;
};
const StatusLeaguesSchema: z.ZodType<StatusLeagues> = z.looseObject({
  config: z.looseObject({ poe2League: z.string(), poe1League: z.string().exactOptional() }),
});

/** The league members of a parsed /status body, null when they do not read. */
export const statusLeaguesOf = (raw: unknown): StatusLeagues | null => {
  const parsed = StatusLeaguesSchema.safeParse(raw);
  return parsed.success ? parsed.data : null;
};

/** Parses a status answer: the value or a ContractViolation, never a throw. */
export const parseStatus = (raw: unknown): Result<Status, ContractViolation> =>
  parseWith(StatusSchema, 'Status', raw);

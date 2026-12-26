// GggSchemaName (S1 R26): the exported GGG answer schemas, the only keys of status.contracts.violations.

export type GggSchemaName =
  | 'Trade2SearchAnswer'
  | 'Trade2FetchAnswer'
  | 'Trade2ExchangeAnswer'
  | 'Trade2LeaguesAnswer'
  | 'Trade2DataAnswer';

/** Every GGG schema name, in the order of the trade2 family. */
export const GGG_SCHEMA_NAMES: readonly [GggSchemaName, ...GggSchemaName[]] = [
  'Trade2SearchAnswer',
  'Trade2FetchAnswer',
  'Trade2ExchangeAnswer',
  'Trade2LeaguesAnswer',
  'Trade2DataAnswer',
] as const;

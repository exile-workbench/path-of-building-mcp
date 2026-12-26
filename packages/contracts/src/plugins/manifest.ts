// PluginManifest (S48 manifest table, R1, D-S48-3): a plugin folder's plugin.json, strict, every path relative inside the folder.
import { z } from 'zod';
import { parseWith } from '../common/parse.ts';
import type { SameType } from '../common/type-equal.ts';
import type { ContractViolation } from '../common/violation.ts';
import type { Result } from '../result.ts';
import { HUB_SECTIONS, type HubGame, type HubSection } from '../hub/screen.ts';
import { PLUGIN_SLOTS, type PluginSlot } from './slots.ts';

/** S27's `LOCAL_ID` (`packages/trade/src/local-module.ts`): contracts imports no other package, so the rule is written here too. */
export const PLUGIN_NAME: RegExp = /^[a-z][a-z0-9-]{0,31}$/u;

/** D-S48-3: the plugin API majors this daemon serves. */
export const PLUGIN_APIS: readonly number[] = [1] as const;

/** R1: the largest plugin.json read, in bytes. */
export const MAX_PLUGIN_MANIFEST_BYTES = 16384;

/** The most files `hub.assets` or `overlay.assets` may list. */
export const MAX_PLUGIN_ASSETS = 32;

/** The most views a plugin may declare, rows and manifest alike. */
const MAX_PLUGIN_VIEWS = 8;

const MAX_PATH_LENGTH = 200;

export type PluginManifest = {
  readonly name: string;
  readonly version: string;
  readonly api: number;
  readonly entry: string;
  readonly migrations?: string;
  readonly hub?: {
    readonly page: string;
    readonly assets: readonly string[];
    readonly title: string;
    readonly section: HubSection;
  };
  readonly overlay?: {
    readonly panel: string;
    readonly assets: readonly string[];
    readonly title: string;
    readonly games: readonly HubGame[];
  };
  /** D-S48-17: the views it offers to slots of built-in Hub screens. */
  readonly slots?: readonly {
    readonly slot: PluginSlot;
    readonly games: readonly HubGame[];
    readonly page: string;
    readonly assets: readonly string[];
  }[];
  readonly description?: string;
};

/**
 * True when `path` names a place inside the plugin folder: not absolute, no drive, no share, no `..` or empty segment,
 * no `:` (a drive or an alternate data stream).
 */
const staysInside = (path: string): boolean => {
  const segments = path.split(/[\\/]/u);
  return (
    !path.includes(':') &&
    segments.every((segment) => segment !== '' && segment !== '.' && segment !== '..')
  );
};

const insidePath = (extensions: RegExp): z.ZodString =>
  z
    .string()
    .min(1)
    .max(MAX_PATH_LENGTH)
    .refine(staysInside, { error: 'a path inside the plugin folder' })
    .refine((path) => extensions.test(path), { error: `a file of ${extensions.source}` });

// What a Hub file's served URL takes (row.ts's hashedPage): another character would fail every plugin's rows, not its own.
const servedPath = (extensions: RegExp): z.ZodString =>
  insidePath(extensions).refine((path) => /^[\w.\\/-]+$/u.test(path), {
    error: 'a path of letters, digits, _, - and . only',
  });

const title = z.string().min(1).max(40);

const hubAssets = z.array(servedPath(/\.(css|png|svg|woff2)$/u)).max(MAX_PLUGIN_ASSETS);
const games = z
  .array(z.enum(['poe1', 'poe2']))
  .min(1)
  .max(2);

// One view a slot and game: which of two would be shown is the daemon's choice between plugins, not inside one.
const pairsOnce = (
  views: readonly { readonly slot: string; readonly games: readonly string[] }[],
): boolean => {
  const pairs = views.flatMap((view) => view.games.map((game) => `${view.slot} ${game}`));
  return new Set(pairs).size === pairs.length;
};

const pluginManifestRaw = z.strictObject({
  name: z.string().regex(PLUGIN_NAME),
  version: z
    .string()
    .max(32)
    .regex(/^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/u),
  api: z.int().min(1),
  entry: insidePath(/\.mjs$/u),
  migrations: insidePath(/./u).exactOptional(),
  hub: z
    .strictObject({
      page: servedPath(/\.js$/u),
      assets: hubAssets,
      title,
      section: z.enum(HUB_SECTIONS),
    })
    .exactOptional(),
  overlay: z
    .strictObject({
      panel: insidePath(/\.js$/u),
      assets: z.array(insidePath(/./u)).max(MAX_PLUGIN_ASSETS),
      title,
      games,
    })
    .exactOptional(),
  slots: z
    .array(
      z.strictObject({
        slot: z.enum(PLUGIN_SLOTS),
        games,
        page: servedPath(/\.js$/u),
        assets: hubAssets,
      }),
    )
    .min(1)
    .max(MAX_PLUGIN_VIEWS)
    .refine(pairsOnce, { error: 'a slot and game named twice' })
    .exactOptional(),
  description: z.string().max(200).exactOptional(),
});

/** @public The snapshot test reads it from the subpath index; no source imports it. */
export const PluginManifestSchema: z.ZodType<PluginManifest> = pluginManifestRaw satisfies SameType<
  PluginManifest,
  typeof pluginManifestRaw
>;

/** Parses a plugin.json value: the manifest or a ContractViolation naming the broken rule, never a throw. */
export const parsePluginManifest = (raw: unknown): Result<PluginManifest, ContractViolation> =>
  parseWith(PluginManifestSchema, 'PluginManifest', raw);

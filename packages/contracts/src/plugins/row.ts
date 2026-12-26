// PluginRow (S48 R11, R2, R22): one found plugin as GET /v1/plugins lists it, in load order, behind the token.
import { z } from 'zod';
import type { SameType } from '../common/type-equal.ts';
import { HUB_SECTIONS, type HubGame, type HubSection } from '../hub/screen.ts';
import { PLUGIN_NAME } from './manifest.ts';
import { PLUGIN_SLOTS, type PluginSlot } from './slots.ts';

/** R1: the most plugin folders read at start. */
export const MAX_PLUGINS = 16;

/** A row's state: as a module row's, without `starting` (rows are read after the start). */
export type PluginState = 'ready' | 'failed' | 'off';

/** R33: one view of a plugin, per game. */
export type PluginSlotRow = {
  readonly slot: PluginSlot;
  readonly game: HubGame;
  /** The hashed URL the Hub imports, null while its files were not served. */
  readonly page: string | null;
  /** The ready plugin that fills this slot and game before this one, else null. */
  readonly takenBy: string | null;
};

export type PluginRow = {
  /** The manifest's name, or the folder's name while no manifest read. */
  readonly name: string;
  /** Null while no manifest read. */
  readonly version: string | null;
  readonly api: number | null;
  readonly state: PluginState;
  /** Why `failed` or `off` (`not enabled`, `safe start`, `api 2 not served (serves 1)`), null when ready. */
  readonly error: string | null;
  /** R2, D7: `version changed: <old> -> <new>` until the user confirms it, else null. */
  readonly notice: string | null;
  /** R13: `page` is the hashed URL the Hub imports, null while its files were not served. */
  readonly hub: {
    readonly title: string;
    readonly section: HubSection;
    readonly page: string | null;
  } | null;
  readonly overlay: { readonly title: string; readonly games: readonly HubGame[] } | null;
  /** D-S48-10: the plugin's data folder `<dataDir>\plugin-data\<name>\`. */
  readonly dataDir: string;
  /** R22: the writes this run made to the public stores through the plugin's context. */
  readonly writes: number;
  /** R33: its views in slots of built-in screens. Absent = its manifest declares none. */
  readonly slots?: readonly PluginSlotRow[];
};

export type PluginsAnswer = {
  readonly ok: true;
  readonly plugins: readonly PluginRow[];
  /** The daemon's data folder: plugin folders go in its `plugins\`, a row's `dataDir` sits under it. */
  readonly dataDir: string;
};

const text = z.string().min(1).max(255);

const hashedPage = z
  .string()
  .regex(/^\/hub\/plugins\/[a-z][a-z0-9-]{0,31}\/[0-9a-f]{12}\/[\w./-]{1,200}$/u)
  .nullable();

const pluginRowRaw = z.strictObject({
  name: text,
  version: z.string().max(32).nullable(),
  api: z.int().min(1).nullable(),
  state: z.enum(['ready', 'failed', 'off']),
  error: z.string().max(1000).nullable(),
  notice: z.string().max(200).nullable(),
  hub: z
    .strictObject({
      title: z.string().min(1).max(40),
      section: z.enum(HUB_SECTIONS),
      page: hashedPage,
    })
    .nullable(),
  overlay: z
    .strictObject({
      title: z.string().min(1).max(40),
      games: z
        .array(z.enum(['poe1', 'poe2']))
        .min(1)
        .max(2),
    })
    .nullable(),
  dataDir: z.string().min(1).max(1000),
  writes: z.int().min(0),
  slots: z
    .array(
      z.strictObject({
        slot: z.enum(PLUGIN_SLOTS),
        game: z.enum(['poe1', 'poe2']),
        page: hashedPage,
        takenBy: z.string().regex(PLUGIN_NAME).nullable(),
      }),
    )
    .max(PLUGIN_SLOTS.length * 2)
    .exactOptional(),
});
/** @public The snapshot test reads it from the subpath index; no source imports it. */
export const PluginRowSchema: z.ZodType<PluginRow> = pluginRowRaw satisfies SameType<
  PluginRow,
  typeof pluginRowRaw
>;

const pluginsAnswerRaw = z.strictObject({
  ok: z.literal(true),
  plugins: z.array(pluginRowRaw).max(MAX_PLUGINS),
  dataDir: z.string().min(1).max(1000),
});
export const PluginsAnswerSchema: z.ZodType<PluginsAnswer> = pluginsAnswerRaw satisfies SameType<
  PluginsAnswer,
  typeof pluginsAnswerRaw
>;

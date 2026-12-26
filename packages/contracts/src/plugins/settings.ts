// The `plugins` settings section (S48 D-S48-7): the enabled names with the version each was enabled at, the safe start a crash set, and each plugin a crash note named, kept until its Enable (R17, R21).
import { z } from 'zod';
import type { SameType } from '../common/type-equal.ts';
import { PLUGIN_NAME } from './manifest.ts';

export type PluginsSettings = {
  readonly enabled: Readonly<Record<string, { readonly version: string }>>;
  readonly safeStart: { readonly atUtc: string } | null;
  readonly crashed: Readonly<Record<string, { readonly atUtc: string }>>;
};

const pluginsSettingsRaw = z.strictObject({
  enabled: z
    .record(z.string().regex(PLUGIN_NAME), z.strictObject({ version: z.string().min(1).max(32) }))
    .default({}),
  safeStart: z.strictObject({ atUtc: z.iso.datetime() }).nullable().default(null),
  crashed: z
    .record(z.string().regex(PLUGIN_NAME), z.strictObject({ atUtc: z.iso.datetime() }))
    .default({}),
});

/** Parses `{}` (TS-MOD-19): nothing enabled, no safe start, no crash kept. */
export const PluginsSettingsSchema: z.ZodType<PluginsSettings> =
  pluginsSettingsRaw satisfies SameType<PluginsSettings, typeof pluginsSettingsRaw>;

// PluginPanelsAnswer (S48 D-S48-6, R14): GET /v1/plugin-panels, the ready plugins' overlay panels of one game with each file's hash; overlay main passes it to the overlay unchanged.
import { z } from 'zod';
import type { SameType } from '../common/type-equal.ts';
import { MAX_PLUGIN_ASSETS, PLUGIN_NAME } from './manifest.ts';
import { MAX_PLUGINS } from './row.ts';

/** D-S48-6: a file of a panel and the first 12 hex of its SHA-256, which names it in its URL. */
type PluginPanelFile = { readonly file: string; readonly hash: string };

export type PluginPanel = {
  readonly name: string;
  readonly title: string;
  readonly panel: PluginPanelFile;
  readonly assets: readonly PluginPanelFile[];
};

export type PluginPanelsAnswer = { readonly ok: true; readonly panels: readonly PluginPanel[] };

/** D-S48-6: the first 12 hex of a file's SHA-256, its name in a URL; the daemon, overlay main and this contract share it. */
export const PANEL_HASH_LENGTH: number = 12;
export const PANEL_HASH: RegExp = /^[0-9a-f]{12}$/u;

const panelFileRaw = z.strictObject({
  file: z.string().min(1).max(200),
  hash: z.string().regex(PANEL_HASH),
});

const pluginPanelsAnswerRaw = z.strictObject({
  ok: z.literal(true),
  panels: z
    .array(
      z.strictObject({
        name: z.string().regex(PLUGIN_NAME),
        title: z.string().min(1).max(40),
        panel: panelFileRaw,
        assets: z.array(panelFileRaw).max(MAX_PLUGIN_ASSETS),
      }),
    )
    .max(MAX_PLUGINS),
});
export const PluginPanelsAnswerSchema: z.ZodType<PluginPanelsAnswer> =
  pluginPanelsAnswerRaw satisfies SameType<PluginPanelsAnswer, typeof pluginPanelsAnswerRaw>;

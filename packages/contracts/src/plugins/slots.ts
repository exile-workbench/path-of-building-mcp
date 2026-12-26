// The slots of built-in Hub screens a plugin's view may fill (S48 D-S48-17, R31): a closed list, each `<section>.<screen id>`, and what a mounted view is handed.
import type { HubGame, HubScreen } from '../hub/screen.ts';

export const PLUGIN_SLOTS = ['market.meta'] as const;
export type PluginSlot = (typeof PLUGIN_SLOTS)[number];

/** R31: the third argument of a view's `mount(element, hubApi, view)`. A new game or query mounts the view anew. */
export type PluginView = {
  readonly slot: PluginSlot;
  readonly game: HubGame;
  /** The screen's hash query without `game`. */
  readonly query: Readonly<Record<string, string>>;
};

/** The slot of a built-in screen, null when it has none. */
export const slotOfScreen = ({
  section,
  id,
}: Pick<HubScreen, 'section' | 'id'>): PluginSlot | null =>
  PLUGIN_SLOTS.find((slot) => slot === `${section}.${id}`) ?? null;

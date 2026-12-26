// The plugins family of S48: a plugin folder's manifest, GET /v1/plugins' rows, GET /v1/plugin-panels, the settings section and a plugin's bank family name (R23).
export { isPluginFamily } from '../common/ids.ts';
export type { BuiltInFamily, PluginFamily } from '../common/ids.ts';
export {
  MAX_PLUGIN_MANIFEST_BYTES,
  parsePluginManifest,
  PLUGIN_APIS,
  PLUGIN_NAME,
} from './manifest.ts';
/** @public The snapshot test's schemas, read from this index; no source imports them. */
export { PluginManifestSchema } from './manifest.ts';
/** @public */
export { PluginRowSchema } from './row.ts';
export type { PluginManifest } from './manifest.ts';
export { MAX_PLUGINS, PluginsAnswerSchema } from './row.ts';
export type { PluginRow, PluginsAnswer, PluginSlotRow, PluginState } from './row.ts';
export { slotOfScreen } from './slots.ts';
export type { PluginSlot, PluginView } from './slots.ts';
export { PluginsSettingsSchema } from './settings.ts';
export type { PluginsSettings } from './settings.ts';
export { PANEL_HASH, PANEL_HASH_LENGTH, PluginPanelsAnswerSchema } from './panels.ts';
export type { PluginPanel } from './panels.ts';
export {
  PluginSignInAskSchema,
  PluginSignInListSchema,
  PluginSignInPreparedSchema,
  PluginSignInSavedSchema,
  SIGN_IN_ASK,
} from './sign-in.ts';
/** @public R41, R42: a plugin's account comparison and session form; plugins are outside knip's view. */
export { sameAccount } from '../trade/account-name.ts';
/** @public */
export { isSessionIdForm } from '../trade/session-id.ts';
/** @public R42: a plugin's session body; plugins are outside knip's view. */
export { PluginSignInSessionSchema } from './sign-in.ts';
/** @public R40 to R42: the answers a plugin builds; plugins are outside knip's view. */
export type {
  PluginSignInList,
  PluginSignInPrepared,
  PluginSignInSaved,
  PluginSignInSession,
} from './sign-in.ts';

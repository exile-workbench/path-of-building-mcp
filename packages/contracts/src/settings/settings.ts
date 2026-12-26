// S16 R3, R4: the answers of GET /settings and PUT /settings/:section, strict both ways.
import { z } from 'zod';
import type { SameType } from '../common/type-equal.ts';
import type { JsonObject } from '../hub/bus.ts';

/** The daemon's port when neither --port nor settings.daemon.port names one (S7 X42); the extension's popup looks there while unpaired (S32 R16). */
export const DEFAULT_DAEMON_PORT = 17860;

export type SettingsSection = {
  readonly name: string;
  readonly schema: JsonObject | null;
  readonly value: unknown;
  readonly restartNeeded: boolean;
};

export type SettingsAnswer = {
  readonly ok: true;
  readonly sections: readonly SettingsSection[];
};

export type SettingsPutAnswer = {
  readonly ok: true;
  readonly restartNeeded: boolean;
};

const settingsSectionRaw = z.strictObject({
  name: z.string(),
  schema: z.record(z.string(), z.unknown()).nullable(),
  value: z.unknown(),
  restartNeeded: z.boolean(),
});

const settingsAnswerRaw = z.strictObject({
  ok: z.literal(true),
  sections: z.array(settingsSectionRaw),
});
export const SettingsAnswerSchema: z.ZodType<SettingsAnswer> = settingsAnswerRaw satisfies SameType<
  SettingsAnswer,
  typeof settingsAnswerRaw
>;

const settingsPutAnswerRaw = z.strictObject({
  ok: z.literal(true),
  restartNeeded: z.boolean(),
});
export const SettingsPutAnswerSchema: z.ZodType<SettingsPutAnswer> =
  settingsPutAnswerRaw satisfies SameType<SettingsPutAnswer, typeof settingsPutAnswerRaw>;

// Reads what encode.lua wrote (its header holds the marks) and checks its shape: the engine's Lua stands on the other side of a boundary.
import { z } from 'zod';
import { EngineChangeSchema } from './change-schema.ts';
import { ReadValuesSchema } from './decode-explain.ts';
import type { Explained } from './explain-request.ts';
import { ItemSchema, SpareItemSchema } from './item-schema.ts';
import type {
  BuildFacts,
  ConfigOption,
  EngineAnswer,
  EngineFailure,
  EngineRequest,
  EngineValues,
  Imported,
  Listed,
  Measured,
  Measurement,
  Names,
  Outputs,
  PobValue,
  ProbeRow,
  Probed,
  ReadListing,
  Tried,
} from './protocol.ts';
import { HisSkillSchema, SquireFactsSchema } from './squire-facts.ts';
import { ChangeRefusalSchema, TryNotesSchema } from './try-notes.ts';
import type { Weighed } from './weights-request.ts';

const broken = (at: number): Error =>
  new Error(`the engine's answer is broken at byte ${String(at)}`);

const SPECIAL = { inf: Infinity, '-inf': -Infinity, nan: NaN } as const;

const numeral = (text: string): number => {
  if (text === 'inf' || text === '-inf' || text === 'nan') {
    return SPECIAL[text];
  }
  const value = Number(text);
  if (text === '' || Number.isNaN(value)) {
    throw new Error(`the engine's answer holds no number but ${JSON.stringify(text)}`);
  }
  return value;
};

// A place in the bytes that moves on with every read.
const createReader = (bytes: Buffer) => {
  let at = 0;
  const until = (end: string): string => {
    const stop = bytes.indexOf(end, at, 'latin1');
    if (stop === -1) {
      throw broken(at);
    }
    const text = bytes.toString('latin1', at, stop);
    at = stop + 1;
    return text;
  };
  return {
    mark: (): string => {
      at += 1;
      return bytes.toString('latin1', at - 1, at);
    },
    number: (): number => numeral(until(';')),
    count: (): number => numeral(until(':')),
    // 'whole': a text of PoB that is no UTF-8 is a defect. Only printed lines and messages may be cut inside a character.
    text: (length: number, kind: 'whole' | 'cut'): string => {
      const end = at + length;
      if (end > bytes.length) {
        throw broken(at);
      }
      const part = bytes.subarray(at, end);
      at = end;
      return new TextDecoder('utf-8', { fatal: kind === 'whole', ignoreBOM: true }).decode(part);
    },
    broken: (): Error => broken(at),
    isDone: (): boolean => at === bytes.length,
  };
};

/** The value in `bytes`: a list is an array, a record an object, a map a `Map`. Throws on anything else. */
export const decode = (bytes: Buffer): unknown => {
  const reader = createReader(bytes);
  const times = <T>(read: () => T): readonly T[] =>
    Array.from({ length: reader.count() }, () => read());
  const pair = (): readonly [string, unknown] => {
    const key = value();
    if (typeof key !== 'string') {
      throw reader.broken();
    }
    return [key, value()];
  };
  const value = (): unknown => {
    switch (reader.mark()) {
      case 's':
        return reader.text(reader.count(), 'whole');
      case 'r':
        return reader.text(reader.count(), 'cut');
      case 'n':
        return reader.number();
      case 'T':
        return true;
      case 'F':
        return false;
      case 'Z':
        return null;
      case '[':
        return times(value);
      case '{':
        return Object.fromEntries(times(pair));
      case 'M':
        return new Map(times(pair));
      default:
        throw reader.broken();
    }
  };
  const whole = value();
  if (!reader.isDone()) {
    throw reader.broken();
  }
  return whole;
};
// z.number() refuses the infinite and the not-a-number PoB answers.
const PobValueSchema = z.custom<PobValue>(
  (v) => typeof v === 'number' || typeof v === 'string' || typeof v === 'boolean',
  'a value of PoB',
);
const ValuesSchema: z.ZodType<Outputs> = z.map(z.string(), PobValueSchema);

const SetListSchema = z.object({
  active: z.number(),
  all: z.array(z.object({ id: z.number(), title: z.string() })),
});

const GemSchema = z.object({
  name: z.string(),
  support: z.boolean(),
  enabled: z.boolean(),
  level: z.number(),
  quality: z.number(),
  count: z.number(),
});

const SkillGroupSchema = z.object({
  position: z.number(),
  label: z.string(),
  enabled: z.boolean(),
  inFullDps: z.boolean(),
  slot: z.string().nullable(),
  grantedBy: z.string().nullable(),
  weaponSets: z.array(z.number()).nullable(),
  skills: z.array(z.string()),
  effects: z.array(z.string()),
  mainActiveSkill: z.number(),
  gems: z.array(GemSchema),
});

const PassiveSchema = z.object({
  id: z.number(),
  name: z.string(),
  type: z.string(),
  ascendancy: z.string().nullable(),
  weaponSet: z.number().nullable(),
  lines: z.array(z.string()),
  isQuestReward: z.boolean(),
  choice: z.union([z.number(), z.literal('missing')]).nullable(),
});

const IdentitySchema = z.object({
  pobVersion: z.string(),
  treeVersion: z.string(),
  className: z.string(),
  ascendancy: z.string(),
  level: z.number(),
  passives: z.number(),
  ascendancyPassives: z.number(),
});

const MainSkillSchema = z.object({
  group: z.number(),
  name: z.string(),
  part: z.string().nullable(),
  stages: z.number().nullable(),
  weaponSet: z.number().nullable(),
  minion: z.string().nullable(),
  showsAverage: z.boolean(),
  hitsWith: z.array(z.string()),
  trigger: z
    .object({
      by: z.string().nullable(),
      counted: z.enum(['triggered', 'self-cast', 'not said']),
      note: z.string().nullable(),
    })
    .nullable(),
});

const FlaskSchema = z.object({
  slot: z.string(),
  kind: z.enum(['flask', 'charm', 'tincture']),
  name: z.string(),
  on: z.boolean(),
});

const FactsSchema: z.ZodType<BuildFacts> = z.object({
  identity: IdentitySchema,
  warnings: z.array(z.string()),
  sets: z.object({
    trees: SetListSchema,
    items: SetListSchema,
    skills: SetListSchema,
    config: SetListSchema,
  }),
  mainSkill: MainSkillSchema.nullable(),
  skillGroups: z.array(SkillGroupSchema),
  otherSetSkills: z.array(z.string()).exactOptional(),
  items: z.array(ItemSchema),
  spareItems: z.array(SpareItemSchema),
  passives: z.object({
    allocated: z.array(PassiveSchema),
    asked: z.array(z.number()),
    unknown: z.array(z.number()),
    questRewards: z
      .object({
        ...{ taken: z.number(), of: z.number() },
        asLines: z
          .array(z.object({ id: z.number(), choice: z.number().exactOptional() }))
          .exactOptional(),
      })
      .nullable(),
  }),
  config: z.object({
    input: ValuesSchema,
    defaults: z.array(z.string()),
    placeholder: ValuesSchema,
    customMods: z.array(z.object({ title: z.string(), enabled: z.boolean(), text: z.string() })),
    read: z.array(z.string()),
  }),
  flasks: z.array(FlaskSchema),
  enemy: z.object({ level: z.number(), boss: z.string() }),
  lost: z.object({
    gems: z.array(z.string()),
    items: z.array(
      z.object({ slot: z.string(), name: z.string(), why: z.enum(['unread', 'not worn']) }),
    ),
    elsewhere: z.array(z.object({ slot: z.string(), name: z.string(), set: z.number() })),
    mainSkill: z.object({ name: z.string(), known: z.boolean() }).nullable(),
  }),
  squire: SquireFactsSchema.exactOptional(),
});

const measurement = { outputs: ValuesSchema, facts: FactsSchema } as const;
const MeasurementSchema: z.ZodType<Measurement> = z.object(measurement);

const measured = {
  ...measurement,
  ...{ xml: z.string(), writesRefused: z.number() },
  olderRewards: z
    .object({
      taken: z.number(),
      noPassive: z.array(z.string()),
      unread: z.number(),
      isUnsure: z.boolean(),
      dropped: z.array(z.string()),
    })
    .exactOptional(),
  hisOutputs: ValuesSchema.exactOptional(),
  hisSkill: HisSkillSchema.exactOptional(),
} as const;
const MeasuredSchema: z.ZodType<Measured> = z.object(measured);
const ImportedSchema: z.ZodType<Imported> = z.object({
  ...measured,
  placed: z.array(z.object({ id: z.string(), slot: z.string() })),
  unknownGems: z.array(z.string()),
  unusable: z.array(z.object({ group: z.number(), skill: z.string(), reason: z.string() })),
});

const ProbeRowSchema: z.ZodType<ProbeRow> = z.discriminatedUnion('ok', [
  z.object({ ok: z.literal(true), outputs: ValuesSchema }),
  z.object({ ok: z.literal(false), message: z.string() }),
]);
const ProbedSchema: z.ZodType<Probed> = z.object({
  base: ValuesSchema,
  rows: z.array(ProbeRowSchema),
});

const RefusedSchema = z.strictObject({ refused: ChangeRefusalSchema });

const TriedSchema: z.ZodType<Tried> = z.union([
  z.strictObject({ base: MeasurementSchema, after: MeasurementSchema, notes: TryNotesSchema }),
  RefusedSchema,
]);

// What `explain` answers for one end: a measured state and what was read in it.
const ExplainedEndSchema = z.strictObject({ ...measurement, read: ReadValuesSchema });
const ExplainedSchema: z.ZodType<Explained<Measurement>> = z.union([
  z.strictObject({ base: ExplainedEndSchema, after: z.null() }),
  z.strictObject({ base: ExplainedEndSchema, after: ExplainedEndSchema, notes: TryNotesSchema }),
  RefusedSchema,
]);

const ListedSchema: z.ZodType<Listed> = z.union([
  z.strictObject({
    rows: z.array(
      z.union([
        z.strictObject({
          name: z.string(),
          changes: z.array(EngineChangeSchema),
          marks: z.array(z.string()),
          groups: z.array(z.number()).exactOptional(),
        }),
        z.strictObject({ name: z.string(), refused: ChangeRefusalSchema }),
      ]),
    ),
    note: z.string().nullable(),
  }),
  RefusedSchema,
]);

const WeighedSchema: z.ZodType<Weighed> = z.union([
  z.strictObject({
    base: z.string(),
    lines: z.array(
      z.strictObject({
        id: z.string(),
        text: z.string(),
        value: z.number(),
        gain: z.union([z.number(), z.nan()]),
        understood: z.boolean(),
      }),
    ),
    skipped: z.array(z.string()),
    last: z.string().nullable(),
  }),
  RefusedSchema,
]);

const ReadListingSchema: z.ZodType<ReadListing> = z.union([
  z.strictObject({
    text: z.string(),
    item: SpareItemSchema,
    fits: z.boolean(),
    notRead: z.array(z.string()),
    anoints: z.array(z.strictObject({ notable: z.string(), recipe: z.array(z.string()) })),
  }),
  RefusedSchema,
]);

const IdNameSchema = z.object({ id: z.string(), name: z.string() });
const NamesSchema: z.ZodType<Names> = z.object({
  passives: z.array(
    z.object({
      id: z.number(),
      name: z.string(),
      type: z.string(),
      ascendancy: z.string().nullable(),
    }),
  ),
  gems: z.array(IdNameSchema),
  runes: z.array(IdNameSchema),
});

const OptionsSchema: z.ZodType<readonly ConfigOption[]> = z.array(
  z.object({
    name: z.string(),
    label: z.string(),
    section: z.string(),
    type: z.enum(['check', 'list', 'text', 'count', 'countAllowZero', 'integer', 'float']),
    choices: z.array(z.object({ value: PobValueSchema, label: z.string() })),
    defaultValue: PobValueSchema.nullable(),
    defaultPlaceholder: PobValueSchema.nullable(),
  }),
);

const VALUES = {
  measure: MeasuredSchema,
  probe: ProbedSchema,
  try: TriedSchema,
  list: ListedSchema,
  explain: ExplainedSchema,
  weights: WeighedSchema,
  'read-listing': ReadListingSchema,
  names: NamesSchema,
  options: OptionsSchema,
  import: ImportedSchema,
} as const satisfies { readonly [Op in keyof EngineValues]: z.ZodType<EngineValues[Op]> };

const FailureSchema: z.ZodType<EngineFailure> = z.object({
  ok: z.literal(false),
  code: z.enum(['refused-by-pob', 'bug']),
  message: z.string(),
  printed: z.array(z.string()),
});

/** The answer serve.lua gave to a request of the kind `op`. Throws when the bytes hold another shape. */
export const decodeAnswer = (op: EngineRequest['op'], bytes: Buffer): EngineAnswer =>
  z
    .union([z.object({ ok: z.literal(true), value: VALUES[op] }), FailureSchema])
    .parse(decode(bytes));

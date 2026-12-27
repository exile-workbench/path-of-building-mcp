// A whole change as the engine answers it, a stored build keeps it and a row shows it: one schema for the three. A new kind is one entry.
import { z } from 'zod';
import type { Change } from './protocol.ts';

const PassiveWeaponSetSchema = z.union([z.literal(0), z.literal(1), z.literal(2)]);
const TakenPassiveSchema = z.strictObject({
  id: z.number(),
  as: z
    .union([
      z.strictObject({ attribute: z.enum(['str', 'dex', 'int']) }),
      z.strictObject({ choice: z.string() }),
      z.strictObject({ effect: z.number() }),
      z.strictObject({ tattoo: z.string() }),
    ])
    .exactOptional(),
});

const inGroup = { kind: z.literal('gem'), group: z.number(), gem: z.string() } as const;
const gemState = { level: z.number(), quality: z.number(), on: z.enum(['on', 'off']) } as const;
const setId = z.number().exactOptional();
const onOff = z.enum(['on', 'off']);
const WeaponSetsSchema = z.union([
  z.tuple([z.literal(1)]),
  z.tuple([z.literal(2)]),
  z.tuple([z.literal(1), z.literal(2)]),
]);

// A kind `Change` gains does not compile until it has its row here: without one no list, record or row could hold it.
const KINDS = {
  item: z.strictObject({
    kind: z.literal('item'),
    slot: z.string(),
    text: z.string(),
    carry: z.array(z.enum(['anoint', 'runes', 'implicits'])),
  }),
  empty: z.strictObject({ kind: z.literal('empty'), slot: z.string() }),
  anoint: z.strictObject({
    kind: z.literal('anoint'),
    slot: z.string(),
    line: z.number(),
    notable: z.union([z.number(), z.literal('none')]),
  }),
  rune: z.strictObject({
    kind: z.literal('rune'),
    slot: z.string(),
    socket: z.number(),
    rune: z.string(),
  }),
  passive: z.discriminatedUnion('act', [
    z.strictObject({
      kind: z.literal('passive'),
      act: z.literal('add'),
      path: z.array(TakenPassiveSchema),
      weaponSet: PassiveWeaponSetSchema,
    }),
    z.strictObject({
      kind: z.literal('passive'),
      act: z.literal('remove'),
      passive: z.number(),
    }),
  ]),
  gem: z.discriminatedUnion('act', [
    z.strictObject({ ...inGroup, ...gemState, act: z.literal('add') }),
    z.strictObject({ ...inGroup, act: z.literal('remove'), place: z.number() }),
    z.strictObject({
      ...inGroup,
      ...gemState,
      act: z.literal('replace'),
      place: z.number(),
      with: z.string(),
    }),
    z.strictObject({ ...inGroup, ...gemState, act: z.literal('set'), place: z.number() }),
  ]),
  config: z.strictObject({
    kind: z.literal('config'),
    option: z.string(),
    value: z.union([z.number(), z.string(), z.boolean()]),
  }),
  'main-skill': z.strictObject({
    kind: z.literal('main-skill'),
    group: z.number(),
    skill: z.number(),
  }),
  flask: z.strictObject({ kind: z.literal('flask'), slot: z.string(), on: z.enum(['on', 'off']) }),
  stage: z.strictObject({
    kind: z.literal('stage'),
    tree: z.number(),
    items: z.number(),
    skills: z.number(),
    config: z.number(),
  }),
  sets: z.strictObject({
    kind: z.literal('sets'),
    tree: setId,
    items: setId,
    skills: setId,
    config: setId,
  }),
  tree: z.strictObject({
    kind: z.literal('tree'),
    // A build keeps its changes, and these two elements of a build can name a player.
    xml: z
      .string()
      .refine(
        (xml) => !/<(?:Import|Notes)\b/u.test(xml),
        'the other build was not cut to its tree',
      ),
    tree: z.number(),
  }),
  'quest-rewards': z.strictObject({
    kind: z.literal('quest-rewards'),
    taken: z.array(z.strictObject({ id: z.number(), choice: z.number().exactOptional() })),
  }),
  'weapon-sets': z.strictObject({
    kind: z.literal('weapon-sets'),
    group: z.union([z.number(), z.literal('all')]),
    sets: WeaponSetsSchema,
  }),
  'skill-choices': z.strictObject({
    kind: z.literal('skill-choices'),
    group: z.number(),
    skill: z.number(),
    on: onOff.exactOptional(),
    gem: z.strictObject({ place: z.number(), gem: z.string(), on: onOff }).exactOptional(),
    part: z.string().exactOptional(),
    stages: z.number().exactOptional(),
    minion: z.string().exactOptional(),
    minionSkill: z.string().exactOptional(),
    secondEffect: onOff.exactOptional(),
  }),
  'skill-group': z.strictObject({
    kind: z.literal('skill-group'),
    gems: z.array(z.strictObject({ gem: z.string(), ...gemState })),
    weaponSets: WeaponSetsSchema.exactOptional(),
  }),
  'custom-mods': z.discriminatedUnion('act', [
    z.strictObject({
      kind: z.literal('custom-mods'),
      act: z.literal('set'),
      title: z.string(),
      text: z.string(),
      on: onOff,
    }),
    z.strictObject({
      kind: z.literal('custom-mods'),
      act: z.literal('remove'),
      title: z.string(),
    }),
  ]),
} as const satisfies {
  readonly [K in Change['kind']]: z.ZodType<Extract<Change, { readonly kind: K }>>;
};

export const EngineChangeSchema: z.ZodType<Change> = z.discriminatedUnion('kind', [
  KINDS.item,
  KINDS.empty,
  KINDS.anoint,
  KINDS.rune,
  KINDS.passive,
  KINDS.gem,
  KINDS.config,
  KINDS['main-skill'],
  KINDS.flask,
  KINDS.stage,
  KINDS.sets,
  KINDS.tree,
  KINDS['quest-rewards'],
  KINDS['weapon-sets'],
  KINDS['skill-choices'],
  KINDS['skill-group'],
  KINDS['custom-mods'],
]);

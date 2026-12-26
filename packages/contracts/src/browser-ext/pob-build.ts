// S33 R3: a Path of Building build as the extension reads it from pobb.in's `/raw` (untrusted): item texts, item sets, tree specs with their jewel sockets, skill sets with their gems, each set's position resolved.
import { z } from 'zod';
import type { SameType } from '../common/type-equal.ts';

/** One `<Gem>` of a socket group; `name` is PoB's nameSpec, `''` for a skill an item grants. */
export type PobGem = {
  readonly name: string;
  readonly skillId: string | null;
  readonly gemId: string | null;
  readonly level: number;
  readonly quality: number;
  readonly enabled: boolean;
  /** pobb.in's support rule: drives the rendered set and the trade name's " Support" suffix. */
  readonly support: boolean;
};

/** One `<Skill>` socket group: its gear slot (null when unassigned) and its gems in document order. */
export type PobSkill = { readonly slot: string | null; readonly gems: readonly PobGem[] };

export type PobSkillSet = { readonly title: string; readonly skills: readonly PobSkill[] };

/** An equipped slot of an item set: never an empty one (item id 0 is dropped). */
type PobSlot = { readonly name: string; readonly itemId: number };

export type PobItemSet = { readonly title: string; readonly slots: readonly PobSlot[] };

/** A tree socket: item id 0 is an empty socket. */
export type PobSocket = { readonly nodeId: number; readonly itemId: number };

export type PobTreeSpec = {
  readonly title: string;
  readonly nodes: readonly number[];
  readonly sockets: readonly PobSocket[];
};

/** An item's text, one field or mod per line, tags removed and entities decoded. */
export type PobItem = { readonly id: number; readonly text: string };

/** The parsed build; each `active*` is a position in its list (0 when the build names none). */
export type PobBuild = {
  readonly items: readonly PobItem[];
  readonly itemSets: readonly PobItemSet[];
  readonly activeItemSet: number;
  readonly specs: readonly PobTreeSpec[];
  readonly activeSpec: number;
  readonly skillSets: readonly PobSkillSet[];
  readonly activeSkillSet: number;
  /** `<Build mainSocketGroup>`, 1-based; 0 when absent. */
  readonly mainSocketGroup: number;
};

// Bounds far above any real build (the largest recorded one holds 17 specs and 15 skill sets); the whole input is
// already capped by the extension's inflate limit.
const id = z.int().min(0);
const text = (max: number): z.ZodString => z.string().max(max);

const pobGemRaw = z.strictObject({
  name: text(256),
  skillId: text(256).nullable(),
  gemId: text(256).nullable(),
  level: z.number(),
  quality: z.number(),
  enabled: z.boolean(),
  support: z.boolean(),
});
const pobSkillRaw = z.strictObject({
  slot: text(256).nullable(),
  gems: z.array(pobGemRaw).max(64),
});
const pobItemSetRaw = z.strictObject({
  title: text(1024),
  slots: z.array(z.strictObject({ name: text(256), itemId: id })).max(256),
});
const pobTreeSpecRaw = z.strictObject({
  title: text(1024),
  nodes: z.array(id).max(4096),
  sockets: z.array(z.strictObject({ nodeId: id, itemId: id })).max(256),
});
const pobSkillSetRaw = z.strictObject({
  title: text(1024),
  skills: z.array(pobSkillRaw).max(1024),
});
const pobBuildRaw = z.strictObject({
  items: z.array(z.strictObject({ id, text: text(65_536) })).max(16_384),
  itemSets: z.array(pobItemSetRaw).max(1024),
  activeItemSet: id,
  specs: z.array(pobTreeSpecRaw).max(1024),
  activeSpec: id,
  skillSets: z.array(pobSkillSetRaw).max(1024),
  activeSkillSet: id,
  mainSocketGroup: z.number(),
});
export const PobBuildSchema: z.ZodType<PobBuild> = pobBuildRaw satisfies SameType<
  PobBuild,
  typeof pobBuildRaw
>;

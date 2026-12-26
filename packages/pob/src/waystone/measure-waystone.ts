// `measureWaystone` (S41 R38): what each modifier of a PoE2 waystone costs a held build, and what the whole map does as one state. What was measured once is held.
import type { Result } from '@exile-workbench/contracts';
import type { PobBuild } from '../builds/build.ts';
import type { PobDeps } from '../commands/command.ts';
import { stored, unknownBuild } from '../commands/held-build.ts';
import type { Measurement } from '../engine/protocol.ts';
import type { SettingModifier } from './changes.ts';
import type { Losses, Verdict } from './figures.ts';
import { readModifiers, type ReadModifier } from './lines.ts';
import { baseOf, statesOf, type EngineDeps } from './states.ts';

/** Set where a curse counts: it is measured at level 1, and a higher one costs more. Its figures are a lower bound then. */
type AtLeast = { readonly atLeast?: true };

/** `line` is the item's own text. 'loot' = no danger: rarity, pack size, extra content. */
type WaystoneModifier = { readonly line: string } & (
  (Verdict & AtLeast) | { readonly kind: 'loot' }
);

export type MeasuredWaystone = {
  /** In the order of the lines. */
  readonly modifiers: readonly WaystoneModifier[];
  /** All of them at once, which is not their sum. */
  readonly whole: Omit<Losses, 'recoveryLostPct'> &
    AtLeast & {
      /** The modifiers of the kind 'not-measured'. */
      readonly unmeasured: number;
    };
};

/** What was measured on one build. An id is the content of its build, so nothing in it grows old. */
type HeldOfBuild = {
  readonly base: Measurement;
  /** By the words and rolls of the modifier. */
  readonly modifiers: Map<string, Verdict>;
  /** By the words and rolls of all that set something. */
  readonly wholes: Map<string, Losses>;
};

export type WaystoneDeps = EngineDeps &
  Pick<PobDeps, 'builds'> & {
    /** What was measured, by build id. The caller makes one empty map for all its calls, and this module bounds it. */
    readonly held: Map<string, HeldOfBuild>;
  };

export type WaystoneAsk = {
  readonly buildId: string;
  /** The explicit modifier lines as copied. */
  readonly lines: readonly string[];
};

/** Each holds the facts and some 900 outputs of its build. */
const BUILDS_HELD = 4;
const STATES_HELD = 500;

/** Puts the entry last and lets the oldest ones above `most` go. */
const keep = <Value>(
  map: Map<string, Value>,
  [key, value]: readonly [string, Value],
  most: number,
): void => {
  map.delete(key);
  map.set(key, value);
  for (const oldest of [...map.keys()].slice(0, Math.max(0, map.size - most))) {
    map.delete(oldest);
  }
};

const failed = (error: string): { readonly ok: false; readonly error: string } => ({
  ok: false,
  error,
});

const buildOf = async ({ builds }: WaystoneDeps, id: string): Promise<Result<PobBuild, string>> => {
  const found = await stored(async () => builds.get(id));
  if (!found.ok) {
    return failed(found.error.message);
  }
  if (found.value === null) {
    return failed((await unknownBuild(id, { builds })).error.message);
  }
  return found.value.game === 'poe2'
    ? { ok: true, value: found.value }
    : failed(`Build ${id} is a build of Path of Exile 1, and only PoE2 has waystones.`);
};

const heldOf = async (
  deps: WaystoneDeps,
  build: PobBuild,
): Promise<Result<HeldOfBuild, string>> => {
  const known = deps.held.get(build.id);
  if (known !== undefined) {
    keep(deps.held, [build.id, known], BUILDS_HELD);
    return { ok: true, value: known };
  }
  const base = await baseOf(deps, build);
  if (!base.ok) {
    return base;
  }
  const value: HeldOfBuild = { base: base.value, modifiers: new Map(), wholes: new Map() };
  keep(deps.held, [build.id, value], BUILDS_HELD);
  return { ok: true, value };
};

type Known = {
  /** By the words and rolls of the modifier. */
  readonly verdicts: ReadonlyMap<string, Verdict>;
  readonly whole: Losses;
};

const UNKNOWN: Verdict = { kind: 'not-measured' } as const;
const NO_LOSS: Losses = { hitsLostPct: 0, damageLostPct: 0, recoveryLostPct: 0 } as const;

/** The states of the map, out of what is held where it is. */
const measured = async (
  deps: WaystoneDeps,
  build: PobBuild,
  setting: readonly SettingModifier[],
): Promise<Result<Known, string>> => {
  const held = await heldOf(deps, build);
  if (!held.ok) {
    return held;
  }
  const { base, modifiers, wholes } = held.value;
  const once = [...new Map(setting.map((modifier) => [modifier.text, modifier])).values()];
  const map = setting.map(({ text }) => text).join('\n');
  const verdicts = new Map(
    once.flatMap(({ text }) => {
      const verdict = modifiers.get(text);
      return verdict === undefined ? [] : [[text, verdict] as const];
    }),
  );
  let whole = wholes.get(map);
  const alone = once.filter(({ text }) => !verdicts.has(text));
  if (whole === undefined || alone.length > 0) {
    const states = await statesOf(deps, build, { base, modifiers: setting, alone });
    if (!states.ok) {
      return states;
    }
    whole = states.value.whole;
    keep(wholes, [map, whole], STATES_HELD);
    for (const [at, verdict] of states.value.verdicts.entries()) {
      const text = alone[at]?.text ?? '';
      verdicts.set(text, verdict);
      keep(modifiers, [text, verdict], STATES_HELD);
    }
  }
  return { ok: true, value: { verdicts, whole } };
};

const isSetting = (modifier: ReadModifier): modifier is SettingModifier => modifier.kind === 'sets';

const atLeastOf = (modifiers: readonly ReadModifier[]): AtLeast =>
  modifiers.some(
    (modifier) => isSetting(modifier) && modifier.effects.some(({ kind }) => kind === 'curse'),
  )
    ? { atLeast: true }
    : {};

/** The error is a sentence for a reader. */
export const measureWaystone = async (
  deps: WaystoneDeps,
  { buildId, lines }: WaystoneAsk,
): Promise<Result<MeasuredWaystone, string>> => {
  const build = await buildOf(deps, buildId);
  if (!build.ok) {
    return build;
  }
  const read = readModifiers(lines);
  const setting = read.filter(isSetting);
  const known =
    setting.length === 0
      ? { ok: true as const, value: { verdicts: new Map<string, Verdict>(), whole: NO_LOSS } }
      : await measured(deps, build.value, setting);
  if (!known.ok) {
    return known;
  }
  const { verdicts, whole } = known.value;
  const modifiers = read.map((modifier): WaystoneModifier => {
    const { line, text, kind } = modifier;
    if (kind !== 'sets') {
      return { line, kind };
    }
    const verdict = verdicts.get(text) ?? UNKNOWN;
    return { line, ...verdict, ...(verdict.kind === 'measured' ? atLeastOf([modifier]) : {}) };
  });
  return {
    ok: true,
    value: {
      modifiers,
      whole: {
        hitsLostPct: whole.hitsLostPct,
        damageLostPct: whole.damageLostPct,
        unmeasured: modifiers.filter(({ kind }) => kind === 'not-measured').length,
        ...atLeastOf(read),
      },
    },
  };
};

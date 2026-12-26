// The parts of an item as data that only an item holds (S41 "An item as data"): its sockets, its states, a weapon's own numbers.

/** A PoE2 socket. `rune` is PoB's name of what is in it, null = empty. */
export type RuneSocket = { readonly rune: string | null };
/** A PoE1 socket: PoB's letter of its colour, 'A' = abyssal. Those of one `group` are linked. */
export type LinkedSocket = { readonly colour: string; readonly group: number };

/** The weapon alone, at its own rolls and quality. A kind of damage it does not deal is 0. */
export type WeaponFacts = {
  readonly physicalDps: number;
  readonly elementalDps: number;
  readonly chaosDps: number;
  readonly totalDps: number;
  readonly attacksPerSecond: number;
  /** In percent. */
  readonly critChance: number;
};

export type ItemState = 'corrupted' | 'mirrored' | 'sanctified' | 'split' | 'synthesised';

/** Why an item in a slot gives nothing, or 'on' when it counts. */
export type ItemUse =
  | 'on'
  /** A flask, charm or tincture that is not switched on. */
  | 'switched-off'
  /** A weapon of the set the main skill does not run on. */
  | 'other-weapon-set'
  /** Another item or a passive forbids its slot: `useCause` names it. */
  | 'disabled'
  /** More of its kind are worn than PoB counts: `useCause` names the kind and the limit. */
  | 'over-limit'
  /** A jewel whose socket is not allocated, or a slot its passive does not give. */
  | 'no-slot';

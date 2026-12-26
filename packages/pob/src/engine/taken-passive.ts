// A passive a change takes, with its pick: TakenPassive, Attribute, PassiveWeaponSet.

/** PoE2: what an attribute passive gives. */
export type Attribute = 'str' | 'dex' | 'int';
/** PoE2: the weapon set a passive counts for, 0 = both. Always 0 in PoE1. */
export type PassiveWeaponSet = 0 | 1 | 2;

/** One passive that is taken. `as` holds the pick of one that asks for it: without it PoB picks in silence (E15). */
export type TakenPassive = {
  readonly id: number;
  readonly as?:
    | { readonly attribute: Attribute }
    /** The option of a passive that offers several, by PoB's name. */
    | { readonly choice: string }
    /** PoE1: the id of a mastery's effect. */
    | { readonly effect: number }
    /** PoE1: the name of the tattoo on it. */
    | { readonly tattoo: string };
};

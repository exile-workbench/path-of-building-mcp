// What the daemon's side and an engine child say to each other, sent with structured clone: a Map, Infinity and NaN cross as themselves.
import type { BuildKind, GemState, OpenBuildKind, PlacedGem } from './build-kinds.ts';
import type { OlderRewards, QuestRewards } from './quest-rewards.ts';
import type { Explained, ExplainRequest } from './explain-request.ts';
import type { AtLeast } from '../import/points.ts';
import type { ImportFound, ImportRequest } from './import-request.ts';
import type { ItemState, ItemUse, LinkedSocket, RuneSocket, WeaponFacts } from './item-parts.ts';
import type { HisSkill, SquireFacts } from './squire-facts.ts';
import type { Attribute, PassiveWeaponSet, TakenPassive } from './taken-passive.ts';
import type { ChangeRefusal, InState, NamedPassive, TryNotes } from './try-notes.ts';
import type { Weighed, WeightsRequest } from './weights-request.ts';

/** A value as PoB holds it. Infinity and NaN are real numbers here, never null or 0. */
export type PobValue = number | string | boolean;

/** Outputs by PoB's own name, a minion's as `Minion.<name>`. A name PoB does not compute is absent. */
export type Outputs = ReadonlyMap<string, PobValue>;

/** What the worn item can hand on to the one that takes its slot. */
export type CarryPart = 'anoint' | 'runes' | 'implicits';

/**
 * One change of a build, whole: nothing in it is left to find out, so every engine makes the same of it.
 * Several are applied in order, all or none. A position is the one at the moment its change is made.
 */
export type Change =
  /** Puts the item `text` describes in a slot. `carry` empty = the item as its text reads. */
  | {
      readonly kind: 'item';
      readonly slot: string;
      readonly text: string;
      readonly carry: readonly CarryPart[];
    }
  | { readonly kind: 'empty'; readonly slot: string }
  /** `notable` is a passive's id, 'none' takes the anoint off. `line` says which anoint of the item, from 1. */
  | {
      readonly kind: 'anoint';
      readonly slot: string;
      readonly line: number;
      readonly notable: number | 'none';
    }
  /** PoE2. `rune` is PoB's name of it, 'None' empties the socket, as PoB writes an empty one. `socket` counts from 1. */
  | {
      readonly kind: 'rune';
      readonly slot: string;
      readonly socket: number;
      readonly rune: string;
    }
  /** The whole path in the order it is taken, the target last. */
  | {
      readonly kind: 'passive';
      readonly act: 'add';
      readonly path: readonly TakenPassive[];
      readonly weaponSet: PassiveWeaponSet;
    }
  /** What hangs on it goes too. */
  | { readonly kind: 'passive'; readonly act: 'remove'; readonly passive: number }
  /** `group` is a `SkillGroup.position`, `gem` and `with` are PoB's ids. */
  | ({
      readonly kind: 'gem';
      readonly act: 'add';
      readonly group: number;
      readonly gem: string;
    } & GemState)
  | ({ readonly kind: 'gem'; readonly act: 'remove'; readonly group: number } & PlacedGem)
  | ({
      readonly kind: 'gem';
      readonly act: 'replace';
      readonly group: number;
      readonly with: string;
    } & PlacedGem &
      GemState)
  /** The whole state the gem has after it. */
  | ({ readonly kind: 'gem'; readonly act: 'set'; readonly group: number } & PlacedGem & GemState)
  /** `option` is PoB's variable name. A list option takes the `value` of one of its choices. */
  | { readonly kind: 'config'; readonly option: string; readonly value: PobValue }
  /** `group` is a `SkillGroup.position` of the same build's facts, `skill` the place in that group's `skills`, from 1. */
  | { readonly kind: 'main-skill'; readonly group: number; readonly skill: number }
  /** Switches a flask, charm or tincture by its `FlaskSlot.slot`. */
  | { readonly kind: 'flask'; readonly slot: string; readonly on: 'on' | 'off' }
  /** The four set ids of one stage, switched together. */
  | {
      readonly kind: 'stage';
      readonly tree: number;
      readonly items: number;
      readonly skills: number;
      readonly config: number;
    }
  /** Single sets by id, the others stay as they are. Only another tree lets PoB estimate the level anew. */
  | {
      readonly kind: 'sets';
      readonly tree?: number;
      readonly items?: number;
      readonly skills?: number;
      readonly config?: number;
    }
  | BuildKind;

/** The kinds of which a candidate leaves something open. */
type OpenKind =
  /** Open: the path, and the pick of a passive that asks for one. */
  | {
      readonly kind: 'passive';
      readonly act: 'add';
      readonly passive: number;
      /** Absent = the one the build picked most. */
      readonly attribute?: Attribute;
      readonly weaponSet: PassiveWeaponSet;
      /** In the caller's words. Absent on a passive that needs it = refused with the choices. */
      readonly pick?:
        | { readonly choice: string }
        | { readonly effect: number | string }
        | { readonly tattoo: string };
    }
  | { readonly kind: 'passive'; readonly act: 'remove'; readonly passive: number }
  /** Open: the place of the gem in its group, whether the group is full, the parts of its state that are absent. */
  | ({
      readonly kind: 'gem';
      readonly act: 'add';
      readonly group: number;
      readonly gem: string;
    } & Partial<GemState>)
  | {
      readonly kind: 'gem';
      readonly act: 'remove';
      readonly group: number;
      readonly gem: string;
    }
  | ({
      readonly kind: 'gem';
      readonly act: 'replace';
      readonly group: number;
      readonly gem: string;
      readonly with: string;
    } & Partial<GemState>)
  | ({
      readonly kind: 'gem';
      readonly act: 'set';
      readonly group: number;
      readonly gem: string;
    } & Partial<GemState>)
  | OpenBuildKind;

/**
 * A change of a candidate: its names are ids, and what only the loaded build can answer is open until `list` makes it
 * whole. A `group` is the position in the build's facts before the list of changes, or after its last `stage` or `sets`.
 */
export type OpenChange = Exclude<Change, { readonly kind: OpenKind['kind'] }> | OpenKind;

/** A state to measure under the name it keeps. */
export type OpenCandidate = { readonly name: string; readonly changes: readonly OpenChange[] };

/** A list by name of what one slot takes: the caller and the engine say it in the same words. */
export type SlotList =
  | { readonly list: 'runes'; readonly slot: string; readonly socket: number }
  | { readonly list: 'items'; readonly slot: string }
  /** PoB's own uniques in their current variant at the middle rolls. */
  | { readonly list: 'uniques'; readonly slot: string };

/** A list by name. A slot is PoB's, `group` a `SkillGroup.position`, `replace` PoB's id of a gem in it. */
export type NamedList =
  | { readonly list: 'anoints'; readonly slot: string; readonly line: number }
  | { readonly list: 'supports'; readonly group: number; readonly replace?: string }
  | {
      readonly list: 'passives';
      /** In points, 1 to 15. */
      readonly within: number;
      /** 'all' = small passives too. */
      readonly types: 'notables and keystones' | 'all';
      readonly weaponSet: PassiveWeaponSet;
      readonly attribute?: Attribute;
    }
  | SlotList;

/** `xml` is Unicode text everywhere on this seam: the child turns it into the UTF-8 bytes Lua reads, and back. */
export type EngineRequest =
  /**
   * Loads the build, applies `changes` and reads everything. No change = the build as it is. `isFile` = the text came from
   * outside: one of an older PoB 2 gets the quest rewards that one counted (`olderRewards`), and a Squire with no main skill gets one (`hisSkill`).
   */
  | {
      readonly op: 'measure';
      readonly xml: string;
      readonly changes: readonly Change[];
      readonly isFile?: true;
    }
  /** Measures the build, then each list of changes, and reads only `names`. Each row starts from `xml` as its load leaves it. */
  | {
      readonly op: 'probe';
      readonly xml: string;
      readonly probes: readonly (readonly Change[])[];
      readonly names: readonly string[];
    }
  /**
   * Measures the build as it is and with `changes`, always from its state after a load. `pointsSpare` counts no fewer points than the build's `pointsAtLeast`.
   */
  | ({ readonly op: 'try'; readonly xml: string; readonly changes: readonly Change[] } & InState &
      AtLeast)
  /** Makes the candidates of a list by name, or the caller's own, whole. Measures none of them. */
  | {
      readonly op: 'list';
      readonly xml: string;
      readonly ask: NamedList | { readonly candidates: readonly OpenCandidate[] };
    }
  | WeightsRequest
  /** One item as PoB reads it: the JSON of a listing's `item`, or an item text. Starts no request, changes no number. */
  | {
      readonly op: 'read-listing';
      readonly xml: string;
      readonly slot: string;
      readonly from: { readonly json: string } | { readonly text: string };
    }
  /** Lists what a name can mean in a tree and in PoB's data. Needs no build. */
  | { readonly op: 'names'; readonly treeVersion: string }
  /** Lists PoB's config options. Needs no build. */
  | { readonly op: 'options' }
  | ExplainRequest<Change>
  | ImportRequest;

/** One of a build's trees, item sets, skill sets or config sets. */
export type BuildSet = {
  /** PoB's set id. A tree has none in the file: its place in the list, from 1. */
  readonly id: number;
  /** As the author wrote it, '' when there is none. */
  readonly title: string;
};

/** The sets of one kind in PoB's order, and the active one. */
export type SetList = { readonly active: number; readonly all: readonly BuildSet[] };

export type Identity = {
  /** PoB's version number, without the commit: the parent knows that one. */
  readonly pobVersion: string;
  readonly treeVersion: string;
  readonly className: string;
  /** '' when none is chosen. */
  readonly ascendancy: string;
  readonly level: number;
  /** Points spent, as `PassiveSpec:CountAllocNodes` counts them. */
  readonly passives: number;
  readonly ascendancyPassives: number;
};

/** The skill the main pass measured. */
/** What casts a skill that the player does not cast by hand. */
export type Trigger = {
  /** PoB's name of the trigger, for example "Cast On Critical Strike", null when it gives none. */
  readonly by: string | null;
  /** How PoB counts the rate of the skill: 'self-cast' = it found nothing that triggers it and counts it as cast by hand. */
  readonly counted: 'triggered' | 'self-cast' | 'not said';
  /** PoB's own line beside the numbers of the skill, which names the skill that sets the trigger off. */
  readonly note: string | null;
};

export type MainSkill = {
  /** The `SkillGroup.position` it sits in. */
  readonly group: number;
  readonly name: string;
  /** The chosen part or mode by PoB's name, null when the skill has none. */
  readonly part: string | null;
  /** The stage count set for it, null when the skill has no stages. */
  readonly stages: number | null;
  /** PoE2: the weapon set it runs on. Null in PoE1. */
  readonly weaponSet: number | null;
  /** The minion whose numbers stand in the `Minion.` outputs, null when there is none. */
  readonly minion: string | null;
  /** PoB shows this skill as an average, so `CombinedDPS` is the damage of one use. */
  readonly showsAverage: boolean;
  /** The slots of the weapons it hits with, in the weapon set it runs on. Empty for a spell and for what a minion does. */
  readonly hitsWith: readonly string[];
  /** Null = the player casts it. */
  readonly trigger: Trigger | null;
};

export type Gem = {
  readonly name: string;
  readonly support: boolean;
  readonly enabled: boolean;
  readonly level: number;
  readonly quality: number;
  readonly count: number;
};

export type SkillGroup = {
  /** Its place in PoB's list, from 1. Valid for this build only: an edit can move it. */
  readonly position: number;
  /** The author's label, '' when there is none. */
  readonly label: string;
  readonly enabled: boolean;
  /** Counted in `FullDPS`. */
  readonly inFullDps: boolean;
  /** The item slot it is bound to, null when none. */
  readonly slot: string | null;
  /** The item or passive that grants it by PoB's text, null for the player's own gems. */
  readonly grantedBy: string | null;
  /** PoE2: the weapon sets it may run on. Null in PoE1. */
  readonly weaponSets: readonly number[] | null;
  /** The active skills PoB made of it, in its order. Empty when it has none. */
  readonly skills: readonly string[];
  /** PoB's id of the granted effect of each entry of `skills`, in their order. */
  readonly effects: readonly string[];
  /** Which of `skills` is its main one, from 1. */
  readonly mainActiveSkill: number;
  readonly gems: readonly Gem[];
};

export type ItemLine = {
  /** The line without PoB's colour codes, at the item's own rolls. */
  readonly text: string;
  /** The list of PoB it stands in, for example 'enchant', 'rune', 'implicit', 'explicit'. */
  readonly section: string;
  /** False = PoB does not understand the whole line, so it counts for nothing. */
  readonly understood: boolean;
  /** How PoB flags the line, in the order of `LineMark`. */
  readonly marks: readonly LineMark[];
};

export type LineMark = 'crafted' | 'fractured' | 'desecrated' | 'mutated';

/** What an item is, worn or not. */
type ItemData = {
  /** `i` and 12 hex digits of the hash of `text`. */
  readonly id: string;
  /** The item as PoB writes it. */
  readonly text: string;
  /** The unique's or rare's name, '' for a plain item. */
  readonly name: string;
  readonly base: string;
  /** PoB's word: 'NORMAL', 'MAGIC', 'RARE', 'UNIQUE', 'RELIC'. */
  readonly rarity: string;
  /** PoB's word for the kind of base, for example 'Body Armour', 'Charm', 'Jewel', 'Quiver'. */
  readonly type: string;
  /** For example 'Cluster' of a jewel, null when PoB has none. */
  readonly subType: string | null;
  /** The base's tags, sorted. */
  readonly tags: readonly string[];
  readonly lines: readonly ItemLine[];
  /** Null when `text` names none. */
  readonly itemLevel: number | null;
  readonly quality: number | null;
  /** The rune sockets of PoE2, the gem sockets of PoE1. */
  readonly sockets: readonly RuneSocket[] | readonly LinkedSocket[];
  /** PoE2: sockets that take a jewel. Always 0 in PoE1, where an abyssal one stands in `sockets`. */
  readonly jewelSockets: number;
  readonly states: readonly ItemState[];
  /** PoE1, by PoB's names, for example 'Shaper', 'Searing Exarch'. Empty in PoE2. */
  readonly influences: readonly string[];
  /** What it asks of the character, its own lines counted in. */
  readonly requires: {
    readonly level: number;
    readonly str: number;
    readonly dex: number;
    readonly int: number;
  };
  /** Null for what is no weapon. */
  readonly weapon: WeaponFacts | null;
};

/** An item in a slot of the active item set. */
export type EquippedItem = ItemData & {
  /** PoB's slot name, for example 'Weapon 1 Swap', 'Charm 2', 'Jewel 7960'. */
  readonly slot: string;
  readonly use: ItemUse;
  /** With 'disabled' the name of what forbids it, with 'over-limit' for example 'The Adorned, limited to 1'. Null otherwise. */
  readonly useCause: string | null;
};

/** An item the build holds in no slot of the active item set. */
export type SpareItem = ItemData & {
  readonly slot: null;
  readonly use: 'not-worn';
  readonly useCause: null;
};

export type Passive = {
  readonly id: number;
  readonly name: string;
  /** PoB's node type, for example 'Normal', 'Notable', 'Keystone', 'Mastery', 'Socket'. */
  readonly type: string;
  /** Null for a passive of the main tree. */
  readonly ascendancy: string | null;
  /** PoE2: the weapon set it counts for, 0 = all. Null in PoE1. */
  readonly weaponSet: number | null;
  /** What it gives, with the chosen mastery effect, attribute or tattoo in place. All that is offered while `choice` is missing. */
  readonly lines: readonly string[];
  /** PoE2: a free passive a quest gives, a fact of the character and no point. */
  readonly isQuestReward: boolean;
  /** The effect chosen on a passive that offers several, 'missing' = none, and it gives nothing. Null for any other passive. */
  readonly choice: number | 'missing' | null;
};

/** The passives of the active tree. The three lists are sorted by id. */
type Passives = {
  readonly allocated: readonly Passive[];
  /** The ids the active tree of the file asks for. */
  readonly asked: readonly number[];
  /** The asked ids this PoB's tree does not know. */
  readonly unknown: readonly number[];
  readonly questRewards: QuestRewards | null;
};

export type CustomMods = {
  readonly title: string;
  readonly enabled: boolean;
  readonly text: string;
};

/** The active config set, by PoB's variable names. */
export type ConfigFacts = {
  /** The values that are set. */
  readonly input: ReadonlyMap<string, PobValue>;
  /** The names in `input` that PoB put there itself: they stand at its own default, and it saves none of them. */
  readonly defaults: readonly string[];
  /** The values PoB assumes where none is set. */
  readonly placeholder: ReadonlyMap<string, PobValue>;
  readonly customMods: readonly CustomMods[];
  /**
   * The options PoB's own rule shows for this build after the calculation, in the order of its tab: those the build
   * reads. One that PoB shows only because it is set is not among them.
   */
  readonly read: readonly string[];
};

/** A flask, charm or tincture slot that holds an item. */
export type FlaskSlot = {
  readonly slot: string;
  readonly kind: 'flask' | 'charm' | 'tincture';
  /** As PoB names the item. */
  readonly name: string;
  readonly on: boolean;
};

export type Enemy = {
  /** The level the calculation used, not the one that was asked. */
  readonly level: number;
  /** The value of `enemyIsBoss`, for example 'None', 'Boss', 'Pinnacle', 'Uber'. */
  readonly boss: string;
};

/** What the build's text names in its active sets and PoB did not take. What is switched off is no loss. */
export type Lost = {
  /** The gems PoB does not know, by the names the text gives them. */
  readonly gems: readonly string[];
  readonly items: readonly {
    readonly slot: string;
    readonly name: string;
    /** 'unread' = PoB knows no such base. 'not worn' = it read the item and its slot does not hold it. */
    readonly why: 'unread' | 'not worn';
  }[];
  /** The items PoB could not read in the sets that are not active. `set` = the item set, the tree for a jewel of the tree, by PoB's id. */
  readonly elsewhere: readonly {
    readonly slot: string;
    readonly name: string;
    readonly set: number;
  }[];
  /** The main skill the text names when PoB measures another one. `known` = PoB has its gem. */
  readonly mainSkill: { readonly name: string; readonly known: boolean } | null;
};

/** What a measured build is, beside its numbers. */
export type BuildFacts = {
  readonly identity: Identity;
  /** PoB's own warnings, sorted: PoB 2 changes their order between processes. */
  readonly warnings: readonly string[];
  readonly sets: Readonly<Record<'trees' | 'items' | 'skills' | 'config', SetList>>;
  /** Null when the build has no skill. */
  readonly mainSkill: MainSkill | null;
  readonly skillGroups: readonly SkillGroup[];
  /** PoE2: the active skills on another weapon set than the main one that could run on its set. Absent = none. */
  readonly otherSetSkills?: readonly string[];
  /** The slots that hold an item, in PoB's order. */
  readonly items: readonly EquippedItem[];
  /** The other items the build holds, in PoB's order. */
  readonly spareItems: readonly SpareItem[];
  readonly passives: Passives;
  readonly config: ConfigFacts;
  readonly flasks: readonly FlaskSlot[];
  readonly enemy: Enemy;
  readonly lost: Lost;
  /** Absent = the build has none. */
  readonly squire?: SquireFacts;
};

/** One state of a build, whole. */
export type Measurement = { readonly outputs: Outputs; readonly facts: BuildFacts };

/** The answer of `measure`. */
export type Measured = Measurement & {
  readonly olderRewards?: OlderRewards;
  /** Every number of the Squire by `Squire.<name>`, far more than `outputs` holds of him. Absent after a change, and without his gear. */
  readonly hisOutputs?: Outputs;
  /** Absent = the build says which of his skills is the main one, or there is none to choose. */
  readonly hisSkill?: HisSkill;
  /** The build after the changes as PoB saves it. With no change it is the request's own text, its quest rewards put in place. */
  readonly xml: string;
  /** The writes PoB tried and the host refused since this engine started. */
  readonly writesRefused: number;
};

/** The answer of `import`: the new build, and what of the character found a place in it. */
export type Imported = Measured & ImportFound;

/** One list of changes, measured. A refused one says why and stops no other. A name that is absent is not computed there. */
export type ProbeRow =
  | { readonly ok: true; readonly outputs: Outputs }
  | { readonly ok: false; readonly message: string };

/** The answer of `probe`: `base` is the untouched build, `rows` follows the order of `probes`. */
export type Probed = { readonly base: Outputs; readonly rows: readonly ProbeRow[] };

/** The answer of `try`. */
export type Tried =
  | { readonly base: Measurement; readonly after: Measurement; readonly notes: TryNotes }
  | { readonly refused: ChangeRefusal };

/** A candidate made whole, or why it cannot be. A refused one stops no other. */
export type ListRow =
  | {
      readonly name: string;
      readonly changes: readonly Change[];
      /** What the list knows of it, for example 'allocated already'. */
      readonly marks: readonly string[];
      /** For each change the position of its group in the build as it is given, 0 = none there. Absent = that is the one the change names. */
      readonly groups?: readonly number[];
    }
  | { readonly name: string; readonly refused: ChangeRefusal };

/** The answer of `list`. A list by name is sorted by name, then id; candidates keep their order. */
export type Listed =
  | {
      readonly rows: readonly ListRow[];
      /** What holds for the whole list, or why it is empty. Null when there is nothing to say. */
      readonly note: string | null;
    }
  | { readonly refused: ChangeRefusal };

/** The answer of `read-listing`. */
export type ReadListing =
  | {
      /** What PoB's reader makes of the listing: the `text` of a change of the kind `item`. */
      readonly text: string;
      /** The same item as PoB holds it, worn nowhere. Its own `text` is PoB's rewriting. */
      readonly item: SpareItem;
      /** PoB lets it into the slot beside what is worn now. */
      readonly fits: boolean;
      /** The lines that count for nothing: PoB does not understand them, or its reader left them out. */
      readonly notRead: readonly string[];
      /** `recipe` holds PoB's words for the goods, empty when the active tree names none. */
      readonly anoints: readonly { readonly notable: string; readonly recipe: readonly string[] }[];
    }
  | { readonly refused: ChangeRefusal };

/** The answer of `names`, each list sorted by id. Two entries can share a name. */
export type Names = {
  readonly passives: readonly (NamedPassive & Pick<Passive, 'type' | 'ascendancy'>)[];
  readonly gems: readonly { readonly id: string; readonly name: string }[];
  /** PoB knows a rune by its name, so both are the same. Empty in PoE1. */
  readonly runes: readonly { readonly id: string; readonly name: string }[];
};

/** One entry of PoB's config tab. */
export type ConfigOption = {
  /** PoB's variable name, the `option` of a `Change`. */
  readonly name: string;
  /** PoB's label without colour codes. */
  readonly label: string;
  readonly section: string;
  /** PoB's control type: 'check' is a yes/no, 'list' takes a choice, 'text' a text, every other one a number. */
  readonly type: 'check' | 'list' | 'text' | 'count' | 'countAllowZero' | 'integer' | 'float';
  /** The choices of a 'list', empty for the other types. */
  readonly choices: readonly { readonly value: PobValue; readonly label: string }[];
  /** What a new config set holds, null when the option starts unset. */
  readonly defaultValue: PobValue | null;
  /** What PoB assumes while the option is unset, null when nothing. */
  readonly defaultPlaceholder: PobValue | null;
};

/** The value an engine answers, by the request's `op`. */
export type EngineValues = {
  readonly measure: Measured;
  readonly probe: Probed;
  readonly try: Tried;
  readonly list: Listed;
  readonly explain: Explained<Measurement>;
  readonly weights: Weighed;
  readonly names: Names;
  readonly options: readonly ConfigOption[];
  readonly import: Imported;
} & Readonly<Record<'read-listing', ReadListing>>;

/** 'refused-by-pob' = PoB did not take the build or a change. 'bug' = our Lua or the child failed. After either the engine is spent. */
export type EngineFailure = {
  readonly ok: false;
  readonly code: 'refused-by-pob' | 'bug';
  readonly message: string;
  /** The last lines PoB printed, oldest first, at most 200. */
  readonly printed: readonly string[];
};

/** An engine's answer. `EngineAnswer<'measure'>` is the answer of one `op`. */
export type EngineAnswer<Op extends EngineRequest['op'] = EngineRequest['op']> =
  { readonly ok: true; readonly value: EngineValues[Op] } | EngineFailure;

/** Parent to child: one at a time, `id` comes back with the answer. */
export type ToEngine = { readonly id: number; readonly request: EngineRequest };

/** Child to parent: `ready` once after the boot, then one answer per request. */
export type FromEngine =
  | { readonly ready: true }
  | {
      readonly id: number;
      readonly answer: EngineAnswer;
      /** The child's memory after this request. */
      readonly workingSetBytes?: number;
    };

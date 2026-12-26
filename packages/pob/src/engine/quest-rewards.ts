// The quest rewards of a PoE2 build as an engine tells them: QuestReward, QuestRewards, OlderRewards.

/** A passive of the tree a quest gives, with the effect chosen on one that offers several. */
export type QuestReward = { readonly id: number; readonly choice?: number };

/** How many of the quest rewards are taken and give something, of how many. PoE1 has none. */
export type QuestRewards = {
  readonly taken: number;
  readonly of: number;
  /** Those that count as modifiers, on a tree that has no passive for a reward. Absent = the tree holds them. */
  readonly asLines?: readonly QuestReward[];
};

/** What a file of an older PoB 2 counted of the quests, written on its trees: that one held them in its config. */
export type OlderRewards = {
  readonly taken: number;
  /** Saved choices the tree has no passive for, in words. */
  readonly noPassive: readonly string[];
  /** How many inputs of a quest have a name no PoB had. */
  readonly unread: number;
  /** A character of a low level can lack what the older PoB counted: none is taken. */
  readonly isUnsure: boolean;
  /** Those the file holds as modifiers beside a tree that has not taken them: the tree counts. Then nothing else is told. */
  readonly dropped: readonly string[];
};
